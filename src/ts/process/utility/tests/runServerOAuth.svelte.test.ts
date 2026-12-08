/**
 * The OAuth bearer on the run path of a workspace's HTTP servers: `listWorkspaceServerTools` builds the bearer source after the
 * definition recheck and hands it to the transport. Real: the listing, the run clients, the transport, `MCPClient`, the record
 * writer (`addServerRecord`, `writeServerRecord` with 'oauth-write'), the token owner, the OAuth egress, the slot vault seam.
 * MOCKED: the MCP native fetch (the recording `fetch` seam), the authorization server (the egress `fetch` seam), the
 * private-network toggle and consent stores, the platform flag, the alert and global API modules. Nothing here says anything
 * about the native side.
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

type AsCall = { url: string, method: string, headers: Record<string, string>, body: string | undefined }
const h = vi.hoisted(() => ({
    as: [] as AsCall[],
    asHandler: null as null | ((call: AsCall) => Response | Promise<Response>),
    unavailable: false,
}))

// The slot reader can be made to report a temporarily unavailable vault; everything else is the real seam.
vi.mock('../../../connections/keyAccess', async (importOriginal) => {
    const original = await importOriginal<typeof import('../../../connections/keyAccess')>()
    const { VaultKeyUnavailableError } = await import('../../../connections/keyVaultStore.svelte')
    return {
        ...original,
        connectionKey: async (carrier: Parameters<typeof original.connectionKey>[0]) => {
            if (h.unavailable) {
                throw new VaultKeyUnavailableError('vault not ready')
            }
            return await original.connectionKey(carrier)
        },
    }
})

vi.mock('../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../globalApi.svelte', () => ({ fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn() }))
vi.mock('../../../alert', () => ({
    alertInput: vi.fn(),
    alertError: vi.fn(),
    waitUnreadNotice: vi.fn(async () => {}),
    alertConfirm: vi.fn(async () => true),
}))
vi.mock('../../../util', () => ({ sleep: async () => {} }))
vi.mock('../../../platform', () => ({ isTauri: true, isNodeServer: false }))
vi.mock('../../../storage/tauriByteTransport', () => ({ isAndroidTransport: () => false }))
vi.mock('../../../network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => false) }))
vi.mock('../../../network/mcpServerNetworkConsent', () => ({ hasServerLanConsent: vi.fn(async () => false) }))
vi.mock('src/ts/android/keyVault', () => ({
    wrapKey: vi.fn((plain: string) => Promise.resolve({ ok: true as const, value: Buffer.from('ENV:' + Buffer.from(plain).toString('hex')).toString('base64') })),
    unwrapKey: vi.fn((envelope: string) => Promise.resolve({
        ok: true as const,
        value: Buffer.from(Buffer.from(envelope, 'base64').toString().slice(4), 'hex').toString(),
    })),
    watchdogFired: () => false,
}))
vi.mock('../../mcp/libraryTransport', async (importOriginal) => {
    const original = await importOriginal<typeof import('../../mcp/libraryTransport')>()
    return {
        ...original,
        createOAuthEgress: (entryId: string) => original.createOAuthEgress(entryId, {
            isTauri: true,
            fetch: (async (url: string, arg: { method: string, headers: Record<string, string>, body?: string }) => {
                const call: AsCall = { url, method: arg.method, headers: arg.headers, body: arg.body }
                h.as.push(call)
                if (h.asHandler === null) {
                    throw new Error('no authorization server')
                }
                return await h.asHandler(call)
            }) as unknown as NonNullable<Parameters<typeof original.createOAuthEgress>[1]>['fetch'],
        }),
    }
})

import { language } from 'src/lang'
import { DBState } from '../../../stores.svelte'
import { openURL } from '../../../globalApi.svelte'
import { alertConfirm } from '../../../alert'
import { connectionKey, resetVaultStoreForTest } from '../../../connections/keyVaultStore.svelte'
import type { libraryNativeFetch } from '../../../network/untrustedFetch'
import { defHash } from '../../mcp/library/mcpServerHash'
import { addServerRecord, writeServerRecord, type OAuthBinding } from '../../mcp/library/mcpServerModel.svelte'
import { resetOAuthStoreForTests, signOutServer } from '../../mcp/library/mcpOAuthStore'
import type { McpServerRecord } from '../../mcp/library/mcpServerRecord'
import { endRunServerClients } from '../../mcp/runServerClients'
import { newToolLoop, type ToolLoopState } from '../../request/toolLoop'
import { enableMcpServer } from '../workspace/workspaceConfig'
import { listWorkspaceServerTools, type ServerListing } from '../runServerTools'

type Call = { url: string, origin: string, method: string, headers: Record<string, string>, body: string | undefined, rpc: string | undefined }
type Handler = (call: Call) => Response | Promise<Response>

const ORIGIN_A = 'https://a.example.invalid'
const ORIGIN_B = 'https://b.example.invalid'
const ID_A = '0b9c1d2e-3f40-4a51-8b62-73c84d95e6f7'
const ID_B = '1c0d2e3f-4a51-4b62-8c73-84d95e6f7081'
const URL_A = `${ORIGIN_A}/mcp`
const TOKEN_URL = 'https://auth.invalid/token'
const BINDING: OAuthBinding = { url: URL_A, clientId: 'client-1', tokenUrl: TOKEN_URL, at: 5 }

const json = (value: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'Content-Type': 'application/json', ...headers },
})

const tool = (name: string) => ({ name, description: `does ${name}`, inputSchema: { type: 'object' } })

/** A streamable server that lists `tools`; `accepts` decides per request whether the bearer is accepted. */
function server(tools: unknown[], accepts: (authorization: string | undefined) => boolean = () => true): Handler {
    return (call) => {
        if (!accepts(call.headers['Authorization'])) {
            return new Response('no', { status: 401 })
        }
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

const rig = { calls: [] as Call[], handlers: new Map<string, Handler>() }

const fetchSeam = (async (url: string, arg: Parameters<typeof libraryNativeFetch>[1]) => {
    const origin = new URL(url).origin
    rig.calls.push({
        url, origin, method: arg.method, headers: arg.headers, body: arg.body,
        rpc: arg.body ? (JSON.parse(arg.body) as { method?: string }).method : undefined,
    })
    const handler = rig.handlers.get(origin)
    if (handler === undefined) {
        throw new Error('no server')
    }
    return await handler(rig.calls[rig.calls.length - 1])
}) as typeof libraryNativeFetch

let issued = 0
const okToken = (extra: Record<string, unknown> = {}) => json({ access_token: `AT-${++issued}`, token_type: 'Bearer', ...extra })

const records = (): McpServerRecord[] => DBState.db.utilityMcpServers as unknown as McpServerRecord[]
const recordOf = (id: string): McpServerRecord => {
    const found = records().find((record) => record.id === id)
    if (found === undefined) {
        throw new Error(`no record ${id}`)
    }
    return found
}

/** A record from the real writer, signed in through the real 'oauth-write'; enabled in workspace 'w'. */
function signedIn(id: string, url: string, binding: OAuthBinding, name = 'Alpha'): void {
    expect(addServerRecord({ kind: 'http', name, url }, { newId: () => id, newRev: () => 'a'.repeat(32), now: () => 1 }).ok).toBe(true)
    expect(writeServerRecord(id, { oauth: binding, values: { refresh: 'REFRESH-1', clientSecret: 'SECRET-1' } }, 'oauth-write').ok).toBe(true)
    expect(enableMcpServer('w', id, 1).ok).toBe(true)
}

let toolLoop: ToolLoopState
let controller: AbortController

function freshRun(): void {
    endRunServerClients(toolLoop)
    controller = new AbortController()
    toolLoop = newToolLoop(controller.signal)
}

function list(): Promise<ServerListing> {
    return listWorkspaceServerTools({ mode: 'utility', workspaceId: 'w', toolLoop }, { isTauri: true, desktop: true, fetch: fetchSeam })
}

const keys = (listing: ServerListing) => listing.notices.map((notice) => notice.key)
const callsTo = (origin: string) => rig.calls.filter((call) => call.origin === origin)
const posts = () => h.as.filter((call) => call.method === 'POST')

beforeEach(() => {
    resetVaultStoreForTest()
    resetOAuthStoreForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'w', name: 'W', createdAt: 1, files: [] }] } as unknown as Database
    h.as.length = 0
    h.unavailable = false
    h.asHandler = () => okToken()
    issued = 0
    rig.calls.length = 0
    rig.handlers.clear()
    rig.handlers.set(ORIGIN_A, server([tool('a_tool')]))
    rig.handlers.set(ORIGIN_B, server([tool('b_tool')]))
    controller = new AbortController()
    toolLoop = newToolLoop(controller.signal)
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    endRunServerClients(toolLoop)
    resetOAuthStoreForTests()
    resetVaultStoreForTest()
    vi.restoreAllMocks()
    vi.mocked(openURL).mockClear()
    vi.mocked(alertConfirm).mockClear()
})

