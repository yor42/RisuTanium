import { describe, expect, test } from 'vitest'
import { recordUsage, retentionCutoff, retentionMonthsOf, USAGE_KEY_CAP, withoutClearedUsage } from './usageLedger'
import type { UsageEntry } from './usageTypes'

/**
 * Pure clear and retention rules over ledgers built by the real producer (`recordUsage`). Labels: (G) guards over new
 * functions, backed by the scratch mutants listed in the ticket plan.
 */

const entry = (modelKey = 'm1', purpose: UsageEntry['purpose'] = 'chat'): UsageEntry => ({
    modelKey,
    purpose,
    reported: { input: 10, output: 5, cacheRead: 2, cacheWrite: 1 },
    estimated: null,
})

const JUNE = new Date(2026, 5, 15)
const JULY = new Date(2026, 6, 2)
const AUGUST = new Date(2026, 7, 9)

function ledger(...months: Date[]): Record<string, unknown> {
    const statics: Record<string, unknown> = { messages: 7, imports: 2, s: 1 }
    for (const when of months) {
        recordUsage(statics, entry(), when)
    }
    return statics
}

/** A ledger filled to the cap, so the next new combination goes to the overflow keys. */
function ledgerWithOverflow(...months: Date[]): Record<string, unknown> {
    const statics = ledger(...months)
    for (let i = 0; Object.keys(statics).filter((key) => key.startsWith('u1|2')).length < USAGE_KEY_CAP; i++) {
        recordUsage(statics, entry(`fill-${i}`, 'utility'), AUGUST)
    }
    recordUsage(statics, entry('over', 'utility'), AUGUST)
    expect(Object.keys(statics).some((key) => key.startsWith('u1|ovf|')), 'fixture reaches overflow').toBe(true)
    return statics
}

const monthKeysOf = (statics: object, month: string): string[] => Object.keys(statics).filter((key) => key.startsWith(`u1|${month}|`))
const overflowKeysOf = (statics: object): string[] => Object.keys(statics).filter((key) => key.startsWith('u1|ovf|'))

describe('withoutClearedUsage, clear all (G)', () => {
    test('T-C1 removes every month key and every overflow key, and counts them', () => {
        const statics = ledgerWithOverflow(JUNE, JULY, AUGUST)
        const usageKeys = Object.keys(statics).filter((key) => key.startsWith('u1|'))
        const result = withoutClearedUsage(statics, { kind: 'all' })
        expect(Object.keys(result.statics).filter((key) => key.startsWith('u1|'))).toEqual([])
        expect(result.removed).toBe(usageKeys.length)
        expect(overflowKeysOf(statics).length).toBeGreaterThan(0)
    })

    test('T-C2 keeps unknown-version keys and malformed u1 keys', () => {
        const statics = { ...ledger(JUNE), 'u2|2026-06|chat|n|x': 4, 'u1|2026-06|chat': 3, 'u1|ovf|zz': 9 }
        const result = withoutClearedUsage(statics, { kind: 'all' }).statics as Record<string, unknown>
        expect(result['u2|2026-06|chat|n|x']).toBe(4)
        expect(result['u1|2026-06|chat']).toBe(3)
        expect(result['u1|ovf|zz']).toBe(9)
    })

    test('T-C3 keeps messages, imports and other non-usage keys', () => {
        for (const scope of [{ kind: 'all' }, { kind: 'before', month: '2026-08' }] as const) {
            const result = withoutClearedUsage(ledger(JUNE, JULY), scope).statics as Record<string, unknown>
            expect(result.messages).toBe(7)
            expect(result.imports).toBe(2)
            expect(result.s).toBe(1)
        }
    })

    test('T-C6 never changes its argument; nothing to remove returns the same reference; a non-object and a bad month remove nothing', () => {
        const statics = ledger(JUNE, JULY)
        const before = structuredClone(statics)
        withoutClearedUsage(statics, { kind: 'all' })
        withoutClearedUsage(statics, { kind: 'before', month: '2026-07' })
        expect(statics).toEqual(before)

        const plain = { messages: 1, imports: 0 }
        const same = withoutClearedUsage(plain, { kind: 'all' })
        expect(same).toEqual({ statics: plain, removed: 0, months: 0, dailyRemoved: 0 })
        expect(same.statics).toBe(plain)

        for (const odd of [null, undefined, 5, 'x', [1]]) {
            const result = withoutClearedUsage(odd as unknown as object, { kind: 'all' })
            expect(result.removed).toBe(0)
            expect(result.months).toBe(0)
            expect(result.statics).toBe(odd)
        }

        const bad = withoutClearedUsage(statics, { kind: 'before', month: '2026-7' })
        expect(bad.removed).toBe(0)
        expect(bad.statics).toBe(statics)
    })

    test('T-C7 removes a well-formed key whatever its value, and counts its month', () => {
        const statics = { messages: 1, 'u1|2026-05|chat|n|a': 'x', 'u1|2026-04|chat|n|a': -5 }
        const result = withoutClearedUsage(statics, { kind: 'all' })
        expect(result.statics).toEqual({ messages: 1 })
        expect(result.removed).toBe(2)
        expect(result.months).toBe(2)
    })

    test('T-C8 counts distinct months, not keys, and never counts overflow', () => {
        const statics: Record<string, unknown> = { messages: 0, imports: 0 }
        for (const when of [new Date(2026, 0, 5), new Date(2026, 1, 5)]) {
            for (const model of ['m1', 'm2']) {
                for (const purpose of ['chat', 'utility'] as const) {
                    recordUsage(statics, entry(model, purpose), when)
                }
            }
        }
        recordUsage(statics, entry(), JULY)
        statics['u1|ovf|n'] = 3
        const before = withoutClearedUsage(statics, { kind: 'before', month: '2026-06' })
        expect(before.removed).toBeGreaterThan(10)
        expect(before.months).toBe(2)
        const all = withoutClearedUsage(statics, { kind: 'all' })
        expect(all.months).toBe(3)
        expect(all.removed).toBeGreaterThan(before.removed)
        const overflowOnly = withoutClearedUsage({ messages: 0, 'u1|ovf|n': 3 }, { kind: 'all' })
        expect(overflowOnly.removed).toBe(1)
        expect(overflowOnly.months).toBe(0)
    })
})

