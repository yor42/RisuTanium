import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'

/**
 * The page side of the Node server's sign-in routes: the real token owner and record model, with a scripted own server
 * behind `fetch`. A recording authorization server stands behind the direct path, so a request that goes around the server
 * is seen. Every token is a synthetic string; a pass says nothing about a real server or provider.
 */

const box = vi.hoisted(() => ({ readOnly: false, node: true, tauri: false, route: true, runner: false }))

vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
    } as typeof import('../../../../stores.svelte')
})
vi.mock('../../../../platform', () => ({
    get isTauri() { return box.tauri },
    get isNodeServer() { return box.node },
    isIOS: () => false,
}))
vi.mock('../../../../storage/nodeStorage', () => ({
    nodeCaps: async () => ({ ok: true, libraryProxy: true, mcpTokens: box.route }),
    nodeServerAuthHeader: async () => 'PAGE-AUTH',
}))
vi.mock('../../../utility/schedules/runnerPage', () => ({ isRunnerPage: () => box.runner }))
vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: box.readOnly ? 'read-only' : 'store2' }) }))
vi.mock('../../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../../network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => false) }))
vi.mock('../../../../network/mcpServerNetworkConsent', () => ({ hasServerLanConsent: vi.fn(async () => false) }))

const as = vi.hoisted(() => ({ calls: [] as string[] }))
vi.mock('../../libraryTransport', async (importOriginal) => {
    const original = await importOriginal<typeof import('../../libraryTransport')>()
    return {
        ...original,
        createOAuthEgress: (entryId: string) => original.createOAuthEgress(entryId, {
            isTauri: true,
            fetch: (async (url: string) => {
                as.calls.push(url)
                return new Response('{"error":"invalid_grant"}', { status: 400, headers: { 'Content-Type': 'application/json' } })
            }) as unknown as NonNullable<Parameters<typeof original.createOAuthEgress>[1]>['fetch'],
        }),
    }
})

import { DBState } from '../../../../stores.svelte'
import { beginRestoreRun, resetRestoreInProgressForTests } from '../../../../drive/restoreInProgress'
import { resetVaultStoreForTest, type KeyCarrier } from '../../../../connections/keyVaultStore.svelte'
import { addServerRecord, removeServerRecord, writeServerRecord, type OAuthBinding } from '../mcpServerModel.svelte'
import type { McpServerRecord } from '../mcpServerRecord'
import { bearerFor, completeSignIn, copyNodeTokens, ownerStamp, resetOAuthStoreForTests, signOutServer } from '../mcpOAuthStore'
import { setNodeTokenSourceForTests } from '../mcpOAuthNode'
import { invalidateServerClients } from '../../runServerClients'
import { URL_CANARY, WRITER_SHAPED_ID } from './mcpServerFixtures'

const ID = WRITER_SHAPED_ID
const OTHER_ID = '7d1f2a3b-4c5d-4e6f-8a9b-0c1d2e3f4a5b'
const TOKEN_URL = 'https://auth.invalid/token'
const BINDING: OAuthBinding = { url: URL_CANARY, clientId: 'client-1', tokenUrl: TOKEN_URL, at: 5 }
const REFRESH_ID = `mcp:${ID}:oauth-refresh`
const ITEM = { id: ID, url: URL_CANARY, clientId: 'client-1', tokenUrl: TOKEN_URL, at: 5 }

type ServerCall = { route: string, auth: string | null, body: Record<string, unknown> }
const server = {
    calls: [] as ServerCall[],
    handler: null as null | ((call: ServerCall) => Response | Promise<Response>),
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const tokenAnswer = (extra: Record<string, unknown> = {}): Response =>
    json({ token: 'AT-1', minted: true, expiresInMs: 3_600_000, lifetimeMs: 3_600_000, refresh: 'REFRESH-2', ...extra })

const records = (): McpServerRecord[] => DBState.db.utilityMcpServers as unknown as McpServerRecord[]
const calls = (route: string): ServerCall[] => server.calls.filter((call) => call.route === route)
const snapshot = (): string => JSON.stringify($state.snapshot(DBState.db))
const live = (): AbortSignal => new AbortController().signal
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 20))

function slot(id = REFRESH_ID): KeyCarrier {
    const found = records().flatMap((record) => record.secrets ?? []).find((item) => item.id === id)
    if (found === undefined) {
        throw new Error(`slot ${id} is missing`)
    }
    return found
}

