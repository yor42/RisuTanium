// @vitest-environment node
/**
 * MCP sign-ins shared through the Node server, end to end: the real token owner and record model on a Node-served page,
 * over HTTP to the real `server/node/server.cjs`, against the strict fake provider on 127.0.0.1 (each refresh token works
 * once). Every token is a synthetic string. For a scheduled run the same fake also answers as an MCP server, reached through
 * the real `/proxy-library` route.
 *
 * MOCKED: the platform flags (a Node page), `DBState` (a plain object), the runner-page check, and `nodeCaps` and
 * `nodeServerAuthHeader` (they read the real `/api/caps` of the fixture with its real auth). A pass says nothing about a
 * real provider or a real browser. This file imports no module that the change adds, so E1 and E2 run against the code before it.
 */
import { writable } from 'svelte/store'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../database.svelte'
import { startNodeServer, type NodeServerFixture } from './nodeServerFixture'
import { startFakeProvider, type FakeProvider, type ProviderAnswer, type ProviderHit } from './oauthFakeProvider'

const h = vi.hoisted(() => ({ active: null as null | { baseUrl: string, authHeader(): Promise<string> }, runner: false }))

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
        return { ok: true, libraryProxy: body.libraryProxy === 1, privateProxy: body.privateProxy === true, mcpTokens: body.mcpTokens === 1 }
    },
    nodeServerAuthHeader: async () => await h.active!.authHeader(),
}))
vi.mock('../../process/utility/schedules/runnerPage', () => ({ isRunnerPage: () => h.runner }))
vi.mock('../pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../tauriByteTransport', async (importOriginal) => ({
    ...await importOriginal<typeof import('../tauriByteTransport')>(),
    isAndroidTransport: () => false,
}))
vi.mock('../../skills/registry', () => ({ bundledFor: () => [] }))
// The run's imports reach dialog and page modules that need a browser; nothing here opens or renders one.
vi.mock('../../util', () => ({ sleep: async () => {} }))
vi.mock('../../alert', () => ({ alertInput: vi.fn(async () => ''), alertError: vi.fn(), alertConfirm: vi.fn(async () => false), waitUnreadNotice: vi.fn(async () => {}) }))
vi.mock('../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../../globalApi.svelte', () => ({
    fetchNative: vi.fn(),
    globalFetch: vi.fn(),
    openURL: vi.fn(),
    addFetchLog: vi.fn(),
    fetchLogRedactor: () => (_field: string, text: string) => text,
}))
vi.mock('../../network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => false) }))
vi.mock('../../network/mcpServerNetworkConsent', () => ({ hasServerLanConsent: vi.fn(async () => false) }))

import { DBState } from '../../stores.svelte'
import { resetVaultStoreForTest, type KeyCarrier } from '../../connections/keyVaultStore.svelte'
import { setNodeLibrarySourceForTests } from '../../network/untrustedFetch'
import { addServerRecord, writeServerRecord, type OAuthBinding } from '../../process/mcp/library/mcpServerModel.svelte'
import type { McpServerRecord } from '../../process/mcp/library/mcpServerRecord'
import { bearerFor, completeSignIn, copyNodeTokens, ownerStamp, resetOAuthStoreForTests } from '../../process/mcp/library/mcpOAuthStore'
import { defHash } from '../../process/mcp/library/mcpServerHash'
import { createLibraryTransport } from '../../process/mcp/libraryTransport'
import { MCPClient } from '../../process/mcp/mcplib'
import { createRunServices } from '../../process/utility/schedules/runServices'

const ID = '0b9c1d2e-3f40-4a51-8b62-73c84d95e6f7'
const REFRESH_SLOT = `mcp:${ID}:oauth-refresh`

let fixture: NodeServerFixture
let provider: FakeProvider
let at = 100

const records = (): McpServerRecord[] => DBState.db.utilityMcpServers as unknown as McpServerRecord[]

function refreshSlot(): KeyCarrier {
    const found = records().flatMap((record) => record.secrets ?? []).find((slot) => slot.id === REFRESH_SLOT)
    if (found === undefined) {
        throw new Error('the refresh slot is missing')
    }
    return found
}

/** A record signed in through the real writers, as the saved data of a page holds it. */
function savedData(url: string, tokenUrl: string): string {
    DBState.db = {} as unknown as Database
    expect(addServerRecord({ kind: 'http', name: 'Fake', url }, { newId: () => ID, newRev: () => 'a'.repeat(32), now: () => 1 }).ok).toBe(true)
    const binding: OAuthBinding = { url, clientId: 'client-1', tokenUrl, at: ++at }
    expect(writeServerRecord(ID, { oauth: binding, values: { refresh: 'REFRESH-1', clientSecret: '' } }, 'oauth-write', { now: () => 2 }).ok).toBe(true)
    return JSON.stringify(DBState.db)
}

/** A fresh page life over `saved`: nothing is held in memory. */
function openPage(saved: string): void {
    resetOAuthStoreForTests()
    resetVaultStoreForTest()
    DBState.db = JSON.parse(saved) as Database
}

const live = (): AbortSignal => new AbortController().signal

beforeAll(async () => {
    fixture = await startNodeServer()
}, 90_000)

afterAll(async () => {
    await fixture?.stop()
}, 60_000)

beforeEach(async () => {
    provider = await startFakeProvider()
    provider.issue('REFRESH-1')
    h.runner = false
    h.active = fixture
    const realFetch = globalThis.fetch
    // The page asks its own origin with a relative address.
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) => realFetch(String(input).startsWith('/') ? `${fixture.baseUrl}${input}` : input, init))
    vi.stubGlobal('document', new EventTarget())
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    setNodeLibrarySourceForTests({ origin: fixture.baseUrl, authHeader: () => fixture.authHeader(), fetch: async (url, init) => await globalThis.fetch(url, init) })
})

