/**
 * The listing of a workspace's HTTP servers (`listWorkspaceServerTools`): which refs are offered, which notice each refusal
 * gives, the caps in reference order, the window between a ref's resolution and its client's construction, and what a Stop,
 * the budget and an invalidation close.
 *
 * Real: the listing, the run clients, the transport, `MCPClient`, the record and ref writers (`addServerRecord`,
 * `writeServerRecord`, `removeServerRecord`, `enableMcpServer`, `removeMcpServer`), `admitServerUrl`, `defHash`.
 * MOCKED: the native fetch (the recording `fetch` seam, shaped like a real streamable server), the private-network
 * toggle and the per-server LAN consent store, the platform flag, the slot value reader (`connectionKey` seam) and the
 * alert and global API modules. Nothing here says anything about the native side.
 *
 * Records the writers refuse (a host-name http URL, a userinfo URL, ...) are written by the writer first and then edited by
 * hand in the test, labelled "hand-edited", the way a restored record from another build arrives.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import type { Database } from '../../../storage/database.svelte'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'

vi.mock(import('../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as typeof import('../../../stores.svelte')
})

const h = vi.hoisted(() => ({
    restoring: false,
    allowPrivate: false,
    lanGrants: new Set<string>(),
    allowPrivateReads: 0,
    consentReads: 0,
    transports: [] as Array<{ close(): void, readonly closed: boolean }>,
    /** Texts of the stdio consent prompts, in order. */
    prompts: [] as string[],
    /** The answer to a prompt by its text; `null` leaves it open until `open` is answered. */
    policy: ((_message: string): boolean | null => true) as (message: string) => boolean | null,
    open: [] as Array<(answer: boolean) => void>,
    /** The approvals' byte store, shared by the whole file. */
    store: null as MemoryByteStore | null,
}))

/** The fake programs of the stdio servers: each answers like a real MCP server over stdio unless its command is listed silent. */
const sh = vi.hoisted(() => ({
    children: [] as Array<{ command: string, args: string[], env: Record<string, string> | undefined, writes: string[], violations: string[], killed: number, closeHandlers: Array<() => void> }>,
    /** Commands whose program never answers a ping, an `initialize` or a `tools/list`. */
    silentPing: new Set<string>(),
    silentInit: new Set<string>(),
    silentList: new Set<string>(),
    /** The tools a program lists, by command. */
    tools: new Map<string, unknown[]>(),
}))

vi.mock('../../../drive/restoreInProgress', () => ({ restoreInProgress: () => h.restoring }))
vi.mock('../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../globalApi.svelte', () => ({ fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn() }))
vi.mock('../../../alert', () => ({
    alertInput: vi.fn(),
    alertError: vi.fn(),
    waitUnreadNotice: vi.fn(async () => {}),
    alertStdioConsent: vi.fn(async (view: { details: string, question: string }) => {
        const message = `${view.details}

${view.question}`
        h.prompts.push(message)
        const answer = h.policy(message)
        const yes = answer !== null ? answer : await new Promise<boolean>((resolve) => { h.open.push(resolve) })
        return yes ? 'remember' : 'decline'
    }),
    alertConfirm: vi.fn(async (message: string) => {
        h.prompts.push(message)
        const answer = h.policy(message)
        if (answer !== null) {
            return answer
        }
        return await new Promise<boolean>((resolve) => { h.open.push(resolve) })
    }),
}))
vi.mock('../../../util', () => ({ sleep: async () => {} }))
// The native grant of a program that is not built in.
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => {}) }))
vi.mock('@tauri-apps/plugin-shell', async () => {
    const { createSdkStdin, stdoutEvents } = await import('../../mcp/tests/stdioFraming')
    return {
        Command: {
            create: (command: string, args: string[], options?: { env?: Record<string, string> }) => {
                const child = { command, args, env: options?.env, writes: [] as string[], violations: [] as string[], killed: 0, closeHandlers: [] as Array<() => void> }
                sh.children.push(child)
                let onLine: ((line: string) => void) | null = null
                // The program reads its input like the SDK server (newline framed) and answers with one stdout line per message.
                const stdin = createSdkStdin((message) => {
                    const reply = (result: unknown) => { for (const event of stdoutEvents({ jsonrpc: '2.0', id: message.id, result }, '\n')) { onLine?.(event) } }
                    if (message.method === 'ping') {
                        if (!sh.silentPing.has(command)) { reply({}) }
                    }
                    else if (message.method === 'initialize') {
                        if (!sh.silentInit.has(command)) {
                            reply({ protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 's', version: '1' } })
                        }
                    }
                    else if (message.method === 'tools/list') {
                        if (!sh.silentList.has(command)) {
                            reply({ tools: sh.tools.get(command) ?? [{ name: 's_tool', description: 'does s_tool', inputSchema: { type: 'object' } }] })
                        }
                    }
                    else if (message.method === 'tools/call') {
                        reply({ content: [{ type: 'text', text: 'ok' }] })
                    }
                }, (data) => { child.violations.push(data) })
                return {
                    stdout: { on: (_event: string, callback: (line: string) => void) => { onLine = callback } },
                    on: (event: string, callback: () => void) => { if (event === 'close') { child.closeHandlers.push(callback) } },
                    spawn: async () => ({
                        write: async (data: string) => {
                            child.writes.push(data)
                            stdin.write(data)
                        },
                        kill: async () => { child.killed++ },
                    }),
                }
            },
        },
    }
})
vi.mock('../../../platform', () => ({ isTauri: true, isNodeServer: false }))
vi.mock('../../../storage/tauriByteTransport', () => ({ isAndroidTransport: () => false }))
vi.mock('../../../network/privateNetworkConsent', () => ({
    getAllowPrivate: vi.fn(async () => { h.allowPrivateReads++; return h.allowPrivate }),
}))
vi.mock('../../../network/mcpServerNetworkConsent', () => ({
    hasServerLanConsent: vi.fn(async (entryId: string) => { h.consentReads++; return h.lanGrants.has(entryId) }),
}))
vi.mock('../../mcp/libraryTransport', async (importOriginal) => {
    const orig = await importOriginal<typeof import('../../mcp/libraryTransport')>()
    return {
        ...orig,
        createLibraryTransport: (...args: Parameters<typeof orig.createLibraryTransport>) => {
            const transport = orig.createLibraryTransport(...args)
            h.transports.push(transport)
            return transport
        },
    }
})

import { language } from 'src/lang'
import { DBState } from '../../../stores.svelte'
import { NativeDestinationError, type libraryNativeFetch } from '../../../network/untrustedFetch'
import { defHash } from '../../mcp/library/mcpServerHash'
import {
    addServerRecord, removeServerRecord, writeServerRecord, type NewServerInput,
} from '../../mcp/library/mcpServerModel.svelte'
import type { McpServerRecord } from '../../mcp/library/mcpServerRecord'
import { beginRunServerClients, endRunServerClients, getRunServerClient, invalidateServerClients } from '../../mcp/runServerClients'
import { clearWorkspaceStdioApprovalsForRestore, resetWorkspaceStdioDecline } from '../../mcp/stdioApproval'
import { FIRST_START_SECONDS, MCP_LIMIT_DEFAULTS, resetMcpLimitsForTests, setMcpLimit } from '../../mcp/mcpLimits'
import { callWorkspaceStdio, resetWorkspaceStdioForTests, WORKSPACE_STDIO_IDLE_MS } from '../../mcp/workspaceStdio'
import { advertisedToolKey, newToolLoop, type ToolLoopState } from '../../request/toolLoop'
import { enableMcpServer, removeMcpServer } from '../workspace/workspaceConfig'
import { listWorkspaceServerTools, type ServerListing } from '../runServerTools'
import { looseReservedNames } from '../advertisedFor'
import { LOOSE_SCOPE, markLooseRun } from '../library/looseRun'
import { resetLooseToolsForTests, setLooseServer } from '../library/looseTools.svelte'

