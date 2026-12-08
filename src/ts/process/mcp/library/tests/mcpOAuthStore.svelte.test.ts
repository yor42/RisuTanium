import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'
import type { Obj } from '../../../../storage/tests/store2/codecFixtures'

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

type AsCall = { url: string, method: string, headers: Record<string, string>, body: string | undefined, policy: unknown }
const as = vi.hoisted(() => ({
    calls: [] as AsCall[],
    handler: null as null | ((call: AsCall) => Response | Promise<Response>),
}))

// The OAuth egress is the real one; only its fetch seam answers, like a recording authorization server.
vi.mock('../../libraryTransport', async (importOriginal) => {
    const original = await importOriginal<typeof import('../../libraryTransport')>()
    return {
        ...original,
        createOAuthEgress: (entryId: string) => original.createOAuthEgress(entryId, {
            isTauri: true,
            fetch: (async (url: string, arg: { method: string, headers: Record<string, string>, body?: string }, policy: unknown) => {
                const call: AsCall = { url, method: arg.method, headers: arg.headers, body: arg.body, policy }
                as.calls.push(call)
                if (as.handler === null) {
                    throw new Error('no authorization server')
                }
                return await as.handler(call)
            }) as unknown as NonNullable<Parameters<typeof original.createOAuthEgress>[1]>['fetch'],
        }),
    }
})

import { DBState } from '../../../../stores.svelte'
import { beginRestoreRun, resetRestoreInProgressForTests } from '../../../../drive/restoreInProgress'
import { connectionKey, resetVaultStoreForTest, type KeyCarrier } from '../../../../connections/keyVaultStore.svelte'
import { addServerRecord, removeServerRecord, writeServerRecord, type OAuthBinding, type OAuthValues } from '../mcpServerModel.svelte'
import type { McpServerRecord } from '../mcpServerRecord'
import { bearerFor, completeSignIn, liveCheck, ownerStamp, resetOAuthStoreForTests, signOutServer } from '../mcpOAuthStore'
import { invalidateServerClients, readServerStamp } from '../../runServerClients'
import { URL_CANARY, WRITER_SHAPED_ID } from './mcpServerFixtures'

const NOW = 1700000000000
const REV_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const ID = WRITER_SHAPED_ID
const TOKEN_URL = 'https://auth.invalid/token'
const BINDING: OAuthBinding = { url: URL_CANARY, clientId: 'client-1', tokenUrl: TOKEN_URL, at: 5 }
const VALUES: OAuthValues = { refresh: 'REFRESH-1', clientSecret: 'SECRET-1' }
const REFRESH_ID = `mcp:${ID}:oauth-refresh`
const SECRET_ID = `mcp:${ID}:oauth-client-secret`

const db = (): Database => DBState.db
const records = (): McpServerRecord[] => db().utilityMcpServers as unknown as McpServerRecord[]
const snapshot = (): Obj[] => $state.snapshot(db().utilityMcpServers) as unknown as Obj[]

function slotById(id: string): KeyCarrier {
    const found = records().flatMap(record => record.secrets ?? []).find(slot => slot.id === id)
    if (found === undefined) {
        throw new Error(`slot ${id} is missing`)
    }
    return found
}

const refreshValue = async (): Promise<string> => await connectionKey(slotById(REFRESH_ID))
const secretValue = async (): Promise<string> => await connectionKey(slotById(SECRET_ID))

function tokenBody(fields: Record<string, unknown>, status = 200): Response {
    return new Response(JSON.stringify(fields), { status, headers: { 'Content-Type': 'application/json' } })
}

let issued = 0
function okToken(extra: Record<string, unknown> = {}): Response {
    return tokenBody({ access_token: `AT-${++issued}`, token_type: 'Bearer', ...extra })
}

function deferred(): { promise: Promise<void>, resolve: () => void } {
    let resolve = () => {}
    const promise = new Promise<void>((done) => { resolve = done })
    return { promise, resolve }
}

/** A record from the real writer, signed in through the real `oauth-write`; no user slot. */
function signedIn(binding: OAuthBinding = BINDING, values: OAuthValues = VALUES, withUserSlot?: 'header' | 'bearer'): void {
    const added = addServerRecord({
        kind: 'http',
        name: 'Docs server',
        url: URL_CANARY,
        ...(withUserSlot === undefined ? {} : { slots: [{ slot: 'user', use: withUserSlot, header: withUserSlot === 'header' ? 'X-Team' : undefined }], secretValues: { user: 'USER-VALUE' } }),
    }, { newId: () => ID, newRev: () => REV_A, now: () => NOW })
    expect(added.ok).toBe(true)
    expect(writeServerRecord(ID, { oauth: binding, values }, 'oauth-write', { now: () => NOW + 1 }).ok).toBe(true)
}

