// @vitest-environment happy-dom
// The idle release of a chat's dense store: it persists before it disposes, never takes a store a send holds, and
// leaves every vector either in the live store or on disk. Vectors come from the real indexer and the real persist path.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    db: { ltmEngine: true as boolean | undefined, ltmSettings: { retrieval: 'hybrid' } as unknown },
    store: null as unknown,
}))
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
import { beginInFlight, resetInFlightForTest } from 'src/ts/process/inFlightWork'
import { DENSE_EVICT_RETRY_MS, DENSE_IDLE_MS, DENSE_LOAD_WAIT_MS, DENSE_RELEASE_IDLE_MS, PAUSE_AUTH_MS, currentDensePause, type DenseEmbedder, type DenseJob, type DenseStore } from 'src/ts/process/memory/chroMemory/dense'
import { scheduleDenseIndexing } from 'src/ts/process/memory/chroMemory/denseIndexer'
import { denseStoreKeysForTests, discardChroMemoryIndex, getLastChroMemoryTrace, releaseChroMemoryPrefetch, resetChroMemoryShadowForTests, runChroMemorySafely, type ChroMemoryTrace } from 'src/ts/process/memory/chroMemory/shadow'
import * as vectorPersist from 'src/ts/process/memory/chroMemory/vectorPersist'
import { chatKeyOf, flushVectorPersist, folderPrefix, headKey, holdVectorPersist, loadPersisted, parseHead, segOf } from 'src/ts/process/memory/chroMemory/vectorPersist'
import { buildSend, conceptEmbedder, conceptVector, deps, len, paraphraseChat, type ConceptEmbedder } from 'src/ts/process/memory/chroMemory/tests/denseFixtures'

const OWNER = 'owner'
const CHAT = 'chat'
/** A chat id no scenario uses for data: sending it replaces the slot so the next send of CHAT indexes fresh text. */
const SWITCH = 'switch'
const N = DENSE_RELEASE_IDLE_MS
const R = DENSE_EVICT_RETRY_MS
const chat = paraphraseChat('My puppy chewed the sofa again yesterday.', 'Remind me about the dog', { targetAt: 5 })
const EDITED7 = chat.texts.slice()
EDITED7[7] = `${EDITED7[7]} (edited)`
const EDITED79 = EDITED7.slice()
EDITED79[9] = `${EDITED79[9]} (edited)`

let mem: MemoryByteStore
let lastJob: DenseJob | null = null

beforeEach(() => {
    mem = createMemoryByteStore()
    h.store = mem
    h.db = { ltmEngine: true, ltmSettings: { retrieval: 'hybrid' } }
    setPageStorageMode({ kind: 'store2' })
    resetInFlightForTest()
    resetChroMemoryShadowForTests()
    lastJob = null
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
    setVisibility('visible')
    resetChroMemoryShadowForTests()
    resetInFlightForTest()
    resetPageStorageModeForTests()
    h.store = null
    vi.useRealTimers()
    vi.restoreAllMocks()
})

function setVisibility(state: 'visible' | 'hidden'): void {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
}

interface SendOpts { chatId?: string, texts?: string[], raws?: string[], countBlock?: (b: string) => Promise<number> }
async function send(embedder: DenseEmbedder | null, opts: SendOpts = {}): Promise<ChroMemoryTrace> {
    const b = await buildSend({ texts: opts.texts ?? chat.texts, d0: chat.d0, ownerId: OWNER, chatId: opts.chatId ?? CHAT, raws: opts.raws })
    const hand = (job: DenseJob): void => {
        lastJob = job
        scheduleDenseIndexing(job)
    }
    const over: Parameters<typeof deps>[0] = { embedder: () => ({ embedder, reason: embedder ? null : 'no-provider' }), scheduleDense: hand }
    if (opts.countBlock) over.countBlock = opts.countBlock
    await runChroMemorySafely(b.args, deps(over).d)
    return getLastChroMemoryTrace() as ChroMemoryTrace
}
/** A send whose dense step may wait on a gated load: the timers run while the send is pending. */
async function sendWaiting(embedder: DenseEmbedder, opts: SendOpts = {}): Promise<ChroMemoryTrace> {
    const pending = send(embedder, opts)
    await vi.advanceTimersByTimeAsync(DENSE_LOAD_WAIT_MS + 1)
    return await pending
}
async function idle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + 2000)
    await flushVectorPersist()
}
async function settle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0)
    await flushVectorPersist()
    await vi.advanceTimersByTimeAsync(0)
}
async function to(t: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(t - Date.now())
}

