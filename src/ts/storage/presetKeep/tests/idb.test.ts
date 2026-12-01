// @vitest-environment node
// The IndexedDB backend over fake-indexeddb: the pinned database name, version and store, the same op
// round trip as the memory double, the null degrade path, an aborted planner and the dropped connection.
// Every case uses a private factory, so no database leaks from one case to the next.
import { IDBDatabase, IDBFactory } from 'fake-indexeddb'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { botPreset } from 'src/ts/storage/database.svelte'
import { createPresetKeepStore, type KeepBackend, type PresetKeepStore } from '../adapter'
import { dropPresetKeepStoreCache, getPresetKeepStore, openPresetKeepIdb } from '../idb'
import { HEADER_KEY, INDEX_KEY, PRESET_KEEP_DB_NAME, PRESET_KEEP_STORE, isPointRow, markerKey, pointKey } from '../layout'
import { createMemoryBackend } from '../memory'

const NONE: ReadonlySet<string> = new Set()

function preset(name: string): botPreset {
    return { name, mainPrompt: 'm', openAIKey: 'SECRET' } as botPreset
}

async function openStore(factory: IDBFactory): Promise<{ backend: KeepBackend; store: PresetKeepStore }> {
    const backend = await openPresetKeepIdb(factory)
    if (!backend) {
        throw new Error('open failed')
    }
    return { backend, store: createPresetKeepStore(backend) }
}

function request<T>(req: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
    })
}

async function openRaw(factory: IDBFactory, version?: number, upgrade?: (db: IDBDatabase) => void): Promise<IDBDatabase> {
    const open = factory.open(PRESET_KEEP_DB_NAME, version)
    open.onupgradeneeded = () => upgrade?.(open.result)
    return request(open)
}

async function dump(factory: IDBFactory): Promise<Record<string, unknown>> {
    const db = await openRaw(factory)
    try {
        const store = db.transaction(PRESET_KEEP_STORE, 'readonly').objectStore(PRESET_KEEP_STORE)
        const keys = (await request(store.getAllKeys())) as string[]
        const out: Record<string, unknown> = {}
        for (const key of keys.sort()) {
            out[key] = await request(store.get(key))
        }
        return out
    } finally {
        db.close()
    }
}

afterEach(() => {
    dropPresetKeepStoreCache()
})

describe('layout of the database', () => {
    test('name, version and store are exactly risuPresetKeep, 1 and records', async () => {
        const factory = new IDBFactory()
        await openStore(factory)
        const db = await openRaw(factory)
        expect(db.name).toBe('risuPresetKeep')
        expect(db.version).toBe(1)
        expect([...db.objectStoreNames]).toEqual(['records'])
        db.close()
    })
})