function source() {
    const found = bearerFor(ID, URL_CANARY)
    if (found === null) {
        throw new Error('no bearer source')
    }
    return found
}

const live = (): AbortSignal => new AbortController().signal
const posts = (): AsCall[] => as.calls.filter(call => call.method === 'POST')

beforeEach(() => {
    resetVaultStoreForTest()
    resetRestoreInProgressForTests()
    resetOAuthStoreForTests()
    box.readOnly = false
    box.unavailable = false
    as.calls.length = 0
    as.handler = () => okToken()
    issued = 0
    DBState.db = {} as unknown as Database
})

afterEach(() => {
    resetRestoreInProgressForTests()
    resetOAuthStoreForTests()
    resetVaultStoreForTest()
    vi.restoreAllMocks()
})

describe('R11 / R2 / R13 the bearer source needs a live OAuth record bound to the transport URL', () => {
    test('R11 a record with a user header slot or a user bearer slot gets no source (labelled: the writer accepts oauth on such a record)', () => {
        signedIn(BINDING, VALUES, 'header')
        expect(liveCheck(ID, URL_CANARY)).toBeNull()
        expect(bearerFor(ID, URL_CANARY)).toBeNull()
        resetVaultStoreForTest()
        DBState.db = {} as unknown as Database
        signedIn(BINDING, VALUES, 'bearer')
        expect(bearerFor(ID, URL_CANARY)).toBeNull()
    })

    test('R11 a record without a user slot gets a source; another bound URL and a missing record get none', () => {
        signedIn()
        expect(liveCheck(ID, URL_CANARY)).toEqual(BINDING)
        expect(bearerFor(ID, URL_CANARY)).not.toBeNull()
        expect(bearerFor(ID, 'https://other.invalid/mcp')).toBeNull()
        expect(bearerFor('00000000-0000-4000-8000-000000000000', URL_CANARY)).toBeNull()
    })

    test('R11 crafted half (labelled hand edit: the writer cannot store it): oauth.url differing from http.url gets no source', () => {
        signedIn()
        records()[0].oauth = { ...BINDING, url: 'https://other.invalid/mcp' }
        expect(bearerFor(ID, URL_CANARY)).toBeNull()
        expect(bearerFor(ID, 'https://other.invalid/mcp')).toBeNull()
    })

    test('R13 (labelled hand edit): a cached token is not served after the live http.url moved without an invalidation; no bearer and no POST', async () => {
        signedIn()
        const bearer = source()
        expect(await bearer.current(live())).toEqual({ token: 'AT-1' })
        expect(await bearer.current(live())).toEqual({ token: 'AT-1' })
        expect(posts()).toHaveLength(1)
        records()[0].http = { url: 'https://moved.invalid/mcp' }
        expect(await bearer.current(live())).toEqual({ fail: 'auth-required' })
        expect(await bearer.renew('AT-1', live())).toEqual({ fail: 'auth-required' })
        expect(posts()).toHaveLength(1)
    })

    test('R2 a URL edit drops oauth and its slots, so the next call is auth-required with no refresh POST', async () => {
        signedIn()
        const bearer = source()
        expect(writeServerRecord(ID, { url: 'https://edited.invalid/mcp' }, 'user-edit', { newRev: () => 'b'.repeat(32), now: () => NOW + 2 }).ok).toBe(true)
        expect(await bearer.current(live())).toEqual({ fail: 'auth-required' })
        expect(posts()).toHaveLength(0)
    })
})

