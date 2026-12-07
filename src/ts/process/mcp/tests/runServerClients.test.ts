// @vitest-environment node
/**
 * The run's workspace-server clients: creation windows, Stop, budget, invalidation by definition change and
 * by scoped disable, and the stamp compare that refuses before anything is built.
 *
 * Real: `runServerClients`, `createLibraryTransport` and `MCPClient`, over a recording `fetch` seam that
 * replies like a streamable server. MOCKED: `fetchNative` (must stay uncalled), alerts, the toggle store and the
 * platform flag. Fake timers drive the budget. The listing that calls these functions is not part of this file.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    fetchNative: vi.fn(),
}))

vi.mock('src/ts/globalApi.svelte', () => ({
    fetchNative: h.fetchNative,
    globalFetch: vi.fn(),
    openURL: vi.fn(),
}))
vi.mock('src/ts/alert', () => ({
    alertInput: vi.fn(),
    alertConfirm: vi.fn(async () => true),
}))
vi.mock('src/ts/network/privateNetworkConsent', () => ({
    getAllowPrivate: vi.fn(async () => false),
}))
vi.mock('src/ts/platform', () => ({
    isTauri: true,
}))

import type { libraryNativeFetch } from 'src/ts/network/untrustedFetch'
import { linkedAbort, raceAbort } from '../../abortRace'
import type { ToolLoopState } from '../../request/toolLoop'
import { createLibraryTransport } from '../libraryTransport'
import { MCPClient } from '../mcplib'
import {
    armServerBudget,
    beginRunServerClients,
    createRunServerClient,
    endRunServerClients,
    getRunServerClient,
    invalidateServerClients,
    readServerStamp,
    serverChangedInRun,
    type BuiltServerClient,
} from '../runServerClients'

const ORIGIN = 'https://mcp.example.invalid'
const URL_OK = `${ORIGIN}/mcp`

type SeamCall = { url: string, method: string, rpc: string | undefined }

function deferred<T>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((res) => {
        resolve = res
    })
    return { promise, resolve }
}

/** One server: a streamable reply per request; `hold` delays the reply to a method until released. */
function makeServer(hold: Record<string, Promise<void>> = {}) {
    const calls: SeamCall[] = []
    const transports: ReturnType<typeof createLibraryTransport>[] = []
    let builds = 0
    const fetch = (async (url: string, arg: Parameters<typeof libraryNativeFetch>[1]) => {
        const body = arg.body ? JSON.parse(arg.body) as { id?: string, method?: string } : {}
        calls.push({ url, method: arg.method, rpc: body.method })
        if (body.method && hold[body.method]) {
            await hold[body.method]
        }
        if (body.id === undefined) {
            return new Response('', { status: 202 })
        }
        const result = body.method === 'initialize'
            ? { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 's', version: '1' } }
            : body.method === 'tools/list'
                ? { tools: [{ name: 'echo', description: 'd', inputSchema: { type: 'object' } }] }
                : {}
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result }), {
            status: body.method === 'unauthorized' ? 401 : 200,
            headers: { 'Content-Type': 'application/json' },
        })
    }) as typeof libraryNativeFetch
    const build = (): BuiltServerClient => {
        builds++
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false }, { fetch, isTauri: true })
        transports.push(transport)
        return { transport, client: new MCPClient(URL_OK, { send: transport.send, oauth: 'off' }) }
    }
    return { calls, build, transports, builds: () => builds }
}

const connect = async ({ client }: BuiltServerClient) => {
    await client.checkHandshake()
    return client.getToolList()
}

const stateFor = (controller = new AbortController()): ToolLoopState => ({ rounds: 0, capped: false, signal: controller.signal })

let seq = 0
const nextId = () => `entry-${++seq}`

