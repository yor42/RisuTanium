/**
 * The `time` CBS function is registered once. The parser keeps the last registration of a name, so a second
 * registration silently replaces the first, and every documentation consumer lists the name twice. The kept
 * registration answers local h:m:s without arguments and formats with `dateTimeFormat` when given a format.
 * The registered callbacks of `date` and `time`, which the legacy parser runs, read the second argument as unix
 * seconds and hand `dateTimeFormat` milliseconds, with 0 meaning the current moment. The descriptions are what
 * authors read, so their usage examples follow the default engine, which takes milliseconds.
 *
 * Labels: R = regression reproducer (the base registers `time` twice), G = guard (passes before and after).
 */
import { describe, test, expect, vi, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { CBSRegisterArg, RegisterCallback, matcherArg } from '../../cbs'

vi.mock(import('../../stores.svelte'), () => ({
    CurrentTriggerIdStore: writable(null),
}) as unknown as typeof import('../../stores.svelte'))

import { defaultCBSRegisterArg, registerCBS } from '../../cbs'

type Registration = Parameters<CBSRegisterArg['registerFunction']>[0]

function registrations(dateTimeFormat: CBSRegisterArg['dateTimeFormat'] = defaultCBSRegisterArg.dateTimeFormat): Registration[] {
    const all: Registration[] = []
    registerCBS({
        ...defaultCBSRegisterArg,
        registerFunction: (entry) => { all.push(entry) },
        dateTimeFormat,
    })
    return all
}

function timeCallback(dateTimeFormat?: CBSRegisterArg['dateTimeFormat']): RegisterCallback {
    // The parser keeps the last registration of a name.
    const callback = registrations(dateTimeFormat).filter((entry) => entry.name === 'time').at(-1)?.callback
    if (typeof callback !== 'function') {
        throw new Error('The function time is not registered.')
    }
    return callback
}

function dateCallback(dateTimeFormat?: CBSRegisterArg['dateTimeFormat']): RegisterCallback {
    const callback = registrations(dateTimeFormat).filter((entry) => entry.name === 'date').at(-1)?.callback
    if (typeof callback !== 'function') {
        throw new Error('The function date is not registered.')
    }
    return callback
}

const matcher = { subject: undefined } as unknown as matcherArg

afterEach(() => {
    vi.useRealTimers()
})

describe('the time CBS function', () => {
    test('R time-registered-once', () => {
        const names = registrations().flatMap((entry) => [entry.name, ...entry.alias])
        expect(names.filter((name) => name === 'time')).toHaveLength(1)
    })

    test('G time-without-arguments-is-local-h-m-s', () => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date(2026, 0, 2, 7, 5, 9))
        expect(timeCallback()('', matcher, [], null)).toBe('7:5:9')
    })

    test('G time-with-a-format-uses-dateTimeFormat', () => {
        const format = vi.fn((_format: string, _time: number) => 'formatted')
        expect(timeCallback(format)('', matcher, ['HH:mm', '2000'], null)).toBe('formatted')
        expect(format).toHaveBeenCalledWith('HH:mm', 2000000)
    })

    test.each([['time', timeCallback], ['date', dateCallback]])('R C1 %s hands the formatter milliseconds', (_name, make) => {
        const format = vi.fn((_format: string, _time: number) => 'formatted')
        make(format)('', matcher, ['HH:mm', '2000'], null)
        expect(format).toHaveBeenCalledWith('HH:mm', 2000000)
    })

    test.each([['time', timeCallback], ['date', dateCallback]])('G C2 %s with 0, text or no second argument asks for the current moment', (_name, make) => {
        for (const args of [['HH:mm', '0'], ['HH:mm', 'abc'], ['HH:mm', ''], ['HH:mm']]) {
            const format = vi.fn((_format: string, _time: number) => 'formatted')
            make(format)('', matcher, args, null)
            expect(format).toHaveBeenCalledWith('HH:mm', 0)
        }
    })

    test.each([['time', timeCallback], ['date', dateCallback]])('R C3 %s with the default stub reads the argument as unix seconds', (_name, make) => {
        expect(make()('', matcher, ['x', '946728000'], null)).toBe('2000-01-01T12:00:00.000Z')
    })

    test.each([['date'], ['time']])('R C4 the usage example of %s passes a timestamp in milliseconds', (name) => {
        const entry = registrations().filter((candidate) => candidate.name === name).at(-1)
        const stamps = [...(entry?.description ?? '').matchAll(/::(\d+)\}\}/g)].map((match) => Number(match[1]))
        expect(stamps.length).toBeGreaterThan(0)
        for (const stamp of stamps) {
            expect(stamp).toBeGreaterThan(1e11)
        }
    })

    test('R C5 displayescapedcolon is reachable as dec and not as a colon alias', () => {
        const entry = registrations().find((candidate) => candidate.name === 'displayescapedcolon')
        expect(entry?.alias).toContain('dec')
        expect(entry?.alias).not.toContain(':')
    })
})