describe('refresh through the egress', () => {
    test('one refresh POST to the stored token URL carries the refresh token, client id, resource and client secret; no Authorization; log is off in the policy', async () => {
        signedIn()
        const bearer = source()
        expect(await bearer.current(live())).toEqual({ token: 'AT-1' })
        expect(posts()).toHaveLength(1)
        const call = posts()[0]
        expect(call.url).toBe(TOKEN_URL)
        const form = new URLSearchParams(call.body)
        expect(Object.fromEntries(form)).toEqual({
            grant_type: 'refresh_token', refresh_token: 'REFRESH-1', client_id: 'client-1', client_secret: 'SECRET-1', resource: URL_CANARY,
        })
        expect(Object.keys(call.headers).map(name => name.toLowerCase())).not.toContain('authorization')
        expect(call.policy).toMatchObject({ log: false })
        expect(await bearer.current(live())).toEqual({ token: 'AT-1' })
        expect(posts()).toHaveLength(1)
    })

    test('a public client (empty client secret) sends no client_secret', async () => {
        signedIn(BINDING, { refresh: 'REFRESH-1', clientSecret: '' })
        await source().current(live())
        expect(Object.fromEntries(new URLSearchParams(posts()[0].body))).not.toHaveProperty('client_secret')
    })

    test('R1 owner half: a rotated refresh token is saved through the writer, the secret and the record keep their values, no rev, no authRefreshes entry (MO18)', async () => {
        signedIn()
        const before = JSON.stringify(snapshot())
        const rev = records()[0].rev
        as.handler = () => okToken({ refresh_token: 'REFRESH-2', expires_in: 3600 })
        expect(await source().current(live())).toEqual({ token: 'AT-1' })
        expect(await refreshValue()).toBe('REFRESH-2')
        expect(await secretValue()).toBe('SECRET-1')
        expect(records()[0].rev).toBe(rev)
        expect(records()[0].oauth).toEqual(BINDING)
        expect((db() as unknown as { authRefreshes?: unknown }).authRefreshes).toBeUndefined()
        expect(JSON.stringify(snapshot())).not.toBe(before)
    })

    test('an access token with a short lifetime is refreshed again; a long one is served from memory', async () => {
        signedIn()
        const bearer = source()
        const now = vi.spyOn(Date, 'now')
        now.mockReturnValue(1_000_000)
        as.handler = () => okToken({ expires_in: 100 })
        expect(await bearer.current(live())).toEqual({ token: 'AT-1' })
        now.mockReturnValue(1_000_000 + 60_000)
        expect(await bearer.current(live())).toEqual({ token: 'AT-1' })
        expect(posts()).toHaveLength(1)
        now.mockReturnValue(1_000_000 + 71_000)
        expect(await bearer.current(live())).toEqual({ token: 'AT-2' })
        expect(posts()).toHaveLength(2)
    })

    test.each([2, 20])('a %i s token is reused by the three requests of one send: one refresh', async (lifetime) => {
        signedIn()
        const bearer = source()
        const now = vi.spyOn(Date, 'now')
        now.mockReturnValue(1_000_000)
        as.handler = () => okToken({ expires_in: lifetime })
        expect(await bearer.current(live())).toEqual({ token: 'AT-1' })
        now.mockReturnValue(1_000_000 + 10)
        expect(await bearer.current(live())).toEqual({ token: 'AT-1' })
        expect(await bearer.current(live())).toEqual({ token: 'AT-1' })
        expect(posts()).toHaveLength(1)
        now.mockReturnValue(1_000_000 + lifetime * 1000 / 2 + 1)
        expect(await bearer.current(live())).toEqual({ token: 'AT-2' })
        expect(posts()).toHaveLength(2)
    })

    test('an hour token keeps the 30 s margin', async () => {
        signedIn()
        const bearer = source()
        const now = vi.spyOn(Date, 'now')
        now.mockReturnValue(1_000_000)
        as.handler = () => okToken({ expires_in: 3600 })
        expect(await bearer.current(live())).toEqual({ token: 'AT-1' })
        now.mockReturnValue(1_000_000 + 3_569_000)
        expect(await bearer.current(live())).toEqual({ token: 'AT-1' })
        now.mockReturnValue(1_000_000 + 3_571_000)
        expect(await bearer.current(live())).toEqual({ token: 'AT-2' })
    })

    test('R6 two concurrent callers share one POST; a Stop-style abort of the first does not cancel the shared refresh', async () => {
        signedIn()
        const gate = deferred()
        as.handler = async () => { await gate.promise; return okToken() }
        const bearer = source()
        const stop = new AbortController()
        const first = bearer.current(stop.signal)
        await vi.waitFor(() => expect(as.calls).toHaveLength(1))
        stop.abort()
        expect(await first).toEqual({ fail: 'auth-required' })
        const second = bearer.current(live())
        const third = bearer.current(live())
        gate.resolve()
        expect(await second).toEqual({ token: 'AT-1' })
        expect(await third).toEqual({ token: 'AT-1' })
        expect(posts()).toHaveLength(1)
    })

    test('R12 an unavailable vault is secret-unavailable, nothing is cleared and no POST is sent', async () => {
        signedIn()
        box.unavailable = true
        expect(await source().current(live())).toEqual({ fail: 'secret-unavailable' })
        expect(posts()).toHaveLength(0)
        box.unavailable = false
        expect(await refreshValue()).toBe('REFRESH-1')
        expect(records()[0].oauth).toEqual(BINDING)
    })

    test('an empty refresh value is auth-required with no POST', async () => {
        signedIn(BINDING, { refresh: '', clientSecret: 'SECRET-1' })
        expect(await source().current(live())).toEqual({ fail: 'auth-required' })
        expect(posts()).toHaveLength(0)
    })

    test('N-E1 a stored connection holding the refresh carrier id: the owner does not read it, sends nothing and writes nothing (labelled hand edit)', async () => {
        signedIn()
        DBState.db = { ...DBState.db, connections: [{ id: REFRESH_ID, name: 'Crafted', provider: 'openai', key: 'CONN-KEY' }] } as unknown as Database
        expect(await source().current(live())).toEqual({ fail: 'auth-required' })
        expect(posts()).toHaveLength(0)
        expect(($state.snapshot(db().connections) as unknown as Obj[])[0].key).toBe('CONN-KEY')
    })
})

