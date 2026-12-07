// @vitest-environment happy-dom
/**
 * The background lore vector fill and the source the recall step reads (`createLoreVectorFill`): it embeds entries only at
 * idle, loads the stored folder before it computes what is missing, honours the persistence modes, stops after three
 * failed runs and never loops on exits that do not change the work.
 *
 * Labels: every test is a guard for new behaviour (new module; none can fail on the base for a defect). The mutants
 * named in the plan (M6, M11-M15, M21, M22, M31-M42, M45, M46, M51, M57-M62, M67-M69, M70, M73-M75) are the evidence the
 * assertions bite.
 *   G6 send path / quiet        G7 model identity        G8 content change (N4)      G9 cap, bounded runs, stale token
 *   G12 model switch mid-batch  G17 three failures       G18 persist-failed          G19 read-only
 *   G20 no store / pending      G28 embed-token deferral G35 hung load and reset     RG-L restart with stored rows (N1)
 *   E3 bounded calls            E4 memory-only cap       RG-L (f) A, B, A before the first load settles
 *
 * API shapes the tests assume (the implementation must match or the tests adapt):
 *  - `createLoreVectorFill(cache, { embedder })` returns `{ prepare, lookup, noteQueryDim, request, noteMissing, trackQuery,
 *    resetForTests }`; `request({ ownerKey, entries, moduleOwners, linkedIds, modelKey, fingerprint })`.
 *  - `prepare(modelKey)` returns `{ storage, loaded, stopped, busy, capped, queryPending }`.
 *  - Time is faked through setTimeout, clearTimeout and Date only; the cache uses its default store and mode deps, which
 *    follow `injectAppStore` and `setPageStorageMode`.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { beginInFlight, resetInFlightForTest } from '../../../inFlightWork'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { injectAppStore } from 'src/ts/storage/store/appStore'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import {
    DENSE_BATCH_TIMEOUT_MS,
    DENSE_IDLE_MS,
    DENSE_READY_WAIT_MS,
    PAUSE_ERROR_MS,
    currentDensePause,
    resetDensePauseForTests,
    type DenseEmbedder,
    type DenseEmbedderResult,
} from '../dense'
import { loreFingerprint } from '../loreIndex'
import type { LoreRecallEntry } from '../loreRecall'
import { LORE_VECTORS_PREFIX, createLoreVectorCache } from '../loreVectors'
import { createLoreVectorFill } from '../loreVectorFill'
import { rawHash } from '../records'
import { conceptEmbedder, conceptVector, type ConceptEmbedder } from './denseFixtures'

// The real app store module is loaded by the cache; these two keep its import graph from starting parser and module work.
vi.mock('src/ts/parser/parser.svelte', () => ({ risuChatParser: (text: string) => text }))
vi.mock('src/ts/process/modules', () => ({ moduleUpdate: () => {}, getModules: () => [] }))

const M = 'concept-v1'
const N = 'concept-v2'
const ROW_BYTES = 64 * 4
let mem: MemoryByteStore
let live: ReturnType<typeof createLoreVectorFill> | null = null

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    mem = createMemoryByteStore()
    injectAppStore(mem, 'tauri')
    setPageStorageMode({ kind: 'store2' })
    resetInFlightForTest()
    resetDensePauseForTests()
})
afterEach(() => {
    live?.resetForTests()
    live = null
    injectAppStore(null)
    resetPageStorageModeForTests()
    resetInFlightForTest()
    resetDensePauseForTests()
    vi.useRealTimers()
    vi.restoreAllMocks()
})

const bodyOf = (tag: string, i: number): string => `${tag} puppy dog note number ${i}`
function entriesOf(n: number, tag = 'e'): LoreRecallEntry[] {
    return Array.from({ length: n }, (_, i) => ({ key: `key-${tag}${i}`, content: bodyOf(tag, i), id: `${tag}${i}`, mode: 'normal' }))
}
function reqOf(entries: LoreRecallEntry[], modelKey = M, ownerKey = 'owner') {
    const view = { entries, characterCount: entries.length, chatCount: 0, moduleOwners: [] as string[] }
    return { ownerKey, entries, moduleOwners: [] as string[], linkedIds: new Set<string>(), modelKey, fingerprint: loreFingerprint(view) }
}
const idle = async (extra = 1000): Promise<void> => { await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + extra) }
const settle = async (ms = 50): Promise<void> => { await vi.advanceTimersByTimeAsync(ms) }
const countRows = (emb: ConceptEmbedder): number => emb.documents.reduce((s, b) => s + b.length, 0)

interface World {
    fill: ReturnType<typeof createLoreVectorFill>
    cache: ReturnType<typeof createLoreVectorCache>
    emb(model?: string): ConceptEmbedder
    use(model: string): void
    /** How many times a run asked for the embedder; every run asks once at its start. */
    runs(): number
    setEmbedder(e: DenseEmbedder | null): void
    begin(es: LoreRecallEntry[], model?: string, owner?: string): void
}

