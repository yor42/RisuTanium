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

// The restore module is the real one in this file: restore cases open a real restore run. Only the page mode and the skill registry are replaced.
const box = vi.hoisted(() => ({ readOnly: false, unavailable: false }))
vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: box.readOnly ? 'read-only' : 'store2' }) }))
vi.mock('../../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../../network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => false) }))
vi.mock('../../../../network/mcpServerNetworkConsent', () => ({ hasServerLanConsent: vi.fn(async () => false) }))

// The flow takes its default dialogs from these; every test injects its own `ui`, so nothing here is ever called.
vi.mock('../../../../alert', () => ({ alertConfirm: vi.fn(), alertInput: vi.fn(), alertNormal: vi.fn() }))
vi.mock('../../../../globalApi.svelte', () => ({ openURL: vi.fn() }))

// A vault whose envelopes this code cannot read; a pass says nothing about the native Keystore.
vi.mock('src/ts/android/keyVault', () => ({
    wrapKey: vi.fn((plain: string) => Promise.resolve({ ok: true as const, value: Buffer.from('ENV:' + Buffer.from(plain).toString('hex')).toString('base64') })),
    unwrapKey: vi.fn((envelope: string) => Promise.resolve({
        ok: true as const,
        value: Buffer.from(Buffer.from(envelope, 'base64').toString().slice(4), 'hex').toString(),
    })),
    watchdogFired: () => false,
}))

// The slot reader can be made to report a temporarily unavailable vault; everything else is the real seam.
vi.mock('../../../../connections/keyAccess', async (importOriginal) => {
    const original = await importOriginal<typeof import('../../../../connections/keyAccess')>()
    const { VaultKeyUnavailableError } = await import('../../../../connections/keyVaultStore.svelte')
    return {
        ...original,
        connectionKey: async (carrier: Parameters<typeof original.connectionKey>[0]) => {
            if (box.unavailable) {
                throw new VaultKeyUnavailableError('vault not ready')
            }
            return await original.connectionKey(carrier)
        },
    }
})

import { language } from 'src/lang'
import { DBState } from '../../../../stores.svelte'
import { beginRestoreRun, resetRestoreInProgressForTests } from '../../../../drive/restoreInProgress'
import { connectionKey, resetVaultStoreForTest, type KeyCarrier } from '../../../../connections/keyVaultStore.svelte'
import { hasServerLanConsent } from '../../../../network/mcpServerNetworkConsent'
import { getAllowPrivate } from '../../../../network/privateNetworkConsent'
import { addServerRecord, removeServerRecord, writeServerRecord, type OAuthBinding } from '../mcpServerModel.svelte'
import type { McpServerRecord } from '../mcpServerRecord'
import { bearerFor, resetOAuthStoreForTests, signOutServer } from '../mcpOAuthStore'
import { pkceChallenge, REDIRECT } from '../mcpOAuthFlow'
import { NativeDestinationError } from '../../../../network/untrustedFetch'
import { resetSignInForTests, signInServer, type SignInUi } from '../mcpOAuthSignIn'
import { URL_CANARY, WRITER_SHAPED_ID } from './mcpServerFixtures'

const NOW = 1700000000000
const ID = WRITER_SHAPED_ID
const REFRESH_ID = `mcp:${ID}:oauth-refresh`
const SECRET_ID = `mcp:${ID}:oauth-client-secret`
const TOKEN_URL = 'https://tok.invalid/token'
const REG_URL = 'https://reg.invalid/register'
const AS_META_URL = 'https://auth.invalid/.well-known/oauth-authorization-server'
const PRM_URL = 'https://canary-mcp.invalid/.well-known/oauth-protected-resource/mcp'
const servers = language.utility.servers

const db = (): Database => DBState.db
const records = (): McpServerRecord[] => db().utilityMcpServers as unknown as McpServerRecord[]

function slotById(id: string): KeyCarrier {
    const found = records().flatMap(record => record.secrets ?? []).find(slot => slot.id === id)
    if (found === undefined) {
        throw new Error(`slot ${id} is missing`)
    }
    return found
}

type Call = { url: string, method: string, headers: Record<string, string>, body: string | undefined, policy: unknown }
type Route = (call: Call) => Response | Promise<Response>

const net = { calls: [] as Call[], routes: new Map<string, Route>() }

const fakeFetch = (async (url: string, arg: { method: string, headers: Record<string, string>, body?: string }, policy: unknown) => {
    const call: Call = { url, method: arg.method, headers: arg.headers, body: arg.body, policy }
    net.calls.push(call)
    const route = net.routes.get(`${arg.method} ${url}`)
    if (route === undefined) {
        throw new Error('unrouted request')
    }
    return await route(call)
}) as unknown as NonNullable<Parameters<typeof signInServer>[2]>['fetch']

const seams = { isTauri: true, fetch: fakeFetch }

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
}

