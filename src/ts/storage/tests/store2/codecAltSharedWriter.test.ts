// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'

const counted = vi.hoisted(() => ({ altFrames: 0, collide: false }))

vi.mock('../../store2/format/frame', async (original) => {
    const actual = await original<typeof import('../../store2/format/frame')>()
    return {
        ...actual,
        encodeFrame: (type: Parameters<typeof actual.encodeFrame>[0], payload: Uint8Array): Uint8Array => {
            if (type === 25) {
                counted.altFrames++
            }
            return actual.encodeFrame(type, payload)
        },
    }
})
vi.mock('../../store2/codec/altMemory', async (original) => {
    const actual = await original<typeof import('../../store2/codec/altMemory')>()
    return { ...actual, idOfItem: (item: Parameters<typeof actual.idOfItem>[0]) => (counted.collide ? 'a'.repeat(16) : actual.idOfItem(item)) }
})

import { detachTail, switchTo } from '../../../process/chatTree'
import { checkReqTokens } from '../../../drive/rtb/refsFingerprint'
import {
    assembleDatabase, CHUNK_CAP_BYTES, emitCharacter, Encoder, encodeDatabase, chatKeysOf, normalizeCharacter, normalizeCharacterFromPlain, normalizeCharacterNarrowed, resolveAlt, sealChunks, unitMapSource,
    unitsToWrite, type ChatCarry, type EncodedTree, type PreviousEncoding,
} from '../../store2/codec'
import { encodeUnit, keyOfRef, parseChatAlt, UNIT_TYPE, type ChatAltBody, type ChatAltUnit, type ShardEntry } from '../../store2/format'
import { createKeyMint } from '../../store2/commit'
import { createSaveEncoder, type SaveEncoder } from '../../store2/saveEncoder'
import { createListDerivation } from '../../store2/lists/derive'
import { createLeafFallback } from '../../store2/leafFallback'
import { readTreeBytes } from '../../store2/treeBytes'
import type { Chat, Database, character } from '../../database.svelte'
import {
    bodyOf, bytesOf, dbWithCharacters, encodeWith, mulberry32, previousFrom, prosePool, seededEnv, sparseCharacter, type Obj,
} from './codecFixtures'
import {
    chunkItem, memoryRecords, shareRecords, sortedJson, summary,
} from './sharedAltFixture'
import { GOLDEN_VECTORS, hexToBytes } from './goldenVectors'
import { auditToken, bootToday, bootWritten, chatOf, entryOfTree, holderOf, writtenAltBodies, type Booted } from './altSharedWorld'
import { grow, HEAVY, plainChat, recordsOf, reroll, type Grown, type MemoryShape } from './rerollChatFixtures'

/**
 * The writer of the shared-memory form of the alternatives. The first block reproduces the sizes of the form of today:
 * its tests fail on a build that stores a full memory copy in every record.
 */

function holder(one: Obj): Database {
    const rng = mulberry32(5)
    return dbWithCharacters([sparseCharacter(rng, prosePool(rng, 5, 10, 40), 'holder', 'Holder', [one], [])])
}

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0)

function altBytes(tree: EncodedTree): number {
    return sum(tree.units.filter(unit => unit.type === UNIT_TYPE.chatAlt).map(unit => unit.ref[1]))
}

/** The framed bytes of the records sealed in the form of today, computed apart from the writer. */
function todayBytes(chat: Obj): number {
    return sum(sealChunks(recordsOf(chat) as never, CHUNK_CAP_BYTES).map(recs => encodeUnit(UNIT_TYPE.chatAlt, { v: 1, recs }).length))
}

const heavy: Partial<Record<MemoryShape, Grown>> = {}
/** The grown chat of a shape, built once; callers get a plain copy and never change the built one. */
function heavyChat(shape: MemoryShape = 'hypaV3'): Grown {
    return heavy[shape] ??= grow(HEAVY, shape)
}

/** A grown chat whose tree operations leave the shared one alone. */
function forked(grown: Grown): Grown {
    const rng = mulberry32(77)
    return { ...grown, rng, chat: JSON.parse(JSON.stringify(grown.chat)) as Grown['chat'] }
}