function world(cacheOver: Record<string, unknown> = {}): World {
    const embs = new Map<string, ConceptEmbedder>()
    const get = (m: string): ConceptEmbedder => {
        let e = embs.get(m)
        if (!e) {
            e = conceptEmbedder(m)
            embs.set(m, e)
        }
        return e
    }
    let current = M
    let override: DenseEmbedder | null = null
    let asked = 0
    const cache = createLoreVectorCache({ hidden: () => false, ...cacheOver })
    const fill = createLoreVectorFill(cache, {
        embedder: (): DenseEmbedderResult => {
            asked++
            return { embedder: override ?? get(current), reason: null }
        },
    })
    live = fill
    return {
        fill,
        cache,
        emb: (m = current) => get(m),
        runs: () => asked,
        use: (m) => { current = m },
        setEmbedder: (e) => { override = e },
        begin(es, model = current, owner = 'owner') {
            current = model
            fill.prepare(model)
            fill.request(reqOf(es, model, owner))
        },
    }
}

/** Rows stored by the real writer, one chunk per call, under the page's store. */
async function store(model: string, bodies: string[], at: number): Promise<void> {
    const w = createLoreVectorCache({ now: () => at, hidden: () => false })
    await w.open(model)
    w.add(model, bodies.map((b) => ({ textHash: rawHash(b), vec: conceptVector(b) })))
    await w.persist()
    await settle()
    for (const log of [mem.lists, mem.reads, mem.writes, mem.deletes]) log.length = 0
}

function gateReads(): () => void {
    let open: () => void = () => {}
    const p = new Promise<void>((r) => { open = r })
    const real = mem.read.bind(mem)
    mem.read = async (key: string) => {
        await p
        return real(key)
    }
    return open
}

function v1KeysUnder(model: string): string[] {
    const seg = rawHash(model).replace(/:/g, '-')
    return [...mem.files.keys()].filter((k) => k.startsWith(`${LORE_VECTORS_PREFIX}${seg}/`))
}

describe('G6 entries are embedded only in the background, at idle', () => {
    test('request never embeds; a live chat holds the fill; it runs once the chat has been quiet for DENSE_IDLE_MS', async () => {
        const w = world()
        const es = entriesOf(20)
        const endChat = beginInFlight('chat', { target: { chaId: 'c', chatId: 'x' } })
        w.begin(es)
        expect(w.emb().documents).toHaveLength(0)
        await settle()
        expect(w.emb().documents).toHaveLength(0)
        await vi.advanceTimersByTimeAsync(5 * DENSE_IDLE_MS)
        expect(w.emb().documents).toHaveLength(0)
        endChat()
        await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS - 1000)
        expect(w.emb().documents).toHaveLength(0)
        await idle()
        expect(countRows(w.emb())).toBe(20)
        for (const batch of w.emb().documents) expect(batch.length).toBeLessThanOrEqual(16)
    })
})

describe('G7 model identity', () => {
    test('A, B, A: the return to A embeds no A text and A stored rows serve after the reload', async () => {
        const w = world()
        const es = entriesOf(6)
        w.begin(es, M)
        await idle()
        const embA = w.emb(M)
        expect(countRows(embA)).toBe(6)
        const hashA = rawHash(es[0].content)
        w.begin(es, N)
        await idle()
        expect(w.fill.lookup(M, hashA)).toBeUndefined()
        expect(w.fill.lookup(N, hashA)).toBeDefined()
        expect(countRows(w.emb(N))).toBe(6)
        w.begin(es, M)
        await idle()
        expect(countRows(embA)).toBe(6)
        expect(w.fill.lookup(M, hashA)).toBeDefined()
        expect(w.fill.lookup(N, hashA)).toBeUndefined()
    })
})

describe('G8 content change (N4)', () => {
    test('(a) a body edited under the same id is embedded again and the old vector is not served for it', async () => {
        const w = world()
        const es = entriesOf(2)
        w.begin(es)
        await idle()
        const edited = [{ ...es[0], content: 'rewritten sentence about a vessel and harbor' }, es[1]]
        w.begin(edited)
        await idle()
        const rows = w.emb().documents.flat()
        expect(rows).toContain(edited[0].content)
        expect(rows.filter((t) => t === es[1].content)).toHaveLength(1)
        expect(w.fill.lookup(M, rawHash(edited[0].content))).toBeDefined()
    })

    test('(b) an edit that keeps the source length is healed only after noteMissing', async () => {
        const w = world()
        const es: LoreRecallEntry[] = [
            { key: 'k1', content: 'aaaa bbbb cccc one', id: 'x1', mode: 'normal' },
            { key: 'k2', content: 'dddd eeee ffff two', id: 'x2', mode: 'normal' },
        ]
        w.begin(es)
        await idle()
        expect(countRows(w.emb())).toBe(2)
        const edited = [es[0], { ...es[1], content: 'dddd eeee ffff TWO' }]
        expect(reqOf(edited).fingerprint).toBe(reqOf(es).fingerprint)
        w.begin(edited)
        await idle()
        expect(countRows(w.emb())).toBe(2)
        w.fill.noteMissing()
        w.begin(edited)
        await idle()
        expect(w.emb().documents.flat()).toContain('dddd eeee ffff TWO')
        expect(countRows(w.emb())).toBe(3)
    })
})

