// @vitest-environment happy-dom
/**
 * The real embedding producers (`HypaProcesser` V1, `HypaProcessorV2` local, API and contextual) write their vectors through
 * the REAL localforage over `fake-indexeddb`, and the recency index `hypaVectorAge` is read raw by its pinned name and layout
 * (store `age`, out-of-line key = the vector key, records `{t, b}`). The R cases import nothing of the cache module, so they
 * run unchanged against a base without it. A pass is no evidence of native IndexedDB or a real embedding model. `fake-indexeddb`
 * is imported first because LocalForage captures `indexedDB` once when it loads.
 *
 * hypav3's `HypaProcesserEx` is not exported; it inherits `forage` from `HypaProcesser`, which the V1 cases cover.
 */
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const dbBox = vi.hoisted(() => ({ model: undefined as string | undefined }))
const pipelineBox = vi.hoisted(() => ({
    extractor: vi.fn(async (texts: string[], _options: unknown) => ({ data: new Float32Array(texts.length * 384).fill(0.5) })),
    pipeline: vi.fn(),
}))
const fetchBox = vi.hoisted(() => ({ globalFetch: vi.fn() }))

vi.mock('src/ts/storage/database.svelte', () => ({
    getDatabase: () => ({ hypaModel: dbBox.model, hypaCustomSettings: { model: '' }, supaMemoryKey: '', voyageApiKey: '', connections: [{ id: 'conn-1', name: 'Voyage AI', provider: 'voyage', key: 'voyage-test-key' }] }),
}))
vi.mock('src/ts/globalApi.svelte', () => ({
    globalFetch: (...args: unknown[]) => fetchBox.globalFetch(...args),
    loadAsset: async () => new Uint8Array(4),
    saveAsset: async () => '',
}))
vi.mock('src/ts/secretRef', () => ({ resolveSecret: async (secret: string) => secret, resolveSecretForProxy: async (secret: string) => secret }))
vi.mock('src/ts/util', () => ({
    appendLastPath: (a: string, b: string) => `${a}/${b}`,
    selectSingleFile: vi.fn(),
    asBuffer: (data: Uint8Array) => data,
}))
vi.mock('@huggingface/transformers', () => ({
    env: {},
    pipeline: (...args: unknown[]) => pipelineBox.pipeline(...args),
}))

//#region raw helpers

function whenDone(request: IDBRequest | IDBTransaction): Promise<void> {
    return new Promise((resolve, reject) => {
        request.addEventListener('success', () => resolve())
        request.addEventListener('complete', () => resolve())
        request.addEventListener('error', () => reject(request.error))
        request.addEventListener('abort', () => reject(request.error))
    })
}

async function deleteDb(name: string): Promise<void> {
    await whenDone(indexedDB.deleteDatabase(name))
}

/** Every record of the age database, read by its pinned name; an absent database reads as empty and is not created. */
async function readAgeRaw(): Promise<Map<string, { t: number; b: number }>> {
    const out = new Map<string, { t: number; b: number }>()
    const open = indexedDB.open('hypaVectorAge')
    let created = false
    open.onupgradeneeded = () => { created = true; open.transaction?.abort() }
    try {
        await whenDone(open)
    } catch {
        return out
    }
    const db = open.result
    if (created || !db.objectStoreNames.contains('age')) {
        db.close()
        return out
    }
    const tx = db.transaction('age', 'readonly')
    const keys = tx.objectStore('age').getAllKeys()
    const values = tx.objectStore('age').getAll()
    await whenDone(tx)
    keys.result.forEach((key, i) => out.set(String(key), values.result[i] as { t: number; b: number }))
    db.close()
    return out
}

//#endregion

async function load() {
    vi.resetModules()
    const hypamemory = await import('../hypamemory')
    const hypamemoryv2 = await import('../hypamemoryv2')
    const localforage = (await import('localforage')).default
    return { ...hypamemory, ...hypamemoryv2, forage: localforage.createInstance({ name: 'hypaVector' }) }
}