describe('ops on a real IndexedDB', () => {
    test('the same op sequence leaves the same bytes as the memory double', async () => {
        const factory = new IDBFactory()
        const { store } = await openStore(factory)
        const memory = createMemoryBackend()
        const mem = createPresetKeepStore(memory)
        for (const s of [store, mem]) {
            await s.capture([{ pid: 'a/b', kind: 'manual', name: 'n', slot: preset('one') }, { pid: 'c', kind: 'quiet', name: 'n', slot: preset('two') }], { now: 10, liveIds: NONE, protect: [] })
            await s.trash({ pid: 'a/b', preset: preset('gone'), now: 20 })
            await s.stampRestore({ pid: 'a/b', now: 30 })
            await s.deletePoint({ pid: 'c', n: 2 })
        }
        expect(await dump(factory)).toEqual(Object.fromEntries([...memory.data.entries()].sort(([a], [b]) => (a < b ? -1 : 1))))
        const index = await store.readIndex()
        expect(index.ok && index.rows.length).toBe(2)
        expect((await store.readPoint('a/b', 1))?.name).toBe('n')
        const purged = await store.purge({ now: 20 + 31 * 86400000, liveIds: NONE })
        expect(purged.ok && purged.removed).toEqual(['a/b'])
        expect(Object.keys(await dump(factory)).sort()).toEqual([HEADER_KEY, INDEX_KEY].sort())
    })

    test('two concurrent captures allocate distinct n', async () => {
        const { store } = await openStore(new IDBFactory())
        await Promise.all([
            store.capture([{ pid: 'a', kind: 'quiet', name: 'n', slot: preset('a') }], { now: 1, liveIds: NONE, protect: [] }),
            store.capture([{ pid: 'b', kind: 'quiet', name: 'n', slot: preset('b') }], { now: 1, liveIds: NONE, protect: [] }),
        ])
        const index = await store.readIndex()
        expect(index.ok && index.rows.filter(isPointRow).map((r) => r.n).sort()).toEqual([1, 2])
    })

    async function putRaw(factory: IDBFactory, key: string, value: unknown): Promise<void> {
        const db = await openRaw(factory)
        const tx = db.transaction(PRESET_KEEP_STORE, 'readwrite')
        tx.objectStore(PRESET_KEEP_STORE).put(value, key)
        await new Promise((resolve) => (tx.oncomplete = resolve))
        db.close()
    }

    const refused = { ok: false, reason: 'unreadable' }

    test('a v:2 header is unreadable and stays as it was', async () => {
        const factory = new IDBFactory()
        const { store } = await openStore(factory)
        await store.capture([{ pid: 'a', kind: 'quiet', name: 'n', slot: preset('a') }], { now: 1, liveIds: NONE, protect: [] })
        await putRaw(factory, HEADER_KEY, '{"v":2,"counter":9}')
        const before = await dump(factory)
        expect(await store.readIndex()).toEqual(refused)
        expect(await store.capture([{ pid: 'a', kind: 'quiet', name: 'n', slot: preset('a') }], { now: 2, liveIds: NONE, protect: [] })).toEqual(refused)
        expect(await dump(factory)).toEqual(before)
    })

    test.each([
        ['a number', 12345],
        ['a structured object', { v: 1, rows: [] }],
    ])('an index stored as %s under a readable v1 header is unreadable and never overwritten', async (_name, value) => {
        const factory = new IDBFactory()
        const { store } = await openStore(factory)
        await store.capture([{ pid: 'a', kind: 'quiet', name: 'n', slot: preset('a') }], { now: 1, liveIds: NONE, protect: [] })
        await putRaw(factory, INDEX_KEY, value)
        const before = await dump(factory)
        expect(await store.readIndex()).toEqual(refused)
        expect(await store.capture([{ pid: 'b', kind: 'quiet', name: 'n', slot: preset('b') }], { now: 2, liveIds: NONE, protect: [] })).toEqual(refused)
        expect(await store.trash({ pid: 'c', preset: preset('c'), now: 2 })).toEqual(refused)
        expect(await dump(factory)).toEqual(before)
    })

    test('a planner that throws rejects and writes nothing', async () => {
        const factory = new IDBFactory()
        const { backend, store } = await openStore(factory)
        await store.capture([{ pid: 'a', kind: 'quiet', name: 'n', slot: preset('a') }], { now: 1, liveIds: NONE, protect: [] })
        const before = await dump(factory)
        await expect(
            backend.run([HEADER_KEY], () => {
                throw new Error('planner failed')
            }),
        ).rejects.toThrow('planner failed')
        expect(await dump(factory)).toEqual(before)
        expect(pointKey('a', 1) in before && markerKey('a') in before).toBe(false)
    })

    test('a planner that throws after its writes were issued aborts them', async () => {
        const factory = new IDBFactory()
        const { backend, store } = await openStore(factory)
        await store.capture([{ pid: 'a', kind: 'quiet', name: 'n', slot: preset('a') }], { now: 1, liveIds: NONE, protect: [] })
        const before = await dump(factory)
        const plan = {
            puts: [[HEADER_KEY, 'clobbered']] as [string, string][],
            deletes: [INDEX_KEY],
            get result(): number {
                throw new Error('late')
            },
        }
        await expect(backend.run([HEADER_KEY], () => plan)).rejects.toThrow('late')
        expect(await dump(factory)).toEqual(before)
    })
})

describe('degrade path', () => {
    test('no IndexedDB gives null and does not throw', async () => {
        expect(await openPresetKeepIdb(null)).toBeNull()
        const original = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
        vi.stubGlobal('indexedDB', undefined)
        try {
            expect(await openPresetKeepIdb()).toBeNull()
            expect(await getPresetKeepStore()).toBeNull()
        } finally {
            if (original) {
                Object.defineProperty(globalThis, 'indexedDB', original)
            } else {
                delete (globalThis as { indexedDB?: unknown }).indexedDB
            }
        }
    })

    test('a null answer is not cached: the next call reopens', async () => {
        expect(await getPresetKeepStore(null)).toBeNull()
        expect(await getPresetKeepStore(new IDBFactory())).not.toBeNull()
    })

    test('a throwing indexedDB getter gives null and is not cached', async () => {
        const original = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
        Object.defineProperty(globalThis, 'indexedDB', {
            configurable: true,
            get(): IDBFactory {
                throw new Error('blocked')
            },
        })
        try {
            expect(await getPresetKeepStore()).toBeNull()
        } finally {
            if (original) {
                Object.defineProperty(globalThis, 'indexedDB', original)
            } else {
                delete (globalThis as { indexedDB?: unknown }).indexedDB
            }
        }
        expect(await getPresetKeepStore(new IDBFactory())).not.toBeNull()
    })

    test('a database of a higher version gives null and keeps its data', async () => {
        const factory = new IDBFactory()
        const db = await openRaw(factory, 2, (d) => d.createObjectStore(PRESET_KEEP_STORE))
        db.close()
        expect(await openPresetKeepIdb(factory)).toBeNull()
        const again = await openRaw(factory)
        expect(again.version).toBe(2)
        again.close()
    })

    test('a database of this version without the store gives null', async () => {
        const factory = new IDBFactory()
        const db = await openRaw(factory, 1, (d) => d.createObjectStore('other'))
        db.close()
        expect(await openPresetKeepIdb(factory)).toBeNull()
    })

    test('a newer version closes the connection, the shared store is dropped and the old backend rejects', async () => {
        const factory = new IDBFactory()
        const first = await getPresetKeepStore(factory)
        expect(first).not.toBeNull()
        const backend = await openPresetKeepIdb(factory)
        const upgraded = await openRaw(factory, 2, () => {})
        upgraded.close()
        expect(await getPresetKeepStore(factory)).toBeNull()
        await expect(backend!.run([HEADER_KEY], () => ({ puts: [], deletes: [], result: 0 }))).rejects.toBeDefined()
        await expect(first!.readIndex()).rejects.toBeDefined()
    })
})