/** The type 25 units the encode after `act` writes, over the first encode of the chat. */
function writtenAfter(grown: Grown, act: (grown: Grown) => void): { bytes: number, units: number } {
    const first = encodeWith(holder(plainChat(grown.chat)))
    const after = forked(grown)
    act(after)
    const next = encodeWith(holder(plainChat(after.chat)), { previous: previousFrom(first), env: seededEnv(2), seq: 2 })
    const written = unitsToWrite(next).filter(unit => unit.type === UNIT_TYPE.chatAlt)
    return { bytes: sum(written.map(unit => bytesOf(unit).length)), units: written.length }
}

describe('reproducer: a kept reroll stores its memory once per chat', () => {
    test('W1: type 25 bytes of the heavy chat are at most 15 % of its records in the form of today', () => {
        const grown = heavyChat()
        const chat = plainChat(grown.chat)
        expect(recordsOf(chat).length).toBe(HEAVY.rerolls)
        const written = altBytes(encodeWith(holder(chat)))
        const today = todayBytes(chat)
        expect(written, `${written} of ${today}`).toBeLessThanOrEqual(today * 0.15)
    }, 120_000)

    test('W2: one reroll writes fewer type 25 bytes than one parked memory', () => {
        const grown = heavyChat()
        let parked = 0
        const written = writtenAfter(grown, (after) => {
            reroll(after)
            parked = Buffer.byteLength(JSON.stringify(after.chat.alt!.at(-1)!.mem))
        })
        expect(parked).toBeGreaterThan(100_000)
        expect(written.bytes, `${written.bytes} against a parked memory of ${parked}`).toBeLessThan(parked)
    }, 120_000)

    test('W3: a record removed from the middle writes at most 4 type 25 units', () => {
        const grown = heavyChat()
        const written = writtenAfter(grown, (after) => {
            after.chat.alt!.splice(Math.floor(after.chat.alt!.length / 2), 1)
        })
        expect(written.units, `${written.units} units, ${written.bytes} bytes`).toBeLessThanOrEqual(4)
    }, 120_000)

    // Records of several kilobytes fill many units, so sealing by length alone would move every later boundary.
    test('W3: with many record units, a record removed near the start still writes at most 4 type 25 units', () => {
        const records = Array.from({ length: 200 }, (_, n) => ({
            m: { role: 'char', data: `kept ${n} ${'w'.repeat(6_000)}`, chatId: `k-${n}` }, p: 'msg-1', a: n + 1,
            mem: { hypaV3Data: { summaries: [summary('a'), summary('b')] } },
        }))
        const first = encodeWith(holder(chatOf('c-many', records)))
        expect(altUnits(first).length).toBeGreaterThan(9)
        const next = encodeWith(holder(chatOf('c-many', records.filter((_, n) => n !== 20))), { previous: previousFrom(first), env: seededEnv(2), seq: 2 })
        const written = unitsToWrite(next).filter(unit => unit.type === UNIT_TYPE.chatAlt)
        expect(written.length, `${written.length} of ${altUnits(next).length} units`).toBeLessThanOrEqual(4)
    }, 120_000)

    test('W4: the same bound for HypaV2-shaped memory', () => {
        const grown = heavyChat('hypaV2')
        const chat = plainChat(grown.chat)
        expect(recordsOf(chat).length).toBe(HEAVY.rerolls)
        const written = altBytes(encodeWith(holder(chat)))
        const today = todayBytes(chat)
        expect(written, `${written} of ${today}`).toBeLessThanOrEqual(today * 0.15)
    }, 120_000)
})



// ---- helpers ----

const SHARED = 'chat-alt-shared'
const NOW = 1_700_000_000_000

function clone<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T
}

/** The JSON text of `value` as the store gives it back: keys sorted. */
function stored(value: unknown): string {
    return sortedJson(value)
}

function encodeOver(db: Database, previous: PreviousEncoding, seed = 2): EncodedTree {
    const tree = encodeDatabase(db, { env: seededEnv(seed), lists: createListDerivation(), seq: 2, createdAt: NOW, previous })
    auditToken(tree)
    return tree
}

function fresh(...chats: Obj[]): EncodedTree {
    const tree = encodeWith(holderOf(...chats), { lists: createListDerivation() })
    auditToken(tree)
    return tree
}

function altUnits(tree: EncodedTree): EncodedTree['units'] {
    return tree.units.filter(unit => unit.type === UNIT_TYPE.chatAlt)
}

