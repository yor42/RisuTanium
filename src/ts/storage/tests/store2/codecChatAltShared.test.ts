// @vitest-environment node
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { switchTo } from '../../../process/chatTree'
import { checkReqTokens } from '../../../drive/rtb/refsFingerprint'
import type { JsonObject, JsonValue } from '../../blockFrame'
import type { Chat, Database } from '../../database.svelte'
import { createMemoryBackend, type MemoryBackend } from '../../store2/backend'
import {
    assembleChat, assembleChatEntry, assembleDatabase, CodecAssembleError, encodeDatabase, firstUnresolved, idOfItem, poolOf, resolveAlt,
    todayAltUnits, unitMapSource, type EncodedTree, type UnitSource,
} from '../../store2/codec'
import {
    encodeUnit, KNOWN_REQ, parseChatAlt, readUnit, UNIT_TYPE,
    type AltRecord, type ChatAltBody, type ChatEntry, type Shard, type ShardEntry, type StoredAltRecord,
} from '../../store2/format'
import { createLeafFallback } from '../../store2/leafFallback'
import { previousOfTree } from '../../store2/previousOfTree'
import { bootToday, chatOf } from './altSharedWorld'
import { readTreeBytes } from '../../store2/treeBytes'
import { createClock, seedTree, testEnv } from '../store2SaveKit'
import {
    bodyOf, buildLegacyCases, buildSmall, buildT3, buildT4, buildT5Chat, chat, dbWithCharacters, encodeWith, fakeLists, message,
    mulberry32, profileWithChats, prosePool, sparseCharacter, type Obj,
} from './codecFixtures'
import { GOLDEN_VECTORS, hexToBytes } from './goldenVectors'
import {
    chunkItem, installAlt, itemId, memoryRecords as records, plainUnit, poolUnit, shareRecords, sharedUnits, sortedJson, summary, SHARED_TOKEN,
    type BuiltUnit,
} from './sharedAltFixture'

/**
 * The reader of the shared-memory form of the alternatives (type 25, `v: 2`): record units that name memory items by
 * content id and pool units that hold them. The units read here are built by the independent `sharedAltFixture` or are
 * golden vectors, not by the writer. Labels: new rule, except the last block of the today-form guard.
 */

const CHAT_ID = 'chat-shared-1'

// ---- fixtures ----

function chatWith(alt: Obj[] | undefined, live?: Obj): Obj {
    const rng = mulberry32(31)
    const pool = prosePool(rng, 6, 20, 60)
    const out = chat(rng, 0, Array.from({ length: 3 }, (_, i) => ({ ...message(rng, pool, i, 40), chatId: `msg-${i}` })))
    out.id = CHAT_ID
    if (alt !== undefined) {
        out.alt = alt
    }
    if (live !== undefined) {
        out.hypaV3Data = live
    }
    return out
}

function holder(one: Obj): Database {
    const rng = mulberry32(5)
    return dbWithCharacters([sparseCharacter(rng, prosePool(rng, 5, 10, 40), 'holder', 'Holder', [one], [])])
}

interface World {
    memory: MemoryBackend
    tree: EncodedTree
    manifestKey: string
    entry: ShardEntry
    keys: string[]
}

/** A store the real encoder wrote, with the chat's type 25 units replaced by `units`. */
async function world(units: readonly BuiltUnit[], live?: Obj): Promise<World> {
    const memory = createMemoryBackend()
    const seeded = await seedTree(memory, JSON.parse(JSON.stringify(holder(chatWith([records()[0]], live)))) as Database, testEnv(createClock(), 4242), fakeLists)
    const installed = installAlt(memory, seeded.manifestKey, CHAT_ID, units)
    return { memory, tree: seeded.tree, manifestKey: seeded.manifestKey, entry: installed.entry as unknown as ShardEntry, keys: installed.keys }
}

function sourceOf(memory: MemoryBackend): UnitSource {
    return { get: key => memory.snapshot().get(key) }
}

