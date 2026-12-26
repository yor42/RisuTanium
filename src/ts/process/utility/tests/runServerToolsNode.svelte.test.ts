/**
 * The listing of a workspace's HTTP servers on a Node-served page (`listWorkspaceServerTools` with the `node` route):
 * which servers are offered, which notice each refusal gives, and that nothing is sent where the rules say so.
 *
 * Real: the listing, the run clients, the transport, `MCPClient`, the record writers, `nodeLibraryAvailable`, and for the
 * reference rows the real sender (`nodeLibraryFetch`) over a recording `fetch` source. MOCKED: the platform flags,
 * `nodeCaps`, the recording `fetch` seam that stands in for the sender elsewhere, the private-network toggle and the
 * per-server consent store (read counters), the slot vault, the alert and global API modules. Rows marked guard pass with
 * and without the Node route. Nothing here says anything about the real server: `nodeLibrarySender.test.ts` does.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../storage/database.svelte'

vi.mock(import('../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
    } as typeof import('../../../stores.svelte')
})

const h = vi.hoisted(() => ({
    isTauri: false,
    isNodeServer: true,
    libraryProxy: true,
    privateProxy: false,
    /** The caps fields of the MCP programs; `ok` false is a failed read. */
    ok: true,
    mcpPrograms: undefined as string | undefined,
    allowPrivateReads: 0,
    consentReads: 0,
    stdioListed: 0,
    stdioImported: 0,
    /** Carrier ids read through the vault read seam by anything, and OAuth egress objects built. */
    vaultReads: [] as string[],
    egressBuilt: 0,
}))

vi.mock('../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../globalApi.svelte', () => ({
    fetchNative: vi.fn(),
    globalFetch: vi.fn(),
    openURL: vi.fn(),
    addFetchLog: vi.fn(() => ({ success: true, response: '' })),
    fetchLogRedactor: () => (_field: string, text: string) => text,
}))
vi.mock('../../../alert', () => ({
    alertInput: vi.fn(),
    alertError: vi.fn(),
    waitUnreadNotice: vi.fn(async () => {}),
    alertConfirm: vi.fn(async () => true),
}))
vi.mock('../../../util', () => ({ sleep: async () => {} }))
vi.mock('../../../platform', () => ({
    get isTauri() { return h.isTauri },
    get isNodeServer() { return h.isNodeServer },
}))
vi.mock('../../../storage/nodeStorage', () => ({
    nodeCaps: async () => ({ ok: h.ok, workspace: true, libraryProxy: h.libraryProxy, privateProxy: h.privateProxy, serverClockOffset: 0, mcpPrograms: h.mcpPrograms }),
    nodeServerAuthHeader: async () => 'auth',
}))
vi.mock('../../../storage/tauriByteTransport', () => ({ isAndroidTransport: () => false, transportKind: () => 'other' }))
vi.mock('../../../network/privateNetworkConsent', () => ({
    getAllowPrivate: vi.fn(async () => { h.allowPrivateReads++; return true }),
}))
vi.mock('../../../network/mcpServerNetworkConsent', () => ({
    hasServerLanConsent: vi.fn(async () => { h.consentReads++; return true }),
}))
vi.mock('../../mcp/workspaceStdio', () => {
    h.stdioImported++
    return { listWorkspaceStdio: vi.fn(async () => { h.stdioListed++; return { kind: 'failed' } }) }
})
// Every read of a slot value goes through `connectionKey`; this wrapper counts them, the listing's own seam aside.
vi.mock('../../../connections/keyAccess', async (importOriginal) => {
    const original = await importOriginal<typeof import('../../../connections/keyAccess')>()
    return {
        ...original,
        connectionKey: async (carrier: Parameters<typeof original.connectionKey>[0]) => {
            h.vaultReads.push(String((carrier as { id?: unknown }).id))
            return await original.connectionKey(carrier)
        },
    }
})
vi.mock('../../mcp/libraryTransport', async (importOriginal) => {
    const original = await importOriginal<typeof import('../../mcp/libraryTransport')>()
    return {
        ...original,
        createOAuthEgress: (...args: Parameters<typeof original.createOAuthEgress>) => {
            h.egressBuilt++
            return original.createOAuthEgress(...args)
        },
    }
})
vi.mock('src/ts/android/keyVault', () => ({
    wrapKey: vi.fn((plain: string) => Promise.resolve({ ok: true as const, value: Buffer.from('ENV:' + Buffer.from(plain).toString('hex')).toString('base64') })),
    unwrapKey: vi.fn((envelope: string) => Promise.resolve({
        ok: true as const,
        value: Buffer.from(Buffer.from(envelope, 'base64').toString().slice(4), 'hex').toString(),
    })),
    watchdogFired: () => false,
}))