const docCount = (e: ConceptEmbedder): number => e.documents.reduce((n, d) => n + d.length, 0)
const keyOf = (c: string): string => chatKeyOf(OWNER, c)
const seg = (c: string = CHAT): string => segOf(keyOf(c))
const readHead = (c: string = CHAT) => parseHead(mem.files.get(headKey(seg(c))) ?? null)
const chunks = (c: string) => (k: string): boolean => k.startsWith(folderPrefix(seg(c))) && k !== headKey(seg(c))
const head = (c: string) => (k: string): boolean => k === headKey(seg(c))
const unit = (i: number) => lastJob!.units()[i]
const editedUnits = (): number => lastJob!.units().filter((u) => u.text.includes('(edited)')).length
const resident = (c: string = CHAT): boolean => denseStoreKeysForTests().includes(keyOf(c))
const listsOf = (c: string): number => mem.lists.filter((p) => p === folderPrefix(seg(c))).length

/** A byte store over `mem` whose writes to matching keys wait until `open()`; `held()` counts the waiting writes. */
function deferredStore(pred: (k: string) => boolean): { store: ByteStore, open(): void, held(): number } {
    let opened = false
    let release!: () => void
    const gate = new Promise<void>((r) => {
        release = r
    })
    let held = 0
    const store: ByteStore = {
        capabilities: mem.capabilities,
        read: (k) => mem.read(k),
        write: async (k, bytes, cond) => {
            if (pred(k) && !opened) {
                held++
                await gate
                held--
            }
            return mem.write(k, bytes, cond)
        },
        delete: (k, cond) => mem.delete(k, cond),
        deleteMany: (entries) => mem.deleteMany(entries),
        list: (prefix) => mem.list(prefix),
        has: (k) => mem.has(k),
    }
    return { store, open: () => { opened = true; release() }, held: () => held }
}

/** A store whose reads wait for `open()`. */
function gatedStore(): { store: ByteStore, open(): void } {
    let open!: () => void
    const gate = new Promise<void>((resolve) => {
        open = resolve
    })
    const store: ByteStore = {
        capabilities: mem.capabilities,
        read: async (key) => {
            await gate
            return mem.read(key)
        },
        write: (key, bytes, cond) => mem.write(key, bytes, cond),
        delete: (key, cond) => mem.delete(key, cond),
        deleteMany: (entries) => mem.deleteMany(entries),
        list: (prefix) => mem.list(prefix),
        has: (key) => mem.has(key),
    }
    return { store, open }
}

/** Replaces `store.dispose` with a spy that records the last write at the moment of the call. */
function disposeSpy(store: DenseStore): { calls(): number, atDispose(): string | undefined } {
    let calls = 0
    let atDispose: string | undefined
    const orig = store.dispose.bind(store)
    vi.spyOn(store, 'dispose').mockImplementation(() => {
        atDispose = mem.writes.at(-1)
        calls++
        orig()
    })
    return { calls: () => calls, atDispose: () => atDispose }
}

async function firstSession(chatId: string = CHAT): Promise<ConceptEmbedder> {
    const e = conceptEmbedder()
    await send(e, { chatId })
    await idle()
    expect(docCount(e)).toBe(30)
    expect(readHead(chatId)?.g).toBe(1)
    return e
}