describe('R7 / R8 failures keep what must be kept', () => {
    test('R7 invalid_grant clears only the refresh value; oauth and the client secret stay, the call is auth-required', async () => {
        signedIn()
        as.handler = () => tokenBody({ error: 'invalid_grant' }, 400)
        expect(await source().current(live())).toEqual({ fail: 'auth-required' })
        expect(await refreshValue()).toBe('')
        expect(await secretValue()).toBe('SECRET-1')
        expect(records()[0].oauth).toEqual(BINDING)
        // With no refresh value the next call asks for no POST.
        as.calls.length = 0
        expect(await source().current(live())).toEqual({ fail: 'auth-required' })
        expect(posts()).toHaveLength(0)
    })

    test.each([
        ['a network error', () => { throw new Error('connection reset') }],
        ['a 500', () => new Response('boom', { status: 500 })],
        ['invalid_client', () => tokenBody({ error: 'invalid_client' }, 401)],
        ['an oversize body', () => new Response('x'.repeat(70 * 1024), { status: 200, headers: { 'Content-Type': 'application/json' } })],
        ['a malformed body', () => new Response('<html>', { status: 200, headers: { 'Content-Type': 'text/html' } })],
    ])('R8 %s keeps the refresh value, the client secret and oauth; the next call retries', async (_label, handler) => {
        signedIn()
        as.handler = handler
        expect(await source().current(live())).toEqual({ fail: 'auth-required' })
        expect(await refreshValue()).toBe('REFRESH-1')
        expect(await secretValue()).toBe('SECRET-1')
        expect(records()[0].oauth).toEqual(BINDING)
        as.handler = () => okToken()
        expect(await source().current(live())).toEqual({ token: 'AT-1' })
        expect(posts()).toHaveLength(2)
    })
})

describe('B7 a refreshed token that was rejected before it ever worked is not refreshed again', () => {
    test('renew of an unproven refreshed token is auth-required with no second POST', async () => {
        signedIn()
        const bearer = source()
        expect(await bearer.current(live())).toEqual({ token: 'AT-1' })
        expect(await bearer.renew('AT-1', live())).toEqual({ fail: 'auth-required' })
        expect(posts()).toHaveLength(1)
    })

    test('a refused rotation write (a refresh token over the slot limit) discards the access token too: auth-required, and the next call refreshes again', async () => {
        signedIn()
        const bearer = source()
        as.handler = () => okToken({ refresh_token: 'r'.repeat(8193) })
        expect(await bearer.current(live())).toEqual({ fail: 'auth-required' })
        expect(await refreshValue()).toBe('REFRESH-1')
        as.handler = () => okToken()
        expect(await bearer.current(live())).toMatchObject({ token: expect.stringMatching(/^AT-/) })
        expect(posts()).toHaveLength(2)
    })

    test('a proven token that is then rejected is refreshed once', async () => {
        signedIn()
        const bearer = source()
        expect(await bearer.current(live())).toEqual({ token: 'AT-1' })
        bearer.markProven('AT-1')
        expect(await bearer.renew('AT-1', live())).toEqual({ token: 'AT-2' })
        expect(posts()).toHaveLength(2)
    })

    test('a different valid cached token answers a renew without a POST', async () => {
        signedIn()
        const bearer = source()
        expect(await bearer.current(live())).toEqual({ token: 'AT-1' })
        expect(await bearer.renew('OLD-TOKEN', live())).toEqual({ token: 'AT-1' })
        expect(posts()).toHaveLength(1)
    })
})