/** The records of the alternatives units a tree wrote, read back as the app reads them. */
function decoded(bodies: readonly ChatAltBody[]): unknown[] {
    const parsed = bodies.map((body) => {
        const result = parseChatAlt(JSON.parse(stored(body)))
        if (result.status !== 'ok') {
            throw new Error(`A written unit did not parse: ${result.status}`)
        }
        return result.value
    })
    return resolveAlt(parsed, () => {
        throw new Error('an id the pool lacks')
    })
}

function chatsOf(db: Database): Obj[] {
    return (db.characters[0] as unknown as { chats: Obj[] }).chats
}

/** Records large enough that the record units and pool units each number several. */
function largeRecords(count: number, seed = 8): Obj[] {
    const rng = mulberry32(seed)
    const word = (): string => Math.floor(rng() * 1e9).toString(36)
    const items = Array.from({ length: count + 8 }, (_, n) => ({ text: `item ${n} ${Array.from({ length: 900 }, word).join(' ')}`, chatMemos: [`m-${n}`], isImportant: false }))
    return Array.from({ length: count }, (_, n) => ({
        m: { role: 'char', data: `kept ${n} ${Array.from({ length: 400 }, word).join(' ')}`, chatId: `k-${n}` }, p: 'msg-1', a: n + 1,
        mem: { hypaV3Data: { summaries: items.slice(n, n + 8) } },
    }))
}

function live(): Obj {
    return { summaries: [summary('live-a'), summary('live-b')] }
}

// ---- W5: the form text ----

describe('W5: the writer writes the form of the format text', () => {
    const first = { chatMemos: ['m-1', 'm-2'], isImportant: false, text: 'First summary.' }
    const second = { chatMemos: ['m-3'], isImportant: false, text: 'Second summary.' }
    const vector = (id: string): Uint8Array => hexToBytes(GOLDEN_VECTORS.find(candidate => candidate.id === id)!.hex)

    test('the records of V1 and V2 give the vectors byte for byte', () => {
        const records = [
            {
                a: 1, m: { chatId: 'r-1', data: 'kept', role: 'char' },
                mem: { hypaV3Data: { metrics: { lastRandomSummaries: [1] }, summaries: [first, second] }, lastMemory: 'm-2' }, p: 'm-3',
            },
            { a: 2, m: { chatId: 'r-2', data: 'next', role: 'char' }, p: 'r-1' },
        ]
        // The live memory holds the same items: they are still in the pool, since a kept reroll never reads the live memory.
        const tree = fresh(chatOf('c-v', records, { summaries: [first, second] }))
        expect(altUnits(tree).map(unit => Buffer.from(bytesOf(unit)).toString('hex'))).toEqual(
            ['chat-alt-V1-refs', 'chat-alt-V2-pool'].map(id => Buffer.from(vector(id)).toString('hex')),
        )
        expect(tree.manifest.req).toContain(SHARED)
    })

    test.each([1, 2, 3, 4, 5])('seeded chats hold the records, refs and pool the independent builder gives (seed %s)', (seed) => {
        const rng = mulberry32(seed)
        const items = Array.from({ length: 12 }, (_, n) => (n % 3 === 0 ? chunkItem(`c${n}`) : summary(`s${n}`)))
        const pick = (): unknown[] => Array.from({ length: Math.floor(rng() * 5) }, () => items[Math.floor(rng() * items.length)])
        const records = Array.from({ length: 30 }, (_, n) => ({
            m: { role: 'char', data: `r ${n} ${'z'.repeat(Math.floor(rng() * 3000))}`, chatId: `r-${n}` }, p: 'msg-1', a: n,
            ...(rng() < 0.15 ? {} : {
                mem: {
                    ...(rng() < 0.8 ? { hypaV3Data: { summaries: pick(), metrics: { n } } } : {}),
                    ...(rng() < 0.5 ? { hypaV2Data: { mainChunks: pick(), chunks: pick(), lastMainChunkID: n } } : {}),
                    lastMemory: rng() < 0.5 ? 'x' : null,
                },
            }),
        }))
        const expected = shareRecords(records)
        const bodies = writtenAltBodies(fresh(chatOf('c-s', records)), 'c-s')
        const recordUnits = bodies.filter(body => 'refs' in body)
        const poolUnits = bodies.filter(body => 'pool' in body)
        expect(bodies.slice(0, recordUnits.length)).toEqual(recordUnits)
        expect(stored(recordUnits.flatMap(body => body.recs as unknown[]))).toBe(stored(expected.stored))
        expect(stored(recordUnits.flatMap(body => ('refs' in body ? body.refs : [])))).toBe(stored(expected.refs))
        expect(stored(poolUnits.flatMap(body => ('pool' in body ? body.pool : [])))).toBe(stored(expected.items))
        expect(stored(decoded(bodies))).toBe(stored(records))
    })
})