describe('G9 cap, bounded runs, stale token', () => {
    test('(a) past the cap the fill stops partial/cap, embeds a bounded number of rows and does not thrash across idles', async () => {
        const w = world({ capBytes: 20 * ROW_BYTES })
        const es = entriesOf(40)
        w.begin(es)
        await idle()
        const embedded = countRows(w.emb())
        expect(embedded).toBeGreaterThan(0)
        expect(embedded).toBeLessThanOrEqual(20)
        expect(w.fill.prepare(M).capped).toBe(true)
        const lists = mem.lists.length
        await vi.advanceTimersByTimeAsync(10 * DENSE_IDLE_MS)
        expect(countRows(w.emb())).toBe(embedded)
        expect(mem.lists.length).toBe(lists)
    })

    test('(b) a cap smaller than one batch keeps at most the cap from the first batch and stops partial/cap', async () => {
        const cap = 5 * ROW_BYTES
        const w = world({ capBytes: cap })
        const es = entriesOf(40)
        w.begin(es)
        await idle()
        const held = es.filter((e) => w.fill.lookup(M, rawHash(e.content)) !== undefined).length
        expect(held).toBeGreaterThan(0)
        expect(held * ROW_BYTES).toBeLessThanOrEqual(cap)
        expect(w.fill.prepare(M).capped).toBe(true)
    })

    test('(c) a request for another character during a batch ends the first run without a GC, and the second run keeps its own chunks', async () => {
        const w = world()
        const pending: Array<() => void> = []
        const emb: DenseEmbedder = {
            modelKey: M,
            embedQuery: async (t) => conceptVector(t),
            embedDocuments: (texts) => new Promise((resolve) => { pending.push(() => resolve(texts.map(conceptVector))) }),
        }
        w.setEmbedder(emb)
        const c1 = entriesOf(10, 'p')
        w.begin(c1, M, 'owner-1')
        await idle()
        expect(pending).toHaveLength(1)
        const endChat = beginInFlight('chat', { target: { chaId: 'c', chatId: 'x' } })
        const c2 = entriesOf(3, 'q')
        w.begin(c2, M, 'owner-2')
        const listsBefore = mem.lists.length
        pending[0]()
        await settle()
        expect(mem.lists.length).toBe(listsBefore)
        expect(mem.deletes).toEqual([])
        endChat()
        w.setEmbedder(null)
        await idle()
        await idle()
        expect(w.emb().documents.flat()).toEqual(expect.arrayContaining(c2.map((e) => e.content)))
        expect(w.fill.lookup(M, rawHash(c2[0].content))).toBeDefined()
    })

    test('(d) after a capped stop, a request for a small character protects only its own rows and the fill embeds', async () => {
        const w = world({ capBytes: 20 * ROW_BYTES })
        w.begin(entriesOf(40), M, 'owner-1')
        await idle()
        expect(w.fill.prepare(M).capped).toBe(true)
        const small = entriesOf(3, 'small')
        w.begin(small, M, 'owner-2')
        await idle()
        expect(w.emb().documents.flat()).toEqual(expect.arrayContaining(small.map((e) => e.content)))
        expect(w.fill.prepare(M).capped).toBe(false)
    })
})

describe('G12 model switch mid-batch', () => {
    test('the batch rows land in the first model folder and never in the new model memory; busy is set while it runs', async () => {
        const w = world()
        const pending: Array<{ texts: string[], done: () => void }> = []
        const emb: DenseEmbedder = {
            modelKey: M,
            embedQuery: async (t) => conceptVector(t),
            embedDocuments: (texts) => new Promise((resolve) => { pending.push({ texts, done: () => resolve(texts.map(conceptVector)) }) }),
        }
        w.setEmbedder(emb)
        const es = entriesOf(5)
        w.begin(es, M)
        await idle()
        expect(pending).toHaveLength(1)
        expect(w.fill.prepare(M).busy).toBe(true)
        w.fill.prepare(N)
        w.fill.request(reqOf(entriesOf(2, 'other'), N))
        pending[0].done()
        await settle()
        expect(w.fill.lookup(N, rawHash(es[0].content))).toBeUndefined()
        await vi.advanceTimersByTimeAsync(0)
        const reader = createLoreVectorCache({})
        await settle()
        expect((await reader.open(M)).loaded).toBe(true)
        expect(reader.lookup(M, rawHash(es[0].content))).toBeDefined()
    })
})