function signedIn(values: { refresh: string, clientSecret: string } = { refresh: 'REFRESH-1', clientSecret: 'SECRET-1' }, id = ID, withUserSlot = false): void {
    const added = addServerRecord({
        kind: 'http',
        name: 'Docs server',
        url: URL_CANARY,
        ...(withUserSlot ? { slots: [{ slot: 'user', use: 'header' as const, header: 'X-Team' }], secretValues: { user: 'USER-VALUE' } } : {}),
    }, { newId: () => id, newRev: () => 'a'.repeat(32), now: () => 1 })
    expect(added.ok).toBe(true)
    expect(writeServerRecord(id, { oauth: BINDING, values }, 'oauth-write', { now: () => 2 }).ok).toBe(true)
}

function source() {
    const found = bearerFor(ID, URL_CANARY)
    if (found === null) {
        throw new Error('no bearer source')
    }
    return found
}

beforeEach(() => {
    resetVaultStoreForTest()
    resetRestoreInProgressForTests()
    resetOAuthStoreForTests()
    Object.assign(box, { readOnly: false, node: true, tauri: false, route: true, runner: false })
    server.calls.length = 0
    server.handler = () => tokenAnswer()
    as.calls.length = 0
    setNodeTokenSourceForTests({
        fetch: async (url, init) => {
            const call: ServerCall = { route: url.replace('/api/mcp-oauth/', ''), auth: new Headers(init.headers).get('risu-auth'), body: JSON.parse(String(init.body)) }
            server.calls.push(call)
            if (server.handler === null) {
                throw new TypeError('down')
            }
            return await server.handler(call)
        },
    })
    DBState.db = {} as unknown as Database
})

afterEach(async () => {
    await settle()
    setNodeTokenSourceForTests()
    resetRestoreInProgressForTests()
    resetOAuthStoreForTests()
    resetVaultStoreForTest()
    vi.restoreAllMocks()
})

describe('P1 the server renews and the page copies the newer token', () => {
    test('one request to the token route and none to the provider; the slot takes the newer token', async () => {
        signedIn()
        expect(await source().current(live())).toEqual({ token: 'AT-1' })
        expect(server.calls).toEqual([{ route: 'token', auth: 'PAGE-AUTH', body: { ...ITEM, refresh: 'REFRESH-1', secret: 'SECRET-1' } }])
        expect(as.calls).toEqual([])
        expect(slot().key).toBe('REFRESH-2')
        // The access token is cached like the direct path's.
        expect(await source().current(live())).toEqual({ token: 'AT-1' })
        expect(server.calls).toHaveLength(1)
    })

    test('an equal token, or an answer without one, leaves the slot as it is', async () => {
        signedIn()
        server.handler = () => tokenAnswer({ refresh: 'REFRESH-1' })
        expect(await source().current(live())).toEqual({ token: 'AT-1' })
        expect(slot().key).toBe('REFRESH-1')
        resetOAuthStoreForTests()
        server.handler = () => tokenAnswer({ refresh: undefined })
        expect(await source().current(live())).toEqual({ token: 'AT-1' })
        expect(slot().key).toBe('REFRESH-1')
    })
})

describe('P2 the runner page', () => {
    test('uses the token and leaves the database byte-equal', async () => {
        signedIn()
        box.runner = true
        const before = snapshot()
        expect(await source().current(live())).toEqual({ token: 'AT-1' })
        expect(snapshot()).toBe(before)
    })

    test('a dead answer changes nothing either', async () => {
        signedIn()
        box.runner = true
        server.handler = () => json({ error: 'x', code: 'mcp-oauth-dead' }, 409)
        const before = snapshot()
        expect(await source().current(live())).toEqual({ fail: 'auth-required' })
        expect(snapshot()).toBe(before)
    })

    test('a sign-out that arrives with the save during the request ends it without a token', async () => {
        signedIn()
        box.runner = true
        server.handler = () => {
            // A peer's save changes the record and aborts nothing.
            delete records()[0].oauth
            return tokenAnswer()
        }
        expect(await source().current(live())).toEqual({ fail: 'auth-required' })
        expect(calls('token')).toHaveLength(1)
    })

    test('without the route it sends nothing at all and marks the failure as a retry', async () => {
        signedIn()
        box.runner = true
        box.route = false
        const before = snapshot()
        expect(await source().current(live())).toEqual({ fail: 'auth-required', retry: true })
        expect(server.calls).toEqual([])
        expect(as.calls).toEqual([])
        expect(snapshot()).toBe(before)
    })
})

