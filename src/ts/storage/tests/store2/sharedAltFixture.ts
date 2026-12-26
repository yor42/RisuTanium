/**
 * Test-only builder of the shared-memory form of the alternatives (type 25, `v: 2`), written from the format text alone:
 * its own sorted-key JSON, its own item ids (node:crypto) and its own frames (`oracleFrame`, node:zlib). It imports
 * nothing from the codec or from the canonical encoder under test, so a mistake there cannot rewrite what a test expects.
 * `installAlt` replaces the type 25 units of a chat in a tree the real encoder wrote and re-frames the shard and the
 * manifest.
 */
import { createHash } from 'node:crypto'
import { oracleFrame } from './goldenVectors'

type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
type JsonBag = { [key: string]: Json }

export const POOL_DEPTH_LIMIT = 512
export const SHARED_TOKEN = 'chat-alt-shared'
const ALT_TOKEN = 'chat-alt'
const ALT_UNIT_TYPE = 25
const MANIFEST_TYPE = 2
const SHARD_TYPE = 3
const COMMIT_TYPE = 1

export interface Target {
    store: string
    list: string
}

/** The lists the writer of the format shares; a list of another name is shared only when a test names it. */
export const WRITER_TARGETS: readonly Target[] = [
    { store: 'hypaV3Data', list: 'summaries' },
    { store: 'hypaV2Data', list: 'mainChunks' },
    { store: 'hypaV2Data', list: 'chunks' },
]