// ---- W6: any chat round-trips, and the input is not written ----

function deepFreeze<T>(value: T): T {
    if (typeof value === 'object' && value !== null) {
        for (const child of Object.values(value)) {
            deepFreeze(child)
        }
        Object.freeze(value)
    }
    return value
}

/** Records as a plugin or an old build may leave them, in plain JSON. */
function oddRecords(): Obj[] {
    const text = (tag: string): string => `${tag} ${'w'.repeat(80)}`
    return [
        { m: { role: 'char', data: `{{inlay::0123abcd-0123-4123-a123-0123456789ab}} ${text('a')}`, chatId: 'o-1' }, p: 'msg-1', a: 1, mem: { hypaV3Data: { summaries: [summary('a')], metrics: null }, hypaV2Data: { chunks: 'not a list', mainChunks: [] } } },
        { m: { role: 'char', data: text('b'), chatId: 'o-2' }, p: null, a: 2, mem: { hypaV3Data: { summaries: [summary('a'), 'a bare string'] }, hypaV2Data: null } },
        { m: { role: 'char', data: text('c'), chatId: 'o-3' }, p: 'o-1', a: 3, mem: { hypaV3Data: null, scriptstate: { refs: 'x', pool: ['y'], ids: '0oYLyJ-2-8CsqSLg' } } },
        { m: { role: 'char', data: text('d'), chatId: 'o-4' }, p: 'o-1', a: 4, mem: 'a plugin value', extra: { pool: [1], refs: null } },
        { m: { role: 'char', data: text('e'), chatId: 'o-5' }, p: 'msg-1', a: 5, mem: { hypaV2Data: { chunks: [chunkItem('z'), chunkItem('z')], mainChunks: [chunkItem('q')] }, pluginStore: { summaries: [summary('p')] } } },
    ]
}

describe('W6: any chat round-trips and the input is never written into', () => {
    test.each([
        ['odd values', oddRecords()],
        ['the builder records', memoryRecords()],
        ['large records', largeRecords(40)],
    ])('%s', (_name, records) => {
        const slot = deepFreeze(clone((holderOf(chatOf('c-f', records as Obj[])).characters as unknown as Obj[])[0]))
        const lists = createListDerivation()
        const encoder = new Encoder({ env: seededEnv(1), lists, seq: 1, createdAt: NOW }, null)
        const normalized = normalizeCharacterFromPlain(slot as unknown as character, String(slot.chaId), slot as never, 0)
        const entry = emitCharacter(normalized, encoder)
        const bodies = encoder.sink.units.filter(unit => unit.type === UNIT_TYPE.chatAlt).map(unit => bodyOf(unit) as unknown as ChatAltBody)
        expect(stored(decoded(bodies))).toBe(stored(records))
        const listUnit = (identity: string): Uint8Array => bytesOf(encoder.sink.units.find(unit => unit.identity === identity)!)
        expect(listUnit(`al:char:${entry.u}`)).toEqual(encodeUnit(UNIT_TYPE.assetList, lists.characterAssets(slot as never)))
        const inlays = lists.characterInlays(slot as never)
        if (inlays !== null) {
            expect(listUnit(`il:char:${entry.u}`)).toEqual(encodeUnit(UNIT_TYPE.inlayList, inlays))
        }
    })
})

// ---- W7 and W9: what a save writes ----

const CONVERT = 'c-convert'
const OTHER = 'c-other'

async function todayWorld(records: Obj[] = memoryRecords()): Promise<Booted> {
    return bootToday([chatOf(CONVERT, records, live()), chatOf(OTHER, memoryRecords(), live())])
}

