/**
 * T5: the due calculator over injected `now` and `zone`. The mutants "slots compared by key", "no clock-changed result", "the
 * floor is inclusive", "the floor ignores the last slot", "a gap time is dropped", "an overlap takes its second instance" and
 * "the earliest missed slot runs instead of the latest" turn these red.
 */
import { describe, expect, test } from 'vitest'
import { CLOCK_SKEW_MS, dueSlot, latestSlotAt, readWallTrigger, slotsWithin, wallFieldsAt, type WallRepeat, type WallTrigger } from '../scheduleDue'

const utc = (y: number, mo: number, d: number, h = 0, mi = 0) => Date.UTC(y, mo - 1, d, h, mi)
const trigger = (h: number, m: number, repeat: WallRepeat): WallTrigger => ({ kind: 'wall', time: { h, m }, repeat })
const daily = (h: number, m: number) => trigger(h, m, { kind: 'daily' })
const FLOOR = utc(2026, 1, 1)

describe('repeats', () => {
    test('a daily slot at or before now is due with its key and instant', () => {
        expect(dueSlot({ trigger: daily(7, 0), zone: 'UTC', now: utc(2026, 12, 19, 7, 10), floorAt: FLOOR, last: null }))
            .toEqual({ kind: 'due', slot: '2026-12-19T07:00', slotAt: utc(2026, 12, 19, 7, 0) })
    })

    test('before today\'s slot the latest earlier slot is due, and the next one is the idle time once it is resolved', () => {
        const input = { trigger: daily(7, 0), zone: 'UTC', now: utc(2026, 12, 19, 6, 0), floorAt: FLOOR }
        expect(dueSlot({ ...input, last: null })).toEqual({ kind: 'due', slot: '2026-12-18T07:00', slotAt: utc(2026, 12, 18, 7, 0) })
        expect(dueSlot({ ...input, last: { slotAt: utc(2026, 12, 18, 7, 0), at: utc(2026, 12, 18, 7, 1) } }))
            .toEqual({ kind: 'idle', nextAt: utc(2026, 12, 19, 7, 0) })
    })

    test('of several missed slots only the latest is due', () => {
        const result = dueSlot({ trigger: daily(7, 0), zone: 'UTC', now: utc(2026, 12, 19, 8, 0), floorAt: utc(2026, 12, 14), last: { slotAt: utc(2026, 12, 15, 7, 0), at: utc(2026, 12, 15, 7, 1) } })
        expect(result).toEqual({ kind: 'due', slot: '2026-12-19T07:00', slotAt: utc(2026, 12, 19, 7, 0) })
    })

    test('weekdays skip the weekend and weekly takes the named days (2026-12-19 is a Saturday)', () => {
        const now = utc(2026, 12, 19, 12, 0)
        expect(dueSlot({ trigger: trigger(9, 30, { kind: 'weekdays' }), zone: 'UTC', now, floorAt: FLOOR, last: null }))
            .toEqual({ kind: 'due', slot: '2026-12-18T09:30', slotAt: utc(2026, 12, 18, 9, 30) })
        expect(dueSlot({ trigger: trigger(9, 30, { kind: 'weekly', days: [0] }), zone: 'UTC', now, floorAt: FLOOR, last: null }))
            .toEqual({ kind: 'due', slot: '2026-12-13T09:30', slotAt: utc(2026, 12, 13, 9, 30) })
    })

    test('once is due on its date only and never again after its slot is resolved', () => {
        const once = trigger(7, 0, { kind: 'once', date: '2026-12-19' })
        expect(dueSlot({ trigger: once, zone: 'UTC', now: utc(2026, 12, 19, 6, 0), floorAt: FLOOR, last: null }))
            .toEqual({ kind: 'idle', nextAt: utc(2026, 12, 19, 7, 0) })
        expect(dueSlot({ trigger: once, zone: 'UTC', now: utc(2026, 12, 19, 7, 5), floorAt: FLOOR, last: null }))
            .toEqual({ kind: 'due', slot: '2026-12-19T07:00', slotAt: utc(2026, 12, 19, 7, 0) })
        expect(dueSlot({ trigger: once, zone: 'UTC', now: utc(2026, 12, 30), floorAt: FLOOR, last: { slotAt: utc(2026, 12, 19, 7, 0), at: utc(2026, 12, 19, 7, 1) } }))
            .toEqual({ kind: 'idle', nextAt: null })
    })
})

