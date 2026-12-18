// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest'

const saves = vi.hoisted(() => ({ count: 0 }))
vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: {} },
}) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock(import('src/ts/globalApi.svelte'), () => ({
    requestSaveNow: () => { saves.count += 1 },
}) as unknown as typeof import('src/ts/globalApi.svelte'))

import { DBState } from 'src/ts/stores.svelte'
import { LIMIT_DEFAULTS, LIMIT_KEYS, LIMIT_MAX, LIMIT_MIN, readUtilityLimits, writeUtilityLimit } from 'src/ts/process/utility/conversations/conversationLimits'
import {
    boundAssistantTurn, checkUserTurn, cutToEncodedBytes, ERROR_MAX_BYTES, HARD_SUMMARY_BYTES, HARD_TURN_BYTES, HARD_UNIT_BYTES, STEPS_MAX, turnBytes,
    type Turn,
} from 'src/ts/process/utility/conversations/conversationModel'
import { assembleDatabase, unitMapSource } from 'src/ts/storage/store2/codec'
import { asDatabase, buildSmall, bytesOf, encodeWith, type Obj } from './codecFixtures'
import type { Database } from 'src/ts/storage/database.svelte'

/**
 * T23: the limits model. T25: the turn bounds and the unit backstop (#1266 S1). The bounds are pure functions; the unit size
 * claim goes through the real encoder.
 */

beforeEach(() => {
    ;(DBState as unknown as { db: Obj }).db = {}
    saves.count = 0
})

describe('T23: readUtilityLimits and the setter', () => {
    test('an absent or malformed field reads as all defaults and a read never writes', () => {
        const db: Obj = {}
        expect(readUtilityLimits(db)).toEqual(LIMIT_DEFAULTS)
        expect(Object.keys(db)).toEqual([])
        for (const bad of [null, 5, 'x', [1, 2]]) {
            expect(readUtilityLimits({ utilityHistoryLimits: bad })).toEqual(LIMIT_DEFAULTS)
        }
        expect(readUtilityLimits(undefined)).toEqual(LIMIT_DEFAULTS)
        expect(saves.count).toBe(0)
    })

    test('the defaults are the literal numbers, and an absent or unreadable key reads as its default, never off', () => {
        const literals = { count: 200, turnBytes: 262_144, summaryBytes: 65_536, conversationBytes: 4_194_304, totalBytes: 104_857_600 }
        expect({ ...LIMIT_DEFAULTS }).toEqual(literals)
        expect(readUtilityLimits({})).toEqual(literals)
        expect(readUtilityLimits({ utilityHistoryLimits: {} })).toEqual(literals)
        expect(readUtilityLimits({ utilityHistoryLimits: { count: 5 } }).totalBytes).toBe(104_857_600)
        expect(readUtilityLimits({ utilityHistoryLimits: { totalBytes: 'x', count: -1 } })).toEqual(literals)
    })

    test('a read leaves the stored limits object identical, and an absent field stays absent', () => {
        const stored = { count: 7, turnBytes: 1, junk: 'x', future: { a: [1] } }
        const db: Obj = { utilityHistoryLimits: stored }
        readUtilityLimits(db)
        expect(db.utilityHistoryLimits).toBe(stored)
        expect(stored).toEqual({ count: 7, turnBytes: 1, junk: 'x', future: { a: [1] } })
        const absent: Obj = {}
        readUtilityLimits(absent)
        expect(Object.hasOwn(absent, 'utilityHistoryLimits')).toBe(false)
        const notObject: Obj = { utilityHistoryLimits: 5 }
        readUtilityLimits(notObject)
        expect(notObject.utilityHistoryLimits).toBe(5)
    })

    test('per key: absent is the default, 0 is off, a value is clamped, junk reads as the default', () => {
        const read = readUtilityLimits({ utilityHistoryLimits: { count: 0, turnBytes: 1, summaryBytes: 1e12, conversationBytes: -3, totalBytes: 1.5, future: 1 } })
        expect(read.count).toBe(0)
        expect(read.turnBytes).toBe(LIMIT_MIN.turnBytes)
        expect(read.summaryBytes).toBe(LIMIT_MAX.summaryBytes)
        expect(read.conversationBytes).toBe(LIMIT_DEFAULTS.conversationBytes)
        expect(read.totalBytes).toBe(LIMIT_DEFAULTS.totalBytes)
    })

    test('the setter refuses out-of-range values, keeps unknown keys and the other limits, and requests a save', () => {
        ;(DBState as unknown as { db: Obj }).db = { utilityHistoryLimits: { count: 7, future: { a: 1 } } }
        for (const key of LIMIT_KEYS) {
            expect(writeUtilityLimit(key, key === 'count' ? -1 : LIMIT_MIN[key] - 1)).toEqual({ ok: false, reason: 'limit-out-of-range' })
            expect(writeUtilityLimit(key, 0.5)).toEqual({ ok: false, reason: 'limit-out-of-range' })
        }
        expect(writeUtilityLimit('count', LIMIT_MAX.count + 1)).toEqual({ ok: false, reason: 'limit-out-of-range' })
        expect(saves.count).toBe(0)
        expect((DBState.db as unknown as Obj).utilityHistoryLimits).toEqual({ count: 7, future: { a: 1 } })
        expect(writeUtilityLimit('turnBytes', 32_768)).toEqual({ ok: true })
        expect(writeUtilityLimit('count', 0)).toEqual({ ok: true })
        expect((DBState.db as unknown as Obj).utilityHistoryLimits).toEqual({ count: 0, turnBytes: 32_768, future: { a: 1 } })
        expect(saves.count).toBe(2)
    })
})