describe('W7: a reply and edits of the live memory write no alternatives unit', () => {
    test('after the conversion', async () => {
        const world = await bootWritten([chatOf(CONVERT, memoryRecords(), live())])
        const db = clone(world.db)
        const one = chatsOf(db)[0]
        ;(one.message as Obj[]).push({ role: 'user', data: 'reply', chatId: 'msg-new' })
        const summaries = (one.hypaV3Data as { summaries: Obj[] }).summaries
        summaries.push(summary('added'))
        summaries[0] = summary('replaced')
        summaries.splice(1, 1)
        const tree = encodeOver(db, world.previous)
        expect(altUnits(tree).every(unit => unit.reused)).toBe(true)
        expect(unitsToWrite(tree).filter(unit => unit.type === UNIT_TYPE.chatAlt)).toEqual([])
    })
})

describe('W9: a chat converts when its kept rerolls change', () => {
    function writtenAlt(tree: EncodedTree): { cid: string, body: ChatAltBody }[] {
        return unitsToWrite(tree).filter(unit => unit.type === UNIT_TYPE.chatAlt)
            .map(unit => ({ cid: unit.identity.split(':')[2], body: bodyOf(unit) as unknown as ChatAltBody }))
    }

    test('a reply keeps the form of today and adds no token', async () => {
        const world = await todayWorld()
        const db = clone(world.db)
        ;(chatsOf(db)[0].message as Obj[]).push({ role: 'user', data: 'reply', chatId: 'msg-new' })
        const tree = encodeOver(db, world.previous)
        expect(writtenAlt(tree)).toEqual([])
        expect(tree.manifest.req).not.toContain(SHARED)
    })

    const operations: [string, (one: Chat) => void][] = [
        ['a reroll', (one) => {
            expect(detachTail(one, 2)).toBe(true)
            one.message.push({ role: 'char', data: 'new reply', chatId: 'msg-reroll' })
        }],
        ['a swipe', (one) => expect(switchTo(one, 2, 'r-1')).toBe(true)],
        ['a branch at an earlier message', (one) => {
            expect(detachTail(one, 1)).toBe(true)
            one.message.push({ role: 'char', data: 'other way', chatId: 'msg-branch' })
        }],
    ]

    test.each(operations)('%s converts that chat only and adds the token', async (_name, act) => {
        const world = await todayWorld()
        const db = clone(world.db)
        act(chatsOf(db)[0] as unknown as Chat)
        const tree = encodeOver(db, world.previous)
        const written = writtenAlt(tree)
        expect(written.length).toBeGreaterThan(0)
        expect(written.every(unit => unit.cid === CONVERT && unit.body.v === 2)).toBe(true)
        expect(tree.manifest.req).toContain(SHARED)
        expect(stored(decoded(writtenAltBodies(tree, CONVERT)))).toBe(stored(chatsOf(db)[0].alt))
    })

    test('removing the records of the last record unit converts it', async () => {
        const records = largeRecords(30)
        const groups = sealChunks(records as never)
        expect(groups.length).toBeGreaterThan(1)
        const world = await todayWorld(records)
        const db = clone(world.db)
        const one = chatsOf(db)[0]
        one.alt = (one.alt as Obj[]).slice(0, -groups.at(-1)!.length)
        const tree = encodeOver(db, world.previous)
        expect(writtenAlt(tree).every(unit => unit.cid === CONVERT && unit.body.v === 2)).toBe(true)
        expect(entryOfTree(tree).chats[0].alt!.some(ref => ref[3] === 0)).toBe(true)
        expect(tree.manifest.req).toContain(SHARED)
    })
})

// ---- W8 and W25: an unchanged chat stays as it is ----