async function assembledChat(w: World): Promise<Obj> {
    const read = await readTreeBytes(w.memory, w.manifestKey)
    if (read.status !== 'ok') {
        throw new Error(`The tree read ${read.status}.`)
    }
    expect(read.flagged).toEqual([])
    const database = assembleDatabase(read.tree.manifest, read.tree.source)
    return (database.characters[0] as unknown as { chats: Obj[] }).chats[0]
}

function parsed(units: readonly BuiltUnit[]): ChatAltBody[] {
    return units.map((unit) => {
        const result = parseChatAlt(JSON.parse(unit.payload) as JsonValue)
        if (result.status !== 'ok') {
            throw new Error(`The unit did not parse: ${result.status}`)
        }
        return result.value
    })
}

function assembleBodies(bodies: readonly ChatAltBody[], tolerant = false): JsonObject {
    return assembleChat({ v: 1, f: {} }, [{ v: 1, msgs: [] }], 'chat', bodies, tolerant)
}

/** The JSON text of `records` as the store gives them back: keys sorted, as the unit text holds them. */
function storedText(value: unknown): string {
    return JSON.stringify(JSON.parse(sortedJson(value)))
}

const units = (all: { records: BuiltUnit[], pools: BuiltUnit[] }): BuiltUnit[] => [...all.records, ...all.pools]

// ---- R1: the golden vectors decode ----

function vectorBody(id: string): ChatAltBody {
    const vector = GOLDEN_VECTORS.find(candidate => candidate.id === id)
    if (vector === undefined) {
        throw new Error(`No vector ${id}.`)
    }
    const read = readUnit(hexToBytes(vector.hex), UNIT_TYPE.chatAlt)
    if (read.status !== 'ok') {
        throw new Error(`${id} did not parse.`)
    }
    return read.value.body as ChatAltBody
}

describe('R1: the golden vectors', () => {
    test('V1 and V2 assemble to the records with their summaries put back', () => {
        const alt = assembleBodies([vectorBody('chat-alt-V1-refs'), vectorBody('chat-alt-V2-pool')]).alt
        expect(JSON.stringify(alt)).toBe(JSON.stringify([
            {
                a: 1, m: { chatId: 'r-1', data: 'kept', role: 'char' },
                mem: {
                    hypaV3Data: {
                        metrics: { lastRandomSummaries: [1] },
                        summaries: [
                            { chatMemos: ['m-1', 'm-2'], isImportant: false, text: 'First summary.' },
                            { chatMemos: ['m-3'], isImportant: false, text: 'Second summary.' },
                        ],
                    },
                    lastMemory: 'm-2',
                },
                p: 'm-3',
            },
            { a: 2, m: { chatId: 'r-2', data: 'next', role: 'char' }, p: 'r-1' },
        ]))
    })

    test('V3 and V4: a store and a list no writer names, holding a string item twice', () => {
        const alt = assembleBodies([vectorBody('chat-alt-V3-refs-later-list'), vectorBody('chat-alt-V4-pool-string')]).alt
        expect(JSON.stringify(alt)).toBe(JSON.stringify([
            { a: 3, m: { chatId: 'r-3', data: 'later', role: 'char' }, mem: { futureStore: { notes: ['a plain string', 'a plain string'] } }, p: 'm-3' },
        ]))
    })
})

// ---- R2: the validation table ----

const ID = itemId('x')
const record = (mem?: unknown): Obj => ({ m: {}, p: null, a: 1, ...(mem === undefined ? {} : { mem }) })
const withList = (): Obj => record({ s: { l: null } })
const refsBody = (recs: unknown[], refs: unknown): Obj => ({ v: 2, recs, refs })
const poolBody = (pool: unknown, recs: unknown = []): Obj => ({ v: 2, recs, pool })
const nested = (depth: number): unknown => {
    let value: unknown = 'leaf'
    for (let i = 0; i < depth; i++) {
        value = [value]
    }
    return value
}

