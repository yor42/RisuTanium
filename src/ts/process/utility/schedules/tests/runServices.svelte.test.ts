/**
 * The picked servers of one scheduled run (`createRunServices`): what connects, what is offered, what each failure is called and
 * what the report counts. New rule, no pre-fix base: the object does not exist there.
 *
 * Real: the object, the address and key checks, the transport, `MCPClient`, the record writers. MOCKED: the platform flags,
 * `nodeCaps` and the library route's capability read, the scripted `fetch` that stands in for the server route, the vault, the alert and global API modules.
 * A sign-in server also has: the runner-page check, a scripted page `fetch` standing in for the server's sign-in route, and a
 * stored key read that can be made to fail.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'

vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
    } as typeof import('../../../../stores.svelte')
})

const h = vi.hoisted(() => ({ privateProxy: false, libraryProxy: true, vaultReads: 0, dialogs: [] as string[], runner: false, sealed: false }))

// The real capability read imports the platform and the node storage modules on every request; two servers connecting side by
// side race those imports past their mocks under this test runner, so the two reads are answered here.
vi.mock(import('../../../../network/untrustedFetch'), async (importOriginal) => ({
    ...await importOriginal(),
    nodeLibraryCaps: async () => (h.libraryProxy ? { ok: true, workspace: true, libraryProxy: true, privateProxy: h.privateProxy, scheduleRunner: false, serverClockOffset: 0, workspaceUndo: 'default' } : null),
    nodeLibraryAvailable: async () => h.libraryProxy,
}))
vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../../globalApi.svelte', () => ({
    fetchNative: vi.fn(),
    globalFetch: vi.fn(),
    openURL: vi.fn(),
    addFetchLog: vi.fn(() => ({ success: true, response: '' })),
    fetchLogRedactor: () => (_field: string, text: string) => text,
}))
vi.mock('../../../../alert', () => ({
    alertInput: vi.fn(async () => ''),
    alertError: vi.fn(),
    waitUnreadNotice: vi.fn(async () => {}),
    alertConfirm: vi.fn(async (message: string) => { h.dialogs.push(message); return false }),
}))
vi.mock('../../../../util', () => ({ sleep: async () => {} }))
vi.mock('../../../../platform', () => ({ isTauri: false, isNodeServer: true }))
vi.mock('../../../../storage/nodeStorage', () => ({
    nodeCaps: async () => ({ ok: true, workspace: true, libraryProxy: h.libraryProxy, privateProxy: h.privateProxy, serverClockOffset: 0, mcpTokens: true }),
    nodeServerAuthHeader: async () => 'auth',
}))
vi.mock('../../../../storage/tauriByteTransport', () => ({ isAndroidTransport: () => false }))
vi.mock(import('../runnerPage'), async (importOriginal) => ({ ...await importOriginal(), isRunnerPage: () => h.runner }))
vi.mock(import('../../../../connections/keyAccess'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        connectionKey: async (carrier: Parameters<typeof actual.connectionKey>[0]) => {
            if (h.sealed) {
                const { VaultKeyUnavailableError } = await import('../../../../connections/keyVaultStore.svelte')
                throw new VaultKeyUnavailableError('synthetic')
            }
            return await actual.connectionKey(carrier)
        },
    }
})
vi.mock('src/ts/android/keyVault', () => ({
    wrapKey: vi.fn((plain: string) => Promise.resolve({ ok: true as const, value: Buffer.from('ENV:' + Buffer.from(plain).toString('hex')).toString('base64') })),
    unwrapKey: vi.fn((envelope: string) => {
        h.vaultReads += 1
        return Promise.resolve({ ok: true as const, value: Buffer.from(Buffer.from(envelope, 'base64').toString().slice(4), 'hex').toString() })
    }),
    watchdogFired: () => false,
}))

import { DBState } from '../../../../stores.svelte'
import { NativeDestinationError } from '../../../../network/untrustedFetch'
import { openURL } from '../../../../globalApi.svelte'
import { resetVaultStoreForTest } from '../../../../connections/keyVaultStore.svelte'
import { writeServerRecord, type OAuthBinding } from '../../../mcp/library/mcpServerModel.svelte'
import { MCP_LIMIT_DEFAULTS, resetMcpLimitsForTests, setMcpLimit } from '../../../mcp/mcpLimits'
import { resetOAuthStoreForTests } from '../../../mcp/library/mcpOAuthStore'
import { createRunServices, SERVICE_CALL_BUDGET_MS, type RunServices, type RunServicesSeams } from '../runServices'
import type { ScheduleArmAuth } from '../scheduleState'
import {
    addHttp, armOf, bytesTo, callsTo, connectionKey, fetchSeam, gate, json, originOf, pickOf, recordOf, resetWire, resultOf, sentMethods,
    sseServer, streamable, textResult, tool, urlOf, wire,
} from './runServicesRig'

let controller: AbortController
let current: ScheduleArmAuth | null
let made: RunServices[]
const readAuth = async (): Promise<ScheduleArmAuth | null> => current

/** The object as the runner makes it: created, then handed the first arm read. */
function make(seams: RunServicesSeams = {}): RunServices {
    const services = createRunServices(controller.signal, { fetch: fetchSeam, connectionKey, ...seams })
    services.sync(current)
    made.push(services)
    return services
}

const rowsOf = (services: RunServices) => services.report()?.servers ?? []
const whyOf = (services: RunServices, name: string) => rowsOf(services).find((row) => row.name === name)?.why
const toolNames = (tools: Array<{ name: string }>) => tools.map((entry) => entry.name)
const textOf = (answer: { content: Array<{ type: string, text?: string }> }) => answer.content.map((part) => part.text ?? '').join('')