const callsTo = (method: string, url: string): Call[] => net.calls.filter(call => call.method === method && call.url === url)
const tokenCalls = (): Call[] => callsTo('POST', TOKEN_URL)
const form = (call: Call): Record<string, string> => Object.fromEntries(new URLSearchParams(call.body))

function route(method: string, url: string, handler: Route): void {
    net.routes.set(`${method} ${url}`, handler)
}

/** An https server whose authorization server lives on other hosts: the shape that needs the confirmation. */
function httpsWorld(): void {
    net.routes.clear()
    route('POST', URL_CANARY, () => new Response('', {
        status: 401,
        headers: { 'WWW-Authenticate': `Bearer resource_metadata="${PRM_URL}", scope="read write"` },
    }))
    route('GET', PRM_URL, () => json({ resource: URL_CANARY, authorization_servers: ['https://auth.invalid'] }))
    route('GET', AS_META_URL, () => json({
        issuer: 'https://auth.invalid',
        authorization_endpoint: 'https://auth.invalid/authorize?client_id=old&state=old',
        token_endpoint: TOKEN_URL,
        registration_endpoint: REG_URL,
        code_challenge_methods_supported: ['S256'],
    }))
    route('POST', REG_URL, () => json({ client_id: 'client-new' }, 201))
    route('POST', TOKEN_URL, () => json({ access_token: 'AT-NEW', token_type: 'Bearer', refresh_token: 'RT-NEW', expires_in: 3600 }))
}

const LOOP = 'http://127.0.0.1:8123'

/** An http loopback server whose metadata and endpoints all sit on its own origin. */
function loopbackWorld(): void {
    net.routes.clear()
    route('POST', `${LOOP}/mcp`, () => new Response('', {
        status: 401,
        headers: { 'WWW-Authenticate': `Bearer resource_metadata="${LOOP}/.well-known/oauth-protected-resource/mcp"` },
    }))
    route('GET', `${LOOP}/.well-known/oauth-protected-resource/mcp`, () => json({ resource: `${LOOP}/mcp`, authorization_servers: [LOOP] }))
    route('GET', `${LOOP}/.well-known/oauth-authorization-server`, () => json({
        issuer: LOOP,
        authorization_endpoint: `${LOOP}/authorize`,
        token_endpoint: `${LOOP}/token`,
        registration_endpoint: `${LOOP}/register`,
    }))
    route('POST', `${LOOP}/register`, () => json({ client_id: 'client-loop' }, 201))
    route('POST', `${LOOP}/token`, () => json({ access_token: 'AT-LOOP', token_type: 'Bearer', refresh_token: 'RT-LOOP' }))
}

function stateOf(opened: string[]): string {
    return new URL(opened[opened.length - 1]).searchParams.get('state') ?? ''
}

type MockUi = { [K in keyof SignInUi]: Mock<SignInUi[K]> }

function makeUi(over: Partial<MockUi> = {}) {
    const opened: string[] = []
    const ui: MockUi = {
        confirm: vi.fn<SignInUi['confirm']>(async () => true),
        askAddress: vi.fn<SignInUi['askAddress']>(async () => `${REDIRECT}?code=CODE-1&state=${stateOf(opened)}`),
        open: vi.fn<SignInUi['open']>((url) => { opened.push(url) }),
        notice: vi.fn<SignInUi['notice']>(() => {}),
        ...over,
    }
    return { ui, opened }
}

function addHttp(url = URL_CANARY, slot?: 'header' | 'bearer'): void {
    const added = addServerRecord({
        kind: 'http',
        name: 'Docs server',
        url,
        ...(slot === undefined ? {} : { slots: [{ slot: 'user', use: slot, header: slot === 'header' ? 'X-Team' : undefined }], secretValues: { user: 'USER-VALUE' } }),
    }, { newId: () => ID, newRev: () => 'a'.repeat(32), now: () => NOW })
    expect(added.ok).toBe(true)
}

const STORED: OAuthBinding = { url: URL_CANARY, clientId: 'client-1', tokenUrl: TOKEN_URL, at: 5 }

function addSignedIn(binding: OAuthBinding = STORED): void {
    addHttp()
    expect(writeServerRecord(ID, { oauth: binding, values: { refresh: 'REFRESH-1', clientSecret: 'SECRET-1' } }, 'oauth-write', { now: () => NOW + 1 }).ok).toBe(true)
}

beforeEach(() => {
    resetVaultStoreForTest()
    resetRestoreInProgressForTests()
    resetOAuthStoreForTests()
    resetSignInForTests()
    box.readOnly = false
    box.unavailable = false
    net.calls.length = 0
    httpsWorld()
    DBState.db = {} as unknown as Database
})

afterEach(() => {
    resetRestoreInProgressForTests()
    resetOAuthStoreForTests()
    resetSignInForTests()
    resetVaultStoreForTest()
    vi.restoreAllMocks()
})

