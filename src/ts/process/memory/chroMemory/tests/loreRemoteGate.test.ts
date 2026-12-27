/**
 * The hosted lore embedder end to end: the real settings gate (`loreEmbedder`), the real `HypaProcesser` over a mocked
 * transport (`globalFetch`), the real recall step, the real fill and the real vector cache over an in-memory byte store.
 * What it shows is which sends reach the provider and which never do; it says nothing about a provider's real answers.
 * Keys are synthetic. The fill resolver is the production one: it re-checks the owner's switches before every batch.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { get } from 'svelte/store'

const h = vi.hoisted(() => ({
    db: {
        hypaModel: 'openai3small' as string,
        hypaCustomSettings: undefined as undefined | { url?: string, key?: string, model?: string },
        useExperimental: true,
        characters: [{ chaId: 'owner', lorePlus: true }] as Array<{ chaId: string, lorePlus: boolean }>,
        connections: [] as Array<Record<string, unknown>>,
        ltmSettings: undefined as unknown,
    },
    fetch: vi.fn(),
    /** When set, the key seam answers this instead of the stored value. */
    seam: null as string | null,
}))

vi.mock('src/ts/platform', () => ({ isMobile: false, isTauri: false, isNodeServer: false }))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => h.db }))
vi.mock('src/ts/globalApi.svelte', () => ({ globalFetch: (...a: unknown[]) => h.fetch(...a), readImage: vi.fn() }))
vi.mock('src/ts/secretRef', async (importOriginal) => ({ ...await importOriginal<typeof import('src/ts/secretRef')>(), resolveSecret: async (s: string) => s }))
vi.mock('src/ts/connections/serviceKeys', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/connections/serviceKeys')>()
    return {
        ...actual,
        serviceKey: vi.fn(async (...args: Parameters<typeof actual.serviceKey>) => h.seam ?? await actual.serviceKey(...args)),
    }
})
vi.mock('src/ts/storage/saveYield', () => ({ yieldByMessage: async () => {} }))
vi.mock('../../transformers', () => ({ runEmbedding: async () => { throw new Error('no local model in tests') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) }) } }))
// util.ts and cbs.ts pull the app's reactive modules in; these start effects at import that need a running app.
vi.mock('src/ts/parser/parser.svelte', () => ({ risuChatParser: (text: string) => text }))
vi.mock('src/ts/process/modules', () => ({ moduleUpdate: () => {}, getModules: () => [] }))

import { setServiceKey } from 'src/ts/connections/serviceKeys'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { injectAppStore } from 'src/ts/storage/store/appStore'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { pickHashRand } from 'src/ts/util'
import { resetInFlightForTest } from '../../../inFlightWork'
import { DENSE_IDLE_MS, currentDensePause, resetDensePauseForTests } from '../dense'
import { loreEmbedder, resetDenseEmbedderForTests } from '../denseEmbedder'
import { loreFloorOf } from '../loreDense'
import { customLoreFloorOf } from '../settings'
import { createLoreIndexStore } from '../loreIndex'
import { createLoreRecallStep, type LoreRecallEntry, type LoreRecallView } from '../loreRecall'
import { loreFillOwnerOn } from '../loreSettingsGate'
import { LORE_VECTORS_PREFIX, createLoreVectorCache } from '../loreVectors'
import { createLoreVectorFill, type LoreVectorFill } from '../loreVectorFill'
import { rawHash } from '../records'
import { chroLoreTrace } from '../traceStore'
import { conceptVector } from './denseFixtures'

const TARGET = 'hound kennel canine pack'
const QUERY = 'puppy'
const entries: LoreRecallEntry[] = [
    { key: 'hound', content: TARGET, id: 'hound', mode: 'normal' },
    ...Array.from({ length: 10 }, (_, i): LoreRecallEntry => ({ key: `filler${i}`, content: `filler number ${i} market weather harvest road`, id: `f${i}`, mode: 'normal' })),
]

let mem: MemoryByteStore
let fill: LoreVectorFill
let store: ReturnType<typeof createLoreIndexStore>
let view: LoreRecallView

