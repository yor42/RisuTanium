import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    mobile: false,
    db: { hypaModel: 'openai3small', hypaCustomSettings: undefined as undefined | { url?: string, key?: string, model?: string }, supaMemoryKey: '', voyageApiKey: '', connections: [{ id: 'conn-1', name: 'Memory (OpenAI)', provider: 'memory_openai', key: 'k' }, { id: 'conn-2', name: 'Voyage AI', provider: 'voyage', key: 'vk' }] },
    fetch: vi.fn(),
    forage: { getItem: vi.fn(), setItem: vi.fn() },
}))

vi.mock('src/ts/platform', () => ({
    get isMobile() {
        return h.mobile
    },
}))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => h.db }))
vi.mock('src/ts/globalApi.svelte', () => ({ globalFetch: (...a: unknown[]) => h.fetch(...a) }))
vi.mock('src/ts/secretRef', () => ({ resolveSecret: async (s: string) => s, resolveSecretForProxy: async (s: string) => s }))
vi.mock('src/ts/util', () => ({ appendLastPath: (a: string, b: string) => `${a}/${b}` }))
vi.mock('src/ts/storage/saveYield', () => ({ yieldByMessage: async () => {} }))
// A Voyage document wave counts through the tokenizer; the vocabulary asset is not served under vitest.
vi.mock('src/ts/tokenizerInstance', () => ({ countVoyageTokens: async (text: string) => text.length }))
vi.mock('../../transformers', () => ({ runEmbedding: async () => { throw new Error('no local model in tests') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => h.forage } }))

import { inFlightKinds, resetInFlightForTest } from '../../../inFlightWork'
import { HypaProcesser } from '../../hypamemory'
import { rawHash } from '../records'
import { chroMemoryEmbedder, isEnglishOnlyHypaModel, isLocalHypaModel, LORE_REMOTE_DENSE, LoreKeyMissingError, loreEmbedder, resetDenseEmbedderForTests, type DenseProcessor } from '../denseEmbedder'
import { LORE_DENSE_FLOORS, LORE_REMOTE_DOC_CHARS } from '../loreDense'
import { setLocalModelsOnPhoneAllowed } from '../localModelsOnPhone.svelte'

beforeEach(() => {
    resetDenseEmbedderForTests()
    resetInFlightForTest()
    h.mobile = false
    h.db.hypaModel = 'openai3small'
    h.db.hypaCustomSettings = undefined
    h.db.connections = [{ id: 'conn-1', name: 'Memory (OpenAI)', provider: 'memory_openai', key: 'SYN-oai' }, { id: 'conn-2', name: 'Voyage AI', provider: 'voyage', key: 'SYN-voy' }]
    h.fetch.mockReset()
    h.fetch.mockImplementation(async () => {
        throw new Error('no network in tests')
    })
    h.forage.getItem.mockReset()
    h.forage.setItem.mockReset()
})
afterEach(() => {
    vi.useRealTimers()
})

function fakeProcessor() {
    const proc = {
        getEmbeds: vi.fn(async (_i: string | string[], _t?: 'query' | 'document') => [[1, 2, 3]]),
        embedDocuments: vi.fn(async (texts: string[]) => texts.map(() => new Float32Array([1, 0]))),
        addText: vi.fn(),
        testText: vi.fn(),
    }
    return proc
}