const SERVER_LISTING_BUDGET_MS = MCP_LIMIT_DEFAULTS.startSeconds * 1000
/** A program that has not started since the app opened gets the longer first start, for its start and for its listing. */
const WORKSPACE_STDIO_START_MS = FIRST_START_SECONDS * 1000

type Call = { url: string, origin: string, method: string, headers: Record<string, string>, body: string | undefined, rpc: string | undefined }
type Handler = (call: Call) => Response | Promise<Response>

const json = (value: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'Content-Type': 'application/json', ...headers },
})

const tool = (name: string) => ({ name, description: `does ${name}`, inputSchema: { type: 'object' } })

/** A streamable server that lists `tools`. */
function server(tools: unknown[]): Handler {
    return (call) => {
        const id = call.body ? (JSON.parse(call.body) as { id?: string }).id : undefined
        if (id === undefined) {
            return new Response('', { status: 202 })
        }
        if (call.rpc === 'initialize') {
            return json({ jsonrpc: '2.0', id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 's', version: '1' } } }, { 'Mcp-Session-Id': 'session-1' })
        }
        if (call.rpc === 'tools/list') {
            return json({ jsonrpc: '2.0', id, result: { tools } })
        }
        return json({ jsonrpc: '2.0', id, result: {} })
    }
}

const rig = {
    calls: [] as Call[],
    handlers: new Map<string, Handler>(),
    keyReads: [] as string[],
    keyHold: null as null | { prefix: string, promise: Promise<void>, reached: boolean },
    values: new Map<string, string>(),
}

const fetchSeam = (async (url: string, arg: Parameters<typeof libraryNativeFetch>[1]) => {
    const origin = new URL(url).origin
    const call: Call = {
        url,
        origin,
        method: arg.method,
        headers: arg.headers,
        body: arg.body,
        rpc: arg.body ? (JSON.parse(arg.body) as { method?: string }).method : undefined,
    }
    rig.calls.push(call)
    const handler = rig.handlers.get(origin)
    if (handler === undefined) {
        throw new Error('no server')
    }
    return await handler(call)
}) as typeof libraryNativeFetch

const connectionKey = async (carrier: { id: string }): Promise<string> => {
    rig.keyReads.push(carrier.id)
    if (rig.keyHold !== null && carrier.id.startsWith(rig.keyHold.prefix)) {
        rig.keyHold.reached = true
        await rig.keyHold.promise
    }
    return rig.values.get(carrier.id) ?? ''
}

function seams(over: Parameters<typeof listWorkspaceServerTools>[1] = {}) {
    return { isTauri: true, desktop: true, fetch: fetchSeam, connectionKey, ...over }
}

function deferred(): { promise: Promise<void>, resolve: () => void } {
    let resolve = () => {}
    const promise = new Promise<void>((done) => { resolve = done })
    return { promise, resolve }
}

const ORIGIN_A = 'https://a.example.invalid'
const ORIGIN_B = 'https://b.example.invalid'
const ORIGIN_C = 'https://c.example.invalid'

let seq = 0

function live(): McpServerRecord[] {
    return DBState.db.utilityMcpServers as unknown as McpServerRecord[]
}

function recordOf(id: string): McpServerRecord {
    const found = live().find((record) => record.id === id)
    if (found === undefined) {
        throw new Error(`no record ${id}`)
    }
    return found
}

function add(id: string, name: string, url: string, over: Partial<NewServerInput> = {}): McpServerRecord {
    const result = addServerRecord({ kind: 'http', name, url, slots: [{ slot: 'token', use: 'bearer' }], ...over }, { newId: () => id, newRev: () => `${(++seq).toString(16).padStart(32, '0')}`, now: () => 1 })
    if (result.ok === false) {
        throw new Error(`fixture refused: ${result.reason}`)
    }
    rig.values.set(`mcp:${id}:token`, `tok-${id}`)
    return recordOf(id)
}

function enable(workspaceId: string, id: string): void {
    const result = enableMcpServer(workspaceId, id, 1)
    if (result.ok === false) {
        throw new Error(`enable refused: ${result.reason}`)
    }
}

/** Points the workspace's refs at the live records as they are now, the way a restored config does. Hand-edited fixtures use it. */
function refsFromLive(workspaceId: string, ids: string[]): void {
    const workspace = (DBState.db.utilityWorkspaces ?? []).find((item) => item.id === workspaceId)
    if (workspace === undefined) {
        throw new Error('no workspace')
    }
    workspace.config = { v: 1, enabledMcp: ids.map((id) => ({ id, hash: defHash(recordOf(id)), at: 1 })) } as unknown as typeof workspace.config
}

function wsUrlOf(id: string): string {
    return `wsmcp:http/${id}/${defHash(recordOf(id))}`
}

let controller: AbortController
let toolLoop: ToolLoopState

function list(over: Parameters<typeof listWorkspaceServerTools>[1] = {}): Promise<ServerListing> {
    return listWorkspaceServerTools({ mode: 'utility', workspaceId: 'w', toolLoop }, seams(over))
}

const keys = (listing: ServerListing) => listing.notices.map((notice) => notice.key)
const textOf = (listing: ServerListing, key: string) => listing.notices.find((notice) => notice.key === key)?.text
const callsTo = (origin: string) => rig.calls.filter((call) => call.origin === origin)

beforeAll(() => {
    h.store = createMemoryByteStore()
})

