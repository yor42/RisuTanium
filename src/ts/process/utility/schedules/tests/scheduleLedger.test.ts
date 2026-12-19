/**
 * T5: the pure ledger rules. The mutants "equality ignores the instance", "a malformed owner is another host", "an out-of-range
 * cap is not clamped", "a negative runs counter reads as a day" and "an in-flight claim reads as stranded" turn these red.
 */
import { describe, expect, test } from 'vitest'
import {
    capsOf, claimKey, classifyClaim, dayOf, localDayKey, ownersEqual, readOwner, readRunEntry, rollDay, type ScheduleOwner,
} from '../scheduleLedger'

const ME: ScheduleOwner = { host: 'desktop', incarnation: 'inc-1', instance: 'ins-1' }

describe('ownersEqual', () => {
    test('three equal strings are equal; any difference is not', () => {
        expect(ownersEqual(ME, { ...ME })).toBe(true)
        expect(ownersEqual(ME, { ...ME, instance: 'ins-2' })).toBe(false)
        expect(ownersEqual(ME, { ...ME, incarnation: 'inc-2' })).toBe(false)
        expect(ownersEqual(ME, { ...ME, host: 'page' })).toBe(false)
    })

    test('anything that is not a full owner is never equal, even to itself', () => {
        const broken = [undefined, null, 'x', 5, [], {}, { host: 'desktop' }, { ...ME, instance: 3 }, { ...ME, host: null }]
        for (const value of broken) {
            expect(ownersEqual(value, ME)).toBe(false)
            expect(ownersEqual(ME, value)).toBe(false)
            expect(ownersEqual(value, value)).toBe(false)
        }
    })

    test('readOwner copies the three members and drops the rest', () => {
        expect(readOwner({ ...ME, extra: 1 })).toEqual(ME)
        expect(readOwner({ ...ME, extra: 1 })).not.toHaveProperty('extra')
    })
})

describe('classifyClaim', () => {
    test('the five classes', () => {
        expect(classifyClaim(ME, ME, true)).toBe('own-live')
        expect(classifyClaim(ME, ME, false)).toBe('own-stranded')
        expect(classifyClaim({ ...ME, incarnation: 'inc-0' }, ME, true)).toBe('abandoned')
        expect(classifyClaim({ ...ME, incarnation: 'inc-0', instance: 'x' }, ME, false)).toBe('abandoned')
        expect(classifyClaim({ ...ME, instance: 'ins-2' }, ME, false)).toBe('pending-instance')
        expect(classifyClaim({ ...ME, host: 'page' }, ME, false)).toBe('other-host')
        expect(classifyClaim({ ...ME, host: 'page', incarnation: 'other' }, ME, false)).toBe('other-host')
    })

    test('a missing or malformed owner is abandoned', () => {
        for (const owner of [undefined, null, 'x', {}, { host: 'desktop' }, { ...ME, instance: 1 }]) {
            expect(classifyClaim(owner, ME, false)).toBe('abandoned')
            expect(classifyClaim(owner, ME, true)).toBe('abandoned')
        }
    })
})

describe('readRunEntry', () => {
    const entry = { slot: '2026-12-19T07:00', slotAt: 100, state: 'claimed', at: 101, owner: ME, attempts: 1 }

    test('a well-formed entry of any of the five states reads as a run', () => {
        for (const state of ['claimed', 'done', 'failed', 'skipped', 'missed']) {
            expect(readRunEntry({ ...entry, state }).kind).toBe('run')
        }
        const read = readRunEntry({ ...entry, reason: 'interrupted' })
        expect(read).toEqual({ kind: 'run', entry: { ...entry, reason: 'interrupted' } })
    })

    test('a missing or malformed owner reads as null, never as a failure of the entry', () => {
        expect(readRunEntry({ ...entry, owner: 'x' })).toMatchObject({ kind: 'run', entry: { owner: null } })
        expect(readRunEntry({ ...entry, owner: undefined })).toMatchObject({ kind: 'run', entry: { owner: null } })
    })

    test.each<[string, unknown]>([
        ['not an object', 'x'], ['null', null], ['an array', []],
        ['an unknown state', { ...entry, state: 'notified' }],
        ['a numeric slot', { ...entry, slot: 5 }],
        ['a missing slotAt', { ...entry, slotAt: undefined }],
        ['a non-finite slotAt', { ...entry, slotAt: Number.POSITIVE_INFINITY }],
        ['a string at', { ...entry, at: '1' }],
    ])('%s is opaque', (_name, value) => {
        expect(readRunEntry(value)).toEqual({ kind: 'opaque' })
    })

    test('it checks shape only: another action\'s missed entry reads as a run', () => {
        expect(readRunEntry({ slot: 's', slotAt: 1, state: 'missed', at: 2, rev: 'r' }).kind).toBe('run')
    })
})

