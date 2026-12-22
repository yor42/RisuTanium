// @vitest-environment node
/**
 * The soft LRU cap of the saved embedding vectors (`hypaVectorCache.ts`): the wrapper's recency records, the boot sweep's
 * reconcile and eviction, and the hit refresh. The vector store is the REAL localforage (database `hypaVector`) over
 * `fake-indexeddb`, so its layout and its early-stopping `iterate` are the real ones. Faults and races come from wrappers
 * around the bare localforage instance, the raw pager or the age factory: that is mocked failure, not proof of native
 * IndexedDB behaviour. `fake-indexeddb` is imported first because LocalForage captures `indexedDB` once when it loads.
 *
 * Test names carry the class: R = regression reproducer (fails on the pre-fix base), G/T..guard = compatibility or mutant
 * killer that may pass on the base.
 */
import 'fake-indexeddb/auto'
import localforage from 'localforage'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HYPA_VECTOR_STORE } from 'src/ts/drive/rtb/sideStoreConfig'
import { SIDE_SECTION_IDS } from 'src/ts/drive/rtb/entryNames'
import {
    HYPA_VECTOR_CAP_BYTES,
    estimateHypaBytes,
    openHypaAge,
    openHypaMainPager,
    openHypaVectorCache,
    resetHypaVectorCacheForTests,
    setHypaVectorCacheDefaultsForTests,
    sweepHypaVectorsAtBoot,
    type HypaMainPager,
    type HypaSweepDeps,
} from '../hypaVectorCache'

const real = localforage.createInstance(HYPA_VECTOR_STORE)
let clock = 0
const now = () => clock

interface Rec { t: number, b: number }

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

/** The age database by its pinned name and layout; an absent one reads as empty and is not created. */
async function readAge(): Promise<Map<string, Rec>> {
    const out = new Map<string, Rec>()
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
    keys.result.forEach((key, i) => out.set(String(key), values.result[i] as Rec))
    db.close()
    return out
}

/** A raw put into the age store, as a foreign or damaged writer would leave it. */
async function putAgeRaw(key: string, record: unknown): Promise<void> {
    const db = await openHypaAge()
    const tx = db!.transaction('age', 'readwrite')
    tx.objectStore('age').put(record, key)
    await whenDone(tx)
    db!.close()
    await resetHypaVectorCacheForTests()
}

const vec = (n = 100) => ({ content: 'c', embedding: new Array<number>(n).fill(0.5) })
const sizeOf = (key: string, n = 100) => estimateHypaBytes(key, vec(n))

/** Writes through the wrapper at a fixed clock. */
async function write(key: string, t: number, value: unknown = vec()): Promise<void> {
    clock = t
    await openHypaVectorCache({ now }).setItem(key, value)
}

async function mainKeys(): Promise<string[]> {
    return (await real.keys()).sort()
}

async function ageKeys(): Promise<string[]> {
    return [...(await readAge()).keys()].sort()
}

/** Five equal entries written at t=1..5 under the given keys. */
async function five(keys = ['k1', 'k2', 'k3', 'k4', 'k5']): Promise<void> {
    for (let i = 0; i < keys.length; i++) {
        await write(keys[i], i + 1)
    }
}

/** Makes a put into the age store throw; the vector database's own puts still work. */
function refuseAgePuts() {
    const put = IDBObjectStore.prototype.put
    return vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
        if (this.name === 'age') {
            throw new Error('put refused')
        }
        return put.apply(this, args)
    })
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

async function waitFor(predicate: () => Promise<boolean>): Promise<void> {
    for (let i = 0; i < 100; i++) {
        if (await predicate()) {
            return
        }
        await wait(10)
    }
    throw new Error('waitFor timed out')
}

/** A bare-instance dependency whose members can be hooked; `real` stays the source of truth. */
function mainDep(over: Partial<Pick<typeof real, 'length' | 'getItem' | 'removeItem'>> = {}) {
    return {
        length: () => real.length(),
        getItem: (<T>(key: string) => real.getItem<T>(key)) as typeof real.getItem,
        removeItem: (key: string) => real.removeItem(key),
        ...over,
    }
}

const sweep = (deps: HypaSweepDeps = {}) => sweepHypaVectorsAtBoot({ main: mainDep(), ...deps })

