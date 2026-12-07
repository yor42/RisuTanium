/**
 * The lore vector cache (storage and memory, no embedding): key grammar, strict decode, model ownership, the load/GC
 * lifecycle and the persistence modes. Stored chunks always come from the real writer (a second cache over the same
 * memory store); only deliberately damaged or foreign keys are built by hand.
 *
 * Labels: every test is a guard for new behaviour. The module is new, so none can fail on the base for a defect; the
 * scratch mutants named in each describe are the evidence that the assertion bites.
 *   G31 storage resolution (N1)        G25 codec            G7 model identity and E0 desired-model ownership
 *   G10 damaged and foreign keys       G11 widths           G9 (a)-(e) cap, order, count, stale token, capped, E1
 *   G18 persist-failed (cache part)    G19 read-only (cache part)   G21 construction makes no store call
 *   E2 merge-on-load
 *
 * API shapes the tests assume (the implementation must match or the tests adapt):
 *  - `createLoreVectorCache({ store?, mode?, now?, tag?, capBytes?, hidden? })`, every dep optional.
 *  - `add(modelKey, rows)` takes `Array<{ textHash: string, vec: Float32Array }>`.
 *  - `info()` carries `{ storage, loaded, capped, model }`, `model` being the recorded (desired) model key or null.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { injectAppStore } from 'src/ts/storage/store/appStore'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { rawHash } from '../records'
import { MAX_DIM, unitsPerChunk } from '../vectorPersist'
import { LORE_VECTORS_PREFIX, LORE_VECTORS_ROOT, createLoreVectorCache } from '../loreVectors'

// The real app store module is loaded by the cache; these two keep its import graph from starting parser and module work.
vi.mock('src/ts/parser/parser.svelte', () => ({ risuChatParser: (text: string) => text }))
vi.mock('src/ts/process/modules', () => ({ moduleUpdate: () => {}, getModules: () => [] }))

const A = 'modelA|||r1'
const B = 'modelB|||r1'
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 5))

let mem: MemoryByteStore

beforeEach(() => {
    mem = createMemoryByteStore()
    injectAppStore(mem, 'tauri')
    setPageStorageMode({ kind: 'store2' })
})
afterEach(() => {
    injectAppStore(null)
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

const seg = (model: string): string => rawHash(model).replace(/:/g, '-')
const folderOf = (model: string): string => `${LORE_VECTORS_PREFIX}${seg(model)}/`
const V1_KEY = /^derived\/lore-vectors\/v1\/[0-9]+-[0-9a-f]{1,8}-[0-9a-f]{1,8}\/[1-9][0-9]{0,15}-[1-9][0-9]*x[1-9][0-9]*-[0-9a-f]{4}$/

function vecOf(text: string, dim: number): Float32Array {
    const v = new Float32Array(dim)
    for (let i = 0; i < dim; i++) v[i] = 0.25 + ((text.length * 31 + i * 7 + text.charCodeAt(i % text.length)) % 97) / 1000
    return v
}
const rowOf = (text: string, dim = 4) => ({ textHash: rawHash(text), vec: vecOf(text, dim) })
const hashes = (texts: string[]): string[] => texts.map(rawHash)

function logsClear(): void {
    for (const log of [mem.lists, mem.reads, mem.writes, mem.deletes]) log.length = 0
}

function deps(over: Record<string, unknown> = {}) {
    let n = 0
    return {
        store: () => Promise.resolve(mem),
        mode: () => ({ kind: 'store2' as const }),
        hidden: () => false,
        tag: () => (n++ & 0xffff).toString(16).padStart(4, '0'),
        ...over,
    }
}

/** One chunk written by the real writer at write time `at`; the page's logs are cleared afterwards. */
async function seedChunk(model: string, texts: string[], at: number, dim = 4): Promise<string> {
    const before = new Set(mem.files.keys())
    const w = createLoreVectorCache(deps({ now: () => at }))
    await w.open(model)
    w.add(model, texts.map((t) => rowOf(t, dim)))
    await w.persist()
    const key = [...mem.files.keys()].find((k) => !before.has(k))
    if (!key) throw new Error('the writer wrote no chunk')
    logsClear()
    return key
}