/**
 * A resident store holding one embedded edit that never reached disk: the head is at g=1 with the old vector of
 * unit 7, memory holds the new one. The slot switch makes the edited send index fresh text.
 */
async function residentWithUnpersisted(chatId: string = CHAT): Promise<{ s0: DenseStore, W: number, tE: number }> {
    await firstSession(chatId)
    const s0 = lastJob!.store
    expect(s0.hasUnpersisted()).toBe(false)
    mem.failWrite = (k) => (k.startsWith(folderPrefix(seg(chatId))) ? new Error('synthetic') : null)
    const sw = await send(null, { chatId: SWITCH })
    expect(sw.chatKey).toBe(keyOf(SWITCH))
    expect(sw.rebuildCause).toBe('chat-switch')
    const warnsBefore = vi.mocked(console.warn).mock.calls.length
    const e1 = conceptEmbedder()
    const tr = await send(e1, { chatId, texts: EDITED7, raws: chat.texts })
    const tE = Date.now()
    expect(tr.rebuildCause).toBe('chat-switch')
    expect(lastJob!.store).toBe(s0)
    expect(lastJob!.units()[7].text.endsWith('(edited)')).toBe(true)
    expect(editedUnits()).toBe(1)
    await idle()
    mem.failWrite = null
    expect(docCount(e1)).toBe(1)
    expect(readHead(chatId)?.g).toBe(1)
    expect(s0.hasUnpersisted()).toBe(true)
    expect(s0.disposed).toBe(false)
    expect(vi.mocked(console.warn).mock.calls.length - warnsBefore).toBe(1)
    return { s0, W: s0.lastWriteAt, tE }
}

/** The release attempt of `residentWithUnpersisted` has started and its chunk write is held. */
async function heldChunkAttempt(): Promise<{ s0: DenseStore, W: number, d: ReturnType<typeof deferredStore> }> {
    const { s0, W } = await residentWithUnpersisted()
    const d = deferredStore(chunks(CHAT))
    h.store = d.store
    await to(W + N + 1)
    await vi.advanceTimersByTimeAsync(0)
    expect(d.held()).toBe(1)
    expect(resident()).toBe(true)
    expect(s0.disposed).toBe(false)
    return { s0, W, d }
}