describe('G-adapter the production adapter', () => {
    test('guard: query goes through getEmbeds as a query, documents through embedDocuments, as Float32Array; addText, testText and forage are never reached', async () => {
        const proc = fakeProcessor()
        const { embedder, reason } = chroMemoryEmbedder(() => proc as unknown as DenseProcessor)
        expect(reason).toBeNull()
        const q = await embedder!.embedQuery('hello')
        expect(q).toBeInstanceOf(Float32Array)
        expect(Array.from(q)).toEqual([1, 2, 3])
        expect(proc.getEmbeds).toHaveBeenCalledWith('hello', 'query')
        const docs = await embedder!.embedDocuments(['a', 'b'])
        expect(docs).toHaveLength(2)
        expect(docs[0]).toBeInstanceOf(Float32Array)
        expect(proc.embedDocuments).toHaveBeenCalledWith(['a', 'b'])
        expect(proc.addText).not.toHaveBeenCalled()
        expect(proc.testText).not.toHaveBeenCalled()
        expect(h.forage.setItem).not.toHaveBeenCalled()
        expect(h.fetch).not.toHaveBeenCalled()
    })

    test('guard: a local model on a phone is refused, and a remote one is allowed there', () => {
        h.mobile = true
        h.db.hypaModel = 'multiE5Small'
        expect(chroMemoryEmbedder(() => fakeProcessor() as unknown as DenseProcessor)).toEqual({ embedder: null, reason: 'local-model-on-phone' })
        h.db.hypaModel = 'openai3small'
        expect(chroMemoryEmbedder(() => fakeProcessor() as unknown as DenseProcessor).embedder).not.toBeNull()
    })

    test('a local model on a phone is used by ChroMemory and by lore once the user allows it there', () => {
        h.mobile = true
        h.db.hypaModel = 'multiE5Small'
        const make = () => fakeProcessor() as unknown as DenseProcessor
        try {
            setLocalModelsOnPhoneAllowed(true)
            expect(chroMemoryEmbedder(make).embedder).not.toBeNull()
            expect(loreEmbedder(false, make).embedder).not.toBeNull()
        } finally {
            setLocalModelsOnPhoneAllowed(false)
        }
        expect(chroMemoryEmbedder(make).reason).toBe('local-model-on-phone')
    })

    test('guard: a local model on a desktop is allowed', () => {
        h.db.hypaModel = 'multiE5Small'
        expect(chroMemoryEmbedder(() => fakeProcessor() as unknown as DenseProcessor).embedder).not.toBeNull()
    })

    test('guard: the model key varies with the model, the custom model and URL, and one processor is built per key', () => {
        const make = vi.fn(() => fakeProcessor() as unknown as DenseProcessor)
        const key = () => chroMemoryEmbedder(make).embedder!.modelKey
        const a = key()
        expect(key()).toBe(a)
        expect(make).toHaveBeenCalledTimes(1)
        h.db.hypaModel = 'custom'
        h.db.hypaCustomSettings = { url: 'http://x/v1', model: 'm1' }
        const c1 = key()
        h.db.hypaCustomSettings = { url: 'http://x/v1', model: 'm2' }
        const c2 = key()
        h.db.hypaCustomSettings = { url: 'http://y/v1', model: 'm2' }
        const c3 = key()
        expect(new Set([a, c1, c2, c3]).size).toBe(4)
        h.db.hypaModel = 'multiE5Small'
        expect(key()).toContain('|r1')
    })

    test('guard: the model key and the head model derived from it are pinned for fixed settings (persisted vectors are keyed by them)', () => {
        const make = () => fakeProcessor() as unknown as DenseProcessor
        const key = () => chroMemoryEmbedder(make).embedder!.modelKey
        h.db.hypaModel = 'openai3small'
        const plain = key()
        h.db.hypaModel = 'custom'
        h.db.hypaCustomSettings = { url: ' http://x/v1 ', model: ' m1 ' }
        const custom = key()
        h.db.hypaModel = 'multiE5Small'
        const local = key()
        expect({ plain, custom, local, headModel: [plain, custom, local].map((k) => rawHash(k)) }).toEqual({
            plain: 'openai3small|||',
            custom: 'custom|http://x/v1|m1|',
            local: 'multiE5Small||||r1:d',
            headModel: ['15:50ee0ae1:1b6601a4', '22:817c6de8:db1eaa5b', '20:d66ac81c:2951367c'],
        })
    })

    test('guard: voyageContext3 goes through the real HypaProcesser: documents as single-chunk groups, the query as a query', async () => {
        h.db.hypaModel = 'voyageContext3'
        const bodies: Array<{ inputs: string[][], input_type?: string }> = []
        h.fetch.mockImplementation(async (_url: string, args: { body: { inputs: string[][], input_type?: string } }) => {
            bodies.push(args.body)
            return { ok: true, data: { data: args.body.inputs.map((g) => ({ data: g.map(() => ({ embedding: [1, 0, 0] })) })) } }
        })
        const { embedder } = chroMemoryEmbedder()
        expect(embedder).not.toBeNull()
        const docs = await embedder!.embedDocuments(['one', 'two'])
        expect(docs).toHaveLength(2)
        const q = await embedder!.embedQuery('ask')
        expect(q).toBeInstanceOf(Float32Array)
        const docCall = bodies.find((b) => b.input_type === 'document')
        const queryCall = bodies.find((b) => b.input_type === 'query')
        expect(docCall?.inputs).toEqual([['one'], ['two']])
        expect(queryCall).toBeDefined()
        expect(h.forage.setItem).not.toHaveBeenCalled()
    })

    test('guard: the English-only list names the English-only models and no multilingual one', () => {
        for (const m of ['MiniLM', 'MiniLMGPU', 'bgeSmallEn', 'bgeSmallEnGPU', 'nomic', 'nomicGPU']) expect(isEnglishOnlyHypaModel(m), m).toBe(true)
        for (const m of ['openai3small', 'multiE5Small', 'bgem3', 'multiMiniLM', 'voyageContext3', undefined]) expect(isEnglishOnlyHypaModel(m), String(m)).toBe(false)
    })
})