/** A pager wrapper that counts opens and can hook `counts`. */
function pagerSpy(hook?: (keys: string[], counts: number[]) => Promise<void>) {
    const opened = vi.fn()
    const openPager: HypaSweepDeps['openPager'] = async (factory) => {
        opened()
        const pager = await openHypaMainPager(factory)
        if (!pager || !hook) {
            return pager
        }
        const wrapped: HypaMainPager = {
            keys: (after, limit) => pager.keys(after, limit),
            counts: async (keys) => {
                const counts = await pager.counts(keys)
                await hook(keys, counts)
                return counts
            },
            close: () => pager.close(),
        }
        return wrapped
    }
    return { opened, openPager }
}

beforeEach(async () => {
    await resetHypaVectorCacheForTests()
    setHypaVectorCacheDefaultsForTests(null)
    await deleteDb('hypaVectorAge')
    await real.clear()
    clock = 0
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('the wrapper', () => {
    // compatibility guard (passes before and after): G1, the vector is stored exactly as the producer passed it
    it('G1: the stored value equals the producer value and the sweep never writes the vector database', async () => {
        const value = { content: 'hello', embedding: new Float32Array([1, 2, 3]) }
        await write('k', 1, value)
        expect(await real.getItem('k')).toEqual(value)
        const setItem = vi.spyOn(real, 'setItem')
        await write('j', 2)
        setItem.mockClear()
        await sweep({ cap: 1 })
        expect(setItem).not.toHaveBeenCalled()
    })

    it('records {t, b} after a successful write', async () => {
        await write('k1', 7)
        expect((await readAge()).get('k1')).toEqual({ t: 7, b: sizeOf('k1') })
    })

    // guard, kills M2: an age failure never changes the write
    it('T3: a failing age put, open or factory leaves the vector write intact', async () => {
        const put = refuseAgePuts()
        await expect(openHypaVectorCache({ now }).setItem('a', vec())).resolves.toBeDefined()
        put.mockRestore()
        await resetHypaVectorCacheForTests()
        const throwing = { open: () => { throw new Error('open refused') } } as unknown as IDBFactory
        await expect(openHypaVectorCache({ now, ageFactory: throwing }).setItem('b', vec())).resolves.toBeDefined()
        await expect(openHypaVectorCache({ now, ageFactory: null }).setItem('c', vec())).resolves.toBeDefined()
        expect(await mainKeys()).toEqual(['a', 'b', 'c'])
        expect((await readAge()).size).toBe(0)
    })

    // guard, kills M3
    it('T3b: a main setItem failure throws and writes no record', async () => {
        const failing = { getItem: real.getItem.bind(real), setItem: async () => { throw new Error('quota') } } as unknown as typeof real
        await expect(openHypaVectorCache({ now, main: failing }).setItem('x', vec())).rejects.toThrow('quota')
        expect((await readAge()).size).toBe(0)
    })

    // guard, kills M28: a newer layout is left untouched and the cache runs without it
    it('G6: an age database at a newer version gets no writes, no sweep effect and is not deleted or upgraded', async () => {
        const open = indexedDB.open('hypaVectorAge', 2)
        open.onupgradeneeded = () => { open.result.createObjectStore('age') }
        await whenDone(open)
        open.result.close()
        await write('k1', 1)
        await write('k2', 2)
        await sweep({ cap: 1 })
        expect(await mainKeys()).toEqual(['k1', 'k2'])
        const check = indexedDB.open('hypaVectorAge')
        await whenDone(check)
        expect(check.result.version).toBe(2)
        const tx = check.result.transaction('age', 'readonly')
        const count = tx.objectStore('age').count()
        await whenDone(tx)
        expect(count.result).toBe(0)
        check.result.close()
    })

    // guard: the age database is no side section, so `.rtb` is unchanged (any added section fails this list)
    it('G3: the rtb side sections are exactly the ten of version 1', () => {
        expect(SIDE_SECTION_IDS).toEqual([
            'side.iris',
            'side.google-search',
            'side.hypa-vector',
            'side.plugin-safe',
            'side.plugin-safe-ls',
            'side.plugin-permissions',
            'side.mcp-tool-calls',
            'side.ui-prefs',
            'side.connection-keys',
            'side.chromemory-vectors',
        ])
    })
})

describe('the estimate', () => {
    // diagnostic and mutant killer (M14, M29)
    it('T11: counts strings, numbers, typed arrays, buffers, blobs, maps, sets and overflow', () => {
        const base = estimateHypaBytes('', null)
        const value = (v: unknown) => estimateHypaBytes('', v) - base
        expect(value('ab')).toBe(4)
        expect(value(1)).toBe(8)
        expect(value(true)).toBe(4)
        expect(value(undefined)).toBe(0)
        expect(value([1, 2, 3])).toBe(24)
        expect(value({ ab: 'cd' })).toBe(4 + 4)
        expect(value(new Float32Array(10))).toBe(40)
        expect(value(new ArrayBuffer(16))).toBe(16)
        expect(value(new Blob(['12345']))).toBe(5)
        expect(value(new Map([['a', 1]]))).toBe(2 + 8)
        expect(value(new Set([1, 2]))).toBe(16)
        expect(value({ a: { b: { c: { d: { e: { f: 1 } } } } } })).toBeGreaterThanOrEqual(256)
        expect(value(new Date())).toBe(256)
        expect(estimateHypaBytes('abc', null)).toBe(3 * 2 * 3 + 32)
    })
})

describe('the sweep: eviction', () => {
    // regression reproducer: T4 (the pre-sweep base keeps the oldest key)
    it('T4: removes the least recently used keys from both databases', async () => {
        await five(['e', 'd', 'c', 'b', 'a'])
        const b = sizeOf('a')
        await sweep({ cap: 2 * b })
        expect(await mainKeys()).toEqual(['a', 'b'])
        expect(await ageKeys()).toEqual(['a', 'b'])
    })

    // guard, kills M5
    it('T5: exactly at the cap removes nothing; one byte under removes exactly one', async () => {
        await five()
        const total = 5 * sizeOf('k1')
        await sweep({ cap: total })
        expect(await mainKeys()).toHaveLength(5)
        await sweep({ cap: total - 1 })
        expect(await mainKeys()).toEqual(['k2', 'k3', 'k4', 'k5'])
    })

    // regression reproducer: T6 (legacy entries have no record and go first)
    it('T6: keys with no record are backfilled at t=0 and evicted before recorded ones', async () => {
        await write('r1', 5)
        await write('r2', 6)
        await real.setItem('L1', vec())
        await real.setItem('L2', vec())
        await real.setItem('L3', vec())
        await sweep({ cap: 2 * sizeOf('r1') })
        expect(await mainKeys()).toEqual(['r1', 'r2'])
        expect([...(await readAge()).values()].every((r) => r.t > 0)).toBe(true)
        const { opened, openPager } = pagerSpy()
        await sweep({ openPager })
        expect(opened).not.toHaveBeenCalled()
    })

    it('T6b: backfilled survivors keep t=0', async () => {
        await real.setItem('L1', vec())
        await real.setItem('L2', vec())
        await sweep({ cap: 10 * sizeOf('L1') })
        const age = await readAge()
        expect([...age.entries()].map(([k, r]) => [k, r.t])).toEqual([['L1', 0], ['L2', 0]])
        expect(age.get('L1')!.b).toBe(sizeOf('L1'))
    })

    // regression reproducer: T7 (a stale record stays on the pre-sweep base)
    it('T7: prunes records of keys the vector database no longer has', async () => {
        await five()
        await real.removeItem('k2')
        await real.removeItem('k3')
        await sweep({ cap: HYPA_VECTOR_CAP_BYTES })
        expect(await ageKeys()).toEqual(['k1', 'k4', 'k5'])
        const { opened, openPager } = pagerSpy()
        await sweep({ openPager })
        expect(opened).not.toHaveBeenCalled()
    })

    // guard, kills M13 and M18
    it('T8: a steady store opens no pager, reads no value and no key list', async () => {
        await five()
        const { opened, openPager } = pagerSpy()
        const getItem = vi.fn(real.getItem.bind(real))
        const keys = vi.spyOn(real, 'keys')
        const iterate = vi.spyOn(real, 'iterate')
        await sweepHypaVectorsAtBoot({ main: mainDep({ getItem: getItem as typeof real.getItem }), openPager })
        expect(opened).not.toHaveBeenCalled()
        expect(getItem).not.toHaveBeenCalled()
        expect(keys).not.toHaveBeenCalled()
        expect(iterate).not.toHaveBeenCalled()
    })

    // guard, kills M23 and M23b
    it('TM: every pass pages in batches of the given size and enumerates nothing', async () => {
        const build = async () => {
            await real.clear()
            await deleteDb('hypaVectorAge')
            await resetHypaVectorCacheForTests()
            for (let i = 0; i < 12; i++) {
                await write(`w${String(i).padStart(2, '0')}`, 10 + i)
            }
            for (let i = 0; i < 4; i++) {
                await real.setItem(`L${i}`, vec())
            }
            await real.removeItem('w05')
        }
        const cap = 6 * sizeOf('w00')
        await build()
        await sweep({ cap, batch: 128 })
        const reference = await mainKeys()
        expect(reference.length).toBeLessThan(15)
        await build()
        const calls: number[] = []
        // The count argument of every page read; a read without one counts as unbounded.
        const record = (count: unknown) => { calls.push(typeof count === 'number' ? count : Number.POSITIVE_INFINITY) }
        const storeGetAll = IDBObjectStore.prototype.getAll
        const storeGetAllKeys = IDBObjectStore.prototype.getAllKeys
        const indexGetAll = IDBIndex.prototype.getAll
        const indexGetAllKeys = IDBIndex.prototype.getAllKeys
        vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['getAll']>) {
            record(args[1])
            return storeGetAll.apply(this, args)
        })
        vi.spyOn(IDBObjectStore.prototype, 'getAllKeys').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['getAllKeys']>) {
            record(args[1])
            return storeGetAllKeys.apply(this, args)
        })
        vi.spyOn(IDBIndex.prototype, 'getAll').mockImplementation(function (this: IDBIndex, ...args: Parameters<IDBIndex['getAll']>) {
            record(args[1])
            return indexGetAll.apply(this, args)
        })
        vi.spyOn(IDBIndex.prototype, 'getAllKeys').mockImplementation(function (this: IDBIndex, ...args: Parameters<IDBIndex['getAllKeys']>) {
            record(args[1])
            return indexGetAllKeys.apply(this, args)
        })
        const cursors = [
            vi.spyOn(IDBObjectStore.prototype, 'openCursor'),
            vi.spyOn(IDBObjectStore.prototype, 'openKeyCursor'),
            vi.spyOn(IDBIndex.prototype, 'openCursor'),
            vi.spyOn(IDBIndex.prototype, 'openKeyCursor'),
        ]
        const keys = vi.spyOn(real, 'keys')
        const iterate = vi.spyOn(real, 'iterate')
        await sweep({ cap, batch: 3 })
        expect(calls.length).toBeGreaterThan(0)
        expect(Math.max(...calls)).toBeLessThanOrEqual(3)
        for (const spy of cursors) {
            expect(spy).not.toHaveBeenCalled()
        }
        expect(keys).not.toHaveBeenCalled()
        expect(iterate).not.toHaveBeenCalled()
        expect(await mainKeys()).toEqual(reference)
    })

    // regression reproducer: TF
    it('TF: a record from a clock far in the future is still evicted when the cap requires it', async () => {
        await write('f1', 1e15)
        await write('f2', 1e15 + 1)
        await sweep({ cap: sizeOf('f1') })
        expect(await mainKeys()).toEqual(['f2'])
    })
})

