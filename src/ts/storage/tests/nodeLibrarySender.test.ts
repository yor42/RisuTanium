// @vitest-environment node
/**
 * The Node page's workspace-server path end to end: the real listing, run clients, transport, `MCPClient`,
 * `libraryNativeFetch` and sender, over HTTP to the real `server/node/server.cjs` (a child process with the
 * `nodeNetGuard.cjs` preload, as `nodeLibraryProxy.test.ts` sets it up), to fake MCP upstreams on 127.0.0.1.
 *
 * MOCKED: the platform flags (a Node page), `DBState` (a plain object), the global API's fetch log, the dialogs, and
 * `nodeCaps`/`nodeServerAuthHeader` (they read the real `/api/caps` of the fixture with its real auth). Everything on the
 * wire is real. Rows marked guard pass with and without the Node route.
 */
import { existsSync, readFileSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writable } from 'svelte/store'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../database.svelte'
import { startNodeServer, type NodeServerFixture } from './nodeServerFixture'
import { createKeyPair, loginAndPair, type TestKeyPair } from './nodeScheduleKeys'

const h = vi.hoisted(() => ({
    active: null as null | { baseUrl: string, authHeader(): Promise<string> },
}))

vi.mock('../../stores.svelte', () => ({
    DBState: { db: {} },
    selectedCharID: writable(-1),
    selIdState: { selId: -1 },
}))
vi.mock('../../platform', () => ({ isTauri: false, isNodeServer: true }))
vi.mock('../nodeStorage', () => ({
    nodeCaps: async () => {
        const active = h.active!
        const response = await fetch(`${active.baseUrl}/api/caps`, { headers: { 'risu-auth': await active.authHeader() } })
        const body = await response.json() as Record<string, unknown>
        return { ok: true, workspace: body.workspace === 1, libraryProxy: body.libraryProxy === 1, privateProxy: body.privateProxy === true, serverClockOffset: 0 }
    },
    nodeServerAuthHeader: async () => await h.active!.authHeader(),
}))
vi.mock('../pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../tauriByteTransport', () => ({ isAndroidTransport: () => false }))
vi.mock('../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../../globalApi.svelte', () => ({
    fetchNative: vi.fn(),
    globalFetch: vi.fn(),
    openURL: vi.fn(),
    addFetchLog: vi.fn(() => ({ success: true, response: '' })),
    fetchLogRedactor: () => (_field: string, text: string) => text,
}))
vi.mock('../../alert', () => ({
    alertInput: vi.fn(),
    alertError: vi.fn(),
    alertConfirm: vi.fn(async () => true),
    waitUnreadNotice: vi.fn(async () => {}),
}))
vi.mock('../../util', () => ({ sleep: async () => {} }))
vi.mock('../../network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => false) }))
vi.mock('../../network/mcpServerNetworkConsent', () => ({ hasServerLanConsent: vi.fn(async () => false) }))

import { DBState } from '../../stores.svelte'
import { nodeLibraryFetch, setNodeLibrarySourceForTests } from '../../network/untrustedFetch'
import { addServerRecord } from '../../process/mcp/library/mcpServerModel.svelte'
import { defHash } from '../../process/mcp/library/mcpServerHash'
import type { McpServerRecord } from '../../process/mcp/library/mcpServerRecord'
import { endRunServerClients, getRunServerClient } from '../../process/mcp/runServerClients'
import { newToolLoop, type ToolLoopState } from '../../process/request/toolLoop'
import { listWorkspaceServerTools, type ServerListing } from '../../process/utility/runServerTools'
import { enableMcpServer } from '../../process/utility/workspace/workspaceConfig'

const GUARD = join(dirname(fileURLToPath(import.meta.url)), 'nodeNetGuard.cjs')
const NAMES = {
    'private.test': [['10.0.0.7']],
    'public.test': [['93.184.216.34']],
}
const SECRET = 'lib-secret-value'
const REFERENCE = '${RISU_X_KEY}'
const ID = '0b9c1d2e-3f40-4a51-8b62-73c84d95e6f7'

interface Hit {
    method: string | undefined
    url: string | undefined
    headers: IncomingHttpHeaders
    body: string
}

type Kind = 'json' | 'sse' | 'legacy' | 'hostile-session' | 'hostile-endpoint'

interface McpFake {
    server: Server
    port: number
    hits: Hit[]
    url: string
    stream: ServerResponse | undefined
}

let main: NodeServerFixture
let privateOn: NodeServerFixture
let runner: TestKeyPair
const fakes: McpFake[] = []

const RESULTS = {
    initialize: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' } },
    list: { tools: [{ name: 'ping_tool', description: 'does ping_tool', inputSchema: { type: 'object' } }] },
    call: { content: [{ type: 'text', text: 'pong' }] },
}

function answerOf(message: { id?: unknown, method?: string }): unknown {
    const result = message.method === 'initialize' ? RESULTS.initialize : message.method === 'tools/list' ? RESULTS.list : RESULTS.call
    return { jsonrpc: '2.0', id: message.id, result }
}

/** A loopback MCP server of one transport flavour that records every request. */
async function startMcp(kind: Kind): Promise<McpFake> {
    const fake: McpFake = { server: undefined as unknown as Server, port: 0, hits: [], url: '', stream: undefined }
    fake.server = createServer((incoming, response) => {
        const chunks: Buffer[] = []
        incoming.on('data', (chunk: Buffer) => chunks.push(chunk))
        incoming.on('end', () => {
            const body = Buffer.concat(chunks).toString('utf-8')
            fake.hits.push({ method: incoming.method, url: incoming.url, headers: incoming.headers, body })
            const path = (incoming.url ?? '').split('?')[0]
            const message = body === '' ? null : JSON.parse(body) as { id?: unknown, method?: string }
            if (kind === 'legacy' || kind === 'hostile-endpoint') {
                if (incoming.method === 'GET') {
                    response.writeHead(200, { 'content-type': 'text/event-stream' })
                    const endpoint = kind === 'legacy' ? '/messages?sid=1' : `/messages?k=${REFERENCE}`
                    response.write(`event: endpoint\ndata: ${endpoint}\n\n`)
                    fake.stream = response
                } else if (path === '/mcp') {
                    response.writeHead(404)
                    response.end()
                } else {
                    response.writeHead(202)
                    response.end()
                    if (message?.id !== undefined) {
                        fake.stream?.write(`data: ${JSON.stringify(answerOf(message))}\n\n`)
                    }
                }
                return
            }
            if (message === null || message.id === undefined) {
                response.writeHead(202)
                response.end()
                return
            }
            if (kind === 'sse') {
                response.writeHead(200, { 'content-type': 'text/event-stream' })
                response.end(`event: message\ndata: ${JSON.stringify(answerOf(message))}\n\n`)
                return
            }
            const headers: Record<string, string> = { 'content-type': 'application/json' }
            if (message.method === 'initialize') {
                headers['Mcp-Session-Id'] = kind === 'hostile-session' ? REFERENCE : 'sess-json'
            }
            response.writeHead(200, headers)
            response.end(JSON.stringify(answerOf(message)))
        })
    })
    await new Promise<void>((resolve) => fake.server.listen(0, '127.0.0.1', resolve))
    fake.port = (fake.server.address() as AddressInfo).port
    fake.url = `http://127.0.0.1:${fake.port}/mcp`
    fakes.push(fake)
    return fake
}

function attempts(fx: NodeServerFixture): Array<{ host: string, address: string }> {
    const file = join(fx.saveDir, '..', 'connect-attempts.jsonl')
    return existsSync(file) ? readFileSync(file, 'utf-8').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line)) : []
}