afterEach(async () => {
    setNodeLibrarySourceForTests()
    resetOAuthStoreForTests()
    resetVaultStoreForTest()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    await provider.stop()
})

describe('E2 two attended pages with the same saved token renew one after the other', { timeout: 40_000 }, () => {
    test('the second page keeps the sign-in and takes the newest token (MC-15854)', async () => {
        const url = `${provider.url}/mcp`
        const saved = savedData(url, provider.tokenUrl)

        openPage(saved)
        const first = bearerFor(ID, url)!
        expect(await first.current(live())).toEqual({ token: 'ACCESS-2' })
        await vi.waitFor(() => expect(refreshSlot().key).toBe('REFRESH-2'))

        // The second page never saw the first one's save.
        openPage(saved)
        const second = bearerFor(ID, url)!
        const outcome = await second.current(live())
        expect(outcome).toEqual({ token: 'ACCESS-2' })
        await vi.waitFor(() => expect(refreshSlot().key).toBe('REFRESH-2'))

        // It can go on renewing: the server spends the newest token.
        expect(await second.renew('ACCESS-2', live())).toEqual({ token: 'ACCESS-3' })
        await vi.waitFor(() => expect(refreshSlot().key).toBe('REFRESH-3'))
        expect(provider.hits.map((hit) => hit.form.refresh_token)).toEqual(['REFRESH-1', 'REFRESH-2'])
    })
})