function resetWorld(): void {
    const queue: Array<() => void> = []
    let clock = 0
    store = createLoreIndexStore({ hash: (c) => pickHashRand(5555, c), schedule: (run) => { queue.push(run) }, now: () => ++clock })
    view = {
        entries,
        characterCount: entries.length,
        chatCount: 0,
        moduleOwners: [],
        missed: new Map(entries.map((e, i) => [i, { body: e.content, decorators: [] as readonly string[] }])),
        cutForBudget: false,
        loreToken: 100000,
        unusedTokens: 100000,
        limit: 100000,
        linkedIds: new Set<string>(),
        render: async (i) => ({ text: entries[i].content, tokens: entries[i].content.length }),
    }
    store.ensure('owner', view)
    while (queue.length) queue.shift()!()
    fill = createLoreVectorFill(createLoreVectorCache({ hidden: () => false }), {
        embedder: (ownerKey) => loreFillOwnerOn(h.db, ownerKey) ? loreEmbedder() : { embedder: null, reason: 'unavailable' },
    })
}

/** One send's recall step with the production resolvers: the gate for the query, the owner re-check for the fill. */
async function send(): Promise<void> {
    await createLoreRecallStep({
        mode: 'inject',
        settings: { loreRecallCap: 5000 },
        query: QUERY,
        ownerKey: 'owner',
        chatKey: 'owner:chat',
        deps: { store, hash: (c) => pickHashRand(5555, c), now: () => performance.now(), embedder: () => loreEmbedder(), vectors: fill, denseFloor: (modelKey) => loreFloorOf(modelKey, customLoreFloorOf(h.db.ltmSettings)) },
    }).run(view)
}

const idle = async (times = 1): Promise<void> => { await vi.advanceTimersByTimeAsync(times * (DENSE_IDLE_MS + 1000)) }
const loreKeys = (): string[] => [...mem.files.keys()].filter((k) => k.startsWith(LORE_VECTORS_PREFIX))
const dense = (): Record<string, unknown> => get(chroLoreTrace)!.dense as unknown as Record<string, unknown>
const folderOf = (model: string): string => `${LORE_VECTORS_PREFIX}${rawHash(model).replace(/:/g, '-')}/`

function useKey(slot: 'supaMemoryKey' | 'voyageApiKey', value: string | null): Promise<void> {
    h.db.connections = []
    return value === null ? Promise.resolve() : setServiceKey(h.db as unknown as Database, slot, value)
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    mem = createMemoryByteStore()
    injectAppStore(mem, 'tauri')
    setPageStorageMode({ kind: 'store2' })
    resetInFlightForTest()
    resetDensePauseForTests()
    resetDenseEmbedderForTests()
    chroLoreTrace.set(null)
    h.seam = null
    h.db.hypaModel = 'openai3small'
    h.db.hypaCustomSettings = undefined
    h.db.useExperimental = true
    h.db.ltmSettings = undefined
    h.db.characters = [{ chaId: 'owner', lorePlus: true }]
    h.db.connections = []
    h.fetch.mockReset()
    h.fetch.mockImplementation(async (_url: string, args: { body: { input: string | string[] } }) => {
        const inputs = Array.isArray(args.body.input) ? args.body.input : [args.body.input]
        return { ok: true, data: { data: inputs.map((t) => ({ embedding: Array.from(conceptVector(t)) })) } }
    })
    resetWorld()
})

afterEach(() => {
    fill.resetForTests()
    injectAppStore(null)
    resetPageStorageModeForTests()
    resetInFlightForTest()
    resetDensePauseForTests()
    vi.useRealTimers()
})