describe('a skipIfSame capture', () => {
    test('RE5 reads the newest point inside the capture transaction and skips an equal one', async () => {
        const factory = new IDBFactory()
        const { store } = await openStore(factory)
        const entry = { pid: 'a', kind: 'quiet', name: 'n', slot: preset('one'), skipIfSame: true } as const
        await store.capture([entry], { now: 1, liveIds: NONE, protect: [] })
        const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction')
        const result = await store.capture([entry], { now: 2, liveIds: NONE, protect: [] })
        expect(transaction).toHaveBeenCalledTimes(1)
        transaction.mockRestore()
        expect(result).toEqual({ ok: true, written: [] })
        const index = await store.readIndex()
        expect(index.ok && index.rows.filter(isPointRow)).toHaveLength(1)
    })

    test('a follow function that throws aborts the transaction and rejects, writing nothing', async () => {
        const factory = new IDBFactory()
        const backend = await openPresetKeepIdb(factory)
        if (!backend) {
            throw new Error('open failed')
        }
        await expect(backend.run([HEADER_KEY], () => ({ puts: [['k', 'v']], deletes: [], result: 1 }), undefined, () => {
            throw new Error('follow')
        })).rejects.toThrow('follow')
        expect(await dump(factory)).toEqual({})
    })
})

describe('readMarkerNames', () => {
    test('T13 names of trashed markers, a rewritten version in unreadable, a missing one in neither, one read and no write', async () => {
        const backend = createMemoryBackend()
        const store = createPresetKeepStore(backend)
        await store.trash({ pid: 'a', preset: preset('Alpha'), now: 1 })
        await store.trash({ pid: 'b', preset: preset('Beta'), now: 2 })
        await store.trash({ pid: 'c', preset: preset('Gamma'), now: 3 })
        backend.data.set(markerKey('b'), JSON.stringify({ v: 2, preset: { name: 'Beta' } }))
        backend.data.set(markerKey('c'), JSON.stringify({ v: 1, preset: { name: 7 } }))
        const read = vi.spyOn(backend, 'read')
        const runs = backend.runs.length
        const heads = await store.readMarkerNames(['a', 'b', 'c', 'missing'])
        expect(read).toHaveBeenCalledTimes(1)
        expect([...heads.names]).toEqual([['a', 'Alpha']])
        expect([...heads.unreadable]).toEqual(['b'])
        expect(backend.runs.length).toBe(runs)
        expect(read).toHaveBeenCalledTimes(1)
    })

    test('T13 an empty id list reads nothing', async () => {
        const backend = createMemoryBackend()
        const store = createPresetKeepStore(backend)
        const read = vi.spyOn(backend, 'read')
        const heads = await store.readMarkerNames([])
        expect(heads.names.size + heads.unreadable.size).toBe(0)
        expect(read).not.toHaveBeenCalled()
    })

    test('T13 the same answer from the IndexedDB backend, in one read transaction', async () => {
        const factory = new IDBFactory()
        const { store } = await openStore(factory)
        await store.trash({ pid: 'a', preset: preset('Alpha'), now: 1 })
        const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction')
        const heads = await store.readMarkerNames(['a', 'x'])
        expect(transaction).toHaveBeenCalledTimes(1)
        transaction.mockRestore()
        expect([...heads.names]).toEqual([['a', 'Alpha']])
        expect(heads.unreadable.size).toBe(0)
    })
})
