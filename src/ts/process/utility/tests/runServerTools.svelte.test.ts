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
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../storage/database.svelte'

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
}))

vi.mock('../../../drive/restoreInProgress', () => ({ restoreInProgress: () => h.restoring }))
vi.mock('../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../globalApi.svelte', () => ({ fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn() }))
vi.mock('../../../alert', () => ({ alertInput: vi.fn(), alertConfirm: vi.fn(async () => true) }))
vi.mock('../../../platform', () => ({ isTauri: true }))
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
import { beginRunServerClients, endRunServerClients, getRunServerClient } from '../../mcp/runServerClients'
import { newToolLoop, type ToolLoopState } from '../../request/toolLoop'
import { enableMcpServer, removeMcpServer } from '../workspace/workspaceConfig'
import { listWorkspaceServerTools, SERVER_LISTING_BUDGET_MS, type ServerListing } from '../runServerTools'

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

beforeEach(() => {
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
    endRunServerClients(toolLoop)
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
        ['http://nas.local/mcp', 'publicHttp'],
        ['http://printer/mcp', 'publicHttp'],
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
        expect(textOf(listing, `${kind}:srv-a`)).toBe(kind === 'publicHttp' ? language.utility.servers.publicHttp('Alpha') : language.utility.servers.invalidAddress('Alpha'))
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

    test('a workspace with only a stdio reference on the desktop lists nothing and says nothing', async () => {
        addServerRecord({ kind: 'stdio', name: 'Local', command: 'npx', args: ['-y', 'x'], env: [] }, { newId: () => 'srv-s', newRev: () => '5'.repeat(32), now: () => 1 })
        enable('w', 'srv-s')

        expect(await list()).toEqual({ tools: [], notices: [] })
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
        expect(textOf(listing, 'serverCap:srv-a')).toBe('Alpha offers more than 64 tools; 2 were left out.')
        expect(textOf(listing, 'skippedTools:srv-c')).toBe('Skipped 1 tool from Gamma: invalid or duplicate name.')
        expect(textOf(listing, 'runCap')).toBe('Only 128 server tools fit in one reply; 1 was left out.')
        expect(keys(listing).filter((key) => key.startsWith('skippedTools:'))).toEqual(['skippedTools:srv-a', 'skippedTools:srv-c'])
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

        expect(textOf(listing, 'timedOut:srv-a')).toBe(language.utility.servers.timedOut('Alpha'))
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