describe('P3 a slot that changed during the request is not touched', () => {
    test.each([
        ['a newer token', () => tokenAnswer()],
        ['a dead answer', () => json({ error: 'x', code: 'mcp-oauth-dead' }, 409)],
    ])('%s', async (_name, answer) => {
        signedIn()
        server.handler = () => {
            slot().key = 'ELSEWHERE'
            return answer()
        }
        await source().current(live())
        expect(slot().key).toBe('ELSEWHERE')
    })

    test('the same holds for a copy', async () => {
        signedIn()
        server.handler = () => {
            slot().key = 'ELSEWHERE'
            return json({ entries: [{ id: ID, refresh: 'REFRESH-9' }] })
        }
        await copyNodeTokens(1_000, true)
        expect(slot().key).toBe('ELSEWHERE')
    })
})

describe('P4 a failed attempt signs nobody out', () => {
    test.each([
        ['502', () => json({ error: 'x', code: 'mcp-oauth-unavailable' }, 502)],
        ['404', () => new Response('nope', { status: 404 })],
        ['500', () => json({ error: 'x', code: 'mcp-oauth-io' }, 500)],
        ['a network error', () => { throw new TypeError('down') }],
        ['an answer without a token', () => json({ minted: true })],
    ])('%s keeps the slot and marks the failure as a retry', async (_name, answer) => {
        signedIn()
        server.handler = answer
        expect(await source().current(live())).toEqual({ fail: 'auth-required', retry: true })
        expect(slot().key).toBe('REFRESH-1')
    })

    test('a refused client keeps the slot and is not a retry', async () => {
        signedIn()
        server.handler = () => json({ error: 'x', code: 'mcp-oauth-refused' }, 409)
        expect(await source().current(live())).toEqual({ fail: 'auth-required' })
        expect(slot().key).toBe('REFRESH-1')
    })

    test('a dead answer clears the refused value and is not a retry', async () => {
        signedIn()
        server.handler = () => json({ error: 'x', code: 'mcp-oauth-dead' }, 409)
        expect(await source().current(live())).toEqual({ fail: 'auth-required' })
        expect(slot().key).toBe('')
    })
})

describe('P5 one renewal per token', () => {
    test('a token the server just minted and rejected before it worked is not renewed again', async () => {
        signedIn()
        const bearer = source()
        expect(await bearer.current(live())).toEqual({ token: 'AT-1' })
        expect(await bearer.renew('AT-1', live())).toEqual({ fail: 'auth-required' })
        expect(calls('token')).toHaveLength(1)
    })

    test('a token from the server cache, rejected, is renewed once with the rejected token named', async () => {
        signedIn()
        server.handler = () => tokenAnswer({ minted: false })
        const bearer = source()
        expect(await bearer.current(live())).toEqual({ token: 'AT-1' })
        server.handler = () => tokenAnswer({ token: 'AT-2' })
        expect(await bearer.renew('AT-1', live())).toEqual({ token: 'AT-2' })
        expect(calls('token')).toHaveLength(2)
        expect(calls('token')[1].body.stale).toBe('AT-1')
    })
})

describe('P7 the server copy ends with the sign-in it belongs to', () => {
    const forgets = () => calls('forget').map((call) => call.body)

    beforeEach(() => {
        server.handler = () => json({ ok: true })
    })

    test('sign-out sends forget without keepAt', async () => {
        signedIn()
        expect(signOutServer(ID).ok).toBe(true)
        await settle()
        expect(forgets()).toEqual([{ id: ID }])
    })

    test('removal sends forget without keepAt', async () => {
        signedIn()
        expect((await removeServerRecord(records()[0], async () => true)).ok).toBe(true)
        await settle()
        expect(forgets()).toEqual([{ id: ID }])
    })

    test('a changed address sends forget without keepAt', async () => {
        signedIn()
        expect(writeServerRecord(ID, { url: 'https://moved.invalid/mcp' }, 'user-edit', { newRev: () => 'b'.repeat(32) }).ok).toBe(true)
        await settle()
        expect(forgets()).toEqual([{ id: ID }])
    })

    test('a replaced key of a signed-in server keeps the live sign-in', async () => {
        signedIn(undefined, ID, true)
        expect(writeServerRecord(ID, { secretValues: { user: 'NEW-VALUE' } }, 'user-edit', { newRev: () => 'b'.repeat(32) }).ok).toBe(true)
        await settle()
        expect(forgets()).toEqual([{ id: ID, keepAt: 5 }])
    })

    test('a completed sign-in sends keepAt and signIn', async () => {
        signedIn()
        const stamp = ownerStamp(ID)
        const outcome = completeSignIn(ID, { ...stamp, httpUrl: URL_CANARY, binding: BINDING }, {
            binding: { ...BINDING, at: 9 },
            values: { refresh: 'REFRESH-NEW', clientSecret: '' },
            accessToken: 'AT-NEW',
        })
        expect(outcome).toEqual({ ok: true })
        await settle()
        expect(forgets()).toEqual([{ id: ID, keepAt: 9, signIn: true }])
    })

    test('a workspace switch sends none', async () => {
        signedIn()
        invalidateServerClients(ID, { workspaceId: 'w' })
        await settle()
        expect(forgets()).toEqual([])
    })

    test.each([
        ['a Tauri page', () => { box.tauri = true }],
        ['the runner page', () => { box.runner = true }],
        ['a server without the route', () => { box.route = false }],
    ])('%s sends none', async (_name, arrange) => {
        signedIn()
        arrange()
        signOutServer(ID)
        await settle()
        expect(forgets()).toEqual([])
    })
})