describe('S4 / S9 a complete sign-in', () => {
    test('discovery, one confirmation naming every other host, registration, a bound authorization URL, an exchange with the matching verifier, and the commit', async () => {
        addHttp()
        const revBefore = records()[0].rev
        const { ui, opened } = makeUi()
        const consoleSpies = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')]
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: true })

        // D1: the 401 named the resource metadata, the issuer's metadata followed it.
        expect(callsTo('GET', PRM_URL)).toHaveLength(1)
        expect(callsTo('GET', AS_META_URL)).toHaveLength(1)
        // The probe asks like a streamable MCP client, so a strict server answers 401 instead of 406.
        expect(callsTo('POST', URL_CANARY)[0].headers.Accept).toBe('application/json, text/event-stream')
        // D3: one confirmation names the server's other hosts.
        expect(ui.confirm).toHaveBeenCalledTimes(1)
        const asked = ui.confirm.mock.calls[0][0]
        for (const host of ['auth.invalid', 'reg.invalid', 'tok.invalid']) {
            expect(asked).toContain(host)
        }
        expect(asked).not.toContain('canary-mcp.invalid')

        // S4: the authorization URL.
        const authorization = new URL(opened[0])
        expect(authorization.origin + authorization.pathname).toBe('https://auth.invalid/authorize')
        for (const key of ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'resource', 'scope']) {
            expect(authorization.searchParams.getAll(key), key).toHaveLength(1)
        }
        expect(authorization.searchParams.get('client_id')).toBe('client-new')
        expect(authorization.searchParams.get('redirect_uri')).toBe(REDIRECT)
        expect(authorization.searchParams.get('code_challenge_method')).toBe('S256')
        expect(authorization.searchParams.get('resource')).toBe(URL_CANARY)
        expect(authorization.searchParams.get('scope')).toBe('read write')
        expect(authorization.searchParams.get('state')).not.toBe('old')

        // The registration asked for a public client with the fixed return address.
        const registration = JSON.parse(callsTo('POST', REG_URL)[0].body ?? '{}') as Record<string, unknown>
        expect(registration.redirect_uris).toEqual([REDIRECT])
        expect(registration.token_endpoint_auth_method).toBe('none')

        // The exchange carries the verifier that matches the challenge, the code and the resource.
        const exchange = form(tokenCalls()[0])
        expect(exchange).toMatchObject({
            grant_type: 'authorization_code', code: 'CODE-1', redirect_uri: REDIRECT, client_id: 'client-new', resource: URL_CANARY,
        })
        expect(exchange.client_secret).toBeUndefined()
        expect(await pkceChallenge(exchange.code_verifier)).toBe(authorization.searchParams.get('code_challenge'))
        expect(tokenCalls()[0].headers.Authorization).toBeUndefined()

        // S9: the binding, the slot values, no new revision, and the access token is cached for the next run.
        const [record] = records()
        expect(record.oauth).toMatchObject({ url: URL_CANARY, clientId: 'client-new', tokenUrl: TOKEN_URL })
        expect(record.rev).toBe(revBefore)
        expect(await connectionKey(slotById(REFRESH_ID))).toBe('RT-NEW')
        expect(await connectionKey(slotById(SECRET_ID))).toBe('')
        const bearer = bearerFor(ID, URL_CANARY)
        expect(await bearer?.current(new AbortController().signal)).toEqual({ token: 'AT-NEW' })
        expect(tokenCalls()).toHaveLength(1)

        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.signIn.done('Docs server'))
        // I7: neither the code, the verifier nor a token reaches a notice or the console.
        const shown = JSON.stringify([ui.notice.mock.calls, ...consoleSpies.map(spy => spy.mock.calls)])
        for (const secret of ['CODE-1', exchange.code_verifier, 'AT-NEW', 'RT-NEW']) {
            expect(shown).not.toContain(secret)
        }
        // S6: nothing but the server and its authorization server was contacted.
        for (const call of net.calls) {
            expect(call.url).not.toContain('sionyw')
        }
    })

    test('a response without a refresh token signs in for this page only: the refresh slot stays empty', async () => {
        addHttp()
        route('POST', TOKEN_URL, () => json({ access_token: 'AT-ONLY', token_type: 'Bearer' }))
        expect(await signInServer(ID, makeUi().ui, seams)).toEqual({ ok: true })
        expect(await connectionKey(slotById(REFRESH_ID))).toBe('')
        expect(await bearerFor(ID, URL_CANARY)?.current(new AbortController().signal)).toEqual({ token: 'AT-ONLY' })
    })
})

