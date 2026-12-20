/**
 * The lore embedder's request-side key check against a vault-wrapped key (Android). A key wrapped at load is invisible to
 * the synchronous settings predicate, which only sees that a wrapped key exists; the lore embedder reads the value the
 * request would use and refuses before any fetch when it trims to empty.
 *
 * The vault is the real key store over a fake `src/ts/android/keyVault` (envelopes in the real v1 layout, as the restored
 * keys test) and the key is wrapped by the real `wrapPlainKeysAfterLoad`. A fake vault says nothing about the native
 * Keystore. Keys are synthetic. Mocked: the transport (`globalFetch`), the database, the local model runtime and storage.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    db: { hypaModel: 'openai3small' as string, connections: [] as Array<Record<string, unknown>> },
    fetch: vi.fn(),
}))

const fake = vi.hoisted(() => {
    let n = 0
    const enc = (plain: string): string => {
        n += 1
        return Buffer.concat([Buffer.from([1]), Buffer.alloc(8, n), Buffer.alloc(12, 7), Buffer.from(plain, 'utf8'), Buffer.alloc(16, 9)]).toString('base64')
    }
    const dec = (envelope: string): string => {
        const body = Buffer.from(envelope, 'base64')
        return body.subarray(21, body.length - 16).toString('utf8')
    }
    return {
        wrapKey: vi.fn(async (plain: string) => ({ ok: true as const, value: enc(plain) })),
        unwrapKey: vi.fn(async (envelope: string) => ({ ok: true as const, value: dec(envelope) })),
        watchdogFired: () => false,
    }
})

vi.mock('src/ts/android/keyVault', () => ({ wrapKey: fake.wrapKey, unwrapKey: fake.unwrapKey, watchdogFired: fake.watchdogFired }))
vi.mock('src/ts/platform', () => ({ isMobile: false, isTauri: false, isNodeServer: false }))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => h.db }))
vi.mock('src/ts/globalApi.svelte', () => ({ globalFetch: (...a: unknown[]) => h.fetch(...a) }))
vi.mock('src/ts/secretRef', () => ({ resolveSecret: async (s: string) => s, resolveSecretForProxy: async (s: string) => s }))
vi.mock('src/ts/util', () => ({ appendLastPath: (a: string, b: string) => `${a}/${b}` }))
vi.mock('src/ts/storage/saveYield', () => ({ yieldByMessage: async () => {} }))
vi.mock('../../transformers', () => ({ runEmbedding: async () => { throw new Error('no local model in tests') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) }) } }))

import { installVaultHost, resetVaultStoreForTest, wrapPlainKeysAfterLoad } from 'src/ts/connections/keyVaultStore.svelte'
import type { Connection } from 'src/ts/connections/connections'
import { slotHasKey } from 'src/ts/process/request/secretKey'
import { loreEmbedder, resetDenseEmbedderForTests } from '../denseEmbedder'

type Provider = 'memory_openai' | 'voyage'

async function wrapped(connections: Array<{ provider: Provider, key: string }>): Promise<void> {
    h.db.connections = connections.map((c, i) => ({ id: `conn-${i}`, name: c.provider, provider: c.provider, key: c.key }))
    const list = h.db.connections as unknown as Connection[]
    installVaultHost({
        platform: 'vault',
        findConnection: (id) => list.find((conn) => conn.id === id),
        listConnections: () => list,
        requestSaveNow: () => {},
        markBootWrite: () => {},
        isReadOnlyPage: () => false,
        notify: { keepPlain: () => {}, wrapped: () => {}, reentry: () => {} },
        messages: { keyUnavailable: () => 'unavailable-text' },
    })
    await wrapPlainKeysAfterLoad(() => false)
}

beforeEach(() => {
    resetVaultStoreForTest()
    resetDenseEmbedderForTests()
    h.fetch.mockReset()
    h.fetch.mockImplementation(async () => ({ ok: true, data: { data: [{ embedding: [1, 0], data: [{ embedding: [1, 0] }] }] } }))
    h.db.hypaModel = 'openai3small'
})

describe('T26 a vault-wrapped blank key sends nothing', () => {
    test('regression reproducer (T26a): a whitespace-only OpenAI key wrapped at load passes the settings predicate, and the query and the fill both reject before any fetch', async () => {
        await wrapped([{ provider: 'memory_openai', key: '   ' }])
        const conn = (h.db.connections as unknown as Connection[])[0]
        expect(conn.key).toBe('')
        expect(typeof conn.keyWrapped).toBe('string')
        expect(slotHasKey(h.db as never, 'supaMemoryKey')).toBe(true)
        const gate = loreEmbedder(true)
        expect(gate.embedder).not.toBeNull()
        await expect(gate.embedder!.embedQuery('q')).rejects.toThrow('No API key is set for the embedding model')
        await expect(gate.embedder!.embedDocuments(['d'])).rejects.toThrow('No API key is set for the embedding model')
        expect(h.fetch).not.toHaveBeenCalled()
    })

    test('guard (T26b, passes on the base too: the Voyage provider throws first): a whitespace-only Voyage key wrapped at load rejects both calls with no fetch', async () => {
        h.db.hypaModel = 'voyageContext3'
        await wrapped([{ provider: 'voyage', key: '   ' }])
        expect(slotHasKey(h.db as never, 'voyageApiKey')).toBe(true)
        const gate = loreEmbedder(true)
        expect(gate.embedder).not.toBeNull()
        await expect(gate.embedder!.embedQuery('q')).rejects.toThrow()
        await expect(gate.embedder!.embedDocuments(['d'])).rejects.toThrow()
        expect(h.fetch).not.toHaveBeenCalled()
    })

    test('guard (T26c): a wrapped real key reaches the provider once per call, for OpenAI and for Voyage with no memory key', async () => {
        await wrapped([{ provider: 'memory_openai', key: 'SYN-oai' }])
        await expect(loreEmbedder(true).embedder!.embedQuery('q')).resolves.toBeInstanceOf(Float32Array)
        expect(h.fetch).toHaveBeenCalledTimes(1)
        resetVaultStoreForTest()
        resetDenseEmbedderForTests()
        h.fetch.mockClear()
        h.db.hypaModel = 'voyageContext3'
        await wrapped([{ provider: 'voyage', key: 'SYN-voy' }])
        await expect(loreEmbedder(true).embedder!.embedQuery('q')).resolves.toBeInstanceOf(Float32Array)
        expect(h.fetch).toHaveBeenCalledTimes(1)
    })
})