function v1Keys(): string[] {
    return [...mem.files.keys()].filter((k) => k.startsWith(LORE_VECTORS_PREFIX))
}
const atOf = (key: string): number => Number(key.slice(key.lastIndexOf('/') + 1).split('-')[0])

describe('G31 storage resolution (N1)', () => {
    test('the first storage() is pending even with an injected store, and persist after a flush', async () => {
        const c = createLoreVectorCache({})
        expect(c.storage()).toBe('pending')
        await flush()
        expect(c.storage()).toBe('persist')
    })

    test('useModel while pending records no model; the first call after resolution queues exactly one folder load', async () => {
        const c = createLoreVectorCache({})
        expect(c.storage()).toBe('pending')
        c.useModel(A)
        expect(c.info().model).toBeNull()
        await flush()
        expect(mem.lists).toEqual([])
        c.useModel(A)
        await flush()
        expect(c.info().model).toBe(A)
        expect(mem.lists).toEqual([folderOf(A)])
        c.useModel(A)
        await flush()
        expect(mem.lists).toEqual([folderOf(A)])
    })

    test('a rejecting store gives none, and none makes no store call and serves no row', async () => {
        injectAppStore(null)
        const c = createLoreVectorCache({})
        c.storage()
        await flush()
        expect(c.storage()).toBe('none')
        c.useModel(A)
        c.add(A, [rowOf('x')])
        await flush()
        expect(c.lookup(A, rawHash('x'))).toBeUndefined()
        expect((await c.open(A)).loaded).toBe(false)
    })

    test('mode unset stays pending after the store settles and becomes persist once the page is store2; read-only is read-only', async () => {
        resetPageStorageModeForTests()
        const c = createLoreVectorCache({})
        c.storage()
        await flush()
        expect(c.storage()).toBe('pending')
        c.useModel(A)
        await flush()
        expect(mem.lists).toEqual([])
        setPageStorageMode({ kind: 'store2' })
        expect(c.storage()).toBe('persist')
        setPageStorageMode({ kind: 'read-only', reason: 'backend-unavailable' })
        expect(c.storage()).toBe('read-only')
    })
})

describe('G21 construction makes no store call (MC-8125)', () => {
    test('constructing the cache and resolving its storage lists, reads, writes and deletes nothing', async () => {
        const c = createLoreVectorCache(deps())
        c.storage()
        await flush()
        await flush()
        expect([mem.lists, mem.reads, mem.writes, mem.deletes].map((l) => l.length)).toEqual([0, 0, 0, 0])
        expect(LORE_VECTORS_ROOT).toBe('derived/lore-vectors/')
        expect(LORE_VECTORS_PREFIX).toBe('derived/lore-vectors/v1/')
    })
})

describe('G25 codec: real writer and reader', () => {
    test('a round trip returns the vectors exactly; the record carries the model hash and the head label, never the URL', async () => {
        const model = 'custom|http://secret.invalid/v1|embed-1|'
        const texts = ['alpha body', 'beta body', 'gamma body']
        const key = await seedChunk(model, texts, 1000, 6)
        expect(key).toMatch(V1_KEY)
        expect(key.startsWith(folderOf(model))).toBe(true)
        expect(key.endsWith('-3x6-' + key.slice(-4))).toBe(true)

        const bytes = mem.files.get(key)!
        const j = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true)
        expect((4 + j) % 4).toBe(0)
        expect(bytes.length).toBe(4 + j + 3 * 6 * 4)
        const head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + j))) as Record<string, unknown>
        expect(head).toEqual({ f: 'lore-vectors', v: 1, model: rawHash(model), label: 'custom', dim: 6, rows: hashes(texts) })
        expect(new TextDecoder('latin1').decode(bytes)).not.toContain('http')

        const r = createLoreVectorCache(deps())
        expect((await r.open(model)).loaded).toBe(true)
        for (const t of texts) expect(Array.from(r.lookup(model, rawHash(t))!)).toEqual(Array.from(vecOf(t, 6)))
        expect(r.lookup(model, rawHash('absent'))).toBeUndefined()
    })

    test('a name that disagrees with the record (n or dim) rejects the chunk, and a trailing byte makes it damaged', async () => {
        const key = await seedChunk(A, ['p1', 'p2'], 2000)
        const bytes = mem.files.get(key)!
        const folder = folderOf(A)
        mem.files.delete(key)
        mem.files.set(`${folder}2100-3x4-0001`, bytes.slice())
        mem.files.set(`${folder}2200-2x5-0002`, bytes.slice())
        mem.files.set(`${folder}2300-2x4-0003`, Uint8Array.from([...bytes, 0]))
        const r = createLoreVectorCache(deps())
        await r.open(A)
        for (const t of ['p1', 'p2']) expect(r.lookup(A, rawHash(t)), t).toBeUndefined()
    })

    test('a non-finite vector drops only its own row', async () => {
        const key = await seedChunk(A, ['q1', 'q2'], 3000)
        const bytes = mem.files.get(key)!.slice()
        const j = new DataView(bytes.buffer).getUint32(0, true)
        new DataView(bytes.buffer).setUint32(4 + j, 0x7fc00000, true)
        mem.files.set(key, bytes)
        const r = createLoreVectorCache(deps())
        await r.open(A)
        expect(r.lookup(A, rawHash('q1'))).toBeUndefined()
        expect(r.lookup(A, rawHash('q2'))).toBeDefined()
    })
})