describe('D1 / D7 probe and discovery', () => {
    test('D7 a 2xx probe is not-needed: nothing else is requested and nothing is written', async () => {
        addHttp()
        route('POST', URL_CANARY, () => json({ jsonrpc: '2.0', id: 1, result: {} }))
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'not-needed' })
        expect(net.calls).toHaveLength(1)
        expect(callsTo('POST', URL_CANARY)[0].headers.Accept).toBe('application/json, text/event-stream')
        expect(records()[0].oauth).toBeUndefined()
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.signIn.notNeeded('Docs server'))
    })

    test('D1 a 401 without resource metadata reads the origin-level metadata; same-origin endpoints need no confirmation', async () => {
        addHttp()
        route('POST', URL_CANARY, () => new Response('', { status: 401, headers: { 'WWW-Authenticate': 'Bearer' } }))
        route('GET', 'https://canary-mcp.invalid/.well-known/oauth-authorization-server', () => json({
            issuer: 'https://canary-mcp.invalid',
            authorization_endpoint: 'https://canary-mcp.invalid/authorize',
            token_endpoint: 'https://canary-mcp.invalid/token',
            registration_endpoint: 'https://canary-mcp.invalid/register',
        }))
        route('POST', 'https://canary-mcp.invalid/register', () => json({ client_id: 'client-o' }, 201))
        route('POST', 'https://canary-mcp.invalid/token', () => json({ access_token: 'AT-O', token_type: 'Bearer' }))
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: true })
        expect(callsTo('GET', PRM_URL)).toHaveLength(0)
        expect(ui.confirm).not.toHaveBeenCalled()
        expect(records()[0].oauth?.tokenUrl).toBe('https://canary-mcp.invalid/token')
    })

    test('D5 no registration endpoint: no-registration, one notice, nothing written', async () => {
        addHttp()
        route('GET', AS_META_URL, () => json({
            issuer: 'https://auth.invalid', authorization_endpoint: 'https://auth.invalid/authorize', token_endpoint: TOKEN_URL,
        }))
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'no-registration' })
        expect(ui.confirm).not.toHaveBeenCalled()
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.signIn.noRegistration('Docs server'))
    })
})

describe('D3 the confirmation is asked before anything is sent to the other hosts', () => {
    test('declining sends no registration and no token request, shows no notice and writes nothing', async () => {
        addHttp()
        const { ui } = makeUi({ confirm: vi.fn<SignInUi['confirm']>(async () => false) })
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'declined' })
        expect(callsTo('POST', REG_URL)).toHaveLength(0)
        expect(callsTo('POST', TOKEN_URL)).toHaveLength(0)
        expect(net.calls.filter(call => /reg\.invalid|tok\.invalid/.test(call.url))).toHaveLength(0)
        expect(ui.open).not.toHaveBeenCalled()
        expect(ui.notice).not.toHaveBeenCalled()
        expect(records()[0].oauth).toBeUndefined()
    })

    test('D3 metadata hosts that are not the server and not an endpoint host are named in the single confirmation; declining sends nothing further', async () => {
        const META_PRM = 'https://meta.invalid/.well-known/oauth-protected-resource/mcp'
        const IDP_META = 'https://idp.invalid/.well-known/oauth-authorization-server'
        route('GET', URL_CANARY, () => new Response('', { status: 404 }))
        route('POST', URL_CANARY, () => new Response('', {
            status: 401,
            headers: { 'WWW-Authenticate': `Bearer resource_metadata="${META_PRM}"` },
        }))
        route('GET', META_PRM, () => json({ resource: URL_CANARY, authorization_servers: ['https://idp.invalid'] }))
        route('GET', IDP_META, () => json({
            issuer: 'https://idp.invalid',
            authorization_endpoint: 'https://authz.invalid/authorize',
            token_endpoint: TOKEN_URL,
            registration_endpoint: REG_URL,
            code_challenge_methods_supported: ['S256'],
        }))
        addHttp()
        const { ui } = makeUi({ confirm: vi.fn<SignInUi['confirm']>(async () => false) })
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'declined' })
        expect(ui.confirm).toHaveBeenCalledTimes(1)
        const asked = ui.confirm.mock.calls[0][0]
        for (const host of ['meta.invalid', 'idp.invalid', 'authz.invalid', 'reg.invalid', 'tok.invalid']) {
            expect(asked).toContain(host)
        }
        expect(asked).not.toContain('canary-mcp.invalid')
        expect(callsTo('POST', REG_URL)).toHaveLength(0)
        expect(callsTo('POST', TOKEN_URL)).toHaveLength(0)
        expect(net.calls.filter(call => /authz\.invalid|reg\.invalid|tok\.invalid/.test(call.url))).toHaveLength(0)
        expect(ui.open).not.toHaveBeenCalled()
        expect(ui.notice).not.toHaveBeenCalled()
    })

    test('D3 protected-resource metadata on another host with every endpoint on the server origin still asks the confirmation', async () => {
        const META_PRM = 'https://meta.invalid/.well-known/oauth-protected-resource/mcp'
        const SERVER_ORIGIN = new URL(URL_CANARY).origin
        const SERVER_AS_META = `${SERVER_ORIGIN}/.well-known/oauth-authorization-server`
        route('POST', URL_CANARY, () => new Response('', {
            status: 401,
            headers: { 'WWW-Authenticate': `Bearer resource_metadata="${META_PRM}"` },
        }))
        route('GET', META_PRM, () => json({ resource: URL_CANARY, authorization_servers: [SERVER_ORIGIN] }))
        route('GET', SERVER_AS_META, () => json({
            issuer: SERVER_ORIGIN,
            authorization_endpoint: `${SERVER_ORIGIN}/authorize`,
            token_endpoint: `${SERVER_ORIGIN}/token`,
            registration_endpoint: `${SERVER_ORIGIN}/register`,
            code_challenge_methods_supported: ['S256'],
        }))
        addHttp()
        const { ui } = makeUi({ confirm: vi.fn<SignInUi['confirm']>(async () => false) })
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'declined' })
        expect(ui.confirm).toHaveBeenCalledTimes(1)
        expect(ui.confirm.mock.calls[0][0]).toContain('meta.invalid')
        expect(net.calls.filter(call => call.method === 'POST' && call.url !== URL_CANARY)).toHaveLength(0)
    })
})