describe('T18 the hosted lore path end to end', () => {
    test('regression reproducer (T18a): a keyed hosted model embeds the entries at idle and the query on the next send, to the provider, under its own folder', async () => {
        await useKey('supaMemoryKey', 'SYN-oai')
        await send()
        await idle()
        const docCalls = h.fetch.mock.calls.filter((c) => (c[1] as { body: { input: unknown } }).body.input instanceof Array)
        expect(docCalls.length).toBeGreaterThan(0)
        for (const [url, args] of h.fetch.mock.calls as Array<[string, { body: { model: string, input: string[] }, headers: Record<string, string> }]>) {
            expect(url).toBe('https://api.openai.com/v1/embeddings')
            expect(args.body.model).toBe('text-embedding-3-small')
            expect(args.headers.Authorization).toBe('Bearer SYN-oai')
        }
        expect(loreKeys().length).toBeGreaterThan(0)
        for (const key of loreKeys()) expect(key.startsWith(folderOf('openai3small|||')), key).toBe(true)
        const before = h.fetch.mock.calls.length
        await send()
        expect(h.fetch.mock.calls.length).toBeGreaterThan(before)
        expect(dense()).toMatchObject({ state: 'ready' })
    })

    test('guard (T18b; on the base only the trace reason differs, remote-not-enabled): the custom model and an unknown model make no request and write no lore key; the trace says no floor', async () => {
        for (const model of ['custom', 'nonsense']) {
            resetDenseEmbedderForTests()
            chroLoreTrace.set(null)
            h.db.hypaModel = model
            h.db.hypaCustomSettings = { url: 'http://example.invalid/v1', model: 'm', key: 'SYN-custom' }
            await useKey('supaMemoryKey', 'SYN-oai')
            await send()
            await idle(4)
            await send()
            expect(h.fetch, model).not.toHaveBeenCalled()
            expect(loreKeys(), model).toEqual([])
            expect(dense(), model).toMatchObject({ state: 'off', reason: 'no-floor' })
        }
    })

    test('the custom model with a threshold sends to its own server only, with no key, and places by the threshold; the trace holds the best score', async () => {
        h.db.hypaModel = 'custom'
        h.db.hypaCustomSettings = { url: 'http://example.invalid/v1', model: 'm' }
        h.db.ltmSettings = { customLoreFloor: 0.5 }
        await send()
        await idle()
        await send()
        expect(h.fetch.mock.calls.length).toBeGreaterThan(1)
        for (const [url, args] of h.fetch.mock.calls as Array<[string, { headers: Record<string, string> }]>) {
            expect(url).toBe('http://example.invalid/v1/embeddings')
            expect(args.headers.Authorization).toBeUndefined()
        }
        for (const key of loreKeys()) expect(key.startsWith(folderOf('custom|http://example.invalid/v1|m|')), key).toBe(true)
        const status = dense() as { state: string, floor: number, denseOnly: number, customBest: number }
        expect(status).toMatchObject({ state: 'ready', floor: 0.5, denseOnly: 1 })
        expect(status.customBest).toBeGreaterThan(0.5)

        // A threshold above the best score lets nothing in by meaning, and the score still shows.
        h.db.ltmSettings = { customLoreFloor: 1 }
        const best = status.customBest
        await send()
        if (best < 1) expect(dense()).toMatchObject({ floor: 1, denseOnly: 0, customBest: best })
    })

    test('guard (T18c; on the base only the trace reason differs, remote-not-enabled, so the mutants prove it): a hosted model with an absent, cleared or blank key makes no request, sets no pause and writes no lore key; the trace says no key', async () => {
        for (const [model, slot] of [['openai3small', 'supaMemoryKey'], ['voyageContext3', 'voyageApiKey']] as const) {
            for (const variant of [null, '', '   ']) {
                resetDenseEmbedderForTests()
                resetDensePauseForTests()
                chroLoreTrace.set(null)
                h.db.hypaModel = model
                await useKey(slot, variant)
                await send()
                await idle(4)
                await send()
                const label = `${model} key=${JSON.stringify(variant)}`
                expect(h.fetch, label).not.toHaveBeenCalled()
                expect(currentDensePause(), label).toBeNull()
                expect(loreKeys(), label).toEqual([])
                expect(dense(), label).toMatchObject({ state: 'off', reason: 'no-key' })
            }
        }
    })

    test('guard (T26d; on the base the switch refuses first, so the mutants prove it): a key the settings see but the request reads as blank makes no request; dense pauses as an auth failure', async () => {
        await useKey('supaMemoryKey', 'SYN-oai')
        h.seam = '   '
        await send()
        await idle(4)
        expect(h.fetch).not.toHaveBeenCalled()
        expect(loreKeys()).toEqual([])
        expect(currentDensePause()?.reason).toBe('auth')
        await send()
        expect(h.fetch).not.toHaveBeenCalled()
        expect(dense()).toMatchObject({ state: 'paused' })
    })
})