describe('withoutClearedUsage, clear before a month (G)', () => {
    test('T-C4 removes earlier months and keeps the named month and later ones', () => {
        const result = withoutClearedUsage(ledger(JUNE, JULY, AUGUST), { kind: 'before', month: '2026-07' })
        expect(monthKeysOf(result.statics, '2026-06')).toEqual([])
        expect(monthKeysOf(result.statics, '2026-07').length).toBeGreaterThan(0)
        expect(monthKeysOf(result.statics, '2026-08').length).toBeGreaterThan(0)
        expect(result.months).toBe(1)
    })

    test('T-C5 keeps overflow', () => {
        const statics = ledgerWithOverflow(JUNE, JULY)
        const overflow = overflowKeysOf(statics)
        const result = withoutClearedUsage(statics, { kind: 'before', month: '2026-08' })
        expect(overflowKeysOf(result.statics)).toEqual(overflow)
    })
})

describe('retention cutoff and setting (G)', () => {
    test('T-R1 the current month is one of the N kept', () => {
        expect(retentionCutoff(new Date(2026, 10, 20), 3)).toBe('2026-09')
        expect(retentionCutoff(new Date(2027, 0, 1, 0, 0), 3)).toBe('2026-11')
        expect(retentionCutoff(new Date(2026, 2, 31, 23, 59), 12)).toBe('2025-04')
        expect(retentionCutoff(new Date(2026, 10, 20), 24)).toBe('2024-12')
        expect(retentionCutoff(new Date(2026, 4, 31), 3)).toBe('2026-03')
    })

    test('T-R2 across a year boundary the earlier December is kept and October is removed', () => {
        const statics = ledger(new Date(2026, 9, 3), new Date(2026, 10, 3), new Date(2026, 11, 3), new Date(2027, 0, 3))
        const cutoff = retentionCutoff(new Date(2027, 0, 1, 0, 0), 3)
        const result = withoutClearedUsage(statics, { kind: 'before', month: cutoff }).statics
        expect(monthKeysOf(result, '2026-10')).toEqual([])
        for (const month of ['2026-11', '2026-12', '2027-01']) {
            expect(monthKeysOf(result, month).length, month).toBeGreaterThan(0)
        }
    })

    test('T-R3 retention keeps overflow and a month later than the current one', () => {
        const statics = ledgerWithOverflow(JUNE, new Date(2027, 1, 3))
        const overflow = overflowKeysOf(statics)
        const result = withoutClearedUsage(statics, { kind: 'before', month: retentionCutoff(new Date(2026, 10, 20), 3) }).statics
        expect(overflowKeysOf(result)).toEqual(overflow)
        expect(monthKeysOf(result, '2027-02').length).toBeGreaterThan(0)
        expect(monthKeysOf(result, '2026-06')).toEqual([])
    })

    test('T-R4 only 3, 6, 12 and 24 are on', () => {
        for (const on of [3, 6, 12, 24]) {
            expect(retentionMonthsOf(on)).toBe(on)
        }
        for (const off of [undefined, 0, 5, '6', NaN, null, 3.5, -3]) {
            expect(retentionMonthsOf(off)).toBeNull()
        }
    })
})

