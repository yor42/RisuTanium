/**
 * The interactive sign-in on a Node-served page: the same paste flow as the app, every request through the page's own
 * server, the host's private-address rule instead of the page's toggle and consent, and one confirm before each opening of
 * the provider's page.
 *
 * Real: `signInServer`, the OAuth egress, `nodeLibraryCaps`, the record writers and the token owner. MOCKED: the platform
 * flags (a Node page), `nodeCaps` (the server's `privateProxy`), the page toggle and consent (read counters), the dialogs
 * and the `fetch` seam that stands in for `libraryNativeFetch`. A pass says nothing about the real server: the round trip
 * in `storage/tests/nodeOAuthRoundTrip.test.ts` does.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi, type Mock } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'

vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
    } as typeof import('../../../../stores.svelte')
})

const h = vi.hoisted(() => ({ privateProxy: false, allowPrivateReads: 0, consentReads: 0 }))

vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../../platform', async (importOriginal) => {
    const original = await importOriginal<typeof import('../../../../platform')>()
    return { ...original, isTauri: false, isNodeServer: true }
})
vi.mock('../../../../storage/nodeStorage', () => ({
    nodeCaps: async () => ({ ok: true, workspace: true, libraryProxy: true, privateProxy: h.privateProxy, serverClockOffset: 0 }),
    nodeServerAuthHeader: async () => 'auth',
}))
vi.mock('../../../../network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => { h.allowPrivateReads++; return false }) }))
vi.mock('../../../../network/mcpServerNetworkConsent', () => ({ hasServerLanConsent: vi.fn(async () => { h.consentReads++; return false }) }))
vi.mock('../../../../alert', () => ({ alertConfirm: vi.fn(), alertInput: vi.fn(), alertNormal: vi.fn() }))
vi.mock('../../../../globalApi.svelte', () => ({ openURL: vi.fn() }))
vi.mock('src/ts/android/keyVault', () => ({
    wrapKey: vi.fn((plain: string) => Promise.resolve({ ok: true as const, value: Buffer.from('ENV:' + Buffer.from(plain).toString('hex')).toString('base64') })),
    unwrapKey: vi.fn((envelope: string) => Promise.resolve({
        ok: true as const,
        value: Buffer.from(Buffer.from(envelope, 'base64').toString().slice(4), 'hex').toString(),
    })),
    watchdogFired: () => false,
}))

import { language } from 'src/lang'
import { DBState } from '../../../../stores.svelte'
import { connectionKey, resetVaultStoreForTest, type KeyCarrier } from '../../../../connections/keyVaultStore.svelte'
import { NativeDestinationError } from '../../../../network/untrustedFetch'
import { addServerRecord, writeServerRecord, type OAuthBinding } from '../mcpServerModel.svelte'
import type { McpServerRecord } from '../mcpServerRecord'
import { resetOAuthStoreForTests } from '../mcpOAuthStore'
import { REDIRECT } from '../mcpOAuthFlow'
import { resetSignInForTests, signInServer, type SignInUi } from '../mcpOAuthSignIn'
import { WRITER_SHAPED_ID } from './mcpServerFixtures'

const NOW = 1700000000000
const ID = WRITER_SHAPED_ID
const REFRESH_ID = `mcp:${ID}:oauth-refresh`
const SAME = 'https://mcp.invalid'
const SERVER_URL = `${SAME}/mcp`
const PRM_URL = `${SAME}/.well-known/oauth-protected-resource/mcp`
const AS_META_URL = `${SAME}/.well-known/oauth-authorization-server`
const REG_URL = `${SAME}/register`
const TOKEN_URL = `${SAME}/token`
const OTHER_AS_META_URL = 'https://auth.invalid/.well-known/oauth-authorization-server'
const LAN_URL = 'http://10.0.0.7/mcp'
const servers = language.utility.servers

const records = (): McpServerRecord[] => DBState.db.utilityMcpServers as unknown as McpServerRecord[]

function slotById(id: string): KeyCarrier {
    const found = records().flatMap(record => record.secrets ?? []).find(slot => slot.id === id)
    if (found === undefined) {
        throw new Error(`slot ${id} is missing`)
    }
    return found
}

type Call = { url: string, method: string, body: string | undefined, policy: unknown }
type Route = (call: Call) => Response | Promise<Response>

const net = { calls: [] as Call[], routes: new Map<string, Route>() }

const fakeFetch = (async (url: string, arg: { method: string, body?: string }, policy: unknown) => {
    const call: Call = { url, method: arg.method, body: arg.body, policy }
    net.calls.push(call)
    const route = net.routes.get(`${arg.method} ${url}`)
    if (route === undefined) {
        throw new Error('unrouted request')
    }
    return await route(call)
}) as unknown as NonNullable<Parameters<typeof signInServer>[2]>['fetch']

// No `isTauri`: the Node platform mock decides, so the egress and the sign-in take the Node route.
const seams = { fetch: fakeFetch }

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const callsTo = (method: string, url: string): Call[] => net.calls.filter(call => call.method === method && call.url === url)

function route(method: string, url: string, handler: Route): void {
    net.routes.set(`${method} ${url}`, handler)
}

/** An https server whose metadata and endpoints all sit on its own host: no other-hosts confirm is asked. */
function sameHostWorld(): void {
    net.routes.clear()
    route('POST', SERVER_URL, () => new Response('', { status: 401, headers: { 'WWW-Authenticate': `Bearer resource_metadata="${PRM_URL}"` } }))
    route('GET', PRM_URL, () => json({ resource: SERVER_URL, authorization_servers: [SAME] }))
    route('GET', AS_META_URL, () => json({
        issuer: SAME,
        authorization_endpoint: `${SAME}/authorize`,
        token_endpoint: TOKEN_URL,
        registration_endpoint: REG_URL,
    }))
    route('POST', REG_URL, () => json({ client_id: 'client-new' }, 201))
    route('POST', TOKEN_URL, () => json({ access_token: 'AT-NEW', token_type: 'Bearer', refresh_token: 'RT-NEW', expires_in: 3600 }))
}

