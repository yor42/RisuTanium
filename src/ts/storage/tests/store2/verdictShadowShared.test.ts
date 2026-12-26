// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { detachTail } from '../../../process/chatTree'
import { acknowledgedBytesOf, encodeDatabase, previousEntryOf, previousFrom, type PreviousEncoding } from '../../store2/codec'
import { createListDerivation } from '../../store2/lists/derive'
import { createSaveEncoder, shadowChargeOf, type SaveEncoder } from '../../store2/saveEncoder'
import type { Chat, Database, character } from '../../database.svelte'
import { seededEnv, type Obj } from './codecFixtures'
import { memoryRecords, summary } from './sharedAltFixture'
import { bootToday, bootWritten, chatOf } from './altSharedWorld'
import { grow, HEAVY, plainChat, reroll } from './rerollChatFixtures'

/**
 * What the value shadow of a character with shared memory is charged: an upper bound of what its tree holds, which the
 * smaller stored form does not lower. A character without a shared chat is charged from its stored bytes, as before.
 * Rule tests: no shared chat exists before the writer.
 */

const NOW = 1_700_000_000_000

interface Tally {
    /** UTF-16 units of the strings that V8 keeps with two bytes per unit, and of the others. */
    wide: number
    narrow: number
    strings: number
    containers: number
    text: number
    scalars: number
    wideKeys: number
}

/** What the tree of a plain value holds, counted apart from the encoder. */
function tally(value: unknown, out: Tally = { wide: 0, narrow: 0, strings: 0, containers: 0, text: 0, scalars: 0, wideKeys: 0 }): Tally {
    if (typeof value === 'string') {
        out.strings++
        out.text += value.length
        if (/[^\u0000-\u00ff]/.test(value)) {
            out.wide += value.length
        } else {
            out.narrow += value.length
        }
    } else if (typeof value === 'object' && value !== null) {
        out.containers++
        const children = Object.values(value)
        if (!Array.isArray(value) && children.length > 1_000) {
            out.wideKeys += children.length
        }
        for (const child of children) {
            tally(child, out)
        }
    } else {
        out.scalars++
    }
    return out
}

interface Judged {
    db: Database
    previous: PreviousEncoding
}

function encoderOf(judged: Judged, shadowBudget?: number): SaveEncoder {
    return createSaveEncoder({
        previous: judged.previous, lists: createListDerivation(), env: seededEnv(5), now: () => NOW,
        ...(shadowBudget === undefined ? {} : { verdictLimits: { shadowBudget } }),
    })
}

/** The charge of the clean character, and its plain tree. */
function chargeOf(judged: Judged): { charged: number, held: Tally, stored: number } {
    const slot = judged.db.characters[0] as character
    const encoder = encoderOf(judged)
    expect(encoder.verdictOf(slot)).toBe('clean')
    const u = judged.previous.entities.get(`${slot.chaId}#0`)!
    return {
        charged: encoder.shadowStats().charged,
        held: tally(slot),
        stored: acknowledgedBytesOf(judged.previous, previousEntryOf(judged.previous, u)!),
    }
}

/** The character after one reroll of its chat at `index`, saved, with its chats read back so each record holds its own strings. */
async function converted(chats: Obj[], index: number): Promise<Judged> {
    const world = await bootToday(chats)
    const db = JSON.parse(JSON.stringify(world.db)) as Database
    const one = (db.characters[0] as unknown as { chats: Chat[] }).chats[index]
    expect(detachTail(one, one.message.length - 1)).toBe(true)
    one.message.push({ role: 'char', data: 'rerolled', chatId: 'msg-rerolled' })
    const tree = encodeDatabase(db, { env: seededEnv(2), lists: createListDerivation(), seq: 2, createdAt: NOW, previous: world.previous })
    expect(tree.manifest.req).toContain('chat-alt-shared')
    return { db: JSON.parse(JSON.stringify(db)) as Database, previous: previousFrom(tree) }
}

function heavyWide(): Obj {
    const chat = plainChat(grow(HEAVY, 'hypaV3', 2961, true).chat)
    chat.id = 'c-wide'
    return chat
}