import { language } from 'src/lang'
import { DBState } from '../../../stores.svelte'
import { NativeDestinationError, setNodeLibrarySourceForTests, type libraryNativeFetch } from '../../../network/untrustedFetch'
import { defHash } from '../../mcp/library/mcpServerHash'
import { addServerRecord, writeServerRecord, type NewServerInput, type OAuthBinding } from '../../mcp/library/mcpServerModel.svelte'
import { resetOAuthStoreForTests } from '../../mcp/library/mcpOAuthStore'
import type { McpServerRecord } from '../../mcp/library/mcpServerRecord'
import { endRunServerClients } from '../../mcp/runServerClients'
import { resetVaultStoreForTest } from '../../../connections/keyVaultStore.svelte'
import { newToolLoop, type ToolLoopState } from '../../request/toolLoop'
import { enableMcpServer } from '../workspace/workspaceConfig'
import { listWorkspaceServerTools, type ServerListing } from '../runServerTools'

type Call = { url: string, origin: string, method: string, headers: Record<string, string>, body: string | undefined, rpc: string | undefined }
type Handler = (call: Call) => Response | Promise<Response>

const ORIGIN_A = 'https://a.example.invalid'
const ID_A = '0b9c1d2e-3f40-4a51-8b62-73c84d95e6f7'
const ID_B = '1c0d2e3f-4a51-4b62-8c73-84d95e6f7081'
const URL_A = `${ORIGIN_A}/mcp`
const BINDING: OAuthBinding = { url: URL_A, clientId: 'client-1', tokenUrl: 'https://auth.invalid/token', at: 5 }
const REFERENCE = '${RISU_X_KEY}'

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
            return json({ jsonrpc: '2.0', id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 's', version: '1' } } })
        }
        if (call.rpc === 'tools/list') {
            return json({ jsonrpc: '2.0', id, result: { tools } })
        }
        return json({ jsonrpc: '2.0', id, result: {} })
    }
}

const rig = { calls: [] as Call[], handler: server([tool('a_tool')]) as Handler, keyReads: [] as string[], values: new Map<string, string>() }

const fetchSeam = (async (url: string, arg: Parameters<typeof libraryNativeFetch>[1]) => {
    const call: Call = {
        url, origin: new URL(url).origin, method: arg.method, headers: arg.headers, body: arg.body,
        rpc: arg.body ? (JSON.parse(arg.body) as { method?: string }).method : undefined,
    }
    rig.calls.push(call)
    return await rig.handler(call)
}) as typeof libraryNativeFetch

const connectionKey = async (carrier: { id: string }): Promise<string> => {
    rig.keyReads.push(carrier.id)
    return rig.values.get(carrier.id) ?? ''
}

const records = (): McpServerRecord[] => DBState.db.utilityMcpServers as unknown as McpServerRecord[]
const recordOf = (id: string): McpServerRecord => {
    const found = records().find((record) => record.id === id)
    if (found === undefined) {
        throw new Error(`no record ${id}`)
    }
    return found
}

function add(id: string, name: string, input: Partial<NewServerInput> & { url?: string } = {}): McpServerRecord {
    const result = addServerRecord({ kind: 'http', name, url: URL_A, ...input } as NewServerInput, { newId: () => id, newRev: () => 'a'.repeat(32), now: () => 1 })
    if (result.ok === false) {
        throw new Error(`fixture refused: ${result.reason}`)
    }
    expect(enableMcpServer('w', id, 1).ok).toBe(true)
    return recordOf(id)
}

/** Points the workspace's refs at the live records as they are now, the way a restored config does. Hand-edited fixtures use it. */
function refsFromLive(ids: string[]): void {
    const workspace = (DBState.db.utilityWorkspaces ?? []).find((item) => item.id === 'w')
    if (workspace === undefined) {
        throw new Error('no workspace')
    }
    workspace.config = { v: 1, enabledMcp: ids.map((id) => ({ id, hash: defHash(recordOf(id)), at: 1 })) } as unknown as typeof workspace.config
}