/** The verdicts and passes of the save encoder over an unchanged profile: each must find nothing to write. */
async function expectNothingToWrite(world: Booted): Promise<void> {
    const chaId = String((world.db.characters[0] as unknown as Obj).chaId)
    const slot = world.db.characters[0] as character
    const encoderOf = (verdictLimits?: { sliceBytes: number, shadowBudget: number }): SaveEncoder => createSaveEncoder({
        previous: world.previous, lists: createListDerivation(), env: seededEnv(5), now: () => NOW, chatKeyOf: one => one,
        ...(verdictLimits === undefined ? {} : { verdictLimits }),
    })

    // Whole: the value verdict and a marked pass.
    const whole = encoderOf()
    expect(whole.verdictOf(slot)).toBe('clean')
    expect((await whole.plan(world.db, { marked: new Set([chaId]), modules: false, whole: false })).unchanged).toBe(true)

    // Narrowed: the chats are read, or all carried. A first pass of an edited field gives the encoder the basis to narrow.
    for (const read of [true, false]) {
        const narrowed = encoderOf()
        const db = clone(world.db)
        const written = async (seq: number, narrow?: () => boolean): Promise<number[]> => {
            const plan = await narrowed.plan(db, {
                marked: new Set([chaId]), modules: false, whole: false,
                ...(narrow === undefined ? {} : { narrow: new Map([[chaId, { mustRead: narrow }]]) }),
            })
            const built = await plan.commitRequest().build({ mint: createKeyMint(seededEnv(900 + seq), null).mint, seq, now: NOW })
            plan.acknowledge()
            return built.units.map(unit => unit.bytes[5])
        }
        ;(db.characters[0] as unknown as Obj).desc = 'first edit'
        expect(await written(2)).not.toContain(UNIT_TYPE.chatAlt)
        ;(db.characters[0] as unknown as Obj).desc = 'second edit'
        const mustRead = vi.fn(() => read)
        const types = await written(3, mustRead)
        expect(mustRead).toHaveBeenCalled()
        expect(types, `narrowed, read ${read}`).not.toContain(UNIT_TYPE.chatAlt)
        expect(types).not.toContain(UNIT_TYPE.chatChunk)
    }

    // Sliced: a character refused a shadow is judged member by member.
    const sliced = encoderOf({ sliceBytes: 1, shadowBudget: 1 })
    expect(await sliced.verdictOfYielding(slot, async () => {})).toBe('clean')
    let certified = false
    for (let k = 1; k <= 40 && !certified; k++) {
        const answer = await sliced.sliceVerdictOf!(slot, async () => {}, { at: k * 100, windowMs: 0 })
        expect(answer.verdict).toBe('clean')
        certified = answer.cleanSince !== null
    }
    expect(certified).toBe(true)

    const tree = encodeOver(world.db, world.previous)
    expect(tree.units.filter(unit => unit.type !== UNIT_TYPE.manifest && !unit.reused)).toEqual([])
}

describe('W8: a store in the form of today writes nothing while unchanged (guard)', () => {
    test.each([['one unit', memoryRecords], ['several units', () => largeRecords(30)]])('%s', async (_name, records) => {
        const world = await bootToday([chatOf(CONVERT, records(), live())])
        expect(world.previous.objects?.manifest.req).not.toContain(SHARED)
        await expectNothingToWrite(world)
        expect(encodeOver(world.db, world.previous).manifest.req).not.toContain(SHARED)
    }, 60_000)

    test('several units that hold different numbers of records keep the count of each', async () => {
        const world = await bootToday([chatOf(CONVERT, [...memoryRecords(), ...largeRecords(30)], live())])
        const counts = world.previous.objects!.shards.flatMap(shard => shard.entries)[0].chats[0].alt!.map(ref => ref[3])
        expect(new Set(counts).size).toBeGreaterThan(1)
        await expectNothingToWrite(world)
    }, 60_000)
})

describe('W25: a converted chat is clean after a restart', () => {
    test.each([['one record and pool unit', memoryRecords], ['several of each', () => largeRecords(60)]])('%s', async (name, records) => {
        const world = await bootWritten([chatOf(CONVERT, records(), live())])
        const refs = world.previous.objects!.shards.flatMap(shard => shard.entries)[0].chats[0].alt!
        const pools = refs.filter(ref => ref[3] === 0).length
        expect(pools).toBeGreaterThan(name === 'several of each' ? 1 : 0)
        expect(refs.length - pools).toBeGreaterThan(name === 'several of each' ? 1 : 0)
        await expectNothingToWrite(world)
    }, 60_000)
})

// ---- W10: the probe frames each unit once ----

describe('W10: an unconverted chat frames each alternatives unit exactly once per encode', () => {
    test.each([['one unit', memoryRecords], ['several units', () => largeRecords(30)]])('%s', async (_name, records) => {
        const world = await bootToday([chatOf(CONVERT, records(), live())])
        const units = sealChunks(records() as never).length
        counted.altFrames = 0
        const tree = encodeDatabase(world.db, { env: seededEnv(2), lists: createListDerivation(), seq: 2, createdAt: NOW, previous: world.previous })
        expect(altUnits(tree).every(unit => unit.reused)).toBe(true)
        expect(counted.altFrames).toBe(units)
    })
})