describe('capsOf', () => {
    const defaults = { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 20 }

    test('absent or non-object caps read the defaults', () => {
        for (const raw of [undefined, null, 'x', [], 5]) {
            expect(capsOf(raw)).toEqual(defaults)
        }
        expect(capsOf({})).toEqual(defaults)
    })

    test('an absent or non-finite member reads its own default', () => {
        const caps = capsOf({ runsPerDay: '12', minutes: Number.NaN, replyTokens: null, tokensPerDay: Number.POSITIVE_INFINITY, maxSchedules: undefined })
        expect(caps).toEqual(defaults)
    })

    test('a finite value is floored and clamped to its range', () => {
        expect(capsOf({ runsPerDay: 12.9 }).runsPerDay).toBe(12)
        expect(capsOf({ runsPerDay: 0 }).runsPerDay).toBe(1)
        expect(capsOf({ runsPerDay: -5 }).runsPerDay).toBe(1)
        expect(capsOf({ runsPerDay: 500 }).runsPerDay).toBe(50)
        expect(capsOf({ replyTokens: 5 }).replyTokens).toBe(100)
        expect(capsOf({ replyTokens: 99999 }).replyTokens).toBe(8000)
        expect(capsOf({ minutes: 99 }).minutes).toBe(15)
        expect(capsOf({ tokensPerDay: 10 }).tokensPerDay).toBe(1000)
        expect(capsOf({ tokensPerDay: 1e12 }).tokensPerDay).toBe(2000000)
        expect(capsOf({ maxSchedules: 80 }).maxSchedules).toBe(50)
    })

    test('the prototype never supplies a cap', () => {
        expect(capsOf(Object.create({ runsPerDay: 3 })).runsPerDay).toBe(10)
    })
})

describe('dayOf', () => {
    const day = { date: '2026-12-19', runs: 2, tokens: 300 }

    test('absent is absent and a well-formed day reads as itself', () => {
        expect(dayOf(undefined)).toEqual({ kind: 'absent' })
        expect(dayOf({ ...day, extra: 1 })).toEqual({ kind: 'day', day })
        expect(dayOf({ ...day, tokens: 0.5 })).toMatchObject({ kind: 'day' })
    })

    test.each<[string, unknown]>([
        ['null', null], ['an array', []], ['a string', 'x'], ['a number', 3],
        ['a missing date', { runs: 1, tokens: 1 }],
        ['a loose date', { ...day, date: '2026-1-5' }],
        ['a numeric date', { ...day, date: 20261219 }],
        ['a string runs', { ...day, runs: '2' }],
        ['a negative runs', { ...day, runs: -40 }],
        ['a fractional runs', { ...day, runs: 1.5 }],
        ['an infinite runs', { ...day, runs: Number.POSITIVE_INFINITY }],
        ['a string tokens', { ...day, tokens: '3' }],
        ['a negative tokens', { ...day, tokens: -1 }],
        ['a non-finite tokens', { ...day, tokens: Number.NaN }],
        ['a tokens member that parses to Infinity', JSON.parse('{"date":"2026-12-19","runs":1,"tokens":1e400}') as unknown],
    ])('%s is unreadable', (_name, raw) => {
        expect(dayOf(raw)).toEqual({ kind: 'unreadable' })
    })
})

describe('localDayKey, rollDay and claimKey', () => {
    test('the key is the device-local calendar day, zero padded', () => {
        const now = new Date(2026, 0, 5, 23, 59).getTime()
        expect(localDayKey(now)).toBe('2026-01-05')
        expect(localDayKey(new Date(2026, 11, 31, 0, 0).getTime())).toBe('2026-12-31')
    })

    test('a day of another date rolls to zeros; the same date keeps its counters', () => {
        const read = dayOf({ date: '2026-12-18', runs: 4, tokens: 9 })
        expect(rollDay(read, '2026-12-19')).toEqual({ date: '2026-12-19', runs: 0, tokens: 0 })
        expect(rollDay(read, '2026-12-18')).toEqual({ date: '2026-12-18', runs: 4, tokens: 9 })
        expect(rollDay({ kind: 'absent' }, '2026-12-19')).toEqual({ date: '2026-12-19', runs: 0, tokens: 0 })
    })

    test('the key separates id, slot and instant, so one local time read twice stays two keys', () => {
        expect(claimKey('a', '2026-11-01T01:30', 10)).not.toBe(claimKey('a', '2026-11-01T01:30', 3610))
        expect(claimKey('a|b', 'c', 1)).not.toBe(claimKey('a', 'b|c', 1))
    })
})