beforeEach(() => {
    h.fetchNative.mockReset()
    vi.stubGlobal('document', new EventTarget())
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

function start(state: ToolLoopState, wsId: string, id: string, server: ReturnType<typeof makeServer>, budget = new AbortController().signal) {
    return createRunServerClient(state, {
        url: `wsmcp:http/${id}/h`,
        entryId: id,
        stamp: readServerStamp(id, wsId),
        build: server.build,
        connect,
        budget,
    })
}

describe('a settled creation is stored; a failed one is reported', () => {
    test('the client is stored under its URL and is reachable only while open', async () => {
        const state = stateFor()
        const id = nextId()
        beginRunServerClients(state, 'ws')
        const server = makeServer()

        const created = await start(state, 'ws', id, server)

        expect(created).toMatchObject({ ok: true })
        expect(created && 'ok' in created && created.ok && created.value.map((tool) => tool.name)).toEqual(['echo'])
        expect(getRunServerClient(state, `wsmcp:http/${id}/h`)).not.toBeNull()
        expect(getRunServerClient(state, `wsmcp:http/${id}/other`)).toBeNull()
        expect(h.fetchNative).not.toHaveBeenCalled()
        endRunServerClients(state)
        expect(getRunServerClient(state, `wsmcp:http/${id}/h`)).toBeNull()
    })

    test('a connect failure gives the transport failure and stores nothing', async () => {
        const state = stateFor()
        const id = nextId()
        beginRunServerClients(state, 'ws')
        const server = makeServer()
        const created = await createRunServerClient(state, {
            url: `wsmcp:http/${id}/h`,
            entryId: id,
            stamp: readServerStamp(id, 'ws'),
            build: server.build,
            connect: async () => { throw new Error('boom') },
            budget: new AbortController().signal,
        })
        expect(created).toMatchObject({ ok: false })
        expect(getRunServerClient(state, `wsmcp:http/${id}/h`)).toBeNull()
        endRunServerClients(state)
    })

    test('with no run record nothing is built', async () => {
        const server = makeServer()
        expect(await start(stateFor(), 'ws', nextId(), server)).toBeNull()
        expect(server.builds()).toBe(0)
    })
})

describe('T64a-c a creation pending at run end, Stop or budget expiry', () => {
    test('T64a run end: transport closed at once, no send after, not stored', async () => {
        const state = stateFor()
        const id = nextId()
        beginRunServerClients(state, 'ws')
        const gate = deferred<void>()
        const server = makeServer({ initialize: gate.promise })
        const pending = start(state, 'ws', id, server)
        await vi.waitFor(() => expect(server.calls).toHaveLength(1))

        endRunServerClients(state)
        expect(server.transports[0].closed).toBe(true)
        gate.resolve()

        expect(await pending).toBeNull()
        expect(server.calls).toHaveLength(1)
        expect(getRunServerClient(state, `wsmcp:http/${id}/h`)).toBeNull()
    })

    test('T64b Stop: every pending creation reports closed before any await', async () => {
        const controller = new AbortController()
        const state = stateFor(controller)
        beginRunServerClients(state, 'ws')
        const gate = deferred<void>()
        const server = makeServer({ initialize: gate.promise })
        const pendings = [nextId(), nextId()].map((id) => start(state, 'ws', id, server))
        await vi.waitFor(() => expect(server.calls).toHaveLength(2))

        controller.abort()
        expect(server.transports.map((transport) => transport.closed)).toEqual([true, true])
        gate.resolve()

        expect(await Promise.all(pendings)).toEqual([null, null])
        expect(server.calls).toHaveLength(2)
    })

    test('T64b Stop after storing closes the stored client and empties the run', async () => {
        const controller = new AbortController()
        const state = stateFor(controller)
        const id = nextId()
        beginRunServerClients(state, 'ws')
        const server = makeServer()
        await start(state, 'ws', id, server)
        expect(getRunServerClient(state, `wsmcp:http/${id}/h`)).not.toBeNull()

        controller.abort()

        expect(server.transports[0].closed).toBe(true)
        expect(getRunServerClient(state, `wsmcp:http/${id}/h`)).toBeNull()
    })

    test('T64c budget expiry: pending creations report closed as the timer fires', async () => {
        vi.useFakeTimers()
        const state = stateFor()
        beginRunServerClients(state, 'ws')
        const budget = new AbortController()
        const timer = setTimeout(() => budget.abort(), 20000)
        const disarm = armServerBudget(state, budget.signal)
        const gate = deferred<void>()
        const server = makeServer({ initialize: gate.promise })
        const pending = start(state, 'ws', nextId(), server, budget.signal)
        await vi.waitFor(() => expect(server.calls).toHaveLength(1))

        vi.advanceTimersByTime(20000)
        expect(server.transports[0].closed).toBe(true)
        gate.resolve()

        expect(await pending).toBeNull()
        expect(server.calls).toHaveLength(1)
        clearTimeout(timer)
        disarm()
        expect(vi.getTimerCount()).toBe(0)
        endRunServerClients(state)
    })

    test('the budget does not close a stored client, and a disarmed budget closes nothing', async () => {
        const state = stateFor()
        const id = nextId()
        beginRunServerClients(state, 'ws')
        const budget = new AbortController()
        const disarm = armServerBudget(state, budget.signal)
        const server = makeServer()
        await start(state, 'ws', id, server, budget.signal)

        budget.abort()

        expect(server.transports[0].closed).toBe(false)
        expect(getRunServerClient(state, `wsmcp:http/${id}/h`)).not.toBeNull()
        disarm()

        const gate = deferred<void>()
        const slow = makeServer({ initialize: gate.promise })
        const second = new AbortController()
        const disarmSecond = armServerBudget(state, second.signal)
        disarmSecond()
        const pending = start(state, 'ws', nextId(), slow, second.signal)
        await vi.waitFor(() => expect(slow.calls).toHaveLength(1))
        second.abort()
        expect(slow.transports[0].closed).toBe(false)
        gate.resolve()
        await pending
        endRunServerClients(state)
    })

    test('a run already stopped or a budget already expired builds nothing', async () => {
        const controller = new AbortController()
        const state = stateFor(controller)
        beginRunServerClients(state, 'ws')
        const server = makeServer()
        const expired = new AbortController()
        expired.abort()
        expect(await start(state, 'ws', nextId(), server, expired.signal)).toBeNull()
        controller.abort()
        expect(await start(state, 'ws', nextId(), server)).toBeNull()
        expect(server.builds()).toBe(0)
    })
})

describe('T64d a definition change during creation', () => {
    test('T64d epoch bump: closed at once, no send after, refused as changed, not stored', async () => {
        const state = stateFor()
        const id = nextId()
        beginRunServerClients(state, 'ws')
        const gate = deferred<void>()
        const server = makeServer({ initialize: gate.promise })
        const pending = start(state, 'ws', id, server)
        await vi.waitFor(() => expect(server.calls).toHaveLength(1))

        invalidateServerClients(id)
        expect(server.transports[0].closed).toBe(true)
        gate.resolve()

        expect(await pending).toEqual({ refused: 'changed' })
        expect(server.calls).toHaveLength(1)
        expect(getRunServerClient(state, `wsmcp:http/${id}/h`)).toBeNull()
        endRunServerClients(state)
    })

    test('T64d0 an epoch bump after the stamp refuses before build', async () => {
        const state = stateFor()
        const id = nextId()
        beginRunServerClients(state, 'ws')
        const stamp = readServerStamp(id, 'ws')
        invalidateServerClients(id)
        const server = makeServer()

        const created = await createRunServerClient(state, { url: `wsmcp:http/${id}/h`, entryId: id, stamp, build: server.build, connect, budget: new AbortController().signal })

        expect(created).toEqual({ refused: 'changed' })
        expect(server.builds()).toBe(0)
        expect(server.calls).toHaveLength(0)
        const fresh = await start(state, 'ws', id, server)
        expect(fresh).toMatchObject({ ok: true })
        endRunServerClients(state)
    })

    test('T64d0 a workspace epoch bump after the stamp refuses before build; another workspace is unaffected', async () => {
        const state = stateFor()
        const id = nextId()
        beginRunServerClients(state, 'ws')
        const stamp = readServerStamp(id, 'ws')
        invalidateServerClients(id, { workspaceId: 'ws' })
        const server = makeServer()

        const created = await createRunServerClient(state, { url: `wsmcp:http/${id}/h`, entryId: id, stamp, build: server.build, connect, budget: new AbortController().signal })
        expect(created).toEqual({ refused: 'changed' })
        expect(server.builds()).toBe(0)
        expect(server.calls).toHaveLength(0)

        const otherState = stateFor()
        beginRunServerClients(otherState, 'other')
        expect(await start(otherState, 'other', id, server)).toMatchObject({ ok: true })
        endRunServerClients(state)
        endRunServerClients(otherState)
    })

    test('a bump of an unrelated entry does not refuse', async () => {
        const state = stateFor()
        const id = nextId()
        beginRunServerClients(state, 'ws')
        const stamp = readServerStamp(id, 'ws')
        invalidateServerClients(nextId())
        const server = makeServer()
        const created = await createRunServerClient(state, { url: `wsmcp:http/${id}/h`, entryId: id, stamp, build: server.build, connect, budget: new AbortController().signal })
        expect(created).toMatchObject({ ok: true })
        endRunServerClients(state)
    })
})

describe('T54b a scoped disable', () => {
    test('closes the disabled workspace\'s client; the other workspace keeps its client and its pending creation', async () => {
        const id = nextId()
        const stateA = stateFor()
        const stateB = stateFor()
        beginRunServerClients(stateA, 'A')
        beginRunServerClients(stateB, 'B')
        const serverA = makeServer()
        await start(stateA, 'A', id, serverA)
        expect(getRunServerClient(stateA, `wsmcp:http/${id}/h`)).not.toBeNull()

        const gate = deferred<void>()
        const serverB = makeServer({ initialize: gate.promise })
        const pendingB = start(stateB, 'B', id, serverB)
        await vi.waitFor(() => expect(serverB.calls).toHaveLength(1))

        invalidateServerClients(id, { workspaceId: 'A' })

        expect(serverA.transports[0].closed).toBe(true)
        expect(getRunServerClient(stateA, `wsmcp:http/${id}/h`)).toBeNull()
        expect(serverB.transports[0].closed).toBe(false)
        gate.resolve()
        expect(await pendingB).toMatchObject({ ok: true })
        expect(getRunServerClient(stateB, `wsmcp:http/${id}/h`)).not.toBeNull()
        endRunServerClients(stateA)
        endRunServerClients(stateB)
    })

    test('an unscoped invalidation closes the entry in every workspace', async () => {
        const id = nextId()
        const stateA = stateFor()
        const stateB = stateFor()
        beginRunServerClients(stateA, 'A')
        beginRunServerClients(stateB, 'B')
        const server = makeServer()
        await start(stateA, 'A', id, server)
        await start(stateB, 'B', id, server)

        invalidateServerClients(id)

        expect(server.transports.map((transport) => transport.closed)).toEqual([true, true])
        endRunServerClients(stateA)
        endRunServerClients(stateB)
    })
})

describe('T61 closing the transport during a pending initialize', () => {
    test('zero further sends and nothing stored', async () => {
        const state = stateFor()
        const id = nextId()
        beginRunServerClients(state, 'ws')
        const gate = deferred<void>()
        const server = makeServer({ initialize: gate.promise })
        const pending = start(state, 'ws', id, server)
        await vi.waitFor(() => expect(server.calls).toHaveLength(1))

        server.transports[0].close()
        gate.resolve()

        expect(await pending).toBeNull()
        expect(server.calls).toHaveLength(1)
        expect(getRunServerClient(state, `wsmcp:http/${id}/h`)).toBeNull()
        endRunServerClients(state)
    })
})

describe('T64e a call that waits for an event ends on invalidation', () => {
    test('an SSE-mode tools/call that never gets its event is raced against the transport close', async () => {
        const state = stateFor()
        const id = nextId()
        beginRunServerClients(state, 'ws')
        const calls: SeamCall[] = []
        const encoder = new TextEncoder()
        let controller: ReadableStreamDefaultController<Uint8Array> | null = null
        const frame = (event: string, data: string) => controller?.enqueue(encoder.encode(`event: ${event}\ndata: ${data}\n\n`))
        const fetch = (async (url: string, arg: Parameters<typeof libraryNativeFetch>[1]) => {
            const body = arg.body ? JSON.parse(arg.body) as { id?: string, method?: string } : {}
            calls.push({ url, method: arg.method, rpc: body.method })
            if (arg.method === 'GET') {
                return new Response(new ReadableStream<Uint8Array>({ start(c) { controller = c; frame('endpoint', '/messages') } }), {
                    status: 200,
                    headers: { 'Content-Type': 'text/event-stream' },
                })
            }
            if (url === URL_OK) {
                return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } })
            }
            if (body.id !== undefined && body.method === 'initialize') {
                frame('message', JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 's', version: '1' } } }))
            }
            if (body.id !== undefined && body.method === 'tools/list') {
                frame('message', JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { tools: [{ name: 'echo', inputSchema: {} }] } }))
            }
            return new Response('Accepted', { status: 202 })
        }) as typeof libraryNativeFetch
        const created = await createRunServerClient(state, {
            url: `wsmcp:http/${id}/h`,
            entryId: id,
            stamp: readServerStamp(id, 'ws'),
            build: () => {
                const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false }, { fetch, isTauri: true })
                return { transport, client: new MCPClient(URL_OK, { send: transport.send, oauth: 'off' }) }
            },
            connect,
            budget: new AbortController().signal,
        })
        expect(created).toMatchObject({ ok: true })
        const entry = getRunServerClient(state, `wsmcp:http/${id}/h`)!
        const sendsBefore = calls.length

        const link = linkedAbort(state.signal, entry.transport.closedSignal)
        const waiting = raceAbort(link.signal, () => entry.client.callTool('echo', {}), { label: 'test call' })
        await vi.waitFor(() => expect(calls.length).toBe(sendsBefore + 1))
        invalidateServerClients(id)

        expect(await waiting).toEqual({ settled: false })
        expect(calls.length).toBe(sendsBefore + 1)
        link.dispose()
        endRunServerClients(state)
    })
})

