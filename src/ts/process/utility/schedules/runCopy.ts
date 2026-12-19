import { language } from 'src/lang'
import type { RunFailure, RunFailureReason, RunGroup } from './runCommands'
import type { ScheduleRunEntry, ScheduleCaps } from './scheduleLedger'
import type { WallRepeat } from './scheduleDue'

/**
 * The words of scheduled runs: every refusal code of the run commands mapped to the current language, and the formatters of
 * times, dates, weekdays, repeat summaries and the next and last lines. Pure and light (no store), so the commands never show
 * text and the screens never see a code. Each lookup reads `language` when called, so a language change applies to the next
 * message. Only type imports from the commands: the runner stays unloaded.
 */

type FailureInput = Pick<RunFailure, 'reason' | 'presetText'>

const FAILURE_TEXT: Readonly<Record<RunFailureReason, (failure: FailureInput, maxSchedules: number) => string>> = {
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
    'max-schedules': (_failure, maxSchedules) => language.scheduledRuns.failMaxSchedules(maxSchedules),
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
}

/**
 * The message of a refused command. `maxSchedules` is the limit in force, named by the `max-schedules` message; the other
 * reasons ignore it.
 */
export function failureText(failure: FailureInput, maxSchedules: number = 0): string {
    const text = FAILURE_TEXT[failure.reason]
    return text === undefined ? language.scheduledRuns.failGeneric : text(failure, maxSchedules)
}

/** The message under a limit field the save refused. */
export function capInvalidText(min: number, max: number): string {
    return language.scheduledRuns.capInvalid(min, max)
}

/** The range hint of a limit field. */
export function capRangeText(min: number, max: number): string {
    return language.scheduledRuns.capRange(min, max)
}

/** The label of a limit field. */
export function capLabel(field: keyof ScheduleCaps): string {
    switch (field) {
        case 'replyTokens': return language.scheduledRuns.capReplyTokens
        case 'minutes': return language.scheduledRuns.capMinutes
        case 'runsPerDay': return language.scheduledRuns.capRunsPerDay
        case 'tokensPerDay': return language.scheduledRuns.capTokensPerDay
        case 'maxSchedules': return language.scheduledRuns.capMaxSchedules
    }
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

/** An instant as date and time in the person's locale, for the next and last lines. */
export function formatRunWhen(at: number): string {
    return new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

/** A weekday (0 is Sunday) in the person's locale: `narrow` for the week strip, `long` for names, `short` for summaries. */
export function weekdayLabel(day: number, width: 'narrow' | 'short' | 'long'): string {
    // 2023-01-01 is a Sunday.
    return new Date(2023, 0, 1 + day).toLocaleDateString(undefined, { weekday: width })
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
    }
}

/** A list of already-translated parts in the locale's list format, such as the meta line of a row. */
export function joinParts(parts: string[]): string {
    return new Intl.ListFormat(undefined, { style: 'narrow', type: 'unit' }).format(parts)
}

/** The next line of a row. */
export function nextLine(at: number): string {
    return language.scheduledRuns.nextAt(formatRunWhen(at))
}

/** The last line of a row: the state and the time of the ledger entry, nothing more. */
export function lastLine(entry: Pick<ScheduleRunEntry, 'state' | 'at'>): string {
    const when = formatRunWhen(entry.at)
    switch (entry.state) {
        case 'done': return language.scheduledRuns.lastDone(when)
        case 'failed': return language.scheduledRuns.lastFailed(when)
        case 'skipped': return language.scheduledRuns.lastSkipped(when)
        case 'missed': return language.scheduledRuns.lastMissed(when)
        case 'claimed': return language.scheduledRuns.lastRunning(when)
    }
}