let toolLoop: ToolLoopState
let sent = 0

function useServer(fx: NodeServerFixture): void {
    h.active = fx
    sent = 0
    setNodeLibrarySourceForTests({
        origin: fx.baseUrl,
        authHeader: () => fx.authHeader(),
        fetch: async (url, init) => {
            sent++
            return await globalThis.fetch(url, init)
        },
    })
}

function addAndEnable(url: string, name = 'Fake'): McpServerRecord {
    const result = addServerRecord({ kind: 'http', name, url }, { newId: () => ID, newRev: () => 'a'.repeat(32), now: () => 1 })
    if (result.ok === false) {
        throw new Error(`fixture refused: ${result.reason}`)
    }
    expect(enableMcpServer('w', ID, 1).ok).toBe(true)
    return (DBState.db.utilityMcpServers as unknown as McpServerRecord[])[0]
}

function list(): Promise<ServerListing> {
    return listWorkspaceServerTools({ mode: 'utility', workspaceId: 'w', toolLoop }, { isTauri: false, desktop: false })
}

const keys = (listing: ServerListing) => listing.notices.map((notice) => notice.key)

beforeAll(async () => {
    main = await startNodeServer({ nodeArgs: ['--require', GUARD], env: { RISU_NET_GUARD_NAMES: JSON.stringify(NAMES), RISU_X_KEY: SECRET } })
    privateOn = await startNodeServer({ nodeArgs: ['--require', GUARD], env: { RISU_NET_GUARD_NAMES: JSON.stringify(NAMES), RISU_PROXY_ALLOW_PRIVATE: '1', RISU_X_KEY: SECRET } })
    runner = await createKeyPair()
    await loginAndPair(main.baseUrl, main.saveDir, runner)
}, 90_000)

