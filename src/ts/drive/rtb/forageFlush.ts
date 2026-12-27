import type { ForageStoreConfig } from './sideStoreConfig'

/**
 * Makes what a localforage database holds survive a power cut: one strict transaction on its object store, which the
 * browser engine reports complete only once the database's log is on disk. localforage itself sets no durability.
 */

/** localforage keys are strings only, so an array key can never meet a stored record. */
const FLUSH_KEY = ['flush']

function openExisting(name: string): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(name)
        // Only a database that does not exist raises an upgrade here; aborting it leaves none behind.
        request.onupgradeneeded = () => request.transaction?.abort()
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error ?? new Error(`the database ${name} could not be opened`))
    })
}

/** Resolves only when the database is durable; rejects for a database or object store that does not exist, creating neither. */
export async function flushForageDb(config: ForageStoreConfig): Promise<void> {
    const db = await openExisting(config.name)
    try {
        await new Promise<void>((resolve, reject) => {
            const storeName = config.storeName ?? 'keyvaluepairs'
            const transaction = db.transaction(storeName, 'readwrite', { durability: 'strict' })
            const failed = (): void => reject(transaction.error ?? new Error(`the database ${config.name} could not be flushed`))
            transaction.oncomplete = () => resolve()
            transaction.onerror = failed
            transaction.onabort = failed
            const store = transaction.objectStore(storeName)
            // A transaction that writes nothing syncs nothing.
            store.put(0, FLUSH_KEY)
            store.delete(FLUSH_KEY)
        })
    } finally {
        db.close()
    }
}
