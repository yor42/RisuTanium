/**
 * Synthetic ChroMemory vector folders for the `.rtb` equality tests: folders are written by the real persist writer
 * (`DenseStore`, `requestPersist`, `flushVectorPersist`) over a byte store the caller names, so every record is as the
 * producer lays it out. Hand-written parts exist only where the producer cannot make them: a newer version's folder, a
 * damaged head, an unknown sibling file and a chunk whose f32 payload carries -0, a subnormal, a large finite value and
 * a NaN payload (copied raw; the chunk decoder drops a non-finite unit, so no test asserts loaded rows for it).
 *
 * Test files route the page store to the fixture with `appStoreModuleMock` and the database answer with
 * `databaseOverride`, both through `vi.mock` factories, and call `resetVectorWorld` before each test.
 */
import { createHash } from 'node:crypto'
import { expect } from 'vitest'
import { setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import type { IndexedUnit } from 'src/ts/process/memory/chroMemory/chatIndex'
import { DenseStore } from 'src/ts/process/memory/chroMemory/dense'
import { rawHash } from 'src/ts/process/memory/chroMemory/records'
import {
    MAGIC,
    MAX_RECORD_BYTES,
    PREFIX,
    chatKeyOf,
    encodeChunk,
    encodeHead,
    flushVectorPersist,
    headKey,
    loadPersisted,
    parseHead,
    requestPersist,
    resetVectorPersistForTests,
    segOf,
    unitsPerChunk,
} from 'src/ts/process/memory/chroMemory/vectorPersist'

export const MODEL = 'modelA|u|c|tag'
const encoder = new TextEncoder()

/** The store the page's `getAppStore` answers with while a fixture persists; the persist writer reads it there. */
export const vectorHolder: { store: ByteStore | null } = { store: null }

/** What the database answers: the engine on and the hybrid retrieval, so the persist gate is open. */
export const vectorDb = { modules: [] as unknown[], ltmEngine: true as boolean | undefined, ltmSettings: { retrieval: 'hybrid' } as unknown }

export function appStoreModuleMock(): Record<string, unknown> {
    return {
        getAppStore: async () => {
            if (vectorHolder.store === null) {
                throw new Error('the fixture names no page store')
            }
            return vectorHolder.store
        },
        getAppStoreKind: async () => 'tauri',
        pageStoreIsOpfsTransitional: async () => false,
    }
}

/** The real database module with only `getDatabase` answering the fixture's database. */
export function databaseOverride(actual: Record<string, unknown>): Record<string, unknown> {
    return { ...actual, getDatabase: () => vectorDb }
}

export function resetVectorWorld(): void {
    vectorHolder.store = null
    vectorDb.ltmEngine = true
    vectorDb.ltmSettings = { retrieval: 'hybrid' }
    setPageStorageMode({ kind: 'store2' })
    resetVectorPersistForTests()
    if (typeof document !== 'undefined') {
        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    }
}

/** A memory store that, like the native stores (`conditionalWrites: false`), rejects every conditional write and delete. */
export function strictConditions<T extends MemoryByteStore>(store: T): T {
    const refuse = (what: string): never => {
        throw new Error(`the store takes only unconditional ${what}`)
    }
    const write = store.write.bind(store)
    const remove = store.delete.bind(store)
    const removeMany = store.deleteMany.bind(store)
    store.write = async (key, bytes, condition) => (condition === 'unconditional' ? write(key, bytes, condition) : refuse('writes'))
    store.delete = async (key, condition) => (condition === 'unconditional' ? remove(key, condition) : refuse('deletes'))
    store.deleteMany = async (entries) => (entries.every((entry) => entry.condition === 'unconditional') ? removeMany(entries) : refuse('deletes'))
    return store
}

// ---------------------------------------------------------------- persisted chats

export interface ChatSpec {
    label: string
    owner: string
    chat: string
    units: number
    dim: number
    /** Added to the vector formula so two folders never share a payload. */
    salt?: number
    text?: (i: number) => string
}

/** A chat persisted through the real writer, with the means to edit its units and persist again. */
export interface PersistedChat {
    spec: ChatSpec
    seg: string
    dense: DenseStore
    edit(index: number, cycle: number): Promise<void>
}

function unitOf(spec: ChatSpec, i: number, text?: string): IndexedUnit {
    const makeText = spec.text ?? ((n: number) => `text number ${n}`)
    return { key: `rec${i}\u0000hash${i}`, ordinal: i % 2, off: 0, text: text ?? makeText(i) }
}

function vecOf(i: number, dim: number, salt: number): Float32Array {
    return Float32Array.from({ length: dim }, (_, d) => ((i * 31 + d * 7 + salt * 13) % 97) / 97 + 0.01)
}

/** Persists `spec.units` units of a chat into `store` through the real writer. */
export async function persistChat(store: ByteStore, spec: ChatSpec): Promise<PersistedChat> {
    vectorHolder.store = store
    const salt = spec.salt ?? 0
    const dense = new DenseStore()
    dense.bindPersist({ chaId: spec.owner, chatId: spec.chat })
    dense.useModel(MODEL)
    for (let i = 0; i < spec.units; i++) {
        dense.set(unitOf(spec, i), vecOf(i, spec.dim, salt))
    }
    requestPersist(dense)
    await flushVectorPersist()
    return {
        spec,
        seg: segOf(chatKeyOf(spec.owner, spec.chat)),
        dense,
        edit: async (index, cycle) => {
            vectorHolder.store = store
            dense.set(unitOf(spec, index, `edited ${cycle} of unit ${index}`), vecOf(index + 1000 * (cycle + 1), spec.dim, salt))
            requestPersist(dense)
            await flushVectorPersist()
        },
    }
}

async function headOf(store: ByteStore, seg: string) {
    const head = parseHead((await store.read(headKey(seg))).bytes)
    if (head === null) {
        throw new Error(`the fixture folder ${seg} has no readable head`)
    }
    return head
}

// ---------------------------------------------------------------- hand-written parts

/** A newer version's head (v 2) with one chunk and one sibling the reader knows nothing about. */
export async function writeForeignFolder(store: ByteStore, seg: string): Promise<void> {
    const head = encoder.encode(JSON.stringify({ f: MAGIC, v: 2, next: { shape: 'unknown', note: '새 버전 \u{1F98A}' } }))
    await store.write(`${PREFIX}${seg}/head`, head, 'unconditional')
    await store.write(`${PREFIX}${seg}/c1`, Uint8Array.of(9, 8, 7, 6, 5), 'unconditional')
    await store.write(`${PREFIX}${seg}/future-index`, Uint8Array.of(1, 2, 3), 'unconditional')
}

/** A head that is not JSON, with a chunk beside it. */
export async function writeDamagedFolder(store: ByteStore, seg: string): Promise<void> {
    await store.write(`${PREFIX}${seg}/head`, encoder.encode('{"f": "chromemory-vectors", "v": 1, '), 'unconditional')
    await store.write(`${PREFIX}${seg}/c3`, Uint8Array.of(4, 4, 4, 4), 'unconditional')
}

/** A sibling file of a readable folder that no version of the cache names. */
export async function writeUnknownSibling(store: ByteStore, seg: string, name = 'x1'): Promise<void> {
    await store.write(`${PREFIX}${seg}/${name}`, Uint8Array.of(1, 1, 2, 3), 'unconditional')
}

/** The f32 bit patterns of the special chunk, in order: -0, the smallest subnormal, the largest finite, a quiet NaN with a payload, a signalling NaN, then finite values. */
export const SPECIAL_BITS: readonly number[] = [0x80000000, 0x00000001, 0x7f7fffff, 0x7fc12345, 0x7fa00001, 0x3f800000, 0x00400000, 0xff7fffff]

/** A readable folder (head and one chunk of two rows, dim 4) whose payload holds `SPECIAL_BITS`, written as raw bytes. */
export async function writeSpecialFloatFolder(store: ByteStore, seg: string): Promise<{ chunk: Uint8Array }> {
    const model = rawHash(MODEL)
    const rows = [0, 1].map((i) => ({ key: `special${i}\u0000h`, ordinal: 0, textHash: `th${i}`, vec: new Float32Array(4) }))
    const chunk = encodeChunk(model, 4, rows)
    const j = new DataView(chunk.buffer).getUint32(0, true)
    const bits = new Uint32Array(chunk.buffer, 4 + j, SPECIAL_BITS.length)
    SPECIAL_BITS.forEach((value, i) => { bits[i] = value })
    const head = encodeHead({ f: MAGIC, v: 1, g: 1, w: 'test', owner: 'special-owner', chat: 'special-chat', model, label: 'modelA', dim: 4, chunks: [1], at: 1 })
    await store.write(`${PREFIX}${seg}/c1`, chunk, 'unconditional')
    await store.write(`${PREFIX}${seg}/head`, head, 'unconditional')
    return { chunk }
}

/** `length` bytes of a deterministic, incompressible stream, so a zip method cannot shrink it. */
export function noiseBytes(length: number, seed = 1): Uint8Array {
    const out = new Uint8Array(length)
    let state = (seed * 2654435761) >>> 0
    for (let i = 0; i < length; i++) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        out[i] = state >>> 24
    }
    return out
}

