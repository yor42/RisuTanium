import localforage from "localforage";
import { HYPA_VECTOR_STORE } from "src/ts/drive/rtb/sideStoreConfig";

/**
 * A soft size cap on the saved embedding vectors (`hypaVector`, a localforage database), by least-recently-used eviction at boot.
 *
 * The vectors themselves stay exactly as the producers wrote them. Recency and size live in a separate, device-local
 * IndexedDB database (`hypaVectorAge`): one record `{t, b}` per vector key, with an index on `t`. Every vector write goes
 * through `openHypaVectorCache()`, which writes the vector first and the record after it, and swallows every record
 * failure. The boot sweep brings the estimated total at or under the cap by deleting whole vector keys, oldest `t` first.
 * An evicted vector is simply embedded again by its reader, so the cap is soft: no write and no provider is ever refused.
 * The age database is not part of `.rtb`, `.bin` or any side store.
 */

export const HYPA_VECTOR_CAP_BYTES = 536_870_912

const AGE_DB_NAME = "hypaVectorAge"
const AGE_DB_VERSION = 1
const AGE_STORE = "age"
const AGE_INDEX = "byT"
/** The object store localforage creates for a config without `storeName`. */
const MAIN_STORE = "keyvaluepairs"
const PAGE_SIZE = 128
const SKIP_CAP = 64
const UNREADABLE_VALUE_BYTES = 4096
const OVERFLOW_VALUE_BYTES = 256
const KEY_COPIES = 3
const RECORD_OVERHEAD_BYTES = 32
const DEPTH_CAP = 4
const REFRESH_SET_CAP = 8192
const LOG_PREFIX = "[HypaVectorCache]"

interface AgeRecord {
    t: number
    b: number
}

/** The part of a vector store the producers use. */
export interface HypaVectorCache {
    getItem<T>(key: string): Promise<T | null>
    setItem<T>(key: string, value: T): Promise<T>
}

type HypaMainStore = Pick<LocalForage, "getItem" | "setItem">

export interface HypaVectorCacheOptions {
    now?: () => number
    /** undefined: the page's IndexedDB; null: none. */
    ageFactory?: IDBFactory | null
    main?: HypaMainStore
}

//#region age records and the estimate

function isAgeRecord(value: unknown): value is AgeRecord {
    if (typeof value !== "object" || value === null) {
        return false
    }
    const { t, b } = value as { t?: unknown; b?: unknown }
    return typeof t === "number" && Number.isFinite(t) && typeof b === "number" && Number.isFinite(b) && b >= 0
}

function valueBytes(value: unknown, depth: number): number {
    if (value === null || value === undefined) {
        return 0
    }
    switch (typeof value) {
        case "string":
            return 2 * value.length
        case "number":
        case "bigint":
            return 8
        case "boolean":
            return 4
        case "object":
            break
        default:
            return OVERFLOW_VALUE_BYTES
    }
    if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
        return value.byteLength
    }
    if (typeof Blob !== "undefined" && value instanceof Blob) {
        return value.size
    }
    if (depth >= DEPTH_CAP) {
        return OVERFLOW_VALUE_BYTES
    }
    let sum = 0
    if (Array.isArray(value)) {
        for (const item of value) {
            sum += valueBytes(item, depth + 1)
        }
        return sum
    }
    if (value instanceof Map) {
        for (const [k, v] of value) {
            sum += valueBytes(k, depth + 1) + valueBytes(v, depth + 1)
        }
        return sum
    }
    if (value instanceof Set) {
        for (const item of value) {
            sum += valueBytes(item, depth + 1)
        }
        return sum
    }
    const proto = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) {
        return OVERFLOW_VALUE_BYTES
    }
    for (const [k, v] of Object.entries(value)) {
        sum += 2 * k.length + valueBytes(v, depth + 1)
    }
    return sum
}

function keyBytes(key: string): number {
    return KEY_COPIES * 2 * key.length + RECORD_OVERHEAD_BYTES
}

/**
 * The estimated storage of one vector entry: the value plus the key's three copies (the vector key, the age primary key
 * and the `byT` entry) and a fixed record overhead. An estimate, not the on-disk size.
 */
export function estimateHypaBytes(key: string, value: unknown): number {
    return valueBytes(value, 0) + keyBytes(key)
}

function unreadableBytes(key: string): number {
    return UNREADABLE_VALUE_BYTES + keyBytes(key)
}

