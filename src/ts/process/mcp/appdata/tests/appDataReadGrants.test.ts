/**
 * The remembered read permissions file: what counts, what is kept, the write chain and the restore clear. Runs the real
 * store module over a memory byte store. Synthetic data only. (NR) = new rule with no base behavior to reproduce.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))

import {
    addReadGrant, APPDATA_READ_GRANTS_KEY, clearReadGrantsForRestore, forgetAssistantReadGrants, readGrantsOf, removeReadGrant, resetReadGrantsForTests,
} from '../appDataReadGrants'

const EMPTY_V1 = '{"v":1,"assistants":{}}'
const ONE = '{"v":1,"assistants":{"as-1":{"bob":{"at":1700000000000,"epoch":"e1"}}}}'
const UNREADABLE: [string, string][] = [
    ['newer', ONE.replace('{"v":1,', '{"v":2,')],
    ['broken json', '{'],
    ['an array', '[]'],
    ['v as a string', '{"v":"1","assistants":{}}'],
    ['v below 1', '{"v":0,"assistants":{}}'],
    ['assistants as an array', '{"v":1,"assistants":[]}'],
    ['a non-object assistant level', '{"v":1,"assistants":{"as-1":"x"}}'],
]

let store: MemoryByteStore
const put = (text: string): void => {
    store.files.set(APPDATA_READ_GRANTS_KEY, new TextEncoder().encode(text))
}
const text = (): string => new TextDecoder().decode(store.files.get(APPDATA_READ_GRANTS_KEY)!)
const ids = async (assistantId: string, epoch: string): Promise<string[]> => [...(await readGrantsOf(assistantId, epoch)).entries.keys()]

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    resetReadGrantsForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('the permission file', () => {
    test('S1 (NR) an entry counts for its assistant and its epoch only', async () => {
        put(ONE)
        expect(await readGrantsOf('as-1', 'e1')).toEqual({ state: 'ok', entries: new Map([['bob', 1700000000000]]) })
        expect(await ids('as-1', 'e2')).toEqual([])
        expect(await ids('as-2', 'e1')).toEqual([])
        expect(await addReadGrant('as-1', 'cara', 'e2')).toBe(true)
        expect(await ids('as-1', 'e2')).toEqual(['cara'])
        expect(await ids('as-1', 'e1')).toEqual(['bob'])
    })

    test('an existing entry of the same epoch writes nothing', async () => {
        put(ONE)
        expect(await addReadGrant('as-1', 'bob', 'e1')).toBe(true)
        expect(store.writes).toEqual([])
    })

    test.each(UNREADABLE)('S2 (NR) %s: nothing is honoured, add and remove answer false and the bytes stay', async (_name, bytes) => {
        put(bytes)
        expect(await readGrantsOf('as-1', 'e1')).toEqual({ state: 'unreadable', entries: new Map() })
        expect(await addReadGrant('as-1', 'cara', 'e1')).toBe(false)
        expect(await removeReadGrant('as-1', 'bob')).toBe(false)
        expect(await forgetAssistantReadGrants('as-1')).toBe(false)
        expect(text()).toBe(bytes)
    })

    test('S2 (NR) a failing read honours nothing and refuses the writes', async () => {
        put(ONE)
        store.failRead = () => new Error('disk')
        expect((await readGrantsOf('as-1', 'e1')).state).toBe('unreadable')
        expect(await addReadGrant('as-1', 'cara', 'e1')).toBe(false)
        expect(await removeReadGrant('as-1', 'bob')).toBe(false)
        store.failRead = null
        expect(text()).toBe(ONE)
    })

    test('S3 (NR) an unknown top-level key and an entry with an unknown key survive another add, and that entry is not honoured', async () => {
        put('{"v":1,"assistants":{"as-1":{"bob":{"at":1,"epoch":"e1","extra":true},"dan":{"at":"x","epoch":"e1"}}},"later":{"a":1}}')
        expect(await ids('as-1', 'e1')).toEqual([])
        expect(await addReadGrant('as-1', 'cara', 'e1')).toBe(true)
        const written = JSON.parse(text()) as { assistants: Record<string, Record<string, unknown>>, later: unknown }
        expect(written.later).toEqual({ a: 1 })
        expect(written.assistants['as-1'].bob).toEqual({ at: 1, epoch: 'e1', extra: true })
        expect(written.assistants['as-1'].dan).toEqual({ at: 'x', epoch: 'e1' })
        expect(await ids('as-1', 'e1')).toEqual(['cara'])
    })

    test('a removal takes one entry, and forgetting an assistant takes all of its entries only', async () => {
        put(ONE)
        await addReadGrant('as-1', 'cara', 'e1')
        await addReadGrant('as-2', 'bob', 'e1')
        expect(await removeReadGrant('as-1', 'bob')).toBe(true)
        expect(await ids('as-1', 'e1')).toEqual(['cara'])
        expect(await forgetAssistantReadGrants('as-1')).toBe(true)
        expect(await ids('as-1', 'e1')).toEqual([])
        expect(await ids('as-2', 'e1')).toEqual(['bob'])
        const before = store.writes.length
        expect(await removeReadGrant('as-1', 'bob')).toBe(true)
        expect(await forgetAssistantReadGrants('as-9')).toBe(true)
        expect(store.writes.length).toBe(before)
    })

    test('S4 (NR) a removal whose write is held is seen by a read of the same page that follows it', async () => {
        put(ONE)
        let release = (): void => { }
        const gate = new Promise<void>((resolve) => { release = resolve })
        const inner = store.write.bind(store)
        store.write = async (key, bytes, condition) => {
            await gate
            return await inner(key, bytes, condition)
        }
        const removing = removeReadGrant('as-1', 'bob')
        const reading = readGrantsOf('as-1', 'e1')
        await new Promise((resolve) => setTimeout(resolve, 20))
        release()
        expect(await removing).toBe(true)
        expect([...(await reading).entries.keys()]).toEqual([])
    })
})

describe('the restore clear', () => {
    test('S5 (NR) the seal refuses reads and adds, and an add queued before the clear is gone', async () => {
        put(ONE)
        const adding = addReadGrant('as-1', 'cara', 'e1')
        const clearing = clearReadGrantsForRestore()
        const after = addReadGrant('as-1', 'dan', 'e1')
        expect((await readGrantsOf('as-1', 'e1')).state).toBe('unreadable')
        expect(await adding).toBe(false)
        expect(await after).toBe(false)
        const cleared = await clearing
        expect(cleared.ok).toBe(true)
        expect(text()).toBe(EMPTY_V1)
        expect((await readGrantsOf('as-1', 'e1')).state).toBe('unreadable')
        if (cleared.ok) {
            cleared.release()
        }
        expect(await readGrantsOf('as-1', 'e1')).toEqual({ state: 'ok', entries: new Map() })
    })

    test('S5 (NR) the clear replaces a newer file, and keep-sealed reports what it removed', async () => {
        put(UNREADABLE[0][1])
        const first = await clearReadGrantsForRestore({ onFailure: 'keep-sealed' })
        expect(first).toMatchObject({ ok: true, removed: true })
        expect(text()).toBe(EMPTY_V1)
        first.release()
        const empty = await clearReadGrantsForRestore({ onFailure: 'keep-sealed' })
        expect(empty).toMatchObject({ ok: true, removed: false })
        empty.release()
        put(ONE)
        expect(await clearReadGrantsForRestore({ onFailure: 'keep-sealed' })).toMatchObject({ ok: true, removed: true })
    })

    test('a failed clear releases its seal, except with keep-sealed', async () => {
        put(ONE)
        store.failWrite = () => new Error('full')
        expect(await clearReadGrantsForRestore()).toEqual({ ok: false, detail: 'full' })
        expect(await ids('as-1', 'e1')).toEqual(['bob'])
        const kept = await clearReadGrantsForRestore({ onFailure: 'keep-sealed' })
        expect(kept).toMatchObject({ ok: false, detail: 'full' })
        expect((await readGrantsOf('as-1', 'e1')).state).toBe('unreadable')
        if (!kept.ok) {
            kept.release()
        }
        expect(await ids('as-1', 'e1')).toEqual(['bob'])
    })
})
