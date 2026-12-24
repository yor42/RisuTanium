/**
 * T5: the due calculator over injected `now` and `zone`. The mutants "slots compared by key", "no clock-changed result", "the
 * floor is inclusive", "the floor ignores the last slot", "a gap time is dropped", "an overlap takes its second instance" and
 * "the earliest missed slot runs instead of the latest" turn these red.
 */
import { describe, expect, test } from 'vitest'
import { CLOCK_SKEW_MS, dueSlot, readWallTrigger, wallFieldsAt, type WallRepeat, type WallTrigger } from '../scheduleDue'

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