// ---------------------------------------------------------------- the world

export interface VectorWorld {
    /** The chats whose folders the real writer made and a loader can read back. */
    chats: PersistedChat[]
    big: PersistedChat
    compacted: PersistedChat
    shadowed: PersistedChat
    korean: PersistedChat
    nonBmp: PersistedChat
    foreignSeg: string
    damagedSeg: string
    specialSeg: string
    siblingSegs: string[]
}

/** The foreign seg is not ASCII, so the carried key and the stores' key rules see a Korean and a non-BMP name. */
export const FOREIGN_SEG = '낯선-\u{1F98A}-seg'
export const DAMAGED_SEG = 'damaged-head'
export const SPECIAL_SEG = 'special-floats'

/**
 * Persists the whole set into `store`: a multi-chunk folder at dim 3072 (more units than one chunk holds), a compacted
 * folder (`g >= 2`, the old chunk numbers gone), a folder with a shadowed row, Korean and non-BMP ids, then the hand-written
 * parts. Each producer-made precondition is checked, so a change of the writer's layout fails here and not as a silent
 * weaker fixture. Five readable folders come from the writer, under the cache's cap of eight.
 */
export async function seedVectorWorld(store: ByteStore, options: { foreign?: boolean } = {}): Promise<VectorWorld> {
    const perChunk = unitsPerChunk(3072)
    const big = await persistChat(store, { label: 'multi-chunk dim 3072', owner: 'owner-big', chat: 'chat-big', units: perChunk + 15, dim: 3072, salt: 1 })
    expect((await headOf(store, big.seg)).chunks.length).toBeGreaterThanOrEqual(2)

    const compacted = await persistChat(store, { label: 'compacted', owner: 'owner-c', chat: 'chat-c', units: 6, dim: 8, salt: 2 })
    for (let cycle = 0; cycle < 7; cycle++) {
        await compacted.edit(cycle % 6, cycle)
    }
    expect((await headOf(store, compacted.seg)).chunks).toHaveLength(1)
    await compacted.edit(2, 7)
    const compactedHead = await headOf(store, compacted.seg)
    expect(compactedHead.g).toBeGreaterThanOrEqual(2)
    expect(Math.min(...compactedHead.chunks)).toBeGreaterThan(2)
    expect(await store.list(`${PREFIX}${compacted.seg}/c1`)).toEqual([])

    const shadowed = await persistChat(store, { label: 'shadowed row', owner: 'owner-s', chat: 'chat-s', units: 5, dim: 8, salt: 3 })
    await shadowed.edit(1, 0)
    const shadowedHead = await headOf(store, shadowed.seg)
    expect(shadowedHead.g).toBe(2)
    expect(shadowedHead.chunks).toEqual([1, 2])

    const korean = await persistChat(store, {
        label: 'korean ids', owner: '캐릭터-한글', chat: '채팅-일번', units: 4, dim: 8, salt: 4,
        text: (i) => `한국어 문장 ${i} 입니다`,
    })
    const nonBmp = await persistChat(store, {
        label: 'non-BMP ids', owner: 'fox-\u{1F98A}-\u{1D4D0}', chat: 'chat-\u{1F600}\u{1D7D9}', units: 4, dim: 8, salt: 5,
        text: (i) => `\u{1F600} unit ${i} \u{1D4D0}`,
    })

    await writeUnknownSibling(store, big.seg, 'x1')
    await writeUnknownSibling(store, korean.seg, 'notes')
    if (options.foreign !== false) {
        await writeForeignFolder(store, FOREIGN_SEG)
    }
    await writeDamagedFolder(store, DAMAGED_SEG)
    await writeSpecialFloatFolder(store, SPECIAL_SEG)
    return {
        chats: [big, compacted, shadowed, korean, nonBmp],
        big, compacted, shadowed, korean, nonBmp,
        foreignSeg: FOREIGN_SEG,
        damagedSeg: DAMAGED_SEG,
        specialSeg: SPECIAL_SEG,
        siblingSegs: [big.seg, korean.seg],
    }
}