beforeEach(() => {
    DBState.db = { utilityWorkspaces: [{ id: 'w', name: 'W', createdAt: 1, files: [] }] } as unknown as Database
    toolLoop = newToolLoop(new AbortController().signal)
    vi.stubGlobal('document', new EventTarget())
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    useServer(main)
})

afterEach(async () => {
    endRunServerClients(toolLoop)
    setNodeLibrarySourceForTests()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    for (const fake of fakes.splice(0)) {
        fake.stream?.end()
        fake.server.closeAllConnections()
        await new Promise<void>((resolve) => fake.server.close(() => resolve()))
    }
})

afterAll(async () => {
    await main?.stop()
    await privateOn?.stop()
}, 60_000)

describe('M2-T3 tools are listed and a call returns over each transport', { timeout: 30_000 }, () => {
    test.each<[string, Kind]>([
        ['streamable JSON', 'json'],
        ['streamable SSE', 'sse'],
        ['legacy SSE', 'legacy'],
    ])('%s', async (_name, kind) => {
        const fake = await startMcp(kind)
        addAndEnable(fake.url)
        const listing = await list()
        expect(keys(listing)).toEqual([])
        expect(listing.tools.map((tool) => tool.name)).toEqual(['ping_tool'])
        const held = getRunServerClient(toolLoop, listing.tools[0].mcpURL)
        expect(held).not.toBeNull()
        const result = await held!.client.callTool('ping_tool', {})
        expect(result).toEqual([{ type: 'text', text: 'pong' }])
        expect(sent).toBeGreaterThan(0)
    })

    test('the session id the server issued comes back on its later requests', async () => {
        const fake = await startMcp('json')
        addAndEnable(fake.url)
        await list()
        const later = fake.hits.slice(1)
        expect(later.length).toBeGreaterThan(0)
        for (const hit of later) {
            expect(hit.headers['mcp-session-id']).toBe('sess-json')
        }
    })

    test('the upstream never sees the page auth or the proxy headers', async () => {
        const fake = await startMcp('json')
        addAndEnable(fake.url)
        await list()
        expect(fake.hits.length).toBeGreaterThan(0)
        for (const hit of fake.hits) {
            expect(Object.keys(hit.headers)).not.toContain('risu-auth')
            expect(Object.keys(hit.headers)).not.toContain('risu-url')
            expect(Object.keys(hit.headers)).not.toContain('risu-header')
        }
    })
})