const DAMAGED: [string, Obj][] = [
    ['v 1 with empty recs', { v: 1, recs: [] }],
    ['v 1 with refs', { v: 1, recs: [record()], refs: [null] }],
    ['v 1 with pool', { v: 1, recs: [record()], pool: ['x'] }],
    ['v 2 with neither refs nor pool', { v: 2, recs: [record()] }],
    ['v 2 with both', { v: 2, recs: [], refs: [], pool: ['x'] }],
    ['refs not a list', refsBody([record()], {})],
    ['refs shorter than recs', refsBody([record(), record()], [null])],
    ['refs longer than recs', refsBody([record()], [null, null])],
    ['refs with empty recs', refsBody([], [])],
    ['pool not a list', poolBody({})],
    ['pool empty', poolBody([])],
    ['pool with records', poolBody(['x'], [record()])],
    ['a refs entry that is a number', refsBody([withList()], [1])],
    ['a refs entry that is a string', refsBody([withList()], ['s'])],
    ['a refs entry that is a list', refsBody([withList()], [[]])],
    ['a refs entry without a key', refsBody([withList()], [{}])],
    ['a store object without a key', refsBody([withList()], [{ s: {} }])],
    ['a store value that is a number', refsBody([withList()], [{ s: 1 }])],
    ['a store value that is a string', refsBody([withList()], [{ s: ID }])],
    ['a store value that is a list', refsBody([withList()], [{ s: [ID] }])],
    ['a store value that is null', refsBody([withList()], [{ s: null }])],
    ['ids that are not a string', refsBody([withList()], [{ s: { l: [ID] } }])],
    ['ids that are empty', refsBody([withList()], [{ s: { l: '' } }])],
    ['ids of 15 characters', refsBody([withList()], [{ s: { l: ID.slice(1) } }])],
    ['ids of 17 characters', refsBody([withList()], [{ s: { l: `${ID}A` } }])],
    ['ids with a character outside base64url', refsBody([withList()], [{ s: { l: `${ID.slice(1)}!` } }])],
    ['a record without mem', refsBody([record()], [{ s: { l: ID } }])],
    ['a mem that is no object', refsBody([record([])], [{ s: { l: ID } }])],
    ['a store the record does not hold', refsBody([record({})], [{ s: { l: ID } }])],
    ['a store that is no object', refsBody([record({ s: 'x' })], [{ s: { l: ID } }])],
    ['a store only the prototype has', refsBody([record({})], [{ constructor: { name: ID } }])],
    ['a list the store does not hold', refsBody([record({ s: {} })], [{ s: { l: ID } }])],
    ['a list that is not null', refsBody([record({ s: { l: [] } })], [{ s: { l: ID } }])],
    ['a record that is no alternative record', refsBody([{ m: {}, p: null }], [null])],
    ['a record of the pool form that is no list', poolBody(['x'], {})],
    ['a number that is not finite in an item', poolBody([{ text: 'a', x: Infinity }])],
    ['a number that is not finite inside a nested list of an item', poolBody([{ text: 'a', x: [[1, [Number.NaN]]] }])],
    ['an item nested 513 deep', poolBody([nested(513)])],
]

describe('R2: the validation table of type 25', () => {
    test.each(DAMAGED)('damaged: %s', (_name, body) => {
        expect(parseChatAlt(body as unknown as JsonValue).status).toBe('damaged')
    })

    test('a version above 2 is too-new', () => {
        expect(parseChatAlt({ v: 3, recs: [] }).status).toBe('too-new')
        expect(parseChatAlt({ v: 3, recs: [record()] as never, pool: ['x'] }).status).toBe('too-new')
    })

    test('accepted: every store and list key, __proto__ included', () => {
        const body = JSON.parse(`{"v":2,"recs":[{"a":1,"m":{},"mem":{"__proto__":{"__proto__":null},"constructor":{"prototype":null}},"p":null}],"refs":[{"__proto__":{"__proto__":"${ID}"},"constructor":{"prototype":"${ID}"}}]}`) as JsonValue
        expect(parseChatAlt(body).status).toBe('ok')
    })

    test('accepted: all refs null, a repeated id, equal and unused items, any JSON value as an item, and unknown keys kept', () => {
        expect(parseChatAlt(refsBody([record()], [null]) as never).status).toBe('ok')
        expect(parseChatAlt(refsBody([withList()], [{ s: { l: ID + ID } }]) as never).status).toBe('ok')
        expect(parseChatAlt(poolBody(['x', 'x', 'unused', null, 1.5, false, [], {}]) as never).status).toBe('ok')
        const kept = parseChatAlt({ ...poolBody(['x']), later: [1] } as never)
        expect(kept.status === 'ok' && (kept.value as unknown as Obj).later).toEqual([1])
    })

    test('accepted: an item nested 512 deep, and a string leaf at the last level', () => {
        expect(parseChatAlt(poolBody([nested(512)]) as never).status).toBe('ok')
    })

    test('a run of 16 MiB of ids is read without an exception: accepted when valid, damaged by one wrong character', () => {
        const run = ID.repeat(1 << 20)
        const read = (ids: string) => parseChatAlt(refsBody([withList()], [{ s: { l: ids } }]) as never).status
        expect(() => read(run)).not.toThrow()
        expect(read(run)).toBe('ok')
        expect(read(`${run.slice(0, -1)}!`)).toBe('damaged')
    })

    test('an item nested 20,000 deep is refused without an exception', () => {
        const body = poolBody([nested(20_000)]) as never
        expect(() => parseChatAlt(body)).not.toThrow()
        expect(parseChatAlt(body).status).toBe('damaged')
    })
})

