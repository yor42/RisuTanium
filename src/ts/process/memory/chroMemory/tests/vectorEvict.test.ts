// @vitest-environment happy-dom
// Reproducers for LRU eviction: a chat's store that is evicted over the cap must persist its unpersisted rows before
// it leaves the map, and a send of that chat meanwhile must see every vector written so far. Only exports that exist
// without the idle release are imported, so this file runs against the old queue-then-dispose eviction as well.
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
import { resetInFlightForTest } from 'src/ts/process/inFlightWork'
import { DENSE_IDLE_MS, DENSE_LOAD_WAIT_MS, type DenseEmbedder, type DenseJob, type DenseStore } from 'src/ts/process/memory/chroMemory/dense'
import { scheduleDenseIndexing } from 'src/ts/process/memory/chroMemory/denseIndexer'
import { getLastChroMemoryTrace, resetChroMemoryShadowForTests, runChroMemorySafely, type ChroMemoryTrace } from 'src/ts/process/memory/chroMemory/shadow'
import { chatKeyOf, flushVectorPersist, folderPrefix, headKey, parseHead, segOf } from 'src/ts/process/memory/chroMemory/vectorPersist'
import { buildSend, conceptEmbedder, deps, paraphraseChat, type ConceptEmbedder } from 'src/ts/process/memory/chroMemory/tests/denseFixtures'

const OWNER = 'owner'
const CHAT = 'chat'
/** A chat id no scenario uses for data: sending it replaces the slot so the next send of CHAT indexes fresh text. */
const SWITCH = 'switch'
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

interface SendOpts { chatId?: string, texts?: string[], raws?: string[] }
async function send(embedder: DenseEmbedder | null, opts: SendOpts = {}): Promise<ChroMemoryTrace> {
    const b = await buildSend({ texts: opts.texts ?? chat.texts, d0: chat.d0, ownerId: OWNER, chatId: opts.chatId ?? CHAT, raws: opts.raws })
    const hand = (job: DenseJob): void => {
        lastJob = job
        scheduleDenseIndexing(job)
    }
    await runChroMemorySafely(b.args, deps({ embedder: () => ({ embedder, reason: embedder ? null : 'no-provider' }), scheduleDense: hand }).d)
    return getLastChroMemoryTrace() as ChroMemoryTrace
}
async function idle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + 2000)
    await flushVectorPersist()
}

const docCount = (e: ConceptEmbedder): number => e.documents.reduce((n, d) => n + d.length, 0)
const keyOf = (c: string): string => chatKeyOf(OWNER, c)
const seg = (c: string = CHAT): string => segOf(keyOf(c))
const readHead = (c: string = CHAT) => parseHead(mem.files.get(headKey(seg(c))) ?? null)
const chunks = (c: string) => (k: string): boolean => k.startsWith(folderPrefix(seg(c))) && k !== headKey(seg(c))
const editedUnits = (): number => lastJob!.units().filter((u) => u.text.includes('(edited)')).length

/** A byte store over `mem` whose writes to matching keys wait until `open()`. */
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
async function residentWithUnpersisted(chatId: string = CHAT): Promise<DenseStore> {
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
    return s0
}

/** CHAT holds unpersisted rows and its snapshot write is held; two more chats then push it over the cap. */
async function evictedWithHeldWrite(): Promise<{ d: ReturnType<typeof deferredStore>, tr: ChroMemoryTrace, e2: ConceptEmbedder }> {
    await residentWithUnpersisted()
    const d = deferredStore(chunks(CHAT))
    h.store = d.store
    const eb = conceptEmbedder()
    await send(eb, { chatId: 'b' })
    await send(eb, { chatId: 'c' })
    await vi.advanceTimersByTimeAsync(0)
    const e2 = conceptEmbedder()
    const tr = await send(e2, { texts: EDITED7, raws: chat.texts })
    return { d, tr, e2 }
}

describe('eviction reproducers', () => {
    test('E1: a send during an evicted chat\'s persist sees every vector written so far', async () => {
        const { d, tr, e2 } = await evictedWithHeldWrite()
        expect(tr.dense?.vectors).toBe(30)
        d.open()
        await idle()
        expect(docCount(e2)).toBe(0)
    })

    test('E2: the next persist after an eviction is not skipped and nothing is embedded twice', async () => {
        const { d } = await evictedWithHeldWrite()
        d.open()
        await idle()
        await send(null, { chatId: SWITCH })
        const e3 = conceptEmbedder()
        await send(e3, { texts: EDITED79, raws: chat.texts })
        expect(lastJob!.units()[9].text.endsWith('(edited)')).toBe(true)
        expect(editedUnits()).toBe(2)
        await idle()
        expect(docCount(e3)).toBe(1)
        expect(readHead()?.g).toBe(3)
        resetChroMemoryShadowForTests()
        h.store = mem
        const e4 = conceptEmbedder()
        await send(e4, { texts: EDITED79, raws: chat.texts })
        await idle()
        expect(docCount(e4)).toBe(0)
    })
})