describe('R3a / N-E2 a restore run refuses the refresh and its settle (real restoreInProgress)', () => {
    test.each([
        ['a rotating token response', () => okToken({ refresh_token: 'REFRESH-2' })],
        ['a response without refresh_token', () => okToken()],
    ])('an open restore run before the call: no POST, nothing cached; after the run is cancelled the next call refreshes (%s)', async (_label, handler) => {
        signedIn()
        as.handler = handler
        const run = beginRestoreRun()
        expect(await source().current(live())).toEqual({ fail: 'auth-required' })
        expect(posts()).toHaveLength(0)
        run.end('canceled')
        expect(await source().current(live())).toMatchObject({ token: expect.stringMatching(/^AT-/) })
        expect(posts()).toHaveLength(1)
    })

    test.each([
        ['a rotating token response', () => okToken({ refresh_token: 'REFRESH-2' })],
        ['a response without refresh_token', () => okToken()],
    ])('a restore run opening while the POST is pending: no write, no cached token (%s)', async (_label, handler) => {
        signedIn()
        const gate = deferred()
        as.handler = async () => { await gate.promise; return handler() }
        const pending = source().current(live())
        await vi.waitFor(() => expect(as.calls).toHaveLength(1))
        const run = beginRestoreRun()
        gate.resolve()
        expect(await pending).toEqual({ fail: 'auth-required' })
        expect(await refreshValue()).toBe('REFRESH-1')
        run.end('canceled')
        as.handler = () => okToken()
        expect(await source().current(live())).toMatchObject({ token: expect.stringMatching(/^AT-/) })
        expect(posts()).toHaveLength(2)
    })

    test('after end(committed) the page is ending: still no POST', async () => {
        signedIn()
        const run = beginRestoreRun()
        run.end('committed')
        expect(await source().current(live())).toEqual({ fail: 'auth-required' })
        expect(posts()).toHaveLength(0)
    })

    test('a read-only page makes no POST', async () => {
        signedIn()
        box.readOnly = true
        expect(await source().current(live())).toEqual({ fail: 'auth-required' })
        expect(posts()).toHaveLength(0)
    })
})