// ---- W12: the bytes depend on the records only ----

describe('W12: the same records give the same units from any previous encoding', () => {
    test('none, a form of today one and a shared one', async () => {
        const records = largeRecords(30)
        const shape = (tree: EncodedTree): unknown => entryOfTree(tree).chats[0].alt!.map(ref => [ref[1], ref[2], ref[3]])
        const none = fresh(chatOf(CONVERT, records, live()))
        const today = await bootToday([chatOf(CONVERT, records.slice(0, -1), live())])
        const shared = await bootWritten([chatOf(CONVERT, records.slice(2), live())])
        for (const world of [today, shared]) {
            const db = clone(world.db)
            chatsOf(db)[0].alt = clone(records)
            expect(shape(encodeOver(db, world.previous))).toEqual(shape(none))
        }
    })
})

// ---- W13: which lists are shared ----

describe('W13: lists that do not qualify stay in full', () => {
    let deep: unknown = 'w'.repeat(200)
    for (let i = 0; i < 512; i++) {
        deep = [deep]
    }
    const cases: [string, unknown][] = [
        ['an empty list', []],
        ['a mixed list', [summary('a'), 'a bare string']],
        ['a string', 'a plugin value'],
        ['null', null],
        ['items below 64 bytes on average', [{ t: 'a' }, { t: 'b' }]],
        ['an item nested 513 deep', [{ deep }]],
        ['a list of lists', [[summary('a')]]],
    ]

    test.each(cases)('%s', (_name, value) => {
        const records = [{ m: { role: 'char', data: 'x' }, p: null, a: 1, mem: { hypaV3Data: { summaries: value } } }]
        const tree = fresh(chatOf('c-l', records))
        expect(writtenAltBodies(tree, 'c-l').map(body => body.v)).toEqual([1])
        expect(tree.manifest.req).not.toContain(SHARED)
        expect(stored((assembleDatabase(tree.manifest, unitMapSource(tree.units)).characters[0] as unknown as { chats: Obj[] }).chats[0].alt)).toBe(stored(records))
    })

    test('a qualifying list beside them is shared, and user data that names refs, pool or ids is untouched', () => {
        const records = oddRecords()
        const tree = fresh(chatOf('c-o', records))
        const bodies = writtenAltBodies(tree, 'c-o')
        const recs = bodies.flatMap(body => ('refs' in body ? body.recs : [])) as unknown as Obj[]
        expect((recs[1].mem as Obj).hypaV3Data).toEqual({ summaries: [summary('a'), 'a bare string'] })
        expect((recs[0].mem as Obj).hypaV2Data).toEqual({ chunks: 'not a list', mainChunks: [] })
        expect(recs[2]).toEqual(records[2])
        expect(recs[3]).toEqual(records[3])
        expect(((recs[4].mem as Obj).pluginStore as Obj).summaries).toEqual([summary('p')])
        expect(((recs[4].mem as Obj).hypaV2Data as Obj).chunks).toBeNull()
        expect(stored(decoded(bodies))).toBe(stored(records))
    })
})

// ---- W14: two items with one id ----

describe('W14: two items with one id keep the chat in the form of today', () => {
    test('a converted chat goes back without loss, and converts again without the collision', async () => {
        const world = await bootWritten([chatOf(CONVERT, memoryRecords(), live())])
        const db = clone(world.db)
        const add = (tag: string): void => {
            (chatsOf(db)[0].alt as Obj[]).push({ m: { role: 'char', data: tag, chatId: tag }, p: 'msg-1', a: 9, mem: { hypaV3Data: { summaries: [summary(tag)] } } })
        }
        add('first')
        let tree: EncodedTree
        counted.collide = true
        try {
            tree = encodeOver(db, world.previous)
        } finally {
            counted.collide = false
        }
        const bodies = writtenAltBodies(tree, CONVERT)
        expect(bodies.length).toBeGreaterThan(0)
        const today = bodies.filter((body): body is ChatAltUnit => body.v === 1)
        expect(today).toHaveLength(bodies.length)
        expect(tree.manifest.req).toContain(SHARED)
        expect(stored(today.flatMap(body => body.recs))).toBe(stored(chatsOf(db)[0].alt))
        add('second')
        const again = encodeOver(db, previousFrom(tree), 3)
        expect(writtenAltBodies(again, CONVERT).every(body => body.v === 2)).toBe(true)
        expect(stored(decoded(writtenAltBodies(again, CONVERT)))).toBe(stored(chatsOf(db)[0].alt))
    })
})

