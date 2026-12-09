// @vitest-environment happy-dom
// What a persist reports: written, nothing to write, or not persisted (and why), and which of them the queue remembers.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    db: { ltmEngine: true as boolean | undefined, ltmSettings: { retrieval: 'hybrid' } as unknown },
    store: null as unknown,
}))
vi.mock('src/ts/alert', () => ({ alertToast: () => {} }))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => h.db, appVer: '9.9.9' }))
vi.mock('src/ts/storage/store/appStore', () => ({
    getAppStore: async () => {
        if (h.store === null) throw new Error('This page has no storage.')
        return h.store
    },
}))

import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { IndexedUnit } from 'src/ts/process/memory/chroMemory/chatIndex'
import { DenseStore } from 'src/ts/process/memory/chroMemory/dense'
import {
    MAGIC,
    MAX_DIM,
    chatKeyOf,
    chunkKey,
    encodeHead,
    flushVectorPersist,
    folderPrefix,
    headKey,
    holdVectorPersist,
    parseHead,
    persistWithOutcome,
    requestPersist,
    resetVectorPersistForTests,
    segOf,
    type VectorHead,
} from 'src/ts/process/memory/chroMemory/vectorPersist'

const MODEL = 'modelA|u|c|tag'
const OWNER = 'cha-1'
const CHAT = 'chat-1'
let mem: MemoryByteStore

beforeEach(() => {
    mem = createMemoryByteStore()
    h.store = mem
    setPageStorageMode({ kind: 'store2' })
    resetVectorPersistForTests()
    h.db = { ltmEngine: true, ltmSettings: { retrieval: 'hybrid' } }
    setVisibility('visible')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
    h.store = null
    resetPageStorageModeForTests()
    resetVectorPersistForTests()
    setVisibility('visible')
    vi.restoreAllMocks()
})

function setVisibility(state: 'visible' | 'hidden'): void {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
}
function vecOf(i: number, dim: number): Float32Array {
    return Float32Array.from({ length: dim }, (_, d) => ((i * 31 + d * 7) % 97) / 97 + 0.01)
}
function unit(i: number): IndexedUnit {
    return { key: `rec${i}\u0000hash${i}`, ordinal: 0, off: 0, text: `text number ${i}` }
}
function newStore(owner = OWNER, chat = CHAT, modelKey: string | null = MODEL): DenseStore {
    const s = new DenseStore()
    s.bindPersist({ chaId: owner, chatId: chat })
    if (modelKey !== null) s.useModel(modelKey)
    return s
}
function fill(s: DenseStore, n: number, dim = 8, from = 0): void {
    for (let i = from; i < from + n; i++) s.set(unit(i), vecOf(i, dim))
}
const segOfChat = (owner = OWNER, chat = CHAT): string => segOf(chatKeyOf(owner, chat))
function readHead(seg = segOfChat()): VectorHead | null {
    return parseHead(mem.files.get(headKey(seg)) ?? null)
}
const io = () => [mem.lists.length, mem.reads.length, mem.writes.length]