//#endregion

//#region the age database

let warned = false

function warnOnce(error: unknown): void {
    if (warned) {
        return
    }
    warned = true
    console.warn(LOG_PREFIX, "the recency index is unavailable; the vector cache keeps working without it", error)
}

function chooseFactory(factory: IDBFactory | null | undefined): IDBFactory | null {
    try {
        return factory === undefined ? (globalThis.indexedDB ?? null) : factory
    } catch {
        // A throwing getter (a sandboxed frame) is the same as no IndexedDB.
        return null
    }
}

/**
 * Opens the age database. Resolves null, never throws, when IndexedDB is absent, the open fails, or the database is a newer
 * layout (a VersionError): such a database is left untouched and the cache then runs without recency. `onDrop` runs when
 * the connection closes or a newer version asks it to close.
 */
export function openHypaAge(factory?: IDBFactory | null, onDrop?: () => void): Promise<IDBDatabase | null> {
    return new Promise((resolve) => {
        const chosen = chooseFactory(factory)
        if (!chosen) {
            resolve(null)
            return
        }
        let request: IDBOpenDBRequest
        try {
            request = chosen.open(AGE_DB_NAME, AGE_DB_VERSION)
        } catch (error) {
            warnOnce(error)
            resolve(null)
            return
        }
        request.onupgradeneeded = () => {
            const db = request.result
            const store = db.objectStoreNames.contains(AGE_STORE)
                ? request.transaction!.objectStore(AGE_STORE)
                : db.createObjectStore(AGE_STORE)
            if (!store.indexNames.contains(AGE_INDEX)) {
                store.createIndex(AGE_INDEX, "t")
            }
        }
        request.onerror = () => {
            warnOnce(request.error)
            resolve(null)
        }
        request.onsuccess = () => {
            const db = request.result
            if (!db.objectStoreNames.contains(AGE_STORE)) {
                db.close()
                resolve(null)
                return
            }
            db.onversionchange = () => {
                db.close()
                onDrop?.()
            }
            db.onclose = () => onDrop?.()
            resolve(db)
        }
    })
}

let cachedAge: { factory: IDBFactory | null | undefined; promise: Promise<IDBDatabase | null> } | null = null

function getHypaAge(factory?: IDBFactory | null): Promise<IDBDatabase | null> {
    if (cachedAge && cachedAge.factory === factory) {
        return cachedAge.promise
    }
    const entry: NonNullable<typeof cachedAge> = {
        factory,
        promise: openHypaAge(factory, () => {
            if (cachedAge === entry) {
                cachedAge = null
            }
        }).then((db) => {
            if (!db && cachedAge === entry) {
                cachedAge = null
            }
            return db
        }),
    }
    cachedAge = entry
    return entry.promise
}

const refreshed = new Set<number>()

/** Test hook: closes and forgets the shared age connection, the once-per-page warning and the refresh set. */
export async function resetHypaVectorCacheForTests(): Promise<void> {
    const entry = cachedAge
    cachedAge = null
    warned = false
    refreshed.clear()
    if (entry) {
        (await entry.promise)?.close()
    }
}

function requestFailure(tx: IDBTransaction): Error {
    return tx.error ?? new Error("The age transaction failed")
}

function putAge(db: IDBDatabase, key: string, record: AgeRecord): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(AGE_STORE, "readwrite")
        tx.objectStore(AGE_STORE).put(record, key)
        tx.oncomplete = () => resolve()
        tx.onabort = tx.onerror = () => reject(requestFailure(tx))
    })
}

interface AgePage {
    keys: string[]
    values: unknown[]
}

/** One page of the age store in primary-key order (`source` primary) or in (t, primary key) order (`byT`). */
function readPage(db: IDBDatabase, source: "primary" | "byT", after: string | undefined, limit: number): Promise<AgePage> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(AGE_STORE, "readonly")
        const store = tx.objectStore(AGE_STORE)
        const from = source === "byT" ? store.index(AGE_INDEX) : store
        const range = after === undefined ? null : IDBKeyRange.lowerBound(after, true)
        const keys = from.getAllKeys(range, limit)
        const values = from.getAll(range, limit)
        tx.oncomplete = () => resolve({ keys: keys.result as string[], values: values.result })
        tx.onabort = tx.onerror = () => reject(requestFailure(tx))
    })
}