beforeEach(() => {
    h.prompts.length = 0
    h.policy = () => true
    h.open.length = 0
    sh.children.length = 0
    sh.silentPing.clear()
    sh.silentInit.clear()
    sh.silentList.clear()
    sh.tools.clear()
    DBState.db = {
        utilityWorkspaces: [
            { id: 'w', name: 'W', createdAt: 1, files: [] },
            { id: 'other', name: 'Other', createdAt: 1, files: [] },
        ],
    } as unknown as Database
    h.restoring = false
    h.allowPrivate = false
    h.lanGrants.clear()
    h.allowPrivateReads = 0
    h.consentReads = 0
    h.transports.length = 0
    rig.calls.length = 0
    rig.handlers.clear()
    rig.keyReads.length = 0
    rig.keyHold = null
    rig.values.clear()
    rig.handlers.set(ORIGIN_A, server([tool('a_tool')]))
    rig.handlers.set(ORIGIN_B, server([tool('b_tool')]))
    rig.handlers.set(ORIGIN_C, server([tool('c_tool')]))
    controller = new AbortController()
    toolLoop = newToolLoop(controller.signal)
    vi.stubGlobal('document', new EventTarget())
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    for (const child of sh.children) { expect(child.violations).toEqual([]) }
    endRunServerClients(toolLoop)
    resetWorkspaceStdioForTests()
    resetMcpLimitsForTests()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('listing', () => {
    test('offers the tools of every enabled server with its wsmcp: URL, in reference order, and sends the slot value only to its server', async () => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        add('srv-b', 'Beta', `${ORIGIN_B}/mcp`)
        enable('w', 'srv-a')
        enable('w', 'srv-b')
        // The first reference settles last.
        const gate = deferred()
        const quick = server([tool('a_tool')])
        rig.handlers.set(ORIGIN_A, async (call) => { await gate.promise; return quick(call) })
        const pending = list()
        await vi.waitFor(() => expect(callsTo(ORIGIN_B).length).toBeGreaterThan(1))
        gate.resolve()
        const listing = await pending

        expect(listing.notices).toEqual([])
        expect(listing.tools.map((offered) => [offered.name, offered.mcpURL])).toEqual([
            ['a_tool', wsUrlOf('srv-a')],
            ['b_tool', wsUrlOf('srv-b')],
        ])
        expect(listing.tools[0].inputSchema).toEqual({ type: 'object' })
        expect(callsTo(ORIGIN_A).every((call) => call.headers['Authorization'] === 'Bearer tok-srv-a')).toBe(true)
        expect(callsTo(ORIGIN_B).every((call) => call.headers['Authorization'] === 'Bearer tok-srv-b')).toBe(true)
        expect(getRunServerClient(toolLoop, wsUrlOf('srv-a'))).not.toBeNull()
        expect(getRunServerClient(toolLoop, wsUrlOf('srv-b'))).not.toBeNull()
    })

    test('a workspace with no server reference lists nothing and starts no timer', async () => {
        vi.useFakeTimers()
        const listing = await list()

        expect(listing).toEqual({ tools: [], notices: [] })
        expect(vi.getTimerCount()).toBe(0)
    })

    test('T-RD a cross-origin redirect refused natively gives the redirect notice; a blocked private address gives the LAN notice', async () => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        add('srv-b', 'Beta', `${ORIGIN_B}/mcp`)
        enable('w', 'srv-a')
        enable('w', 'srv-b')
        rig.handlers.set(ORIGIN_A, () => { throw new NativeDestinationError('redirect-refused', 'evil.example.invalid', 'redirect') })
        rig.handlers.set(ORIGIN_B, () => { throw new NativeDestinationError('blocked-private', '10.0.0.1', 'blocked') })

        const listing = await list()

        expect(listing.tools).toEqual([])
        expect(textOf(listing, 'redirectRefused:srv-a')).toBe(language.utility.servers.redirectRefused('Alpha'))
        expect(textOf(listing, 'needsLan:srv-b')).toBe(language.utility.servers.needsLan('Beta'))
        expect(getRunServerClient(toolLoop, wsUrlOf('srv-a'))).toBeNull()
    })

    test('a 401 gives the sign-in notice, an unreachable server the connect notice, each with its own server name', async () => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        add('srv-b', 'Beta', `${ORIGIN_B}/mcp`)
        enable('w', 'srv-a')
        enable('w', 'srv-b')
        rig.handlers.set(ORIGIN_A, () => new Response('no', { status: 401 }))
        rig.handlers.set(ORIGIN_B, () => { throw new Error('connection reset') })

        const listing = await list()

        expect(textOf(listing, 'needsSignIn:srv-a')).toBe(language.utility.servers.needsSignIn('Alpha'))
        expect(textOf(listing, 'unreachable:srv-b')).toBe(language.utility.servers.unreachable('Beta'))
        expect(callsTo(ORIGIN_A).every((call) => !('Authorization' in call.headers) || call.headers['Authorization'] === 'Bearer tok-srv-a')).toBe(true)
    })

    test('a missing or unreadable slot value gives its notice and no request', async () => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        add('srv-b', 'Beta', `${ORIGIN_B}/mcp`)
        enable('w', 'srv-a')
        enable('w', 'srv-b')
        rig.values.set('mcp:srv-a:token', '   ')
        const { VaultKeyUnavailableError } = await import('../../../connections/keyVaultStore.svelte')

        const listing = await list({
            connectionKey: async (carrier) => {
                if (carrier.id === 'mcp:srv-b:token') {
                    throw new VaultKeyUnavailableError('unavailable')
                }
                return await connectionKey(carrier)
            },
        })

        expect(textOf(listing, 'needsSecret:srv-a')).toBe(language.utility.servers.needsSecret('Alpha'))
        expect(textOf(listing, 'secretUnavailable:srv-b')).toBe(language.utility.servers.secretUnavailable('Beta'))
        expect(rig.calls).toEqual([])
    })

    test('a reference whose record is gone gives the unavailable-entry notice once', async () => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        refsFromLive('w', ['srv-a'])
        const workspace = DBState.db.utilityWorkspaces![0]
        ;(workspace.config as unknown as { enabledMcp: unknown[] }).enabledMcp.push({ id: 'gone-1', hash: 'f'.repeat(64), at: 1 }, { id: 'gone-2', hash: 'e'.repeat(64), at: 1 })

        const listing = await list()

        expect(keys(listing).filter((key) => key === 'unavailableEntry')).toHaveLength(1)
        expect(listing.tools.map((offered) => offered.name)).toEqual(['a_tool'])
    })
})

describe('T24b the address of a record', () => {
    test.each([
        ['http://nas.local/mcp', 'needsConsent'],
        ['http://100.100.1.2/mcp', 'needsConsent'],
        ['http://8.8.8.8/mcp', 'publicHttp'],
        ['ftp://files.example.invalid/mcp', 'invalidAddress'],
        ['https://user:pw@a.example.invalid/mcp', 'invalidAddress'],
        ['not a url', 'invalidAddress'],
    ])('hand-edited record %s, even with the global LAN toggle on, gives %s and no request', async (url, kind) => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        // hand-edited: a restored record from another build; the writers refuse these URLs.
        recordOf('srv-a').http = { url }
        refsFromLive('w', ['srv-a'])
        h.allowPrivate = true

        const listing = await list()

        expect(keys(listing)).toEqual([`${kind}:srv-a`])
        expect(textOf(listing, `${kind}:srv-a`)).toBe(kind === 'publicHttp' ? language.utility.servers.publicHttp('Alpha') : kind === 'needsConsent' ? language.utility.servers.needsConsent('Alpha') : language.utility.servers.invalidAddress('Alpha'))
        expect(listing.tools).toEqual([])
        expect(rig.calls).toEqual([])
    })

    test('a private IP literal needs the LAN toggle or the per-server consent, then lists', async () => {
        add('srv-a', 'Alpha', 'http://192.168.1.2:8080/mcp')
        rig.handlers.set('http://192.168.1.2:8080', server([tool('lan_tool')]))
        enable('w', 'srv-a')

        const refused = await list()
        expect(keys(refused)).toEqual(['needsLan:srv-a'])
        expect(textOf(refused, 'needsLan:srv-a')).toBe(language.utility.servers.needsLan('Alpha'))
        expect(rig.calls).toEqual([])

        h.lanGrants.add('srv-a')
        endRunServerClients(toolLoop)
        toolLoop = newToolLoop(controller.signal)
        const byConsent = await list()
        expect(byConsent.tools.map((offered) => offered.name)).toEqual(['lan_tool'])

        h.lanGrants.clear()
        h.allowPrivate = true
        endRunServerClients(toolLoop)
        toolLoop = newToolLoop(controller.signal)
        const byToggle = await list()
        expect(byToggle.tools.map((offered) => offered.name)).toEqual(['lan_tool'])
    })

    test('an http host name needs this server\'s own yes: the global LAN switch does not replace it', async () => {
        add('srv-a', 'Alpha', 'http://nas.local:3000/mcp')
        rig.handlers.set('http://nas.local:3000', server([tool('nas_tool')]))
        enable('w', 'srv-a')
        h.allowPrivate = true

        const refused = await list()
        expect(keys(refused)).toEqual(['needsConsent:srv-a'])
        expect(rig.calls).toEqual([])

        h.allowPrivate = false
        h.lanGrants.add('srv-a')
        endRunServerClients(toolLoop)
        toolLoop = newToolLoop(controller.signal)
        expect((await list()).tools.map((offered) => offered.name)).toEqual(['nas_tool'])
    })

    test('T25 a record that carries a hand-added lanAllowed flag still needs the consent store', async () => {
        add('srv-a', 'Alpha', 'http://192.168.1.2:8080/mcp')
        // hand-edited: a restored record from another build that carries a LAN flag; only the device-local consent counts.
        ;(recordOf('srv-a') as Record<string, unknown>).lanAllowed = true
        refsFromLive('w', ['srv-a'])
        rig.handlers.set('http://192.168.1.2:8080', server([tool('lan_tool')]))

        const listing = await list()

        expect(keys(listing)).toEqual(['needsLan:srv-a'])
        expect(rig.calls).toEqual([])
    })
})

