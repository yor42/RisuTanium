import { language } from 'src/lang'
import type { NodeRunnerNote } from './nodeRunnerNote'
import type { RunFailure, RunFailureReason, RunGroup } from './runCommands'
import type { ScheduleRunEntry, ScheduleCaps } from './scheduleLedger'
import type { WallRepeat } from './scheduleDue'
import type { ScheduleRunnerStatus } from './scheduleRunEvents'
import type { PrepareRefusal } from './scheduledRequestRest'

/**
 * The words of scheduled runs: every refusal code of the run commands mapped to the current language, and the formatters of
 * times, dates, weekdays, repeat summaries and the next and last lines. Pure and light (no store), so the commands never show
 * text and the screens never see a code. Each lookup reads `language` when called, so a language change applies to the next
 * message. Only type imports from the commands: the runner stays unloaded.
 */

type FailureInput = Pick<RunFailure, 'reason' | 'presetText' | 'max'>

const FAILURE_TEXT: Readonly<Record<RunFailureReason, (failure: FailureInput) => string>> = {
    'empty-text': () => language.scheduledRuns.failEmptyText,
    'text-too-long': () => language.scheduledRuns.failTextTooLong,
    'invalid-time': () => language.scheduledRuns.failInvalidTime,
    'invalid-days': () => language.scheduledRuns.failInvalidDays,
    'past': () => language.scheduledRuns.failPast,
    'too-soon': () => language.scheduledRuns.failTooSoon,
    'conversation-gone': () => language.scheduledRuns.failConversationGone,
    'no-preset': () => language.scheduledRuns.failNoPreset,
    'assistant': () => language.scheduledRuns.failAssistant,
    'preset-refused': (failure) => failure.presetText !== undefined && failure.presetText !== '' ? failure.presetText : language.scheduledRuns.failPresetRefused,
    'no-model': () => language.scheduledRuns.failNoModel,
    'max-schedules': (failure) => failure.max === undefined ? language.scheduledRuns.failGeneric : language.scheduledRuns.failMaxSchedules(failure.max),
    'state-unreadable': () => language.scheduledRuns.failStateUnreadable,
    'sealed': () => language.scheduledRuns.failSealed,
    'unsupported': () => language.scheduledRuns.failUnsupported,
    'arm-failed': () => language.scheduledRuns.failArmFailed,
    'list-refused': () => language.scheduledRuns.failListRefused,
    'absent': () => language.scheduledRuns.failAbsent,
    'not-editable': () => language.scheduledRuns.failNotEditable,
    'edit-failed': () => language.scheduledRuns.failEditFailed,
    'caps-invalid': () => language.scheduledRuns.failCapsInvalid,
    'caps-unreadable': () => language.scheduledRuns.failCapsUnreadable,
    'store-refused': () => language.scheduledRuns.failStoreRefused,
    'native-refused': () => language.scheduledRuns.failNativeRefused,
    'unpaired': () => language.scheduledRuns.nodeUnpairedReload,
    'programs-refused': () => language.scheduledRuns.failPrograms,
}

/**
 * The message of a refused command. A `max-schedules` failure carries the limit in force, which its message names; without
 * it the message is the generic one, never a limit of 0.
 */
export function failureText(failure: FailureInput): string {
    const text = FAILURE_TEXT[failure.reason]
    return text === undefined ? language.scheduledRuns.failGeneric : text(failure)
}

/** The message under a limit field the save refused. */
export function capInvalidText(min: number): string {
    return language.scheduledRuns.capInvalid(min)
}

/** The range hint of a limit field. */
export function capRangeText(min: number): string {
    return language.scheduledRuns.capRange(min)
}

/** The limits line of the card; a limit of 0 is off and is named as such. */
export function limitsText(caps: Pick<ScheduleCaps, 'replyTokens' | 'minutes'>): string {
    const { replyTokens, minutes } = caps
    if (replyTokens === 0) {
        return minutes === 0 ? language.scheduledRuns.limitsOff : language.scheduledRuns.limitsTimeOnly(minutes)
    }
    return minutes === 0 ? language.scheduledRuns.limitsTokensOnly(replyTokens) : language.scheduledRuns.limitsInForce(replyTokens, minutes)
}

