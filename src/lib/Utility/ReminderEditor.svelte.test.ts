// @vitest-environment jsdom

/**
 * The reminder editor: what it sends to create and Edit, the message of every refusal code, the invalid-time guard before any
 * command, the toast and close after a save, and the duplicate note.
 *
 * MOCKED: `alert` (a recording toast) and the two commands (scripted results). The editor, the copy lookups and the shared
 * button are real.
 *
 * Labels: (G) guard over a new component.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { RemindFailureReason } from '../../ts/process/utility/schedules/remindCommands'
import type { RemindFields } from '../../ts/process/utility/schedules/remindRule'
import type { ScheduleView } from '../../ts/process/utility/schedules/scheduleList'

const mocks = vi.hoisted(() => ({ alertToast: vi.fn(), createRemind: vi.fn(), editRemind: vi.fn(), battery: vi.fn(async () => {}) }))
vi.mock('../../ts/alert', () => ({ alertToast: mocks.alertToast }))
vi.mock('../../ts/process/utility/schedules/batteryNotice', () => ({ askAboutBattery: mocks.battery }))
vi.mock('../../ts/process/utility/schedules/remindCommands', () => ({ createRemind: mocks.createRemind, editRemind: mocks.editRemind }))
vi.mock('../../ts/process/utility/schedules/remindCardCommands', () => ({ confirmReminderCard: vi.fn() }))

import { language } from '../../lang'
import ReminderEditor from './ReminderEditor.svelte'

const text = language.reminders
const mounted: Array<ReturnType<typeof mount>> = []

async function settle(): Promise<void> {
    for (let round = 0; round < 4; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

async function open(props: { conversationId?: string, editing?: { view: ScheduleView, fields: RemindFields } } = {}): Promise<{ root: HTMLElement, onclose: ReturnType<typeof vi.fn>, onsaved: ReturnType<typeof vi.fn> }> {
    const onclose = vi.fn()
    const onsaved = vi.fn()
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(ReminderEditor, { target, props: { conversationId: 'conv-1', onclose, onsaved, ...props } }))
    await settle()
    return { root: target, onclose, onsaved }
}

function fill(root: HTMLElement, values: { text?: string, date?: string, time?: string }): void {
    for (const [id, value] of Object.entries({ 'reminder-text': values.text, 'reminder-date': values.date, 'reminder-time': values.time })) {
        if (value === undefined) continue
        const input = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-testid="${id}"]`)!
        input.value = value
        input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    flushSync()
}

async function save(root: HTMLElement): Promise<void> {
    const button = [...root.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === text.editorSave)!
    button.click()
    await settle()
}

const errorOf = (root: HTMLElement): string | undefined => root.querySelector('[data-testid="reminder-error"]')?.textContent ?? undefined

beforeEach(() => {
    vi.clearAllMocks()
    mocks.createRemind.mockResolvedValue({ ok: true, id: 'r1', armed: true, duplicate: false })
    mocks.editRemind.mockResolvedValue({ ok: true, armed: true, duplicate: false })
})

afterEach(() => {
    for (const component of mounted.splice(0)) unmount(component)
    document.body.replaceChildren()
})

describe('creating', () => {
    test('sends the saved conversation id, the text, the date and the split time, then toasts, reports and closes', async () => {
        const { root, onclose, onsaved } = await open({ conversationId: 'saved-77' })
        fill(root, { text: 'Call back', date: '2027-01-05', time: '08:05' })
        await save(root)
        expect(mocks.createRemind).toHaveBeenCalledWith({ conversationId: 'saved-77', text: 'Call back', date: '2027-01-05', h: 8, m: 5 })
        expect(mocks.alertToast).toHaveBeenCalledWith(text.saved)
        expect(onsaved).toHaveBeenCalledTimes(1)
        expect(onclose).toHaveBeenCalledTimes(1)
        expect(mocks.battery).toHaveBeenCalledTimes(1)
    })

    test('a duplicate is saved and says so', async () => {
        mocks.createRemind.mockResolvedValue({ ok: true, id: 'r1', armed: true, duplicate: true })
        const { root, onclose } = await open()
        fill(root, { text: 'Same', date: '2027-01-05', time: '08:05' })
        await save(root)
        expect(mocks.alertToast).toHaveBeenCalledWith(text.duplicateNote)
        expect(onclose).toHaveBeenCalledTimes(1)
    })

    test('an empty date or time is refused before any command', async () => {
        const { root, onclose } = await open()
        fill(root, { text: 'x', date: '', time: '08:05' })
        await save(root)
        expect(errorOf(root)).toBe(text.failInvalidTime)
        fill(root, { date: '2027-01-05', time: '' })
        await save(root)
        expect(errorOf(root)).toBe(text.failInvalidTime)
        expect(mocks.createRemind).not.toHaveBeenCalled()
        expect(onclose).not.toHaveBeenCalled()
    })

    test.each<[RemindFailureReason, string]>([
        ['empty-text', text.failEmptyText],
        ['text-too-long', text.failTextTooLong],
        ['invalid-time', text.failInvalidTime],
        ['past', text.failPast],
        ['too-soon', text.failTooSoon],
        ['cap-reached', text.failCapReached],
        ['arm-store-unreadable', text.failArmStoreUnreadable],
        ['arm-failed', text.failArmFailed],
        ['sealed', text.failSealed],
        ['no-arm-store', text.failNoArmStore],
        ['list-refused', text.failListRefused],
    ])('a refusal %s shows its message and keeps the editor open', async (reason, message) => {
        mocks.createRemind.mockResolvedValue({ ok: false, reason })
        const { root, onclose, onsaved } = await open()
        fill(root, { text: 'x', date: '2027-01-05', time: '08:05' })
        await save(root)
        expect(errorOf(root)).toBe(message)
        expect(onclose).not.toHaveBeenCalled()
        expect(onsaved).not.toHaveBeenCalled()
        expect(mocks.alertToast).not.toHaveBeenCalled()
    })

    test('the past-time refusal reads as the decided copy', () => {
        expect(text.failPast).toBe('That time has passed. Pick a new one.')
        expect(text.duplicateNote).toBe('You already have this reminder')
    })

    test('a throwing command shows the generic message', async () => {
        mocks.createRemind.mockRejectedValue(new Error('boom'))
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const { root } = await open()
        fill(root, { text: 'x', date: '2027-01-05', time: '08:05' })
        await save(root)
        expect(errorOf(root)).toBe(text.failGeneric)
    })
})

describe('editing', () => {
    const view = { status: 'readable', raw: {}, index: 4, envelope: {} } as unknown as ScheduleView
    const fields = { id: 'r9', conversationId: 'conv-1', date: '2027-02-03', h: 7, m: 0, zone: 'UTC', text: 'Old text', slot: '2027-02-03T07:00', updatedAt: 1 }

    test('starts from the saved fields and sends the edited ones for that view', async () => {
        const { root, onclose } = await open({ editing: { view, fields } })
        expect(root.querySelector<HTMLTextAreaElement>('[data-testid="reminder-text"]')!.value).toBe('Old text')
        expect(root.querySelector<HTMLInputElement>('[data-testid="reminder-date"]')!.value).toBe('2027-02-03')
        expect(root.querySelector<HTMLInputElement>('[data-testid="reminder-time"]')!.value).toBe('07:00')
        fill(root, { text: 'New text', time: '09:45' })
        await save(root)
        expect(mocks.editRemind).toHaveBeenCalledWith(view, { text: 'New text', date: '2027-02-03', h: 9, m: 45 })
        expect(mocks.createRemind).not.toHaveBeenCalled()
        expect(onclose).toHaveBeenCalledTimes(1)
    })

    test.each<[RemindFailureReason, string]>([
        ['absent', text.failAbsent],
        ['not-editable', text.failNotEditable],
        ['edit-failed', text.failListRefused],
        ['past', text.failPast],
    ])('a refusal %s shows its message', async (reason, message) => {
        mocks.editRemind.mockResolvedValue({ ok: false, reason })
        const { root } = await open({ editing: { view, fields } })
        await save(root)
        expect(errorOf(root)).toBe(message)
    })
})

describe('a save the server did not confirm', () => {
    test.each([false, true])('T44 says so instead of saved (duplicate %s)', async (duplicate) => {
        mocks.createRemind.mockResolvedValue({ ok: true, id: 'r1', armed: true, duplicate, notSent: true })
        const { root, onclose } = await open()
        fill(root, { text: 'Call back', date: '2027-01-05', time: '08:05' })
        await save(root)
        expect(mocks.alertToast.mock.calls).toEqual([[text.savedNotSent]])
        expect(onclose).toHaveBeenCalledTimes(1)
    })
})
