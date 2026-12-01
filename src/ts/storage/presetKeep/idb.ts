import { createPresetKeepStore, type BackendPlan, type KeepBackend, type PresetKeepStore, type RunOpts } from './adapter'
import { PRESET_KEEP_DB_NAME, PRESET_KEEP_DB_VERSION, PRESET_KEEP_STORE, UNREADABLE_VALUE } from './layout'

function valueOf(result: unknown): string | undefined {
    if (result === undefined) {
        return undefined
    }
    return typeof result === 'string' ? result : UNREADABLE_VALUE
}

function failure(error: DOMException | null, fallback: string): Error {
    return error ?? new Error(fallback)
}

function createIdbBackend(db: IDBDatabase): KeepBackend {
    return {
        run<T>(
            readKeys: readonly string[],
            plan: (values: Map<string, string | undefined>) => BackendPlan<T>,
            opts?: RunOpts,
            follow?: (values: ReadonlyMap<string, string | undefined>) => readonly string[],
        ): Promise<T> {
            return new Promise<T>((resolve, reject) => {
                let tx: IDBTransaction
                try {
                    tx = db.transaction(PRESET_KEEP_STORE, 'readwrite', opts?.durability ? { durability: opts.durability } : undefined)
                } catch (error) {
                    reject(error)
                    return
                }
                const store = tx.objectStore(PRESET_KEEP_STORE)
                const values = new Map<string, string | undefined>()
                let outcome: { value: T } | null = null
                let pending = readKeys.length
                // The planner and its writes run inside the last read's success
                // callback: no promise is awaited between the reads and the writes.
                const abort = (error: unknown): void => {
                    try {
                        tx.abort()
                    } catch {
                        // already finished
                    }
                    reject(error)
                }
                const execute = (): void => {
                    try {
                        const planned = plan(values)
                        for (const key of planned.deletes) {
                            store.delete(key)
                        }
                        for (const [key, value] of planned.puts) {
                            store.put(value, key)
                        }
                        outcome = { value: planned.result }
                    } catch (error) {
                        abort(error)
                    }
                }
                // The follow reads are issued from the last first-phase callback, so they join the same transaction.
                const afterFirstReads = (): void => {
                    if (!follow) {
                        execute()
                        return
                    }
                    try {
                        const extra = follow(values).filter((key) => !values.has(key))
                        if (extra.length === 0) {
                            execute()
                            return
                        }
                        let left = extra.length
                        for (const key of extra) {
                            const request = store.get(key)
                            request.onsuccess = () => {
                                values.set(key, valueOf(request.result))
                                left--
                                if (left === 0) {
                                    execute()
                                }
                            }
                        }
                    } catch (error) {
                        abort(error)
                    }
                }
                tx.oncomplete = () => {
                    if (outcome) {
                        resolve(outcome.value)
                    } else {
                        reject(new Error('preset keep transaction ended without a plan'))
                    }
                }
                tx.onerror = () => reject(failure(tx.error, 'preset keep transaction failed'))
                tx.onabort = () => reject(failure(tx.error, 'preset keep transaction aborted'))
                if (pending === 0) {
                    afterFirstReads()
                    return
                }
                for (const key of readKeys) {
                    const request = store.get(key)
                    request.onsuccess = () => {
                        values.set(key, valueOf(request.result))
                        pending--
                        if (pending === 0) {
                            afterFirstReads()
                        }
                    }
                }
            })
        },
        read(keys: readonly string[]): Promise<Map<string, string | undefined>> {
            return new Promise((resolve, reject) => {
                let tx: IDBTransaction
                try {
                    tx = db.transaction(PRESET_KEEP_STORE, 'readonly')
                } catch (error) {
                    reject(error)
                    return
                }
                const store = tx.objectStore(PRESET_KEEP_STORE)
                const values = new Map<string, string | undefined>()
                for (const key of keys) {
                    const request = store.get(key)
                    request.onsuccess = () => values.set(key, valueOf(request.result))
                }
                tx.oncomplete = () => resolve(values)
                tx.onerror = () => reject(failure(tx.error, 'preset keep read failed'))
                tx.onabort = () => reject(failure(tx.error, 'preset keep read aborted'))
            })
        },
    }
}

/**
 * Opens the preset keep database. Resolves null, never throws, when
 * IndexedDB is absent, the open fails or is refused, the database is a
 * higher version, or it lacks the store: callers then report the preset as
 * not recoverable. `onDrop` runs when the connection closes or a newer
 * version asks it to close; the connection is closed on such a request.
 * An open that never fires an event stays pending: callers that must not
 * wait race it against their own timeout.
 */
export function openPresetKeepIdb(factory?: IDBFactory | null, onDrop?: () => void): Promise<KeepBackend | null> {
    return new Promise((resolve) => {
        let chosen: IDBFactory | null
        try {
            chosen = factory === undefined ? (globalThis.indexedDB ?? null) : factory
        } catch {
            // A throwing getter (a sandboxed frame) is the same as no IndexedDB.
            chosen = null
        }
        if (!chosen) {
            resolve(null)
            return
        }
        let request: IDBOpenDBRequest
        try {
            request = chosen.open(PRESET_KEEP_DB_NAME, PRESET_KEEP_DB_VERSION)
        } catch {
            resolve(null)
            return
        }
        request.onupgradeneeded = () => {
            const db = request.result
            if (!db.objectStoreNames.contains(PRESET_KEEP_STORE)) {
                db.createObjectStore(PRESET_KEEP_STORE)
            }
        }
        request.onerror = () => resolve(null)
        request.onsuccess = () => {
            const db = request.result
            if (!db.objectStoreNames.contains(PRESET_KEEP_STORE)) {
                db.close()
                resolve(null)
                return
            }
            db.onversionchange = () => {
                db.close()
                onDrop?.()
            }
            db.onclose = () => onDrop?.()
            resolve(createIdbBackend(db))
        }
    })
}

let cached: Promise<PresetKeepStore | null> | null = null

/**
 * The shared store of this page, or null when it cannot be opened. A null
 * answer and a dropped connection are not cached: the next call reopens.
 */
export function getPresetKeepStore(factory?: IDBFactory | null): Promise<PresetKeepStore | null> {
    if (cached) {
        return cached
    }
    const opened: Promise<PresetKeepStore | null> = openPresetKeepIdb(factory, () => {
        if (cached === opened) {
            cached = null
        }
    }).then((backend) => {
        if (!backend && cached === opened) {
            cached = null
        }
        return backend ? createPresetKeepStore(backend) : null
    })
    cached = opened
    return opened
}

/** Forgets the shared store so the next `getPresetKeepStore` opens afresh. */
export function dropPresetKeepStoreCache(): void {
    cached = null
}
