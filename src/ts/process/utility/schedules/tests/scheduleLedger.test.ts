/**
 * T5: the pure ledger rules. The mutants "equality ignores the instance", "a malformed owner is another host", "an out-of-range
 * cap is not clamped", "a negative runs counter reads as a day" and "an in-flight claim reads as stranded" turn these red.
 */
import { describe, expect, test } from 'vitest'
import {
    BY_YOU_REASON, RUN_NOW_SKIP_REASONS, capLeft, capMinutesMs, capReached, cappedReplyTokens, capsOf, stricterCap, tooLate, CAP_RANGES, claimKey, classifyClaim, dayOf, isDoneByYou, isRunNowOutcome, localDayKey, ownersEqual, readOwner,
    readRunEntry, rollDay, type ScheduleOwner, type ScheduleRunEntry, type ScheduleRunState,
} from '../scheduleLedger'
import { SCHEDULE_GRACE_MS } from '../scheduleGrace'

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
    const defaults = { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 20, lateMinutes: 15 }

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

    test('a finite value is floored and at least the smallest one; there is no largest one, and only exactly 0 is no limit', () => {
        expect(capsOf({ runsPerDay: 12.9 }).runsPerDay).toBe(12)
        expect(capsOf({ runsPerDay: 0 }).runsPerDay).toBe(0)
        expect(capsOf({ runsPerDay: 0.9 }).runsPerDay).toBe(1)
        expect(capsOf({ runsPerDay: -5 }).runsPerDay).toBe(1)
        expect(capsOf({ runsPerDay: 500 }).runsPerDay).toBe(500)
        expect(capsOf({ replyTokens: 5 }).replyTokens).toBe(100)
        expect(capsOf({ replyTokens: 99999 }).replyTokens).toBe(99999)
        expect(capsOf({ minutes: 99 }).minutes).toBe(99)
        expect(capsOf({ tokensPerDay: 10 }).tokensPerDay).toBe(1000)
        expect(capsOf({ tokensPerDay: 1e12 }).tokensPerDay).toBe(1e12)
        expect(capsOf({ tokensPerDay: 1e300 }).tokensPerDay).toBe(Number.MAX_SAFE_INTEGER)
        expect(capsOf({ maxSchedules: 80 }).maxSchedules).toBe(80)
    })

    test('the late start: 15 minutes until it is changed, its edge inclusive, and 0 is never too late', () => {
        expect(CAP_RANGES.lateMinutes.fallback * 60_000).toBe(SCHEDULE_GRACE_MS)
        expect([tooLate(1000, 1000 + 15 * 60_000, 15), tooLate(1000, 1001 + 15 * 60_000, 15)]).toEqual([false, true])
        expect([tooLate(1000, 9e15, 0), tooLate(1000, 9e15, Number.MAX_SAFE_INTEGER)]).toEqual([false, false])
    })

    test('a limit that is off is never reached, leaves no count and never wins over a set one', () => {
        expect([capReached(1e15, 0), capReached(4, 5), capReached(5, 5)]).toEqual([false, false, true])
        expect([capLeft(7, 0), capLeft(7, 10)]).toEqual([null, 3])
        expect([stricterCap(0, 5), stricterCap(5, 0), stricterCap(0, 0), stricterCap(9, 5)]).toEqual([5, 5, 0, 5])
    })

    test('the reply length is the preset\'s within the limit, and is left open when neither sets one', () => {
        expect([cappedReplyTokens(300, 1000), cappedReplyTokens(3000, 1000), cappedReplyTokens(undefined, 1000)]).toEqual([300, 1000, 1000])
        expect([cappedReplyTokens(3000, 0), cappedReplyTokens(undefined, 0)]).toEqual([3000, undefined])
    })

    test('the time limit never passes what one timer takes: a longer wait would fire at once', () => {
        expect([capMinutesMs(5), capMinutesMs(0), capMinutesMs(Number.MAX_SAFE_INTEGER)]).toEqual([300_000, null, 2 ** 31 - 1])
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

/**
 * T1 (new: fails only because the API is absent): the Run now allowlist. The mutants "a skipped reason outside the list is
 * offered" and "`conversation` is offered" turn the table red.
 */
describe('the Run now allowlist and the by-you mark', () => {
    const OFFERED: [ScheduleRunState, string | undefined][] = [
        ['missed', undefined], ['missed', 'late'], ['missed', 'busy'],
        ['skipped', 'paused'], ['skipped', 'needs-confirmation'], ['skipped', 'preset'], ['skipped', 'cap-runs'], ['skipped', 'cap-tokens'],
        ['skipped', 'prompt-too-long'], ['skipped', 'runner-plugin-model'],
    ]
    const REFUSED: [ScheduleRunState, string | undefined][] = [
        ['skipped', 'conversation'], ['skipped', 'saving-stopped'], ['skipped', 'conversation-full'], ['skipped', 'conversation-cap'],
        ['skipped', 'assistant'], ['skipped', 'changed'], ['skipped', undefined], ['skipped', ''],
        ['failed', 'interrupted'], ['failed', undefined], ['done', undefined], ['done', BY_YOU_REASON], ['claimed', undefined],
    ]

    test.each(OFFERED)('%s %s is offered', (state, reason) => {
        expect(isRunNowOutcome(state, reason)).toBe(true)
    })

    test.each(REFUSED)('%s %s is not offered', (state, reason) => {
        expect(isRunNowOutcome(state, reason)).toBe(false)
    })

    test('the list is the seven reasons of the ruling', () => {
        expect([...RUN_NOW_SKIP_REASONS].sort()).toEqual(['cap-runs', 'cap-tokens', 'needs-confirmation', 'paused', 'preset', 'prompt-too-long', 'runner-plugin-model'])
    })

    test('only a done entry with the by-you reason is done by you', () => {
        const base: ScheduleRunEntry = { slot: 's', slotAt: 1, state: 'done', reason: BY_YOU_REASON, at: 2, owner: null }
        expect(isDoneByYou(base)).toBe(true)
        expect(isDoneByYou({ ...base, reason: undefined })).toBe(false)
        expect(isDoneByYou({ ...base, state: 'failed' })).toBe(false)
        expect(isDoneByYou({ ...base, state: 'missed' })).toBe(false)
        expect(isDoneByYou(null)).toBe(false)
    })
})