describe('a run re-checks the embedder and the quiet rule before every batch', () => {
    /** Runs `onFirst` inside the first embedDocuments call of `model`'s embedder, then embeds as usual. */
    function onFirstBatch(w: World, model: string, onFirst: () => void): { calls: () => number } {
        const emb = w.emb(model)
        const real = emb.embedDocuments.bind(emb)
        let calls = 0
        emb.embedDocuments = (texts: string[]) => {
            if (calls++ === 0) onFirst()
            return real(texts)
        }
        return { calls: () => calls }
    }

    test('a settings-only switch of the embedder model mid-run ends the run: the new model embeds none of the old model rows', async () => {
        const w = world()
        const first = onFirstBatch(w, M, () => w.use(N))
        w.begin(entriesOf(40))
        await idle()
        await vi.advanceTimersByTimeAsync(5 * DENSE_IDLE_MS)
        expect(first.calls()).toBe(1)
        expect(w.emb(N).documents).toHaveLength(0)
    })

    test('a send that starts mid-run holds the next batch until the page is quiet again', async () => {
        const w = world()
        let endChat: (() => void) | null = null
        const first = onFirstBatch(w, M, () => { endChat = beginInFlight('chat', { target: { chaId: 'c', chatId: 'x' } }) })
        w.begin(entriesOf(64))
        await idle()
        await vi.advanceTimersByTimeAsync(3 * DENSE_IDLE_MS)
        expect(first.calls()).toBe(1)
        expect(endChat).not.toBeNull()
        endChat?.()
        await idle()
        expect(first.calls()).toBe(4)
        expect(countRows(w.emb(M))).toBe(64)
    })
})

describe('G17 three failed runs stop the fill (MC-8126)', () => {
    function rejecting(model = M) {
        const calls: string[][] = []
        const emb: DenseEmbedder = {
            modelKey: model,
            embedQuery: async (t) => conceptVector(t),
            embedDocuments: async (texts) => {
                calls.push(texts)
                throw new Error('boom')
            },
        }
        return { emb, calls }
    }

    test('three batch calls, then no more across idles, requests and pause expiry; a modelKey change starts again', async () => {
        const w = world()
        const bad = rejecting()
        w.setEmbedder(bad.emb)
        const es = entriesOf(20)
        w.begin(es)
        for (let i = 0; i < 10 && bad.calls.length < 3; i++) await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + PAUSE_ERROR_MS + 1000)
        expect(bad.calls).toHaveLength(3)
        expect(w.fill.prepare(M).stopped).toBe(true)
        for (let i = 0; i < 10; i++) {
            w.fill.noteMissing()
            w.begin(es)
            await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + PAUSE_ERROR_MS + 1000)
        }
        expect(bad.calls).toHaveLength(3)
        // Another modelKey runs; coming back to the stopped one tries again.
        w.setEmbedder(null)
        w.begin(es, N)
        await idle()
        expect(countRows(w.emb(N))).toBe(20)
        w.setEmbedder(bad.emb)
        w.begin(es, M)
        for (let i = 0; i < 4 && bad.calls.length < 4; i++) await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + PAUSE_ERROR_MS + 1000)
        expect(bad.calls.length).toBeGreaterThan(3)
    })

    test('a successful batch resets the count: fail, fail, success, fail, fail leaves the fill running', async () => {
        const w = world()
        const outcomes = [false, false, true, false, false]
        const calls: string[][] = []
        w.setEmbedder({
            modelKey: M,
            embedQuery: async (t) => conceptVector(t),
            embedDocuments: async (texts) => {
                const ok = outcomes[calls.length] ?? false
                calls.push(texts)
                if (!ok) throw new Error('boom')
                return texts.map(conceptVector)
            },
        })
        w.begin(entriesOf(96))
        for (let i = 0; i < 12 && calls.length < 5; i++) await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + PAUSE_ERROR_MS + 1000)
        expect(calls.length).toBeGreaterThanOrEqual(5)
        expect(w.fill.prepare(M).stopped).toBe(false)
    })
})

