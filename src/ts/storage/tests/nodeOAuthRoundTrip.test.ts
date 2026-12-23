// @vitest-environment node
/**
 * MCP OAuth sign-in and refresh on a Node-served page, end to end: the real sign-in, token owner, listing, run clients,
 * transport, `MCPClient`, `libraryNativeFetch` and sender, over HTTP to the real `server/node/server.cjs` (a child process
 * with the `nodeNetGuard.cjs` preload, as `nodeLibrarySender.test.ts` sets it up), to one fake authorization server and MCP
 * server on 127.0.0.1. Every token is a synthetic string.
 *
 * MOCKED: the platform flags (a Node page), `DBState` (a plain object), the global API's fetch log (its calls are
 * recorded), the dialogs, and `nodeCaps`/`nodeServerAuthHeader` (they read the real `/api/caps` of the fixture with its real
 * auth). Everything on the wire is real. A pass says nothing about a real provider, a real browser or the Android app.
 */
import { existsSync, readFileSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writable } from 'svelte/store'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../database.svelte'
import { startNodeServer, type NodeServerFixture } from './nodeServerFixture'

const h = vi.hoisted(() => ({
    active: null as null | { baseUrl: string, authHeader(): Promise<string> },
    addFetchLog: vi.fn((_entry: unknown) => ({ success: true, response: '' })),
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
    addFetchLog: h.addFetchLog,
    fetchLogRedactor: () => (_field: string, text: string) => text,
}))
vi.mock('../../alert', () => ({
    alertInput: vi.fn(),
    alertError: vi.fn(),
    alertNormal: vi.fn(),
    alertConfirm: vi.fn(async () => true),
    waitUnreadNotice: vi.fn(async () => {}),
}))
vi.mock('../../util', () => ({ sleep: async () => {} }))
vi.mock('../../network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => false) }))
vi.mock('../../network/mcpServerNetworkConsent', () => ({ hasServerLanConsent: vi.fn(async () => false) }))

import { language } from 'src/lang'
import { DBState } from '../../stores.svelte'
import { connectionKey, resetVaultStoreForTest, type KeyCarrier } from '../../connections/keyVaultStore.svelte'
import { setNodeLibrarySourceForTests } from '../../network/untrustedFetch'
import { addServerRecord } from '../../process/mcp/library/mcpServerModel.svelte'
import { defHash } from '../../process/mcp/library/mcpServerHash'
import { REDIRECT } from '../../process/mcp/library/mcpOAuthFlow'
import { bearerFor, resetOAuthStoreForTests } from '../../process/mcp/library/mcpOAuthStore'
import { resetSignInForTests, signInServer, type SignInOutcome, type SignInUi } from '../../process/mcp/library/mcpOAuthSignIn'
import type { McpServerRecord } from '../../process/mcp/library/mcpServerRecord'
import { endRunServerClients } from '../../process/mcp/runServerClients'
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
const REFRESH_SLOT = `mcp:${ID}:oauth-refresh`
const servers = language.utility.servers

interface Hit {
    method: string | undefined
    url: string | undefined
    headers: IncomingHttpHeaders
    body: string
}

/** What the fake authorization server does next; every field is reset before each row. */
interface AsState {
    valid: Set<string>
    refresh: string
    count: number
    codeAccess?: string
    refreshAnswer?: { access?: string, refresh?: string } | 'invalid_grant'
    prmQuery: string
    registerQuery: string
}

interface Fake {
    server: Server
    url: string
    hits: Hit[]
    state: AsState
}

const RESULTS = {
    initialize: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' } },
    list: { tools: [{ name: 'ping_tool', description: 'does ping_tool', inputSchema: { type: 'object' } }] },
}

/** One loopback server that is both the MCP server (`/mcp`) and its authorization server. */
async function startFake(): Promise<Fake> {
    const fake: Fake = {
        server: undefined as unknown as Server,
        url: '',
        hits: [],
        state: { valid: new Set(), refresh: '', count: 1, prmQuery: '', registerQuery: '' },
    }
    let base = ''
    const reply = (response: import('node:http').ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
        response.writeHead(status, { 'content-type': 'application/json', ...headers })
        response.end(JSON.stringify(body))
    }
    fake.server = createServer((incoming, response) => {
        const chunks: Buffer[] = []
        incoming.on('data', (chunk: Buffer) => chunks.push(chunk))
        incoming.on('end', () => {
            const body = Buffer.concat(chunks).toString('utf-8')
            fake.hits.push({ method: incoming.method, url: incoming.url, headers: incoming.headers, body })
            const state = fake.state
            const path = (incoming.url ?? '').split('?')[0]
            if (path === '/mcp') {
                const auth = incoming.headers.authorization
                if (auth === undefined || !state.valid.has(auth.replace(/^Bearer /, ''))) {
                    reply(response, 401, {}, { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp${state.prmQuery}"` })
                    return
                }
                const message = body === '' ? null : JSON.parse(body) as { id?: unknown, method?: string }
                if (message === null || message.id === undefined) {
                    response.writeHead(202)
                    response.end()
                    return
                }
                const result = message.method === 'initialize' ? RESULTS.initialize : RESULTS.list
                reply(response, 200, { jsonrpc: '2.0', id: message.id, result })
                return
            }
            if (path === '/.well-known/oauth-protected-resource/mcp') {
                reply(response, 200, { resource: `${base}/mcp`, authorization_servers: [base] })
                return
            }
            if (path === '/.well-known/oauth-authorization-server') {
                reply(response, 200, {
                    issuer: base,
                    authorization_endpoint: `${base}/authorize`,
                    token_endpoint: `${base}/token`,
                    registration_endpoint: `${base}/register${state.registerQuery}`,
                })
                return
            }
            if (path === '/register') {
                reply(response, 201, { client_id: 'client-1' })
                return
            }
            if (path === '/token') {
                const form = new URLSearchParams(body)
                if (form.get('grant_type') === 'authorization_code' && form.get('code') === 'CODE-1') {
                    const access = state.codeAccess ?? 'ACCESS-1'
                    state.valid.add(access)
                    state.refresh = 'REFRESH-1'
                    reply(response, 200, { access_token: access, token_type: 'Bearer', refresh_token: 'REFRESH-1', expires_in: 3600 })
                    return
                }
                if (form.get('grant_type') === 'refresh_token' && state.refreshAnswer !== 'invalid_grant' && form.get('refresh_token') === state.refresh) {
                    state.count++
                    const override = state.refreshAnswer
                    const access = override?.access ?? `ACCESS-${state.count}`
                    const refresh = override?.refresh ?? `REFRESH-${state.count}`
                    state.valid.add(access)
                    state.refresh = refresh
                    reply(response, 200, { access_token: access, token_type: 'Bearer', refresh_token: refresh, expires_in: 3600 })
                    return
                }
                reply(response, 400, { error: 'invalid_grant' })
                return
            }
            reply(response, 404, {})
        })
    })
    await new Promise<void>((resolve) => fake.server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(fake.server.address() as AddressInfo).port}`
    fake.url = `${base}/mcp`
    fakes.push(fake)
    return fake
}

let main: NodeServerFixture
const fakes: Fake[] = []
let toolLoop: ToolLoopState
let sent = 0

function attempts(fx: NodeServerFixture): Array<{ host: string, address: string }> {
    const file = join(fx.saveDir, '..', 'connect-attempts.jsonl')
    return existsSync(file) ? readFileSync(file, 'utf-8').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line)) : []
}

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

const records = (): McpServerRecord[] => DBState.db.utilityMcpServers as unknown as McpServerRecord[]

function addAndEnable(url: string): void {
    const result = addServerRecord({ kind: 'http', name: 'Fake', url }, { newId: () => ID, newRev: () => 'a'.repeat(32), now: () => 1 })
    if (result.ok === false) {
        throw new Error(`fixture refused: ${result.reason}`)
    }
    expect(enableMcpServer('w', ID, 1).ok).toBe(true)
}

/** Points the workspace's reference at the live record as it is now, as a restored config does. */
function refsFromLive(): void {
    const workspace = (DBState.db.utilityWorkspaces ?? [])[0]
    workspace.config = { v: 1, enabledMcp: [{ id: ID, hash: defHash(records()[0]), at: 1 }] } as unknown as typeof workspace.config
}

function list(): Promise<ServerListing> {
    return listWorkspaceServerTools({ mode: 'utility', workspaceId: 'w', toolLoop }, { isTauri: false, desktop: false })
}

const keys = (listing: ServerListing) => listing.notices.map((notice) => notice.key)

function refreshSlot(): KeyCarrier {
    const found = records().flatMap((record) => record.secrets ?? []).find((slot) => slot.id === REFRESH_SLOT)
    if (found === undefined) {
        throw new Error('the refresh slot is missing')
    }
    return found
}

function scriptedUi(over: Partial<SignInUi> = {}) {
    let state = ''
    const notices: string[] = []
    const ui: SignInUi = {
        confirm: async () => true,
        askAddress: async () => `${REDIRECT}?code=CODE-1&state=${state}`,
        open: (url) => { state = new URL(url).searchParams.get('state') ?? '' },
        notice: (text) => { notices.push(text) },
        ...over,
    }
    return { ui, notices }
}

async function signIn(fake: Fake): Promise<{ outcome: SignInOutcome, notices: string[] }> {
    addAndEnable(fake.url)
    const { ui, notices } = scriptedUi()
    const outcome = await signInServer(ID, ui)
    refsFromLive()
    return { outcome, notices }
}

const hitsOn = (fake: Fake, path: string): Hit[] => fake.hits.filter((hit) => (hit.url ?? '').split('?')[0] === path)
const everything = (fake: Fake): string => JSON.stringify(fake.hits)
const loggedUrls = (): string[] => h.addFetchLog.mock.calls.map(([entry]) => String((entry as { url?: unknown }).url))

beforeAll(async () => {
    main = await startNodeServer({ nodeArgs: ['--require', GUARD], env: { RISU_NET_GUARD_NAMES: JSON.stringify(NAMES), RISU_X_KEY: SECRET } })
}, 90_000)

beforeEach(() => {
    resetVaultStoreForTest()
    resetOAuthStoreForTests()
    resetSignInForTests()
    h.addFetchLog.mockClear()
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
    resetOAuthStoreForTests()
    resetSignInForTests()
    resetVaultStoreForTest()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    for (const fake of fakes.splice(0)) {
        fake.server.closeAllConnections()
        await new Promise<void>((resolve) => fake.server.close(() => resolve()))
    }
})

afterAll(async () => {
    await main?.stop()
}, 60_000)

describe('T7 sign-in, a listing with the bearer, a rotation and a second page', { timeout: 40_000 }, () => {
    test('the sign-in, the listing, the forced refresh and the stored rotated token all go through the real route', async () => {
        const fake = await startFake()
        const { outcome, notices } = await signIn(fake)
        expect(outcome).toEqual({ ok: true })
        expect(notices).toEqual([servers.signIn.done('Fake')])
        expect(refreshSlot().key).toBe('REFRESH-1')

        const first = await list()
        expect(keys(first)).toEqual([])
        expect(first.tools.map((tool) => tool.name)).toEqual(['ping_tool'])
        expect(hitsOn(fake, '/mcp').some((hit) => hit.headers.authorization === 'Bearer ACCESS-1')).toBe(true)
        endRunServerClients(toolLoop)
        toolLoop = newToolLoop(new AbortController().signal)

        // The server stops accepting ACCESS-1: one refresh runs, the rotated refresh token is stored, MCP sees ACCESS-2.
        fake.state.valid.delete('ACCESS-1')
        const second = await list()
        expect(second.tools.map((tool) => tool.name)).toEqual(['ping_tool'])
        expect(hitsOn(fake, '/token').filter((hit) => new URLSearchParams(hit.body).get('grant_type') === 'refresh_token')).toHaveLength(1)
        expect(hitsOn(fake, '/mcp').some((hit) => hit.headers.authorization === 'Bearer ACCESS-2')).toBe(true)
        expect(refreshSlot().key).toBe('REFRESH-2')

        // Every request to the authorization server went through the route: none carries the page's auth.
        for (const hit of fake.hits) {
            expect(Object.keys(hit.headers)).not.toContain('risu-auth')
        }
    })

    test('T7l no OAuth request is logged by the page, no secret reaches any log, notice or server output, and MCP sends mask Authorization', async () => {
        const fake = await startFake()
        const { notices } = await signIn(fake)
        await list()
        endRunServerClients(toolLoop)
        toolLoop = newToolLoop(new AbortController().signal)
        fake.state.valid.delete('ACCESS-1')
        await list()

        const verifier = hitsOn(fake, '/token').map((hit) => new URLSearchParams(hit.body).get('code_verifier')).find((value) => value !== null) ?? ''
        expect(verifier).not.toBe('')
        for (const url of loggedUrls()) {
            expect(url).not.toMatch(/\/(token|register|authorize|\.well-known)/)
        }
        const logged = h.addFetchLog.mock.calls.map(([entry]) => entry as { url?: string, headers?: Record<string, string>, redactHeaders?: string[] })
        const mcpLogged = logged.filter((entry) => Object.keys(entry.headers ?? {}).some((name) => name.toLowerCase() === 'authorization'))
        expect(mcpLogged.length).toBeGreaterThan(0)
        for (const entry of mcpLogged) {
            expect(entry.redactHeaders).toContain('Authorization')
        }
        // The page's own log entries hold the access token only inside a header the log masks; the exchange secrets never appear.
        const shown = JSON.stringify([notices, main.output(), logged.map((entry) => entry.url)])
        for (const secret of ['CODE-1', verifier, 'ACCESS-1', 'ACCESS-2', 'REFRESH-1', 'REFRESH-2']) {
            expect(shown).not.toContain(secret)
        }
    })

    test('T7d a second page that only has the saved data refreshes with the stored token', async () => {
        const fake = await startFake()
        await signIn(fake)
        await list()
        endRunServerClients(toolLoop)
        // The page forgets its in-memory access token and reloads the saved data.
        resetOAuthStoreForTests()
        DBState.db = JSON.parse(JSON.stringify(DBState.db)) as Database
        toolLoop = newToolLoop(new AbortController().signal)
        const listing = await list()
        expect(listing.tools.map((tool) => tool.name)).toEqual(['ping_tool'])
        expect(hitsOn(fake, '/token').some((hit) => new URLSearchParams(hit.body).get('refresh_token') === 'REFRESH-1')).toBe(true)
        expect(refreshSlot().key).toBe('REFRESH-2')
    })

    test('T7g invalid_grant clears the refresh slot, asks for a sign-in and shows no token', async () => {
        const fake = await startFake()
        await signIn(fake)
        await list()
        endRunServerClients(toolLoop)
        toolLoop = newToolLoop(new AbortController().signal)
        fake.state.valid.delete('ACCESS-1')
        fake.state.refreshAnswer = 'invalid_grant'
        const listing = await list()
        expect(keys(listing)).toEqual([`needsSignIn:${ID}`])
        expect(refreshSlot().key).toBe('')
        expect(JSON.stringify(listing.notices)).not.toMatch(/ACCESS|REFRESH|CODE-1/)
    })
})

describe('T7p a private MCP server the host does not allow', { timeout: 30_000 }, () => {
    test('the host refuses the private name on the probe: the server-LAN notice, exactly one send and no connection attempt', async () => {
        addAndEnable('https://private.test/mcp')
        const before = attempts(main).length
        const { ui, notices } = scriptedUi()
        expect(await signInServer(ID, ui)).toEqual({ ok: false, reason: 'needs-server-lan' })
        expect(notices).toEqual([servers.needsServerLan('Fake')])
        expect(sent).toBe(1)
        expect(attempts(main)).toHaveLength(before)
    })
})

describe('T7s the ${NAME} tripwire on OAuth inputs (guards: the page stops a reference before the route can substitute it)', { timeout: 40_000 }, () => {
    test('T7s1 a discovered resource-metadata address whose query holds a reference is never requested', async () => {
        const fake = await startFake()
        fake.state.prmQuery = `?k=${REFERENCE}`
        const { outcome } = await signIn(fake)
        expect(outcome.ok).toBe(false)
        expect(hitsOn(fake, '/.well-known/oauth-protected-resource/mcp')).toHaveLength(0)
        expect(everything(fake)).not.toContain(SECRET)
    })

    test('T7s2 a discovered registration endpoint whose query holds a reference is never requested', async () => {
        const fake = await startFake()
        fake.state.registerQuery = `?k=${REFERENCE}`
        const { outcome } = await signIn(fake)
        expect(outcome.ok).toBe(false)
        expect(hitsOn(fake, '/register')).toHaveLength(0)
        expect(everything(fake)).not.toContain(SECRET)
    })

    test('T7s3 an access token that is a reference is never sent as a bearer', async () => {
        const fake = await startFake()
        fake.state.codeAccess = REFERENCE
        const { outcome } = await signIn(fake)
        expect(outcome).toEqual({ ok: true })
        await list()
        expect(hitsOn(fake, '/mcp').filter((hit) => hit.headers.authorization !== undefined)).toHaveLength(0)
        expect(everything(fake)).not.toContain(SECRET)
    })

    test('T7s4 refresh answers that are references never reach MCP, and the next refresh body holds the literal reference, not the secret', async () => {
        const fake = await startFake()
        await signIn(fake)
        await list()
        endRunServerClients(toolLoop)
        toolLoop = newToolLoop(new AbortController().signal)
        fake.state.valid.delete('ACCESS-1')
        fake.state.refreshAnswer = { access: REFERENCE, refresh: REFERENCE }
        await list()
        // The slot write is not awaited by the refresh, so the stored literal reference lands a moment later.
        await vi.waitFor(() => expect(refreshSlot().key).toBe(REFERENCE))
        // A direct second refresh: the retried send is stopped by the page as an error, not a 401, so nothing else triggers it.
        fake.state.refreshAnswer = undefined
        fake.state.refresh = REFERENCE
        const source = bearerFor(ID, fake.url)
        expect(source).not.toBeNull()
        // A token minted by a refresh and rejected before it worked is not refreshed again; the next current starts the refresh.
        await source!.renew(REFERENCE, new AbortController().signal)
        await source!.current(new AbortController().signal)
        // The form body is URL-encoded and never substituted by the server: it holds the literal reference.
        const forms = hitsOn(fake, '/token').map((hit) => new URLSearchParams(hit.body))
        expect(forms[forms.length - 1].get('refresh_token')).toBe(REFERENCE)
        expect(everything(fake)).not.toContain(SECRET)
        expect(hitsOn(fake, '/mcp').filter((hit) => (hit.headers.authorization ?? '').includes(REFERENCE))).toHaveLength(0)
    })
})