/** Records sharing one summary, each with `extra(n)` of its own in the parked memory. */
function recordsWith(extra: (n: number) => Obj, count = 20): Obj[] {
    return Array.from({ length: count }, (_, n) => ({
        m: { role: 'char', data: `kept ${n}`, chatId: `k-${n}` }, p: 'msg-1', a: n + 1,
        mem: { hypaV3Data: { summaries: [summary('shared')] }, ...extra(n) },
    }))
}

const LISTS_OF_NUMBERS = 6
const NUMBERS = 1_536
const VARIABLES = 1_500

const numberLists = (): Obj => ({ pluginStore: { rows: Array.from({ length: LISTS_OF_NUMBERS }, () => Array.from({ length: NUMBERS }, () => 0)) } })
const variables = (n: number): Obj => ({
    scriptstate: Object.fromEntries(Array.from({ length: VARIABLES }, (_, i) => [`$v${i}`, `value ${n} ${i} ${'v'.repeat(30)}`])),
})

describe('W22: a converted chat is charged what its tree holds', () => {
    test('the heavy chat with two-byte text: two bytes per unit of its two-byte strings, with the converted chat second', async () => {
        const judged = await converted([chatOf('c-first', undefined), heavyWide()], 1)
        const { charged, held } = chargeOf(judged)
        expect(held.wide).toBeGreaterThan(1_000_000)
        expect(charged).toBeGreaterThanOrEqual(2 * held.wide + held.narrow)
    }, 120_000)

    test('lists of numbers: at least 24 bytes per number', async () => {
        const judged = await converted([chatOf('c-num', recordsWith(numberLists))], 0)
        const { charged } = chargeOf(judged)
        expect(charged).toBeGreaterThanOrEqual(24 * 20 * LISTS_OF_NUMBERS * NUMBERS)
    }, 60_000)

    test('objects with more than 1,000 keys are charged per key as well', async () => {
        const judged = await converted([chatOf('c-var', recordsWith(variables, 8))], 0)
        const { charged, held } = chargeOf(judged)
        expect(held.wideKeys).toBeGreaterThanOrEqual(8 * VARIABLES)
        expect(charged).toBeGreaterThanOrEqual(shadowChargeOf(held.text + 13 * held.scalars, held.strings, held.containers) + 64 * held.wideKeys)
    }, 60_000)
})

describe('W23: a character the budget cannot hold is refused after the conversion too', () => {
    test('a budget between the charge over stored bytes and the full charge refuses it at every visit, and its twin of today too', async () => {
        const chats = [heavyWide()]
        const judged = await converted(chats, 0)
        const { charged, held, stored } = chargeOf(judged)
        const overStored = shadowChargeOf(stored, held.strings, held.containers)
        const budget = Math.floor((overStored + charged) / 2)
        expect(overStored).toBeLessThan(budget)
        expect(charged).toBeGreaterThan(budget)

        const today = await bootToday(chats)
        for (const [name, subject] of [['converted', judged], ['today', today]] as const) {
            const encoder = encoderOf(subject, budget)
            const slot = subject.db.characters[0] as character
            for (let visit = 0; visit < 2; visit++) {
                expect(encoder.verdictOf(slot), name).toBe('clean')
                expect(encoder.shadowStats(), name).toEqual({ entries: 0, charged: 0 })
            }
        }
    }, 120_000)
})

describe('W24: a character without a shared chat is charged from its stored bytes (guard)', () => {
    test('kept rerolls of today with a list of 5,000 zeros and 1,500 variables', async () => {
        const records = [...memoryRecords(), ...recordsWith(n => ({ zeros: Array.from({ length: 5_000 }, () => 0), ...variables(n) }), 1)]
        const world = await bootToday([chatOf('c-old', records as Obj[])])
        const { charged, held, stored } = chargeOf(world)
        expect(held.wideKeys).toBeGreaterThan(0)
        expect(charged).toBe(shadowChargeOf(stored, held.strings, held.containers))
    })

    test('a converted store is charged more than its stored bytes say', async () => {
        const world = await bootWritten([chatOf('c-new', recordsWith(numberLists))])
        const { charged, held, stored } = chargeOf(world)
        expect(charged).toBeGreaterThan(shadowChargeOf(stored, held.strings, held.containers))
    })
})