describe('R4 / R5 a change while a refresh is pending discards its result', () => {
    async function pendingRefresh(extra: Record<string, unknown>) {
        signedIn()
        const gate = deferred()
        as.handler = async () => { await gate.promise; return okToken(extra) }
        const pending = source().current(live())
        await vi.waitFor(() => expect(as.calls).toHaveLength(1))
        return { gate, pending }
    }

    test('R4 a URL edit: nothing written, no token cached', async () => {
        const { gate, pending } = await pendingRefresh({ refresh_token: 'REFRESH-2' })
        expect(writeServerRecord(ID, { url: 'https://edited.invalid/mcp' }, 'user-edit', { newRev: () => 'b'.repeat(32), now: () => NOW + 2 }).ok).toBe(true)
        gate.resolve()
        expect(await pending).toEqual({ fail: 'auth-required' })
        expect(records()[0].oauth).toBeUndefined()
        expect(records()[0].secrets ?? []).toEqual([])
    })

    test('R4 a removal: nothing is written and nothing is cached', async () => {
        const { gate, pending } = await pendingRefresh({ refresh_token: 'REFRESH-2' })
        const entry = (db().utilityMcpServers as unknown as unknown[])[0]
        expect((await removeServerRecord(entry, async () => true)).ok).toBe(true)
        gate.resolve()
        expect(await pending).toEqual({ fail: 'auth-required' })
        expect(records()).toEqual([])
    })

    test('R4 an unscoped invalidation (an epoch bump) discards the result; the next call refreshes again', async () => {
        const { gate, pending } = await pendingRefresh({})
        invalidateServerClients(ID)
        gate.resolve()
        expect(await pending).toEqual({ fail: 'auth-required' })
        as.handler = () => okToken()
        expect(await source().current(live())).toMatchObject({ token: expect.stringMatching(/^AT-/) })
        expect(posts()).toHaveLength(2)
    })

    test('a scoped invalidation (a workspace disabling the server) changes nothing', async () => {
        const { gate, pending } = await pendingRefresh({})
        invalidateServerClients(ID, { workspaceId: 'w' })
        gate.resolve()
        expect(await pending).toMatchObject({ token: expect.stringMatching(/^AT-/) })
    })

    test('R5 sign-out: the refresh slot and oauth are gone, the pending token is dropped and no later call carries it', async () => {
        const { gate, pending } = await pendingRefresh({ refresh_token: 'REFRESH-2' })
        const stamp = ownerStamp(ID)
        expect(signOutServer(ID).ok).toBe(true)
        expect(ownerStamp(ID).gen).toBeGreaterThan(stamp.gen)
        expect(readServerStamp(ID, '').epoch).toBeGreaterThan(stamp.epoch)
        gate.resolve()
        expect(await pending).toEqual({ fail: 'auth-required' })
        expect(records()[0].oauth).toBeUndefined()
        expect((records()[0].secrets ?? []).map(slot => slot.id)).toEqual([])
        expect(bearerFor(ID, URL_CANARY)).toBeNull()
    })

    test('MO4 settle: a binding change that bumps no counter (labelled hand edit of at) still discards the result', async () => {
        const { gate, pending } = await pendingRefresh({ refresh_token: 'REFRESH-2' })
        records()[0].oauth = { ...BINDING, at: 99 }
        gate.resolve()
        expect(await pending).toEqual({ fail: 'auth-required' })
        expect(await refreshValue()).toBe('REFRESH-1')
    })
})