beforeEach(async () => {
    dbBox.model = undefined
    await deleteDb('hypaVectorAge')
    await deleteDb('hypaVector')
    pipelineBox.extractor.mockClear()
    pipelineBox.pipeline.mockReset().mockImplementation(async () => Object.assign(pipelineBox.extractor, { dispose: async () => {} }))
    fetchBox.globalFetch.mockReset().mockResolvedValue({ ok: true, data: { data: [{ embedding: [1, 2, 3] }] } })
    vi.stubGlobal('caches', { open: async () => ({ put: async () => {}, match: async () => undefined }) })
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'debug').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe('every producer write leaves a recency record', () => {
    // regression reproducer: R1 (a base without the index writes no record)
    it('R1: V1 addText records {t, b} for the stored vector', async () => {
        const { HypaProcesser, forage } = await load()
        const before = Date.now()
        await new HypaProcesser('MiniLM').addText(['alpha'])
        const keys = await forage.keys()
        expect(keys).toHaveLength(1)
        const age = await readAgeRaw()
        expect([...age.keys()]).toEqual(keys)
        const record = age.get(keys[0])!
        expect(record.t).toBeGreaterThanOrEqual(before)
        expect(record.t).toBeLessThanOrEqual(Date.now())
        expect(record.b).toBeGreaterThanOrEqual(384 * 4)
    })

    // regression reproducer: R1b
    it('R1b: V1 testText records the key it wrote', async () => {
        const { HypaProcesser, forage } = await load()
        await new HypaProcesser('MiniLM').testText('beta')
        expect([...(await readAgeRaw()).keys()]).toEqual(await forage.keys())
        expect(await forage.keys()).toEqual(['beta'])
    })

    // regression reproducer: R2 (local, API and contextual V2 paths)
    it.each([
        ['local', 'MiniLM'],
        ['API', 'ada'],
        ['contextual', 'voyageContext3'],
    ])('R2: V2 %s path records every written key', async (_name, model) => {
        fetchBox.globalFetch.mockImplementation(async (url: string, request: { body: { inputs?: string[][]; input?: string[] } }) => {
            if (String(url).includes('contextualizedembeddings')) {
                return { ok: true, data: { data: (request.body.inputs ?? []).map((group) => ({ data: group.map(() => ({ embedding: [1, 0] })) })) } }
            }
            return { ok: true, data: { data: (request.body.input ?? []).map(() => ({ embedding: [1, 2, 3] })) } }
        })
        const { HypaProcessorV2, forage } = await load()
        const metadata = { title: 's' }
        await new HypaProcessorV2<typeof metadata>({ model: model as 'MiniLM' }).addTexts([
            { id: 'a', content: 'one', metadata },
            { id: 'b', content: 'two', metadata },
        ])
        const keys = (await forage.keys()).sort()
        expect(keys).toHaveLength(2)
        const age = await readAgeRaw()
        expect([...age.keys()].sort()).toEqual(keys)
        for (const record of age.values()) {
            expect(Number.isFinite(record.t)).toBe(true)
            expect(record.b).toBeGreaterThan(0)
        }
    })
})

describe('estimates of the producers\' captured values', () => {
    // diagnostic and mutant killer (M14, M29): the stored b equals the estimate of the value as read back
    it('T11: each producer\'s stored b equals estimateHypaBytes of its stored value', async () => {
        fetchBox.globalFetch.mockImplementation(async (_url: string, request: { body: { input?: string[] } }) => (
            { ok: true, data: { data: (request.body.input ?? []).map(() => ({ embedding: [1, 2, 3] })) } }
        ))
        const { HypaProcesser, HypaProcessorV2, forage } = await load()
        const { estimateHypaBytes } = await import('../hypaVectorCache')
        await new HypaProcesser('MiniLM').addText(['v1-local'])
        await new HypaProcesser('ada').addText(['v1-api'])
        await new HypaProcessorV2<undefined>({ model: 'MiniLM' }).addTexts([{ id: 'a', content: 'v2-local' }])
        await new HypaProcessorV2<undefined>({ model: 'ada' }).addTexts([{ id: 'a', content: 'v2-api' }])
        const age = await readAgeRaw()
        const keys = await forage.keys()
        expect(keys).toHaveLength(4)
        for (const key of keys) {
            const value = await forage.getItem(key)
            expect(age.get(key)!.b).toBe(estimateHypaBytes(key, value))
        }
        // The V1 local vector is a Float32Array of 384 floats: its byteLength, not a per-element guess.
        expect(age.get(keys.find((k) => k.startsWith('v1-local'))!)!.b).toBeGreaterThanOrEqual(384 * 4)
    })
})

describe('readers re-embed an evicted key', () => {
    // The re-embed and write-back are a compatibility guard; the last assertion reads the recency index and so needs the
    // wrapper (it fails on a base without it).
    it('G4: V1 and V2 embed again and write back, with a record, after the key is removed', async () => {
        const { HypaProcesser, HypaProcessorV2, forage } = await load()
        await new HypaProcesser('MiniLM').addText(['gone'])
        await new HypaProcessorV2<undefined>({ model: 'MiniLM' }).addTexts([{ id: 'a', content: 'gone2' }])
        const calls = pipelineBox.extractor.mock.calls.length
        for (const key of await forage.keys()) {
            await forage.removeItem(key)
        }
        const v1 = new HypaProcesser('MiniLM')
        await v1.addText(['gone'])
        const v2 = new HypaProcessorV2<undefined>({ model: 'MiniLM' })
        await v2.addTexts([{ id: 'a', content: 'gone2' }])
        expect(pipelineBox.extractor.mock.calls.length).toBe(calls + 2)
        expect((await forage.keys()).length).toBe(2)
        expect((await readAgeRaw()).size).toBeGreaterThanOrEqual(2)
    })
})
