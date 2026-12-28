/**
 * The slot window of a prepared entry: `slotsWithin` over injected zone and bounds, and the local-day helpers it rests on.
 * The mutants "the lower bound is exclusive", "the upper bound is exclusive", "a once slot ignores the bounds" and "slots are
 * not sorted by instant" turn these red.
 */
import { describe, expect, test } from 'vitest'
import { dayHours, endOfLocalDay, slotsWithin, startOfLocalDay, startOfNextLocalDay, type WallRepeat, type WallTrigger } from '../scheduleDue'

const utc = (y: number, mo: number, d: number, h = 0, mi = 0) => Date.UTC(y, mo - 1, d, h, mi)
const trigger = (h: number, m: number, repeat: WallRepeat): WallTrigger => ({ kind: 'wall', time: { h, m }, repeat })
const DAY = 24 * 60 * 60 * 1000

describe('slotsWithin', () => {
    test('a daily trigger lists every slot from the lower bound to the upper bound, earliest first', () => {
        const slots = slotsWithin(trigger(7, 0, { kind: 'daily' }), 'UTC', utc(2026, 12, 19, 6, 0), utc(2026, 12, 21, 23, 59))
        expect(slots.map((slot) => slot.key)).toEqual(['2026-12-19T07:00', '2026-12-20T07:00', '2026-12-21T07:00'])
        expect(slots.map((slot) => slot.at)).toEqual([utc(2026, 12, 19, 7), utc(2026, 12, 20, 7), utc(2026, 12, 21, 7)])
    })

    test('the lower bound is inclusive and the upper bound is inclusive', () => {
        const at = utc(2026, 12, 19, 7, 0)
        expect(slotsWithin(trigger(7, 0, { kind: 'daily' }), 'UTC', at, at).map((slot) => slot.at)).toEqual([at])
        expect(slotsWithin(trigger(7, 0, { kind: 'daily' }), 'UTC', at + 1, at + DAY - 1)).toEqual([])
    })

    test('a slot resolved at t is excluded by passing t + 1 as the lower bound', () => {
        const resolved = utc(2026, 12, 19, 7, 0)
        const slots = slotsWithin(trigger(7, 0, { kind: 'daily' }), 'UTC', resolved + 1, resolved + 2 * DAY)
        expect(slots.map((slot) => slot.key)).toEqual(['2026-12-20T07:00', '2026-12-21T07:00'])
    })

    test('weekdays skip the weekend (2026-12-19 and 2026-12-20 are the weekend)', () => {
        const slots = slotsWithin(trigger(9, 30, { kind: 'weekdays' }), 'UTC', utc(2026, 12, 18, 0), utc(2026, 12, 22, 23, 59))
        expect(slots.map((slot) => slot.key)).toEqual(['2026-12-18T09:30', '2026-12-21T09:30', '2026-12-22T09:30'])
    })

    test('weekly takes the named days only', () => {
        const slots = slotsWithin(trigger(9, 30, { kind: 'weekly', days: [0] }), 'UTC', utc(2026, 12, 14, 0), utc(2026, 12, 28, 23, 59))
        expect(slots.map((slot) => slot.key)).toEqual(['2026-12-20T09:30', '2026-12-27T09:30'])
    })

    test('a once trigger lists its date inside the bounds and nothing outside them', () => {
        const once = trigger(7, 0, { kind: 'once', date: '2026-12-19' })
        expect(slotsWithin(once, 'UTC', utc(2026, 12, 19, 0), utc(2026, 12, 19, 23, 59)).map((slot) => slot.key)).toEqual(['2026-12-19T07:00'])
        expect(slotsWithin(once, 'UTC', utc(2026, 12, 19, 7, 1), utc(2026, 12, 30))).toEqual([])
        expect(slotsWithin(once, 'UTC', utc(2026, 12, 1), utc(2026, 12, 19, 6, 59))).toEqual([])
    })

    test('an empty or inverted window lists nothing', () => {
        expect(slotsWithin(trigger(7, 0, { kind: 'daily' }), 'UTC', utc(2026, 12, 19, 8), utc(2026, 12, 19, 7))).toEqual([])
    })

    test('a spring-forward gap time is the first instant after the gap and still ascends', () => {
        // 2026-03-08 02:30 does not exist in America/New_York; the slot is 03:00 EDT = 07:00 UTC.
        const slots = slotsWithin(trigger(2, 30, { kind: 'daily' }), 'America/New_York', utc(2026, 3, 7, 0), utc(2026, 3, 9, 23, 59))
        expect(slots.map((slot) => slot.key)).toEqual(['2026-03-07T02:30', '2026-03-08T02:30', '2026-03-09T02:30'])
        expect(slots[1].at).toBe(utc(2026, 3, 8, 7, 0))
        expect(slots[0].at).toBeLessThan(slots[1].at)
        expect(slots[1].at).toBeLessThan(slots[2].at)
    })

    test('a fall-back overlap time is its first instance', () => {
        // 2026-11-01 01:30 occurs twice in America/New_York; the first is 01:30 EDT = 05:30 UTC.
        const slots = slotsWithin(trigger(1, 30, { kind: 'daily' }), 'America/New_York', utc(2026, 11, 1, 0), utc(2026, 11, 1, 12))
        expect(slots.map((slot) => slot.at)).toEqual([utc(2026, 11, 1, 5, 30)])
    })

    test('an invalid zone throws, which the preparer maps to a typed refusal', () => {
        expect(() => slotsWithin(trigger(7, 0, { kind: 'daily' }), 'Not/AZone', 0, DAY)).toThrow(RangeError)
    })
})

