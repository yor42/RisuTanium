// @vitest-environment happy-dom
/**
 * The words of reminders: every refusal code has a message, the missed and listed reasons map to their sentences, the labels the
 * boot start hands the timer follow the language at the time they are read, and the boot toast goes to the app's toast host.
 * Mutants "a refusal code without a message", "the boot labels are the English defaults" and "the boot toast is a no-op" turn
 * these red.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'

const host = vi.hoisted(() => ({ alertToast: vi.fn() }))
vi.mock('src/ts/alert', () => ({ alertToast: host.alertToast }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { language } from 'src/lang'
import type { RemindFailureReason } from '../remindCommands'
import { failureText, formatRemindTime, listedReasonText, localizedReminderLabels, missedReasonText } from '../remindCopy'
import { REMIND_MISSED_REASONS } from '../remindLedger'
import { bootReminderDeps, DEFAULT_REMINDER_LABELS } from '../reminderTimer'

const REASONS: Record<RemindFailureReason, true> = {
    'empty-text': true, 'text-too-long': true, 'invalid-time': true, 'past': true, 'too-soon': true, 'cap-reached': true,
    'arm-store-unreadable': true, 'arm-failed': true, 'sealed': true, 'no-arm-store': true, 'list-refused': true, 'absent': true,
    'not-editable': true, 'not-future': true, 'not-missed': true, 'edit-failed': true, 'count-changed': true, 'store-refused': true,
    'server-failed': true, 'server-changed': true, 'server-deleted': true, 'server-replaced': true, 'server-not-told': true,
    'switch-not-told': true,
}

afterEach(() => {
    vi.clearAllMocks()
})

describe('refusal messages', () => {
    test.each(Object.keys(REASONS) as RemindFailureReason[])('%s has its own non-empty message', (reason) => {
        const message = failureText({ reason })
        expect(typeof message).toBe('string')
        expect(message.length).toBeGreaterThan(0)
        expect(message).not.toContain('undefined')
        expect(message).not.toBe(reason)
    })

    test('a reminder that is no longer missed never reads as gone', () => {
        expect(failureText({ reason: 'not-missed' })).toBe(language.reminders.failGeneric)
        expect(failureText({ reason: 'not-missed' })).not.toBe(language.reminders.failAbsent)
    })

    test('the decided past-time and plain cap wording', () => {
        expect(failureText({ reason: 'past' })).toBe('That time has passed. Pick a new one.')
        expect(failureText({ reason: 'cap-reached' })).toBe(language.reminders.failCapReached)
    })
})

describe('state reasons', () => {
    test('a missed reminder names the app not being open, reminders off and notifications off', () => {
        expect(missedReasonText('recorded', REMIND_MISSED_REASONS.appNotOpen)).toBe(language.reminders.missedAppNotOpen)
        expect(missedReasonText('not-open', null)).toBe(language.reminders.missedAppNotOpen)
        expect(missedReasonText('recorded', REMIND_MISSED_REASONS.remindersOff)).toBe(language.reminders.missedRemindersOff)
        expect(missedReasonText('recorded', REMIND_MISSED_REASONS.notificationsOff)).toBe(language.reminders.missedNotificationsOff)
        expect(missedReasonText('not-armed', null)).toBe(language.reminders.missedNotArmed)
        expect(missedReasonText('recorded', REMIND_MISSED_REASONS.notDelivered)).toBe(language.reminders.missedNotDelivered)
        expect(missedReasonText('recorded', 'a reason a newer build wrote')).toBeNull()
    })

    test('a listed reason maps each host answer to its own sentence', () => {
        expect(new Set([listedReasonText('host'), listedReasonText('app')]).size).toBe(2)
    })

    test('the reasons of a server that sends have their own sentences', () => {
        const listed = ['no-device', 'changed', 'deleted', 'replaced', 'server'] as const
        expect(listed.map((reason) => listedReasonText(reason))).toEqual([
            language.reminders.listedNoDevice, language.reminders.listedChanged, language.reminders.listedDeleted,
            language.reminders.listedReplaced, language.reminders.listedServer,
        ])
        expect(missedReasonText('server', 'off')).toBe(language.reminders.missedAllOff)
        expect(missedReasonText('server', 'too-late')).toBe(language.reminders.missedTooLate)
        expect(missedReasonText('server', null)).toBeNull()
    })

    test('a wall time is formatted for display with its minutes', () => {
        expect(formatRemindTime(9, 5)).toMatch(/5/)
    })
})

describe('boot wiring', () => {
    test('the labels read the current language each time they are used', () => {
        const labels = localizedReminderLabels()
        const original = language.reminders.notificationTitle
        try {
            language.reminders.notificationTitle = 'Rappel'
            expect(labels.title).toBe('Rappel')
        } finally {
            language.reminders.notificationTitle = original
        }
        expect(labels.title).toBe(original)
        expect(labels.late('call', '9:00')).toBe(language.reminders.notificationLate('call', '9:00'))
        expect(labels.missedToast(2)).toBe(language.reminders.missedToast(2))
    })

    test('the boot start hands the timer the localized labels, not the English defaults object', () => {
        const deps = bootReminderDeps()
        expect(deps.labels).toBeDefined()
        expect(deps.labels).not.toBe(DEFAULT_REMINDER_LABELS)
        const original = language.reminders.notificationTitle
        try {
            language.reminders.notificationTitle = 'Rappel'
            expect(deps.labels!.title).toBe('Rappel')
        } finally {
            language.reminders.notificationTitle = original
        }
    })

    test('the boot toast reaches the app toast', async () => {
        bootReminderDeps().toast!('3 reminders were missed')
        await vi.waitFor(() => { expect(host.alertToast).toHaveBeenCalledWith('3 reminders were missed') })
    })
})

describe('the notice of the restore clear', () => {
    const SENTENCE = 'Reminders and scheduled runs were turned off first and stay off until you turn them on again in Settings.'

    test.each([
        ['toolGrantsClearFailed', language.toolGrantsClearFailed('x')],
        ['restoreFolderClearFailed', language.restoreFolderClearFailed('x')],
        ['restoreScriptsClearFailed', language.restoreScriptsClearFailed('x')],
        ['mcpStdioApprovalsClearFailed', language.mcpStdioApprovalsClearFailed('x')],
        ['binImportConsent.clearedNotImported', language.binImportConsent.clearedNotImported('x')],
    ])('%s says the reminders stay off', (_key, message) => {
        expect(message).toContain(SENTENCE)
    })
})