describe('the sweep: reconcile', () => {
    // regression reproducer: TC1 (a malformed record stays malformed on the pre-sweep base)
    it('TC1: a malformed record of a present key is repaired to t=0 and becomes evictable', async () => {
        await five()
        await putAgeRaw('k5', { t: 'x', b: 1 })
        await sweep({ cap: 2 * sizeOf('k1') })
        expect(await mainKeys()).toEqual(['k3', 'k4'])
        expect(await ageKeys()).toEqual(['k3', 'k4'])
        const { opened, openPager } = pagerSpy()
        await sweep({ openPager })
        expect(opened).not.toHaveBeenCalled()
    })

    // mutant killer: a prune that keeps records still invalid on re-read leaves every boot on the reconcile path
    it('TC5: malformed-t records of absent keys are pruned and the second sweep is steady', async () => {
        await five()
        await putAgeRaw('gone1', { t: 'x', b: 1 })
        await putAgeRaw('gone2', { t: { o: 1 }, b: 1 })
        await sweep({ cap: HYPA_VECTOR_CAP_BYTES })
        expect(await ageKeys()).toEqual(['k1', 'k2', 'k3', 'k4', 'k5'])
        const { opened, openPager } = pagerSpy()
        await sweep({ openPager })
        expect(opened).not.toHaveBeenCalled()
    })

    // regression reproducer: TC2
    it('TC2: a value that cannot be read is indexed with the floor size and evicted first', async () => {
        for (let i = 1; i <= 3; i++) {
            await write(`w${i}`, 10 + i)
        }
        await real.setItem('u', vec())
        const getItem = (async (key: string) => {
            if (key === 'u') {
                throw new Error('unreadable')
            }
            return real.getItem(key)
        }) as typeof real.getItem
        await sweepHypaVectorsAtBoot({ main: mainDep({ getItem }), cap: 3 * sizeOf('w1') })
        expect(await mainKeys()).toEqual(['w1', 'w2', 'w3'])
        expect(await ageKeys()).toEqual(['w1', 'w2', 'w3'])
    })

    // mutant killer, passes before the sweep: TC3 (a key deleted after paging gets no record)
    it('TC3: a key removed between paging and reading gets no record', async () => {
        await write('a', 5)
        await real.setItem('z', vec())
        const getItem = (async (key: string) => {
            if (key === 'z') {
                await real.removeItem('z')
                return null
            }
            return real.getItem(key)
        }) as typeof real.getItem
        await sweepHypaVectorsAtBoot({ main: mainDep({ getItem }) })
        expect(await ageKeys()).toEqual(['a'])
    })

    // regression reproducer: TC3b (a stored undefined is indexed, so the next sweep is steady)
    it('TC3b: a key stored as undefined is indexed with a key-only size and the second sweep is steady', async () => {
        await write('a', 5)
        await real.setItem('nul', null as unknown as string)
        await sweep()
        const age = await readAge()
        expect(age.get('nul')).toEqual({ t: 0, b: estimateHypaBytes('nul', null) })
        const { opened, openPager } = pagerSpy()
        await sweep({ openPager })
        expect(opened).not.toHaveBeenCalled()
    })

    // guard, kills M9 and the E-A loop: every pager throws on every call
    it('T9: failing counts, pagers, removal or page reads end the sweep without rejecting', async () => {
        await five()
        await real.setItem('L', vec())
        const broken: HypaSweepDeps['openPager'] = async () => ({
            keys: async () => { throw new Error('keys') },
            counts: async () => { throw new Error('counts') },
            close: () => {},
        })
        await expect(sweep({ openPager: broken, cap: 1 })).resolves.toBeUndefined()
        await expect(sweepHypaVectorsAtBoot({ main: mainDep({ length: async () => { throw new Error('length') } }), cap: 1 })).resolves.toBeUndefined()
        const byT = vi.spyOn(IDBIndex.prototype, 'getAll').mockImplementation(() => { throw new Error('byT') })
        await expect(sweep({ cap: 1 })).resolves.toBeUndefined()
        byT.mockRestore()
        const transaction = IDBDatabase.prototype.transaction
        const tx = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (this: IDBDatabase, ...args: Parameters<IDBDatabase['transaction']>) {
            if (this.name === 'hypaVectorAge') {
                throw new Error('closed')
            }
            return transaction.apply(this, args)
        })
        await expect(sweep({ cap: 1 })).resolves.toBeUndefined()
        tx.mockRestore()
    })

    // guard, kills M24
    it('TE: when every removal throws, the sweep terminates after a bounded number of attempts', async () => {
        for (let i = 0; i < 200; i++) {
            await write(`e${String(i).padStart(3, '0')}`, i + 1, vec(2))
        }
        const removeItem = vi.fn(async () => { throw new Error('refused') })
        await sweepHypaVectorsAtBoot({ main: mainDep({ removeItem }), cap: 1 })
        expect(removeItem.mock.calls.length).toBeGreaterThanOrEqual(64)
        expect(removeItem.mock.calls.length).toBeLessThanOrEqual(128)
        expect((await mainKeys()).length).toBe(200)
        expect((await readAge()).size).toBe(200)
    })

    // guard: a record whose b is valid but t is not (no reconcile, rule 7) must not make everything evictable
    it('a string-t record with a valid size is not counted and does not evict the whole cache', async () => {
        await five()
        await putAgeRaw('k5', { t: 'x', b: sizeOf('k5') })
        const none: HypaSweepDeps['openPager'] = async () => null
        await sweep({ openPager: none, cap: 4 * sizeOf('k1') })
        expect(await mainKeys()).toEqual(['k1', 'k2', 'k3', 'k4', 'k5'])
    })
})

