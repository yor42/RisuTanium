// @vitest-environment node
/**
 * MCP sign-ins shared through the Node server, end to end: the real token owner and record model on a Node-served page,
 * over HTTP to the real `server/node/server.cjs`, against the strict fake provider on 127.0.0.1 (each refresh token works
 * once). Every token is a synthetic string.
 *
 * MOCKED: the platform flags (a Node page), `DBState` (a plain object), the runner-page check, and `nodeCaps` and
 * `nodeServerAuthHeader` (they read the real `/api/caps` of the fixture with its real auth). A pass says nothing about a
 * real provider or a real browser. This file imports no module that the change adds, so it runs against the code before it.
 */
import { writable } from 'svelte/store'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../database.svelte'
import { startNodeServer, type NodeServerFixture } from './nodeServerFixture'
import { startFakeProvider, type FakeProvider } from './oauthFakeProvider'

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
vi.mock('../tauriByteTransport', () => ({ isAndroidTransport: () => false }))
vi.mock('../../skills/registry', () => ({ bundledFor: () => [] }))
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
import { bearerFor, resetOAuthStoreForTests } from '../../process/mcp/library/mcpOAuthStore'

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