describe('completeSignIn rechecks everything the sign-in saw at its start', () => {
    const RESULT = (binding: OAuthBinding = { ...BINDING, at: 7 }) => ({
        binding, values: { refresh: 'NEW-REFRESH', clientSecret: 'NEW-SECRET' }, accessToken: 'AT-SIGNIN', expiresIn: 3600,
    })

    function addPlain(): void {
        expect(addServerRecord({ kind: 'http', name: 'Docs server', url: URL_CANARY }, { newId: () => ID, newRev: () => REV_A, now: () => NOW }).ok).toBe(true)
    }

    test('a sign-in minted 2 s token is reused by the next requests of the send', async () => {
        addPlain()
        const now = vi.spyOn(Date, 'now')
        now.mockReturnValue(1_000_000)
        const start = { ...ownerStamp(ID), httpUrl: URL_CANARY, binding: null }
        expect(completeSignIn(ID, start, { ...RESULT(), expiresIn: 2 })).toEqual({ ok: true })
        now.mockReturnValue(1_000_000 + 10)
        expect(await bearerFor(ID, URL_CANARY)!.current(live())).toEqual({ token: 'AT-SIGNIN' })
        expect(posts()).toHaveLength(0)
    })

    test('first sign-in: writes oauth and both values, caches the token (the next call sends no POST), mints no rev, does not invalidate', async () => {
        addPlain()
        const rev = records()[0].rev
        const epoch = readServerStamp(ID, '').epoch
        const start = { ...ownerStamp(ID), httpUrl: URL_CANARY, binding: null }
        expect(completeSignIn(ID, start, RESULT())).toEqual({ ok: true })
        expect(records()[0].oauth).toEqual({ ...BINDING, at: 7 })
        expect(records()[0].rev).toBe(rev)
        expect(readServerStamp(ID, '').epoch).toBe(epoch)
        expect(await refreshValue()).toBe('NEW-REFRESH')
        expect(await secretValue()).toBe('NEW-SECRET')
        expect(await source().current(live())).toEqual({ token: 'AT-SIGNIN' })
        expect(posts()).toHaveLength(0)
    })

    test('a re-sign-in over an existing binding compares it field by field', () => {
        signedIn()
        const start = { ...ownerStamp(ID), httpUrl: URL_CANARY, binding: { ...BINDING } }
        expect(completeSignIn(ID, start, RESULT())).toEqual({ ok: true })
        const stale = { ...ownerStamp(ID), httpUrl: URL_CANARY, binding: { ...BINDING, at: 6 } }
        expect(completeSignIn(ID, stale, RESULT({ ...BINDING, at: 8 }))).toEqual({ ok: false, reason: 'changed' })
        expect(records()[0].oauth).toEqual({ ...BINDING, at: 7 })
    })

    test.each([
        ['an epoch bump', (start: ReturnType<typeof ownerStamp>) => { invalidateServerClients(ID); return start }],
        ['a sign-out', (start: ReturnType<typeof ownerStamp>) => { signOutServer(ID); return start }],
        ['an oauth that appeared since the start', (start: ReturnType<typeof ownerStamp>) => {
            expect(writeServerRecord(ID, { oauth: BINDING, values: VALUES }, 'oauth-write').ok).toBe(true)
            return start
        }],
        ['a moved server URL (labelled hand edit)', (start: ReturnType<typeof ownerStamp>) => { records()[0].http = { url: 'https://moved.invalid/mcp' }; return start }],
    ])('%s since the start: changed, nothing written', (_label, change) => {
        addPlain()
        const start = { ...ownerStamp(ID), httpUrl: URL_CANARY, binding: null }
        change(ownerStamp(ID))
        const before = JSON.stringify(snapshot())
        expect(completeSignIn(ID, start, RESULT())).toEqual({ ok: false, reason: 'changed' })
        expect(JSON.stringify(snapshot())).toBe(before)
    })

    test('an owner drop that bumps only gen (a call that found the record moved, labelled hand edit, then moved back) refuses the commit', async () => {
        signedIn()
        const start = { ...ownerStamp(ID), httpUrl: URL_CANARY, binding: { ...BINDING } }
        const bearer = source()
        records()[0].http = { url: 'https://moved.invalid/mcp' }
        expect(await bearer.current(live())).toEqual({ fail: 'auth-required' })
        records()[0].http = { url: URL_CANARY }
        expect(readServerStamp(ID, '').epoch).toBe(start.epoch)
        const before = JSON.stringify(snapshot())
        expect(completeSignIn(ID, start, RESULT())).toEqual({ ok: false, reason: 'changed' })
        expect(JSON.stringify(snapshot())).toBe(before)
    })

    test('an open restore run refuses the commit (restoring) and writes nothing; so does a committed end', () => {
        addPlain()
        const start = { ...ownerStamp(ID), httpUrl: URL_CANARY, binding: null }
        const run = beginRestoreRun()
        const before = JSON.stringify(snapshot())
        expect(completeSignIn(ID, start, RESULT())).toEqual({ ok: false, reason: 'restoring' })
        run.end('committed')
        expect(completeSignIn(ID, start, RESULT())).toEqual({ ok: false, reason: 'restoring' })
        expect(JSON.stringify(snapshot())).toBe(before)
    })

    test('a refused binding is not cached: no token is served after the model refused', async () => {
        addPlain()
        const start = { ...ownerStamp(ID), httpUrl: URL_CANARY, binding: null }
        const outcome = completeSignIn(ID, start, RESULT({ ...BINDING, url: 'https://other.invalid/mcp' }))
        expect(outcome).toEqual({ ok: false, reason: 'oauth' })
        expect(bearerFor(ID, URL_CANARY)).toBeNull()
    })
})

describe('signOutServer', () => {
    test('drops the cached token: after sign-out no source is built and a source built earlier is auth-required', async () => {
        signedIn()
        const bearer = source()
        expect(await bearer.current(live())).toEqual({ token: 'AT-1' })
        expect(signOutServer(ID).ok).toBe(true)
        expect(await bearer.current(live())).toEqual({ fail: 'auth-required' })
        expect(bearerFor(ID, URL_CANARY)).toBeNull()
        expect(posts()).toHaveLength(1)
    })

    test('a sign-out the model refuses (an open restore run) still drops the cached token: a source built earlier is auth-required', async () => {
        signedIn()
        const bearer = source()
        expect(await bearer.current(live())).toEqual({ token: 'AT-1' })
        const run = beginRestoreRun()
        const outcome = signOutServer(ID)
        expect(outcome.ok).toBe(false)
        expect(await bearer.current(live())).toEqual({ fail: 'auth-required' })
        run.end('canceled')
        expect(records()[0].oauth).toEqual(BINDING)
        expect(posts()).toHaveLength(1)
    })
})