// G2: guards for new behaviour (the exports are new, so these cannot pass on the base).
describe('G2 loreEmbedder gate (guard, new behaviour)', () => {
    test('regression reproducer (T1): LORE_REMOTE_DENSE ships true and isLocalHypaModel names the local ids only', () => {
        expect(LORE_REMOTE_DENSE).toBe(true)
        for (const m of ['MiniLM', 'MiniLMGPU', 'bgeSmallEn', 'nomic', 'multiMiniLM', 'multiE5Small', 'bgem3', 'bgeM3Ko', 'bgem3GPU']) expect(isLocalHypaModel(m), m).toBe(true)
        for (const m of ['openai3small', 'custom', 'voyageContext3', 'nonsense', '']) expect(isLocalHypaModel(m), m).toBe(false)
    })

    test('guard (T4): with the switch off a remote model gives remote-not-enabled and builds no processor and makes no call', () => {
        const make = vi.fn(() => fakeProcessor() as unknown as DenseProcessor)
        for (const model of ['openai3small', 'custom', 'voyageContext3', 'ada']) {
            h.db.hypaModel = model
            h.db.hypaCustomSettings = model === 'custom' ? { url: 'http://x/v1', model: 'm' } : undefined
            expect(loreEmbedder(false, make)).toEqual({ embedder: null, reason: 'remote-not-enabled' })
        }
        expect(make).not.toHaveBeenCalled()
        expect(h.fetch).not.toHaveBeenCalled()
    })

    test('regression reproducer (T2): by default a keyed hosted model gets an embedder on a desktop and on a phone, with one processor', () => {
        for (const mobile of [false, true]) {
            for (const model of ['ada', 'openai3small', 'openai3large', 'voyageContext3', 'voyageContext4']) {
                resetDenseEmbedderForTests()
                h.mobile = mobile
                h.db.hypaModel = model
                const make = vi.fn(() => fakeProcessor() as unknown as DenseProcessor)
                const r = loreEmbedder(undefined, make)
                expect(r.reason, model).toBeNull()
                expect(r.embedder?.modelKey, model).toBe(`${model}|||`)
                expect(make, model).toHaveBeenCalledTimes(1)
            }
        }
    })

    test('guard (T3a): by default custom and an unknown model give no embedder, build no processor and make no call', () => {
        const make = vi.fn(() => fakeProcessor() as unknown as DenseProcessor)
        for (const model of ['custom', 'nonsense']) {
            h.db.hypaModel = model
            h.db.hypaCustomSettings = model === 'custom' ? { url: 'http://x/v1', model: 'm' } : undefined
            expect(loreEmbedder(undefined, make).embedder, model).toBeNull()
        }
        expect(make).not.toHaveBeenCalled()
        expect(h.fetch).not.toHaveBeenCalled()
    })

    test('regression reproducer (T3b): with the switch on, custom and an unknown model are refused at the floor layer before any processor is built', () => {
        const make = vi.fn(() => fakeProcessor() as unknown as DenseProcessor)
        for (const model of ['custom', 'nonsense']) {
            h.db.hypaModel = model
            h.db.hypaCustomSettings = model === 'custom' ? { url: 'http://x/v1', model: 'm' } : undefined
            expect(loreEmbedder(true, make), model).toEqual({ embedder: null, reason: 'no-floor' })
        }
        expect(make).not.toHaveBeenCalled()
        expect(h.fetch).not.toHaveBeenCalled()
    })

    test('regression reproducer: a hosted model with no key, a cleared key or a blank key is refused with no-key before any processor is built', () => {
        const make = vi.fn(() => fakeProcessor() as unknown as DenseProcessor)
        for (const model of ['ada', 'openai3small', 'openai3large', 'voyageContext3', 'voyageContext4']) {
            for (const connections of [[], [{ id: 'c', name: 'x', provider: 'memory_openai', key: '' }, { id: 'v', name: 'y', provider: 'voyage', key: '' }], [{ id: 'c', name: 'x', provider: 'memory_openai', key: '   ' }, { id: 'v', name: 'y', provider: 'voyage', key: '   ' }]]) {
                h.db.hypaModel = model
                h.db.connections = connections
                expect(loreEmbedder(true, make), model).toEqual({ embedder: null, reason: 'no-key' })
            }
        }
        expect(make).not.toHaveBeenCalled()
        expect(h.fetch).not.toHaveBeenCalled()
    })

    test('guard: a key in the other slot does not count (OpenAI models read the memory key, Voyage reads the Voyage key)', () => {
        h.db.hypaModel = 'openai3small'
        h.db.connections = [{ id: 'v', name: 'y', provider: 'voyage', key: 'SYN-voy' }]
        expect(loreEmbedder(true, () => fakeProcessor() as unknown as DenseProcessor).reason).toBe('no-key')
        h.db.hypaModel = 'voyageContext3'
        h.db.connections = [{ id: 'c', name: 'x', provider: 'memory_openai', key: 'SYN-oai' }]
        expect(loreEmbedder(true, () => fakeProcessor() as unknown as DenseProcessor).reason).toBe('no-key')
    })

    test('loreEmbedder(true) delegates to chroMemoryEmbedder for a remote model', () => {
        h.db.hypaModel = 'openai3small'
        const make = vi.fn(() => fakeProcessor() as unknown as DenseProcessor)
        const r = loreEmbedder(true, make)
        expect(r.reason).toBeNull()
        expect(r.embedder?.modelKey).toBe('openai3small|||')
        expect(make).toHaveBeenCalledTimes(1)
    })

    test('a local model on a desktop delegates and on a phone is refused', () => {
        h.db.hypaModel = 'MiniLM'
        const make = vi.fn(() => fakeProcessor() as unknown as DenseProcessor)
        expect(loreEmbedder(false, make).embedder?.modelKey.startsWith('MiniLM|')).toBe(true)
        h.mobile = true
        expect(loreEmbedder(false, make)).toEqual({ embedder: null, reason: 'local-model-on-phone' })
    })
})