// ---- R3: random chats ----

/** A seeded set of records whose memory lists draw from a small set of items, so records share them. */
function randomRecords(seed: number, count: number): Obj[] {
    const rng = mulberry32(seed)
    const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length)]
    const summaries: Obj[] = [
        ...Array.from({ length: 6 }, (_, i) => summary(`r${seed}-${i}`)),
        JSON.parse(`{"__proto__":{"x":1},"text":"${'a key named like the prototype '.repeat(3)}"}`) as Obj,
    ]
    const chunkItems = Array.from({ length: 5 }, (_, i) => chunkItem(`r${seed}-${i}`))
    const listOf = <T>(items: readonly T[]): T[] => Array.from({ length: Math.floor(rng() * 4) }, () => pick(items))
    return Array.from({ length: count }, (_, n) => {
        const out: Obj = { m: { role: 'char', data: `random ${n}`, chatId: `random-${n}` }, p: null, a: n + 1 }
        if (rng() < 0.8) {
            out.mem = {
                hypaV3Data: { summaries: listOf(summaries), metrics: { n } },
                ...(rng() < 0.5 ? { hypaV2Data: { mainChunks: listOf(chunkItems), chunks: listOf(chunkItems), lastMainChunkID: n } } : {}),
                lastMemory: `m-${n}`,
            }
        }
        return out
    })
}

describe('R3: seeded chats decode to their plain records', () => {
    test.each([1, 2, 3, 4, 5])('seed %d: record units of both versions, pool units first, repeated ids and items', (seed) => {
        const rng = mulberry32(seed * 977)
        const all = randomRecords(seed, 14)
        const recordUnits: BuiltUnit[] = []
        const pools: BuiltUnit[] = []
        for (let from = 0; from < all.length;) {
            const size = 1 + Math.floor(rng() * 4)
            const segment = all.slice(from, from + size)
            from += size
            if (rng() < 0.3) {
                recordUnits.push(plainUnit(segment))
            } else {
                const built = sharedUnits(segment, { itemsPerPool: 2 })
                recordUnits.push(...built.records)
                pools.push(...built.pools)
            }
        }
        const alt = assembleBodies(parsed([...pools, ...recordUnits])).alt
        expect(JSON.stringify(alt)).toBe(storedText(all))
    })

    test('a store the real encoder wrote, with the shared form installed, opens to the records without a flag', async () => {
        const all = randomRecords(11, 12)
        const w = await world(units(sharedUnits(all, { recordsPerUnit: 5, itemsPerPool: 3 })))
        expect(JSON.stringify((await assembledChat(w)).alt)).toBe(storedText(all))
    })

    test('the decoded shared form equals the decoded form of today', () => {
        const all = records()
        const today = encodeWith(holder(chatWith(all)))
        const todayAlt = (assembleDatabase(today.manifest, unitMapSource(today.units)).characters[0] as unknown as { chats: Obj[] }).chats[0].alt
        expect(JSON.stringify(assembleBodies(parsed(units(sharedUnits(all)))).alt)).toBe(JSON.stringify(todayAlt))
    })
})