/** The fake as an MCP server at `/mcp`, which takes any access token the fake issues and no other request without one. */
function mcpAnswer(hit: ProviderHit): ProviderAnswer | undefined {
    if (hit.url !== '/mcp') {
        return undefined
    }
    const json = { 'content-type': 'application/json' }
    if (!/^Bearer ACCESS-\d+$/.test(hit.headers.authorization ?? '')) {
        return { status: 401, headers: json, body: '{}' }
    }
    const message = JSON.parse(hit.body) as { id?: string | number, method?: string }
    if (message.id === undefined) {
        return { status: 202, body: '' }
    }
    const result = message.method === 'initialize'
        ? { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' } }
        : message.method === 'tools/list'
            ? { tools: [{ name: 'a_tool', description: 'does a thing', inputSchema: { type: 'object' } }] }
            : { content: [{ type: 'text', text: 'ok' }] }
    return { status: 200, headers: json, body: JSON.stringify({ jsonrpc: '2.0', id: message.id, result }) }
}

/** The data of a page that signed in to the fake, through the sign-in's own commit. */
function signedInData(url: string): string {
    DBState.db = {} as unknown as Database
    expect(addServerRecord({ kind: 'http', name: 'Fake', url }, { newId: () => ID, newRev: () => 'a'.repeat(32), now: () => 1 }).ok).toBe(true)
    const binding: OAuthBinding = { url, clientId: 'client-1', tokenUrl: provider.tokenUrl, at: ++at }
    expect(completeSignIn(ID, { ...ownerStamp(ID), httpUrl: url, binding: null }, {
        binding, values: { refresh: 'REFRESH-1', clientSecret: '' }, accessToken: 'ACCESS-1', expiresIn: 3600,
    })).toEqual({ ok: true })
    return JSON.stringify(DBState.db)
}

/** One runner page life: a fresh page over `saved` that runs once with the server picked. */
async function runOnce(saved: string): Promise<{ tools: string[], why: string | undefined, database: string }> {
    openPage(saved)
    h.runner = true
    const arm = { tools: true, files: false, services: [{ id: ID, hash: defHash(records()[0]) }] }
    const services = createRunServices(live())
    services.sync(arm)
    const tools = await services.open(async () => arm)
    if (tools.length > 0) {
        expect(await services.call(tools[0].mcpURL!, 'a_tool', {})).toEqual({ content: [{ type: 'text', text: 'ok' }] })
    }
    const why = services.report()!.servers[0].why
    services.close()
    h.runner = false
    return { tools: tools.map((tool) => tool.name), why, database: JSON.stringify(DBState.db) }
}

const renewed = (): Array<string | undefined> => provider.hits.filter((hit) => hit.url === '/token').map((hit) => hit.form.refresh_token)
/** Past the reuse margin of a one-second token. */
const expire = () => new Promise<void>((resolve) => setTimeout(resolve, 1_100))

describe('E1 a scheduled run uses the sign-in and renews it through the server', { timeout: 60_000 }, () => {
    test('two runner page lives over a copy of the save, then the signed-in page with its old data', async () => {
        const url = `${provider.url}/mcp`
        provider.override = mcpAnswer
        const saved = signedInData(url)
        provider.expiresIn = 1

        const first = await runOnce(saved)
        expect(first).toMatchObject({ tools: ['a_tool'], why: undefined })
        // The runner page writes nothing.
        expect(JSON.parse(first.database)).toEqual(JSON.parse(saved))
        await expire()
        expect(await runOnce(saved)).toMatchObject({ tools: ['a_tool'], why: undefined })
        const spent = renewed()
        expect(spent.length).toBeGreaterThanOrEqual(2)
        expect(new Set(spent).size).toBe(spent.length)

        await expire()
        openPage(saved)
        const transport = createLibraryTransport({ origin: provider.url, slots: [], allowPrivate: async () => false, bearer: bearerFor(ID, url)! })
        const client = new MCPClient(url, { send: transport.send, oauth: 'off' })
        await client.checkHandshake()
        const listed = await client.request('tools/list', {})
        expect(listed.rpc.result).toMatchObject({ tools: [{ name: 'a_tool' }] })
        transport.close()

        // The provider is strict: the slot holds the token of its last answer only if no used one was sent.
        const last = renewed().length
        await vi.waitFor(() => expect(refreshSlot().key).toBe(`REFRESH-${last + 1}`))
        expect(new Set(renewed()).size).toBe(last)
    })
})

describe('a saved token that is newer than the server\'s', { timeout: 60_000 }, () => {
    test.each([
        ['no cached access token', 1],
        ['a cached access token', 3600],
    ])('with %s on the server, the copy at load leaves it and the next use renews it once', async (_name, expiresIn) => {
        const url = `${provider.url}/mcp`
        provider.expiresIn = expiresIn
        openPage(savedData(url, provider.tokenUrl))
        expect(await bearerFor(ID, url)!.current(live())).toEqual({ token: 'ACCESS-2' })
        await vi.waitFor(() => expect(refreshSlot().key).toBe('REFRESH-2'))

        // Renewed away from this server, and brought back in the saved data.
        const away = await fetch(provider.tokenUrl, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: 'REFRESH-2' }),
        })
        expect(away.status).toBe(200)
        refreshSlot().key = 'REFRESH-3'
        const elsewhere = JSON.stringify(DBState.db)
        if (expiresIn === 1) {
            await expire()
        }

        openPage(elsewhere)
        await copyNodeTokens(10_000, false)
        expect(refreshSlot().key).toBe('REFRESH-3')

        expect(await bearerFor(ID, url)!.current(live())).toEqual({ token: 'ACCESS-4' })
        await vi.waitFor(() => expect(refreshSlot().key).toBe('REFRESH-4'))
        expect(renewed()).toEqual(['REFRESH-1', 'REFRESH-2', 'REFRESH-3'])
    })
})

describe('E3 the page copies what a run renewed', { timeout: 60_000 }, () => {
    test('the slot takes a token the provider accepts', async () => {
        provider.override = mcpAnswer
        const saved = signedInData(`${provider.url}/mcp`)
        expect(await runOnce(saved)).toMatchObject({ tools: ['a_tool'] })

        openPage(saved)
        await copyNodeTokens(10_000, false)
        const copied = refreshSlot().key
        expect(copied).not.toBe('REFRESH-1')

        const answer = await fetch(provider.tokenUrl, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: copied }),
        })
        expect(answer.status).toBe(200)
    })
})