describe('G18 persist-failed (MC-8127), fill part', () => {
    test('the first rejected write is the only store write or delete; the fill continues in memory and a new request adds no write', async () => {
        const writeSpy = vi.spyOn(mem, 'write')
        const deleteSpy = vi.spyOn(mem, 'delete')
        mem.failWrite = () => new Error('disk full')
        const w = world()
        w.begin(entriesOf(40))
        await idle()
        expect(countRows(w.emb())).toBe(40)
        expect(writeSpy).toHaveBeenCalledTimes(1)
        expect(w.fill.lookup(M, rawHash(bodyOf('e', 39)))).toBeDefined()
        expect(w.fill.prepare(M).storage).toBe('memory-only')
        const more = entriesOf(20, 'more')
        w.fill.noteMissing()
        w.begin([...entriesOf(40), ...more])
        await idle()
        expect(countRows(w.emb())).toBe(60)
        expect(writeSpy).toHaveBeenCalledTimes(1)
        expect(deleteSpy).not.toHaveBeenCalled()
    })

    test('E4: with a small cap and a failed write the fill stops partial/cap and memory stays within the cap', async () => {
        mem.failWrite = () => new Error('disk full')
        const cap = 20 * ROW_BYTES
        const w = world({ capBytes: cap })
        const es = entriesOf(60)
        w.begin(es)
        await idle()
        await vi.advanceTimersByTimeAsync(5 * DENSE_IDLE_MS)
        expect(w.fill.prepare(M).capped).toBe(true)
        const held = es.filter((e) => w.fill.lookup(M, rawHash(e.content)) !== undefined).length
        expect(held * ROW_BYTES).toBeLessThanOrEqual(cap)
        expect(countRows(w.emb())).toBeLessThanOrEqual(20 + 16)
    })
})

describe('G19 read-only page, fill part (MC-8127)', () => {
    test('stored rows rank; zero embedDocuments, writes and deletes; the damaged chunk stays; bounded store calls (E3)', async () => {
        const es = entriesOf(8)
        await store(M, es.slice(0, 5).map((e) => e.content), 10)
        const bad = `${[...mem.files.keys()][0].replace(/[^/]+$/, '')}20-1x64-beef`
        mem.files.set(bad, new Uint8Array(8))
        setPageStorageMode({ kind: 'read-only', reason: 'backend-unavailable' })
        const w = world()
        w.begin(es)
        await vi.advanceTimersByTimeAsync(10 * DENSE_IDLE_MS)
        expect(w.emb().documents).toHaveLength(0)
        expect(mem.writes).toEqual([])
        expect(mem.deletes).toEqual([])
        expect(mem.files.has(bad)).toBe(true)
        expect(w.fill.lookup(M, rawHash(es[0].content))).toBeDefined()
        expect(w.fill.lookup(M, rawHash(es[6].content))).toBeUndefined()
        expect(mem.lists.length).toBeLessThanOrEqual(1)
        // The read-only exit drops the job: one run, not one per tick.
        expect(w.runs()).toBe(1)
    })
})

describe('G20 no byte store or pending storage (MC-8127, F10)', () => {
    test('(a) a page with no store makes zero embedding calls and reports none', async () => {
        injectAppStore(null)
        const w = world()
        w.begin(entriesOf(8))
        await vi.advanceTimersByTimeAsync(10 * DENSE_IDLE_MS)
        expect(w.emb().documents).toHaveLength(0)
        expect(w.fill.prepare(M).storage).toBe('none')
        expect([mem.lists, mem.writes, mem.deletes].map((l) => l.length)).toEqual([0, 0, 0])
        // The job is dropped after one run; it is not re-armed every idle period.
        expect(w.runs()).toBe(1)
    })

    test('(b) mode unset runs no fill and no list; once the page is store2 the next request loads and fills', async () => {
        resetPageStorageModeForTests()
        const w = world()
        const es = entriesOf(8)
        w.begin(es)
        await vi.advanceTimersByTimeAsync(10 * DENSE_IDLE_MS)
        expect(w.emb().documents).toHaveLength(0)
        expect(mem.lists).toEqual([])
        expect(w.runs()).toBe(1)
        setPageStorageMode({ kind: 'store2' })
        w.begin(es)
        await idle()
        expect(countRows(w.emb())).toBe(8)
        expect(mem.lists.length).toBeGreaterThan(0)
    })
})

describe('G28 embed-token deferral (N2)', () => {
    test('a foreign embed token younger than DENSE_BATCH_TIMEOUT_MS defers the run until it ends', async () => {
        const w = world()
        w.begin(entriesOf(8))
        await vi.advanceTimersByTimeAsync(7000)
        const end = beginInFlight('embed')
        await vi.advanceTimersByTimeAsync(5500)
        expect(w.emb().documents).toHaveLength(0)
        await vi.advanceTimersByTimeAsync(10_000)
        expect(w.emb().documents).toHaveLength(0)
        end()
        await idle()
        expect(countRows(w.emb())).toBe(8)
    })

    test('a token older than DENSE_BATCH_TIMEOUT_MS does not block', async () => {
        const w = world()
        const endChat = beginInFlight('chat', { target: { chaId: 'c', chatId: 'x' } })
        const endEmbed = beginInFlight('embed')
        w.begin(entriesOf(8))
        await vi.advanceTimersByTimeAsync(DENSE_BATCH_TIMEOUT_MS + 10_000)
        expect(w.emb().documents).toHaveLength(0)
        endChat()
        await idle()
        expect(countRows(w.emb())).toBe(8)
        endEmbed()
    })
})