describe('D4 / D4a / D4b an http server keeps everything on its own origin', () => {
    test('D4a an http loopback server with same-origin http metadata reaches one clear-text confirmation and signs in', async () => {
        loopbackWorld()
        addHttp(`${LOOP}/mcp`)
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: true })
        expect(callsTo('GET', `${LOOP}/.well-known/oauth-protected-resource/mcp`)).toHaveLength(1)
        expect(callsTo('GET', `${LOOP}/.well-known/oauth-authorization-server`)).toHaveLength(1)
        expect(ui.confirm).toHaveBeenCalledExactlyOnceWith(servers.signIn.clearText('Docs server'))
        expect(records()[0].oauth?.tokenUrl).toBe(`${LOOP}/token`)
        expect(net.calls.every(call => call.url.startsWith(LOOP))).toBe(true)
    })

    test('D4a declining the clear-text question stops before any registration', async () => {
        loopbackWorld()
        addHttp(`${LOOP}/mcp`)
        const { ui } = makeUi({ confirm: vi.fn<SignInUi['confirm']>(async () => false) })
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'declined' })
        expect(callsTo('POST', `${LOOP}/register`)).toHaveLength(0)
    })

    test('D4 a LAN http server without consent is refused with no request; with consent it reaches the clear-text confirmation', async () => {
        net.routes.clear()
        const lan = 'http://192.168.1.5:9000'
        addHttp(`${lan}/mcp`)
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'endpoint-refused' })
        expect(net.calls).toHaveLength(0)
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.signIn.endpointRefused('Docs server', '192.168.1.5:9000'))

        vi.mocked(hasServerLanConsent).mockResolvedValueOnce(true)
        route('POST', `${lan}/mcp`, () => json({ result: {} }))
        expect(await signInServer(ID, makeUi().ui, seams)).toEqual({ ok: false, reason: 'not-needed' })
        expect(net.calls).toHaveLength(1)
    })

    test('D4 an http server at a host name without the user\'s yes is refused with no request, whatever the local network permission says; with the yes it is asked', async () => {
        net.routes.clear()
        const named = 'http://nas.local:3000'
        addHttp(`${named}/mcp`)
        vi.mocked(getAllowPrivate).mockResolvedValueOnce(true)
        expect(await signInServer(ID, makeUi().ui, seams)).toEqual({ ok: false, reason: 'endpoint-refused' })
        expect(net.calls).toHaveLength(0)

        vi.mocked(hasServerLanConsent).mockResolvedValueOnce(true).mockResolvedValueOnce(true)
        route('POST', `${named}/mcp`, () => json({ result: {} }))
        expect(await signInServer(ID, makeUi().ui, seams)).toEqual({ ok: false, reason: 'not-needed' })
        expect(net.calls).toHaveLength(1)
    })

    test('D4 an http server whose authorization server is on another origin is refused with no confirmation and no request to it', async () => {
        loopbackWorld()
        addHttp(`${LOOP}/mcp`)
        route('GET', `${LOOP}/.well-known/oauth-authorization-server`, () => json({
            issuer: LOOP,
            authorization_endpoint: 'http://127.0.0.1:9999/authorize',
            token_endpoint: `${LOOP}/token`,
            registration_endpoint: `${LOOP}/register`,
        }))
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'endpoint-refused' })
        expect(ui.confirm).not.toHaveBeenCalled()
        expect(net.calls.filter(call => call.url.includes('9999'))).toHaveLength(0)
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.signIn.endpointRefused('Docs server', '127.0.0.1:9999'))
    })

    test('D4b a 401 that names resource metadata on another origin is refused with no request to that origin', async () => {
        loopbackWorld()
        addHttp(`${LOOP}/mcp`)
        route('POST', `${LOOP}/mcp`, () => new Response('', {
            status: 401,
            headers: { 'WWW-Authenticate': 'Bearer resource_metadata="http://127.0.0.1:9999/prm"' },
        }))
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'endpoint-refused' })
        expect(net.calls.filter(call => call.url.includes('9999'))).toHaveLength(0)
        expect(ui.confirm).not.toHaveBeenCalled()
    })

    test('D4b protected-resource metadata that names an issuer on another origin is refused with no request to it', async () => {
        loopbackWorld()
        addHttp(`${LOOP}/mcp`)
        route('GET', `${LOOP}/.well-known/oauth-protected-resource/mcp`, () => json({ resource: `${LOOP}/mcp`, authorization_servers: ['http://127.0.0.1:9999'] }))
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'endpoint-refused' })
        expect(net.calls.filter(call => call.url.includes('9999'))).toHaveLength(0)
    })
})