describe('T21 the hosted document cut and the request-side key check', () => {
    const astral = '\u{1F600}'

    test('new rule: a hosted lore document is cut to 2,000 whole code points, a 1,999-point text and the query are untouched', async () => {
        h.db.hypaModel = 'openai3small'
        const proc = fakeProcessor()
        const { embedder } = loreEmbedder(true, () => proc as unknown as DenseProcessor)
        const straddle = 'a'.repeat(LORE_REMOTE_DOC_CHARS - 1) + astral + 'b'
        const short = 'c'.repeat(LORE_REMOTE_DOC_CHARS - 1)
        const huge = 'd'.repeat(40_000)
        await embedder!.embedDocuments([straddle, short, huge])
        const sent = proc.embedDocuments.mock.calls[0][0]
        expect(Array.from(sent[0])).toHaveLength(LORE_REMOTE_DOC_CHARS)
        expect(sent[0].endsWith(astral)).toBe(true)
        expect(sent[1]).toBe(short)
        expect(Array.from(sent[2])).toHaveLength(LORE_REMOTE_DOC_CHARS)
        const query = 'q'.repeat(5000)
        await embedder!.embedQuery(query)
        expect(proc.getEmbeds).toHaveBeenCalledWith(query, 'query')
    })

    test('new rule: a local lore model embeds the whole document', async () => {
        h.db.hypaModel = 'MiniLM'
        const proc = fakeProcessor()
        const { embedder } = loreEmbedder(true, () => proc as unknown as DenseProcessor)
        const huge = 'e'.repeat(40_000)
        await embedder!.embedDocuments([huge])
        expect(proc.embedDocuments).toHaveBeenCalledWith([huge])
    })

    test('new rule (r1 E4): the ChroMemory chat embedder with a hosted model passes the text through uncut and does not refuse an empty key', async () => {
        h.db.hypaModel = 'openai3small'
        h.db.connections = []
        const proc = fakeProcessor()
        const { embedder } = chroMemoryEmbedder(() => proc as unknown as DenseProcessor)
        const huge = 'f'.repeat(40_000)
        await embedder!.embedDocuments([huge])
        expect(proc.embedDocuments).toHaveBeenCalledWith([huge])
    })

    test('the custom model with a threshold sends without a key, because its key is optional, and cuts long entries', async () => {
        const held = h.db as { ltmSettings?: unknown }
        held.ltmSettings = { customLoreFloor: 0.5 }
        try {
            h.db.hypaModel = 'custom'
            h.db.hypaCustomSettings = { url: 'http://example.invalid/v1', model: 'm' }
            const proc = fakeProcessor()
            const { embedder } = loreEmbedder(true, () => proc as unknown as DenseProcessor)
            expect(embedder).not.toBeNull()
            await embedder!.embedQuery('q')
            await embedder!.embedDocuments(['f'.repeat(5000)])
            expect(proc.getEmbeds).toHaveBeenCalledTimes(1)
            expect(proc.embedDocuments).toHaveBeenCalledWith(['f'.repeat(2000)])
        } finally {
            delete held.ltmSettings
        }
    })

    test('new rule: both lore entry points refuse before the processor when the key trims empty at call time, and the error carries no key', async () => {
        h.db.hypaModel = 'openai3small'
        const proc = fakeProcessor()
        const { embedder } = loreEmbedder(true, () => proc as unknown as DenseProcessor)
        h.db.connections = [{ id: 'conn-1', name: 'Memory (OpenAI)', provider: 'memory_openai', key: '   ' }]
        await expect(embedder!.embedQuery('q')).rejects.toBeInstanceOf(LoreKeyMissingError)
        await expect(embedder!.embedDocuments(['d'])).rejects.toThrow('No API key is set for the embedding model')
        expect(proc.getEmbeds).not.toHaveBeenCalled()
        expect(proc.embedDocuments).not.toHaveBeenCalled()
        h.db.connections = [{ id: 'conn-1', name: 'Memory (OpenAI)', provider: 'memory_openai', key: 'SYN-oai' }]
        await expect(embedder!.embedQuery('q')).resolves.toBeInstanceOf(Float32Array)
    })
})

describe('D2 diagnostic: a timed-out embedding fetch keeps its inner token', () => {
    test('diagnostic: with the real HypaProcesser and a never-settling fetch, embed stays live (base behavior, not changed by S3)', async () => {
        h.fetch.mockImplementation(() => new Promise(() => {}))
        const proc = new HypaProcesser('openai3small')
        void proc.embedDocuments(['x']).catch(() => {})
        await Promise.resolve()
        await Promise.resolve()
        expect(inFlightKinds()).toContain('embed')
    })
})