describe('G7 and E0: a vector is served only to the model that owns it', () => {
    test('A rows are not served under B; the stored A rows load again on the way back', async () => {
        await seedChunk(A, ['a-one', 'a-two'], 10)
        const c = createLoreVectorCache(deps())
        expect((await c.open(A)).loaded).toBe(true)
        expect(c.lookup(A, rawHash('a-one'))).toBeDefined()
        expect(c.lookup(B, rawHash('a-one'))).toBeUndefined()
        expect((await c.open(B)).loaded).toBe(true)
        expect(c.lookup(B, rawHash('a-one'))).toBeUndefined()
        expect(c.lookup(A, rawHash('a-one'))).toBeUndefined()
        logsClear()
        expect((await c.open(A)).loaded).toBe(true)
        expect(c.lookup(A, rawHash('a-two'))).toBeDefined()
        expect(mem.reads.length).toBeGreaterThan(0)
        expect(mem.writes).toEqual([])
    })

    test('E0: useModel only records the desired model; lookup follows it at once and the old rows are cleared between tasks', async () => {
        await seedChunk(A, ['k1'], 10)
        const c = createLoreVectorCache(deps())
        await c.open(A)
        expect(c.lookup(A, rawHash('k1'))).toBeDefined()
        c.useModel(B)
        expect(c.info().model).toBe(B)
        expect(c.lookup(A, rawHash('k1'))).toBeUndefined()
        expect(c.isLoaded(A)).toBe(false)
        await flush()
        expect(c.isLoaded(B)).toBe(true)
        expect(c.lookup(B, rawHash('k1'))).toBeUndefined()
    })

    test('rows added for another model are persisted under their own folder and never enter this model memory', async () => {
        const c = createLoreVectorCache(deps({ now: () => 50 }))
        await c.open(A)
        c.add(B, [rowOf('b-row')])
        expect(c.lookup(A, rawHash('b-row'))).toBeUndefined()
        expect(c.lookup(B, rawHash('b-row'))).toBeUndefined()
        await c.persist()
        expect(v1Keys().every((k) => k.startsWith(folderOf(B)))).toBe(true)
        expect(v1Keys()).toHaveLength(1)
    })
})