describe('the sweep: races', () => {
    // mutant killer: T10a (a victim rewritten after collection survives)
    it('T10a: a victim rewritten while an earlier one is removed is kept in both databases', async () => {
        await five()
        const removeItem = async (key: string) => {
            await real.removeItem(key)
            if (key === 'k1') {
                await write('k2', 999)
            }
        }
        await sweepHypaVectorsAtBoot({ main: mainDep({ removeItem }), cap: 2 * sizeOf('k1') })
        expect(await mainKeys()).toEqual(['k2', 'k5'])
        expect((await readAge()).get('k2')!.t).toBe(999)
    })

    // mutant killer: T10b
    it('T10b: a writer that indexes a key during the backfill keeps its own t', async () => {
        await real.setItem('L', vec())
        const getItem = (async (key: string) => {
            const value = await real.getItem(key)
            if (key === 'L') {
                await write('L', 777)
            }
            return value
        }) as typeof real.getItem
        await sweepHypaVectorsAtBoot({ main: mainDep({ getItem }) })
        expect((await readAge()).get('L')!.t).toBe(777)
    })

    // mutant killer: T10c (the hook runs after the count reported the key absent)
    it('T10c: a key rewritten after the prune count keeps its fresh record', async () => {
        await write('S', 3)
        await write('k', 4)
        await real.removeItem('S')
        const { openPager } = pagerSpy(async (keys, counts) => {
            const i = keys.indexOf('S')
            if (i >= 0 && counts[i] === 0) {
                await write('S', 555)
            }
        })
        await sweep({ openPager })
        expect((await readAge()).get('S')!.t).toBe(555)
    })

    // mutant killer: T10d (E-D, the post-batch delete is conditional)
    it('T10d: a victim rewritten itself after its removal keeps its fresh record', async () => {
        await five()
        const removeItem = async (key: string) => {
            await real.removeItem(key)
            if (key === 'k1') {
                await write('k1', 888)
            }
        }
        await sweepHypaVectorsAtBoot({ main: mainDep({ removeItem }), cap: 4 * sizeOf('k1') })
        expect((await readAge()).get('k1')!.t).toBe(888)
        expect(await mainKeys()).toEqual(['k1', 'k2', 'k3', 'k4', 'k5'])
    })
})