// ---- R4: copies ----

describe('R4: every occurrence is its own object', () => {
    test('changing a decoded summary changes no other record, no pool item and no other place of the same list', () => {
        const shared = summary('shared')
        const all = [
            { m: {}, p: null, a: 1, mem: { hypaV3Data: { summaries: [shared, shared] } } },
            { m: {}, p: null, a: 2, mem: { hypaV3Data: { summaries: [shared] } } },
        ]
        const bodies = parsed(units(sharedUnits(all)))
        const decoded = assembleBodies(bodies).alt as unknown as { mem: { hypaV3Data: { summaries: Obj[] } } }[]
        const first = decoded[0].mem.hypaV3Data.summaries
        const second = decoded[1].mem.hypaV3Data.summaries
        expect(first[0]).not.toBe(first[1])
        expect(first[0]).not.toBe(second[0])
        first[0].text = 'changed';
        (first[0].chatMemos as string[]).push('changed')
        expect(first[1]).toEqual(shared)
        expect(second[0]).toEqual(shared)
        const pool = bodies.find(body => 'pool' in body) as { pool: unknown[] }
        expect(pool.pool).toEqual([shared])
    })

    test('a record unit is not written into: the stored placeholders stay', () => {
        const bodies = parsed(units(sharedUnits(records())))
        const before = JSON.stringify(bodies)
        assembleBodies(bodies)
        expect(JSON.stringify(bodies)).toBe(before)
    })

    test('a record nested very deep outside its memory lists is resolved without throwing', () => {
        const deep = { m: { role: 'char' }, p: null, a: 1, extra: nested(5000), mem: { deep: nested(5000), hypaV3Data: { summaries: [summary('a')] } } }
        const built = shareRecords([{ ...deep, extra: 1, mem: { ...deep.mem, deep: 1 } }])
        const stored = { ...built.stored[0], extra: nested(5000) as JsonValue, mem: { ...(built.stored[0].mem as JsonObject), deep: nested(5000) as JsonValue } }
        const bodies: ChatAltBody[] = [
            { v: 2, recs: [stored as unknown as StoredAltRecord], refs: built.refs },
            ...parsed([poolUnit(built.items)]),
        ]
        expect(() => assembleBodies(bodies)).not.toThrow()
    })
})

// ---- R5: an unresolved id ----

describe('R5: an id no pool unit holds refuses a strict read', () => {
    test('assembleChat throws, and so does assembleChatEntry on a store whose pool Ref is gone', async () => {
        const built = sharedUnits(records())
        expect(() => assembleBodies(parsed(built.records))).toThrow(CodecAssembleError)
        const w = await world(built.records)
        expect(() => assembleChatEntry(w.entry.chats[0] as ChatEntry, sourceOf(w.memory), 'chat 0')).toThrow(CodecAssembleError)
    })

    test('a store with every pool unit resolves through assembleChatEntry', async () => {
        const w = await world(units(sharedUnits(records())))
        const assembled = assembleChatEntry(w.entry.chats[0] as ChatEntry, sourceOf(w.memory), 'chat 0')
        expect(JSON.stringify(assembled.alt)).toBe(storedText(records()))
    })

    test('pool units alone give a chat without alt', () => {
        const chat = assembleBodies(parsed(sharedUnits(records()).pools))
        expect(Object.hasOwn(chat, 'alt')).toBe(false)
    })
})

// ---- R6: the type barrier, checked by pnpm check ----

describe('R6: a stored record cannot be used as a record', () => {
    test('the types refuse it', () => {
        const refused = (stored: StoredAltRecord): unknown[] => {
            // @ts-expect-error a stored record is not an alternative record
            const asRecord: AltRecord = stored
            // @ts-expect-error a stored record is not a JSON value
            const asValue: JsonValue = stored
            return [asRecord, asValue]
        }
        expect(typeof refused).toBe('function')
    })
})

// ---- R10: showing an answer that lost its memory ----