/** The label of a limit field. */
export function capLabel(field: keyof ScheduleCaps): string {
    switch (field) {
        case 'replyTokens': return language.scheduledRuns.capReplyTokens
        case 'minutes': return language.scheduledRuns.capMinutes
        case 'runsPerDay': return language.scheduledRuns.capRunsPerDay
        case 'tokensPerDay': return language.scheduledRuns.capTokensPerDay
        case 'maxSchedules': return language.scheduledRuns.capMaxSchedules
        case 'lateMinutes': return language.scheduledRuns.capLateMinutes
    }
}

/** A late-start time in days, hours and minutes, without the parts that are zero. */
export function lateTimeText(minutes: number): string {
    const text = language.scheduledRuns
    const days = Math.floor(minutes / 1440)
    const hours = Math.floor(minutes % 1440 / 60)
    const rest = minutes % 60
    return [days > 0 ? text.lateDays(days) : '', hours > 0 ? text.lateHours(hours) : '', rest > 0 ? text.lateMinutes(rest) : '']
        .filter((part) => part !== '').join(' ')
}

/** What a run without a time limit means for the other runs; `lateMinutes` is the late-start limit, 0 for none. */
export function minutesOffText(lateMinutes: number): string {
    const text = language.scheduledRuns
    return lateMinutes === 0 ? text.capMinutesOffNoLate : text.capMinutesOff(lateTimeText(lateMinutes))
}

/** The heading of a group in the list. */
export function groupTitle(group: RunGroup): string {
    switch (group) {
        case 'active': return language.scheduledRuns.groupActive
        case 'paused': return language.scheduledRuns.groupPaused
        case 'needs-confirmation': return language.scheduledRuns.groupNeedsConfirmation
        case 'newer': return language.scheduledRuns.groupNewer
    }
}

/** A wall time in the person's locale. */
export function formatRunTime(h: number, m: number): string {
    return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { timeStyle: 'short' })
}

/** A calendar date `YYYY-MM-DD` in the person's locale. */
export function formatRunDate(date: string): string {
    const [year, month, day] = date.split('-').map(Number)
    return new Date(year, month - 1, day).toLocaleDateString(undefined, { dateStyle: 'medium' })
}