describe('the hit refresh', () => {
    // regression reproducer: H1 (a hit leaves t unchanged before the refresh exists)
    it('H1: a hit refreshes t once per key until the page forgets it', async () => {
        await write('k', 1)
        clock = 50
        const cache = openHypaVectorCache({ now })
        expect(await cache.getItem('k')).toEqual(vec())
        await waitFor(async () => (await readAge()).get('k')?.t === 50)
        clock = 60
        await cache.getItem('k')
        await openHypaVectorCache({ now }).getItem('k')
        await wait(40)
        expect((await readAge()).get('k')!.t).toBe(50)
    })

    it('a miss and a failing refresh change nothing and never throw', async () => {
        const cache = openHypaVectorCache({ now })
        expect(await cache.getItem('absent')).toBeNull()
        await write('k', 1)
        const put = refuseAgePuts()
        await expect(openHypaVectorCache({ now }).getItem('k')).resolves.toEqual(vec())
        put.mockRestore()
        await wait(20)
        expect((await readAge()).get('k')!.t).toBe(1)
    })

    // mutant killer: H2 (b is taken from the stored value, not from what the caller mutated)
    it('H2: the refreshed size is that of the stored value even when the caller mutates the result at once', async () => {
        await write('k', 1)
        // A fresh age connection makes the refresh wait for its open, so the caller's mutation lands first.
        await resetHypaVectorCacheForTests()
        clock = 9
        const hit = await openHypaVectorCache({ now }).getItem<{ embedding: number[] }>('k')
        hit!.embedding.length = 0
        await waitFor(async () => (await readAge()).get('k')?.t === 9)
        expect((await readAge()).get('k')!.b).toBe(sizeOf('k'))
    })
})