describe('S3 a pasted address that is not this sign-in ends it before any token request', () => {
    const cases: [string, (state: string) => string, string | null][] = [
        ['another state', () => `${REDIRECT}?code=C&state=WRONG`, servers.signIn.stateMismatch],
        ['another origin', (state) => `http://127.0.0.1:1/risutanium-oauth?code=C&state=${state}`, servers.signIn.wrongAddress],
        ['another path', (state) => `http://127.0.0.1:53682/other?code=C&state=${state}`, servers.signIn.wrongAddress],
        ['text that is no address', () => 'hello', servers.signIn.wrongAddress],
        ['an access_denied error', (state) => `${REDIRECT}?error=access_denied&state=${state}`, servers.signIn.denied('Docs server')],
        ['another issuer', (state) => `${REDIRECT}?code=C&state=${state}&iss=https%3A%2F%2Fevil.invalid`, servers.signIn.failed('Docs server')],
    ]
    test.each(cases)('%s', async (_name, address, notice) => {
        addHttp()
        const opened: string[] = []
        const { ui } = makeUi({
            open: vi.fn<SignInUi['open']>((url) => { opened.push(url) }),
            askAddress: vi.fn<SignInUi['askAddress']>(async () => address(stateOf(opened))),
        })
        const outcome = await signInServer(ID, ui, seams)
        expect(outcome.ok).toBe(false)
        expect(tokenCalls()).toHaveLength(0)
        expect(records()[0].oauth).toBeUndefined()
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(notice)
    })
})

describe('S5 cancelling writes nothing', () => {
    test('a cancelled paste ends with cancelled, no notice and no token request', async () => {
        addHttp()
        const { ui } = makeUi({ askAddress: vi.fn<SignInUi['askAddress']>(async () => null) })
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'cancelled' })
        expect(tokenCalls()).toHaveLength(0)
        expect(ui.notice).not.toHaveBeenCalled()
        expect(records()[0].oauth).toBeUndefined()
    })
})

describe('S7 an edit, removal, sign-out or restore while the paste prompt is open ends the sign-in without a commit', () => {
    async function withPasteHook(hook: () => void | Promise<void>) {
        addHttp()
        const opened: string[] = []
        const { ui } = makeUi({
            open: vi.fn<SignInUi['open']>((url) => { opened.push(url) }),
            askAddress: vi.fn<SignInUi['askAddress']>(async () => {
                await hook()
                return `${REDIRECT}?code=CODE-1&state=${stateOf(opened)}`
            }),
        })
        return { ui, outcome: await signInServer(ID, ui, seams) }
    }

    test.each([
        ['an edit of the address', () => { writeServerRecord(ID, { url: 'https://edited.invalid/mcp' }, 'user-edit', { newRev: () => 'b'.repeat(32), now: () => NOW + 2 }) }],
        ['a removal', async () => { await removeServerRecord(records()[0], async () => true) }],
        ['a sign-out', () => { signOutServer(ID) }],
    ])('%s: changed, no token request, the failed notice', async (_name, hook) => {
        const { ui, outcome } = await withPasteHook(hook)
        expect(outcome).toEqual({ ok: false, reason: 'changed' })
        expect(tokenCalls()).toHaveLength(0)
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.signIn.failed('Docs server'))
        expect(records().find(record => record.id === ID)?.oauth).toBeUndefined()
    })

    test('a real restore run that ends committed: restoring, no token request, no notice, no oauth', async () => {
        const { ui, outcome } = await withPasteHook(() => { beginRestoreRun().end('committed') })
        expect(outcome).toEqual({ ok: false, reason: 'restoring' })
        expect(tokenCalls()).toHaveLength(0)
        expect(ui.notice).not.toHaveBeenCalled()
        expect(records()[0].oauth).toBeUndefined()
    })

    test('a restore run that opens after the exchange still stops the commit (the model refuses in every restore phase)', async () => {
        addHttp()
        route('POST', TOKEN_URL, () => {
            beginRestoreRun().end('committed')
            return json({ access_token: 'AT-X', token_type: 'Bearer', refresh_token: 'RT-X' })
        })
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'restoring' })
        expect(records()[0].oauth).toBeUndefined()
        expect(ui.notice).not.toHaveBeenCalled()
    })
})