// ---- W16 and W17: the token ----

describe('W16: a carried chat adds the token', () => {
    test('the emit of a narrowed read sets the token for a chat it does not read', async () => {
        const acknowledged = fresh(chatOf(CONVERT, memoryRecords(), live()))
        // An encoding whose units hold no bytes, as a committed one is kept.
        const previous = previousFrom(acknowledged)
        const slot = assembleDatabase(acknowledged.manifest, unitMapSource(acknowledged.units)).characters[0] as character
        const chatCarry: ChatCarry = { memo: new WeakMap(), keyOf: one => one }
        const options = { env: seededEnv(5), lists: createListDerivation(), seq: 2, createdAt: NOW, previous, chatCarry }
        const first = new Encoder(options, previous)
        emitCharacter({ ...normalizeCharacter(slot, 0), chatKeys: chatKeysOf(slot, 1, chatCarry) }, first)
        const before = previous.objects!.shards.flatMap(shard => shard.entries)[0]
        const mustRead = vi.fn(() => false)
        const narrowed = normalizeCharacterNarrowed(slot, 0, { before, previous, carry: chatCarry, mustRead })
        expect(mustRead).toHaveBeenCalled()
        expect(narrowed?.carried?.size).toBe(1)
        const second = new Encoder(options, previous)
        emitCharacter(narrowed!, second)
        expect(second.chatAltShared).toBe(true)
    })
})

describe('W17: a build without the token refuses the converted store', () => {
    const EIGHT = ['chat-alt', 'task-presets', 'module-buckets', 'utility-workspaces', 'chat-drafts', 'utility-conversations', 'skill-library', 'mcp-servers']

    test('the manifest is newer against the list of the released builds', () => {
        const tree = fresh(chatOf(CONVERT, memoryRecords()))
        expect(checkReqTokens(tree.manifest.req, new Set(EIGHT))).toEqual({ kind: 'newer', tokens: [SHARED] })
    })
})

// ---- W18: damage on a store the writer made ----

describe('W18: damage costs only the saved memory', () => {
    async function open(world: Booted): Promise<Obj> {
        const read = await readTreeBytes(world.memory, world.manifestKey)
        if (read.status !== 'ok') {
            throw new Error(`The tree read ${read.status}.`)
        }
        const fallback = createLeafFallback(read.flagged, () => 1)
        const database = assembleDatabase(read.tree.manifest, read.tree.source, { character: fallback.character })
        return chatsOf(database)[0]
    }

    async function made(): Promise<{ world: Booted, entry: ShardEntry, records: Obj[] }> {
        const records = memoryRecords() as Obj[]
        const world = await bootWritten([chatOf(CONVERT, records, { summaries: [summary('a')] })])
        return { world, entry: world.previous.objects!.shards.flatMap(shard => shard.entries)[0], records }
    }

    test.each(['missing', 'damaged'])('a %s pool unit drops the memory stores that name it and nothing else, live memory or not', async (how) => {
        const { world, entry, records } = await made()
        const pool = entry.chats[0].alt!.find(ref => ref[3] === 0)!
        world.memory.poke(keyOfRef(pool), how === 'missing' ? null : new Uint8Array([1, 2, 3]))
        const one = await open(world)
        const alt = one.alt as Obj[]
        expect((alt[0].mem as Obj).lastMemory).toBe('msg-2')
        expect(alt[0].mem).not.toHaveProperty('hypaV3Data')
        expect(alt[0].mem).not.toHaveProperty('hypaV2Data')
        expect(alt[1].mem).not.toHaveProperty('hypaV3Data')
        expect(stored(alt[2])).toBe(stored(records[2]))
        expect(one.message).toHaveLength(3)
        expect(one.hypaV3Data).toEqual({ summaries: [summary('a')] })
    })

    test('a damaged chat core leaves the kept rerolls with their full memory', async () => {
        const { world, entry, records } = await made()
        world.memory.poke(keyOfRef(entry.chats[0].core), null)
        const one = await open(world)
        expect(stored(one.alt)).toBe(stored(records))
    })
})