function stateOf(opened: string[]): string {
    return new URL(opened[opened.length - 1]).searchParams.get('state') ?? ''
}

type MockUi = { [K in keyof SignInUi]: Mock<SignInUi[K]> }

function makeUi(over: Partial<MockUi> = {}) {
    const opened: string[] = []
    const log: string[] = []
    const ui: MockUi = {
        confirm: vi.fn<SignInUi['confirm']>(async (text) => { log.push(`confirm:${text}`); return true }),
        askAddress: vi.fn<SignInUi['askAddress']>(async () => `${REDIRECT}?code=CODE-1&state=${stateOf(opened)}`),
        open: vi.fn<SignInUi['open']>((url) => { opened.push(url); log.push('open') }),
        notice: vi.fn<SignInUi['notice']>(() => {}),
        ...over,
    }
    return { ui, opened, log }
}

function addHttp(url = SERVER_URL): void {
    const added = addServerRecord({ kind: 'http', name: 'Docs server', url }, { newId: () => ID, newRev: () => 'a'.repeat(32), now: () => NOW })
    expect(added.ok).toBe(true)
}

const STORED: OAuthBinding = { url: SERVER_URL, clientId: 'client-1', tokenUrl: TOKEN_URL, at: 5 }

function addSignedIn(): void {
    addHttp()
    expect(writeServerRecord(ID, { oauth: STORED, values: { refresh: 'REFRESH-1', clientSecret: 'SECRET-1' } }, 'oauth-write', { now: () => NOW + 1 }).ok).toBe(true)
}

const openPage = servers.signIn.openPage('Docs server')

beforeEach(() => {
    resetVaultStoreForTest()
    resetOAuthStoreForTests()
    resetSignInForTests()
    h.privateProxy = false
    h.allowPrivateReads = 0
    h.consentReads = 0
    net.calls.length = 0
    sameHostWorld()
    DBState.db = {} as unknown as Database
})

afterEach(() => {
    resetOAuthStoreForTests()
    resetSignInForTests()
    resetVaultStoreForTest()
    vi.restoreAllMocks()
})