const turn = (extra: Partial<Turn> & Obj = {}): Turn => ({ id: 't1', role: 'assistant', content: 'x', at: 1, state: 'done', ...extra })

describe('T25: turn bounds', () => {
    test('a: the content cut is measured on the escaped size, on a code point boundary, and sets truncated', () => {
        const escaped = '"'.repeat(1000)
        const cut = cutToEncodedBytes(escaped, 100)
        expect(cut.length).toBe(50)
        expect(new TextEncoder().encode(JSON.stringify(cut)).length - 2).toBeLessThanOrEqual(100)
        const emoji = cutToEncodedBytes('a\u{1F600}'.repeat(100), 11)
        expect(Array.from(emoji).every(point => point === 'a' || point === '\u{1F600}')).toBe(true)
        const bounded = boundAssistantTurn(turn({ content: '"'.repeat(60_000) }), 16_384)
        expect(turnBytes(bounded)).toBeLessThanOrEqual(16_384)
        expect(bounded.truncated).toBe(true)
        expect(boundAssistantTurn(turn({ content: 'short' }), 16_384).truncated).toBeUndefined()
    })

    test('b: a failed turn with 300 steps and a 10 KiB error is stored within the caps', () => {
        const steps = Array.from({ length: 300 }, (_, k) => ({ name: `n${k}`, summary: 's'.repeat(400), outcome: 'ok' }))
        const bounded = boundAssistantTurn(turn({ state: 'failed', error: 'e'.repeat(10 * 1024), steps, content: 'c' }), 0)
        expect(bounded.steps).toHaveLength(STEPS_MAX)
        expect(bounded.stepsOmitted).toBe(300 - STEPS_MAX)
        expect(new TextEncoder().encode(String(bounded.error)).length).toBeLessThanOrEqual(ERROR_MAX_BYTES)
        expect(bounded.truncated).toBe(true)
        expect(turnBytes(bounded)).toBeLessThanOrEqual(HARD_TURN_BYTES)
    })

    test('c: a user message over the ceiling is refused whole even with the limit off', () => {
        const big = turn({ role: 'user', content: 'u'.repeat(HARD_TURN_BYTES + 1) })
        expect(checkUserTurn(big, 0)).toMatchObject({ ok: false, reason: 'over-ceiling' })
        expect(checkUserTurn(turn({ role: 'user', content: 'u'.repeat(20_000) }), 16_384)).toMatchObject({ ok: false, reason: 'over-limit' })
        expect(checkUserTurn(turn({ role: 'user', content: 'ok' }), 0)).toEqual({ ok: true })
    })

    test('d: every stored unit stays within HARD_UNIT_BYTES with every limit off', () => {
        const huge = boundAssistantTurn(turn({ content: 'y'.repeat(HARD_UNIT_BYTES * 2), steps: Array.from({ length: 500 }, () => ({ name: 'n', summary: 's'.repeat(500), outcome: 'ok' })) }), 0)
        const conversation = {
            id: 'c1',
            record: { mode: 'utility', workspaceId: null, preset: null, title: 't'.repeat(100), createdAt: 1, updatedAt: 2 },
            turns: [turn({ id: 'a', role: 'user', content: 'q'.repeat(300_000) }), huge, turn({ id: 'b', content: 'w'.repeat(400_000) })],
        }
        const db: Database = asDatabase({ ...(buildSmall(1) as unknown as Obj), archiveCharacters: false, utilityConversations: [conversation] })
        const tree = encodeWith(db)
        const own = tree.units.filter(unit => unit.identity.startsWith('uc'))
        expect(own.length).toBeGreaterThan(2)
        for (const unit of own) {
            expect(bytesOf(unit).length, unit.identity).toBeLessThanOrEqual(HARD_UNIT_BYTES)
        }
        const read = (assembleDatabase(tree.manifest, unitMapSource(tree.units)) as unknown as Obj).utilityConversations as Obj[]
        expect((read[0].turns as Obj[]).length).toBe(3)
    })

    test('T14 guard (passes on the base too): the record unit stays within HARD_UNIT_BYTES with the largest checklist, a maximal summary and the usage rows', () => {
        // The bound is shown for this fixture only: 20 items of 200 four-byte characters beside a summary of HARD_SUMMARY_BYTES.
        const items = Array.from({ length: 20 }, () => ({ text: '\u{1F600}'.repeat(200), status: 'todo' }))
        const usage = Array.from({ length: 17 }, (_, k) => ({ at: k, tokens: 123456, model: 'm'.repeat(64) }))
        const conversation = {
            id: 'c1',
            record: {
                mode: 'utility', workspaceId: null, preset: null, title: 't'.repeat(100), createdAt: 1, updatedAt: 2, usage,
                compaction: { summary: 's'.repeat(HARD_SUMMARY_BYTES), through: 'a', createdAt: 1, modelKey: 'm' },
                checklist: { v: 1, items },
            },
            turns: [turn({ id: 'a', role: 'user', content: 'q' })],
        }
        const db: Database = asDatabase({ ...(buildSmall(1) as unknown as Obj), archiveCharacters: false, utilityConversations: [conversation] })
        const tree = encodeWith(db)
        const record = tree.units.find(unit => unit.identity.startsWith('uc:'))!
        expect(bytesOf(record).length).toBeGreaterThan(20 * 200 * 4)
        expect(bytesOf(record).length).toBeLessThanOrEqual(HARD_UNIT_BYTES)
        const read = (assembleDatabase(tree.manifest, unitMapSource(tree.units)) as unknown as Obj).utilityConversations as Obj[]
        expect((read[0].record as Obj).checklist).toEqual({ v: 1, items })
    })
})
