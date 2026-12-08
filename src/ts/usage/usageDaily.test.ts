import { afterEach, describe, expect, test } from 'vitest'
import {
    DAILY_KEY_CAP, DAILY_PURPOSE_MODE, dailyModeOf, localDay, readDailyTokens, recordDailyUsage, withoutOldDailyUsage,
    type DailyMode,
} from './usageDaily'
import { localMonth, recordUsage } from './usageLedger'
import type { UsageEntry } from './usageTypes'

/**
 * The daily usage family `u2|<YYYY-MM-DD local>|<purpose>|<counter>` kept in `db.statics`: its writer, own prune and
 * pure reader. Every test here exercises a new module, so each is a new-behaviour test with no pre-change base; the
 * rows labelled (G-...) are guards for rules the module introduces and each is backed by a scratch mutant of that rule.
 * Fixtures are written by the real producers (`recordDailyUsage`, `recordUsage`); hand-built keys appear only for
 * shapes no producer writes (unknown versions, longer keys, corrupted values).
 */

const NOW = new Date(2026, 5, 15, 12, 0, 0)

const TYPED_PURPOSES = ['chat', 'utility', 'hybrid', 'plugin', 'model', 'submodel', 'memory', 'emotion', 'otherAx', 'translate'] as const

const ZERO = { requests: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, estimatedInput: 0, estimatedOutput: 0, tokens: 0 }

function reportedEntry(purpose: string = 'chat', modelKey = 'gpt-test', usage = { input: 10, output: 5, cacheRead: 2, cacheWrite: 1 }): UsageEntry {
    return { modelKey, purpose: purpose as UsageEntry['purpose'], reported: usage, estimated: null }
}

function estimatedEntry(purpose: string, input: number, output: number): UsageEntry {
    return { modelKey: 'gpt-test', purpose: purpose as UsageEntry['purpose'], reported: null, estimated: { input, output } }
}

/** Only the request count: one `n` key and nothing else. */
function bareEntry(purpose: string): UsageEntry {
    return { modelKey: 'gpt-test', purpose: purpose as UsageEntry['purpose'], reported: null, estimated: null }
}

function dailyLedger(...records: [UsageEntry, Date][]): Record<string, unknown> {
    const statics: Record<string, unknown> = { messages: 0, imports: 0 }
    for (const [item, when] of records) {
        recordDailyUsage(statics, item, when)
    }
    return statics
}

const keysOf = (statics: object, prefix: string): string[] => Object.keys(statics).filter((key) => key.startsWith(prefix))