describe('S8 the stored client is reused only for the same token address', () => {
    test('the same token URL reuses the client and sends its secret as a form field; no registration', async () => {
        addSignedIn()
        const { ui, opened } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: true })
        expect(callsTo('POST', REG_URL)).toHaveLength(0)
        expect(new URL(opened[0]).searchParams.get('client_id')).toBe('client-1')
        const exchange = form(tokenCalls()[0])
        expect(exchange.client_id).toBe('client-1')
        expect(exchange.client_secret).toBe('SECRET-1')
        expect(tokenCalls()[0].headers.Authorization).toBeUndefined()
        expect(await connectionKey(slotById(SECRET_ID))).toBe('SECRET-1')
        expect(await connectionKey(slotById(REFRESH_ID))).toBe('RT-NEW')
    })

    test('a different token URL registers a new client and drops the old secret', async () => {
        addSignedIn({ ...STORED, tokenUrl: 'https://other.invalid/token' })
        expect(await signInServer(ID, makeUi().ui, seams)).toEqual({ ok: true })
        expect(callsTo('POST', REG_URL)).toHaveLength(1)
        expect(form(tokenCalls()[0]).client_id).toBe('client-new')
        expect(form(tokenCalls()[0]).client_secret).toBeUndefined()
        expect(await connectionKey(slotById(SECRET_ID))).toBe('')
    })

    test('invalid_client on the exchange of a reused client registers once and starts the browser step again', async () => {
        addSignedIn()
        let served = 0
        route('POST', TOKEN_URL, () => (++served === 1
            ? json({ error: 'invalid_client' }, 401)
            : json({ access_token: 'AT-2', token_type: 'Bearer', refresh_token: 'RT-2' })))
        const { ui, opened } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: true })
        expect(callsTo('POST', REG_URL)).toHaveLength(1)
        expect(tokenCalls()).toHaveLength(2)
        expect(opened).toHaveLength(2)
        expect(form(tokenCalls()[1]).client_id).toBe('client-new')
        expect(form(tokenCalls()[1]).code_verifier).not.toBe(form(tokenCalls()[0]).code_verifier)
        expect(records()[0].oauth?.clientId).toBe('client-new')
    })

    test('invalid_client for a freshly registered client is a failure, not a loop', async () => {
        addHttp()
        route('POST', TOKEN_URL, () => json({ error: 'invalid_client' }, 401))
        expect(await signInServer(ID, makeUi().ui, seams)).toEqual({ ok: false, reason: 'failed' })
        expect(callsTo('POST', REG_URL)).toHaveLength(1)
        expect(tokenCalls()).toHaveLength(1)
    })

    test('a paste cancelled after a reused client makes the next sign-in register', async () => {
        addSignedIn()
        expect((await signInServer(ID, makeUi({ askAddress: vi.fn<SignInUi['askAddress']>(async () => null) }).ui, seams)).ok).toBe(false)
        expect(callsTo('POST', REG_URL)).toHaveLength(0)
        expect(await signInServer(ID, makeUi().ui, seams)).toEqual({ ok: true })
        expect(callsTo('POST', REG_URL)).toHaveLength(1)
        expect(form(tokenCalls()[0]).client_id).toBe('client-new')
    })

    test('a reused secret the vault cannot read ends with secret-unavailable and its own notice', async () => {
        addSignedIn()
        box.unavailable = true
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'secret-unavailable' })
        expect(tokenCalls()).toHaveLength(0)
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.secretUnavailable('Docs server'))
    })
})

describe('registration answers this app cannot use', () => {
    test.each([
        ['a secret with client_secret_basic', { client_id: 'c', client_secret: 's', token_endpoint_auth_method: 'client_secret_basic' }],
        ['a secret with no named method', { client_id: 'c', client_secret: 's' }],
    ])('%s: unsupported-client with the registration notice and no authorization step', async (_name, body) => {
        addHttp()
        route('POST', REG_URL, () => json(body, 201))
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'unsupported-client' })
        expect(ui.open).not.toHaveBeenCalled()
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.signIn.noRegistration('Docs server'))
    })

    test('a registered client secret travels only as the client_secret form field and is stored', async () => {
        addHttp()
        route('POST', REG_URL, () => json({ client_id: 'c2', client_secret: 'S2', token_endpoint_auth_method: 'client_secret_post' }, 201))
        expect(await signInServer(ID, makeUi().ui, seams)).toEqual({ ok: true })
        expect(form(tokenCalls()[0]).client_secret).toBe('S2')
        expect(tokenCalls()[0].headers.Authorization).toBeUndefined()
        expect(await connectionKey(slotById(SECRET_ID))).toBe('S2')
    })
})

describe('S10 a server with its own key is not signed in', () => {
    test.each(['header', 'bearer'] as const)('a user %s slot: own-key, the ownKey notice and zero requests', async (slot) => {
        addHttp(URL_CANARY, slot)
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'own-key' })
        expect(net.calls).toHaveLength(0)
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.signIn.ownKey('Docs server'))
    })
})

describe('S6 nothing reaches the helper', () => {
    test('no request goes to the helper host across a whole sign-in', async () => {
        addHttp()
        await signInServer(ID, makeUi().ui, seams)
        expect(net.calls.length).toBeGreaterThan(0)
        expect(net.calls.filter(call => /sionyw/i.test(call.url))).toHaveLength(0)
    })
})