describe('G35 a hung load ends the run, and reset leaves no stuck state', () => {
    test('a read that never settles ends the run after DENSE_READY_WAIT_MS with zero embeds, no failure and bounded chain work', async () => {
        const es = entriesOf(6)
        await store(M, es.map((e) => e.content), 10)
        mem.read = () => new Promise(() => {})
        const w = world()
        w.begin(es)
        await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + DENSE_READY_WAIT_MS + 1)
        expect(w.fill.prepare(M).busy).toBe(false)
        expect(w.emb().documents).toHaveLength(0)
        expect(currentDensePause()).toBeNull()
        expect(w.fill.prepare(M).stopped).toBe(false)
        await vi.advanceTimersByTimeAsync(10 * DENSE_IDLE_MS)
        expect(mem.lists.length).toBeLessThanOrEqual(2)
        expect(w.emb().documents).toHaveLength(0)
    })

    test('resetForTests after a hung run lets the next job run and embed', async () => {
        const stored = entriesOf(3)
        await store(M, stored.map((e) => e.content), 10)
        const realRead = mem.read.bind(mem)
        mem.read = () => new Promise(() => {})
        const w = world()
        w.begin(stored)
        await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + 2000)
        w.fill.resetForTests()
        mem.read = realRead
        const w2 = world()
        const fresh = entriesOf(4, 'fresh')
        w2.begin(fresh)
        await idle()
        expect(countRows(w2.emb())).toBe(4)
    })

    test('resetForTests on the same fill after a hung run clears the running flag, so a fresh request embeds', async () => {
        const stored = entriesOf(3)
        await store(M, stored.map((e) => e.content), 10)
        const realRead = mem.read.bind(mem)
        mem.read = () => new Promise(() => {})
        const w = world()
        w.begin(stored)
        await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + 2000)
        expect(w.runs()).toBe(1)
        w.fill.resetForTests()
        mem.read = realRead
        const fresh = entriesOf(4, 'fresh')
        w.begin(fresh)
        await idle()
        expect(countRows(w.emb())).toBe(4)
    })

    test('a read that never settles is waited on for DENSE_READY_WAIT_MS only, and the run is armed again no sooner than the idle time', async () => {
        const es = entriesOf(6)
        await store(M, es.map((e) => e.content), 10)
        mem.read = () => new Promise(() => {})
        const w = world()
        w.begin(es)
        await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + DENSE_READY_WAIT_MS + 3000)
        expect(w.runs()).toBe(1)
        await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS)
        expect(w.runs()).toBeGreaterThanOrEqual(2)
        await vi.advanceTimersByTimeAsync(3 * (DENSE_IDLE_MS + DENSE_READY_WAIT_MS))
        expect(w.runs()).toBeGreaterThanOrEqual(3)
        expect(w.emb().documents).toHaveLength(0)
    })
})

describe('unsettled batches and the restart of a stopped model', () => {
    test('two batches that timed out and never settled hold the fill back until one settles', async () => {
        const w = world()
        const hung: Array<() => void> = []
        w.setEmbedder({
            modelKey: M,
            embedQuery: async (t) => conceptVector(t),
            embedDocuments: (texts) => new Promise((resolve) => { hung.push(() => resolve(texts.map(conceptVector))) }),
        })
        w.begin(entriesOf(20))
        for (let i = 0; i < 10 && hung.length < 2; i++) await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + PAUSE_ERROR_MS + DENSE_BATCH_TIMEOUT_MS)
        expect(hung).toHaveLength(2)
        expect(w.fill.prepare(M).busy).toBe(true)
        for (let i = 0; i < 6; i++) await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + PAUSE_ERROR_MS + 1000)
        expect(hung).toHaveLength(2)
        hung[0]()
        await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + PAUSE_ERROR_MS + 1000)
        expect(hung.length).toBeGreaterThanOrEqual(3)
    })

    function failing(model = M) {
        const calls: string[][] = []
        const emb: DenseEmbedder = {
            modelKey: model,
            embedQuery: async (t) => conceptVector(t),
            embedDocuments: async (texts) => {
                calls.push(texts)
                throw new Error('boom')
            },
        }
        return { emb, calls }
    }

    test('a stopped model starts again when a request for another model arrives first, even if that model has not run yet', async () => {
        const w = world()
        const bad = failing()
        w.setEmbedder(bad.emb)
        const es = entriesOf(20)
        w.begin(es)
        for (let i = 0; i < 10 && bad.calls.length < 3; i++) await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + PAUSE_ERROR_MS + 1000)
        expect(bad.calls).toHaveLength(3)
        expect(w.fill.prepare(M).stopped).toBe(true)
        w.fill.request(reqOf(entriesOf(2, 'other'), N))
        w.fill.request(reqOf(es, M))
        for (let i = 0; i < 4 && bad.calls.length < 4; i++) await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + PAUSE_ERROR_MS + 1000)
        expect(bad.calls.length).toBeGreaterThan(3)
    })

    test('a stop set by a run whose job was replaced is cleared once the other model runs, and the stopped model starts again', async () => {
        const w = world()
        const calls: string[][] = []
        let third: (() => void) | null = null
        w.setEmbedder({
            modelKey: M,
            embedQuery: async (t) => conceptVector(t),
            embedDocuments: (texts) => {
                calls.push(texts)
                if (calls.length < 3) return Promise.reject(new Error('boom'))
                return new Promise((_, reject) => { third = () => reject(new Error('boom')) })
            },
        })
        const es = entriesOf(20)
        w.begin(es)
        for (let i = 0; i < 10 && calls.length < 3; i++) await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + PAUSE_ERROR_MS + 1000)
        expect(calls).toHaveLength(3)
        w.setEmbedder(null)
        w.begin(es, N)
        third!()
        await settle()
        expect(w.fill.prepare(M).stopped).toBe(true)
        w.fill.prepare(N)
        for (let i = 0; i < 6 && countRows(w.emb(N)) < 20; i++) await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + PAUSE_ERROR_MS + 1000)
        expect(countRows(w.emb(N))).toBe(20)
        const bad = failing()
        w.setEmbedder(bad.emb)
        w.begin(es, M)
        for (let i = 0; i < 4 && bad.calls.length < 1; i++) await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + PAUSE_ERROR_MS + 1000)
        expect(bad.calls.length).toBeGreaterThanOrEqual(1)
    })
})