describe('localDay (G-DAY)', () => {
    const originalZone = process.env.TZ

    afterEach(() => {
        if (originalZone === undefined) {
            delete process.env.TZ
        } else {
            process.env.TZ = originalZone
        }
    })

    test('the day is the local calendar date, zero padded', () => {
        expect(localDay(new Date(2026, 5, 5, 0, 0))).toBe('2026-06-05')
        expect(localDay(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31')
        expect(localDay(new Date(2027, 0, 1, 0, 0))).toBe('2027-01-01')
    })

    test('Seoul just after local midnight is the local day, not the UTC day', () => {
        process.env.TZ = 'Asia/Seoul'
        const when = new Date('2026-06-14T15:30:00Z')
        expect(when.getTimezoneOffset()).toBe(-540)
        expect(when.toISOString().slice(0, 10)).toBe('2026-06-14')

        expect(localDay(when)).toBe('2026-06-15')
        const statics = dailyLedger([reportedEntry(), when])
        expect(statics['u2|2026-06-15|chat|n']).toBe(1)
        expect(keysOf(statics, 'u2|2026-06-14|')).toEqual([])
    })

    test('a 23-hour DST day in New York is one key set', () => {
        process.env.TZ = 'America/New_York'
        const early = new Date(2026, 2, 8, 0, 30)
        const late = new Date(2026, 2, 8, 23, 30)
        expect(early.getTimezoneOffset()).toBe(300)
        expect(late.getTimezoneOffset()).toBe(240)

        const statics = dailyLedger([reportedEntry(), early], [reportedEntry(), late])
        expect(keysOf(statics, 'u2|').every((key) => key.startsWith('u2|2026-03-08|'))).toBe(true)
        expect(statics['u2|2026-03-08|chat|n']).toBe(2)
    })

    test('a 25-hour DST day in New York is one key set', () => {
        process.env.TZ = 'America/New_York'
        const early = new Date(2026, 10, 1, 0, 30)
        const late = new Date(2026, 10, 1, 23, 30)
        expect(early.getTimezoneOffset()).toBe(240)
        expect(late.getTimezoneOffset()).toBe(300)

        const statics = dailyLedger([reportedEntry(), early], [reportedEntry(), late])
        expect(statics['u2|2026-11-01|chat|n']).toBe(2)
        expect(keysOf(statics, 'u2|').every((key) => key.startsWith('u2|2026-11-01|'))).toBe(true)
    })

    test('the day key month equals the u1 month across month and year ends', () => {
        process.env.TZ = 'Asia/Seoul'
        for (const when of [new Date(2026, 5, 30, 23, 59), new Date(2026, 6, 1, 0, 0), new Date(2026, 11, 31, 23, 59), new Date(2027, 0, 1, 0, 0)]) {
            const statics: Record<string, unknown> = {}
            recordUsage(statics, reportedEntry(), when)
            recordDailyUsage(statics, reportedEntry(), when)
            const u1Month = localMonth(when)
            expect(keysOf(statics, 'u1|').every((key) => key.startsWith(`u1|${u1Month}|`))).toBe(true)
            expect(keysOf(statics, 'u2|').every((key) => key.startsWith(`u2|${u1Month}-`))).toBe(true)
            expect(localDay(when).slice(0, 7)).toBe(u1Month)
        }
    })
})

describe('recordDailyUsage keys and values', () => {
    test('one reported attempt writes exactly the day key set; zero counters are not written and the model is not in a key', () => {
        const statics: Record<string, unknown> = { messages: 7, imports: 2 }
        recordDailyUsage(statics, reportedEntry('chat', 'gpt-test', { input: 10, output: 20, cacheRead: 0, cacheWrite: 0 }), NOW)
        expect(statics).toEqual({
            messages: 7,
            imports: 2,
            'u2|2026-06-15|chat|n': 1,
            'u2|2026-06-15|chat|i': 10,
            'u2|2026-06-15|chat|o': 20,
        })
    })

    test('an estimated attempt writes ei and eo and never i and o', () => {
        const statics: Record<string, unknown> = {}
        recordDailyUsage(statics, estimatedEntry('utility', 4, 9), NOW)
        expect(statics).toEqual({ 'u2|2026-06-15|utility|n': 1, 'u2|2026-06-15|utility|ei': 4, 'u2|2026-06-15|utility|eo': 9 })
    })

    test('different models on one day share the keys and add', () => {
        const statics: Record<string, unknown> = {}
        recordDailyUsage(statics, reportedEntry('chat', 'model-a'), NOW)
        recordDailyUsage(statics, reportedEntry('chat', 'model-b'), NOW)
        expect(statics['u2|2026-06-15|chat|n']).toBe(2)
        expect(statics['u2|2026-06-15|chat|i']).toBe(20)
        expect(keysOf(statics, 'u2|')).toHaveLength(5)
    })

    test('counters are rounded to whole numbers and a zero, negative or non-finite amount is not written', () => {
        const statics: Record<string, unknown> = {}
        recordDailyUsage(statics, reportedEntry('chat', 'm', { input: 10.6, output: 0, cacheRead: -3, cacheWrite: Number.NaN }), NOW)
        expect(statics).toEqual({ 'u2|2026-06-15|chat|n': 1, 'u2|2026-06-15|chat|i': 11 })
        for (const value of Object.values(statics)) {
            expect(Number.isInteger(value)).toBe(true)
        }
    })

    test('the day family matches the u1 counters for the same attempts', () => {
        const statics: Record<string, unknown> = {}
        for (const when of [new Date(2026, 5, 3), new Date(2026, 5, 15), new Date(2026, 5, 15)]) {
            recordUsage(statics, reportedEntry(), when)
            recordDailyUsage(statics, reportedEntry(), when)
        }
        for (const counter of ['n', 'i', 'o', 'cr', 'cw']) {
            const u1 = keysOf(statics, 'u1|').filter((key) => key.split('|')[3] === counter).reduce((sum, key) => sum + Number(statics[key]), 0)
            const u2 = keysOf(statics, 'u2|').filter((key) => key.split('|')[3] === counter).reduce((sum, key) => sum + Number(statics[key]), 0)
            expect(u2, counter).toBe(u1)
        }
    })

    test('a non-object statics is a no-op and messages and imports are never touched', () => {
        for (const odd of [null, undefined, [1], 'x', 5]) {
            expect(() => recordDailyUsage(odd, reportedEntry(), NOW)).not.toThrow()
        }
        const statics: Record<string, unknown> = { messages: 7, imports: 2 }
        recordDailyUsage(statics, reportedEntry(), NOW)
        expect(statics.messages).toBe(7)
        expect(statics.imports).toBe(2)
    })

    test('every value written is a finite non-negative number', () => {
        const statics: Record<string, unknown> = {}
        for (const purpose of TYPED_PURPOSES) {
            recordDailyUsage(statics, reportedEntry(purpose), NOW)
            recordDailyUsage(statics, estimatedEntry(purpose, 3, 4), NOW)
        }
        for (const key of keysOf(statics, 'u2|')) {
            const value = statics[key]
            expect(typeof value === 'number' && Number.isFinite(value) && value >= 0, key).toBe(true)
        }
    })
})

describe('the purpose clamp (G-CLAMP)', () => {
    test('a purpose outside the closed set, including names an object inherits, is written as unknown', () => {
        for (const stray of ['bogus', 'toString', 'constructor', '__proto__', 'hasOwnProperty']) {
            const statics: Record<string, unknown> = {}
            recordDailyUsage(statics, reportedEntry(stray), NOW)
            expect(keysOf(statics, 'u2|').sort(), stray).toEqual([
                'u2|2026-06-15|unknown|cr', 'u2|2026-06-15|unknown|cw', 'u2|2026-06-15|unknown|i', 'u2|2026-06-15|unknown|n', 'u2|2026-06-15|unknown|o',
            ])
            expect(statics['u2|2026-06-15|unknown|n'], stray).toBe(1)
        }
    })

    test('each of the 10 typed codes is written verbatim', () => {
        for (const purpose of TYPED_PURPOSES) {
            const statics: Record<string, unknown> = {}
            recordDailyUsage(statics, reportedEntry(purpose), NOW)
            expect(statics[`u2|2026-06-15|${purpose}|n`], purpose).toBe(1)
            expect(keysOf(statics, 'u2|').every((key) => key.startsWith(`u2|2026-06-15|${purpose}|`)), purpose).toBe(true)
        }
    })

    test('a stray purpose and the reserved unknown share one key', () => {
        const statics: Record<string, unknown> = {}
        recordDailyUsage(statics, reportedEntry('bogus'), NOW)
        recordDailyUsage(statics, reportedEntry('unknown'), NOW)
        expect(statics['u2|2026-06-15|unknown|n']).toBe(2)
    })
})

describe('the purpose to mode map (G-MODE)', () => {
    test('the 10 typed codes and unknown map to rp, hybrid, utility or other', () => {
        const expected: Record<string, DailyMode> = {
            chat: 'rp', memory: 'rp', emotion: 'rp', submodel: 'rp',
            hybrid: 'hybrid',
            utility: 'utility',
            plugin: 'other', model: 'other', otherAx: 'other', translate: 'other', unknown: 'other',
        }
        for (const [purpose, mode] of Object.entries(expected)) {
            expect(dailyModeOf(purpose), purpose).toBe(mode)
        }
    })

    test('a code this build does not know, and a name an object inherits, is other', () => {
        for (const stray of ['iris', 'bogus', 'toString', 'constructor', '__proto__', '']) {
            expect(dailyModeOf(stray), stray).toBe('other')
        }
    })

    test('the closed set holds exactly the typed codes', () => {
        for (const purpose of TYPED_PURPOSES) {
            expect(Object.hasOwn(DAILY_PURPOSE_MODE, purpose), purpose).toBe(true)
        }
    })
})

describe('the key cap and overflow (G-CAP)', () => {
    function membersOf(count: number, shape: (index: number) => string): Record<string, unknown> {
        const statics: Record<string, unknown> = { messages: 1, imports: 1 }
        for (let i = 0; i < count; i++) {
            statics[shape(i)] = 1
        }
        return statics
    }

    const tagged = (i: number): string => `u2|2026-01-01|chat|n|dim=${i}`
    const garbage = (i: number): string => `u2|2026-01-01|${i}`
    const readable = (i: number): string => `u2|2026-01-${String((i % 28) + 1).padStart(2, '0')}|p${i}|n`

    test('the cap is a whole number of keys', () => {
        expect(Number.isInteger(DAILY_KEY_CAP)).toBe(true)
        expect(DAILY_KEY_CAP).toBe(30000)
    })

    test('one below the cap a new key is created; the next new key goes to overflow', () => {
        const statics = membersOf(DAILY_KEY_CAP - 1, tagged)
        recordDailyUsage(statics, bareEntry('chat'), NOW)
        expect(statics['u2|2026-06-15|chat|n']).toBe(1)
        expect(keysOf(statics, 'u2|ovf|')).toEqual([])

        recordDailyUsage(statics, bareEntry('utility'), NOW)
        expect(statics['u2|2026-06-15|utility|n']).toBeUndefined()
        expect(statics['u2|ovf|utility|n']).toBe(1)
    })

    test.each([
        ['tagged five-segment members', tagged],
        ['members with an unreadable shape', garbage],
        ['readable members of unknown purposes', readable],
    ])('at the cap (%s) the increment goes to overflow and no day key is created', (_name, shape) => {
        const statics = membersOf(DAILY_KEY_CAP, shape)
        recordDailyUsage(statics, reportedEntry('chat', 'm', { input: 10, output: 0, cacheRead: 0, cacheWrite: 0 }), NOW)
        expect(statics['u2|2026-06-15|chat|n']).toBeUndefined()
        expect(statics['u2|2026-06-15|chat|i']).toBeUndefined()
        expect(statics['u2|ovf|chat|n']).toBe(1)
        expect(statics['u2|ovf|chat|i']).toBe(10)
        recordDailyUsage(statics, reportedEntry('chat', 'm', { input: 10, output: 0, cacheRead: 0, cacheWrite: 0 }), NOW)
        expect(statics['u2|ovf|chat|n']).toBe(2)
        expect(statics['u2|ovf|chat|i']).toBe(20)
    })

    test('at the cap an existing key still increments', () => {
        const statics = membersOf(DAILY_KEY_CAP - 1, tagged)
        recordDailyUsage(statics, bareEntry('chat'), NOW)
        expect(Object.keys(statics).filter((key) => key.startsWith('u2|') && !key.startsWith('u2|ovf|'))).toHaveLength(DAILY_KEY_CAP)
        recordDailyUsage(statics, bareEntry('chat'), NOW)
        recordDailyUsage(statics, bareEntry('chat'), NOW)
        expect(statics['u2|2026-06-15|chat|n']).toBe(3)
        expect(keysOf(statics, 'u2|ovf|')).toEqual([])
    })

    test('overflow keys, other versions and u1 keys are outside the cap', () => {
        const statics = membersOf(DAILY_KEY_CAP - 1, tagged)
        statics['u2|ovf|chat|i'] = 5
        statics['u2|ovf|plugin|n'] = 2
        for (let i = 0; i < DAILY_KEY_CAP; i++) {
            statics[`u3|2026-01-01|chat|n|${i}`] = 1
            statics[`u1|2025-01|chat|n|m${i}`] = 1
        }
        recordDailyUsage(statics, bareEntry('chat'), NOW)
        expect(statics['u2|2026-06-15|chat|n']).toBe(1)
        expect(statics['u2|ovf|chat|i']).toBe(5)
    })

    test('an existing value that is not a finite non-negative number is kept and its increment goes to overflow', () => {
        for (const odd of ['x', -4, Number.POSITIVE_INFINITY, Number.NaN, null, [1], {}]) {
            const statics: Record<string, unknown> = { 'u2|2026-06-15|chat|n': odd }
            recordDailyUsage(statics, bareEntry('chat'), NOW)
            expect(statics['u2|2026-06-15|chat|n']).toBe(odd)
            expect(statics['u2|ovf|chat|n'], String(odd)).toBe(1)
        }
    })

    test('an overflow key that holds a non-number drops the increment and is not overwritten', () => {
        const statics: Record<string, unknown> = { 'u2|2026-06-15|chat|n': 'x', 'u2|ovf|chat|n': 'oops', 'u2|ovf|chat|i': 4 }
        recordDailyUsage(statics, reportedEntry('chat', 'm', { input: 10, output: 0, cacheRead: 0, cacheWrite: 0 }), NOW)
        expect(statics['u2|ovf|chat|n']).toBe('oops')
        expect(statics['u2|ovf|chat|i']).toBe(4)
        expect(statics['u2|2026-06-15|chat|i']).toBe(10)
    })
})

describe('readDailyTokens (G-READ)', () => {
    const range = { from: '2026-06-01', to: '2026-06-30' }

    test('totals sum the counters; tokens is i + o + cr + cw + ei + eo and requests are not tokens', () => {
        const statics = dailyLedger([reportedEntry('chat'), NOW], [estimatedEntry('utility', 4, 9), NOW])
        const { days } = readDailyTokens(statics, range)
        expect(days.map((day) => day.day)).toEqual(['2026-06-15'])
        expect(days[0].total).toEqual({ requests: 2, input: 10, output: 5, cacheRead: 2, cacheWrite: 1, estimatedInput: 4, estimatedOutput: 9, tokens: 31 })
        expect(days[0].byMode.rp).toEqual({ requests: 1, input: 10, output: 5, cacheRead: 2, cacheWrite: 1, estimatedInput: 0, estimatedOutput: 0, tokens: 18 })
        expect(days[0].byMode.utility).toEqual({ requests: 1, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, estimatedInput: 4, estimatedOutput: 9, tokens: 13 })
        expect(days[0].byMode.hybrid).toEqual(ZERO)
        expect(days[0].byMode.other).toEqual(ZERO)
        expect(days[0].byPurpose.chat.tokens).toBe(18)
        expect(days[0].byPurpose.utility.tokens).toBe(13)
    })

    test('each purpose lands in its mode and the total equals the sum of the modes and of the purposes', () => {
        const statics = dailyLedger(...TYPED_PURPOSES.map((purpose, index): [UsageEntry, Date] => [reportedEntry(purpose, 'm', { input: index + 1, output: 0, cacheRead: 0, cacheWrite: 0 }), NOW]))
        const { days } = readDailyTokens(statics, range)
        const [day] = days
        expect(day.byMode.rp.requests).toBe(4)
        expect(day.byMode.hybrid.requests).toBe(1)
        expect(day.byMode.utility.requests).toBe(1)
        expect(day.byMode.other.requests).toBe(4)
        expect(Object.keys(day.byPurpose).sort()).toEqual([...TYPED_PURPOSES].sort())
        for (const field of Object.keys(ZERO) as (keyof typeof ZERO)[]) {
            const byMode = Object.values(day.byMode).reduce((sum, totals) => sum + totals[field], 0)
            const byPurpose = Object.values(day.byPurpose).reduce((sum, totals) => sum + totals[field], 0)
            expect(byMode, field).toBe(day.total[field])
            expect(byPurpose, field).toBe(day.total[field])
        }
        expect(day.total.input).toBe(55)
    })

    test('E1: an unknown purpose adds once, to other and to the total', () => {
        const statics = dailyLedger([reportedEntry('chat'), NOW])
        statics['u2|2026-06-15|iris|n'] = 1
        statics['u2|2026-06-15|iris|i'] = 7
        const [day] = readDailyTokens(statics, range).days
        expect(day.total.requests).toBe(2)
        expect(day.total.input).toBe(17)
        expect(day.byMode.other.requests).toBe(1)
        expect(day.byMode.other.input).toBe(7)
        expect(day.byPurpose.iris.input).toBe(7)
        expect(day.byMode.rp.requests).toBe(1)
    })

    test('E2: a tagged breakdown key never changes the total, and a day holding only breakdown keys is not listed', () => {
        const statics = dailyLedger([reportedEntry('chat'), NOW])
        statics['u2|2026-06-15|chat|i|model=x'] = 99
        statics['u2|2026-06-15|chat|n|model=x'] = 50
        statics['u2|2026-06-16|chat|i|model=x'] = 50
        const { days } = readDailyTokens(statics, range)
        expect(days.map((day) => day.day)).toEqual(['2026-06-15'])
        expect(days[0].total.input).toBe(10)
        expect(days[0].total.requests).toBe(1)
        expect(days[0].byPurpose.chat.input).toBe(10)
    })

    test('E3: an unknown counter is read as nothing and is not in tokens', () => {
        const statics = dailyLedger([reportedEntry('chat'), NOW])
        statics['u2|2026-06-15|chat|zz'] = 100
        statics['u2|2026-06-16|chat|zz'] = 100
        const { days } = readDailyTokens(statics, range)
        expect(days.map((day) => day.day)).toEqual(['2026-06-15'])
        expect(days[0].total.tokens).toBe(18)
        expect(days[0].total.requests).toBe(1)
    })

    test('other u2 shapes and later versions are never read', () => {
        const statics: Record<string, unknown> = {
            'u2|2026-06|chat|n|x': 5,
            'u2|x': 4,
            'u2|2026-06-15': 3,
            'u3|2026-06-15|chat|n': 9,
            'u3|2026-06-15|chat|i': 9,
            'u1|2026-06|chat|n|m': 9,
            messages: 3,
        }
        const readout = readDailyTokens(statics, range)
        expect(readout.days).toEqual([])
        expect(readout.overflow.total).toEqual(ZERO)
    })

    test('the range includes both ends and leaves the days outside out', () => {
        const statics = dailyLedger(...[14, 15, 16, 17].map((day): [UsageEntry, Date] => [reportedEntry(), new Date(2026, 5, day)]))
        expect(readDailyTokens(statics, { from: '2026-06-15', to: '2026-06-16' }).days.map((day) => day.day)).toEqual(['2026-06-15', '2026-06-16'])
        expect(readDailyTokens(statics, { from: '2026-06-15', to: '2026-06-15' }).days.map((day) => day.day)).toEqual(['2026-06-15'])
        expect(readDailyTokens(statics, { from: '2026-06-17', to: '2026-06-30' }).days.map((day) => day.day)).toEqual(['2026-06-17'])
    })

    test('days are sparse and ascending whatever the key order', () => {
        const statics: Record<string, unknown> = {
            'u2|2026-06-20|chat|n': 1,
            'u2|2026-06-02|chat|n': 1,
            'u2|2026-06-11|chat|n': 1,
        }
        expect(readDailyTokens(statics, range).days.map((day) => day.day)).toEqual(['2026-06-02', '2026-06-11', '2026-06-20'])
    })

    test('an invalid day or a reversed range gives no days and still returns the overflow', () => {
        const statics = dailyLedger([reportedEntry(), NOW])
        statics['u2|ovf|chat|n'] = 3
        for (const bad of [
            { from: '2026-06-16', to: '2026-06-15' },
            { from: '2026-6-1', to: '2026-06-30' },
            { from: 'x', to: '2026-06-30' },
            { from: '2026-06-01', to: '2026-13-01' },
            { from: '', to: '' },
        ]) {
            const readout = readDailyTokens(statics, bad)
            expect(readout.days, JSON.stringify(bad)).toEqual([])
            expect(readout.overflow.total.requests, JSON.stringify(bad)).toBe(3)
        }
    })

    test('overflow is read by its exact shape only, with the same modes and totals', () => {
        const statics: Record<string, unknown> = {
            'u2|ovf|chat|n': 4,
            'u2|ovf|chat|i': 40,
            'u2|ovf|iris|n': 1,
            'u2|ovf|chat|n|dim=x': 9,
            'u2|ovf|chat|zz': 3,
            'u2|ovf|n': 6,
            'u1|ovf|n': 8,
        }
        const { overflow } = readDailyTokens(statics, range)
        expect(overflow.total).toEqual({ ...ZERO, requests: 5, input: 40, tokens: 40 })
        expect(overflow.byMode.rp).toEqual({ ...ZERO, requests: 4, input: 40, tokens: 40 })
        expect(overflow.byMode.other).toEqual({ ...ZERO, requests: 1 })
        expect(overflow.byPurpose.chat.requests).toBe(4)
        expect(overflow.byPurpose.iris.requests).toBe(1)
    })

    test('a value that is not a finite non-negative number is skipped and nothing is changed', () => {
        const statics: Record<string, unknown> = {
            'u2|2026-06-15|chat|n': 2,
            'u2|2026-06-15|chat|i': 'x',
            'u2|2026-06-15|chat|o': -1,
            'u2|2026-06-15|chat|cr': Number.POSITIVE_INFINITY,
            'u2|2026-06-15|chat|cw': Number.NaN,
            'u2|2026-06-15|chat|ei': null,
            'u2|2026-06-15|chat|eo': 7,
            'u2|ovf|chat|n': 'x',
        }
        const before = structuredClone(statics)
        const readout = readDailyTokens(statics, range)
        expect(readout.days[0].total).toEqual({ ...ZERO, requests: 2, estimatedOutput: 7, tokens: 7 })
        expect(readout.overflow.total).toEqual(ZERO)
        expect(statics).toEqual(before)
    })

    test('a non-object statics reads as empty', () => {
        for (const odd of [null, undefined, [1], 'x', 5]) {
            const readout = readDailyTokens(odd, range)
            expect(readout.days).toEqual([])
            expect(readout.overflow.total).toEqual(ZERO)
        }
    })
})

describe('withoutOldDailyUsage', () => {
    const base = (): Record<string, unknown> => ({
        messages: 3,
        imports: 1,
        'u2|2025-10-31|chat|n': 2,
        'u2|2025-10-31|chat|i|dim=x': 5,
        'u2|2025-10-31|iris': 1,
        'u2|2025-11-01|chat|n': 1,
        'u2|2026-06-15|chat|n': 4,
        'u2|ovf|chat|n': 6,
        'u2|ovf|chat|n|dim=x': 2,
        'u2|2025-10|chat|n|x': 8,
        'u2|x': 9,
        'u3|2025-10-31|chat|n': 7,
        'u1|2025-10|chat|n|m': 3,
        'u1|ovf|n': 1,
    })

    test('it removes every day member before the month, whatever follows the day, and counts them', () => {
        const statics = base()
        const result = withoutOldDailyUsage(statics, '2025-11')
        expect(result.removed).toBe(3)
        expect(Object.keys(result.statics).sort()).toEqual([
            'imports', 'messages', 'u1|2025-10|chat|n|m', 'u1|ovf|n', 'u2|2025-10|chat|n|x', 'u2|2025-11-01|chat|n', 'u2|2026-06-15|chat|n',
            'u2|ovf|chat|n', 'u2|ovf|chat|n|dim=x', 'u2|x', 'u3|2025-10-31|chat|n',
        ].sort())
        expect(Object.keys(statics)).toHaveLength(Object.keys(base()).length)
    })

    test('the first day of the cutoff month is kept and the last day before it goes', () => {
        const result = withoutOldDailyUsage({ 'u2|2025-10-31|chat|n': 1, 'u2|2025-11-01|chat|n': 1 }, '2025-11')
        expect(result.statics).toEqual({ 'u2|2025-11-01|chat|n': 1 })
        expect(result.removed).toBe(1)
    })

    test('with nothing to remove it returns the same reference and zero', () => {
        const statics = { messages: 1, 'u2|2026-06-15|chat|n': 1, 'u2|ovf|chat|n': 2, 'u1|2020-01|chat|n|m': 1 }
        const result = withoutOldDailyUsage(statics, '2025-11')
        expect(result.statics).toBe(statics)
        expect(result.removed).toBe(0)
    })

    test('a non-object statics removes nothing', () => {
        for (const odd of [null, undefined, [1], 'x', 5]) {
            const result = withoutOldDailyUsage(odd as unknown as object, '2025-11')
            expect(result.removed).toBe(0)
            expect(result.statics).toBe(odd)
        }
    })
})