describe('T24c outside the app', () => {
    test('an http reference is skipped before any consent, slot or transport work; one notice; stdio still names the desktop', async () => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        add('srv-b', 'Beta', `${ORIGIN_B}/mcp`)
        const stdio = addServerRecord({ kind: 'stdio', name: 'Local', command: 'npx', args: ['-y', 'x'], env: [] }, { newId: () => 'srv-s', newRev: () => '5'.repeat(32), now: () => 1 })
        expect(stdio.ok).toBe(true)
        enable('w', 'srv-a')
        enable('w', 'srv-s')
        enable('w', 'srv-b')

        const listing = await list({ isTauri: false, desktop: false })

        expect(keys(listing)).toEqual(['desktopOnly:srv-s', 'appOnly'])
        expect(textOf(listing, 'appOnly')).toBe(language.utility.servers.appOnly)
        expect(listing.tools).toEqual([])
        expect(rig.calls).toEqual([])
        expect(rig.keyReads).toEqual([])
        expect(h.allowPrivateReads).toBe(0)
        expect(h.consentReads).toBe(0)
        expect(h.transports).toEqual([])
    })

    test('a workspace with only a stdio reference on the desktop whose start the user declines lists nothing and says nothing', async () => {
        addServerRecord({ kind: 'stdio', name: 'Local', command: 'npx', args: ['-y', 'x'], env: [] }, { newId: () => 'srv-s', newRev: () => '5'.repeat(32), now: () => 1 })
        enable('w', 'srv-s')
        h.policy = () => false

        expect(await list()).toEqual({ tools: [], notices: [] })
        expect(h.prompts).toHaveLength(1)
        expect(sh.children).toEqual([])
    })
})

describe('T26 caps and collisions in reference order', () => {
    test('64 per server, 128 per run, workspace names and duplicates skipped, plural notices, whichever server answers first', async () => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        add('srv-b', 'Beta', `${ORIGIN_B}/mcp`)
        add('srv-c', 'Gamma', `${ORIGIN_C}/mcp`)
        enable('w', 'srv-a')
        enable('w', 'srv-b')
        enable('w', 'srv-c')
        const named = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => tool(`${prefix}${index}`))
        const gate = deferred()
        const first = server([tool('list_files'), tool('bad name!'), ...named('a', 66)])
        rig.handlers.set(ORIGIN_A, async (call) => { await gate.promise; return first(call) })
        rig.handlers.set(ORIGIN_B, server(named('b', 64)))
        rig.handlers.set(ORIGIN_C, server([tool('c0'), tool('bad name!')]))

        const pending = list()
        await vi.waitFor(() => expect(callsTo(ORIGIN_C).some((call) => call.rpc === 'tools/list')).toBe(true))
        gate.resolve()
        const listing = await pending

        expect(listing.tools).toHaveLength(128)
        expect(listing.tools.slice(0, 64).map((offered) => offered.name)).toEqual(named('a', 64).map((offered) => offered.name))
        expect(listing.tools.slice(64).map((offered) => offered.name)).toEqual(named('b', 64).map((offered) => offered.name))
        expect(textOf(listing, 'skippedTools:srv-a')).toBe('Skipped 2 tools from Alpha: invalid or duplicate names.')
        expect(textOf(listing, 'serverCap:srv-a')).toBe('Alpha offers more tools than your limit of 64; 2 were left out.')
        expect(textOf(listing, 'skippedTools:srv-c')).toBe('Skipped 1 tool from Gamma: invalid or duplicate name.')
        expect(textOf(listing, 'runCap')).toBe('Your limit is 128 server tools per reply; 1 was left out.')
        expect(keys(listing).filter((key) => key.startsWith('skippedTools:'))).toEqual(['skippedTools:srv-a', 'skippedTools:srv-c'])
    })

    test('the user\'s own limits decide how many tools are offered, and the notices name them', async () => {
        onTestFinished(async () => {
            await setMcpLimit('toolsPerServer', MCP_LIMIT_DEFAULTS.toolsPerServer)
            await setMcpLimit('toolsPerReply', MCP_LIMIT_DEFAULTS.toolsPerReply)
        })
        await setMcpLimit('toolsPerServer', 3)
        await setMcpLimit('toolsPerReply', 4)
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        add('srv-b', 'Beta', `${ORIGIN_B}/mcp`)
        enable('w', 'srv-a')
        enable('w', 'srv-b')
        rig.handlers.set(ORIGIN_A, server(['a0', 'a1', 'a2', 'a3'].map(tool)))
        rig.handlers.set(ORIGIN_B, server(['b0', 'b1'].map(tool)))

        const listing = await list()

        expect(listing.tools.map((offered) => offered.name)).toEqual(['a0', 'a1', 'a2', 'b0'])
        expect(textOf(listing, 'serverCap:srv-a')).toBe(language.utility.servers.serverCap('Alpha', 1, 3))
        expect(textOf(listing, 'runCap')).toBe(language.utility.servers.runCap(1, 4))
    })

    test('a name that an earlier server already offered is skipped in the later one', async () => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        add('srv-b', 'Beta', `${ORIGIN_B}/mcp`)
        enable('w', 'srv-a')
        enable('w', 'srv-b')
        rig.handlers.set(ORIGIN_A, server([tool('shared')]))
        rig.handlers.set(ORIGIN_B, server([tool('shared'), tool('own')]))

        const listing = await list()

        expect(listing.tools.map((offered) => [offered.name, offered.mcpURL])).toEqual([['shared', wsUrlOf('srv-a')], ['own', wsUrlOf('srv-b')]])
        expect(textOf(listing, 'skippedTools:srv-b')).toBe('Skipped 1 tool from Beta: invalid or duplicate name.')
    })

    test('T15 a server tool named update_checklist is skipped, counted once, and the other tools are offered', async () => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        enable('w', 'srv-a')
        rig.handlers.set(ORIGIN_A, server([tool('update_checklist'), tool('y')]))

        const listing = await list()

        expect(listing.tools.map((offered) => offered.name)).toEqual(['y'])
        expect(textOf(listing, 'skippedTools:srv-a')).toBe('Skipped 1 tool from Alpha: invalid or duplicate name.')
    })

    test('A-T13 a server tool named delegate_task is skipped, counted once, and the other tools are offered', async () => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        enable('w', 'srv-a')
        rig.handlers.set(ORIGIN_A, server([tool('delegate_task'), tool('y')]))

        const listing = await list()

        expect(listing.tools.map((offered) => offered.name)).toEqual(['y'])
        expect(textOf(listing, 'skippedTools:srv-a')).toBe('Skipped 1 tool from Alpha: invalid or duplicate name.')
    })

    test('a name that an approved script of the run holds is skipped, counted once, and the other tools are offered', async () => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        enable('w', 'srv-a')
        rig.handlers.set(ORIGIN_A, server([tool('fetch_x'), tool('y')]))

        const listing = await listWorkspaceServerTools({ mode: 'utility', workspaceId: 'w', toolLoop, reservedNames: new Set(['fetch_x']) }, seams())

        expect(listing.tools.map((offered) => offered.name)).toEqual(['y'])
        expect(keys(listing).filter((key) => key.startsWith('skippedTools:'))).toEqual(['skippedTools:srv-a'])
        expect(textOf(listing, 'skippedTools:srv-a')).toBe('Skipped 1 tool from Alpha: invalid or duplicate name.')
    })
})