let toolLoop: ToolLoopState
let controller: AbortController

function list(over: Parameters<typeof listWorkspaceServerTools>[1] = {}): Promise<ServerListing> {
    return listWorkspaceServerTools({ mode: 'utility', workspaceId: 'w', toolLoop }, { isTauri: false, desktop: false, fetch: fetchSeam, connectionKey, ...over })
}

const keys = (listing: ServerListing) => listing.notices.map((notice) => notice.key)
const textOf = (listing: ServerListing, key: string) => listing.notices.find((notice) => notice.key === key)?.text

beforeEach(() => {
    resetVaultStoreForTest()
    resetOAuthStoreForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'w', name: 'W', createdAt: 1, files: [] }] } as unknown as Database
    h.isTauri = false
    h.isNodeServer = true
    h.libraryProxy = true
    h.privateProxy = false
    h.ok = true
    h.mcpPrograms = undefined
    h.allowPrivateReads = 0
    h.consentReads = 0
    h.stdioListed = 0
    h.stdioImported = 0
    h.vaultReads.length = 0
    h.egressBuilt = 0
    rig.calls.length = 0
    rig.keyReads.length = 0
    rig.values.clear()
    rig.handler = server([tool('a_tool')])
    controller = new AbortController()
    toolLoop = newToolLoop(controller.signal)
    vi.stubGlobal('document', new EventTarget())
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    endRunServerClients(toolLoop)
    setNodeLibrarySourceForTests()
    resetOAuthStoreForTests()
    resetVaultStoreForTest()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('M2-T2d availability in the listing', () => {
    test('a Node page whose server offers the route lists the server tools', async () => {
        add(ID_A, 'Alpha')
        const listing = await list()
        expect(listing.tools.map((entry) => entry.name)).toEqual(['a_tool'])
        expect(keys(listing)).toEqual([])
        expect(rig.calls.length).toBeGreaterThan(0)
    })

    test('without the route, one appOnly notice and nothing is sent', async () => {
        h.libraryProxy = false
        add(ID_A, 'Alpha')
        const listing = await list()
        expect(listing.tools).toEqual([])
        expect(keys(listing)).toEqual(['appOnly'])
        expect(rig.calls).toHaveLength(0)
    })

    test('guard: a plain web page, whatever a caps source claims, gives appOnly and sends nothing', async () => {
        h.isNodeServer = false
        add(ID_A, 'Alpha')
        const listing = await list()
        expect(keys(listing)).toEqual(['appOnly'])
        expect(rig.calls).toHaveLength(0)
    })

    test('guard: on Tauri the listing reads no capabilities and lists', async () => {
        h.isTauri = true
        h.isNodeServer = false
        h.libraryProxy = false
        add(ID_A, 'Alpha')
        const listing = await list({ isTauri: true })
        expect(listing.tools.map((entry) => entry.name)).toEqual(['a_tool'])
    })
})

describe('M2-T3b program servers on a Node page', () => {
    test('a program server gives no tool and no notice, and the program listing is never started', async () => {
        add(ID_A, 'Prog', { kind: 'stdio', command: 'npx', args: ['-y', 'x'], url: undefined } as Partial<NewServerInput>)
        const listing = await list()
        expect(listing.tools).toEqual([])
        expect(keys(listing)).toEqual([])
        expect(h.stdioListed).toBe(0)
        expect(h.stdioImported).toBe(0)
        expect(rig.calls).toHaveLength(0)
    })

    test.each<[string, boolean, string | undefined, number]>([
        ['no field', true, undefined, 0],
        ['an off server', true, 'off', 0],
        ['an absent field', true, 'absent', 0],
        ['failed caps', false, 'on', 0],
        ['a server with programs on', true, 'on', 1],
    ])('with %s the program listing runs only with programs on', async (_label, ok, mcpPrograms, listed) => {
        Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
        try {
            h.ok = ok
            h.mcpPrograms = mcpPrograms
            add(ID_A, 'Prog', { kind: 'stdio', command: 'npx', args: ['-y', 'x'], url: undefined } as Partial<NewServerInput>)
            const listing = await list()
            expect(h.stdioListed).toBe(listed)
            expect(listing.tools).toEqual([])
            expect(keys(listing)).toEqual(listed === 0 ? [] : [`unreachable:${ID_A}`])
            expect(rig.calls).toHaveLength(0)
        } finally {
            Reflect.deleteProperty(globalThis, '__NODE__')
        }
    })

    test('guard: a plain web page keeps the desktop-only notice for a program server', async () => {
        h.isNodeServer = false
        add(ID_A, 'Prog', { kind: 'stdio', command: 'npx', args: ['-y', 'x'], url: undefined } as Partial<NewServerInput>)
        const listing = await list()
        expect(keys(listing)).toEqual([`desktopOnly:${ID_A}`])
    })
})