function getRecords(db: IDBDatabase, keys: string[]): Promise<unknown[]> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(AGE_STORE, "readonly")
        const store = tx.objectStore(AGE_STORE)
        const requests = keys.map((key) => store.get(key))
        tx.oncomplete = () => resolve(requests.map((request) => request.result))
        tx.onabort = tx.onerror = () => reject(requestFailure(tx))
    })
}

interface ConditionalWrite {
    key: string
    /** Decides on the record re-read inside the same transaction. */
    applies: (current: unknown) => boolean
    /** The record to put when it applies; absent means delete. */
    put?: AgeRecord
}

/** Re-reads each key and writes or deletes it only where `applies` holds, all in one transaction. */
function conditionalWrite(db: IDBDatabase, items: ConditionalWrite[]): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(AGE_STORE, "readwrite")
        const store = tx.objectStore(AGE_STORE)
        tx.oncomplete = () => resolve()
        tx.onabort = tx.onerror = () => reject(requestFailure(tx))
        for (const item of items) {
            const read = store.get(item.key)
            read.onsuccess = () => {
                if (!item.applies(read.result)) {
                    return
                }
                if (item.put) {
                    store.put(item.put, item.key)
                } else {
                    store.delete(item.key)
                }
            }
        }
    })
}

//#endregion

//#region the cache wrapper

function fnv1a(text: string): number {
    let hash = 0x811c9dc5
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i)
        hash = Math.imul(hash, 0x01000193) >>> 0
    }
    return hash >>> 0
}

/**
 * A hit refreshes `t` at most once per key until the page's key-hash set is cleared (it clears when full). The size is
 * computed before the caller can see, and mutate, the value; the put itself is fire and forget and never throws. A hash
 * collision only skips one refresh.
 */
function refreshOnHit(key: string, value: unknown, factory: IDBFactory | null | undefined, now: () => number): void {
    try {
        const hash = fnv1a(key)
        if (refreshed.has(hash)) {
            return
        }
        if (refreshed.size >= REFRESH_SET_CAP) {
            refreshed.clear()
        }
        refreshed.add(hash)
        const record: AgeRecord = { t: now(), b: estimateHypaBytes(key, value) }
        void getHypaAge(factory).then((db) => (db ? putAge(db, key, record) : undefined)).catch(() => { })
    } catch {
        // A refresh is a hint: any failure leaves the entry as it was.
    }
}

let defaults: HypaVectorCacheOptions | null = null

/** Test hook: options every later `openHypaVectorCache()` call without its own options uses. */
export function setHypaVectorCacheDefaultsForTests(options: HypaVectorCacheOptions | null): void {
    defaults = options
}

/**
 * The vector store of one producer. Reads and writes go to the localforage database `hypaVector` unchanged; each
 * successful write also records `{t, b}` in the age database. A record failure is logged once per page and never changes
 * the outcome of the vector operation.
 */
export function openHypaVectorCache(options?: HypaVectorCacheOptions): HypaVectorCache {
    const settings = options ?? defaults ?? {}
    const main: HypaMainStore = settings.main ?? localforage.createInstance(HYPA_VECTOR_STORE)
    const now = settings.now ?? Date.now
    return {
        async getItem<T>(key: string): Promise<T | null> {
            const value = await main.getItem<T>(key)
            if (value !== null && value !== undefined) {
                refreshOnHit(key, value, settings.ageFactory, now)
            }
            return value
        },
        async setItem<T>(key: string, value: T): Promise<T> {
            const stored = await main.setItem<T>(key, value)
            try {
                const bytes = estimateHypaBytes(key, value)
                const db = await getHypaAge(settings.ageFactory)
                if (db) {
                    await putAge(db, key, { t: now(), b: bytes })
                }
            } catch (error) {
                warnOnce(error)
            }
            return stored
        },
    }
}

//#endregion

//#region the boot sweep

/** The read-only raw view of the vector database the sweep pages through; it never reads a value. */
export interface HypaMainPager {
    /** Up to `limit` keys after `after`, in key order. */
    keys(after: string | undefined, limit: number): Promise<string[]>
    /** The `count(key)` of each key, 1 where the entry exists. */
    counts(keys: string[]): Promise<number[]>
    close(): void
}