describe('G10 damaged and foreign keys', () => {
    async function damagedWorld() {
        const g1 = await seedChunk(A, ['g1', 'g2'], 100)
        const g2 = await seedChunk(A, ['g3'], 200)
        const trunc = await seedChunk(A, ['t1'], 300)
        mem.files.set(trunc, mem.files.get(trunc)!.slice(0, -4))
        const garbage = `${folderOf(A)}400-1x4-abcd`
        mem.files.set(garbage, Uint8Array.from([9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9]))
        const v2 = await seedChunk(A, ['v1row'], 500)
        const raw = mem.files.get(v2)!.slice()
        const text = new TextDecoder('latin1').decode(raw)
        const at = text.indexOf('"v":1')
        expect(at).toBeGreaterThan(0)
        raw[at + 4] = '2'.charCodeAt(0)
        mem.files.set(v2, raw)
        const foreignV2 = `${LORE_VECTORS_ROOT}v2/${seg(B)}/100-1x4-abcd`
        const foreignName = `${folderOf(B)}not-a-chunk`
        mem.files.set(foreignV2, new Uint8Array(1000).fill(7))
        mem.files.set(foreignName, new Uint8Array(1000).fill(8))
        logsClear()
        return { g1, g2, trunc, garbage, v2, foreignV2, foreignName }
    }

    test('the load ignores truncated, garbage and v:2 chunks and keeps the good rows', async () => {
        await damagedWorld()
        const c = createLoreVectorCache(deps())
        expect((await c.open(A)).loaded).toBe(true)
        for (const t of ['g1', 'g2', 'g3']) expect(c.lookup(A, rawHash(t)), t).toBeDefined()
        for (const t of ['t1', 'v1row']) expect(c.lookup(A, rawHash(t)), t).toBeUndefined()
    })

    test('an over-cap GC deletes the damaged chunks and oldest v1 chunks only; foreign keys survive byte-identical', async () => {
        const w = await damagedWorld()
        for (let i = 0; i < 20; i++) await seedChunk(B, [`b${i}`], 1000 + i)
        const foreignBefore = [w.foreignV2, w.foreignName].map((k) => mem.files.get(k)!.slice())
        const c = createLoreVectorCache(deps({ capBytes: 200 }))
        await c.open(A)
        const token = c.protect(A, hashes(['g1', 'g2', 'g3']))
        await c.gc(token)
        expect(mem.deletes.length).toBeGreaterThan(0)
        for (const k of mem.deletes) expect(k, k).toMatch(V1_KEY)
        for (const dead of [w.trunc, w.garbage, w.v2]) expect(mem.files.has(dead), dead).toBe(false)
        for (const live of [w.g1, w.g2]) expect(mem.files.has(live), live).toBe(true)
        expect([w.foreignV2, w.foreignName].map((k) => Array.from(mem.files.get(k)!))).toEqual(foreignBefore.map((b) => Array.from(b)))
        const total = v1Keys().filter((k) => V1_KEY.test(k)).reduce((s, k) => {
            const m = /\/[0-9]+-([0-9]+)x([0-9]+)-[0-9a-f]{4}$/.exec(k)!
            return s + Number(m[1]) * Number(m[2]) * 4
        }, 0)
        expect(total).toBeLessThanOrEqual(200)
    })

    test('with the v1 total under the cap no v1 key is deleted although the foreign bytes exceed it', async () => {
        const w = await damagedWorld()
        const c = createLoreVectorCache(deps({ capBytes: 500 }))
        await c.open(A)
        await c.gc(c.protect(A, hashes(['g1', 'g2', 'g3'])))
        expect(mem.deletes.filter((k) => ![w.trunc, w.garbage, w.v2].includes(k))).toEqual([])
        expect(mem.files.has(w.foreignV2)).toBe(true)
        expect(mem.files.has(w.foreignName)).toBe(true)
    })
})

describe('G11 widths', () => {
    test('noteQueryDim drops stored rows of another width and keeps matching ones', async () => {
        await seedChunk(A, ['w8'], 10, 8)
        await seedChunk(A, ['w4'], 20, 4)
        const c = createLoreVectorCache(deps())
        await c.open(A)
        expect(c.lookup(A, rawHash('w8'))!.length).toBe(8)
        c.noteQueryDim(A, 4)
        expect(c.lookup(A, rawHash('w8'))).toBeUndefined()
        expect(c.lookup(A, rawHash('w4'))!.length).toBe(4)
        expect(MAX_DIM).toBeGreaterThanOrEqual(8)
    })
})