describe('R10: showing a kept reroll that lost its memory keeps the current memory', () => {
    test('the live HypaV3 and HypaV2 memory stay when the record has lost their keys', () => {
        const bodies = parsed(sharedUnits(records()).records)
        const chat = assembleBodies(bodies, true)
        const record = (chat.alt as unknown as Obj[])[0]
        expect(Object.hasOwn(record.mem as Obj, 'hypaV3Data')).toBe(false)
        expect(Object.hasOwn(record.mem as Obj, 'hypaV2Data')).toBe(false)
        const live = { summaries: [summary('live')] }
        const liveV2 = { mainChunks: [chunkItem('live')], chunks: [], lastMainChunkID: 1 }
        const target = {
            message: [{ role: 'user', data: 'hello', chatId: 'msg-0' }, { role: 'char', data: 'current', chatId: 'msg-1' }],
            alt: [{ ...record, p: 'msg-0' }],
            hypaV3Data: structuredClone(live),
            hypaV2Data: structuredClone(liveV2),
        } as unknown as Chat
        expect(switchTo(target, 1, 'r-1')).toBe(true)
        expect(target.message[1].data).toBe('kept one')
        expect(target.hypaV3Data).toEqual(live)
        expect(target.hypaV2Data).toEqual(liveV2)
    })
})

// ---- R11 and R12: the live memory and a save by this build ----

describe('R11: the core and the live memory are never consulted', () => {
    test('a damaged chat core leaves the kept rerolls their full memory', async () => {
        const w = await world(units(sharedUnits(records())), { summaries: [summary('a')] })
        const coreKey = `store2/${w.entry.chats[0].core[0]}`
        const bytes = new Uint8Array(w.memory.snapshot().get(coreKey) as Uint8Array)
        bytes[20] ^= 0xff
        w.memory.poke(coreKey, bytes)
        const read = await readTreeBytes(w.memory, w.manifestKey)
        if (read.status !== 'ok') {
            throw new Error(`The tree read ${read.status}.`)
        }
        expect(read.flagged.map(leaf => leaf.kind === 'chat' && leaf.part)).toEqual(['core'])
        const fallback = createLeafFallback(read.flagged, () => 1)
        const database = assembleDatabase(read.tree.manifest, read.tree.source, { character: fallback.character })
        const chatBack = (database.characters[0] as unknown as { chats: Obj[] }).chats[0]
        expect(JSON.stringify(chatBack.alt)).toBe(storedText(records()))
    })

    test('a live memory that holds the missing item is not used for it', async () => {
        const all = records()
        const w = await world(sharedUnits(all).records, { summaries: [summary('a'), summary('b'), summary('c')] })
        const read = await readTreeBytes(w.memory, w.manifestKey)
        if (read.status !== 'ok') {
            throw new Error(`The tree read ${read.status}.`)
        }
        const fallback = createLeafFallback(read.flagged, () => 1)
        const database = assembleDatabase(read.tree.manifest, read.tree.source, { character: fallback.character })
        const alt = (database.characters[0] as unknown as { chats: { alt: { mem?: Obj }[] }[] }).chats[0].alt
        for (const entry of alt) {
            expect(entry.mem === undefined || !Object.hasOwn(entry.mem, 'hypaV3Data')).toBe(true)
        }
        expect(() => assembleDatabase(read.tree.manifest, read.tree.source)).toThrow(CodecAssembleError)
    })
})

describe('R12: a store in the shared form, changed and saved', () => {
    test('stays in the shared form, decodes to the plain records, and keeps the token', async () => {
        const w = await world(units(sharedUnits(records())))
        const read = await readTreeBytes(w.memory, w.manifestKey)
        if (read.status !== 'ok') {
            throw new Error(`The tree read ${read.status}.`)
        }
        const database = assembleDatabase(read.tree.manifest, read.tree.source)
        ;(database.characters[0] as unknown as { chats: { message: Obj[] }[] }).chats[0].message.push({ role: 'user', data: 'more', chatId: 'msg-more' })
        const tree = encodeDatabase(database, {
            env: testEnv(createClock(), 99), lists: fakeLists, seq: 2, createdAt: 1_700_000_000_001, previous: previousOfTree(read.tree),
        })
        expect(tree.manifest.req).toContain(SHARED_TOKEN)
        const named = tree.units.filter(unit => unit.type === UNIT_TYPE.chatAlt)
        expect(named.length).toBeGreaterThan(0)
        const bodies = named.map((unit) => {
            const read = readUnit(unit.reused === true ? w.memory.snapshot().get(unit.key) as Uint8Array : unit.bytes, UNIT_TYPE.chatAlt)
            if (read.status !== 'ok') {
                throw new Error(`The unit did not parse: ${read.status}`)
            }
            return read.value.body as ChatAltBody
        })
        expect(bodies.map(body => body.v)).toEqual(bodies.map(() => 2))
        expect(bodies.some(body => 'pool' in body)).toBe(true)
        expect(JSON.stringify(assembleBodies(bodies).alt)).toBe(storedText(records()))
    })
})