describe('M2-T6 and I1 a reference never reaches an upstream', { timeout: 30_000 }, () => {
    test('a slot value holding a reference sends nothing to the upstream, and the server substitutes nothing', async () => {
        const fake = await startMcp('json')
        const record = addAndEnable(fake.url)
        const list0 = DBState.db.utilityMcpServers as unknown as McpServerRecord[]
        // Hand-edited, as a restore from another build delivers it: the writers refuse a reference.
        record.secrets = [{ id: `mcp:${ID}:k`, name: 'k', key: '', slot: 'k', use: 'header', header: 'X-Key' }]
        expect(list0[0].secrets).toHaveLength(1)
        const workspace = (DBState.db.utilityWorkspaces ?? [])[0]
        workspace.config = { v: 1, enabledMcp: [{ id: ID, hash: defHash(record), at: 1 }] } as unknown as typeof workspace.config
        const listing = await listWorkspaceServerTools({ mode: 'utility', workspaceId: 'w', toolLoop }, {
            isTauri: false,
            desktop: false,
            connectionKey: async () => REFERENCE,
        })
        expect(listing.tools).toEqual([])
        expect(fake.hits).toHaveLength(0)
        expect(sent).toBe(0)
    })

    test('a reference in the address query sends nothing', async () => {
        const fake = await startMcp('json')
        const record = addAndEnable(fake.url)
        record.http = { url: `${fake.url}?k=${REFERENCE}` }
        const workspace = (DBState.db.utilityWorkspaces ?? [])[0]
        workspace.config = { v: 1, enabledMcp: [{ id: ID, hash: defHash(record), at: 1 }] } as unknown as typeof workspace.config
        const listing = await list()
        expect(listing.tools).toEqual([])
        expect(fake.hits).toHaveLength(0)
    })

    test('guard: the same reference through the page-less /proxy-library would have been substituted by the server', async () => {
        const fake = await startMcp('json')
        const response = await fetch(`${main.baseUrl}/proxy-library`, {
            method: 'POST',
            headers: {
                'risu-auth': await main.authHeader(),
                'risu-url': encodeURIComponent(fake.url),
                'risu-header': encodeURIComponent(JSON.stringify({ 'X-Key': REFERENCE })),
                'content-type': 'application/octet-stream',
            },
            body: new Blob(['{}']),
        })
        await response.text()
        expect(fake.hits).toHaveLength(1)
        expect(fake.hits[0].headers['x-key']).toBe(SECRET)
    })

    test('a session id the MCP server answers with a reference is never echoed back', async () => {
        const fake = await startMcp('hostile-session')
        addAndEnable(fake.url)
        const listing = await list()
        expect(listing.tools).toEqual([])
        for (const hit of fake.hits) {
            expect(JSON.stringify(hit.headers)).not.toContain(SECRET)
            expect(hit.headers['mcp-session-id']).toBeUndefined()
        }
    })

    test('a legacy endpoint carrying a reference in its query is never posted to', async () => {
        const fake = await startMcp('hostile-endpoint')
        addAndEnable(fake.url)
        const listing = await list()
        expect(listing.tools).toEqual([])
        expect(fake.hits.filter((hit) => hit.url?.startsWith('/messages'))).toHaveLength(0)
    })
})

describe('M2-T5 private destinations follow the server', { timeout: 30_000 }, () => {
    test('a name the server resolves privately is refused by the server and read as needsServerLan', async () => {
        addAndEnable('https://private.test/mcp')
        const before = attempts(main).length
        const listing = await list()
        expect(keys(listing)).toEqual([`needsServerLan:${ID}`])
        expect(attempts(main)).toHaveLength(before)
        expect(sent).toBeGreaterThan(0)
    })

    test('a private literal is refused by the page as needsServerLan, with nothing sent', async () => {
        addAndEnable('http://10.0.0.7/mcp')
        const before = attempts(main).length
        const listing = await list()
        expect(keys(listing)).toEqual([`needsServerLan:${ID}`])
        expect(sent).toBe(0)
        expect(attempts(main)).toHaveLength(before)
    })

    test('with the server allowing private destinations the same literal reaches the route', async () => {
        useServer(privateOn)
        addAndEnable('http://10.0.0.7/mcp')
        const before = attempts(privateOn).length
        await list()
        expect(sent).toBeGreaterThan(0)
        expect(attempts(privateOn).slice(before).some((attempt) => attempt.host === '10.0.0.7' || attempt.address === '10.0.0.7')).toBe(true)
    })
})

describe('M2-T10 a runner key', { timeout: 30_000 }, () => {
    test('a paired runner key as the auth is served by /proxy-library', async () => {
        const fake = await startMcp('json')
        setNodeLibrarySourceForTests({ origin: main.baseUrl, authHeader: () => runner.token() })
        const response = await nodeLibraryFetch(fake.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }), signal: new AbortController().signal }, { allowPrivate: false })
        expect(response.status).toBe(200)
        expect((await response.json() as { result: unknown }).result).toBeTruthy()
        expect(fake.hits).toHaveLength(1)
    })

    test('without a valid key the server answers 400 or 401 unmarked, and the upstream is never reached', async () => {
        const fake = await startMcp('json')
        setNodeLibrarySourceForTests({ origin: main.baseUrl, authHeader: async () => 'not-a-token' })
        const response = await nodeLibraryFetch(fake.url, { method: 'POST', headers: {}, body: '{}', signal: new AbortController().signal }, { allowPrivate: false })
        expect([400, 401, 403]).toContain(response.status)
        await response.text()
        expect(fake.hits).toHaveLength(0)
    })
})