describe('RG-L restart with stored rows (N1, MC-8122, MC-8125)', () => {
    test('(a) the first send is pending; at idle the fill loads, protects and embeds nothing and writes nothing', async () => {
        const es = entriesOf(10)
        await store(M, es.map((e) => e.content), 10)
        const w = world()
        const first = w.fill.prepare(M)
        expect(first.storage).toBe('pending')
        expect(first.loaded).toBe(false)
        w.fill.request(reqOf(es))
        await idle()
        expect(w.emb().documents).toHaveLength(0)
        expect(mem.writes).toEqual([])
        expect(w.fill.prepare(M).loaded).toBe(true)
        for (const e of es) expect(w.fill.lookup(M, rawHash(e.content)), e.id!).toBeDefined()
    })

    test('(b) reads that resolve only after DENSE_READY_WAIT_MS, and ones that resolve inside it: zero embeds and zero writes', async () => {
        const es = entriesOf(6)
        await store(M, es.map((e) => e.content), 10)
        const openLate = gateReads()
        const w = world()
        w.begin(es)
        await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + DENSE_READY_WAIT_MS + 1000)
        openLate()
        await vi.advanceTimersByTimeAsync(3 * DENSE_IDLE_MS)
        expect(w.emb().documents).toHaveLength(0)
        expect(mem.writes).toEqual([])
        for (const e of es) expect(w.fill.lookup(M, rawHash(e.content))).toBeDefined()

        const openEarly = gateReads()
        const w2 = world()
        w2.begin(es)
        await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + 2000)
        openEarly()
        await vi.advanceTimersByTimeAsync(2 * DENSE_IDLE_MS)
        expect(w2.emb().documents).toHaveLength(0)
        expect(mem.writes).toEqual([])
    })

    test('(c) over the cap with the current folder oldest, the first GC keeps every current chunk and deletes the other model', async () => {
        const es = entriesOf(6)
        await store(M, es.slice(0, 2).map((e) => e.content), 1)
        await store(M, es.slice(2, 4).map((e) => e.content), 2)
        await store(M, es.slice(4, 6).map((e) => e.content), 3)
        const ownKeys = v1KeysUnder(M)
        expect(ownKeys).toHaveLength(3)
        const other = Array.from({ length: 6 }, (_, i) => `other model row ${i}`)
        await store(N, other.slice(0, 2), 10)
        await store(N, other.slice(2, 4), 11)
        await store(N, other.slice(4, 6), 12)
        const w = world({ capBytes: 6 * ROW_BYTES })
        w.begin(es)
        await idle()
        for (const k of ownKeys) expect(mem.files.has(k), k).toBe(true)
        expect(v1KeysUnder(N)).toHaveLength(0)
        expect(w.emb().documents).toHaveLength(0)
    })

    test('(d) a model change during the load: A rows never show under B, no failure or pause, and B loads next', async () => {
        const es = entriesOf(5)
        await store(M, es.map((e) => e.content), 10)
        const open = gateReads()
        const w = world()
        w.begin(es, M)
        await settle()
        w.fill.prepare(M)
        await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + 1000)
        w.begin(es, N)
        open()
        await vi.advanceTimersByTimeAsync(3 * DENSE_IDLE_MS)
        for (const e of es) expect(w.fill.lookup(N, rawHash(e.content)), e.id!).toBeDefined()
        expect(currentDensePause()).toBeNull()
        expect(w.fill.prepare(N).stopped).toBe(false)
        const seg = rawHash(N).replace(/:/g, '-')
        expect(mem.lists).toContain(`${LORE_VECTORS_PREFIX}${seg}/`)
        // N holds only what the fill embedded for N: the stored M rows were never copied over.
        expect(countRows(w.emb(N))).toBe(5)
    })

    test('(e) a rejected list ends the run with zero embeds and zero deletes, and the next request loads', async () => {
        const es = entriesOf(5)
        await store(M, es.map((e) => e.content), 10)
        const realList = mem.list.bind(mem)
        let failed = false
        mem.list = async (prefix: string) => {
            if (!failed) {
                failed = true
                throw new Error('list failed')
            }
            return realList(prefix)
        }
        const w = world()
        w.begin(es)
        await idle()
        expect(failed).toBe(true)
        expect(w.emb().documents).toHaveLength(0)
        expect(mem.deletes).toEqual([])
        w.begin(es)
        await idle()
        expect(w.emb().documents).toHaveLength(0)
        for (const e of es) expect(w.fill.lookup(M, rawHash(e.content))).toBeDefined()
    })

    test('(f) E2: A, B, A queued before the first load resolves leave the run with zero embeds', async () => {
        const es = entriesOf(5)
        await store(M, es.map((e) => e.content), 10)
        const w = world()
        w.fill.prepare(M)
        await settle()
        const open = gateReads()
        w.fill.prepare(M)
        await settle()
        w.fill.prepare(N)
        w.fill.prepare(M)
        w.fill.request(reqOf(es, M))
        await vi.advanceTimersByTimeAsync(DENSE_IDLE_MS + 1000)
        open()
        await vi.advanceTimersByTimeAsync(3 * DENSE_IDLE_MS)
        expect(w.emb(M).documents).toHaveLength(0)
        expect(mem.writes).toEqual([])
    })
})