describe('R1 a signed-in server lists with one refresh', () => {
    test('one refresh POST, the bearer on the handshake and the list, the rotation saved, defHash and grants unchanged, a second run reuses the token', async () => {
        signedIn(ID_A, URL_A, BINDING)
        const hashBefore = defHash(recordOf(ID_A))
        const revBefore = recordOf(ID_A).rev
        h.asHandler = () => okToken({ refresh_token: 'REFRESH-2', expires_in: 3600 })

        const listing = await list()

        expect(listing.notices).toEqual([])
        expect(listing.tools.map((offered) => offered.name)).toEqual(['a_tool'])
        expect(posts()).toHaveLength(1)
        expect(posts()[0].url).toBe(TOKEN_URL)
        expect(callsTo(ORIGIN_A).length).toBeGreaterThan(1)
        expect(callsTo(ORIGIN_A).every((call) => call.headers['Authorization'] === 'Bearer AT-1')).toBe(true)
        const refreshSlot = recordOf(ID_A).secrets?.find((slot) => slot.use === 'oauth-refresh')
        expect(await connectionKey(refreshSlot as NonNullable<typeof refreshSlot>)).toBe('REFRESH-2')
        expect(defHash(recordOf(ID_A))).toBe(hashBefore)
        expect(recordOf(ID_A).rev).toBe(revBefore)
        expect((DBState.db as unknown as { authRefreshes?: unknown }).authRefreshes).toBeUndefined()

        freshRun()
        rig.calls.length = 0
        const second = await list()
        expect(second.notices).toEqual([])
        expect(posts()).toHaveLength(1)
        expect(callsTo(ORIGIN_A).every((call) => call.headers['Authorization'] === 'Bearer AT-1')).toBe(true)
    })

    test('a token the server revoked after it worked is renewed once and the request is resent', async () => {
        signedIn(ID_A, URL_A, BINDING)
        expect((await list()).notices).toEqual([])
        expect(posts()).toHaveLength(1)

        freshRun()
        rig.calls.length = 0
        rig.handlers.set(ORIGIN_A, server([tool('a_tool')], (authorization) => authorization === 'Bearer AT-2'))
        const second = await list()

        expect(second.notices).toEqual([])
        expect(posts()).toHaveLength(2)
        expect(callsTo(ORIGIN_A).some((call) => call.headers['Authorization'] === 'Bearer AT-1')).toBe(true)
        expect(callsTo(ORIGIN_A).at(-1)?.headers['Authorization']).toBe('Bearer AT-2')
    })

    test('B7 a server that rejects every token gets exactly one refresh and the sign-in notice', async () => {
        signedIn(ID_A, URL_A, BINDING)
        rig.handlers.set(ORIGIN_A, server([tool('a_tool')], () => false))

        const listing = await list()

        expect(posts()).toHaveLength(1)
        expect(keys(listing)).toEqual([`needsSignIn:${ID_A}`])
    })
})