describe('serverChangedInRun (MC-8684)', () => {
    test('an unscoped and a scoped invalidation each mark that entry for every active run in scope, held client or not', () => {
        const id = nextId()
        const inWs1 = stateFor()
        const inWs2 = stateFor()
        beginRunServerClients(inWs1, 'ws1')
        beginRunServerClients(inWs2, 'ws2')

        expect(serverChangedInRun(inWs1, id)).toBe(false)
        invalidateServerClients(id, { workspaceId: 'ws1' })
        expect(serverChangedInRun(inWs1, id)).toBe(true)
        expect(serverChangedInRun(inWs2, id)).toBe(false)
        expect(serverChangedInRun(inWs1, nextId())).toBe(false)

        invalidateServerClients(id)
        expect(serverChangedInRun(inWs2, id)).toBe(true)
        endRunServerClients(inWs1)
        endRunServerClients(inWs2)
    })

    test('a run that begins after the invalidation is not marked, and an ended run reports nothing', () => {
        const id = nextId()
        invalidateServerClients(id)
        const later = stateFor()
        beginRunServerClients(later, 'ws1')
        expect(serverChangedInRun(later, id)).toBe(false)

        invalidateServerClients(id)
        expect(serverChangedInRun(later, id)).toBe(true)
        endRunServerClients(later)
        expect(serverChangedInRun(later, id)).toBe(false)
        expect(serverChangedInRun(stateFor(), id)).toBe(false)
    })
})