describe('M2-T4 OAuth-bound servers on a Node page', () => {
    function signedIn(id: string): void {
        add(id, 'Alpha', { slots: [] })
        expect(writeServerRecord(id, { oauth: BINDING, values: { refresh: 'REFRESH-1', clientSecret: 'SECRET-1' } }, 'oauth-write').ok).toBe(true)
        refsFromLive([id])
    }

    /** The token endpoint of `BINDING` as the Node server would relay it: every request of the refresh goes through `/proxy-library`. */
    function tokenServer(answer: () => Response): { forms: string[] } {
        const forms: string[] = []
        setNodeLibrarySourceForTests({
            authHeader: async () => 'auth',
            fetch: async (_url, init) => {
                forms.push(new TextDecoder().decode(init.body as Uint8Array))
                return answer()
            },
        })
        return { forms }
    }

    test('T4 an OAuth-bound server is listed: the refresh goes through the Node route and the send carries the new bearer', async () => {
        signedIn(ID_A)
        const { forms } = tokenServer(() => json({ access_token: 'ACCESS-1', token_type: 'Bearer', refresh_token: 'REFRESH-2' }))
        const listing = await list()
        expect(listing.tools.map((entry) => entry.name)).toEqual(['a_tool'])
        expect(keys(listing)).toEqual([])
        expect(forms).toHaveLength(1)
        expect(new URLSearchParams(forms[0]).get('refresh_token')).toBe('REFRESH-1')
        expect(rig.calls.length).toBeGreaterThan(0)
        for (const call of rig.calls) {
            expect(call.headers.Authorization).toBe('Bearer ACCESS-1')
        }
        expect(h.allowPrivateReads).toBe(0)
        expect(h.consentReads).toBe(0)
    })

    test('the same server with its own header key is not bound and runs with that header', async () => {
        add(ID_A, 'Alpha', { slots: [{ slot: 'k', use: 'header', header: 'X-Key' }] })
        recordOf(ID_A).oauth = { ...BINDING }
        refsFromLive([ID_A])
        rig.values.set(`mcp:${ID_A}:k`, 'own-key')
        const listing = await list()
        expect(listing.tools.map((entry) => entry.name)).toEqual(['a_tool'])
        expect(keys(listing)).toEqual([])
        expect(rig.calls[0].headers['X-Key']).toBe('own-key')
        expect(Object.keys(rig.calls[0].headers).map((name) => name.toLowerCase())).not.toContain('authorization')
    })

    test('T4b a server with no key of its own that answers 401 asks for a sign-in, as in the app', async () => {
        add(ID_A, 'Alpha', { slots: [] })
        rig.handler = () => new Response('no', { status: 401 })
        const listing = await list()
        expect(keys(listing)).toEqual([`needsSignIn:${ID_A}`])
        expect(textOf(listing, `needsSignIn:${ID_A}`)).toBe(language.utility.servers.needsSignIn('Alpha'))
    })

    test.each([
        ['header', { slot: 'k', use: 'header' as const, header: 'X-Key' }],
        ['bearer', { slot: 'k', use: 'bearer' as const }],
    ])('a server with its own %s key that answers 401 says the server rejected the key, not to sign in', async (_name, slot) => {
        add(ID_A, 'Alpha', { slots: [slot] })
        refsFromLive([ID_A])
        rig.values.set(`mcp:${ID_A}:k`, 'own-key')
        rig.handler = () => new Response('no', { status: 401 })
        const listing = await list()
        expect(keys(listing)).toEqual([`keyRejected:${ID_A}`])
        expect(textOf(listing, `keyRejected:${ID_A}`)).toBe(language.utility.servers.keyRejected('Alpha'))
    })

    test('guard: on Tauri a 401 from a server with its own key keeps the sign-in notice', async () => {
        h.isTauri = true
        h.isNodeServer = false
        add(ID_A, 'Alpha', { slots: [{ slot: 'k', use: 'header', header: 'X-Key' }] })
        refsFromLive([ID_A])
        rig.values.set(`mcp:${ID_A}:k`, 'own-key')
        rig.handler = () => new Response('no', { status: 401 })
        const listing = await list({ isTauri: true })
        expect(keys(listing)).toEqual([`needsSignIn:${ID_A}`])
    })
})