// ---- R15: older builds ----

describe('R15: an older build refuses the form', () => {
    const EIGHT = ['chat-alt', 'task-presets', 'module-buckets', 'utility-workspaces', 'chat-drafts', 'utility-conversations', 'skill-library', 'mcp-servers']

    test('the token is newer against the list of the released builds', () => {
        expect(checkReqTokens([SHARED_TOKEN], new Set(EIGHT))).toEqual({ kind: 'newer', tokens: [SHARED_TOKEN] })
        expect(KNOWN_REQ.has(SHARED_TOKEN)).toBe(true)
        expect(EIGHT.every(token => KNOWN_REQ.has(token))).toBe(true)
    })
})

// ---- R17: two items under one id ----

describe('R17: two different items under one id', () => {
    const SAME = 'a'.repeat(16)
    const one = () => SAME
    const bodiesWith = (pool: unknown[]): ChatAltBody[] => [
        { v: 2, recs: [{ m: {}, p: null, a: 1, mem: { hypaV3Data: { summaries: null } } } as unknown as StoredAltRecord], refs: [{ hypaV3Data: { summaries: SAME } }] },
        { v: 2, recs: [], pool: pool as JsonValue[] },
    ]
    const throwing = () => {
        throw new CodecAssembleError('lost')
    }

    test('resolve to nothing: a strict read throws, a tolerant one drops the store key', () => {
        const bodies = bodiesWith([summary('a'), summary('b')])
        expect(poolOf(bodies, one).size).toBe(0)
        expect(firstUnresolved(bodies, one)).toBe(0)
        expect(() => resolveAlt(bodies, throwing, one)).toThrow(CodecAssembleError)
        const lost: string[] = []
        const [record] = resolveAlt(bodies, store => lost.push(store), one)
        expect(lost).toEqual(['hypaV3Data'])
        expect(record.mem).toEqual({})
    })

    test('a third item does not bring the id back', () => {
        expect(poolOf(bodiesWith([summary('a'), summary('b'), summary('a')]), one).size).toBe(0)
    })

    test('two equal items resolve', () => {
        const bodies = bodiesWith([summary('a'), summary('a')])
        expect(firstUnresolved(bodies, one)).toBe(-1)
        expect((resolveAlt(bodies, throwing, one)[0].mem as Obj).hypaV3Data).toEqual({ summaries: [summary('a')] })
    })

    test('the real id is the first 96 bits of the SHA-256 of the sorted JSON text', () => {
        const item = { b: 1, a: ['é', null] }
        expect(idOfItem(item)).toBe(createHash('sha256').update('{"a":["é",null],"b":1}', 'utf8').digest('base64url').slice(0, 16))
    })
})

// ---- R14: the stored bytes of today's form, and which chats get the shared form ----

interface TodayForm {
    small: { alt: Obj[], units: { suffix: string, frame: string }[] }
    large: { records: number, summaries: number, pad: number, units: { suffix: string, bytes: number, sha256: string }[] }
}

const TODAY = JSON.parse(readFileSync(new URL('./chatAltTodayForm.fixture.json', import.meta.url), 'utf8')) as TodayForm

