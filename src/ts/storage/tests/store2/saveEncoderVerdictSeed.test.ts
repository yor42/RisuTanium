// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { chatSig, previousFrom, type ChatCarryEntry } from '../../store2/codec'
import { createSaveEncoder, type SaveEncoder } from '../../store2/saveEncoder'
import { createListDerivation } from '../../store2/lists/derive'
import type { character, Database } from '../../database.svelte'
import { chat, encodeWith, message, mulberry32, profileWithChats, prosePool, seededEnv, type Obj } from './codecFixtures'

const NOW = 1_700_000_000_000
const CHATS = 6

interface World {
    db: Database
    slot: character
    chats: Obj[]
}

function worldOf(): World {
    const rng = mulberry32(41)
    const pool = prosePool(rng, 20, 100, 300)
    const chats = Array.from({ length: CHATS }, (_, c) => chat(rng, c, Array.from({ length: 4 }, (_, m) => message(rng, pool, m, 200))))
    const db = profileWithChats(chats)
    const slot = (db.characters as unknown as Obj[])[0]
    return { db, slot: slot as unknown as character, chats: slot.chats as Obj[] }
}

interface Seeded {
    encoder: SaveEncoder
    memo: WeakMap<object, ChatCarryEntry>
}

/** An encoder over the acknowledged encoding of `world.db` as it is now, with the carry memo injected so a test can read it. */
function encoderOf(world: World, keyed: boolean): Seeded {
    const lists = createListDerivation()
    const memo = new WeakMap<object, ChatCarryEntry>()
    const encoder = createSaveEncoder({
        previous: previousFrom(encodeWith(world.db, { lists })), lists, env: seededEnv(77), now: () => NOW,
        carryMemo: memo, ...(keyed ? { chatKeyOf: (one: object) => one } : {}),
    })
    return { encoder, memo }
}

function acknowledgedChats(encoder: SaveEncoder, slot: character): { cid: string }[] {
    const entry = encoder.acknowledged().objects?.shards?.flatMap(shard => shard.entries).find(one => one.chaId === slot.chaId)
    if (entry === undefined) {
        throw new Error('the acknowledged encoding holds no entry for the character')
    }
    return entry.chats
}

describe('the whole verdict seeds the carry memo', () => {
    test('T-S9a a clean whole-miss verdict remembers every chat, under the signature of the refs the emit named', () => {
        const world = worldOf()
        const { encoder, memo } = encoderOf(world, true)
        expect(encoder.verdictOf(world.slot)).toBe('clean')
        const held = encoder.acknowledged().objects?.shards?.flatMap(shard => shard.entries).find(one => one.chaId === world.slot.chaId)
        expect(held?.chats).toHaveLength(CHATS)
        world.chats.forEach((one, index) => {
            const remembered = memo.get(one)
            expect(remembered, `chat ${index}`).toBeDefined()
            expect(remembered?.u).toBe(held?.u)
            expect(remembered?.cid).toBe(held?.chats[index].cid)
            expect(remembered?.sig).toBe(chatSig(held!.chats[index]))
        })
    })

    test('T-S9a a chat that differs from the acknowledged encoding gets no entry, and neither do the chats after it', () => {
        const world = worldOf()
        const { encoder, memo } = encoderOf(world, true)
        world.chats[3].name = 'edited after the acknowledged encoding'
        expect(encoder.verdictOf(world.slot)).toBe('dirty')
        expect(acknowledgedChats(encoder, world.slot)).toHaveLength(CHATS)
        world.chats.forEach((one, index) => {
            expect(memo.get(one) !== undefined, `chat ${index}`).toBe(index < 3)
        })
    })

    test('guard: an encoder with no key function remembers nothing from a verdict', () => {
        const world = worldOf()
        const { encoder, memo } = encoderOf(world, false)
        expect(encoder.verdictOf(world.slot)).toBe('clean')
        for (const one of world.chats) {
            expect(memo.get(one)).toBeUndefined()
        }
    })

    test('guard: the key function of a pass request wins over the encoder option, and an option alone seeds a pass', async () => {
        const chaIdOf = (world: World): string => String(world.slot.chaId)
        const framed = async (optionKeyOf: ((one: object) => object | undefined) | undefined, requestKeyOf: ((one: object) => object | undefined) | undefined): Promise<number> => {
            const world = worldOf()
            const lists = createListDerivation()
            const memo = new WeakMap<object, ChatCarryEntry>()
            const encoder = createSaveEncoder({
                previous: previousFrom(encodeWith(world.db, { lists })), lists, env: seededEnv(77), now: () => NOW,
                carryMemo: memo, ...(optionKeyOf === undefined ? {} : { chatKeyOf: optionKeyOf }),
            })
            await encoder.plan(world.db, {
                marked: new Set([chaIdOf(world)]), modules: false, whole: false, ...(requestKeyOf === undefined ? {} : { chatKeyOf: requestKeyOf }),
            })
            return world.chats.filter(one => memo.get(one) !== undefined).length
        }
        const identity = (one: object): object => one
        const none = (): undefined => undefined
        expect(await framed(none, identity)).toBe(CHATS)
        expect(await framed(identity, none)).toBe(0)
        expect(await framed(identity, undefined)).toBe(CHATS)
        expect(await framed(undefined, undefined)).toBe(0)
    })

    test('guard: a chat the key function gives no key stays out of the memo, the others are remembered', () => {
        const world = worldOf()
        const lists = createListDerivation()
        const memo = new WeakMap<object, ChatCarryEntry>()
        const encoder = createSaveEncoder({
            previous: previousFrom(encodeWith(world.db, { lists })), lists, env: seededEnv(77), now: () => NOW,
            carryMemo: memo, chatKeyOf: one => one === world.chats[2] ? undefined : one,
        })
        expect(encoder.verdictOf(world.slot)).toBe('clean')
        world.chats.forEach((one, index) => {
            expect(memo.get(one) !== undefined, `chat ${index}`).toBe(index !== 2)
        })
    })
})
