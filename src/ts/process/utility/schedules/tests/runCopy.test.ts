// @vitest-environment happy-dom
/**
 * The words of scheduled runs: every refusal code of the run commands has its own message, the formatters follow Intl, and the
 * module takes only types from the commands. Mutants "a refusal code without a message" and "two codes sharing one message"
 * turn these red.
 */
import { describe, expect, test } from 'vitest'
import { language } from 'src/lang'
import { UNATTENDED_REASONS } from '../../../mcp/unattended'
import type { RunFailureReason } from '../runCommands'
import type { PrepareRefusal } from '../scheduledRequestRest'
import { isRunNowOutcome } from '../scheduleLedger'
import {
    capLabel, limitsText, clockChangedSummary, clockChangedText, failureText, formatRunDate, formatRunTime, formatRunWhen, groupTitle, lastLine, lastReasonText, nextLine,
    lateTimeText, minutesOffText, nodeRunnerLines, nodeZoneLine, noticeName, outcomeHeadline, outcomeHeadlineFor, outcomesSummary, pausedStepText, pauseStateText, prepareGroupOf, prepareRefusedSummary, prepareRefusedText, repeatSummary,
    runnerStatusText, runTimesText, toolReasonText, weekdayLabel,
} from '../runCopy'

const REASONS: Record<RunFailureReason, true> = {
    'empty-text': true, 'text-too-long': true, 'invalid-time': true, 'invalid-days': true, 'past': true, 'too-soon': true,
    'conversation-gone': true, 'no-preset': true, 'assistant': true, 'preset-refused': true, 'no-model': true, 'max-schedules': true,
    'state-unreadable': true, 'sealed': true, 'unsupported': true, 'arm-failed': true, 'list-refused': true, 'absent': true,
    'not-editable': true, 'edit-failed': true, 'caps-invalid': true, 'caps-unreadable': true, 'store-refused': true, 'native-refused': true, 'unpaired': true, 'programs-refused': true,
}
const ALL = Object.keys(REASONS) as RunFailureReason[]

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

    test('T3 a refusal by the host\'s copy has its own message, not the generic one', () => {
        expect(failureText({ reason: 'native-refused' })).toBe(language.scheduledRuns.failNativeRefused)
        expect(failureText({ reason: 'native-refused' })).not.toBe(language.scheduledRuns.failGeneric)
    })

    test('an unknown code falls back to the generic message', () => {
        expect(failureText({ reason: 'from-a-newer-build' as RunFailureReason })).toBe(language.scheduledRuns.failGeneric)
    })
})

const PREPARE_REASONS: Record<PrepareRefusal, string> = {
    'secret-ref': 'key', 'key-unknown': 'key', 'key-not-wrapped': 'key', 'key-reentry': 'key', 'multi-line-key': 'key',
    'key-mismatch': 'key', 'placement': 'key', 'tripwire': 'key',
    'format': 'connection', 'vertex': 'connection', 'bedrock': 'connection', 'http': 'connection', 'needs-plugin': 'page-only',
    'needs-tools': 'extra-tools', 'header-control': 'connection', 'tools-marked': 'tools',
    'too-large': 'too-large', 'conversation': 'conversation',
    'stamp-unknown': 'generic', 'ledger-unreadable': 'generic', 'prepare-threw': 'generic', 'key-pending': 'generic',
    'key-unavailable': 'generic', 'key-changed': 'generic',
    'unarmed': 'none', 'paused': 'none', 'no-slots': 'none',
}