describe('G9 cap, order, count, stale token, capped, E1', () => {
    const ROW = 16

    test('(a) over the cap the oldest unprotected chunks go first across models, protected ones are kept', async () => {
        const keys: string[] = []
        for (const [model, at, text] of [[A, 10, 'a1'], [B, 20, 'b1'], [A, 30, 'a2'], [B, 40, 'b2'], [A, 50, 'a3'], [B, 60, 'b3'], [A, 70, 'a4'], [B, 80, 'b4']] as const) {
            keys.push(await seedChunk(model, [text], at))
        }
        const c = createLoreVectorCache(deps({ capBytes: 6 * ROW }))
        await c.open(A)
        await c.gc(c.protect(A, hashes(['a1'])))
        // Eight rows against a six-row cap: the two oldest unprotected chunks (b1 at 20, a2 at 30), never a1 at 10.
        expect(mem.deletes).toEqual([keys[1], keys[2]])
        expect(mem.deletes.map(atOf)).toEqual([...mem.deletes.map(atOf)].sort((x, y) => x - y))
        expect(mem.files.has(keys[0])).toBe(true)
    })

    test('(b) more than 64 chunks in the current folder are merged and every protected row reads back', async () => {
        const texts = Array.from({ length: 65 }, (_, i) => `row-${i}`)
        for (let i = 0; i < texts.length; i++) await seedChunk(A, [texts[i]], 1 + i)
        expect(v1Keys()).toHaveLength(65)
        const c = createLoreVectorCache(deps({ now: () => 9999 }))
        await c.open(A)
        await c.gc(c.protect(A, hashes(texts)))
        expect(v1Keys().length).toBeLessThanOrEqual(Math.ceil(65 / unitsPerChunk(4)) + 1)
        const r = createLoreVectorCache(deps())
        await r.open(A)
        for (const t of texts) expect(r.lookup(A, rawHash(t)), t).toBeDefined()
    })

    test('(c) a stale protect token makes zero list and delete calls', async () => {
        await seedChunk(A, ['s1'], 10)
        const c = createLoreVectorCache(deps({ capBytes: 1 }))
        await c.open(A)
        const old = c.protect(A, hashes(['s1']))
        c.protect(A, hashes(['s1', 's2']))
        logsClear()
        await c.gc(old)
        expect(mem.lists).toEqual([])
        expect(mem.deletes).toEqual([])
        expect(mem.writes).toEqual([])
    })

    test('(c) a token whose folder is not the loaded model makes zero list and delete calls', async () => {
        await seedChunk(A, ['s1'], 10)
        const c = createLoreVectorCache(deps({ capBytes: 1 }))
        await c.open(A)
        const token = c.protect(A, hashes(['s1']))
        await c.open(B)
        logsClear()
        await c.gc(token)
        expect(mem.lists).toEqual([])
        expect(mem.deletes).toEqual([])
    })

    test('(d) capped is set when the protected rows alone exceed the cap and a smaller protect set clears it', async () => {
        for (let i = 0; i < 4; i++) await seedChunk(A, [`c${i}`], 10 + i)
        const c = createLoreVectorCache(deps({ capBytes: 2 * ROW }))
        await c.open(A)
        await c.gc(c.protect(A, hashes(['c0', 'c1', 'c2', 'c3'])))
        expect(c.info().capped).toBe(true)
        expect(v1Keys()).toHaveLength(4)
        c.protect(A, hashes(['c0']))
        expect(c.info().capped).toBe(false)
    })

    test('(e) E1: a model switch while the GC list is pending makes zero deletes of A chunks and zero compaction writes', async () => {
        const keys: string[] = []
        for (let i = 0; i < 4; i++) keys.push(await seedChunk(A, [`e${i}`], 10 + i))
        const c = createLoreVectorCache(deps({ capBytes: 2 * ROW, now: () => 9000 }))
        await c.open(A)
        const token = c.protect(A, hashes(['e0', 'e1', 'e2', 'e3']))
        let release: () => void = () => {}
        let held = false
        const realList = mem.list.bind(mem)
        mem.list = async (prefix: string) => {
            if (!held && prefix === LORE_VECTORS_PREFIX) {
                held = true
                await new Promise<void>((r) => { release = r })
            }
            return realList(prefix)
        }
        logsClear()
        const pass = c.gc(token)
        await flush()
        expect(held).toBe(true)
        c.useModel(B)
        release()
        await pass
        await c.open(B)
        expect(mem.deletes.filter((k) => keys.includes(k))).toEqual([])
        expect(mem.writes).toEqual([])
        const back = createLoreVectorCache(deps())
        await back.open(A)
        for (let i = 0; i < 4; i++) expect(back.lookup(A, rawHash(`e${i}`)), `e${i}`).toBeDefined()
    })
})