function isBag(value: unknown): value is JsonBag {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** JSON with object keys in UTF-16 code unit order at every level and no whitespace. */
export function sortedJson(value: unknown): string {
    if (Array.isArray(value)) {
        return `[${value.map(sortedJson).join(',')}]`
    }
    if (isBag(value)) {
        return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${sortedJson(value[key])}`).join(',')}}`
    }
    return JSON.stringify(value) as string
}

export function itemId(item: unknown): string {
    return createHash('sha256').update(sortedJson(item), 'utf8').digest('base64url').slice(0, 16)
}

function shallow(source: JsonBag): JsonBag {
    const copy: JsonBag = {}
    for (const key of Object.keys(source)) {
        Object.defineProperty(copy, key, { value: source[key], enumerable: true, writable: true, configurable: true })
    }
    return copy
}

function set(target: JsonBag, key: string, value: Json): void {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}

function withinItemRule(value: unknown, depth: number): boolean {
    if (typeof value === 'number') {
        return Number.isFinite(value)
    }
    if (typeof value !== 'object' || value === null) {
        return true
    }
    return depth <= POOL_DEPTH_LIMIT && Object.values(value).every(child => withinItemRule(child, depth + 1))
}

/** The writer's list rule: non-empty, every element a valid object item, elements averaging at least 64 bytes. */
function writerShares(list: Json): boolean {
    if (!Array.isArray(list) || list.length === 0 || !list.every(item => isBag(item) && withinItemRule(item, 1))) {
        return false
    }
    return list.reduce<number>((sum, item) => sum + Buffer.byteLength(sortedJson(item), 'utf8'), 0) >= 64 * list.length
}

export interface Shared {
    stored: JsonBag[]
    refs: (null | { [store: string]: { [list: string]: string } })[]
    /** The distinct items, in first-use order. */
    items: Json[]
}

/**
 * The records with their shared lists replaced by `null`, the `refs` entry of each and the items they name. Without
 * `targets` the writer's three lists and its list rule apply; with them, each named list is shared whatever it holds.
 */
export function shareRecords(records: readonly unknown[], targets?: readonly Target[]): Shared {
    const items: Json[] = []
    const seen = new Set<string>()
    const stored: JsonBag[] = []
    const refs: Shared['refs'] = []
    for (const record of records as readonly JsonBag[]) {
        const copy = shallow(record)
        let entry: Shared['refs'][number] = null
        const mem = record.mem
        if (isBag(mem)) {
            const memCopy = shallow(mem)
            for (const { store, list } of targets ?? WRITER_TARGETS) {
                const held = Object.hasOwn(memCopy, store) ? memCopy[store] : undefined
                if (!isBag(held) || !Object.hasOwn(held, list)) {
                    continue
                }
                const values = held[list]
                if (!Array.isArray(values) || values.length === 0 || (targets === undefined && !writerShares(values))) {
                    continue
                }
                const ids = values.map((item) => {
                    const id = itemId(item)
                    if (!seen.has(id)) {
                        seen.add(id)
                        items.push(item)
                    }
                    return id
                }).join('')
                const storeCopy = shallow(held)
                set(storeCopy, list, null)
                set(memCopy, store, storeCopy)
                // Null prototypes: a store or list named `__proto__` is a key like any other.
                entry ??= Object.create(null) as { [store: string]: { [list: string]: string } }
                entry[store] ??= Object.create(null) as { [list: string]: string }
                entry[store][list] = ids
            }
            if (entry !== null) {
                set(copy, 'mem', memCopy)
            }
        }
        stored.push(copy)
        refs.push(entry)
    }
    return { stored, refs, items }
}

export function summary(tag: string): JsonBag {
    return { text: `summary ${tag}: ${'the story went on and on '.repeat(4)}`, chatMemos: [`m-${tag}`], isImportant: false }
}

export function chunkItem(tag: string): JsonBag {
    return { text: `chunk ${tag}: ${'a paragraph of what happened before '.repeat(3)}`, chatMemos: [`m-${tag}`], lastChatMemo: `m-${tag}` }
}

/** Three kept rerolls with shared memory: a summary of one is held by another, and one record has no memory at all. */
export function memoryRecords(): JsonBag[] {
    return [
        {
            m: { role: 'char', data: 'kept one', chatId: 'r-1' }, p: 'msg-1', a: 1,
            mem: {
                hypaV3Data: { metrics: { lastRandomSummaries: [1] }, summaries: [summary('a'), summary('b')] },
                hypaV2Data: { chunks: [chunkItem('c1'), chunkItem('c2')], lastMainChunkID: 0, mainChunks: [chunkItem('m1')] },
                lastMemory: 'msg-2',
            },
        },
        { m: { role: 'char', data: 'kept two', chatId: 'r-2' }, p: 'r-1', a: 2, mem: { hypaV3Data: { summaries: [summary('b'), summary('c')] } } },
        { m: { role: 'char', data: 'kept three', chatId: 'r-3' }, p: 'msg-1', a: 3 },
    ]
}

/** One type 25 unit as its payload text and the count its Ref states. */
export interface BuiltUnit {
    payload: string
    count: number
}

export interface BuildOptions {
    targets?: readonly Target[]
    /** Records per record unit (default: all in one). */
    recordsPerUnit?: number
    /** Items per pool unit (default: all in one). */
    itemsPerPool?: number
}

function chunked<T>(values: readonly T[], size: number): T[][] {
    const out: T[][] = []
    for (let i = 0; i < values.length; i += size) {
        out.push(values.slice(i, i + size))
    }
    return out
}

export function poolUnit(items: readonly unknown[]): BuiltUnit {
    return { payload: sortedJson({ v: 2, recs: [], pool: items }), count: 0 }
}

/** The record units of `records` followed by the pool units, as the writer orders them. */
export function sharedUnits(records: readonly unknown[], options: BuildOptions = {}): { records: BuiltUnit[], pools: BuiltUnit[] } {
    const shared = shareRecords(records, options.targets)
    const per = options.recordsPerUnit ?? Math.max(1, shared.stored.length)
    const perPool = options.itemsPerPool ?? Math.max(1, shared.items.length)
    const refs = chunked(shared.refs, per)
    return {
        records: chunked(shared.stored, per).map((recs, i) => ({ payload: sortedJson({ v: 2, recs, refs: refs[i] }), count: recs.length })),
        pools: chunked(shared.items, perPool).map(poolUnit),
    }
}

/** A record unit of today's form. */
export function plainUnit(records: readonly unknown[]): BuiltUnit {
    return { payload: sortedJson({ v: 1, recs: records }), count: records.length }
}

/** What `installAlt` needs of a byte store: the memory backend of the tests. */
export interface FixtureStore {
    snapshot(): Map<string, Uint8Array>
    poke(key: string, bytes: Uint8Array | null): void
}

function payloadOf(bytes: Uint8Array): JsonBag {
    return JSON.parse(new TextDecoder().decode(bytes.subarray(16, bytes.length - 4))) as JsonBag
}

function crcOf(frame: Uint8Array): number {
    return new DataView(frame.buffer, frame.byteOffset + frame.length - 4, 4).getUint32(0, true)
}

let serial = 0

export interface Installed {
    /** The keys of the units put, in order. */
    keys: string[]
    /** The shard entry that holds the chat, as rewritten. */
    entry: JsonBag
}

/**
 * Puts `units` into the store as the chat's type 25 units (replacing the ones its entry named), and re-frames the shard,
 * the manifest and the commit key's token list. The token `chat-alt-shared` is added when a unit is a pool unit.
 */
export function installAlt(store: FixtureStore, manifestKey: string, chatId: string, units: readonly BuiltUnit[]): Installed {
    const manifestBytes = store.snapshot().get(manifestKey)
    if (manifestBytes === undefined) {
        throw new Error(`No manifest ${manifestKey}.`)
    }
    const manifest = payloadOf(manifestBytes)
    const keys: string[] = []
    const refs = units.map((unit) => {
        const key = `store2/u-${String(++serial).padStart(26, '0')}`
        const frame = oracleFrame(ALT_UNIT_TYPE, unit.payload)
        store.poke(key, frame)
        keys.push(key)
        return [key.slice('store2/'.length), frame.length, crcOf(frame), unit.count] as Json[]
    })
    const shards = manifest.shards as Json[][]
    for (const [index, shardRef] of shards.entries()) {
        const shardKey = `store2/${shardRef[0]}`
        const shard = payloadOf(store.snapshot().get(shardKey) as Uint8Array)
        const entry = (shard.entries as JsonBag[]).find(candidate => (candidate.chats as JsonBag[]).some(chat => chat.cid === chatId))
        if (entry === undefined) {
            continue
        }
        const chat = (entry.chats as JsonBag[]).find(candidate => candidate.cid === chatId) as JsonBag
        chat.alt = refs
        const framed = oracleFrame(SHARD_TYPE, sortedJson(shard))
        store.poke(shardKey, framed)
        shards[index] = [shardRef[0], framed.length, crcOf(framed)]
        const tokens = new Set(manifest.req as string[])
        tokens.add(ALT_TOKEN)
        if (units.some(unit => unit.count === 0)) {
            tokens.add(SHARED_TOKEN)
        }
        manifest.req = [...tokens].sort()
        store.poke(manifestKey, oracleFrame(MANIFEST_TYPE, sortedJson(manifest)))
        for (const [key, bytes] of store.snapshot()) {
            if (bytes[5] === COMMIT_TYPE) {
                const commit = payloadOf(bytes)
                commit.req = [...new Set([...(commit.req as string[]), ...tokens])].sort()
                store.poke(key, oracleFrame(COMMIT_TYPE, sortedJson(commit)))
            }
        }
        return { keys, entry }
    }
    throw new Error(`No shard entry holds the chat ${chatId}.`)
}