describe('Stop, run end and the budget', () => {
    test('T27 a Stop during the HTTP phase closes every client at once and a late creation stores nothing', async () => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        add('srv-b', 'Beta', `${ORIGIN_B}/mcp`)
        enable('w', 'srv-a')
        enable('w', 'srv-b')
        const gate = deferred()
        const quick = server([tool('a_tool')])
        rig.handlers.set(ORIGIN_A, async (call) => { await gate.promise; return quick(call) })
        const pending = list()
        await vi.waitFor(() => expect(callsTo(ORIGIN_A)).toHaveLength(1))

        controller.abort()
        expect(h.transports.length).toBeGreaterThan(0)
        expect(h.transports.every((transport) => transport.closed)).toBe(true)
        gate.resolve()
        const listing = await pending

        expect(listing.tools).toEqual([])
        expect(keys(listing)).toEqual([])
        expect(getRunServerClient(toolLoop, wsUrlOf('srv-a'))).toBeNull()
        expect(getRunServerClient(toolLoop, wsUrlOf('srv-b'))).toBeNull()
        expect(callsTo(ORIGIN_A)).toHaveLength(1)
    })

    test('a Stop after one server settled and was stored, before the other is released, reports no serverChanged notice', async () => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        add('srv-b', 'Beta', `${ORIGIN_B}/mcp`)
        enable('w', 'srv-a')
        enable('w', 'srv-b')
        const gate = deferred()
        const quick = server([tool('a_tool')])
        rig.handlers.set(ORIGIN_A, async (call) => { await gate.promise; return quick(call) })
        const pending = list()
        await vi.waitFor(() => expect(getRunServerClient(toolLoop, wsUrlOf('srv-b'))).not.toBeNull())

        controller.abort()
        gate.resolve()
        const listing = await pending

        expect(listing.tools).toEqual([])
        expect(keys(listing)).toEqual([])
        expect(getRunServerClient(toolLoop, wsUrlOf('srv-b'))).toBeNull()
    })

    test('ending the run closes every stored client and leaves the transports closed', async () => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        enable('w', 'srv-a')
        await list()
        expect(getRunServerClient(toolLoop, wsUrlOf('srv-a'))).not.toBeNull()

        endRunServerClients(toolLoop)

        expect(getRunServerClient(toolLoop, wsUrlOf('srv-a'))).toBeNull()
        expect(h.transports.every((transport) => transport.closed)).toBe(true)
    })

    test('the start time setting decides how long an HTTP server may take, and the notice names it', async () => {
        onTestFinished(async () => { await setMcpLimit('startSeconds', MCP_LIMIT_DEFAULTS.startSeconds) })
        await setMcpLimit('startSeconds', 45)
        vi.useFakeTimers()
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        enable('w', 'srv-a')
        rig.handlers.set(ORIGIN_A, () => new Promise<Response>(() => {}))
        const pending = list()
        await vi.waitFor(() => expect(callsTo(ORIGIN_A)).toHaveLength(1))

        vi.advanceTimersByTime(44_000)
        expect(h.transports[0].closed).toBe(false)
        vi.advanceTimersByTime(1_000)

        expect(textOf(await pending, 'timedOut:srv-a')).toBe(language.utility.servers.timedOut('Alpha', 45))
    })

    test('T64c the budget closes a pending creation at once, names the server, and no timer outlives the phase', async () => {
        vi.useFakeTimers()
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        add('srv-b', 'Beta', `${ORIGIN_B}/mcp`)
        enable('w', 'srv-a')
        enable('w', 'srv-b')
        rig.handlers.set(ORIGIN_A, () => new Promise<Response>(() => {}))
        const pending = list()
        await vi.waitFor(() => expect(callsTo(ORIGIN_A)).toHaveLength(1))

        vi.advanceTimersByTime(SERVER_LISTING_BUDGET_MS)
        const aTransport = h.transports[0]
        expect(aTransport.closed).toBe(true)
        const listing = await pending

        expect(textOf(listing, 'timedOut:srv-a')).toBe(language.utility.servers.timedOut('Alpha', 20))
        expect(listing.tools.map((offered) => offered.name)).toEqual(['b_tool'])
        expect(vi.getTimerCount()).toBe(0)
    })

    test('the 20 s timer is cleared when every server has answered', async () => {
        vi.useFakeTimers()
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        enable('w', 'srv-a')

        const listing = await list()

        expect(listing.tools.map((offered) => offered.name)).toEqual(['a_tool'])
        expect(vi.getTimerCount()).toBe(0)
    })
})