/**
 * The daily keys a record writes (`u2|<day>|<purpose>|<counter>`), as literals: this file must run against a build that has
 * no daily module, and `usageCaptureDaily.test.ts` pins these shapes to what the producer emits.
 */
const DAY_FIXTURE: Record<string, number> = {
    'u2|2026-04-10|chat|n': 1,
    'u2|2026-04-10|chat|i': 10,
    'u2|2026-05-31|chat|n': 2,
    'u2|2026-05-31|chat|i': 20,
    'u2|2026-05-31|utility|n': 1,
    'u2|2026-06-01|chat|n': 1,
    'u2|2026-06-01|chat|i': 10,
    'u2|2026-06-15|chat|n': 3,
    'u2|2026-06-15|chat|i': 30,
    'u2|2026-06-15|chat|o': 15,
    'u2|2026-07-02|chat|n': 1,
}
/** Overflow of the daily family, including a longer key that only the prefix names. */
const DAY_OVERFLOW_FIXTURE: Record<string, number> = { 'u2|ovf|chat|n': 4, 'u2|ovf|chat|n|dim=x': 5 }
/** Keys no daily rule may touch: a month-shaped u2 key, other u2 shapes and a later version. */
const FOREIGN_FIXTURE: Record<string, number> = { 'u2|2026-06|chat|n|x': 4, 'u2|x': 1, 'u3|2026-06-15|chat|n': 2, 'u3|ovf|chat|n': 3 }

const isDailyKey = (key: string): boolean => /^u2\|\d{4}-\d{2}-\d{2}\|/.test(key) || key.startsWith('u2|ovf|')
const dayKeysBefore = (month: string): string[] => Object.keys(DAY_FIXTURE).filter((key) => key.slice(3, 10) < month)

function dailyLedger(...months: Date[]): Record<string, unknown> {
    return { ...ledger(...months), ...DAY_FIXTURE, ...DAY_OVERFLOW_FIXTURE, ...FOREIGN_FIXTURE }
}