describe('persistWithOutcome', () => {
    test('guard: a persist reports written, and a second one with no new rows reports clean without any list', async () => {
        const s = newStore()
        fill(s, 3)
        expect(await persistWithOutcome(s)).toEqual({ kind: 'written' })
        expect(readHead()?.g).toBe(1)
        const before = io()
        expect(await persistWithOutcome(s)).toEqual({ kind: 'nothing-to-write', reason: 'clean' })
        expect(io()).toEqual(before)
    })

    test('guard: a store that is not loaded is not persisted and the request is remembered', async () => {
        const s = newStore()
        s.loaded = false
        fill(s, 3)
        expect(await persistWithOutcome(s)).toEqual({ kind: 'not-persisted', reason: 'not-loaded' })
        expect(io()).toEqual([0, 0, 0])
        s.loaded = true
        const release = await holdVectorPersist()
        release()
        await flushVectorPersist()
        expect(readHead()?.g).toBe(1)
    })

    test('guard: a hidden page or a hold gates the persist and the request is remembered', async () => {
        const s = newStore()
        setVisibility('hidden')
        fill(s, 3)
        expect(await persistWithOutcome(s)).toEqual({ kind: 'not-persisted', reason: 'gated' })
        expect(mem.writes).toEqual([])
        setVisibility('visible')
        await flushVectorPersist()
        expect(readHead()?.g).toBe(1)
        fill(s, 1, 8, 10)
        const release = await holdVectorPersist()
        const w = mem.writes.length
        expect(await persistWithOutcome(s)).toEqual({ kind: 'not-persisted', reason: 'gated' })
        expect(mem.writes.length).toBe(w)
        release()
        await flushVectorPersist()
        expect(readHead()?.g).toBe(2)
    })

    test('guard: a throwing write reports failed, warns once and is not remembered', async () => {
        const s = newStore()
        mem.failWrite = () => new Error('x')
        fill(s, 3)
        expect(await persistWithOutcome(s)).toEqual({ kind: 'not-persisted', reason: 'failed' })
        expect(vi.mocked(console.warn)).toHaveBeenCalledTimes(1)
        mem.failWrite = null
        setVisibility('hidden')
        setVisibility('visible')
        const release = await holdVectorPersist()
        release()
        await flushVectorPersist()
        expect(mem.writes).toEqual([])
    })

    test('guard: a head of another generation is a conflict and nothing is written', async () => {
        const s = newStore()
        fill(s, 3)
        await persistWithOutcome(s)
        mem.files.set(headKey(segOfChat()), encodeHead({ ...readHead()!, g: 9 }))
        const w = mem.writes.length
        fill(s, 1, 8, 10)
        expect(await persistWithOutcome(s)).toEqual({ kind: 'not-persisted', reason: 'generation' })
        expect(mem.writes.length).toBe(w)
        expect(readHead()?.g).toBe(9)
    })

    test('guard: a head that moves during the chunk writes is a conflict and the head is left alone', async () => {
        const s = newStore()
        fill(s, 3)
        await persistWithOutcome(s)
        const seg = segOfChat()
        fill(s, 2, 8, 10)
        let headReads = 0
        mem.failRead = (key) => {
            if (key === headKey(seg) && ++headReads === 2) mem.files.set(headKey(seg), encodeHead({ ...readHead()!, g: 4 }))
            return null
        }
        expect(await persistWithOutcome(s)).toEqual({ kind: 'not-persisted', reason: 'head-moved' })
        mem.failRead = null
        expect(readHead()?.g).toBe(4)
        expect(readHead()?.chunks).toEqual([1])
    })

    test('guard: a store with no persist target, no model or a disposed store has nothing to write', async () => {
        const a = newStore('', CHAT)
        fill(a, 3)
        expect(await persistWithOutcome(a)).toEqual({ kind: 'nothing-to-write', reason: 'unpersistable' })
        const b = newStore(OWNER, CHAT, null)
        fill(b, 3)
        expect(b.modelKey).toBe(null)
        expect(await persistWithOutcome(b)).toEqual({ kind: 'nothing-to-write', reason: 'unpersistable' })
        const c = newStore()
        fill(c, 3)
        c.dispose()
        expect(await persistWithOutcome(c)).toEqual({ kind: 'nothing-to-write', reason: 'disposed' })
        expect(io()).toEqual([0, 0, 0])
    })

    test('guard: a head of a newer version is a conflict and the folder is untouched', async () => {
        const seg = segOfChat()
        mem.files.set(headKey(seg), new TextEncoder().encode(JSON.stringify({ f: MAGIC, v: 2, future: { a: 1 } })))
        mem.files.set(chunkKey(seg, 1), new Uint8Array([1, 2, 3]))
        const before = new Map(mem.files)
        const s = newStore()
        fill(s, 3)
        expect(await persistWithOutcome(s)).toEqual({ kind: 'not-persisted', reason: 'foreign' })
        expect(mem.writes).toEqual([])
        expect(mem.files).toEqual(before)
    })

    test('guard: a page that cannot write, or vectors that cannot be written, have nothing to write', async () => {
        h.db = { ltmEngine: true, ltmSettings: { retrieval: 'lexical' } }
        const s = newStore()
        fill(s, 3)
        expect(await persistWithOutcome(s)).toEqual({ kind: 'nothing-to-write', reason: 'not-wanted' })
        h.db = { ltmEngine: true, ltmSettings: { retrieval: 'hybrid' } }
        resetPageStorageModeForTests()
        expect(await persistWithOutcome(s)).toEqual({ kind: 'nothing-to-write', reason: 'not-wanted' })
        setPageStorageMode({ kind: 'store2' })
        h.store = null
        expect(await persistWithOutcome(s)).toEqual({ kind: 'nothing-to-write', reason: 'not-wanted' })
        h.store = mem
        expect(io()).toEqual([0, 0, 0])
        const big = newStore(OWNER, 'chat-big')
        fill(big, 1, MAX_DIM + 1)
        expect(await persistWithOutcome(big)).toEqual({ kind: 'nothing-to-write', reason: 'unwritable' })
        expect(io()).toEqual([0, 0, 0])
        // A key whose chunk JSON passes the chunk limit cannot be packed.
        const huge = newStore(OWNER, 'chat-huge')
        huge.set({ key: 'k'.repeat(1_153_434), ordinal: 0, off: 0, text: 't' }, vecOf(1, 8))
        expect(await persistWithOutcome(huge)).toEqual({ kind: 'nothing-to-write', reason: 'unwritable' })
        expect(mem.writes).toEqual([])
        expect(huge.hasUnpersisted()).toBe(true)
    })

    test('guard: the outcome request runs on the shared chain, after the earlier requests of other chats', async () => {
        let release!: () => void
        const gate = new Promise<void>((r) => {
            release = r
        })
        let opened = false
        const segA = segOfChat()
        const store: ByteStore = {
            capabilities: mem.capabilities,
            read: (k) => mem.read(k),
            write: async (k, b, c) => {
                if (!opened && k.startsWith(folderPrefix(segA)) && k !== headKey(segA)) await gate
                return mem.write(k, b, c)
            },
            delete: (k, c) => mem.delete(k, c),
            deleteMany: (e) => mem.deleteMany(e),
            list: (p) => mem.list(p),
            has: (k) => mem.has(k),
        }
        h.store = store
        const a = newStore()
        fill(a, 3)
        const b = newStore(OWNER, 'chat-2')
        fill(b, 3)
        requestPersist(a)
        let outcome: string | null = null
        const p = persistWithOutcome(b).then((o) => {
            outcome = o.kind
        })
        await new Promise((r) => setTimeout(r, 0))
        expect(outcome).toBe(null)
        expect(readHead(segOfChat(OWNER, 'chat-2'))).toBe(null)
        expect(mem.writes).toEqual([])
        opened = true
        release()
        await p
        await flushVectorPersist()
        const segB = segOfChat(OWNER, 'chat-2')
        expect(outcome).toBe('written')
        expect(mem.writes).toEqual([chunkKey(segA, 1), headKey(segA), chunkKey(segB, 1), headKey(segB)])
    })

    test('compatibility guard: requestPersist does not remember a conflict (passes with and without the outcome type)', async () => {
        const s = newStore()
        fill(s, 3)
        requestPersist(s)
        await flushVectorPersist()
        mem.files.set(headKey(segOfChat()), encodeHead({ ...readHead()!, g: 9 }))
        fill(s, 1, 8, 10)
        requestPersist(s)
        await flushVectorPersist()
        const before = io()
        setVisibility('hidden')
        setVisibility('visible')
        const release = await holdVectorPersist()
        release()
        await flushVectorPersist()
        expect(io()).toEqual(before)
    })

    test('guard: persistWithOutcome does not remember a conflict either', async () => {
        const s = newStore()
        fill(s, 3)
        await persistWithOutcome(s)
        mem.files.set(headKey(segOfChat()), encodeHead({ ...readHead()!, g: 9 }))
        fill(s, 1, 8, 10)
        expect(await persistWithOutcome(s)).toEqual({ kind: 'not-persisted', reason: 'generation' })
        const before = io()
        setVisibility('hidden')
        setVisibility('visible')
        const release = await holdVectorPersist()
        release()
        await flushVectorPersist()
        expect(io()).toEqual(before)
    })
})