describe('the floor', () => {
    test('it is exclusive by instant: a slot at the floor is not due, one after it is', () => {
        const input = { trigger: daily(7, 0), zone: 'UTC', now: utc(2026, 12, 19, 7, 10), last: null }
        expect(dueSlot({ ...input, floorAt: utc(2026, 12, 19, 7, 0) })).toMatchObject({ kind: 'idle' })
        expect(dueSlot({ ...input, floorAt: utc(2026, 12, 19, 7, 0) - 1 })).toMatchObject({ kind: 'due' })
    })

    test('the last slot raises the floor above the item\'s own', () => {
        const result = dueSlot({ trigger: daily(7, 0), zone: 'UTC', now: utc(2026, 12, 19, 7, 10), floorAt: FLOOR, last: { slotAt: utc(2026, 12, 19, 7, 0), at: utc(2026, 12, 19, 7, 2) } })
        expect(result).toEqual({ kind: 'idle', nextAt: utc(2026, 12, 20, 7, 0) })
    })

    test('an unarmed item\'s floor is its creation: a once item dated before it is never due', () => {
        const once = trigger(7, 0, { kind: 'once', date: '2026-12-19' })
        const created = utc(2026, 12, 19, 9, 0)
        expect(dueSlot({ trigger: once, zone: 'UTC', now: utc(2026, 12, 19, 10, 0), floorAt: created, last: null })).toEqual({ kind: 'idle', nextAt: null })
        expect(dueSlot({ trigger: once, zone: 'UTC', now: utc(2026, 12, 19, 10, 0), floorAt: created - 3 * 3600_000, last: null })).toMatchObject({ kind: 'due' })
    })
})

describe('daylight saving (instants, not keys)', () => {
    test('Berlin spring-forward: 02:30 does not exist and its slot is the first valid instant', () => {
        const result = dueSlot({ trigger: daily(2, 30), zone: 'Europe/Berlin', now: utc(2026, 3, 29, 2, 0), floorAt: FLOOR, last: null })
        expect(result).toEqual({ kind: 'due', slot: '2026-03-29T02:30', slotAt: utc(2026, 3, 29, 1, 0) })
    })

    test('New York spring-forward gap', () => {
        const result = dueSlot({ trigger: daily(2, 30), zone: 'America/New_York', now: utc(2026, 3, 8, 8, 0), floorAt: FLOOR, last: null })
        expect(result).toEqual({ kind: 'due', slot: '2026-03-08T02:30', slotAt: utc(2026, 3, 8, 7, 0) })
    })

    test('Berlin fall-back: 02:30 occurs twice and the first instance is the slot', () => {
        const result = dueSlot({ trigger: daily(2, 30), zone: 'Europe/Berlin', now: utc(2026, 10, 25, 1, 10), floorAt: FLOOR, last: null })
        expect(result).toEqual({ kind: 'due', slot: '2026-10-25T02:30', slotAt: utc(2026, 10, 25, 0, 30) })
    })

    test('New York fall-back: 01:30 takes its first instance', () => {
        const result = dueSlot({ trigger: daily(1, 30), zone: 'America/New_York', now: utc(2026, 11, 1, 6, 45), floorAt: FLOOR, last: null })
        expect(result).toEqual({ kind: 'due', slot: '2026-11-01T01:30', slotAt: utc(2026, 11, 1, 5, 30) })
    })

    test('at the second 02:10 of the Berlin fall-back, today\'s own slot in the ledger is not a clock change and does not run twice', () => {
        const slotAt = utc(2026, 10, 25, 0, 30)
        const result = dueSlot({ trigger: daily(2, 30), zone: 'Europe/Berlin', now: utc(2026, 10, 25, 1, 10), floorAt: FLOOR, last: { slotAt, at: slotAt + 60_000 } })
        expect(result).toEqual({ kind: 'idle', nextAt: utc(2026, 10, 26, 1, 30) })
    })

    test('a wall time follows the zone\'s offset across the change', () => {
        const winter = dueSlot({ trigger: daily(7, 0), zone: 'Europe/Berlin', now: utc(2026, 3, 28, 12, 0), floorAt: FLOOR, last: null })
        const summer = dueSlot({ trigger: daily(7, 0), zone: 'Europe/Berlin', now: utc(2026, 3, 30, 12, 0), floorAt: FLOOR, last: null })
        expect(winter).toMatchObject({ slotAt: utc(2026, 3, 28, 6, 0) })
        expect(summer).toMatchObject({ slotAt: utc(2026, 3, 30, 5, 0) })
    })
})