export interface HypaSweepDeps {
    /** undefined: the page's IndexedDB; null: none. */
    ageFactory?: IDBFactory | null
    mainFactory?: IDBFactory | null
    /** Always the bare localforage instance: a wrapper would refresh the entries the backfill reads. */
    main?: Pick<LocalForage, "length" | "getItem" | "removeItem">
    openPager?: (factory: IDBFactory | null | undefined) => Promise<HypaMainPager | null>
    cap?: number
    batch?: number
}

/** Opens the vector database read-only and without a version; resolves null where it or its object store is absent. */
export function openHypaMainPager(factory?: IDBFactory | null): Promise<HypaMainPager | null> {
    return new Promise((resolve) => {
        const chosen = chooseFactory(factory)
        if (!chosen) {
            resolve(null)
            return
        }
        let request: IDBOpenDBRequest
        try {
            request = chosen.open(HYPA_VECTOR_STORE.name)
        } catch {
            resolve(null)
            return
        }
        request.onupgradeneeded = () => {
            // The database does not exist: this reader never creates it.
            request.transaction?.abort()
        }
        request.onerror = () => resolve(null)
        request.onsuccess = () => {
            const db = request.result
            if (!db.objectStoreNames.contains(MAIN_STORE)) {
                db.close()
                resolve(null)
                return
            }
            db.onversionchange = () => db.close()
            resolve({
                keys: (after, limit) => new Promise((done, fail) => {
                    const tx = db.transaction(MAIN_STORE, "readonly")
                    const range = after === undefined ? null : IDBKeyRange.lowerBound(after, true)
                    const keys = tx.objectStore(MAIN_STORE).getAllKeys(range, limit)
                    tx.oncomplete = () => done(keys.result as string[])
                    tx.onabort = tx.onerror = () => fail(requestFailure(tx))
                }),
                counts: (keys) => new Promise((done, fail) => {
                    const tx = db.transaction(MAIN_STORE, "readonly")
                    const store = tx.objectStore(MAIN_STORE)
                    const requests = keys.map((key) => store.count(key))
                    tx.oncomplete = () => done(requests.map((request) => request.result))
                    tx.onabort = tx.onerror = () => fail(requestFailure(tx))
                }),
                close: () => db.close(),
            })
        }
    })
}

interface SumResult {
    ageCount: number
    total: number
    malformed: number
}

/** Pages the whole age store by primary key. A failed page read rejects: the pass ends. */
async function sumPass(db: IDBDatabase, batch: number): Promise<SumResult> {
    const result: SumResult = { ageCount: 0, total: 0, malformed: 0 }
    let last: string | undefined
    for (;;) {
        const page = await readPage(db, "primary", last, batch)
        for (const record of page.values) {
            result.ageCount++
            if (isAgeRecord(record)) {
                result.total += record.b
            } else {
                result.malformed++
            }
        }
        if (page.keys.length < batch) {
            return result
        }
        last = page.keys[page.keys.length - 1]
    }
}

/** Removes the age records of keys the vector database no longer has. */
async function prunePass(db: IDBDatabase, pager: HypaMainPager, batch: number): Promise<void> {
    let last: string | undefined
    for (;;) {
        const page = await readPage(db, "primary", last, batch)
        if (page.keys.length === 0) {
            return
        }
        last = page.keys[page.keys.length - 1]
        try {
            const counts = await pager.counts(page.keys)
            const items: ConditionalWrite[] = []
            for (let i = 0; i < page.keys.length; i++) {
                if (counts[i] !== 0) {
                    continue
                }
                const collected = page.values[i]
                const collectedT = typeof collected === "object" && collected !== null ? (collected as { t?: unknown }).t : undefined
                items.push({
                    key: page.keys[i],
                    applies: (current) => !isAgeRecord(current) || Object.is(current.t, collectedT),
                })
            }
            await conditionalWrite(db, items)
        } catch (error) {
            console.error(LOG_PREFIX, "pruning a batch of age records failed", error)
        }
        if (page.keys.length < batch) {
            return
        }
    }
}