describe('the idle release', () => {
    test('guard: leaving a chat keeps a used store; it is released N after the last use; a use resets the time', async () => {
        const e = conceptEmbedder()
        await send(e)
        await idle()
        const s = lastJob!.store
        releaseChroMemoryPrefetch(OWNER, CHAT)
        expect(s.disposed).toBe(false)
        expect(resident()).toBe(true)

        const W = s.lastWriteAt
        await to(W + N - 1000)
        const e2 = conceptEmbedder()
        await send(e2)
        const tUse = Date.now()
        await to(tUse + N - 1000)
        expect(s.disposed).toBe(false)
        expect(resident()).toBe(true)
        expect(s.lastWriteAt).toBe(W)
        await vi.advanceTimersByTimeAsync(2000)
        await settle()
        expect(docCount(e2)).toBe(0)
        expect(s.disposed).toBe(true)
        expect(resident()).toBe(false)
    })

    test('guard: a send that holds the key blocks the release however long it takes', async () => {
        await send(conceptEmbedder())
        await idle()
        const s = lastJob!.store
        await to(s.lastWriteAt + N - 1000)
        let resolveHold!: () => void
        const hold = new Promise<void>((r) => {
            resolveHold = r
        })
        const countBlock = vi.fn(async (b: string) => {
            await hold
            return len(b) + 3
        })
        const pending = send(conceptEmbedder(), { countBlock })
        await vi.advanceTimersByTimeAsync(0)
        expect(countBlock).toHaveBeenCalled()
        await to(s.lastWriteAt + 2 * N)
        expect(s.disposed).toBe(false)
        expect(resident()).toBe(true)
        resolveHold()
        const tr = await pending
        expect(tr.dense?.state).toBe('ready')
        await settle()
        expect(s.disposed).toBe(false)
        await to(Date.now() + N + 1)
        await settle()
        expect(s.disposed).toBe(true)
        expect(resident()).toBe(false)
    })

    test('guard: the store is released N after the last vector write, not 2N', async () => {
        await send(conceptEmbedder())
        const tS = Date.now()
        await idle()
        const s = lastJob!.store
        const W = s.lastWriteAt
        expect(W).toBeGreaterThan(tS)
        await to(W + N - 1)
        expect(s.disposed).toBe(false)
        expect(resident()).toBe(true)
        await to(W + N + 1)
        await settle()
        expect(s.disposed).toBe(true)
        expect(resident()).toBe(false)
    })

    test('guard: a send during a held release reuses the live store and cancels the release (same slot)', async () => {
        const { s0, d } = await heldChunkAttempt()
        const e2 = conceptEmbedder()
        const tr = await send(e2, { texts: EDITED7, raws: chat.texts })
        expect(lastJob!.store).toBe(s0)
        expect(tr.dense?.vectors).toBe(30)
        expect(tr.dense?.state).toBe('ready')
        d.open()
        await settle()
        expect(s0.disposed).toBe(false)
        expect(resident()).toBe(true)
        await idle()
        expect(docCount(e2)).toBe(0)
        await to(Date.now() + N + 1)
        await settle()
        expect(s0.disposed).toBe(true)
        expect(readHead()?.g).toBe(2)
    })

    test('guard: a send during a held release reuses the live store through a new slot', async () => {
        const { s0, W } = await residentWithUnpersisted()
        const eo = conceptEmbedder()
        await send(eo, { chatId: 'other' })
        await idle()
        // The other chat's own release is due after the one under test.
        expect(lastJob!.store.lastWriteAt + N).toBeGreaterThan(W + N + 1)
        const d = deferredStore(chunks(CHAT))
        h.store = d.store
        await to(W + N + 1)
        await vi.advanceTimersByTimeAsync(0)
        expect(d.held()).toBe(1)
        const e2 = conceptEmbedder()
        const tr = await send(e2, { texts: EDITED7, raws: chat.texts })
        expect(tr.rebuildCause).toBe('chat-switch')
        expect(lastJob!.store).toBe(s0)
        expect(tr.dense?.vectors).toBe(30)
        expect(tr.dense?.state).toBe('ready')
        d.open()
        await settle()
        expect(s0.disposed).toBe(false)
        expect(resident()).toBe(true)
        await idle()
        expect(docCount(e2)).toBe(0)
    })

    test('guard: a send after a completed release reads everything from disk', async () => {
        const { s0, W } = await residentWithUnpersisted()
        await to(W + N + 1)
        await settle()
        expect(s0.disposed).toBe(true)
        expect(resident()).toBe(false)
        expect(readHead()?.g).toBe(2)
        const e2 = conceptEmbedder()
        const tr = await send(e2, { texts: EDITED7, raws: chat.texts })
        expect(tr.dense?.vectors).toBe(30)
        expect(tr.dense?.state).toBe('ready')
        expect(lastJob!.store).not.toBe(s0)
        await idle()
        expect(docCount(e2)).toBe(0)
    })

    test('guard: the key leaves only after the head is written', async () => {
        const { s0, W } = await residentWithUnpersisted()
        const spy = disposeSpy(s0)
        const d = deferredStore(head(CHAT))
        h.store = d.store
        await to(W + N + 1)
        await vi.advanceTimersByTimeAsync(0)
        expect(d.held()).toBe(1)
        expect(chunks(CHAT)(mem.writes.at(-1)!)).toBe(true)
        expect(resident()).toBe(true)
        expect(s0.disposed).toBe(false)
        expect(spy.calls()).toBe(0)
        d.open()
        await settle()
        expect(spy.calls()).toBe(1)
        expect(spy.atDispose()).toBe(headKey(seg()))
        expect(resident()).toBe(false)
    })

    test('guard: no older persist lands over a newer one after a send that reused the store (same slot)', async () => {
        const { s0, d } = await heldChunkAttempt()
        await send(conceptEmbedder(), { texts: EDITED7, raws: chat.texts })
        d.open()
        await settle()
        expect(s0.disposed).toBe(false)
        await send(null, { chatId: SWITCH })
        const e = conceptEmbedder()
        const tr = await send(e, { texts: EDITED79, raws: chat.texts })
        expect(tr.rebuildCause).toBe('chat-switch')
        expect(lastJob!.store).toBe(s0)
        expect(lastJob!.units()[9].text.endsWith('(edited)')).toBe(true)
        expect(editedUnits()).toBe(2)
        await idle()
        expect(docCount(e)).toBe(1)
        expect(readHead()?.g).toBe(3)
        resetChroMemoryShadowForTests()
        h.store = mem
        const e3 = conceptEmbedder()
        await send(e3, { texts: EDITED79, raws: chat.texts })
        await idle()
        expect(docCount(e3)).toBe(0)
    })

    test('guard: no older persist lands over a newer one after a release and a fresh store', async () => {
        const { W } = await residentWithUnpersisted()
        await to(W + N + 1)
        await settle()
        expect(resident()).toBe(false)
        await send(conceptEmbedder(), { texts: EDITED7, raws: chat.texts })
        const s1 = lastJob!.store
        await idle()
        await send(null, { chatId: SWITCH })
        const e = conceptEmbedder()
        await send(e, { texts: EDITED79, raws: chat.texts })
        expect(lastJob!.store).toBe(s1)
        expect(lastJob!.units()[9].text.endsWith('(edited)')).toBe(true)
        await idle()
        expect(docCount(e)).toBe(1)
        expect(readHead()?.g).toBe(3)
        resetChroMemoryShadowForTests()
        h.store = mem
        const e3 = conceptEmbedder()
        await send(e3, { texts: EDITED79, raws: chat.texts })
        await idle()
        expect(docCount(e3)).toBe(0)
    })

    test('guard: the next persist is not skipped after a release that reused the store through a new slot', async () => {
        const { s0, W } = await residentWithUnpersisted()
        await send(conceptEmbedder(), { chatId: 'other' })
        await idle()
        const d = deferredStore(chunks(CHAT))
        h.store = d.store
        await to(W + N + 1)
        await vi.advanceTimersByTimeAsync(0)
        expect(d.held()).toBe(1)
        await send(conceptEmbedder(), { texts: EDITED7, raws: chat.texts })
        expect(lastJob!.store).toBe(s0)
        d.open()
        await settle()
        expect(s0.disposed).toBe(false)
        await send(null, { chatId: SWITCH })
        const e = conceptEmbedder()
        await send(e, { texts: EDITED79, raws: chat.texts })
        expect(lastJob!.store).toBe(s0)
        expect(lastJob!.units()[9].text.endsWith('(edited)')).toBe(true)
        await idle()
        expect(readHead()?.g).toBe(3)
        resetChroMemoryShadowForTests()
        h.store = mem
        const e3 = conceptEmbedder()
        await send(e3, { texts: EDITED79, raws: chat.texts })
        await idle()
        expect(docCount(e3)).toBe(0)
    })

    test('guard: a hidden page keeps a store with unpersisted rows resident until it is visible again', async () => {
        const { s0, W } = await residentWithUnpersisted()
        setVisibility('hidden')
        const w = mem.writes.length
        await to(W + N + 1)
        await settle()
        expect(s0.disposed).toBe(false)
        expect(resident()).toBe(true)
        expect(mem.writes.length).toBe(w)
        // A deferred attempt is retried only after a full N, not on every timer tick.
        const attempts = vi.spyOn(vectorPersist, 'persistWithOutcome')
        await vi.advanceTimersByTimeAsync(N / 2)
        await settle()
        expect(attempts).not.toHaveBeenCalled()
        setVisibility('visible')
        await settle()
        expect(readHead()?.g).toBe(2)
        await to(Date.now() + N + 1)
        await settle()
        expect(s0.disposed).toBe(true)
        expect(resident()).toBe(false)
    })

    test('guard: a persist hold keeps a store with unpersisted rows resident until it is released', async () => {
        const { s0, W } = await residentWithUnpersisted()
        const release = await holdVectorPersist()
        const w = mem.writes.length
        await to(W + N + 1)
        await settle()
        expect(s0.disposed).toBe(false)
        expect(resident()).toBe(true)
        expect(mem.writes.length).toBe(w)
        // A deferred attempt is retried only after a full N, not on every timer tick.
        const attempts = vi.spyOn(vectorPersist, 'persistWithOutcome')
        await vi.advanceTimersByTimeAsync(N / 2)
        await settle()
        expect(attempts).not.toHaveBeenCalled()
        release()
        await settle()
        expect(readHead()?.g).toBe(2)
        await to(Date.now() + N + 1)
        await settle()
        expect(s0.disposed).toBe(true)
        expect(resident()).toBe(false)
    })

    test('guard: a failing persist keeps the store resident and the next attempt writes it', async () => {
        const { s0, W } = await residentWithUnpersisted()
        mem.failWrite = (k) => (k.startsWith(folderPrefix(seg())) ? new Error('synthetic') : null)
        await to(W + N + 1)
        await settle()
        expect(s0.disposed).toBe(false)
        expect(resident()).toBe(true)
        expect(readHead()?.g).toBe(1)
        // The next attempt waits a full N: a failed attempt does not retry on every timer tick.
        const lists = listsOf(CHAT)
        await vi.advanceTimersByTimeAsync(N / 2)
        await settle()
        expect(listsOf(CHAT)).toBe(lists)
        mem.failWrite = null
        await to(Date.now() + N + 1)
        await settle()
        expect(readHead()?.g).toBe(2)
        expect(s0.disposed).toBe(true)
        expect(resident()).toBe(false)
    })

    test('diagnostic: killed while the head write is held, the folder stays at its previous head and recovers', async () => {
        const { W } = await residentWithUnpersisted()
        const d = deferredStore(head(CHAT))
        h.store = d.store
        await to(W + N + 1)
        await vi.advanceTimersByTimeAsync(0)
        expect(d.held()).toBe(1)
        resetChroMemoryShadowForTests()
        h.store = mem
        const e2 = conceptEmbedder()
        const tr = await send(e2, { texts: EDITED7, raws: chat.texts })
        expect(readHead()?.g).toBe(1)
        expect(tr.dense?.vectors).toBe(29)
        await idle()
        expect(docCount(e2)).toBe(1)
        expect(readHead()?.g).toBe(2)
        resetChroMemoryShadowForTests()
        h.store = mem
        const e3 = conceptEmbedder()
        await send(e3, { texts: EDITED7, raws: chat.texts })
        await idle()
        expect(docCount(e3)).toBe(0)
    })

    test('guard: a vector write during the release cancels it and moves the due time', async () => {
        {
            const { s0, W } = await residentWithUnpersisted()
            const d = deferredStore(head(CHAT))
            h.store = d.store
            await to(W + N + 1)
            await vi.advanceTimersByTimeAsync(0)
            expect(d.held()).toBe(1)
            s0.set(unit(11), conceptVector(unit(11).text))
            d.open()
            await settle()
            expect(s0.disposed).toBe(false)
            expect(resident()).toBe(true)
            await to(s0.lastWriteAt + N + 1)
            await settle()
            expect(readHead()?.g).toBe(3)
            expect(s0.disposed).toBe(true)
            expect(resident()).toBe(false)
            resetChroMemoryShadowForTests()
            h.store = mem
            const e = conceptEmbedder()
            await send(e, { texts: EDITED7, raws: chat.texts })
            await idle()
            expect(docCount(e)).toBe(0)
        }
        resetChroMemoryShadowForTests()
        h.store = mem
        {
            await send(conceptEmbedder())
            await idle()
            const s0 = lastJob!.store
            const W = s0.lastWriteAt
            await to(W + N - 1000)
            s0.set(unit(11), conceptVector(unit(11).text))
            expect(s0.lastWriteAt).toBe(W + N - 1000)
            await to(W + N + 1)
            await settle()
            expect(s0.disposed).toBe(false)
            expect(resident()).toBe(true)
            await to(s0.lastWriteAt + N + 1)
            await settle()
            expect(s0.disposed).toBe(true)
            expect(resident()).toBe(false)
        }
    })

    test('guard: a discard during a held release leaves the new store alone and releases it N after its own use', async () => {
        const { s0, d } = await heldChunkAttempt()
        discardChroMemoryIndex(keyOf(CHAT))
        const tr = await send(conceptEmbedder())
        const tS1 = Date.now()
        const s1 = lastJob!.store
        expect(s1).not.toBe(s0)
        expect(tr.dense?.vectors).toBe(30)
        const spy = disposeSpy(s1)
        d.open()
        await settle()
        expect(mem.deletes).toContain(headKey(seg()))
        expect(s1.disposed).toBe(false)
        expect(resident()).toBe(true)
        await to(tS1 + N - 1000)
        expect(s1.disposed).toBe(false)
        await to(Math.max(tS1, s1.lastWriteAt) + N + 1)
        await settle()
        expect(s1.disposed).toBe(true)
        expect(spy.calls()).toBe(1)
        expect(resident()).toBe(false)
    })

    test('guard: an evicting store whose persist keeps failing is retried every R, and released once it writes', async () => {
        {
            const { s0: sa } = await residentWithUnpersisted('a')
            mem.failWrite = (k) => (k.startsWith(folderPrefix(seg('a'))) ? new Error('synthetic') : null)
            await send(conceptEmbedder(), { chatId: 'b' })
            await send(conceptEmbedder(), { chatId: 'c' })
            const L = listsOf('a')
            await vi.advanceTimersByTimeAsync(1000)
            expect(listsOf('a')).toBe(L + 1)
            expect(sa.disposed).toBe(false)
            await vi.advanceTimersByTimeAsync(R)
            expect(listsOf('a')).toBe(L + 2)
            mem.failWrite = null
            await vi.advanceTimersByTimeAsync(R)
            await settle()
            expect(readHead('a')?.g).toBe(2)
            expect(sa.disposed).toBe(true)
            expect(denseStoreKeysForTests()).toEqual([keyOf('b'), keyOf('c')])
        }
    })

    test('guard: an evicting store that is not loaded keeps its rows until the read ends, then persists and is released', async () => {
        const g = gatedStore()
        h.store = g.store
        const ea = conceptEmbedder()
        const ta = await sendWaiting(ea, { chatId: 'a' })
        const sa = lastJob!.store
        expect(sa.loaded).toBe(false)
        expect(ta.dense?.state).toBe('building')
        sa.set(unit(0), conceptVector(unit(0).text))
        expect(sa.hasUnpersisted()).toBe(true)
        await sendWaiting(conceptEmbedder(), { chatId: 'b' })
        await sendWaiting(conceptEmbedder(), { chatId: 'c' })
        await vi.advanceTimersByTimeAsync(1000)
        expect(sa.disposed).toBe(false)
        expect(denseStoreKeysForTests()).toContain(keyOf('a'))
        g.open()
        await settle()
        await vi.advanceTimersByTimeAsync(R)
        await settle()
        const loaded = await loadPersisted(mem, { owner: OWNER, chat: 'a', modelKey: 'concept-v1' })
        expect(loaded.rows.some((r) => r.key === unit(0).key)).toBe(true)
        expect(sa.disposed).toBe(true)
    })

    test('guard: a clean store is released on a hidden page without any store I/O', async () => {
        await firstSession()
        const s0 = lastJob!.store
        expect(s0.hasUnpersisted()).toBe(false)
        const W = s0.lastWriteAt
        setVisibility('hidden')
        const io = [mem.lists.length, mem.reads.length, mem.writes.length]
        await to(W + N + 1)
        await settle()
        expect(s0.disposed).toBe(true)
        expect(resident()).toBe(false)
        expect([mem.lists.length, mem.reads.length, mem.writes.length]).toEqual(io)
    })

    test('guard: a use cancels an eviction and the cap marks another chat instead', async () => {
        const { s0 } = await residentWithUnpersisted()
        const d = deferredStore(chunks(CHAT))
        h.store = d.store
        await send(conceptEmbedder(), { chatId: 'b' })
        const sb = lastJob!.store
        await send(conceptEmbedder(), { chatId: 'c' })
        await vi.advanceTimersByTimeAsync(0)
        expect(d.held()).toBe(1)
        const tr = await send(conceptEmbedder(), { texts: EDITED7, raws: chat.texts })
        expect(tr.dense?.vectors).toBe(30)
        d.open()
        await settle()
        await vi.advanceTimersByTimeAsync(R + 1)
        await settle()
        expect(s0.disposed).toBe(false)
        expect(denseStoreKeysForTests()).toEqual([keyOf('c'), keyOf(CHAT)])
        expect(sb.disposed).toBe(true)
    })

    test('guard: an idle release during an auth pause ends that chat\'s indexer job; the next send resumes indexing from disk', async () => {
        await firstSession()
        const s0 = lastJob!.store
        const calls: string[][] = []
        const bad: DenseEmbedder = {
            modelKey: 'concept-v1',
            embedQuery: async (t) => conceptVector(t),
            embedDocuments: async (texts) => {
                calls.push(texts)
                throw new Error('{"error":{"code":"invalid_api_key"}}')
            },
        }
        const end = beginInFlight('chat', { target: { chaId: OWNER, chatId: CHAT } })
        const sw = await send(null, { chatId: SWITCH })
        expect(sw.rebuildCause).toBe('chat-switch')
        const tr = await send(bad, { texts: EDITED7, raws: chat.texts })
        const tS = Date.now()
        end()
        expect(tr.rebuildCause).toBe('chat-switch')
        expect(lastJob!.store).toBe(s0)
        expect(lastJob!.units()[7].text.endsWith('(edited)')).toBe(true)
        await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS - 1)
        expect(calls).toHaveLength(0)
        await vi.advanceTimersByTimeAsync(1)
        expect(calls).toHaveLength(1)
        expect(calls[0]).toHaveLength(1)
        expect(currentDensePause()?.until).toBe(tS + DENSE_IDLE_MS + PAUSE_AUTH_MS)
        await vi.advanceTimersByTimeAsync(2000)
        await flushVectorPersist()
        expect(calls).toHaveLength(1)
        expect(s0.hasUnpersisted()).toBe(false)
        const w0 = mem.writes.length
        await to(tS + N + 1)
        await settle()
        expect(s0.disposed).toBe(true)
        expect(resident()).toBe(false)
        expect(mem.writes.length).toBe(w0)
        await vi.advanceTimersByTimeAsync(PAUSE_AUTH_MS)
        expect(calls).toHaveLength(1)
        const e2 = conceptEmbedder()
        const tr2 = await send(e2, { texts: EDITED7, raws: chat.texts })
        expect(lastJob!.store).not.toBe(s0)
        expect(tr2.dense?.vectors).toBe(29)
        await idle()
        expect(docCount(e2)).toBe(1)
        expect(readHead()?.g).toBe(2)
    })
})