describe('E3 exits that do not change the work do not loop', () => {
    test('a capped run, a read-only run and a pending page each make a bounded number of store calls over ten idle periods', async () => {
        const capped = world({ capBytes: 4 * ROW_BYTES })
        capped.begin(entriesOf(40))
        await idle()
        const afterFirst = mem.lists.length
        await vi.advanceTimersByTimeAsync(10 * DENSE_IDLE_MS)
        expect(mem.lists.length).toBe(afterFirst)
        capped.fill.resetForTests()

        resetPageStorageModeForTests()
        const pending = world()
        pending.begin(entriesOf(4, 'pend'))
        const listsBefore = mem.lists.length
        await vi.advanceTimersByTimeAsync(10 * DENSE_IDLE_MS)
        expect(mem.lists.length - listsBefore).toBeLessThanOrEqual(1)
        expect(pending.runs()).toBe(1)
        pending.fill.resetForTests()

        setPageStorageMode({ kind: 'read-only', reason: 'backend-unavailable' })
        const readOnly = world()
        readOnly.begin(entriesOf(4, 'ro'))
        const readOnlyListsBefore = mem.lists.length
        await vi.advanceTimersByTimeAsync(10 * DENSE_IDLE_MS)
        expect(mem.lists.length - readOnlyListsBefore).toBeLessThanOrEqual(1)
        expect(readOnly.runs()).toBe(1)
    })
})

describe('T22 the embedder is resolved per owner and per batch', () => {
    test('new rule: the resolver gets the owner key of the request, and an owner turned off after the first batch stops the job', async () => {
        const owners: string[] = []
        const source = conceptEmbedder(M)
        let ownerOn = true
        const cache = createLoreVectorCache({ hidden: () => false })
        const fill = createLoreVectorFill(cache, {
            embedder: (ownerKey: string): DenseEmbedderResult => {
                owners.push(ownerKey)
                return ownerOn ? { embedder: source, reason: null } : { embedder: null, reason: 'unavailable' }
            },
        })
        live = fill
        const es = entriesOf(40)
        fill.prepare(M)
        fill.request(reqOf(es, M, 'owner-x'))
        // Turn the owner off once the first batch has landed; a later batch must not run.
        const original = source.embedDocuments
        source.embedDocuments = async (texts) => {
            const out = await original(texts)
            ownerOn = false
            return out
        }
        await idle()
        expect(owners.length).toBeGreaterThanOrEqual(2)
        expect(new Set(owners)).toEqual(new Set(['owner-x']))
        expect(countRows(source)).toBe(16)
        await vi.advanceTimersByTimeAsync(10 * DENSE_IDLE_MS)
        expect(countRows(source)).toBe(16)
    })
})
