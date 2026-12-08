import { beforeEach, describe, expect, test } from 'vitest'
import { applyUsageRetention, resetUsageRetentionGate } from './usageRetention'
import { recordUsage } from './usageLedger'
import type { UsageEntry } from './usageTypes'

/**
 * The once-per-local-month retention gate over a plain object, with ledgers built by the real producer.
 * Labels: (G) guards over a new module, backed by the scratch mutants listed in the ticket plan.
 */

const entry: UsageEntry = { modelKey: 'm1', purpose: 'chat', reported: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 }, estimated: null }

const NOW = new Date(2026, 10, 20)
const NEXT_MONTH = new Date(2026, 11, 2)

function dbWith(months: Date[], retention: unknown = 3): { statics: Record<string, unknown>, usageRetentionMonths?: unknown } {
    const statics: Record<string, unknown> = { messages: 1, imports: 0 }
    for (const when of months) {
        recordUsage(statics, entry, when)
    }
    return { statics, usageRetentionMonths: retention }
}

const hasMonth = (statics: object, month: string): boolean => Object.keys(statics).some((key) => key.startsWith(`u1|${month}|`))

beforeEach(() => {
    resetUsageRetentionGate()
})

describe('applyUsageRetention (G)', () => {
    test('T-G1 the first call prunes the months before the cutoff and returns the removed key count', () => {
        const db = dbWith([new Date(2026, 5, 1), new Date(2026, 6, 1), new Date(2026, 8, 1), NOW])
        const removed = applyUsageRetention(db, NOW)
        expect(removed).toBeGreaterThan(0)
        expect(hasMonth(db.statics, '2026-06')).toBe(false)
        expect(hasMonth(db.statics, '2026-07')).toBe(false)
        expect(hasMonth(db.statics, '2026-09')).toBe(true)
        expect(hasMonth(db.statics, '2026-11')).toBe(true)
        expect(db.statics.messages).toBe(1)
    })

    test('T-G2 an old month added later in the same month survives an unforced call', () => {
        const db = dbWith([NOW])
        applyUsageRetention(db, NOW)
        recordUsage(db.statics, entry, new Date(2026, 0, 3))
        expect(applyUsageRetention(db, new Date(2026, 10, 28))).toBe(0)
        expect(hasMonth(db.statics, '2026-01')).toBe(true)
    })

    test('T-G3 an unforced call in the next month prunes again', () => {
        const db = dbWith([NOW])
        applyUsageRetention(db, NOW)
        recordUsage(db.statics, entry, new Date(2026, 7, 3))
        expect(applyUsageRetention(db, NEXT_MONTH)).toBeGreaterThan(0)
        expect(hasMonth(db.statics, '2026-08')).toBe(false)
    })

    test('T-G4 Off removes nothing and keeps the statics object', () => {
        for (const off of [undefined, 0, '6', 5]) {
            resetUsageRetentionGate()
            const db = dbWith([new Date(2026, 0, 1), NOW])
            db.usageRetentionMonths = off
            const statics = db.statics
            expect(applyUsageRetention(db, NOW)).toBe(0)
            expect(db.statics).toBe(statics)
            expect(hasMonth(db.statics, '2026-01')).toBe(true)
        }
    })

    test('T-G4b nothing old enough keeps the statics object', () => {
        const db = dbWith([NOW])
        const statics = db.statics
        expect(applyUsageRetention(db, NOW)).toBe(0)
        expect(db.statics).toBe(statics)
    })

    test('T-G5 a call on an unloaded db does not use up the month, and force prunes again in the same month', () => {
        expect(applyUsageRetention({ usageRetentionMonths: 3 }, NOW)).toBe(0)
        expect(applyUsageRetention(null, NOW)).toBe(0)
        expect(applyUsageRetention({ statics: 'x', usageRetentionMonths: 3 }, NOW)).toBe(0)

        const db = dbWith([new Date(2026, 0, 1), NOW])
        expect(applyUsageRetention(db, NOW)).toBeGreaterThan(0)
        expect(hasMonth(db.statics, '2026-01')).toBe(false)

        recordUsage(db.statics, entry, new Date(2026, 1, 1))
        expect(applyUsageRetention(db, NOW)).toBe(0)
        expect(hasMonth(db.statics, '2026-02')).toBe(true)
        expect(applyUsageRetention(db, NOW, { force: true })).toBeGreaterThan(0)
        expect(hasMonth(db.statics, '2026-02')).toBe(false)
    })
})

/**
 * The daily family beside the u1 ledger. Its keys are literals of the shape the record path writes (pinned by
 * usageCaptureDaily.test.ts), so these files run against a build without the daily module.
 */
const day = (date: string, purpose = 'chat'): string => `u2|${date}|${purpose}|n`
const hasKey = (statics: object, key: string): boolean => Object.prototype.hasOwnProperty.call(statics, key)

function dailyDb(retention: unknown, u1Months: Date[], days: string[], extra: Record<string, unknown> = {}): { statics: Record<string, unknown>, usageRetentionMonths?: unknown } {
    const db = dbWith(u1Months, retention)
    // `dbWith` turns an undefined period into its default of 3; Off means the field is absent.
    if (retention === undefined) {
        delete db.usageRetentionMonths
    }
    for (const date of days) {
        db.statics[day(date)] = 2
    }
    Object.assign(db.statics, extra)
    return db
}

const FOREIGN = { 'u2|2026-06|chat|n|x': 4, 'u2|x': 1, 'u3|2024-01-01|chat|n': 2, 'u3|ovf|chat|n': 3 }