describe('T3a a Node page signs in through the Node route', () => {
    test('the confirm is accepted, the exchange completes, the slots are plain and the done notice shows', async () => {
        addHttp()
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: true })
        expect(records()[0].oauth).toMatchObject({ url: SERVER_URL, clientId: 'client-new', tokenUrl: TOKEN_URL })
        const refresh = slotById(REFRESH_ID)
        expect(refresh.key).toBe('RT-NEW')
        expect(refresh.keyWrapped).toBeUndefined()
        expect(await connectionKey(refresh)).toBe('RT-NEW')
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.signIn.done('Docs server'))
        expect(h.allowPrivateReads).toBe(0)
        expect(h.consentReads).toBe(0)
        for (const call of net.calls) {
            expect(call.policy).toMatchObject({ allowPrivate: false, log: false, redactHeaders: ['Authorization'] })
        }
    })
})

describe('T3b a private-address server on a Node page follows the host, not the page', () => {
    test('T3b1 privateProxy false: an http private literal gives the server-LAN notice with nothing sent', async () => {
        addHttp(LAN_URL)
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'needs-server-lan' })
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.needsServerLan('Docs server'))
        expect(net.calls).toHaveLength(0)
        expect(ui.confirm).not.toHaveBeenCalled()
        expect(h.allowPrivateReads).toBe(0)
        expect(h.consentReads).toBe(0)
    })

    test('T3b2 privateProxy true: the same address is probed; the page toggle and consent are never read', async () => {
        h.privateProxy = true
        addHttp(LAN_URL)
        route('POST', LAN_URL, () => new Response('', { status: 500 }))
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'failed' })
        expect(callsTo('POST', LAN_URL)).toHaveLength(1)
        expect(h.allowPrivateReads).toBe(0)
        expect(h.consentReads).toBe(0)
    })

    test('T3b3 the host refuses the server origin as private on the probe: the server-LAN notice after exactly that one send', async () => {
        addHttp()
        route('POST', SERVER_URL, () => { throw new NativeDestinationError('blocked-private', 'mcp.invalid', 'PROXY_DESTINATION_BLOCKED') })
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'needs-server-lan' })
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.needsServerLan('Docs server'))
        expect(net.calls).toHaveLength(1)
        expect(ui.confirm).not.toHaveBeenCalled()
        expect(ui.open).not.toHaveBeenCalled()
        expect(h.allowPrivateReads).toBe(0)
        expect(h.consentReads).toBe(0)
    })

    test('T3b4 a separate authorization-server origin the host refuses as private keeps the failed notice and sends nothing more', async () => {
        addHttp()
        route('GET', PRM_URL, () => json({ resource: SERVER_URL, authorization_servers: ['https://auth.invalid'] }))
        route('GET', OTHER_AS_META_URL, () => { throw new NativeDestinationError('blocked-private', 'auth.invalid', 'PROXY_DESTINATION_BLOCKED') })
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'network' })
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.signIn.failed('Docs server'))
        expect(net.calls.map(call => call.url)).toEqual([SERVER_URL, PRM_URL, OTHER_AS_META_URL])
    })
})

describe('T3c the confirm before the provider page opens', () => {
    test('T3c1 one confirm with the open-page text immediately precedes the opening', async () => {
        addHttp()
        const { ui, log } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: true })
        expect(log).toEqual([`confirm:${openPage}`, 'open'])
    })

    test('T3c2 declining is silent, opens nothing and keeps the stored client for the next sign-in', async () => {
        addSignedIn()
        const declined = makeUi({ confirm: vi.fn<SignInUi['confirm']>(async () => false) })
        expect(await signInServer(ID, declined.ui, seams)).toEqual({ ok: false, reason: 'declined' })
        expect(declined.ui.open).not.toHaveBeenCalled()
        expect(declined.ui.notice).not.toHaveBeenCalled()
        expect(await signInServer(ID, makeUi().ui, seams)).toEqual({ ok: true })
        expect(callsTo('POST', REG_URL)).toHaveLength(0)
    })

    test('T3c3 a reused client the server rejects at the exchange asks the confirm again before the second opening', async () => {
        addSignedIn()
        let first = true
        route('POST', TOKEN_URL, () => {
            if (first) {
                first = false
                return json({ error: 'invalid_client' }, 401)
            }
            return json({ access_token: 'AT-NEW', token_type: 'Bearer', refresh_token: 'RT-NEW' })
        })
        const { ui, log } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: true })
        expect(log).toEqual([`confirm:${openPage}`, 'open', `confirm:${openPage}`, 'open'])
        expect(callsTo('POST', REG_URL)).toHaveLength(1)
    })
})