describe('G9 (e) E1 with evictable chunks', () => {
    test('a model switch while the GC list is pending deletes no evictable A chunk over the cap', async () => {
        const ROW = 16
        const keys: string[] = []
        for (let i = 0; i < 4; i++) keys.push(await seedChunk(A, [`v${i}`], 10 + i))
        const c = createLoreVectorCache(deps({ capBytes: 2 * ROW, now: () => 9000 }))
        await c.open(A)
        const token = c.protect(A, hashes(['v0', 'v1']))
        let release: () => void = () => {}
        let held = false
        const realList = mem.list.bind(mem)
        mem.list = async (prefix: string) => {
            if (!held && prefix === LORE_VECTORS_PREFIX) {
                held = true
                await new Promise<void>((r) => { release = r })
            }
            return realList(prefix)
        }
        logsClear()
        const pass = c.gc(token)
        await flush()
        expect(held).toBe(true)
        c.useModel(B)
        release()
        await pass
        expect(mem.deletes).toEqual([])
        expect(mem.writes).toEqual([])
        for (const k of keys) expect(mem.files.has(k), k).toBe(true)
    })
})

describe('open reports loaded only for a load that applied', () => {
    test('a rejected list gives loaded false; a model switch during the load gives loaded false for the first model', async () => {
        await seedChunk(A, ['stored'], 10)
        const c = createLoreVectorCache(deps())
        await c.open('warmup-model')
        const realList = mem.list.bind(mem)
        let fail = true
        mem.list = async (prefix: string) => {
            if (fail) throw new Error('list failed')
            return realList(prefix)
        }
        expect((await c.open(A)).loaded).toBe(false)
        expect(c.lookup(A, rawHash('stored'))).toBeUndefined()
        fail = false
        mem.list = realList
        const d = createLoreVectorCache(deps())
        await d.open('warmup-model')
        let release: () => void = () => {}
        let held = false
        mem.list = async (prefix: string) => {
            if (prefix === folderOf(A) && !held) {
                held = true
                await new Promise<void>((r) => { release = r })
            }
            return realList(prefix)
        }
        const pending = d.open(A)
        await flush()
        expect(held).toBe(true)
        d.useModel(B)
        release()
        expect((await pending).loaded).toBe(false)
    })
})

describe('a superseded load is never served', () => {
    test('A, B, A while the first load holds its read: the stale rows are not served and open waits for the reload', async () => {
        const key = await seedChunk(A, ['gone'], 10)
        const c = createLoreVectorCache(deps())
        await c.open('warmup-model')
        const realRead = mem.read.bind(mem)
        let release: () => void = () => {}
        let held = false
        mem.read = async (k: string) => {
            const r = await realRead(k)
            if (!held) {
                held = true
                await new Promise<void>((res) => { release = res })
            }
            return r
        }
        const pending = c.open(A)
        await flush()
        expect(held).toBe(true)
        mem.files.delete(key)
        c.useModel(B)
        c.useModel(A)
        release()
        expect((await pending).loaded).toBe(true)
        expect(c.lookup(A, rawHash('gone'))).toBeUndefined()
    })
})

describe('E2 the load merges into memory', () => {
    test('a row added while the folder load is pending is still served after the load applies', async () => {
        await seedChunk(A, ['stored'], 10)
        const c = createLoreVectorCache(deps())
        await c.open('warmup-model')
        let release: () => void = () => {}
        let held = false
        const realList = mem.list.bind(mem)
        mem.list = async (prefix: string) => {
            if (prefix === folderOf(A) && !held) {
                held = true
                await new Promise<void>((r) => { release = r })
            }
            return realList(prefix)
        }
        c.useModel(A)
        await flush()
        expect(held).toBe(true)
        c.add(A, [rowOf('fresh')])
        release()
        expect((await c.open(A)).loaded).toBe(true)
        expect(c.lookup(A, rawHash('stored'))).toBeDefined()
        expect(c.lookup(A, rawHash('fresh'))).toBeDefined()
    })
})