describe('applyUsageRetention and the daily family', () => {
    test('R4 reproducer: retention 3 at 2026-06-15 removes the day before the cutoff month and keeps its first day', () => {
        const now = new Date(2026, 5, 15)
        const db = dailyDb(3, [new Date(2026, 2, 5), new Date(2026, 3, 5), now], ['2026-03-31', '2026-04-01', '2026-06-15'])
        const removed = applyUsageRetention(db, now)

        expect(hasKey(db.statics, day('2026-03-31'))).toBe(false)
        expect(hasKey(db.statics, day('2026-04-01'))).toBe(true)
        expect(hasKey(db.statics, day('2026-06-15'))).toBe(true)
        expect(hasMonth(db.statics, '2026-03')).toBe(false)
        expect(hasMonth(db.statics, '2026-04')).toBe(true)
        expect(removed).toBeGreaterThan(0)
    })

    test('R4 reproducer: days alone before the cutoff are removed although u1 has nothing old, the call returns 0 and statics is replaced', () => {
        const now = new Date(2026, 5, 15)
        const db = dailyDb(3, [now], ['2026-03-31', '2026-06-15'])
        const statics = db.statics
        const removed = applyUsageRetention(db, now)

        expect(hasKey(db.statics, day('2026-03-31'))).toBe(false)
        expect(hasKey(db.statics, day('2026-06-15'))).toBe(true)
        expect(db.statics).not.toBe(statics)
        expect(removed).toBe(0)
    })

    test('R4 reproducer: 12 months keep what is set, which is later than the 14-month window', () => {
        const now = new Date(2026, 5, 15)
        const db = dailyDb(12, [now], ['2025-06-30', '2025-07-01', '2025-05-31'])
        applyUsageRetention(db, now)
        expect(hasKey(db.statics, day('2025-05-31'))).toBe(false)
        expect(hasKey(db.statics, day('2025-06-30'))).toBe(false)
        expect(hasKey(db.statics, day('2025-07-01'))).toBe(true)
    })

    test('R5 reproducer: with retention Off the daily keys older than 14 months go, the u1 months stay, overflow stays, and the call returns 0', () => {
        const now = new Date(2026, 11, 1)
        const db = dailyDb(undefined, [new Date(2024, 5, 3), new Date(2025, 5, 3), new Date(2026, 10, 3)], ['2025-10-31', '2025-11-01', '2026-11-30'], { 'u2|ovf|chat|n': 6, ...FOREIGN })
        const removed = applyUsageRetention(db, now, { force: true })

        expect(hasKey(db.statics, day('2025-10-31'))).toBe(false)
        expect(hasKey(db.statics, day('2025-11-01'))).toBe(true)
        expect(hasKey(db.statics, day('2026-11-30'))).toBe(true)
        expect(db.statics['u2|ovf|chat|n']).toBe(6)
        for (const month of ['2024-06', '2025-06', '2026-11']) {
            expect(hasMonth(db.statics, month), month).toBe(true)
        }
        for (const [key, value] of Object.entries(FOREIGN)) {
            expect(db.statics[key], key).toBe(value)
        }
        expect(db.statics.messages).toBe(1)
        expect(removed).toBe(0)
    })

    test('R5 reproducer: with 24 months u1 follows the setting and the days follow the later 14-month cutoff', () => {
        const now = new Date(2026, 11, 1)
        const db = dailyDb(24, [new Date(2024, 5, 3), new Date(2025, 5, 3), new Date(2026, 10, 3)], ['2025-10-31', '2025-11-01', '2026-11-30'], { 'u2|ovf|chat|n': 6, ...FOREIGN })
        const u1June2024 = Object.keys(db.statics).filter((key) => key.startsWith('u1|2024-06|')).length
        const removed = applyUsageRetention(db, now, { force: true })

        expect(hasKey(db.statics, day('2025-10-31'))).toBe(false)
        expect(hasKey(db.statics, day('2025-11-01'))).toBe(true)
        expect(db.statics['u2|ovf|chat|n']).toBe(6)
        expect(hasMonth(db.statics, '2024-06')).toBe(false)
        expect(hasMonth(db.statics, '2025-06')).toBe(true)
        expect(hasMonth(db.statics, '2026-11')).toBe(true)
        for (const [key, value] of Object.entries(FOREIGN)) {
            expect(db.statics[key], key).toBe(value)
        }
        expect(removed).toBe(u1June2024)
    })

    test('with Off and nothing older than 14 months the statics object is kept and the call returns 0', () => {
        const now = new Date(2026, 11, 1)
        const db = dailyDb(undefined, [now], ['2025-11-01', '2026-11-30'], { 'u2|ovf|chat|n': 6, ...FOREIGN })
        const statics = db.statics
        expect(applyUsageRetention(db, now, { force: true })).toBe(0)
        expect(db.statics).toBe(statics)
    })

    test('a second call in the same month removes nothing, and force prunes days added since', () => {
        const now = new Date(2026, 11, 1)
        const db = dailyDb(undefined, [now], ['2026-11-30'])
        applyUsageRetention(db, now)
        db.statics[day('2025-01-01')] = 1
        applyUsageRetention(db, now)
        expect(hasKey(db.statics, day('2025-01-01'))).toBe(true)
        applyUsageRetention(db, now, { force: true })
        expect(hasKey(db.statics, day('2025-01-01'))).toBe(false)
    })
})