describe('clock changes', () => {
    const base = { trigger: daily(7, 0), zone: 'UTC', now: utc(2026, 12, 19, 7, 10), floorAt: FLOOR }

    test('a last slot after the current slot is a clock change, and nothing is due', () => {
        expect(dueSlot({ ...base, last: { slotAt: utc(2026, 12, 20, 7, 0), at: utc(2026, 12, 19, 7, 5) } })).toEqual({ kind: 'clock-changed' })
    })

    test('a last outcome more than the skew in the future is a clock change; exactly the skew is not', () => {
        const slotAt = utc(2026, 12, 18, 7, 0)
        expect(dueSlot({ ...base, last: { slotAt, at: base.now + CLOCK_SKEW_MS + 1 } })).toEqual({ kind: 'clock-changed' })
        expect(dueSlot({ ...base, last: { slotAt, at: base.now + CLOCK_SKEW_MS } })).toMatchObject({ kind: 'due' })
    })

    test('with no slot yet at or before now, a last slot after now is a clock change', () => {
        const once = trigger(7, 0, { kind: 'once', date: '2026-12-25' })
        expect(dueSlot({ trigger: once, zone: 'UTC', now: utc(2026, 12, 19), floorAt: FLOOR, last: { slotAt: utc(2026, 12, 20), at: utc(2026, 12, 19) } })).toEqual({ kind: 'clock-changed' })
    })
})

describe('an edit after a run that already happened', () => {
    test('T1 a later time or another repeat shows the next time, not a clock change', () => {
        const now = utc(2026, 12, 19, 10, 0)
        const last = { slotAt: utc(2026, 12, 19, 9, 0), at: utc(2026, 12, 19, 9, 1) }
        const input = { zone: 'UTC', now, floorAt: FLOOR, last }
        expect(dueSlot({ ...input, trigger: daily(18, 0) })).toEqual({ kind: 'idle', nextAt: utc(2026, 12, 19, 18, 0) })
        expect(dueSlot({ ...input, trigger: trigger(9, 0, { kind: 'weekly', days: [1] }) })).toEqual({ kind: 'idle', nextAt: utc(2026, 12, 21, 9, 0) })
    })
})

describe('monthly on a day a month may not have', () => {
    const monthly = (day: number) => trigger(9, 0, { kind: 'monthly', day })
    const keys = (day: number, from: number, to: number) => slotsWithin(monthly(day), 'UTC', from, to).map((slot) => slot.key.slice(0, 10))

    test.each<[number, string[]]>([
        [29, ['2027-12-29', '2028-01-29', '2028-02-29', '2028-03-29']],
        [30, ['2027-12-30', '2028-01-30', '2028-02-29', '2028-03-30']],
        [31, ['2027-12-31', '2028-01-31', '2028-02-29', '2028-03-31']],
    ])('T7 day %s takes the last day of a shorter month, over a year change and a leap year', (day, expected) => {
        expect(keys(day, utc(2027, 12, 1), utc(2028, 3, 31, 23, 59))).toEqual(expected)
        expect(keys(day, utc(2027, 2, 1), utc(2027, 2, 28, 23, 59))).toEqual(['2027-02-28'])
    })

    test('T7 on 31 January before the time the latest slot is 31 December, after it the next one is in February', () => {
        const before = utc(2028, 1, 31, 8, 0)
        expect(latestSlotAt(monthly(31), 'UTC', before)).toEqual({ key: '2027-12-31T09:00', at: utc(2027, 12, 31, 9, 0) })
        const after = { slotAt: utc(2028, 1, 31, 9, 0), at: utc(2028, 1, 31, 9, 1) }
        expect(dueSlot({ trigger: monthly(31), zone: 'UTC', now: utc(2028, 1, 31, 10, 0), floorAt: FLOOR, last: after }))
            .toEqual({ kind: 'idle', nextAt: utc(2028, 2, 29, 9, 0) })
    })
})

describe('an hourly run around the clock changes (T8)', () => {
    const MINUTES = 60_000
    test.each<[string, number, number, number, number]>([
        ['America/New_York', 3, 13, 15, 0],
        ['America/New_York', 3, 13, 15, 30],
        ['America/New_York', 11, 6, 8, 0],
        ['Europe/Berlin', 3, 27, 29, 0],
        ['Europe/Berlin', 10, 30, 32, 0],
    ])('T8 %s in month %s from day %s: stepping through gives the keys and instants slotsWithin lists', (zone, month, first, lastDay, minute) => {
        const hourly = trigger(0, minute, { kind: 'hours', every: 1 })
        const from = utc(2027, month, first)
        const to = utc(2027, month, lastDay)
        const listed = slotsWithin(hourly, zone, from, to)
        const due: Array<{ key: string, at: number }> = []
        let last: { slotAt: number, at: number } | null = null
        for (let now = from; now <= to; now += 5 * MINUTES) {
            const result = dueSlot({ trigger: hourly, zone, now, floorAt: from - 1, last })
            if (result.kind === 'due') {
                due.push({ key: result.slot, at: result.slotAt })
                last = { slotAt: result.slotAt, at: now }
                expect(latestSlotAt(hourly, zone, now)).toEqual({ key: result.slot, at: result.slotAt })
            }
        }
        expect(due).toEqual(listed)
        expect(new Set(listed.map((slot) => slot.key)).size).toBe(listed.length)
    })
})