describe('G18 persist-failed (MC-8127), cache part', () => {
    test('(a) the first rejected write is the only store write or delete; memory keeps serving', async () => {
        const writeSpy = vi.spyOn(mem, 'write')
        const deleteSpy = vi.spyOn(mem, 'delete')
        mem.failWrite = () => new Error('disk full')
        const c = createLoreVectorCache(deps({ now: () => 10 }))
        await c.open(A)
        c.add(A, [rowOf('m1')])
        await c.persist()
        expect(writeSpy).toHaveBeenCalledTimes(1)
        expect(c.storage()).toBe('memory-only')
        c.add(A, [rowOf('m2')])
        await c.persist()
        await c.gc(c.protect(A, hashes(['m1', 'm2'])))
        expect(writeSpy).toHaveBeenCalledTimes(1)
        expect(deleteSpy).not.toHaveBeenCalled()
        expect(mem.lists.filter((p) => p === LORE_VECTORS_PREFIX)).toEqual([])
        expect(c.lookup(A, rawHash('m1'))).toBeDefined()
        expect(c.lookup(A, rawHash('m2'))).toBeDefined()
    })

    test('(b) rows stored before the failure load again by reads after a switch away and back', async () => {
        await seedChunk(A, ['kept'], 10)
        const c = createLoreVectorCache(deps({ now: () => 20 }))
        await c.open(A)
        mem.failWrite = () => new Error('disk full')
        c.add(B, [rowOf('b-row')])
        await c.persist()
        expect(c.storage()).toBe('memory-only')
        await c.open(B)
        logsClear()
        expect((await c.open(A)).loaded).toBe(true)
        expect(c.lookup(A, rawHash('kept'))).toBeDefined()
        expect(mem.reads.length).toBeGreaterThan(0)
    })
})

describe('G19 read-only page, cache part', () => {
    test('stored rows load and serve; there is no write, delete or GC, and a damaged chunk stays', async () => {
        const good = await seedChunk(A, ['ro1', 'ro2'], 10)
        const bad = `${folderOf(A)}20-1x4-beef`
        mem.files.set(bad, new Uint8Array(8))
        setPageStorageMode({ kind: 'read-only', reason: 'backend-unavailable' })
        const c = createLoreVectorCache(deps({ mode: () => ({ kind: 'read-only', reason: 'backend-unavailable' }), capBytes: 1 }))
        expect((await c.open(A)).loaded).toBe(true)
        expect(c.storage()).toBe('read-only')
        expect(c.lookup(A, rawHash('ro1'))).toBeDefined()
        c.add(A, [rowOf('new')])
        await c.persist()
        await c.gc(c.protect(A, hashes(['ro1', 'ro2'])))
        expect(mem.writes).toEqual([])
        expect(mem.deletes).toEqual([])
        expect(mem.files.has(bad)).toBe(true)
        expect(mem.files.has(good)).toBe(true)
    })
})

describe('T19 a 3072-wide hosted model (openai3large) round-trips, chunks and evicts under the cap', () => {
    const MODEL = 'openai3large|||'
    const DIM = 3072
    const FOUR_MIB = 4 * 1024 * 1024

    test('guard: 316 rows split into chunks of at most 4 MiB and read back exactly', async () => {
        expect(MAX_DIM).toBeGreaterThanOrEqual(DIM)
        expect(unitsPerChunk(DIM)).toBeLessThan(316)
        const texts = Array.from({ length: 316 }, (_, i) => `wide-${i}`)
        const w = createLoreVectorCache(deps({ now: () => 5 }))
        await w.open(MODEL)
        w.add(MODEL, texts.map((t) => rowOf(t, DIM)))
        await w.persist()
        const keys = v1Keys()
        expect(keys.length).toBeGreaterThanOrEqual(2)
        for (const key of keys) expect(mem.files.get(key)!.length, key).toBeLessThanOrEqual(FOUR_MIB)
        const r = createLoreVectorCache(deps())
        await r.open(MODEL)
        for (const t of texts) expect(Array.from(r.lookup(MODEL, rawHash(t))!), t).toEqual(Array.from(vecOf(t, DIM)))
    })

    test('guard: a cap of two rows evicts the oldest unprotected chunk and keeps the protected one', async () => {
        const keys: string[] = []
        for (const [text, at] of [['w-a', 10], ['w-b', 20], ['w-c', 30]] as const) keys.push(await seedChunk(MODEL, [text], at, DIM))
        const c = createLoreVectorCache(deps({ capBytes: 2 * DIM * 4 }))
        await c.open(MODEL)
        await c.gc(c.protect(MODEL, hashes(['w-a'])))
        expect(mem.deletes).toEqual([keys[1]])
        expect(mem.files.has(keys[0])).toBe(true)
        expect(mem.files.has(keys[2])).toBe(true)
    })
})