function todayLargeAlt(): Obj[] {
    const { records: count, summaries, pad } = TODAY.large
    return Array.from({ length: count }, (_, n) => ({
        m: { role: 'char', data: `large ${n}`, chatId: `large-${n}` }, p: 'msg-1', a: n + 1,
        mem: {
            hypaV3Data: {
                summaries: Array.from({ length: summaries }, (_, i) => ({ text: `record-${n} summary ${i} ${'x'.repeat(pad)}`, chatMemos: [`msg-${i}`], isImportant: i === 0 })),
            },
        },
    }))
}

/** The units of today's form for `alt`, framed as the store frames them. */
function todayFrames(alt: Obj[]): { suffix: string, bytes: Uint8Array }[] {
    return [...todayAltUnits(alt as unknown as AltRecord[])].map(({ body }, k) => ({ suffix: `:alt:${k}`, bytes: encodeUnit(UNIT_TYPE.chatAlt, body) }))
}

/**
 * A store whose chat is held in exactly the units of today's form for `alt`, opened and encoded again: every type 25 unit
 * named is the stored one, none is written, and no token appears.
 */
async function expectKept(alt: Obj[]): Promise<Uint8Array[]> {
    const booted = await bootToday([chatOf(CHAT_ID, alt)])
    const tree = encodeDatabase(booted.db, {
        env: testEnv(createClock(), 99), lists: fakeLists, seq: 2, createdAt: 1_700_000_000_001, previous: booted.previous,
    })
    const named = tree.units.filter(unit => unit.type === UNIT_TYPE.chatAlt)
    expect(named.length).toBeGreaterThan(0)
    expect(named.map(unit => unit.reused)).toEqual(named.map(() => true))
    expect(tree.manifest.req).not.toContain(SHARED_TOKEN)
    return named.map(unit => booted.memory.snapshot().get(unit.key) as Uint8Array)
}

function altRefsOf(tree: EncodedTree) {
    return tree.units.filter(unit => unit.type === UNIT_TYPE.shard)
        .flatMap(unit => (bodyOf(unit) as unknown as Shard).entries)
        .flatMap(entry => entry.chats.flatMap(one => one.alt ?? []))
}

describe('R14: the units of today\'s form (guard)', () => {
    test('a chat with shared memory: its units of today\'s form are the captured frames, and a chat stored in them keeps them', async () => {
        expect(todayFrames(TODAY.small.alt).map(unit => ({ suffix: unit.suffix, frame: Buffer.from(unit.bytes).toString('hex') }))).toEqual(TODAY.small.units)
        const stored = await expectKept(TODAY.small.alt)
        expect(stored.map(bytes => Buffer.from(bytes).toString('hex'))).toEqual(TODAY.small.units.map(unit => unit.frame))
    })

    test('records that fill several units: the units of today\'s form are the captured ones, and a chat stored in them keeps them', async () => {
        const summaryOf = (bytes: Uint8Array) => ({ bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') })
        expect(todayFrames(todayLargeAlt()).map(unit => ({ suffix: unit.suffix, ...summaryOf(unit.bytes) }))).toEqual(TODAY.large.units)
        const stored = await expectKept(todayLargeAlt())
        expect(stored.map(summaryOf)).toEqual(TODAY.large.units.map(unit => ({ bytes: unit.bytes, sha256: unit.sha256 })))
    })

    test('no tree of the codec fixtures without shareable memory names a pool Ref or carries the token', () => {
        const profiles: [string, Database][] = [
            ['small', buildSmall()],
            ['t3', buildT3().db],
            ['t4', buildT4().db],
            ['t5', profileWithChats([buildT5Chat(300)])],
            ...buildLegacyCases().map((entry): [string, Database] => [entry.label, dbWithCharacters([entry.character])]),
        ]
        for (const [name, database] of profiles) {
            const tree = encodeWith(database)
            expect(tree.manifest.req, name).not.toContain(SHARED_TOKEN)
            expect(altRefsOf(tree).filter(ref => ref[3] === 0), name).toEqual([])
        }
    })

    test('a chat with shareable memory and no earlier units names a pool Ref and carries the token', () => {
        const tree = encodeWith(holder(chatWith(records())))
        expect(altRefsOf(tree).filter(ref => ref[3] === 0).length).toBeGreaterThan(0)
        expect(tree.manifest.req).toContain(SHARED_TOKEN)
    })
})