/** An instant as date and time in the person's locale, for the next and last lines; in `zone` (an IANA zone) when given, else the device's. */
export function formatRunWhen(at: number, zone?: string): string {
    return new Date(at).toLocaleString(undefined, zone === undefined ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short', timeZone: zone })
}

/** A weekday (0 is Sunday) in the person's locale: `narrow` for the week strip, `long` for names, `short` for summaries. */
export function weekdayLabel(day: number, width: 'narrow' | 'short' | 'long'): string {
    // 2023-01-01 is a Sunday.
    return new Date(2023, 0, 1 + day).toLocaleDateString(undefined, { weekday: width })
}

/** The times of day `hours`, each at minute `m`, in the locale's list format. */
export function runTimesText(hours: readonly number[], m: number): string {
    return new Intl.ListFormat(undefined, { style: 'long', type: 'conjunction' }).format(hours.map((hour) => formatRunTime(hour, m)))
}

/** What a repeat reads as in one line: a date for once, otherwise the pattern; weekly lists its days in the locale's list format. */
export function repeatSummary(repeat: WallRepeat): string {
    switch (repeat.kind) {
        case 'once': return formatRunDate(repeat.date)
        case 'daily': return language.scheduledRuns.repeatDaily
        case 'weekdays': return language.scheduledRuns.repeatWeekdays
        case 'weekly': {
            const days = [...repeat.days].sort((a, b) => a - b).map((day) => weekdayLabel(day, 'short'))
            return language.scheduledRuns.repeatWeeklyOn(new Intl.ListFormat(undefined, { style: 'long', type: 'conjunction' }).format(days))
        }
        case 'hours': return language.scheduledRuns.repeatHoursOn(repeat.every)
        case 'monthly': return language.scheduledRuns.repeatMonthlyOn(repeat.day)
    }
}

/** The next line of a row. */
export function nextLine(at: number, zone?: string): string {
    return language.scheduledRuns.nextAt(formatRunWhen(at, zone))
}

/** The last line of a row: the state and the time of the ledger entry. A run that stopped to ask is not said to have failed. */
export function lastLine(entry: Pick<ScheduleRunEntry, 'state' | 'at' | 'reason'>, zone?: string): string {
    const when = formatRunWhen(entry.at, zone)
    switch (entry.state) {
        case 'done': return language.scheduledRuns.lastDone(when)
        case 'failed': return entry.reason === 'paused' ? language.scheduledRuns.lastPaused(when) : language.scheduledRuns.lastFailed(when)
        case 'skipped': return language.scheduledRuns.lastSkipped(when)
        case 'missed': return language.scheduledRuns.lastMissed(when)
        case 'claimed': return language.scheduledRuns.lastRunning(when)
    }
}

/** The headline of a toast for one outcome that did not complete. */
export function outcomeHeadline(state: 'failed' | 'skipped' | 'missed'): string {
    switch (state) {
        case 'failed': return language.scheduledRuns.outcomeFailed
        case 'skipped': return language.scheduledRuns.outcomeSkipped
        case 'missed': return language.scheduledRuns.outcomeMissed
    }
}

/**
 * The headline for an outcome with its reason. A few reasons the server runner writes have their own words (a person can act
 * on them); every other reason reads as its state.
 */
export function outcomeHeadlineFor(state: 'failed' | 'skipped' | 'missed', reason: string | undefined): string {
    if (state === 'failed' && reason === 'not-delivered') {
        return language.scheduledRuns.outcomeFailedNotDelivered
    }
    if (state === 'failed' && reason === 'rounds') {
        return language.scheduledRuns.outcomeFailedRounds
    }
    if (state === 'failed' && reason === 'tool errors') {
        return language.scheduledRuns.outcomeFailedToolErrors
    }
    if (state === 'failed' && reason === 'cap-tokens') {
        return language.scheduledRuns.outcomeFailedDayLimit
    }
    if (state === 'failed' && reason === 'summary') {
        return language.scheduledRuns.outcomeFailedSummary
    }
    if (state === 'skipped') {
        switch (reason) {
            case 'runner-plugin-model': return language.scheduledRuns.outcomeSkippedPluginRunner
            case 'outbox-full': return language.scheduledRuns.outcomeSkippedOutboxFull
            case 'key-reference': return language.scheduledRuns.prepareRefusedKey
            case 'tools-marked': return language.scheduledRuns.outcomeSkippedTools
            case 'conversation-cap': return language.scheduledRuns.outcomeSkippedCap
            case 'prompt-too-long': return language.scheduledRuns.outcomeSkippedTooLong
        }
    }
    return outcomeHeadline(state)
}

/** The line under the last line of a row for a skip or a failure with words of its own: why, and what to do if anything. Null for every other entry. */
export function lastReasonText(entry: Pick<ScheduleRunEntry, 'state' | 'reason'>): string | null {
    if (entry.state === 'skipped') {
        switch (entry.reason) {
            case 'conversation-cap': return language.scheduledRuns.lastReasonCap
            case 'prompt-too-long': return language.scheduledRuns.lastReasonTooLong
            case 'tools-marked': return language.scheduledRuns.lastReasonTools
        }
    }
    if (entry.state === 'failed') {
        switch (entry.reason) {
            case 'rounds': return language.scheduledRuns.lastReasonRounds
            case 'tool errors': return language.scheduledRuns.lastReasonToolErrors
            case 'cap-tokens': return language.scheduledRuns.lastReasonDayLimit
            case 'interrupted': return language.scheduledRuns.lastReasonInterrupted
            case 'timeout': return language.scheduledRuns.lastReasonTimeout
            case 'summary': return language.scheduledRuns.lastReasonSummary
        }
    }
    return null
}

/** One toast for a burst of outcomes of the same state. */
export function outcomesSummary(count: number): string {
    return language.scheduledRuns.outcomesSummary(count)
}

/** The headline of a toast for results of a run that the server could not keep, so only their count is known. */
export function outcomesNotKeptText(count: number): string {
    return language.scheduledRuns.outcomesNotKept(count)
}

/** The groups of refusals to prepare a run that a person is told about; the silent ones (`none` below) are the person's own choice or a full day. */
export type PrepareGroup = 'key' | 'connection' | 'page-only' | 'tools' | 'extra-tools' | 'too-large' | 'conversation' | 'generic'

/** Every refusal reason in its group. A new reason fails the type check until it is placed here. */
const PREPARE_GROUP: Readonly<Record<PrepareRefusal, PrepareGroup | 'none'>> = {
    'secret-ref': 'key', 'key-unknown': 'key', 'key-not-wrapped': 'key', 'key-reentry': 'key', 'multi-line-key': 'key',
    'key-mismatch': 'key', 'placement': 'key', 'tripwire': 'key',
    'format': 'connection', 'vertex': 'connection', 'bedrock': 'connection', 'http': 'connection', 'needs-plugin': 'page-only',
    'needs-tools': 'extra-tools', 'header-control': 'connection', 'tools-marked': 'tools',
    'too-large': 'too-large',
    'conversation': 'conversation',
    'stamp-unknown': 'generic', 'ledger-unreadable': 'generic', 'prepare-threw': 'generic', 'key-pending': 'generic',
    'key-unavailable': 'generic', 'key-changed': 'generic',
    'unarmed': 'none', 'paused': 'none', 'no-slots': 'none',
}

/** The group of a refusal reason; a reason from a newer build is `generic`, and `none` is the silent group. */
export function prepareGroupOf(reason: string): PrepareGroup | 'none' {
    return Object.hasOwn(PREPARE_GROUP, reason) ? PREPARE_GROUP[reason as PrepareRefusal] : 'generic'
}

export function prepareRefusedText(group: PrepareGroup): string {
    switch (group) {
        case 'key': return language.scheduledRuns.prepareRefusedKey
        case 'connection': return language.scheduledRuns.prepareRefusedConnection
        case 'page-only': return language.scheduledRuns.prepareRefusedPageOnly
        case 'tools': return language.scheduledRuns.prepareRefusedTools
        case 'extra-tools': return language.scheduledRuns.prepareRefusedExtraTools
        case 'too-large': return language.scheduledRuns.prepareRefusedTooLarge
        case 'conversation': return language.scheduledRuns.prepareRefusedConversation
        case 'generic': return language.scheduledRuns.prepareRefusedGeneric
    }
}

export function prepareRefusedSummary(count: number): string {
    return language.scheduledRuns.prepareRefusedSummary(count)
}

export function clockChangedText(): string {
    return language.scheduledRuns.clockChanged
}

export function clockChangedSummary(count: number): string {
    return language.scheduledRuns.clockChangedSummary(count)
}

/** The line under the switch for a runner that has not started or gave up; null for a status that needs no words. */
export function runnerStatusText(status: ScheduleRunnerStatus): string | null {
    switch (status) {
        case 'waiting-for-host': return language.scheduledRuns.runnerWaiting
        case 'gave-up': return language.scheduledRuns.runnerGaveUp
        case 'running':
        case 'no-host': return null
    }
}

/** The word for one reason a tool call of a scheduled run was refused; a reason this build does not know reads as the generic refusal. */
export function toolReasonText(reason: string): string {
    const words: Readonly<Record<string, string>> = language.scheduledRuns.toolBlockedReason
    return Object.hasOwn(words, reason) ? words[reason] : language.scheduledRuns.toolBlockedReason.refused
}

/** What the words of one waiting question depend on. */
export type PauseStateFacts = { state: string, answer?: { d: string } | null, expired: boolean, expires: number }

/**
 * Where a waiting question stands, in one line. A denial is final; a resume under way may still be making the change, past
 * the time limit too, so it is asked before expiry; an answer given in time that has not started by then does not count.
 */
export function pauseStateText(question: PauseStateFacts, zone?: string): string {
    // The answer of a run that is going on has been acted on, whatever it was and however late it is.
    if (question.state === 'continuing') {
        return language.scheduledRuns.pauseContinuing
    }
    if (question.answer?.d === 'deny') {
        return language.scheduledRuns.pauseDenied
    }
    if (question.state === 'resuming') {
        return language.scheduledRuns.pauseAllowed
    }
    if (question.expired) {
        return language.scheduledRuns.pauseExpired
    }
    if (question.answer?.d === 'once') {
        return language.scheduledRuns.pauseAllowed
    }
    return language.scheduledRuns.pauseWaitingUntil(formatRunWhen(question.expires, zone))
}

/**
 * What became of the file change a scheduled run stopped to ask about, as one sentence. A call that was sent and has no clear
 * result, and any outcome this build does not know, never reads as not changed.
 */
export function pausedStepText(outcome: string, reason: string | undefined): string {
    const text = language.scheduledRuns
    switch (outcome) {
        case 'ran': return text.pauseStepRan
        case 'denied': return reason === 'expired' ? text.pauseStepLate : text.pauseStepDenied
        case 'stopped': return text.pauseStepStopped
        case 'refused': break
        default: return text.pauseStepUnclear
    }
    switch (reason) {
        case 'mismatch': return text.pauseStepMismatch
        case 'revoked': return text.pauseStepRevoked
        case 'unavailable':
        case undefined: return text.pauseStepUnavailable
        case 'schedule': return text.pauseStepSchedule
        case 'workspace-off':
        case 'folder-missing': return text.pauseStepFolder
    }
    const words: Readonly<Record<string, string>> = text.toolBlockedReason
    return Object.hasOwn(words, reason) ? text.pauseStepBecause(words[reason]) : text.pauseStepUnavailable
}

/** Why a run that was asked and went on gave no reply; a reason this build does not know reads as the generic line. */
export function pausedThenText(noReply: string): string {
    const text = language.scheduledRuns
    switch (noReply) {
        case 'rounds': return text.pauseThenRounds
        case 'tool-errors': return text.pauseThenToolErrors
        case 'cap-tokens': return text.pauseThenDayLimit
        case 'timeout': return text.pauseThenTimeout
        case 'stopped': return text.pauseThenStopped
        case 'interrupted': return text.pauseThenInterrupted
        default: return text.pauseThenEnded
    }
}

/** One reason line of Settings on a Node page. `key` names the line (the section's test id suffix); `warn` is a problem, `info` a fact. */
export type NodeRunnerLine = { key: 'unpaired' | 'not-holder' | 'offline' | 'zone' | 'key-ref', text: string, tone: 'warn' | 'info' }

/**
 * The line that says which zone the page's times use on a Node page: the server's zone when this page can use it, else the
 * device zone with a line that says why. `localZone` is the device zone the page falls back to.
 */
export function nodeZoneLine(note: Extract<NodeRunnerNote, { kind: 'paired' }>, localZone: string): string {
    if (note.zoneRejected !== null) {
        return language.scheduledRuns.nodeZoneUnsupported(note.zoneRejected, localZone)
    }
    if (note.zone !== null) {
        return language.scheduledRuns.nodeTimeZone(note.zone)
    }
    return language.scheduledRuns.nodeZoneUnknown(localZone)
}

/**
 * The reason lines under the switch for a note; `lateMinutes` is the late-start limit in force. `no-runner` is not a line here: the section shows `nodeNoRunner` in place of its
 * app-only note. `unknown` and `not-node` say nothing.
 */
export function nodeRunnerLines(note: NodeRunnerNote, localZone: string, lateMinutes: number): NodeRunnerLine[] {
    switch (note.kind) {
        case 'unpaired': return [{ key: 'unpaired', text: language.scheduledRuns.nodeUnpairedReload, tone: 'warn' }]
        case 'not-holder': return [{ key: 'not-holder', text: language.scheduledRuns.nodeNotHolder, tone: 'warn' }]
        case 'paired': {
            const lines: NodeRunnerLine[] = []
            if (note.offline) {
                const text = lateMinutes === 0
                    ? language.scheduledRuns.nodeRunnerOfflineNoLate
                    : language.scheduledRuns.nodeRunnerOffline(lateTimeText(lateMinutes))
                lines.push({ key: 'offline', text, tone: 'warn' })
            }
            lines.push({ key: 'zone', text: nodeZoneLine(note, localZone), tone: 'info' })
            lines.push({ key: 'key-ref', text: language.scheduledRuns.nodeKeyRefNote, tone: 'info' })
            return lines
        }
        case 'no-runner':
        case 'unknown':
        case 'not-node': return []
    }
}

const NOTICE_NAME_MAX = 60

/** The name a notice gives a run: the first line of its message, cut to 60 code points with an ellipsis when longer. */
export function noticeName(text: string): string {
    const first = text.split(/\r\n|\r|\n/, 1)[0].trim()
    const points = [...first]
    return points.length > NOTICE_NAME_MAX ? `${points.slice(0, NOTICE_NAME_MAX).join('')}…` : first
}