describe('R9 a failed refresh is a notice and never a dialog', () => {
    test('the sign-in notice, no confirm and no browser, and the other server still lists', async () => {
        signedIn(ID_A, URL_A, BINDING)
        expect(addServerRecord({ kind: 'http', name: 'Beta', url: `${ORIGIN_B}/mcp` }, { newId: () => ID_B, newRev: () => 'b'.repeat(32), now: () => 1 }).ok).toBe(true)
        expect(enableMcpServer('w', ID_B, 1).ok).toBe(true)
        h.asHandler = () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400, headers: { 'Content-Type': 'application/json' } })

        const listing = await list()

        expect(listing.notices.map((notice) => [notice.key, notice.text])).toEqual([
            [`needsSignIn:${ID_A}`, language.utility.servers.needsSignIn('Alpha')],
        ])
        expect(listing.tools.map((offered) => offered.name)).toEqual(['b_tool'])
        expect(vi.mocked(openURL)).not.toHaveBeenCalled()
        expect(vi.mocked(alertConfirm)).not.toHaveBeenCalled()
        expect(callsTo(ORIGIN_A).every((call) => !('Authorization' in call.headers))).toBe(true)
    })
})

describe('R12 an unreadable refresh carrier is a secretUnavailable notice', () => {
    test('the notice names the server, no refresh POST is sent and neither the refresh value nor oauth changes', async () => {
        signedIn(ID_A, URL_A, BINDING)
        const hashBefore = defHash(recordOf(ID_A))
        h.unavailable = true

        const listing = await list()

        expect(keys(listing)).toEqual([`secretUnavailable:${ID_A}`])
        expect(listing.notices[0].text).toBe(language.utility.servers.secretUnavailable('Alpha'))
        expect(posts()).toHaveLength(0)
        expect(callsTo(ORIGIN_A).every((call) => !('Authorization' in call.headers))).toBe(true)
        h.unavailable = false
        const refreshSlot = recordOf(ID_A).secrets?.find((slot) => slot.use === 'oauth-refresh')
        expect(await connectionKey(refreshSlot as NonNullable<typeof refreshSlot>)).toBe('REFRESH-1')
        expect(recordOf(ID_A).oauth).toEqual(BINDING)
        expect(defHash(recordOf(ID_A))).toBe(hashBefore)
    })
})

describe('sign-out ends the bearer for the next run', () => {
    test('after sign-out the next listing sends no Authorization and no refresh POST', async () => {
        signedIn(ID_A, URL_A, BINDING)
        expect((await list()).notices).toEqual([])
        expect(signOutServer(ID_A).ok).toBe(true)

        freshRun()
        rig.calls.length = 0
        const before = posts().length
        const listing = await list()

        expect(posts()).toHaveLength(before)
        expect(callsTo(ORIGIN_A).length).toBeGreaterThan(0)
        expect(callsTo(ORIGIN_A).every((call) => !('Authorization' in call.headers))).toBe(true)
        expect(listing.tools.map((offered) => offered.name)).toEqual(['a_tool'])
    })
})

describe('run-start rechecks', () => {
    test('a run opened and ended around a listing leaves no refresh token in the run', async () => {
        signedIn(ID_A, URL_A, BINDING)
        const listing = await list()
        expect(JSON.stringify(listing)).not.toContain('REFRESH-1')
        expect(JSON.stringify(listing)).not.toContain('SECRET-1')
        expect(JSON.stringify(rig.calls)).not.toContain('REFRESH-1')
    })
})
