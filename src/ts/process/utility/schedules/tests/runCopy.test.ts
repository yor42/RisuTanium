// @vitest-environment happy-dom
/**
 * The words of scheduled runs: every refusal code of the run commands has its own message, the formatters follow Intl, and the
 * module takes only types from the commands. Mutants "a refusal code without a message" and "two codes sharing one message"
 * turn these red.
 */
import { describe, expect, test } from 'vitest'
import { language } from 'src/lang'
import type { RunFailureReason } from '../runCommands'
import {
    capLabel, failureText, formatRunDate, formatRunTime, groupTitle, lastLine, nextLine, repeatSummary, weekdayLabel,
} from '../runCopy'

const REASONS: Record<RunFailureReason, true> = {
    'empty-text': true, 'text-too-long': true, 'invalid-time': true, 'invalid-days': true, 'past': true, 'too-soon': true,
    'conversation-gone': true, 'no-preset': true, 'assistant': true, 'preset-refused': true, 'no-model': true, 'max-schedules': true,
    'state-unreadable': true, 'sealed': true, 'unsupported': true, 'arm-failed': true, 'list-refused': true, 'absent': true,
    'not-editable': true, 'edit-failed': true, 'caps-invalid': true, 'caps-unreadable': true, 'store-refused': true, 'native-refused': true,
}
/** `native-refused` has no copy of its own yet (a new line needs the maintainer's wording and all locales); it shows the generic one. */
const ALL = (Object.keys(REASONS) as RunFailureReason[]).filter((reason) => reason !== 'native-refused')

describe('refusal messages', () => {
    test.each(ALL)('%s has its own non-empty message', (reason) => {
        const message = failureText({ reason, max: 7 })
        expect(message.length).toBeGreaterThan(0)
        expect(message).not.toContain('undefined')
        expect(message).not.toBe(reason)
        expect(message).not.toBe(language.scheduledRuns.failGeneric)
    })

    test('no two codes share a message', () => {
        const messages = ALL.map((reason) => failureText({ reason, max: 7 }))
        expect(new Set(messages).size).toBe(ALL.length)
    })

    test('max-schedules without its limit is the generic message, never a limit of 0', () => {
        expect(failureText({ reason: 'max-schedules' })).toBe(language.scheduledRuns.failGeneric)
    })

    test('max-schedules names the limit; preset-refused shows the preset own text when given', () => {
        expect(failureText({ reason: 'max-schedules', max: 12 })).toContain('12')
        expect(failureText({ reason: 'preset-refused', presetText: 'This preset has no model.' })).toBe('This preset has no model.')
        expect(failureText({ reason: 'preset-refused' })).toBe(language.scheduledRuns.failPresetRefused)
    })

    test('a refusal by the host\'s copy shows the generic message until it has its own copy', () => {
        expect(failureText({ reason: 'native-refused' })).toBe(language.scheduledRuns.failGeneric)
    })

    test('an unknown code falls back to the generic message', () => {
        expect(failureText({ reason: 'from-a-newer-build' as RunFailureReason })).toBe(language.scheduledRuns.failGeneric)
    })
})

describe('formatters', () => {
    test('a time and a date follow Intl', () => {
        expect(formatRunTime(9, 5)).toBe(new Date(2000, 0, 1, 9, 5).toLocaleTimeString(undefined, { timeStyle: 'short' }))
        expect(formatRunDate('2027-03-03')).toBe(new Date(2027, 2, 3).toLocaleDateString(undefined, { dateStyle: 'medium' }))
    })

    test('weekdays run from Sunday and the week strip uses the narrow form', () => {
        const names = [0, 1, 2, 3, 4, 5, 6].map((day) => weekdayLabel(day, 'long'))
        expect(new Set(names).size).toBe(7)
        expect(names[0]).toBe(new Date(2023, 0, 1).toLocaleDateString(undefined, { weekday: 'long' }))
        expect(weekdayLabel(1, 'narrow').length).toBeLessThanOrEqual(weekdayLabel(1, 'long').length)
    })

    test('a repeat summary names the pattern, a date, or the sorted days in the list format', () => {
        expect(repeatSummary({ kind: 'daily' })).toBe(language.scheduledRuns.repeatDaily)
        expect(repeatSummary({ kind: 'weekdays' })).toBe(language.scheduledRuns.repeatWeekdays)
        expect(repeatSummary({ kind: 'once', date: '2027-03-03' })).toBe(formatRunDate('2027-03-03'))
        const days = [3, 1].sort((a, b) => a - b).map((day) => weekdayLabel(day, 'short'))
        const expected = language.scheduledRuns.repeatWeeklyOn(new Intl.ListFormat(undefined, { style: 'long', type: 'conjunction' }).format(days))
        expect(repeatSummary({ kind: 'weekly', days: [3, 1] })).toBe(expected)
    })

    test('the next and last lines give state and time only', () => {
        const at = new Date(2027, 2, 3, 7, 31).getTime()
        expect(nextLine(at)).toContain(new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }))
        const states = (['done', 'failed', 'skipped', 'missed', 'claimed'] as const).map((state) => lastLine({ state, at }))
        expect(new Set(states).size).toBe(5)
    })

    test('group titles and limit labels are distinct', () => {
        const groups = (['active', 'paused', 'needs-confirmation', 'newer'] as const).map(groupTitle)
        expect(new Set(groups).size).toBe(4)
        const caps = (['replyTokens', 'minutes', 'runsPerDay', 'tokensPerDay', 'maxSchedules'] as const).map(capLabel)
        expect(new Set(caps).size).toBe(5)
    })

    test('the page is renamed and the run action is Turn on again', () => {
        expect(language.reminders.title).toBe('Reminders and scheduled runs')
        expect(language.settingsShellPageReminders).toBe('Reminders and scheduled runs')
        expect(language.scheduledRuns.turnOnAgain).toBe(language.reminders.turnOnAgain)
    })
})