describe('S11 every outcome shows its mapped notice, or none', () => {
    const asked = (): { ui: MockUi } => makeUi()

    test('busy: a second sign-in for the same entry returns busy with no notice while the first is waiting', async () => {
        addHttp()
        let release: (value: string | null) => void = () => {}
        const first = makeUi({ askAddress: vi.fn<SignInUi['askAddress']>(() => new Promise<string | null>((resolve) => { release = resolve })) })
        const pending = signInServer(ID, first.ui, seams)
        await vi.waitFor(() => expect(first.ui.askAddress).toHaveBeenCalled())
        const second = makeUi()
        expect(await signInServer(ID, second.ui, seams)).toEqual({ ok: false, reason: 'busy' })
        expect(second.ui.notice).not.toHaveBeenCalled()
        expect(second.ui.confirm).not.toHaveBeenCalled()
        release(null)
        expect(await pending).toEqual({ ok: false, reason: 'cancelled' })
        // The slot is free again after the first one ends.
        expect((await signInServer(ID, makeUi().ui, seams)).ok).toBe(true)
    })

    test('app-only: outside the app nothing is requested and the app-only notice shows', async () => {
        addHttp()
        const { ui } = asked()
        expect(await signInServer(ID, ui, { ...seams, isTauri: false })).toEqual({ ok: false, reason: 'app-only' })
        expect(net.calls).toHaveLength(0)
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.signIn.appOnly)
    })

    test('endpoint-refused names the refused host', async () => {
        addHttp()
        route('GET', AS_META_URL, () => json({
            issuer: 'https://auth.invalid', authorization_endpoint: 'http://insecure.invalid/authorize', token_endpoint: TOKEN_URL, registration_endpoint: REG_URL,
        }))
        const { ui } = asked()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'endpoint-refused' })
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.signIn.endpointRefused('Docs server', 'insecure.invalid'))
    })

    test('endpoint-refused with an unparseable address shows the failed notice, not an empty host', async () => {
        addHttp()
        route('GET', PRM_URL, () => json({ resource: URL_CANARY, authorization_servers: ['not a url'] }))
        const { ui } = asked()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'endpoint-refused' })
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.signIn.failed('Docs server'))
    })

    test.each([
        ['a probe answer other than 401', () => route('POST', URL_CANARY, () => new Response('', { status: 500 }))],
        ['a request that cannot be made (network)', () => route('POST', URL_CANARY, () => { throw new Error('offline') })],
        ['an oversize answer', () => route('GET', PRM_URL, () => new Response('x'.repeat(70 * 1024), { status: 200 }))],
        ['metadata that is not JSON', () => route('GET', AS_META_URL, () => new Response('nope', { status: 200 }))],
        ['a token answer without an access token', () => route('POST', TOKEN_URL, () => json({ token_type: 'Bearer' }))],
        ['a failed registration', () => route('POST', REG_URL, () => json({}, 500))],
    ])('failed: %s shows the failed notice', async (_name, arrange) => {
        addHttp()
        arrange()
        const { ui } = asked()
        const outcome = await signInServer(ID, ui, seams)
        expect(outcome.ok).toBe(false)
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.signIn.failed('Docs server'))
        expect(records()[0].oauth).toBeUndefined()
    })

    test('read-only: the model refuses the commit and the failed notice shows', async () => {
        addHttp()
        const { ui, opened } = makeUi()
        ui.askAddress.mockImplementation(async () => {
            box.readOnly = true
            return `${REDIRECT}?code=CODE-1&state=${stateOf(opened)}`
        })
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'read-only' })
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.signIn.failed('Docs server'))
        expect(records()[0].oauth).toBeUndefined()
    })

    test('a record the page cannot read is a failure with no request', async () => {
        const { ui } = asked()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'failed' })
        expect(net.calls).toHaveLength(0)
    })
})

describe('T3t / T3c4 the app is unchanged', () => {
    test('T3c4 no open-confirm is asked in the app: the only confirm is the other-hosts one', async () => {
        addHttp()
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: true })
        expect(ui.confirm).toHaveBeenCalledTimes(1)
        expect(ui.confirm.mock.calls.map(([text]) => text)).not.toContain(servers.signIn.openPage('Docs server'))
    })

    test('T3t a probe the app refuses as private is a network failure, not the server-LAN notice', async () => {
        addHttp()
        route('POST', URL_CANARY, () => { throw new NativeDestinationError('blocked-private', 'canary-mcp.invalid', 'PROXY_DESTINATION_BLOCKED') })
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'network' })
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.signIn.failed('Docs server'))
    })

    test('T3t a private address without the page toggle or consent is endpoint-refused, as before', async () => {
        addHttp('http://10.0.0.7/mcp')
        const { ui } = makeUi()
        expect(await signInServer(ID, ui, seams)).toEqual({ ok: false, reason: 'endpoint-refused' })
        expect(ui.notice).toHaveBeenCalledExactlyOnceWith(servers.signIn.endpointRefused('Docs server', '10.0.0.7'))
        expect(net.calls).toHaveLength(0)
    })
})