describe('the window between a reference\'s resolution and its client', () => {
    async function twoServers(): Promise<{ held: ReturnType<typeof deferred>, pending: Promise<ServerListing> }> {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        add('srv-b', 'Beta', `${ORIGIN_B}/mcp`)
        enable('w', 'srv-a')
        enable('w', 'srv-b')
        const held = deferred()
        rig.keyHold = { prefix: 'mcp:srv-b:', promise: held.promise, reached: false }
        const pending = list()
        await vi.waitFor(() => expect(rig.keyHold?.reached).toBe(true))
        return { held, pending }
    }

    function expectOnlyBListed(listing: ServerListing, changedKey: string): void {
        expect(callsTo(ORIGIN_A)).toEqual([])
        expect(callsTo('https://a2.example.invalid')).toEqual([])
        expect(keys(listing)).toEqual([changedKey])
        expect(textOf(listing, changedKey)).toBe(language.utility.servers.serverChanged('Alpha'))
        expect(listing.tools.map((offered) => offered.name)).toEqual(['b_tool'])
        expect(h.transports).toHaveLength(1)
    }

    test('T64dw (1) a user edit of the first server while the second one reads its secret: no request to it, no transport, one notice', async () => {
        const { held, pending } = await twoServers()
        rig.handlers.set('https://a2.example.invalid', server([tool('moved')]))

        expect(writeServerRecord('srv-a', { url: 'https://a2.example.invalid/mcp', secretValues: { token: 'typed-new' } }, 'user-edit', { newRev: () => '9'.repeat(32), now: () => 2 }).ok).toBe(true)
        held.resolve()
        const listing = await pending

        expectOnlyBListed(listing, 'serverChanged:srv-a')
    })

    test('T64dw (2) removing the first record in that window', async () => {
        const { held, pending } = await twoServers()

        expect((await removeServerRecord(recordOf('srv-a'), async () => true)).ok).toBe(true)
        held.resolve()
        const listing = await pending

        expectOnlyBListed(listing, 'serverChanged:srv-a')
    })

    test('T64dw (3) disabling the first server in this workspace in that window', async () => {
        const { held, pending } = await twoServers()
        const ref = $state.snapshot((DBState.db.utilityWorkspaces![0].config as unknown as { enabledMcp: unknown[] }).enabledMcp[0])

        expect(removeMcpServer('w', 0, ref).ok).toBe(true)
        held.resolve()
        const listing = await pending

        expectOnlyBListed(listing, 'serverChanged:srv-a')
    })

    test('T64dw (4) disabling it in another workspace does not touch this run', async () => {
        const { held, pending } = await twoServers()
        enable('other', 'srv-a')
        const ref = $state.snapshot((DBState.db.utilityWorkspaces![1].config as unknown as { enabledMcp: unknown[] }).enabledMcp[0])

        expect(removeMcpServer('other', 0, ref).ok).toBe(true)
        held.resolve()
        const listing = await pending

        expect(listing.notices).toEqual([])
        expect(listing.tools.map((offered) => offered.name)).toEqual(['a_tool', 'b_tool'])
    })

    test('T64dx the second server is disabled while the first one reads its secret: no request to it', async () => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        add('srv-b', 'Beta', `${ORIGIN_B}/mcp`)
        enable('w', 'srv-a')
        enable('w', 'srv-b')
        const held = deferred()
        rig.keyHold = { prefix: 'mcp:srv-a:', promise: held.promise, reached: false }
        const pending = list()
        await vi.waitFor(() => expect(rig.keyHold?.reached).toBe(true))
        const ref = $state.snapshot((DBState.db.utilityWorkspaces![0].config as unknown as { enabledMcp: unknown[] }).enabledMcp[1])

        expect(removeMcpServer('w', 1, ref).ok).toBe(true)
        held.resolve()
        const listing = await pending

        expect(callsTo(ORIGIN_B)).toEqual([])
        expect(keys(listing)).toEqual(['serverChanged:srv-b'])
        expect(listing.tools.map((offered) => offered.name)).toEqual(['a_tool'])
    })

    test('a later reference whose record became unreadable before its turn is skipped as changed', async () => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        add('srv-b', 'Beta', `${ORIGIN_B}/mcp`)
        enable('w', 'srv-a')
        enable('w', 'srv-b')
        const held = deferred()
        rig.keyHold = { prefix: 'mcp:srv-a:', promise: held.promise, reached: false }
        const pending = list()
        await vi.waitFor(() => expect(rig.keyHold?.reached).toBe(true))
        // hand-edited: a record of a newer build that this build cannot read; no writer ran, so only the record check can see it.
        ;(recordOf('srv-b') as unknown as { v: number }).v = 2

        held.resolve()
        const listing = await pending

        expect(callsTo(ORIGIN_B)).toEqual([])
        expect(keys(listing)).toEqual(['serverChanged:srv-b'])
    })

    test('T64dz a server that settled and was stored, then changed while a later one was pending, offers none of its tools', async () => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        add('srv-b', 'Beta', `${ORIGIN_B}/mcp`)
        enable('w', 'srv-a')
        enable('w', 'srv-b')
        const gate = deferred()
        const quick = server([tool('b_tool')])
        rig.handlers.set(ORIGIN_B, async (call) => { await gate.promise; return quick(call) })
        const url = wsUrlOf('srv-a')
        const pending = list()
        await vi.waitFor(() => expect(getRunServerClient(toolLoop, url)).not.toBeNull())

        expect(writeServerRecord('srv-a', { url: 'https://a2.example.invalid/mcp' }, 'user-edit', { newRev: () => '8'.repeat(32), now: () => 2 }).ok).toBe(true)
        gate.resolve()
        const listing = await pending

        expect(listing.tools.map((offered) => offered.name)).toEqual(['b_tool'])
        expect(keys(listing)).toEqual(['serverChanged:srv-a'])
        expect(getRunServerClient(toolLoop, url)).toBeNull()
    })
})

describe('the run state the listing needs', () => {
    test('a run that was bound before the listing keeps its record: listing twice on one loop state replaces, never doubles', async () => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        enable('w', 'srv-a')
        beginRunServerClients(toolLoop, 'w')

        const listing = await list()

        expect(listing.tools).toHaveLength(1)
    })
})

