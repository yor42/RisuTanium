import { language } from 'src/lang'
import type { CardFailureReason } from './remindCardCommands'
import type { RemindFailure, RemindFailureReason } from './remindCommands'
import type { RemindListedReason, RemindMissedCause, RemindServerListedReason } from './remindDue'
import { REMIND_MISSED_REASONS } from './remindLedger'
import type { ReminderLabels } from './reminderTimer'

/**
 * The words of reminders: every refusal code, listed reason and missed reason of the commands and the timer mapped to the
 * current language. Pure and light (no store), so the commands never show text and the screens never see a code. Each lookup reads
 * `language` when called, so a language change applies to the next message.
 */

const FAILURE_TEXT: Readonly<Record<RemindFailureReason, () => string>> = {
    'empty-text': () => language.reminders.failEmptyText,
    'text-too-long': () => language.reminders.failTextTooLong,
    'invalid-time': () => language.reminders.failInvalidTime,
    'past': () => language.reminders.failPast,
    'too-soon': () => language.reminders.failTooSoon,
    'cap-reached': () => language.reminders.failCapReached,
    'arm-store-unreadable': () => language.reminders.failArmStoreUnreadable,
    'arm-failed': () => language.reminders.failArmFailed,
    'sealed': () => language.reminders.failSealed,
    'no-arm-store': () => language.reminders.failNoArmStore,
    'list-refused': () => language.reminders.failListRefused,
    'absent': () => language.reminders.failAbsent,
    'not-editable': () => language.reminders.failNotEditable,
    'not-future': () => language.reminders.failNotFuture,
    'not-missed': () => language.reminders.failGeneric,
    'edit-failed': () => language.reminders.failListRefused,
    'count-changed': () => language.reminders.failGeneric,
    'store-refused': () => language.reminders.failStoreRefused,
    'server-failed': () => language.reminders.failServer,
    'server-changed': () => language.reminders.listedChanged,
    'server-deleted': () => language.reminders.listedDeleted,
    'server-replaced': () => language.reminders.listedReplaced,
    'server-not-told': () => language.reminders.failServer,
    'switch-not-told': () => language.reminders.failSwitchServer,
}

/** The message of a refused command. */
export function failureText(failure: Pick<RemindFailure, 'reason'>): string {
    const text = FAILURE_TEXT[failure.reason]
    return text === undefined ? language.reminders.failGeneric : text()
}

/** The message of a refused card action: a card-only reason has its own words, every other reason is a command refusal. */
export function cardFailureText(failure: { reason: CardFailureReason }): string {
    switch (failure.reason) {
        case 'in-flight': return language.reminders.cardFailBusy
        case 'read-only': return language.reminders.cardFailReadOnly
        case 'no-turn':
        case 'no-card': return language.reminders.cardFailGone
        case 'unreadable': return language.reminders.cardFailUnreadable
        case 'not-pending': return language.reminders.cardFailAnswered
        default: return failureText({ reason: failure.reason })
    }
}

/** Why a reminder is only listed: what this host or the server says. */
export function listedReasonText(reason: RemindListedReason | RemindServerListedReason): string {
    switch (reason) {
        case 'host': return language.reminders.listedHost
        case 'no-device': return language.reminders.listedNoDevice
        case 'changed': return language.reminders.listedChanged
        case 'deleted': return language.reminders.listedDeleted
        case 'replaced': return language.reminders.listedReplaced
        case 'server': return language.reminders.listedServer
        default: return language.reminders.listedApp
    }
}

/** What stands behind a Missed reminder; null when the stored reason is not one this build knows. */
export function missedReasonText(cause: RemindMissedCause, reason: string | null): string | null {
    if (cause === 'not-armed') {
        return language.reminders.missedNotArmed
    }
    if (cause === 'not-open') {
        return language.reminders.missedAppNotOpen
    }
    if (cause === 'cannot-notify') {
        return language.reminders.missedCannotNotify
    }
    if (cause === 'server') {
        switch (reason) {
            case 'off': return language.reminders.missedAllOff
            case 'too-late': return language.reminders.missedTooLate
            default: return null
        }
    }
    switch (reason) {
        case REMIND_MISSED_REASONS.appNotOpen: return language.reminders.missedAppNotOpen
        case REMIND_MISSED_REASONS.remindersOff: return language.reminders.missedRemindersOff
        case REMIND_MISSED_REASONS.notificationsOff: return language.reminders.missedNotificationsOff
        case REMIND_MISSED_REASONS.cannotShow: return language.reminders.missedCannotShow
        case REMIND_MISSED_REASONS.notDelivered: return language.reminders.missedNotDelivered
        default: return null
    }
}

/** The text of a post and a toast in the current language, read when the timer needs it, so a language change applies. */
export function localizedReminderLabels(): ReminderLabels {
    return {
        get title() { return language.reminders.notificationTitle },
        late: (text, due) => language.reminders.notificationLate(text, due),
        missedToast: (count) => language.reminders.missedToast(count),
    }
}

/** A calendar date `YYYY-MM-DD` in the person's locale. */
export function formatRemindDate(date: string): string {
    const [year, month, day] = date.split('-').map(Number)
    return new Date(year, month - 1, day).toLocaleDateString(undefined, { dateStyle: 'medium' })
}

/** A wall time in the person's locale. */
export function formatRemindTime(h: number, m: number): string {
    return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { timeStyle: 'short' })
}