describe('M2-T5 private destinations follow the server', () => {
    const PRIVATE = 'http://10.0.0.7/mcp'

    test('privateProxy false: a private literal gives needsServerLan, nothing is sent, and the page toggle and consent are never read', async () => {
        add(ID_A, 'Lan', { url: PRIVATE, slots: [] })
        const listing = await list()
        expect(keys(listing)).toEqual([`needsServerLan:${ID_A}`])
        expect(textOf(listing, `needsServerLan:${ID_A}`)).toBe(language.utility.servers.needsServerLan('Lan'))
        expect(rig.calls).toHaveLength(0)
        expect(h.allowPrivateReads).toBe(0)
        expect(h.consentReads).toBe(0)
    })

    test('privateProxy true: the same server is sent to, with the page toggle and consent still unread', async () => {
        h.privateProxy = true
        add(ID_A, 'Lan', { url: PRIVATE, slots: [] })
        const listing = await list()
        expect(listing.tools.map((entry) => entry.name)).toEqual(['a_tool'])
        expect(rig.calls.length).toBeGreaterThan(0)
        expect(h.allowPrivateReads).toBe(0)
        expect(h.consentReads).toBe(0)
    })

    test('a destination the server refuses gives needsServerLan, not the page-permission notice', async () => {
        add(ID_A, 'Name', { slots: [] })
        rig.handler = () => { throw new NativeDestinationError('blocked-private', 'a.example.invalid', 'PROXY_DESTINATION_BLOCKED') }
        const listing = await list()
        expect(keys(listing)).toEqual([`needsServerLan:${ID_A}`])
    })

    test('guard: on Tauri a refused private destination keeps the page-permission notice', async () => {
        h.isTauri = true
        h.isNodeServer = false
        add(ID_A, 'Name', { slots: [] })
        rig.handler = () => { throw new NativeDestinationError('blocked-private', 'a.example.invalid', 'blocked') }
        const listing = await list({ isTauri: true })
        expect(keys(listing)).toEqual([`needsLan:${ID_A}`])
    })
})

describe('M2-T6 a reference never reaches the route', () => {
    function useSender(): Array<{ url: string, init: RequestInit }> {
        const sent: Array<{ url: string, init: RequestInit }> = []
        setNodeLibrarySourceForTests({
            authHeader: async () => 'auth',
            fetch: async (url, init) => { sent.push({ url, init }); return new Response('{}', { status: 200 }) },
        })
        return sent
    }

    test.each([
        ['a header slot value', { slot: 'k', use: 'header' as const, header: 'X-Key' }, REFERENCE],
        ['a bearer slot value', { slot: 'k', use: 'bearer' as const }, REFERENCE],
    ])('%s holding a reference sends nothing and gives a no-tool notice', async (_name, slot, value) => {
        const sent = useSender()
        add(ID_A, 'Alpha', { slots: [slot] })
        rig.values.set(`mcp:${ID_A}:k`, value)
        const listing = await listWorkspaceServerTools({ mode: 'utility', workspaceId: 'w', toolLoop }, { isTauri: false, desktop: false, connectionKey })
        expect(listing.tools).toEqual([])
        expect(keys(listing)).toEqual([`unreachable:${ID_A}`])
        expect(sent).toHaveLength(0)
    })

    test('a hand-edited address with a reference in its query sends nothing', async () => {
        const sent = useSender()
        add(ID_A, 'Alpha', { slots: [] })
        recordOf(ID_A).http = { url: `${URL_A}?k=${REFERENCE}` }
        refsFromLive([ID_A])
        const listing = await listWorkspaceServerTools({ mode: 'utility', workspaceId: 'w', toolLoop }, { isTauri: false, desktop: false, connectionKey })
        expect(listing.tools).toEqual([])
        expect(sent).toHaveLength(0)
    })
})