describe('withoutClearedUsage and the daily family', () => {
    test('R2 reproducer: clear all removes every day key and every u2|ovf| key, keeps the other keys, and counts exactly', () => {
        const statics = dailyLedger(JUNE, JULY)
        const u1Keys = Object.keys(statics).filter((key) => key.startsWith('u1|'))
        const result = withoutClearedUsage(statics, { kind: 'all' })
        const after = result.statics as Record<string, unknown>

        expect(Object.keys(after).filter(isDailyKey)).toEqual([])
        expect(Object.keys(after).filter((key) => key.startsWith('u1|'))).toEqual([])
        for (const [key, value] of Object.entries(FOREIGN_FIXTURE)) {
            expect(after[key], key).toBe(value)
        }
        expect(after.messages).toBe(7)
        expect(after.imports).toBe(2)
        expect(after.s).toBe(1)
        expect(result.removed).toBe(u1Keys.length)
        expect(result.months).toBe(2)
        expect(result.dailyRemoved).toBe(Object.keys(DAY_FIXTURE).length + Object.keys(DAY_OVERFLOW_FIXTURE).length)
    })

    test('R2 reproducer: a profile holding only daily overflow still changes on clear all and reports it', () => {
        const statics = { messages: 1, 'u2|ovf|chat|n': 2, 'u2|ovf|chat|n|dim=x': 3 }
        const result = withoutClearedUsage(statics, { kind: 'all' })
        expect(result.statics).toEqual({ messages: 1 })
        expect(result.removed).toBe(0)
        expect(result.months).toBe(0)
        expect(result.dailyRemoved).toBe(2)
    })

    test('R3 reproducer: clear before 2026-06 removes the earlier days, even those of a month u1 never held, and keeps overflow', () => {
        const statics = dailyLedger(new Date(2026, 4, 3), JUNE, JULY)
        const mayKeys = monthKeysOf(statics, '2026-05')
        expect(mayKeys.length).toBeGreaterThan(0)
        const result = withoutClearedUsage(statics, { kind: 'before', month: '2026-06' })
        const after = result.statics as Record<string, unknown>

        for (const gone of dayKeysBefore('2026-06')) {
            expect(gone in after, gone).toBe(false)
        }
        for (const kept of Object.keys(DAY_FIXTURE).filter((key) => key.slice(3, 10) >= '2026-06')) {
            expect(after[kept], kept).toBe(DAY_FIXTURE[kept])
        }
        for (const [key, value] of Object.entries({ ...DAY_OVERFLOW_FIXTURE, ...FOREIGN_FIXTURE })) {
            expect(after[key], key).toBe(value)
        }
        expect(monthKeysOf(after, '2026-06').length).toBeGreaterThan(0)
        expect(result.removed).toBe(mayKeys.length)
        expect(result.months).toBe(1)
        expect(result.dailyRemoved).toBe(dayKeysBefore('2026-06').length)
    })

    test('clear before counts only u1 months, so a month with daily keys alone adds no month and no removed key', () => {
        const statics = dailyLedger(JUNE, JULY)
        const result = withoutClearedUsage(statics, { kind: 'before', month: '2026-06' })
        expect(result.removed).toBe(0)
        expect(result.months).toBe(0)
        expect(result.dailyRemoved).toBe(dayKeysBefore('2026-06').length)
        expect(result.statics).not.toBe(statics)
    })

    test('nothing to remove returns the same reference with a zero daily count', () => {
        const statics = dailyLedger(JUNE, JULY)
        const result = withoutClearedUsage(statics, { kind: 'before', month: '2026-01' })
        expect(result.statics).toBe(statics)
        expect(result.removed).toBe(0)
        expect(result.months).toBe(0)
        expect(result.dailyRemoved).toBe(0)
        const plain = { messages: 1, imports: 0 }
        expect(withoutClearedUsage(plain, { kind: 'all' })).toEqual({ statics: plain, removed: 0, months: 0, dailyRemoved: 0 })
        expect(withoutClearedUsage(plain, { kind: 'all' }).statics).toBe(plain)
    })

    test('an odd argument or a bad month removes nothing and reports no daily removal', () => {
        for (const odd of [null, undefined, 5, 'x', [1]]) {
            const result = withoutClearedUsage(odd as unknown as object, { kind: 'all' })
            expect(result.dailyRemoved).toBe(0)
            expect(result.statics).toBe(odd)
        }
        const statics = dailyLedger(JUNE)
        const bad = withoutClearedUsage(statics, { kind: 'before', month: '2026-7' })
        expect(bad.statics).toBe(statics)
        expect(bad.dailyRemoved).toBe(0)
    })

    test('it never changes its argument', () => {
        const statics = dailyLedger(JUNE, JULY)
        const before = structuredClone(statics)
        withoutClearedUsage(statics, { kind: 'all' })
        withoutClearedUsage(statics, { kind: 'before', month: '2026-07' })
        expect(statics).toEqual(before)
    })

    test('C-KEEP later versions and u2 shapes that are not day keys survive both scopes', () => {
        for (const scope of [{ kind: 'all' }, { kind: 'before', month: '2027-01' }] as const) {
            const after = withoutClearedUsage(dailyLedger(JUNE), scope).statics as Record<string, unknown>
            for (const [key, value] of Object.entries(FOREIGN_FIXTURE)) {
                expect(after[key], `${scope.kind} ${key}`).toBe(value)
            }
        }
    })

    test('clear before never removes a daily overflow key, and clear all removes a longer one by its prefix', () => {
        const statics = { 'u2|ovf|chat|n': 1, 'u2|ovf|chat|i|dim=x': 2, 'u2|2026-01-01|chat|n': 1 }
        const before = withoutClearedUsage(statics, { kind: 'before', month: '2027-01' }).statics as Record<string, unknown>
        expect(Object.keys(before)).toEqual(['u2|ovf|chat|n', 'u2|ovf|chat|i|dim=x'])
        expect(withoutClearedUsage(statics, { kind: 'all' }).statics).toEqual({})
    })
})