describe('local day helpers', () => {
    test('start, next start and end bracket the local day of an instant', () => {
        const now = utc(2026, 12, 19, 15, 30)
        expect(startOfLocalDay(now, 'UTC')).toBe(utc(2026, 12, 19))
        expect(startOfNextLocalDay(now, 'UTC')).toBe(utc(2026, 12, 20))
        expect(endOfLocalDay(now, 'UTC')).toBe(utc(2026, 12, 20) - 1)
    })

    test('a zone ahead of UTC puts a late UTC instant on the next local day', () => {
        const now = utc(2026, 12, 19, 20, 0)
        // Asia/Tokyo is UTC+9: 05:00 on the 20th.
        expect(startOfLocalDay(now, 'Asia/Tokyo')).toBe(utc(2026, 12, 19, 15, 0))
        expect(startOfNextLocalDay(now, 'Asia/Tokyo')).toBe(utc(2026, 12, 20, 15, 0))
    })

    test('a day with a spring-forward gap is 23 hours long', () => {
        const now = utc(2026, 3, 8, 12, 0)
        expect(startOfNextLocalDay(now, 'America/New_York') - startOfLocalDay(now, 'America/New_York')).toBe(23 * 60 * 60 * 1000)
    })
})

describe('several times a day (T6)', () => {
    test('T6 an hours repeat lists every step of each day and starts again at its time the next day', () => {
        const slots = slotsWithin(trigger(8, 0, { kind: 'hours', every: 4 }), 'UTC', utc(2026, 12, 19, 0), utc(2026, 12, 20, 23, 59))
        expect(slots.map((slot) => slot.key)).toEqual([
            '2026-12-19T08:00', '2026-12-19T12:00', '2026-12-19T16:00', '2026-12-19T20:00',
            '2026-12-20T08:00', '2026-12-20T12:00', '2026-12-20T16:00', '2026-12-20T20:00',
        ])
    })

    test('T6 the hours of one day never go past midnight and begin at the start', () => {
        expect(dayHours(0, { kind: 'hours', every: 1 })).toEqual(Array.from({ length: 24 }, (_, hour) => hour))
        expect(dayHours(8, { kind: 'hours', every: 4 })).toEqual([8, 12, 16, 20])
        expect(dayHours(23, { kind: 'hours', every: 2 })).toEqual([23])
        expect(dayHours(7, { kind: 'daily' })).toEqual([7])
        expect(dayHours(7, { kind: 'monthly', day: 3 })).toEqual([7])
    })
})