describe('P8 copying the newest tokens', () => {
    const answer = (entries: unknown[]) => { server.handler = () => json({ entries }) }

    test('sends every sign-in, copies a newer token and asks for the sweep', async () => {
        signedIn()
        answer([{ id: ID, refresh: 'REFRESH-7' }])
        await copyNodeTokens(1_000, true)
        expect(server.calls).toEqual([{ route: 'sync', auth: 'PAGE-AUTH', body: { entries: [{ ...ITEM, refresh: 'REFRESH-1' }], sweep: true } }])
        expect(slot().key).toBe('REFRESH-7')
    })

    test('a copy for an export never asks for the sweep', async () => {
        signedIn()
        answer([])
        await copyNodeTokens(1_000, false)
        expect(calls('sync')[0].body.sweep).toBe(false)
    })

    test('a dead answer clears the slot it named', async () => {
        signedIn()
        answer([{ id: ID, dead: true }])
        await copyNodeTokens(1_000, true)
        expect(slot().key).toBe('')
    })

    test('an empty slot is sent as empty and takes the live token', async () => {
        signedIn({ refresh: '', clientSecret: '' })
        answer([{ id: ID, refresh: 'REFRESH-8' }])
        await copyNodeTokens(1_000, true)
        expect((calls('sync')[0].body.entries as { refresh: string }[])[0].refresh).toBe('')
        expect(slot().key).toBe('REFRESH-8')
    })

    test('with a record that cannot be read, the others are sent without the sweep', async () => {
        signedIn()
        records().push({ v: 2, id: OTHER_ID } as unknown as McpServerRecord)
        answer([])
        await copyNodeTokens(1_000, true)
        expect(calls('sync')[0].body).toEqual({ entries: [{ ...ITEM, refresh: 'REFRESH-1' }], sweep: false })
    })

    test('two records sharing an id are skipped, so nothing is swept', async () => {
        signedIn()
        records().push($state.snapshot(records()[0]) as McpServerRecord)
        answer([])
        await copyNodeTokens(1_000, true)
        expect(calls('sync')[0].body).toEqual({ entries: [], sweep: false })
    })

    test('a signed-in record with a user header slot is not named and stops the sweep', async () => {
        signedIn(undefined, ID, true)
        answer([])
        await copyNodeTokens(1_000, true)
        expect(calls('sync')[0].body).toEqual({ entries: [], sweep: false })
    })

    test('a sealed value this page cannot read is not sent as an empty slot, and stops the sweep', async () => {
        signedIn()
        slot().key = ''
        slot().keyWrapped = 'SEALED-SYNTHETIC'
        answer([{ id: ID, refresh: 'REFRESH-7' }])
        await copyNodeTokens(1_000, true)
        expect(calls('sync')[0].body).toEqual({ entries: [], sweep: false })
        expect(slot().keyWrapped).toBe('SEALED-SYNTHETIC')
        expect(slot().key).toBe('')
    })

    test('no record at all still asks for the sweep', async () => {
        answer([])
        await copyNodeTokens(1_000, true)
        expect(calls('sync')[0].body).toEqual({ entries: [], sweep: true })
    })

    test.each([
        ['the runner page', () => { box.runner = true }],
        ['a read-only page', () => { box.readOnly = true }],
        ['a restore', () => { beginRestoreRun() }],
        ['a server without the route', () => { box.route = false }],
        ['a Tauri page', () => { box.tauri = true }],
    ])('%s sends nothing', async (_name, arrange) => {
        signedIn()
        arrange()
        await copyNodeTokens(1_000, true)
        expect(server.calls).toEqual([])
        expect(slot().key).toBe('REFRESH-1')
    })

    test('a failing or hanging request resolves and writes nothing', async () => {
        signedIn()
        server.handler = null
        await expect(copyNodeTokens(1_000, true)).resolves.toBeUndefined()
        server.handler = () => new Promise<Response>(() => { })
        await expect(copyNodeTokens(30, true)).resolves.toBeUndefined()
        expect(slot().key).toBe('REFRESH-1')
    })
})