describe('notice copy', () => {
    test.each(Object.entries(PREPARE_REASONS))('T8 the refusal %s is in the group %s', (reason, group) => {
        expect(prepareGroupOf(reason)).toBe(group)
    })

    test('T8 a reason from a newer build, or an inherited property name, is generic', () => {
        expect(prepareGroupOf('from-a-newer-build')).toBe('generic')
        expect(prepareGroupOf('constructor')).toBe('generic')
    })

    test('T3b-33 a tools-marked refusal has its own group and words; needs-tools has its own words; the skip headline names the remedy', () => {
        expect(prepareGroupOf('tools-marked')).toBe('tools')
        expect(prepareRefusedText('tools')).toBe(language.scheduledRuns.prepareRefusedTools)
        expect(prepareRefusedText('tools')).not.toBe(prepareRefusedText('generic'))
        expect(prepareRefusedText('tools')).not.toBe(prepareRefusedText('connection'))
        expect(prepareGroupOf('needs-tools')).toBe('extra-tools')
        expect(prepareRefusedText('extra-tools')).toBe(language.scheduledRuns.prepareRefusedExtraTools)
        expect(prepareRefusedText('extra-tools')).toContain('Additional Parameters')
        expect(prepareRefusedText('extra-tools')).toContain('web search')
        expect(outcomeHeadlineFor('skipped', 'tools-marked')).toBe(language.scheduledRuns.outcomeSkippedTools)
        expect(outcomeHeadlineFor('skipped', 'tools-marked')).not.toBe(outcomeHeadline('skipped'))
        expect(outcomeHeadlineFor('missed', 'tools-marked')).toBe(outcomeHeadline('missed'))
        expect(language.scheduledRuns.outcomeSkippedTools).toContain('Use tools')
        expect(language.scheduledRuns.prepareRefusedTools).toContain('Use tools')
    })

    test('S4 the seven groups and the outcome states each have their own words, and the page-only group says the schedule needs the app open', () => {
        const groups = (['key', 'connection', 'page-only', 'extra-tools', 'too-large', 'conversation', 'generic'] as const).map(prepareRefusedText)
        expect(new Set(groups).size).toBe(7)
        expect(prepareRefusedText('page-only')).toBe(language.scheduledRuns.prepareRefusedPageOnly)
        const states = (['failed', 'skipped', 'missed'] as const).map(outcomeHeadline)
        expect(new Set(states).size).toBe(3)
        for (const message of [...groups, ...states, clockChangedText()]) {
            expect(message.length).toBeGreaterThan(0)
            expect(message).not.toContain('undefined')
        }
    })

    test('the summaries name the count', () => {
        for (const summary of [outcomesSummary(4), prepareRefusedSummary(4), clockChangedSummary(4)]) {
            expect(summary).toContain('4')
        }
    })

    test('the runner status line has words for waiting and gave-up only', () => {
        expect(runnerStatusText('waiting-for-host')).toBe(language.scheduledRuns.runnerWaiting)
        expect(runnerStatusText('gave-up')).toBe(language.scheduledRuns.runnerGaveUp)
        expect(runnerStatusText('running')).toBeNull()
        expect(runnerStatusText('no-host')).toBeNull()
    })

    test('a notice name is the first line, cut to 60 code points with an ellipsis', () => {
        expect(noticeName('  Good morning \nsecond line')).toBe('Good morning')
        expect(noticeName('a'.repeat(60))).toBe('a'.repeat(60))
        expect(noticeName('a'.repeat(61))).toBe(`${'a'.repeat(60)}…`)
        expect(noticeName('😀'.repeat(61))).toBe(`${'😀'.repeat(60)}…`)
        expect(noticeName('')).toBe('')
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

    test('a run that stopped to ask does not read as failed on the last line', () => {
        const at = new Date(2027, 2, 3, 7, 31).getTime()
        expect(lastLine({ state: 'failed', reason: 'paused', at })).toBe(language.scheduledRuns.lastPaused(formatRunWhen(at)))
        expect(lastLine({ state: 'failed', reason: 'timeout', at })).toBe(language.scheduledRuns.lastFailed(formatRunWhen(at)))
    })

    test('T4-25 an instant formats in the given zone; no zone keeps the device format; next and last lines pass the zone', () => {
        const at = Date.UTC(2026, 5, 1, 12, 0)
        const options = { dateStyle: 'medium', timeStyle: 'short' } as const
        for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
            expect(formatRunWhen(at, zone)).toBe(new Date(at).toLocaleString(undefined, { ...options, timeZone: zone }))
            expect(nextLine(at, zone)).toBe(language.scheduledRuns.nextAt(formatRunWhen(at, zone)))
            expect(lastLine({ state: 'done', at }, zone)).toBe(language.scheduledRuns.lastDone(formatRunWhen(at, zone)))
        }
        expect(formatRunWhen(at, 'Pacific/Kiritimati')).not.toBe(formatRunWhen(at, 'Pacific/Pago_Pago'))
        expect(formatRunWhen(at)).toBe(new Date(at).toLocaleString(undefined, options))
        expect(nextLine(at)).toBe(language.scheduledRuns.nextAt(formatRunWhen(at)))
    })

    test('group titles and limit labels are distinct', () => {
        const groups = (['active', 'paused', 'needs-confirmation', 'newer'] as const).map(groupTitle)
        expect(new Set(groups).size).toBe(4)
        const caps = (['replyTokens', 'minutes', 'runsPerDay', 'tokensPerDay', 'maxSchedules', 'lateMinutes'] as const).map(capLabel)
        expect(new Set(caps).size).toBe(6)
    })

    test('the limits line of the card names a limit that is off', () => {
        const text = language.scheduledRuns
        expect(limitsText({ replyTokens: 1000, minutes: 5 })).toBe(text.limitsInForce(1000, 5))
        expect(limitsText({ replyTokens: 0, minutes: 5 })).toBe(text.limitsTimeOnly(5))
        expect(limitsText({ replyTokens: 1000, minutes: 0 })).toBe(text.limitsTokensOnly(1000))
        expect(limitsText({ replyTokens: 0, minutes: 0 })).toBe(text.limitsOff)
    })

    test('the page is renamed and the run action is Turn on again', () => {
        expect(language.reminders.title).toBe('Reminders and scheduled runs')
        expect(language.settingsShellPageReminders).toBe('Reminders and scheduled runs')
        expect(language.scheduledRuns.turnOnAgain).toBe(language.reminders.turnOnAgain)
    })
})

describe('T30 why a run was skipped', () => {
    test('T30 (R) the cap and the length have their own headlines, and only for a skip', () => {
        const cap = outcomeHeadlineFor('skipped', 'conversation-cap')
        const long = outcomeHeadlineFor('skipped', 'prompt-too-long')

        expect(cap).not.toBe(outcomeHeadline('skipped'))
        expect(cap).toContain('token cap')
        expect(long).not.toBe(outcomeHeadline('skipped'))
        expect(long).toContain('too long')
        expect(outcomeHeadlineFor('missed', 'conversation-cap')).toBe(outcomeHeadline('missed'))
        expect(outcomeHeadlineFor('failed', 'prompt-too-long')).toBe(outcomeHeadline('failed'))
    })

    test('T31 the reason line names the remedy, and only for these two skips', () => {
        expect(lastReasonText({ state: 'skipped', reason: 'conversation-cap' })).toContain('token cap')
        expect(lastReasonText({ state: 'skipped', reason: 'prompt-too-long' })).toContain(language.utility.compactNow)
        expect(lastReasonText({ state: 'skipped', reason: 'outbox-full' })).toBeNull()
        expect(lastReasonText({ state: 'skipped' })).toBeNull()
        expect(lastReasonText({ state: 'done', reason: 'conversation-cap' })).toBeNull()
        expect(lastReasonText({ state: 'failed', reason: 'prompt-too-long' })).toBeNull()
    })
})

describe('the words of a failed summary', () => {
    test('a failed summary has its own headline and reason line, and only for a failure', () => {
        expect(outcomeHeadlineFor('failed', 'summary')).toBe(language.scheduledRuns.outcomeFailedSummary)
        expect(outcomeHeadlineFor('failed', 'summary')).not.toBe(outcomeHeadline('failed'))
        expect(lastReasonText({ state: 'failed', reason: 'summary' })).toBe(language.scheduledRuns.lastReasonSummary)
        expect(lastReasonText({ state: 'failed', reason: 'summary' })).toContain(language.utility.compactNow)
        expect(outcomeHeadlineFor('skipped', 'summary')).toBe(outcomeHeadline('skipped'))
        expect(lastReasonText({ state: 'skipped', reason: 'summary' })).toBeNull()
    })

    test('a failed summary offers no Run now', () => {
        expect(isRunNowOutcome('failed', 'summary')).toBe(false)
    })
})

describe('T3b the copy of tool runs', () => {
    test('the failed reasons a tool run adds have their own headlines, not the generic one', () => {
        expect(outcomeHeadlineFor('failed', 'rounds')).toBe(language.scheduledRuns.outcomeFailedRounds)
        expect(outcomeHeadlineFor('failed', 'cap-tokens')).toBe(language.scheduledRuns.outcomeFailedDayLimit)
        expect(outcomeHeadlineFor('failed', 'tool errors')).toBe(language.scheduledRuns.outcomeFailedToolErrors)
        expect(outcomeHeadlineFor('failed', 'tool errors')).not.toBe(language.scheduledRuns.outcomeFailedRounds)
        expect(outcomeHeadlineFor('failed', 'rounds')).not.toBe(outcomeHeadline('failed'))
        expect(outcomeHeadlineFor('skipped', 'rounds')).toBe(outcomeHeadline('skipped'))
    })

    test.each(UNATTENDED_REASONS)('the refusal reason %s has its own words', (reason) => {
        const words = toolReasonText(reason)
        expect(words.length).toBeGreaterThan(0)
        expect(words).not.toBe(reason)
        expect(Object.hasOwn(language.scheduledRuns.toolBlockedReason, reason)).toBe(true)
    })

    test('a folder that was not available reads as such, gone or not answering', () => {
        expect(toolReasonText('folder-missing')).toBe("the folder isn't available")
    })

    test('no two reasons share words, and a reason from a newer build reads as the generic refusal', () => {
        const all = UNATTENDED_REASONS.map(toolReasonText)
        expect(new Set(all).size).toBe(all.length)
        expect(toolReasonText('from-the-future')).toBe(language.scheduledRuns.toolBlockedReason.refused)
        expect(toolReasonText('constructor')).toBe(language.scheduledRuns.toolBlockedReason.refused)
    })
})

describe('T4-10 the Node runner lines', () => {
    const text = language.scheduledRuns
    const paired = (extra: { offline?: boolean, zone?: string | null, zoneRejected?: string | null } = {}) => ({
        kind: 'paired' as const, offline: false, zone: 'Asia/Seoul', zoneRejected: null, ...extra,
    })

    test('an unpaired refusal reads as the reload line', () => {
        expect(failureText({ reason: 'unpaired' })).toBe(text.nodeUnpairedReload)
    })

    test('unpaired and not-holder each give their one line; the quiet kinds give none', () => {
        expect(nodeRunnerLines({ kind: 'unpaired' }, 'UTC', 15)).toEqual([{ key: 'unpaired', text: text.nodeUnpairedReload, tone: 'warn' }])
        expect(nodeRunnerLines({ kind: 'not-holder' }, 'UTC', 15)).toEqual([{ key: 'not-holder', text: text.nodeNotHolder, tone: 'warn' }])
        for (const kind of ['no-runner', 'unknown', 'not-node'] as const) {
            expect(nodeRunnerLines({ kind }, 'UTC', 15)).toEqual([])
        }
    })

    test('a paired runner gives the offline line when offline, then the zone line and the key-reference line', () => {
        expect(nodeRunnerLines(paired(), 'UTC', 15).map((line) => line.key)).toEqual(['zone', 'key-ref'])
        expect(nodeRunnerLines(paired({ offline: true }), 'UTC', 15).map((line) => line.key)).toEqual(['offline', 'zone', 'key-ref'])
        const lines = nodeRunnerLines(paired({ offline: true }), 'UTC', 15)
        expect(lines[0]).toEqual({ key: 'offline', text: text.nodeRunnerOffline('15 minutes'), tone: 'warn' })
        expect(lines[2]).toEqual({ key: 'key-ref', text: text.nodeKeyRefNote, tone: 'info' })
    })

    test('the texts that name the late start show the set time, and name none when it is off', () => {
        expect([1, 15, 60, 90, 1440, 2880, 1501].map(lateTimeText)).toEqual(['1 minute', '15 minutes', '1 hour', '1 hour 30 minutes', '1 day', '2 days', '1 day 1 hour 1 minute'])
        expect(nodeRunnerLines(paired({ offline: true }), 'UTC', 1440)[0].text).toBe(text.nodeRunnerOffline('1 day'))
        expect(nodeRunnerLines(paired({ offline: true }), 'UTC', 0)[0].text).toBe(text.nodeRunnerOfflineNoLate)
        expect([minutesOffText(60), minutesOffText(0)]).toEqual([text.capMinutesOff('1 hour'), text.capMinutesOffNoLate])
    })

    test('the zone line names the server zone, the device zone when the server zone is unknown, or both when this device cannot use it', () => {
        expect(nodeZoneLine(paired(), 'UTC')).toBe(text.nodeTimeZone('Asia/Seoul'))
        expect(nodeZoneLine(paired({ zone: null }), 'UTC')).toBe(text.nodeZoneUnknown('UTC'))
        expect(nodeZoneLine(paired({ zone: null, zoneRejected: 'Not/AZone' }), 'UTC')).toBe(text.nodeZoneUnsupported('Not/AZone', 'UTC'))
        const three = new Set([nodeZoneLine(paired(), 'UTC'), nodeZoneLine(paired({ zone: null }), 'UTC'), nodeZoneLine(paired({ zone: null, zoneRejected: 'Not/AZone' }), 'UTC')])
        expect(three.size).toBe(3)
    })

    test('the key functions interpolate their zones', () => {
        expect(text.nodeTimeZone('Europe/Berlin')).toContain('Europe/Berlin')
        expect(text.nodeZoneUnknown('Asia/Seoul')).toContain('Asia/Seoul')
        const unsupported = text.nodeZoneUnsupported('Not/AZone', 'Asia/Seoul')
        expect(unsupported).toContain('Not/AZone')
        expect(unsupported).toContain('Asia/Seoul')
        expect(text.nodeKeyRefNote).toContain('${NAME}')
    })
})

describe('the sentence of the step a paused run left', () => {
    const text = language.scheduledRuns

    test.each<[string, string | undefined, string]>([
        ['ran', undefined, text.pauseStepRan],
        ['denied', 'user', text.pauseStepDenied],
        ['denied', undefined, text.pauseStepDenied],
        ['denied', 'expired', text.pauseStepLate],
        ['refused', 'mismatch', text.pauseStepMismatch],
        ['refused', 'revoked', text.pauseStepRevoked],
        ['refused', 'unavailable', text.pauseStepUnavailable],
        ['refused', 'schedule', text.pauseStepSchedule],
        ['refused', 'workspace-off', text.pauseStepFolder],
        ['refused', 'folder-missing', text.pauseStepFolder],
        ['refused', 'tools-off', text.pauseStepBecause(text.toolBlockedReason['tools-off'])],
        ['refused', 'files-off', text.pauseStepBecause(text.toolBlockedReason['files-off'])],
        ['refused', 'class', text.pauseStepBecause(text.toolBlockedReason.class)],
        ['refused', 'log-unwritable', text.pauseStepBecause(text.toolBlockedReason['log-unwritable'])],
        ['refused', 'workspace-full', text.pauseStepBecause(text.toolBlockedReason['workspace-full'])],
        ['refused', 'refused', text.pauseStepBecause(text.toolBlockedReason.refused)],
        ['refused', undefined, text.pauseStepUnavailable],
        ['refused', 'a-newer-reason', text.pauseStepUnavailable],
        ['refused', 'toString', text.pauseStepUnavailable],
        ['stopped', undefined, text.pauseStepStopped],
        ['error', undefined, text.pauseStepUnclear],
        ['error', 'interrupted', text.pauseStepUnclear],
        ['a-newer-outcome', undefined, text.pauseStepUnclear],
        ['a-newer-outcome', 'user', text.pauseStepUnclear],
    ])('%s with the reason %s', (outcome, reason, expected) => {
        expect(pausedStepText(outcome, reason)).toBe(expected)
    })

    test('a change that may have run or that this build does not know says to check the file, never "not changed"', () => {
        for (const unclear of [pausedStepText('error', undefined), pausedStepText('a-newer-outcome', undefined)]) {
            expect(unclear).toContain('Check the file')
            expect(unclear).not.toContain('Not changed')
        }
    })

    test('the refusal of the schedule check names every thing that check looks at', () => {
        expect(pausedStepText('refused', 'schedule')).toBe('Not changed. The schedule was paused, edited or deleted, or its assistant, preset, model or conversation changed.')
    })

    test('the line of a passed time limit does not speak of an answer', () => {
        expect(pausedStepText('denied', 'expired')).not.toContain('answer')
    })
})

describe('where a waiting question stands', () => {
    const text = language.scheduledRuns
    const expires = new Date(2027, 2, 4, 9, 0).getTime()

    test('a denial, a resume under way, a passed time limit and an answer are told in that order', () => {
        expect(pauseStateText({ state: 'answered', answer: { d: 'deny' }, expired: true, expires })).toBe(text.pauseDenied)
        expect(pauseStateText({ state: 'resuming', answer: { d: 'once' }, expired: true, expires })).toBe(text.pauseAllowed)
        expect(pauseStateText({ state: 'answered', answer: { d: 'once' }, expired: true, expires })).toBe(text.pauseExpired)
        expect(pauseStateText({ state: 'waiting', expired: true, expires })).toBe(text.pauseExpired)
        expect(pauseStateText({ state: 'answered', answer: { d: 'once' }, expired: false, expires })).toBe(text.pauseAllowed)
        expect(pauseStateText({ state: 'waiting', expired: false, expires })).toBe(text.pauseWaitingUntil(formatRunWhen(expires)))
        expect(pauseStateText({ state: 'waiting', expired: false, expires }, 'Pacific/Kiritimati')).toBe(text.pauseWaitingUntil(formatRunWhen(expires, 'Pacific/Kiritimati')))
    })
})

describe('the repeats of several times a day and of a month (T16)', () => {
    test('T16 an hours repeat names its step and midnight', () => {
        expect(repeatSummary({ kind: 'hours', every: 1 })).toBe('Every hour until midnight')
        expect(repeatSummary({ kind: 'hours', every: 4 })).toBe('Every 4 hours until midnight')
    })

    test('T16 a monthly repeat names the shorter month only from day 29', () => {
        expect(repeatSummary({ kind: 'monthly', day: 28 })).toBe('Monthly on day 28')
        expect(repeatSummary({ kind: 'monthly', day: 31 })).toBe('Monthly on day 31, or on the last day of a shorter month')
    })

    test('T16 the times of a day are listed in the locale list format', () => {
        const times = [8, 12, 16].map((hour) => formatRunTime(hour, 30))
        expect(runTimesText([8, 12, 16], 30)).toBe(new Intl.ListFormat(undefined, { style: 'long', type: 'conjunction' }).format(times))
    })
})
