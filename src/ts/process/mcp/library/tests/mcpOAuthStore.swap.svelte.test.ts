/**
 * R3b: the record list is swapped in the page for one that has the same server URL and a different binding while a refresh
 * is pending. This file has its own module graph (the restore-fixture pattern hoists a `restoreInProgress` mock that must not
 * reach the restore cases of mcpOAuthStore.svelte.test.ts); here the restore module is the real one and no run is opened,
 * so only the field-by-field binding check (`at` included) can refuse the settle.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'

vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
    } as typeof import('../../../../stores.svelte')
})

vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../../network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => false) }))
vi.mock('../../../../network/mcpServerNetworkConsent', () => ({ hasServerLanConsent: vi.fn(async () => false) }))
vi.mock('src/ts/android/keyVault', () => ({
    wrapKey: vi.fn((plain: string) => Promise.resolve({ ok: true as const, value: Buffer.from('ENV:' + Buffer.from(plain).toString('hex')).toString('base64') })),
    unwrapKey: vi.fn((envelope: string) => Promise.resolve({
        ok: true as const,
        value: Buffer.from(Buffer.from(envelope, 'base64').toString().slice(4), 'hex').toString(),
    })),
    watchdogFired: () => false,
}))

const as = vi.hoisted(() => ({
    posts: 0,
    handler: null as null | (() => Response | Promise<Response>),
}))

vi.mock('../../libraryTransport', async (importOriginal) => {
    const original = await importOriginal<typeof import('../../libraryTransport')>()
    return {
        ...original,
        createOAuthEgress: (entryId: string) => original.createOAuthEgress(entryId, {
            isTauri: true,
            fetch: (async () => {
                as.posts++
                return await (as.handler ?? (() => { throw new Error('no authorization server') }))()
            }) as unknown as NonNullable<Parameters<typeof original.createOAuthEgress>[1]>['fetch'],
        }),
    }
})

import { DBState } from '../../../../stores.svelte'
import { resetRestoreInProgressForTests } from '../../../../drive/restoreInProgress'
import { connectionKey, resetVaultStoreForTest } from '../../../../connections/keyVaultStore.svelte'
import { addServerRecord, writeServerRecord, type OAuthBinding } from '../mcpServerModel.svelte'
import type { McpServerRecord } from '../mcpServerRecord'
import { bearerFor, resetOAuthStoreForTests } from '../mcpOAuthStore'
import { URL_CANARY, WRITER_SHAPED_ID } from './mcpServerFixtures'

const ID = WRITER_SHAPED_ID
const BINDING: OAuthBinding = { url: URL_CANARY, clientId: 'client-1', tokenUrl: 'https://auth.invalid/token', at: 5 }

const records = (): McpServerRecord[] => DBState.db.utilityMcpServers as unknown as McpServerRecord[]

beforeEach(() => {
    resetVaultStoreForTest()
    resetRestoreInProgressForTests()
    resetOAuthStoreForTests()
    as.posts = 0
    DBState.db = {} as unknown as Database
})

afterEach(() => {
    resetOAuthStoreForTests()
    resetVaultStoreForTest()
})

describe('R3b an in-page swap to a record with another binding time', () => {
    test('the pending refresh result is discarded: no rotation write, no cached token, the next call refreshes', async () => {
        expect(addServerRecord({ kind: 'http', name: 'Docs server', url: URL_CANARY }, { newId: () => ID, newRev: () => 'a'.repeat(32), now: () => 1 }).ok).toBe(true)
        expect(writeServerRecord(ID, { oauth: BINDING, values: { refresh: 'REFRESH-1', clientSecret: 'SECRET-1' } }, 'oauth-write').ok).toBe(true)
        let release = () => {}
        const gate = new Promise<void>((resolve) => { release = resolve })
        let issued = 0
        as.handler = async () => {
            await gate
            return new Response(JSON.stringify({ access_token: `AT-${++issued}`, token_type: 'Bearer', refresh_token: 'REFRESH-2' }), {
                status: 200, headers: { 'Content-Type': 'application/json' },
            })
        }
        const source = bearerFor(ID, URL_CANARY)
        if (source === null) {
            throw new Error('no source')
        }
        const pending = source.current(new AbortController().signal)
        await vi.waitFor(() => expect(as.posts).toBe(1))

        // Labelled hand edit: the list is replaced by a clone with the same URL and client and a different `at`, with no
        // invalidation and no restore run, the way only a test fixture can swap a record.
        const swapped = JSON.parse(JSON.stringify($state.snapshot(DBState.db.utilityMcpServers))) as McpServerRecord[]
        swapped[0].oauth = { ...BINDING, at: 6 }
        DBState.db.utilityMcpServers = swapped as unknown as Database['utilityMcpServers']

        release()
        expect(await pending).toEqual({ fail: 'auth-required' })
        const slot = records()[0].secrets?.find(candidate => candidate.use === 'oauth-refresh')
        expect(slot).toBeDefined()
        expect(await connectionKey(slot as NonNullable<typeof slot>)).toBe('REFRESH-1')
    })
})