describe('the stdio servers of the workspace', () => {
    const extraRuns: Array<{ ctl: AbortController, loop: ToolLoopState }> = []
    const listed = new Set<string>()

    function addStdio(id: string, name: string, extra: { env?: [string, string][], secret?: boolean } = {}): McpServerRecord {
        const result = addServerRecord(
            {
                kind: 'stdio', name, command: `cmd-${id}`, args: ['-y', 'x'], env: extra.env ?? [],
                slots: extra.secret === true ? [{ slot: 'API_TOKEN', use: 'env' }] : [],
            },
            { newId: () => id, newRev: () => `${(++seq).toString(16).padStart(32, '0')}`, now: () => 1 },
        )
        if (result.ok === false) {
            throw new Error(`fixture refused: ${result.reason}`)
        }
        // A program outside the built-in names starts only from the device's own list.
        listed.add(`cmd-${id}`)
        h.store.files.set('consent/mcp-own-programs.json', new TextEncoder().encode(JSON.stringify({ v: 1, programs: [...listed] })))
        if (extra.secret === true) {
            rig.values.set(`mcp:${id}:API_TOKEN`, `tok-${id}`)
        }
        enable('w', id)
        return recordOf(id)
    }

    const stdioUrlOf = (id: string) => `wsmcp:stdio/${id}/${defHash(recordOf(id))}`

    function newRun(): ToolLoopState {
        const ctl = new AbortController()
        const loop = newToolLoop(ctl.signal)
        extraRuns.push({ ctl, loop })
        return loop
    }

    const listIn = (loop: ToolLoopState, over: Parameters<typeof listWorkspaceServerTools>[1] = {}) =>
        listWorkspaceServerTools({ mode: 'utility', workspaceId: 'w', toolLoop: loop }, seams(over))

    const names = (listing: ServerListing) => listing.tools.map((offered) => offered.name)

    async function until(condition: () => boolean): Promise<void> {
        for (let round = 0; round < 100 && !condition(); round++) {
            await vi.advanceTimersByTimeAsync(0)
        }
        expect(condition()).toBe(true)
    }

    afterEach(() => {
        for (const answer of h.open) {
            answer(false)
        }
        for (const run of extraRuns) {
            run.ctl.abort()
            endRunServerClients(run.loop)
        }
        extraRuns.length = 0
    })

    test('T13 a stdio reference on the desktop asks once, starts the exact record spec and offers the tools of the server under its wsmcp URL', async () => {
        addStdio('s1', 'First', { env: [['MODE', 'fast']], secret: true })
        sh.tools.set('cmd-s1', [tool('one')])

        const listing = await list()

        expect(h.prompts).toHaveLength(1)
        expect(h.prompts[0]).toContain('First')
        expect(sh.children).toHaveLength(1)
        expect(sh.children[0]).toMatchObject({ command: 'cmd-s1', args: ['-y', 'x'], env: { MODE: 'fast', API_TOKEN: 'tok-s1' } })
        expect(listing.tools.map((offered) => [offered.name, offered.mcpURL])).toEqual([['one', stdioUrlOf('s1')]])
        expect(listing.notices).toEqual([])
    })

    test('T13n a listing with an SDK-framed child, which never answers a notification, lists its tools with no notice', async () => {
        vi.useFakeTimers()
        addStdio('s1', 'First')
        const pending = list()

        await vi.advanceTimersByTimeAsync(Math.max(SERVER_LISTING_BUDGET_MS, WORKSPACE_STDIO_START_MS))
        const listing = await pending

        expect(names(listing)).toEqual(['s_tool'])
        expect(listing.notices).toEqual([])
        expect(sh.children[0].killed).toBe(0)
    })

    test('T13h a bound call to an SDK-framed child starts it with the id-less notification written, and the use succeeds', async () => {
        vi.useFakeTimers()
        addStdio('s1', 'First')
        toolLoop.workspace = { id: 'w' }
        toolLoop.advertised = new Set([advertisedToolKey('s_tool', stdioUrlOf('s1'))])
        const pending = callWorkspaceStdio(stdioUrlOf('s1'), 's_tool', {}, toolLoop, { desktop: true, connectionKey })

        await vi.advanceTimersByTimeAsync(WORKSPACE_STDIO_START_MS)
        const used = await pending

        expect(used.ok).toBe(true)
        expect(JSON.stringify(used)).toContain('ok')
        expect(sh.children[0].killed).toBe(0)
        const methods = sh.children[0].writes.map((write) => JSON.parse(write) as { id?: string, method?: string })
        expect(methods.map((message) => message.method)).toEqual(['ping', 'initialize', 'notifications/initialized', 'tools/call'])
        expect('id' in methods[2]).toBe(false)
    })

    test('T-A8 off the desktop the server is marked, nothing is asked, read or started', async () => {
        addStdio('s1', 'First', { secret: true })

        const listing = await list({ isTauri: false, desktop: false })

        expect(keys(listing)).toEqual(['desktopOnly:s1'])
        expect(listing.tools).toEqual([])
        expect(h.prompts).toEqual([])
        expect(rig.keyReads).toEqual([])
        expect(sh.children).toEqual([])
    })

    test('T26s a stdio reference before an HTTP reference: tools and name collisions follow the reference order across both kinds', async () => {
        addStdio('s1', 'First')
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        enable('w', 'srv-a')
        sh.tools.set('cmd-s1', [tool('shared')])
        rig.handlers.set(ORIGIN_A, server([tool('shared'), tool('own')]))

        const listing = await list()

        expect(listing.tools.map((offered) => [offered.name, offered.mcpURL])).toEqual([['shared', stdioUrlOf('s1')], ['own', wsUrlOf('srv-a')]])
        expect(textOf(listing, 'skippedTools:srv-a')).toBe('Skipped 1 tool from Alpha: invalid or duplicate name.')
    })

    test('T27c a consent answered after the 20 s listing budget still lists, because the budget starts after the consent', async () => {
        vi.useFakeTimers()
        addStdio('s1', 'First')
        h.policy = () => null
        const pending = list()
        await until(() => h.open.length === 1)

        await vi.advanceTimersByTimeAsync(25_000)
        h.open[0](true)
        const listing = await pending

        expect(names(listing)).toEqual(['s_tool'])
        expect(listing.notices).toEqual([])
    })

    test('T27e a Stop during an open stdio consent, after an HTTP reference listed: no tools, no notice, the HTTP transport closed, nothing started', async () => {
        add('srv-a', 'Alpha', `${ORIGIN_A}/mcp`)
        enable('w', 'srv-a')
        addStdio('s1', 'First')
        h.policy = () => null
        const pending = list()
        await vi.waitFor(() => expect(h.open).toHaveLength(1))

        controller.abort()
        const listing = await pending

        expect(listing).toEqual({ tools: [], notices: [] })
        expect(h.transports.length).toBeGreaterThan(0)
        expect(h.transports.every((transport) => transport.closed)).toBe(true)
        expect(sh.children).toEqual([])
    })

    test('T27g (i) a server that answers the handshake but never `tools/list`: timedOut when the first-start time after the admission is over, the next server is still listed, the first stays running', async () => {
        vi.useFakeTimers()
        addStdio('s1', 'First')
        addStdio('s2', 'Second')
        sh.silentList.add('cmd-s1')
        sh.tools.set('cmd-s2', [tool('two')])
        const pending = list()
        await until(() => sh.children.length === 1 && sh.children[0].writes.some((write) => write.includes('tools/list')))

        await vi.advanceTimersByTimeAsync(WORKSPACE_STDIO_START_MS)
        const listing = await pending

        expect(keys(listing)).toEqual(['timedOut:s1'])
        expect(textOf(listing, 'timedOut:s1')).toBe(language.utility.servers.timedOut('First', 120))
        expect(names(listing)).toEqual(['two'])
        expect(sh.children).toHaveLength(2)
        expect(sh.children[0].killed).toBe(0)
    })

    test('T27g (ii) a server that answers a ping but never `initialize`: timedOut, the child is killed at the start bound, and the next server is still listed', async () => {
        vi.useFakeTimers()
        addStdio('s1', 'First')
        addStdio('s2', 'Second')
        sh.silentInit.add('cmd-s1')
        sh.tools.set('cmd-s2', [tool('two')])
        const pending = list()
        await until(() => sh.children.length === 1 && sh.children[0].writes.some((write) => write.includes('initialize')))

        await vi.advanceTimersByTimeAsync(Math.max(SERVER_LISTING_BUDGET_MS, WORKSPACE_STDIO_START_MS))
        const listing = await pending

        expect(keys(listing)).toEqual(['timedOut:s1'])
        expect(names(listing)).toEqual(['two'])
        expect(sh.children[0].killed).toBe(1)
    })

    test('T27g (ii-j) a second listing that joins the hung start 5 s later also gets timedOut, not unreachable', async () => {
        vi.useFakeTimers()
        addStdio('s1', 'First')
        sh.silentInit.add('cmd-s1')
        const first = list()
        await until(() => sh.children.length === 1 && sh.children[0].writes.some((write) => write.includes('initialize')))
        await vi.advanceTimersByTimeAsync(5_000)
        const second = listIn(newRun())
        await vi.advanceTimersByTimeAsync(0)

        await vi.advanceTimersByTimeAsync(WORKSPACE_STDIO_START_MS)
        const [one, two] = await Promise.all([first, second])

        expect(keys(one)).toEqual(['timedOut:s1'])
        expect(keys(two)).toEqual(['timedOut:s1'])
        expect(sh.children).toHaveLength(1)
        expect(sh.children[0].killed).toBe(1)
    })

    test('T60s a stdio server invalidated while the next server\'s consent is open offers no tools and gives exactly one serverChanged', async () => {
        addStdio('s1', 'First')
        addStdio('s2', 'Second')
        sh.tools.set('cmd-s1', [tool('one')])
        sh.tools.set('cmd-s2', [tool('two')])
        h.policy = (message) => message.includes('Second') ? null : true
        const pending = list()
        await vi.waitFor(() => expect(h.open).toHaveLength(1))

        invalidateServerClients('s1')
        h.open[0](true)
        const listing = await pending

        expect(names(listing)).toEqual(['two'])
        expect(keys(listing)).toEqual(['serverChanged:s1'])
        expect(sh.children[0].killed).toBe(1)
    })

    test('T60t a server that idled out while the next server\'s consent was open still offers its tools, and its next call starts it again without asking', async () => {
        vi.useFakeTimers()
        addStdio('s1', 'First')
        addStdio('s2', 'Second')
        sh.tools.set('cmd-s1', [tool('one')])
        sh.tools.set('cmd-s2', [tool('two')])
        h.policy = (message) => message.includes('Second') ? null : true
        const pending = list()
        await until(() => h.open.length === 1)

        await vi.advanceTimersByTimeAsync(WORKSPACE_STDIO_IDLE_MS)
        expect(sh.children[0].killed).toBe(1)
        h.open[0](true)
        const listing = await pending

        expect(names(listing)).toEqual(['one', 'two'])
        expect(keys(listing)).toEqual([])
        toolLoop.workspace = { id: 'w' }
        toolLoop.advertised = new Set([advertisedToolKey('one', stdioUrlOf('s1'))])
        const used = await callWorkspaceStdio(stdioUrlOf('s1'), 'one', {}, toolLoop, { desktop: true, connectionKey })
        expect(used.ok).toBe(true)
        expect(sh.children.filter((child) => child.command === 'cmd-s1')).toHaveLength(2)
        expect(h.prompts).toHaveLength(2)
    })

    test('T60t (close) a server whose program exited while the next server\'s consent was open still offers its tools', async () => {
        addStdio('s1', 'First')
        addStdio('s2', 'Second')
        sh.tools.set('cmd-s1', [tool('one')])
        sh.tools.set('cmd-s2', [tool('two')])
        h.policy = (message) => message.includes('Second') ? null : true
        const pending = list()
        await vi.waitFor(() => expect(h.open).toHaveLength(1))

        for (const handler of sh.children[0].closeHandlers) {
            handler()
        }
        h.open[0](true)
        const listing = await pending

        expect(names(listing)).toEqual(['one', 'two'])
        expect(keys(listing)).toEqual([])
    })

    test('T-DN a decline shows nothing on the run that asked, `declinedOnPage` on the later runs, and the question again after the reset', async () => {
        addStdio('s1', 'First')
        h.policy = () => false

        const first = await listIn(newRun())
        expect(first).toEqual({ tools: [], notices: [] })
        expect(h.prompts).toHaveLength(1)

        const second = await listIn(newRun())
        expect(keys(second)).toEqual(['declinedOnPage:s1'])
        expect(textOf(second, 'declinedOnPage:s1')).toBe(language.utility.servers.declinedOnPage('First'))
        expect(h.prompts).toHaveLength(1)
        expect(sh.children).toEqual([])

        resetWorkspaceStdioDecline({ workspaceId: 'w', entryId: 's1' })
        const third = await listIn(newRun())
        expect(third).toEqual({ tools: [], notices: [] })
        expect(h.prompts).toHaveLength(2)
    })

    test('T-DN a run that shared the prompt of the run that asked shows no notice either', async () => {
        addStdio('s1', 'First')
        h.policy = () => null
        const admit = vi.spyOn(await import('../../mcp/stdioApproval'), 'admitWorkspaceStdio')
        onTestFinished(() => admit.mockRestore())
        const one = listIn(newRun())
        const two = listIn(newRun())
        await vi.waitFor(() => expect(h.open).toHaveLength(1))
        // The second run has joined the open question once both have reached the approval.
        await vi.waitFor(() => expect(admit).toHaveBeenCalledTimes(2))
        await new Promise((resolve) => setTimeout(resolve, 20))

        h.open[0](false)
        const [a, b] = await Promise.all([one, two])

        expect(a).toEqual({ tools: [], notices: [] })
        expect(b).toEqual({ tools: [], notices: [] })
        expect(h.prompts).toHaveLength(1)
    })

    test('T59b-l a listing that meets the restore seal offers no tools, shows no notice, asks nothing and starts nothing', async () => {
        addStdio('s1', 'First')
        const cleared = await clearWorkspaceStdioApprovalsForRestore()
        try {
            const listing = await list()

            expect(listing).toEqual({ tools: [], notices: [] })
            expect(h.prompts).toEqual([])
            expect(sh.children).toEqual([])
        } finally {
            if (cleared.ok) {
                cleared.release()
            }
        }
    })
})

