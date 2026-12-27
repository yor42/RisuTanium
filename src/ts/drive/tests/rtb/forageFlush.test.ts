// @vitest-environment happy-dom
// T20: the strict transaction over the real localforage and fake-indexeddb. Synthetic records only.
import 'fake-indexeddb/auto'
import { IDBDatabase, IDBObjectStore } from 'fake-indexeddb'
import localforage from 'localforage'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { flushForageDb } from '../../rtb/forageFlush'

afterEach(() => vi.restoreAllMocks())

let seed = 0
const freshName = (): string => `flush-test-${++seed}`

async function filled(storeName?: string): Promise<{ name: string, store: LocalForage }> {
    const name = freshName()
    const store = localforage.createInstance({ name, driver: localforage.INDEXEDDB, ...(storeName === undefined ? {} : { storeName }) })
    await store.setItem('one', { v: 1 })
    await store.setItem('two', 'second')
    return { name, store }
}

const databaseNames = async (): Promise<(string | undefined)[]> => (await indexedDB.databases()).map(found => found.name)

describe('flushForageDb', () => {
    test.each([undefined, 'named'])('asks for a strict transaction, settles after it completes and leaves the records as they were (%s)', async storeName => {
        const { name, store } = await filled(storeName)
        const transaction = IDBDatabase.prototype.transaction
        const order: string[] = []
        const spy = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (this: IDBDatabase, ...args) {
            const made = transaction.apply(this, args)
            made.addEventListener('complete', () => order.push('complete'))
            return made
        })
        // The engines sync only a commit that writes, so the transaction must write something.
        const put = vi.spyOn(IDBObjectStore.prototype, 'put')
        const remove = vi.spyOn(IDBObjectStore.prototype, 'delete')

        await flushForageDb(storeName === undefined ? { name } : { name, storeName }).then(() => order.push('settled'))

        expect(spy.mock.calls.map(call => call[2])).toEqual([{ durability: 'strict' }])
        expect(order).toEqual(['complete', 'settled'])
        expect(put).toHaveBeenCalledTimes(1)
        expect(remove).toHaveBeenCalledTimes(1)
        spy.mockRestore()
        expect((await store.keys()).sort()).toEqual(['one', 'two'])
        expect(await store.getItem('one')).toEqual({ v: 1 })
        expect(await store.getItem('two')).toBe('second')
    })

    test('a database that does not exist is rejected and not created', async () => {
        const name = freshName()
        await expect(flushForageDb({ name, storeName: 'named' })).rejects.toThrow()
        expect(await databaseNames()).not.toContain(name)
    })

    test('an object store that does not exist is rejected, not created, and the connection is closed', async () => {
        const { name } = await filled('named')
        const close = vi.spyOn(IDBDatabase.prototype, 'close')
        await expect(flushForageDb({ name, storeName: 'absent' })).rejects.toThrow()
        expect(close).toHaveBeenCalledTimes(1)
        const open = await new Promise<globalThis.IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open(name)
            request.onsuccess = () => resolve(request.result)
            request.onerror = () => reject(request.error)
        })
        expect([...open.objectStoreNames]).not.toContain('absent')
        open.close()
    })

    test('a successful flush closes its connection', async () => {
        const { name } = await filled('named')
        const close = vi.spyOn(IDBDatabase.prototype, 'close')
        await flushForageDb({ name, storeName: 'named' })
        expect(close).toHaveBeenCalledTimes(1)
    })
})