beforeEach(() => {
    resetVaultStoreForTest()
    resetOAuthStoreForTests()
    resetWire()
    DBState.db = {} as unknown as Database
    h.privateProxy = false
    h.libraryProxy = true
    h.vaultReads = 0
    h.dialogs.length = 0
    h.runner = false
    h.sealed = false
    controller = new AbortController()
    current = null
    made = []
    vi.stubGlobal('document', new EventTarget())
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    for (const services of made) {
        services.close()
    }
    vi.useRealTimers()
    resetOAuthStoreForTests()
    resetVaultStoreForTest()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('the report before and without servers', () => {
    test('a readable arm with no pick has no member; an arm never read says so', () => {
        current = { tools: true, files: false }
        expect(make().report()).toBeNull()

        current = null
        expect(make().report()).toEqual({ v: 1, servers: [], unread: true })
    })

    test('the rows are the picks of the first readable read, in library order, and later reads add none', () => {
        addHttp('one', 'First')
        addHttp('two', 'Second')
        current = armOf('two')
        const services = make()
        services.sync(armOf('one', 'two'))

        expect(rowsOf(services)).toEqual([{ name: 'Second', calls: 0, failed: 0, bytes: 0, why: 'not-tried' }])

        current = armOf('two', 'one')
        expect(rowsOf(make()).map((row) => row.name)).toEqual(['First', 'Second'])
    })
})

describe('T9 a revoke before the first connection', () => {
    test('a pick removed while the key is read sends nothing and reads turned-off', async () => {
        addHttp('one', 'Alpha', { slots: [{ slot: 'k', use: 'bearer' }] })
        wire.keys.set('mcp:one:k', 'own-key')
        wire.handlers.set(originOf('one'), streamable())
        current = armOf('one')
        const key = gate()
        const services = make({ connectionKey: async (carrier) => { await key.wait; return await connectionKey(carrier as { id: string }) } })
        const opening = services.open(readAuth)
        await vi.waitFor(() => expect(h.dialogs).toEqual([]))

        current = { tools: true, files: false }
        key.open()

        expect(await opening).toEqual([])
        expect(wire.calls).toHaveLength(0)
        expect(whyOf(services, 'Alpha')).toBe('turned-off')
    })

    test('an arm that cannot be read before the first connection sends nothing', async () => {
        addHttp('one', 'Alpha')
        wire.handlers.set(originOf('one'), streamable())
        current = armOf('one')
        const services = make()
        current = null

        expect(await services.open(readAuth)).toEqual([])
        expect(wire.calls).toHaveLength(0)
        expect(whyOf(services, 'Alpha')).toBe('permission-unread')
    })
})

describe('T10 a revoke during the listing', () => {
    async function heldListing(change: () => void) {
        addHttp('one', 'Alpha')
        const held = gate()
        wire.handlers.set(originOf('one'), streamable({ list: async (call) => { await held.wait; return resultOf(call, { tools: [tool('a_tool')] }) } }))
        current = armOf('one')
        const services = make()
        const opening = services.open(readAuth)
        await vi.waitFor(() => expect(sentMethods('one')).toContain('tools/list'))
        change()
        held.open()
        return { services, offered: await opening }
    }

    test('a pick removed while tools/list is held offers no tool and closes the server', async () => {
        const { services, offered } = await heldListing(() => { current = { tools: true, files: false } })

        expect(offered).toEqual([])
        expect(services.ready(urlOf('one'))).toBe(false)
        expect(whyOf(services, 'Alpha')).toBe('turned-off')
    })

    test('an unreadable second read offers no tool', async () => {
        const { services, offered } = await heldListing(() => { current = null })

        expect(offered).toEqual([])
        expect(services.ready(urlOf('one'))).toBe(false)
        expect(whyOf(services, 'Alpha')).toBe('permission-unread')
    })

    test('a record edited while tools/list is held offers no tool and reads changed', async () => {
        const { services, offered } = await heldListing(() => { recordOf('one').rev = 'b'.repeat(32) })

        expect(offered).toEqual([])
        expect(whyOf(services, 'Alpha')).toBe('changed')
    })
})

describe('T11 a revoke closes an open legacy stream', () => {
    test('after the read that drops the pick, a server ping is not answered', async () => {
        addHttp('one', 'Alpha', { slots: [{ slot: 'k', use: 'bearer' }] })
        wire.keys.set('mcp:one:k', 'own-key')
        const sse = sseServer()
        wire.handlers.set(originOf('one'), sse.handler)
        current = armOf('one')
        const services = make()
        expect(toolNames(await services.open(readAuth))).toEqual(['a_tool'])

        const before = wire.calls.length
        sse.push('message', { jsonrpc: '2.0', id: 'ping-1', method: 'ping' })
        await vi.waitFor(() => expect(wire.calls.length).toBe(before + 1))

        services.sync({ tools: true, files: false })
        const after = wire.calls.length
        sse.push('message', { jsonrpc: '2.0', id: 'ping-2', method: 'ping' })
        await new Promise((resolve) => setTimeout(resolve, 20))

        expect(wire.calls.length).toBe(after)
        expect(whyOf(services, 'Alpha')).toBe('turned-off')
    })
})

describe('T17 a ping answer is not the call', () => {
    test.each([
        ['is answered 401', () => new Response('no', { status: 401 })],
        ['throws', () => { throw new TypeError('down') }],
    ])('during a good SSE call a ping answer that %s leaves the call a success and keeps the server', async (_label, fail) => {
        addHttp('one', 'Alpha', { slots: [{ slot: 'k', use: 'bearer' }] })
        wire.keys.set('mcp:one:k', 'own-key')
        let finish: () => void = () => { }
        const sse = sseServer({
            onPost: (call, send, push) => {
                if (call.rpc === 'tools/call') {
                    finish = () => send(textResult('done'))
                    push('message', { jsonrpc: '2.0', id: 'ping-1', method: 'ping' })
                    return new Response('Accepted', { status: 202 })
                }
                if (call.rpc === undefined && call.id === 'ping-1') {
                    setTimeout(() => finish(), 5)
                    return fail()
                }
                return null
            },
        })
        wire.handlers.set(originOf('one'), sse.handler)
        current = armOf('one')
        const services = make()
        await services.open(readAuth)

        const answer = await services.call(urlOf('one'), 'a_tool', {})

        expect(answer).toEqual({ content: [{ type: 'text', text: 'done' }] })
        expect(services.ready(urlOf('one'))).toBe(true)
        expect(rowsOf(services)[0]).toMatchObject({ calls: 1, failed: 0 })
        expect(rowsOf(services)[0].why).toBeUndefined()
    })
})

describe('T18 the time limit of a call', () => {
    test('a call without an answer ends at 120 s and drops the server as timed-out', async () => {
        addHttp('one', 'Alpha')
        wire.handlers.set(originOf('one'), streamable({ call: () => new Promise<Response>(() => { }) }))
        current = armOf('one')
        const services = make()
        await services.open(readAuth)

        vi.useFakeTimers()
        let answer: unknown = null
        void services.call(urlOf('one'), 'a_tool', {}).then((value) => { answer = value })
        await vi.advanceTimersByTimeAsync(SERVICE_CALL_BUDGET_MS - 1_000)
        expect(answer).toBeNull()
        await vi.advanceTimersByTimeAsync(1_000)

        expect(SERVICE_CALL_BUDGET_MS).toBe(120_000)
        expect(answer).toMatchObject({ outcome: 'refused' })
        expect(rowsOf(services)[0]).toMatchObject({ calls: 1, failed: 1, why: 'timed-out' })
    })

    test('an event stream that ends before the result goes out as timed-out at the limit', async () => {
        addHttp('one', 'Alpha')
        const cutStream = (): Response => new Response(new ReadableStream<Uint8Array>({ start: (controller) => controller.close() }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
        wire.handlers.set(originOf('one'), streamable({ call: cutStream }))
        current = armOf('one')
        const services = make()
        await services.open(readAuth)

        vi.useFakeTimers()
        let answer: unknown = null
        void services.call(urlOf('one'), 'a_tool', {}).then((value) => { answer = value })
        await vi.advanceTimersByTimeAsync(SERVICE_CALL_BUDGET_MS - 1_000)
        expect(answer).toBeNull()
        await vi.advanceTimersByTimeAsync(1_000)

        expect(answer).toMatchObject({ outcome: 'refused' })
        expect(rowsOf(services)[0]).toMatchObject({ calls: 1, failed: 1, why: 'timed-out' })
    })
})

describe('T19 each listing reason, with a healthy second server listed', () => {
    type Case = {
        why: string
        arrange: () => void
        /** Requests the failing server receives, when the rule is that none is sent. */
        sends?: number
    }
    const bearer = { slots: [{ slot: 'k', use: 'bearer' as const }] }
    const answering = (handler: Parameters<typeof wire.handlers.set>[1], input: Parameters<typeof addHttp>[2] = {}) => () => {
        addHttp('bad', 'Bad', input)
        wire.keys.set('mcp:bad:k', 'own-key')
        wire.handlers.set(originOf('bad'), handler)
    }
    const status = (code: number) => () => new Response('no', { status: code })

    const CASES: Array<[string, Case]> = [
        ['a request that throws', { why: 'unreachable', arrange: answering(() => { throw new TypeError('down') }) }],
        ['a private destination the route refuses', { why: 'private-address', arrange: answering(() => { throw new NativeDestinationError('blocked-private', 'private.example.invalid', 'refused') }) }],
        ['a refused redirect', { why: 'bad-address', arrange: answering(() => { throw new NativeDestinationError('redirect-refused', 'redirect.example.invalid', 'refused') }) }],
        ['401 with its own key', { why: 'key-rejected', arrange: answering(status(401), bearer) }],
        ['403 with its own key', { why: 'key-rejected', arrange: answering(status(403), bearer) }],
        ['401 with no key', { why: 'sign-in', arrange: answering(status(401)) }],
        ['403 with no key', { why: 'server-error', arrange: answering(status(403)) }],
        ['500', { why: 'server-error', arrange: answering(status(500)) }],
        ['a failed handshake', { why: 'server-error', arrange: answering(streamable({ init: (call) => resultOf(call, {}) })) }],
        ['a JSON-RPC error on tools/list', { why: 'server-error', arrange: answering(streamable({ list: (call) => json({ jsonrpc: '2.0', id: call.id, error: { code: -32000, message: 'no' } }) })) }],
        ['no usable tool', { why: 'no-tools', arrange: answering(streamable({ tools: [] })) }],
        ['a key that is absent', { why: 'key-missing', arrange: () => { addHttp('bad', 'Bad', bearer); wire.handlers.set(originOf('bad'), streamable()) }, sends: 0 }],
        ['a ${NAME} key', { why: 'key-missing', arrange: () => { answering(streamable(), bearer)(); wire.keys.set('mcp:bad:k', '${RISU_X_KEY}') }, sends: 0 }],
        ['a ${NAME} header value', { why: 'key-missing', arrange: () => { answering(streamable(), { slots: [{ slot: 'k', use: 'header', header: 'X-Key' }] })(); wire.keys.set('mcp:bad:k', '${RISU_X_KEY}') }, sends: 0 }],
        ['a ${NAME} address query', { why: 'key-missing', arrange: answering(streamable(), { url: `${originOf('bad')}/mcp?t=%24%7BRISU_X_KEY%7D` }), sends: 0 }],
        ['a local program', {
            why: 'program',
            arrange: () => {
                addHttp('bad', 'Bad')
                const record = recordOf('bad') as unknown as Record<string, unknown>
                record.kind = 'stdio'
                delete record.http
                record.stdio = { command: 'run', args: [], env: [] }
            },
            sends: 0,
        }],
    ]

    test.each(CASES)('%s is %s', async (_label, one) => {
        addHttp('good', 'Good')
        wire.handlers.set(originOf('good'), streamable({ tools: [tool('good_tool')] }))
        one.arrange()
        current = armOf('good', 'bad')
        const services = make()

        const offered = await services.open(readAuth)

        expect(toolNames(offered)).toEqual(['good_tool'])
        expect(whyOf(services, 'Bad')).toBe(one.why)
        expect(whyOf(services, 'Good')).toBe('not-needed')
        expect(h.dialogs).toEqual([])
        if (one.sends !== undefined) {
            expect(callsTo('bad')).toHaveLength(one.sends)
        }
    })

    test('a removed record, another hash, and a listing past the budget', async () => {
        addHttp('good', 'Good')
        addHttp('moved', 'Moved')
        addHttp('slow', 'Slow')
        wire.handlers.set(originOf('good'), streamable())
        wire.handlers.set(originOf('slow'), () => new Promise<Response>(() => { }))
        current = { tools: true, files: false, services: [pickOf('good'), { id: 'moved', hash: 'f'.repeat(64) }, pickOf('slow'), { id: 'gone', hash: 'f'.repeat(64) }] }
        const services = make({ listingBudgetMs: 50 })

        expect(toolNames(await services.open(readAuth))).toEqual(['a_tool'])
        expect(rowsOf(services).map((row) => [row.name, row.why])).toEqual([
            ['Good', 'not-needed'], ['Moved', 'changed'], ['Slow', 'timed-out'], ['', 'removed'],
        ])
        expect(callsTo('moved')).toHaveLength(0)
    })

    test('the user\'s own tool limits decide what a scheduled run is offered', async () => {
        onTestFinished(async () => {
            await setMcpLimit('toolsPerServer', MCP_LIMIT_DEFAULTS.toolsPerServer)
            await setMcpLimit('toolsPerReply', MCP_LIMIT_DEFAULTS.toolsPerReply)
            resetMcpLimitsForTests()
        })
        await setMcpLimit('toolsPerServer', 2)
        await setMcpLimit('toolsPerReply', 3)
        addHttp('one', 'Alpha')
        addHttp('two', 'Beta')
        wire.handlers.set(originOf('one'), streamable({ tools: ['a0', 'a1', 'a2'].map(tool) }))
        wire.handlers.set(originOf('two'), streamable({ tools: ['b0', 'b1'].map(tool) }))
        current = armOf('one', 'two')

        expect(toolNames(await make().open(readAuth))).toEqual(['a0', 'a1', 'b0'])
    })

    test('without the server route every server is unreachable and nothing is sent', async () => {
        h.libraryProxy = false
        addHttp('one', 'Alpha')
        current = armOf('one')
        const services = make()

        expect(await services.open(readAuth)).toEqual([])
        expect(whyOf(services, 'Alpha')).toBe('unreachable')
        expect(wire.calls).toHaveLength(0)
    })

    test('a public plain-http address is bad-address and a private one is private-address, with no request', async () => {
        addHttp('public', 'Public')
        addHttp('private', 'Private')
        const http = (id: string, url: string) => { recordOf(id).http = { url } }
        http('public', 'http://public.example.invalid/mcp')
        http('private', 'http://192.168.1.5/mcp')
        current = armOf('public', 'private')
        const services = make()

        await services.open(readAuth)

        expect(whyOf(services, 'Public')).toBe('bad-address')
        expect(whyOf(services, 'Private')).toBe('private-address')
        expect(wire.calls).toHaveLength(0)
    })
})

describe('a sign-in server on the runner page', () => {
    type TokenRequest = Record<string, unknown>
    const tokens = {
        calls: [] as TokenRequest[],
        handler: (() => new Response('')) as (request: TokenRequest) => Response | Promise<Response>,
    }
    const issued = (token: string, extra: Record<string, unknown> = {}): Response => (
        json({ token, minted: true, expiresInMs: 3_600_000, lifetimeMs: 3_600_000, ...extra })
    )
    const dead = (): Response => json({ error: 'gone', code: 'mcp-oauth-dead' }, 409)
    const unavailable = (): Response => json({ error: 'down', code: 'mcp-oauth-unavailable' }, 502)
    const never = (): Promise<Response> => new Promise<Response>(() => { })

    const bindingOf = (id: string, at = 5): OAuthBinding => ({ url: recordOf(id).http!.url, clientId: 'client-1', tokenUrl: 'https://auth.invalid/token', at })

    function signIn(id: string, at = 5, refresh = 'REFRESH-1'): void {
        expect(writeServerRecord(id, { oauth: bindingOf(id, at), values: { refresh, clientSecret: 'SECRET-1' } }, 'oauth-write').ok).toBe(true)
    }

    function addSignedIn(id: string, name: string): void {
        addHttp(id, name)
        signIn(id)
    }

    const authOf = (id: string): Array<string | undefined> => callsTo(id).map((call) => call.headers['Authorization'])
    const afterExpiry = (): void => {
        const later = Date.now() + 2 * 3_600_000
        vi.spyOn(Date, 'now').mockReturnValue(later)
    }

    beforeEach(() => {
        h.runner = true
        tokens.calls.length = 0
        tokens.handler = () => issued(`ACCESS-${tokens.calls.length}`)
        vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
            if (url !== '/api/mcp-oauth/token') {
                throw new TypeError('not scripted')
            }
            const request = JSON.parse(String(init.body)) as TokenRequest
            tokens.calls.push(request)
            return await tokens.handler(request)
        })
    })

    test('R1 is listed and called with the bearer the server gives, and the page saves nothing', async () => {
        addSignedIn('one', 'Alpha')
        wire.handlers.set(originOf('one'), streamable())
        current = armOf('one')
        const before = JSON.stringify(DBState.db)
        const services = make()

        expect(toolNames(await services.open(readAuth))).toEqual(['a_tool'])
        expect(await services.call(urlOf('one'), 'a_tool', {})).toEqual({ content: [{ type: 'text', text: 'ok' }] })

        expect(authOf('one')).toEqual(callsTo('one').map(() => 'Bearer ACCESS-1'))
        expect(sentMethods('one')).toContain('tools/call')
        expect(tokens.calls).toEqual([{ id: 'one', url: `${originOf('one')}/mcp`, clientId: 'client-1', tokenUrl: 'https://auth.invalid/token', at: 5, refresh: 'REFRESH-1', secret: 'SECRET-1' }])
        expect(rowsOf(services)[0]).toMatchObject({ calls: 1, failed: 0 })
        expect(rowsOf(services)[0].why).toBeUndefined()
        expect(JSON.stringify(DBState.db)).toBe(before)
    })

    test('R1 the sign-in is bound to the stored address as written, not to its normalised form', async () => {
        addHttp('one', 'Alpha')
        recordOf('one').http = { url: 'https://ONE.example.invalid:443/mcp' }
        signIn('one')
        wire.handlers.set(originOf('one'), streamable())
        current = armOf('one')

        expect(toolNames(await make().open(readAuth))).toEqual(['a_tool'])
        expect(authOf('one')).toContain('Bearer ACCESS-1')
    })

    test.each([
        ['ended at the provider', dead],
        ['refused by the provider', () => json({ error: 'no', code: 'mcp-oauth-refused' }, 409)],
    ])('R2 a sign-in %s is sign-in: nothing is sent to it and the other server is used', async (_label, answer) => {
        addHttp('good', 'Good')
        addSignedIn('one', 'Alpha')
        wire.handlers.set(originOf('good'), streamable({ tools: [tool('good_tool')] }))
        wire.handlers.set(originOf('one'), streamable())
        tokens.handler = answer
        current = armOf('good', 'one')
        const services = make()

        expect(toolNames(await services.open(readAuth))).toEqual(['good_tool'])
        expect(whyOf(services, 'Alpha')).toBe('sign-in')
        expect(callsTo('one')).toEqual([])
        expect(tokens.calls).toHaveLength(1)
    })

    test('R2 a sign-in with an empty slot is sign-in and asks for no token', async () => {
        addHttp('one', 'Alpha')
        signIn('one', 5, '')
        wire.handlers.set(originOf('one'), streamable())
        current = armOf('one')
        const services = make()

        expect(await services.open(readAuth)).toEqual([])
        expect(whyOf(services, 'Alpha')).toBe('sign-in')
        expect(tokens.calls).toEqual([])
        expect(callsTo('one')).toEqual([])
    })

    test('R3 a failed attempt before the listing is unreachable and nothing is sent', async () => {
        addSignedIn('one', 'Alpha')
        wire.handlers.set(originOf('one'), streamable())
        tokens.handler = unavailable
        current = armOf('one')
        const services = make()

        expect(await services.open(readAuth)).toEqual([])
        expect(whyOf(services, 'Alpha')).toBe('unreachable')
        expect(callsTo('one')).toEqual([])
    })

    test('R3 a failed renewal after a 401 in the middle of a run is unreachable', async () => {
        addSignedIn('one', 'Alpha')
        wire.handlers.set(originOf('one'), streamable({ call: () => new Response('no', { status: 401 }) }))
        tokens.handler = () => (tokens.calls.length === 1 ? issued('ACCESS-1', { minted: false }) : unavailable())
        current = armOf('one')
        const services = make()
        expect(toolNames(await services.open(readAuth))).toEqual(['a_tool'])

        expect(await services.call(urlOf('one'), 'a_tool', {})).toMatchObject({ outcome: 'refused' })

        expect(tokens.calls[1]).toMatchObject({ stale: 'ACCESS-1' })
        expect(whyOf(services, 'Alpha')).toBe('unreachable')
    })

    test('R3 an expired token that cannot be renewed in the middle of a run is unreachable', async () => {
        addSignedIn('one', 'Alpha')
        wire.handlers.set(originOf('one'), streamable())
        current = armOf('one')
        const services = make()
        await services.open(readAuth)
        afterExpiry()
        tokens.handler = unavailable
        const sent = callsTo('one').length

        expect(await services.call(urlOf('one'), 'a_tool', {})).toMatchObject({ outcome: 'refused' })

        expect(whyOf(services, 'Alpha')).toBe('unreachable')
        expect(callsTo('one')).toHaveLength(sent)
    })

    test('R3 a token that does not come within the listing budget is timed-out', async () => {
        addSignedIn('one', 'Alpha')
        wire.handlers.set(originOf('one'), streamable())
        tokens.handler = never
        current = armOf('one')
        const services = make({ listingBudgetMs: 50 })

        expect(await services.open(readAuth)).toEqual([])
        expect(whyOf(services, 'Alpha')).toBe('timed-out')
        expect(callsTo('one')).toEqual([])
    })

    test('a stored key that cannot be read now is key-missing, with no request', async () => {
        addSignedIn('one', 'Alpha')
        wire.handlers.set(originOf('one'), streamable())
        h.sealed = true
        current = armOf('one')
        const services = make()

        expect(await services.open(readAuth)).toEqual([])
        expect(whyOf(services, 'Alpha')).toBe('key-missing')
        expect(tokens.calls).toEqual([])
        expect(callsTo('one')).toEqual([])
    })

    test('a note left by an earlier request does not name a later call that was never refused', async () => {
        addSignedIn('one', 'Alpha')
        const sse = sseServer()
        wire.handlers.set(originOf('one'), sse.handler)
        current = armOf('one')
        const services = make({ callBudgetMs: 50 })
        expect(toolNames(await services.open(readAuth))).toEqual(['a_tool'])
        afterExpiry()
        tokens.handler = dead
        const asked = tokens.calls.length
        sse.push('message', { jsonrpc: '2.0', id: 'ping-1', method: 'ping' })
        await vi.waitFor(() => expect(tokens.calls).toHaveLength(asked + 1))
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(services.ready(urlOf('one'))).toBe(true)
        tokens.handler = never

        expect(await services.call(urlOf('one'), 'a_tool', {})).toMatchObject({ outcome: 'refused' })

        expect(whyOf(services, 'Alpha')).toBe('timed-out')
    })

    test('R4 a freshly minted token the server rejects is sign-in without a second renewal', async () => {
        addSignedIn('one', 'Alpha')
        wire.handlers.set(originOf('one'), () => new Response('no', { status: 401 }))
        current = armOf('one')
        const services = make()

        expect(await services.open(readAuth)).toEqual([])
        expect(whyOf(services, 'Alpha')).toBe('sign-in')
        expect(tokens.calls).toHaveLength(1)
    })

    test('R4 a cached token the server rejects is renewed once, then sign-in', async () => {
        addSignedIn('one', 'Alpha')
        wire.handlers.set(originOf('one'), () => new Response('no', { status: 401 }))
        tokens.handler = () => issued(`ACCESS-${tokens.calls.length}`, { minted: tokens.calls.length > 1 })
        current = armOf('one')
        const services = make()

        expect(await services.open(readAuth)).toEqual([])
        expect(whyOf(services, 'Alpha')).toBe('sign-in')
        expect(tokens.calls).toHaveLength(2)
        expect(authOf('one')).toEqual(['Bearer ACCESS-1', 'Bearer ACCESS-2'])
    })

    test('R5 no dialog or page opens, and no token, address or id is in the report or the console', async () => {
        const ids = ['zzok', 'zzdead', 'zzdown']
        for (const id of ids) {
            addHttp(id, `Name ${id.length}`)
            signIn(id, 5, 'ZZREFRESH')
            wire.handlers.set(originOf(id), streamable({ tools: [tool(`${id.slice(2)}_tool`)] }))
        }
        tokens.handler = (request) => (request.id === 'zzok' ? issued('ZZACCESS') : request.id === 'zzdead' ? dead() : unavailable())
        current = armOf(...ids)
        const services = make()

        await services.open(readAuth)
        await services.call(urlOf('zzok'), 'ok_tool', {})

        const printed = (spies: Array<typeof console.log>): string => (
            spies.flatMap((spy) => vi.mocked(spy).mock.calls.map((args) => args.map(String).join(' '))).join('\n')
        )
        const written = `${JSON.stringify(services.report())}\n${printed([console.warn, console.error])}`
        for (const hidden of ['ZZACCESS', 'ZZREFRESH', 'SECRET-1', 'auth.invalid', 'example.invalid', ...ids]) {
            expect(written).not.toContain(hidden)
        }
        // The client's handshake line names the server's address; no token or secret is printed.
        for (const hidden of ['ZZACCESS', 'ZZREFRESH', 'SECRET-1', 'auth.invalid']) {
            expect(printed([console.log])).not.toContain(hidden)
        }
        expect(h.dialogs).toEqual([])
        expect(openURL).not.toHaveBeenCalled()
    })

    test('R6 a pick removed while a token is awaited in the listing is turned-off and nothing is sent', async () => {
        addSignedIn('one', 'Alpha')
        wire.handlers.set(originOf('one'), streamable())
        const held = gate()
        tokens.handler = async () => { await held.wait; return issued('ACCESS-1') }
        current = armOf('one')
        const services = make()
        const opening = services.open(readAuth)
        await vi.waitFor(() => expect(tokens.calls).toHaveLength(1))

        current = { tools: true, files: false }
        services.sync(current)
        held.open()

        expect(await opening).toEqual([])
        expect(whyOf(services, 'Alpha')).toBe('turned-off')
        expect(callsTo('one')).toEqual([])
    })

    test.each(['stopped', 'unticked'] as const)('R6 a call %s while its token is awaited sends no tool call', async (how) => {
        addSignedIn('one', 'Alpha')
        wire.handlers.set(originOf('one'), streamable())
        current = armOf('one')
        const services = make()
        await services.open(readAuth)
        afterExpiry()
        const held = gate()
        tokens.handler = async () => { await held.wait; return issued('ACCESS-2') }
        const calling = services.call(urlOf('one'), 'a_tool', {})
        await vi.waitFor(() => expect(tokens.calls).toHaveLength(2))

        if (how === 'stopped') {
            controller.abort()
        } else {
            services.sync({ tools: true, files: false })
        }
        const answered = await calling
        held.open()

        // Unticked, the call had already reached the client, so it may read as a closed connection.
        expect(how === 'stopped' ? ['stopped'] : ['refused', 'error']).toContain(answered.outcome)
        expect(sentMethods('one')).not.toContain('tools/call')
        expect(whyOf(services, 'Alpha')).toBe(how === 'stopped' ? undefined : 'turned-off')
    })

    test('R7 a pick made before the sign-in works, and still after a second sign-in', async () => {
        addHttp('one', 'Alpha')
        current = armOf('one')
        wire.handlers.set(originOf('one'), streamable())
        signIn('one')
        expect(toolNames(await make().open(readAuth))).toEqual(['a_tool'])

        signIn('one', 9, 'REFRESH-9')
        expect(toolNames(await make().open(readAuth))).toEqual(['a_tool'])
        expect(tokens.calls.at(-1)).toMatchObject({ at: 9, refresh: 'REFRESH-9' })
    })
})

describe('T21 names and caps', () => {
    test('a built-in name is left out though this run does not offer it, and the first server of the library wins a shared name', async () => {
        addHttp('one', 'Alpha')
        addHttp('two', 'Beta')
        const held = gate()
        wire.handlers.set(originOf('one'), streamable({ list: async (call) => { await held.wait; return resultOf(call, { tools: [tool('folder_write'), tool('delegate_task'), tool('shared'), tool('own_one')] }) } }))
        wire.handlers.set(originOf('two'), streamable({ tools: [tool('shared'), tool('current_time'), tool('own_two')] }))
        current = armOf('two', 'one')
        const services = make()
        const opening = services.open(readAuth)
        await vi.waitFor(() => expect(sentMethods('two')).toContain('tools/list'))
        held.open()
        const offered = await opening

        expect(toolNames(offered)).toEqual(['shared', 'own_one', 'own_two'])
        expect(offered[0].mcpURL).toBe(urlOf('one'))
        expect(rowsOf(services).map((row) => [row.name, row.left])).toEqual([['Alpha', 2], ['Beta', 2]])
    })

    test('the run cap of 128 tools holds, and a server left with none reads no-tools', async () => {
        const ids = ['one', 'two', 'three']
        for (const id of ids) {
            addHttp(id, id)
            wire.handlers.set(originOf(id), streamable({ tools: Array.from({ length: 70 }, (_unused, i) => tool(`${id}_${i}`)) }))
        }
        current = armOf(...ids)
        const services = make()

        const offered = await services.open(readAuth)

        expect(offered).toHaveLength(128)
        expect(rowsOf(services).map((row) => [row.left, row.why])).toEqual([[6, 'not-needed'], [6, 'not-needed'], [70, 'no-tools']])
    })
})

describe('T23 one row per pick', () => {
    test('calls, failures and bytes are counted per server, whatever became of it', async () => {
        const ids = ['good', 'flaw', 'rpc', 'dead', 'gone', 'idle']
        for (const id of ids) {
            addHttp(id, id)
        }
        wire.handlers.set(originOf('good'), streamable({ tools: [tool('good_tool')] }))
        wire.handlers.set(originOf('flaw'), streamable({ tools: [tool('flaw_tool')], call: (call) => resultOf(call, { isError: true, content: [{ type: 'text', text: 'broke' }] }) }))
        wire.handlers.set(originOf('rpc'), streamable({ tools: [tool('rpc_tool')], call: (call) => json({ jsonrpc: '2.0', id: call.id, error: { code: -32000, message: 'no' } }) }))
        wire.handlers.set(originOf('dead'), streamable({ tools: [tool('dead_tool')], call: () => { throw new TypeError('down') } }))
        wire.handlers.set(originOf('gone'), streamable({ tools: [tool('gone_tool')] }))
        wire.handlers.set(originOf('idle'), streamable({ tools: [tool('idle_tool')] }))
        current = armOf(...ids)
        const services = make()
        await services.open(readAuth)
        const multiByte = { text: '한글 éè 😀'.repeat(4) }

        for (const id of ['good', 'good', 'flaw', 'rpc', 'dead', 'gone']) {
            await services.call(urlOf(id), `${id}_tool`, multiByte)
        }
        services.sync(armOf(...ids.filter((id) => id !== 'gone')))

        const rows = rowsOf(services)
        expect(rows.map((row) => [row.name, row.calls, row.failed, row.why])).toEqual([
            ['good', 2, 0, undefined], ['flaw', 1, 1, undefined], ['rpc', 1, 1, undefined], ['dead', 1, 1, 'unreachable'],
            ['gone', 1, 0, 'turned-off'], ['idle', 0, 0, 'not-needed'],
        ])
        expect(rows[0].tools).toEqual([{ name: 'good_tool', calls: 2, failed: 0 }])
        for (const row of rows) {
            expect(row.bytes, row.name).toBe(bytesTo(row.name))
        }
        expect(bytesTo('good')).toBeGreaterThan(callsTo('good').reduce((sum, call) => sum + (call.body ?? '').length, 0))
    })

    test('the text the model hears for an isError result, a JSON-RPC error and a dead server', async () => {
        for (const id of ['flaw', 'rpc', 'dead']) {
            addHttp(id, id)
        }
        wire.handlers.set(originOf('flaw'), streamable({ tools: [tool('flaw_tool')], call: (call) => resultOf(call, { isError: true, content: [{ type: 'text', text: 'broke' }] }) }))
        wire.handlers.set(originOf('rpc'), streamable({ tools: [tool('rpc_tool')], call: (call) => json({ jsonrpc: '2.0', id: call.id, error: { code: -32000, message: 'no' } }) }))
        wire.handlers.set(originOf('dead'), streamable({ tools: [tool('dead_tool')], call: () => { throw new TypeError('down') } }))
        current = armOf('flaw', 'rpc', 'dead')
        const services = make()
        await services.open(readAuth)

        const flaw = await services.call(urlOf('flaw'), 'flaw_tool', {})
        const rpc = await services.call(urlOf('rpc'), 'rpc_tool', {})
        const dead = await services.call(urlOf('dead'), 'dead_tool', {})
        const again = await services.call(urlOf('dead'), 'dead_tool', {})

        expect([flaw.outcome, textOf(flaw)]).toEqual([undefined, 'broke'])
        expect([rpc.outcome, textOf(rpc)]).toEqual(['error', 'Error calling rpc_tool: {"code":-32000,"message":"no"}'])
        expect([dead.outcome, textOf(dead)]).toEqual(['refused', 'Error calling dead_tool: the server did not answer.'])
        expect(textOf(again)).toBe('Tool dead_tool was not run: its server is not available for the rest of this run.')
    })
})

describe('T26 a Stop or the time limit during the listing', () => {
    test('a connected server and a waiting one are not-tried, a failed one keeps its reason, and every client is closed', async () => {
        for (const id of ['up', 'wait', 'fail']) {
            addHttp(id, id, { slots: [{ slot: 'k', use: 'bearer' }] })
            wire.keys.set(`mcp:${id}:k`, 'own-key')
        }
        const sse = sseServer()
        wire.handlers.set(originOf('up'), sse.handler)
        wire.handlers.set(originOf('wait'), () => new Promise<Response>(() => { }))
        wire.handlers.set(originOf('fail'), () => new Response('no', { status: 401 }))
        current = armOf('up', 'wait', 'fail')
        const services = make()
        const opening = services.open(readAuth)
        await vi.waitFor(() => expect(sentMethods('up')).toContain('tools/list'))
        await vi.waitFor(() => expect(whyOf(services, 'fail')).toBe('key-rejected'))

        controller.abort()

        expect(await opening).toEqual([])
        expect(rowsOf(services).map((row) => [row.name, row.why])).toEqual([['up', 'not-tried'], ['wait', 'not-tried'], ['fail', 'key-rejected']])
        const after = wire.calls.length
        sse.push('message', { jsonrpc: '2.0', id: 'ping-1', method: 'ping' })
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(wire.calls.length).toBe(after)
    })

    test('a signal already aborted opens nothing', async () => {
        addHttp('one', 'Alpha')
        current = armOf('one')
        controller.abort()
        const services = make()

        expect(await services.open(readAuth)).toEqual([])
        expect(wire.calls).toHaveLength(0)
        expect(whyOf(services, 'Alpha')).toBe('not-tried')
    })

    test('a call stopped on the way is stopped and counts as failed', async () => {
        addHttp('one', 'Alpha')
        wire.handlers.set(originOf('one'), streamable({ call: () => new Promise<Response>(() => { }) }))
        current = armOf('one')
        const services = make()
        await services.open(readAuth)
        const calling = services.call(urlOf('one'), 'a_tool', {})
        await vi.waitFor(() => expect(sentMethods('one')).toContain('tools/call'))

        controller.abort()

        expect(await calling).toMatchObject({ outcome: 'stopped' })
        expect(rowsOf(services)[0]).toMatchObject({ calls: 1, failed: 1 })
    })
})

describe('the transport policy of a picked server', () => {
    test('reaches the route as the transport made it, with the header names to redact', async () => {
        addHttp('one', 'one', { slots: [{ slot: 'k', use: 'bearer' }, { slot: 'x', use: 'header', header: 'X-Own-Key' }] })
        wire.keys.set('mcp:one:k', 'own-key')
        wire.keys.set('mcp:one:x', 'own-header')
        wire.handlers.set(originOf('one'), streamable())
        current = armOf('one')
        const policies: unknown[] = []
        const recording: typeof fetchSeam = async (url, arg, policy) => {
            policies.push(policy)
            return await fetchSeam(url, arg, policy)
        }
        const services = make({ fetch: recording })

        await services.open(readAuth)
        await services.call(urlOf('one'), 'a_tool', {})

        expect(sentMethods('one')).toContain('tools/call')
        expect(policies).toHaveLength(callsTo('one').length)
        expect(policies).toEqual(policies.map(() => ({ allowPrivate: false, redactHeaders: ['Authorization', 'X-Own-Key'] })))
    })
})

describe('two library records with one id', () => {
    test('give no connection, although both match the picked definition', async () => {
        addHttp('one', 'one')
        wire.handlers.set(originOf('one'), streamable())
        current = armOf('one')
        const list = DBState.db.utilityMcpServers as unknown[]
        list.push({ ...recordOf('one') })
        const services = make()

        expect(await services.open(readAuth)).toEqual([])

        expect(callsTo('one')).toEqual([])
        expect(whyOf(services, 'one')).toBe('removed')
    })
})

describe('T29 nothing secret or server-worded reaches the report or a console warning', () => {
    const MARK = 'ZZMARKZZ'

    test('a key, header value, address query, argument, result, status text, error body, JSON-RPC message and thrown error stay out', async () => {
        const url = (id: string) => `${originOf(id)}/mcp?t=${MARK}`
        const slots = [{ slot: 'k', use: 'bearer' as const }, { slot: 'x', use: 'header' as const, header: 'X-Mark' }]
        for (const id of ['status', 'body', 'rpc', 'thrown', 'good']) {
            addHttp(id, id, { url: url(id), slots })
            wire.keys.set(`mcp:${id}:k`, `${MARK}-key`)
            wire.keys.set(`mcp:${id}:x`, `${MARK}-header`)
        }
        wire.handlers.set(originOf('status'), () => new Response(MARK, { status: 500, statusText: MARK }))
        wire.handlers.set(originOf('body'), () => new Response(`${MARK} plain`, { status: 401 }))
        wire.handlers.set(originOf('rpc'), streamable({ list: (call) => json({ jsonrpc: '2.0', id: call.id, error: { code: 1, message: MARK } }) }))
        wire.handlers.set(originOf('thrown'), () => { throw new TypeError(MARK) })
        wire.handlers.set(originOf('good'), streamable({
            tools: [tool('a_tool'), tool('b_tool'), tool('c_tool')],
            call: (call) => {
                const name = (call.params as { name: string }).name
                if (name === 'a_tool') {
                    return resultOf(call, textResult(MARK))
                }
                if (name === 'b_tool') {
                    return json({ jsonrpc: '2.0', id: call.id, error: { code: 1, message: MARK } })
                }
                throw new TypeError(MARK)
            },
        }))
        current = armOf('status', 'body', 'rpc', 'thrown', 'good')
        const services = make()

        await services.open(readAuth)
        for (const name of ['a_tool', 'b_tool', 'c_tool']) {
            await services.call(urlOf('good'), name, { value: MARK })
        }

        expect(callsTo('good').some((call) => call.body?.includes(MARK))).toBe(true)
        expect(JSON.stringify(services.report())).not.toContain(MARK)
        expect(rowsOf(services).map((row) => row.why)).toEqual(['server-error', 'key-rejected', 'server-error', 'unreachable', 'unreachable'])
        const warned = [...vi.mocked(console.warn).mock.calls, ...vi.mocked(console.error).mock.calls]
        expect(warned.map((args) => args.map(String).join(' ')).join('\n')).not.toContain(MARK)
    })
})