describe('the servers ticked for chats without a workspace (#3057 L16)', () => {
    const looseList = () => listWorkspaceServerTools({ mode: 'utility', workspaceId: LOOSE_SCOPE, toolLoop, reservedNames: looseReservedNames() }, seams())

    beforeEach(() => {
        h.store = createMemoryByteStore()
        resetLooseToolsForTests()
        resetWorkspaceStdioForTests()
        markLooseRun(toolLoop)
    })

    test('only a ticked server is contacted, and a server may use the names of the workspace file tools but of no offered built-in tool', async () => {
        rig.handlers.set(ORIGIN_A, server([tool('read_file'), tool('calculate'), tool('read_skill'), tool('delegate_task')]))
        add('a', 'A', `${ORIGIN_A}/mcp`)
        add('b', 'B', `${ORIGIN_B}/mcp`)
        await setLooseServer('a', true)

        const listing = await looseList()

        expect(listing.tools.map((item) => [item.name, item.mcpURL])).toEqual([['read_file', wsUrlOf('a')]])
        expect(keys(listing)).toEqual(['skippedTools:a'])
        expect(callsTo(ORIGIN_B)).toEqual([])
    })

    test('a server changed since its tick is not contacted and gives the notice of the list', async () => {
        add('a', 'A', `${ORIGIN_A}/mcp`)
        await setLooseServer('a', true)
        writeServerRecord('a', { url: `${ORIGIN_C}/mcp` }, 'user-edit', { newRev: () => 'f'.repeat(32), now: () => 2 })

        const listing = await looseList()

        expect(listing.tools).toEqual([])
        expect(textOf(listing, 'unavailableEntry')).toBe(language.utility.servers.unavailableTick)
        expect(rig.calls).toEqual([])
    })

    test('a program asks before its first start, without naming a workspace, and a decline starts nothing', async () => {
        const added = addServerRecord({ kind: 'stdio', name: 'Prog', command: 'npx', args: ['-y', 'pkg'], env: [] }, { newId: () => 's', newRev: () => 'e'.repeat(32), now: () => 1 })
        expect(added.ok).toBe(true)
        await setLooseServer('s', true)
        h.policy = () => false

        const refused = await looseList()

        expect(refused.tools).toEqual([])
        expect(sh.children).toEqual([])
        expect(h.prompts).toHaveLength(1)
        expect(h.prompts[0]).toContain(language.alerts.mcpStdioConsentNoWorkspace('"Prog"'))

        // The answer is kept for this page; the notice names the remedy, and a yes then starts the program and its call runs.
        expect(textOf(await looseList(), 'declinedOnPage:s')).toBe(language.utility.servers.declinedTick('Prog'))
        resetWorkspaceStdioDecline({ workspaceId: LOOSE_SCOPE, entryId: 's' })
        h.policy = () => true
        const allowed = await looseList()
        expect(allowed.tools.map((item) => item.name)).toEqual(['s_tool'])
        toolLoop.advertised = new Set([advertisedToolKey('s_tool', allowed.tools[0].mcpURL)])
        expect(await callWorkspaceStdio(allowed.tools[0].mcpURL, 's_tool', {}, toolLoop, { desktop: true, connectionKey })).toMatchObject({ ok: true })
        const unmarked = newToolLoop(null)
        unmarked.advertised = toolLoop.advertised
        expect(await callWorkspaceStdio(allowed.tools[0].mcpURL, 's_tool', {}, unmarked, { desktop: true, connectionKey })).toEqual({ ok: false, why: 'changed' })
    })
})