describe('an hours repeat across midnight', () => {
    const fourHourly = trigger(8, 0, { kind: 'hours', every: 4 })
    const ran = (slotAt: number) => ({ slotAt, at: slotAt + 60_000 })

    test('after the last slot of the day the next one is the first slot of tomorrow', () => {
        expect(dueSlot({ trigger: fourHourly, zone: 'UTC', now: utc(2026, 12, 19, 21, 0), floorAt: FLOOR, last: ran(utc(2026, 12, 19, 20, 0)) }))
            .toEqual({ kind: 'idle', nextAt: utc(2026, 12, 20, 8, 0) })
    })

    test('before the first slot of the day the last slot of yesterday is due when it was missed', () => {
        expect(dueSlot({ trigger: fourHourly, zone: 'UTC', now: utc(2026, 12, 20, 7, 0), floorAt: FLOOR, last: ran(utc(2026, 12, 19, 16, 0)) }))
            .toEqual({ kind: 'due', slot: '2026-12-19T20:00', slotAt: utc(2026, 12, 19, 20, 0) })
    })
})

describe('readWallTrigger', () => {
    test('reads the shapes the run rule accepts and nothing else', () => {
        expect(readWallTrigger({ kind: 'wall', time: { h: 7, m: 5 }, repeat: { kind: 'weekly', days: [1, 3], extra: 1 }, more: 2 }))
            .toEqual({ kind: 'wall', time: { h: 7, m: 5 }, repeat: { kind: 'weekly', days: [1, 3] } })
        expect(readWallTrigger({ kind: 'wall', time: { h: 7, m: 5 }, repeat: { kind: 'daily' } })).not.toBeNull()
        expect(readWallTrigger({ kind: 'at', at: 1 })).toBeNull()
        expect(readWallTrigger({ kind: 'wall', time: { h: 'x', m: 5 }, repeat: { kind: 'daily' } })).toBeNull()
        expect(readWallTrigger({ kind: 'wall', time: { h: 7, m: 5 }, repeat: { kind: 'monthly' } })).toBeNull()
        expect(readWallTrigger(null)).toBeNull()
    })
})

/** T4-27: the wall clock of an instant in a zone, as the card's defaults read it. */
describe('wallFieldsAt', () => {
    test('both instants of the repeated fall-back hour in America/New_York read 01:30', () => {
        expect(wallFieldsAt(utc(2026, 11, 1, 5, 30), 'America/New_York')).toEqual({ date: '2026-11-01', h: 1, m: 30 })
        expect(wallFieldsAt(utc(2026, 11, 1, 6, 30), 'America/New_York')).toEqual({ date: '2026-11-01', h: 1, m: 30 })
    })

    test('a half-hour zone keeps its minutes', () => {
        expect(wallFieldsAt(utc(2026, 6, 1, 13, 0), 'Asia/Kathmandu')).toEqual({ date: '2026-06-01', h: 18, m: 45 })
        expect(wallFieldsAt(utc(2026, 6, 1, 13, 0), 'America/St_Johns')).toEqual({ date: '2026-06-01', h: 10, m: 30 })
    })

    test('a zone ahead of UTC can be on the next calendar day', () => {
        expect(wallFieldsAt(utc(2026, 6, 1, 13, 0), 'Pacific/Kiritimati')).toEqual({ date: '2026-06-02', h: 3, m: 0 })
        expect(wallFieldsAt(utc(2026, 6, 1, 13, 0), 'UTC')).toEqual({ date: '2026-06-01', h: 13, m: 0 })
    })

    test('midnight reads hour 0, never 24', () => {
        expect(wallFieldsAt(utc(2026, 6, 1, 0, 0), 'UTC')).toEqual({ date: '2026-06-01', h: 0, m: 0 })
    })

    test('a zone Intl does not know throws, as the due reads do', () => {
        expect(() => wallFieldsAt(utc(2026, 6, 1, 0, 0), 'Not/AZone')).toThrow()
    })
})