/** Indexes the vector keys that have no valid age record at `t=0`, oldest of all, so they are evicted first. */
async function backfillPass(
    db: IDBDatabase,
    pager: HypaMainPager,
    main: Pick<LocalForage, "getItem">,
    batch: number,
): Promise<void> {
    let last: string | undefined
    for (;;) {
        const keys = await pager.keys(last, batch)
        if (keys.length === 0) {
            return
        }
        last = keys[keys.length - 1]
        try {
            const records = await getRecords(db, keys)
            const items: ConditionalWrite[] = []
            for (let i = 0; i < keys.length; i++) {
                if (isAgeRecord(records[i])) {
                    continue
                }
                const key = keys[i]
                let bytes: number
                try {
                    const value = await main.getItem<unknown>(key)
                    if (value === null || value === undefined) {
                        // localforage reads a stored undefined as null; only a raw count tells it from a deleted key.
                        const [present] = await pager.counts([key])
                        if (present !== 1) {
                            continue
                        }
                        bytes = keyBytes(key)
                    } else {
                        bytes = estimateHypaBytes(key, value)
                    }
                } catch {
                    bytes = unreadableBytes(key)
                }
                items.push({ key, applies: (current) => !isAgeRecord(current), put: { t: 0, b: bytes } })
            }
            await conditionalWrite(db, items)
        } catch (error) {
            console.error(LOG_PREFIX, "indexing a batch of vector keys failed", error)
        }
        if (keys.length < batch) {
            return
        }
    }
}

/** Removes the oldest entries until the estimated total is at or under the cap. */
async function evictPass(
    db: IDBDatabase,
    main: Pick<LocalForage, "removeItem">,
    total: number,
    cap: number,
    batch: number,
): Promise<void> {
    let need = total - cap
    const skipped = new Set<string>()
    while (need > 0 && skipped.size < SKIP_CAP) {
        const page = await readPage(db, "byT", undefined, batch)
        const candidates: { key: string; t: number; b: number }[] = []
        for (let i = 0; i < page.keys.length; i++) {
            const record = page.values[i]
            if (skipped.has(page.keys[i])) {
                continue
            }
            if (!isAgeRecord(record)) {
                skipped.add(page.keys[i])
                continue
            }
            candidates.push({ key: page.keys[i], t: record.t, b: record.b })
        }
        if (candidates.length === 0) {
            return
        }
        const removed: ConditionalWrite[] = []
        for (const candidate of candidates) {
            if (need <= 0) {
                break
            }
            try {
                const [current] = await getRecords(db, [candidate.key])
                if (!isAgeRecord(current) || !Object.is(current.t, candidate.t)) {
                    skipped.add(candidate.key)
                    continue
                }
                await main.removeItem(candidate.key)
            } catch (error) {
                console.error(LOG_PREFIX, "evicting a vector failed", error)
                skipped.add(candidate.key)
                continue
            }
            removed.push({
                key: candidate.key,
                applies: (current) => isAgeRecord(current) && Object.is(current.t, candidate.t),
            })
            need -= candidate.b
        }
        try {
            await conditionalWrite(db, removed)
        } catch (error) {
            console.error(LOG_PREFIX, "dropping the age records of evicted vectors failed", error)
            for (const item of removed) {
                skipped.add(item.key)
            }
        }
    }
}

/**
 * The boot sweep. Never rejects and never blocks boot. A steady store (every vector key has a valid record and no record
 * is stale) reads no vector and no key list; otherwise the age records are reconciled against the vector keys first.
 * Every pass works in fixed batches, so memory stays proportional to one batch and one value.
 */
export async function sweepHypaVectorsAtBoot(deps: HypaSweepDeps = {}): Promise<void> {
    try {
        const cap = deps.cap ?? HYPA_VECTOR_CAP_BYTES
        const batch = deps.batch ?? PAGE_SIZE
        const db = await getHypaAge(deps.ageFactory)
        if (!db) {
            return
        }
        // Creating the instance and reading its length makes localforage create the database and store before any raw open.
        const main = deps.main ?? localforage.createInstance(HYPA_VECTOR_STORE)
        const mainCount = await main.length()
        let sum = await sumPass(db, batch)
        if (mainCount !== sum.ageCount || sum.malformed > 0) {
            const pager = await (deps.openPager ?? openHypaMainPager)(deps.mainFactory)
            if (pager) {
                try {
                    try {
                        await prunePass(db, pager, batch)
                    } catch (error) {
                        console.error(LOG_PREFIX, "the prune pass ended", error)
                    }
                    try {
                        await backfillPass(db, pager, main, batch)
                    } catch (error) {
                        console.error(LOG_PREFIX, "the backfill pass ended", error)
                    }
                } finally {
                    pager.close()
                }
                sum = await sumPass(db, batch)
            }
        }
        await evictPass(db, main, sum.total, cap, batch)
    } catch (error) {
        console.error(LOG_PREFIX, "the boot sweep ended early", error)
    }
}

//#endregion