// ---------------------------------------------------------------- comparing

export interface KeyDigest {
    length: number
    sha256: string
}

export function digestOfBytes(bytes: Uint8Array): KeyDigest {
    return { length: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
}

/** Every key under `prefix` with its length and SHA-256: bound-sized values are never compared element by element. */
export async function digestStore(store: ByteStore, prefix: string = PREFIX): Promise<Map<string, KeyDigest>> {
    const out = new Map<string, KeyDigest>()
    for (const key of (await store.list(prefix)).sort()) {
        const bytes = (await store.read(key)).bytes
        if (bytes === null) {
            throw new Error(`the key ${key} was listed and then read as absent`)
        }
        out.set(key, digestOfBytes(bytes))
    }
    return out
}

/** The key set first (so a missing or extra key is named as a set difference), then each key's length and SHA-256. */
export function expectSameStoreContents(actual: ReadonlyMap<string, KeyDigest>, expected: ReadonlyMap<string, KeyDigest>): void {
    const actualKeys = [...actual.keys()].sort()
    const expectedKeys = [...expected.keys()].sort()
    expect(actualKeys.filter((key) => !expected.has(key)), 'keys only the restored store holds').toEqual([])
    expect(expectedKeys.filter((key) => !actual.has(key)), 'keys the restored store lost').toEqual([])
    expect(actualKeys).toEqual(expectedKeys)
    for (const key of expectedKeys) {
        expect(actual.get(key), key).toEqual(expected.get(key))
    }
}

function bitsOf(vec: Float32Array): Uint32Array {
    return new Uint32Array(vec.buffer, vec.byteOffset, vec.length)
}

/** The rows `loadPersisted` gives for one chat from both stores: the same count, keys, hashes and f32 bit patterns. */
export async function expectSameLoadedRows(restored: ByteStore, source: ByteStore, chat: PersistedChat): Promise<void> {
    const id = { owner: chat.spec.owner, chat: chat.spec.chat, modelKey: MODEL }
    const want = await loadPersisted(source, id)
    const got = await loadPersisted(restored, id)
    expect(want.kind, `${chat.spec.label} at the source`).toBe('loaded')
    expect(got.kind, `${chat.spec.label} after the restore`).toBe('loaded')
    expect(got.dropped).toBe(0)
    expect(got.rows.length).toBe(chat.spec.units)
    expect(want.rows.length).toBe(chat.spec.units)
    const order = (a: { key: string, ordinal: number }, b: { key: string, ordinal: number }): number => (a.key + a.ordinal < b.key + b.ordinal ? -1 : 1)
    const wantRows = [...want.rows].sort(order)
    const gotRows = [...got.rows].sort(order)
    for (let r = 0; r < wantRows.length; r++) {
        const a = wantRows[r]
        const b = gotRows[r]
        expect([b.key, b.ordinal, b.textHash, b.seq]).toEqual([a.key, a.ordinal, a.textHash, a.seq])
        const x = bitsOf(a.vec)
        const y = bitsOf(b.vec)
        expect(y.length).toBe(x.length)
        let differing = -1
        for (let i = 0; i < x.length; i++) {
            if (x[i] !== y[i]) {
                differing = i
                break
            }
        }
        expect(differing, `${chat.spec.label} row ${r}: first differing f32 bit pattern`).toBe(-1)
    }
}

export { MAX_RECORD_BYTES }

/** The whole database module as a node-environment test mocks it: the real one pulls in the page and its media queries. */
export function databaseModuleMock(): Record<string, unknown> {
    return { getDatabase: () => vectorDb, appVer: '0.0.0-test' }
}
