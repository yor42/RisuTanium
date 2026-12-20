// @vitest-environment jsdom

/**
 * The set-time card: the fields it sends per repeat kind, the weekly day toggles and their one-day minimum, the message of every
 * refusal, Save calling create or edit then toasting and closing, the "Runs with" line from `prepareRun` in every mode, and the
 * busy guard on Save.
 *
 * MOCKED: `alert` (a recording toast) and the three commands (scripted results). The card, the week strip, the copy lookups and
 * the shared button are real.
 *
 * Labels: (G) guard over a new component.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { RunFailureReason, RunFields } from '../../ts/process/utility/schedules/runCommands'
import type { ScheduleView } from '../../ts/process/utility/schedules/scheduleList'

const mocks = vi.hoisted(() => ({ alertToast: vi.fn(), createRun: vi.fn(), editRun: vi.fn(), prepareRun: vi.fn() }))
vi.mock('../../ts/alert', () => ({ alertToast: mocks.alertToast }))
vi.mock('../../ts/process/utility/schedules/runCommands', () => ({ createRun: mocks.createRun, editRun: mocks.editRun, prepareRun: mocks.prepareRun }))

import { language } from '../../lang'
import ScheduleRunCard from './ScheduleRunCard.svelte'

const text = language.scheduledRuns
const caps = { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 3 }
const mounted: Array<ReturnType<typeof mount>> = []

async function settle(): Promise<void> {
    for (let round = 0; round < 4; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

async function open(props: { conversationId?: string, editing?: { view: ScheduleView, fields: RunFields } } = {}): Promise<{ root: HTMLElement, onclose: ReturnType<typeof vi.fn>, onsaved: ReturnType<typeof vi.fn> }> {
    const onclose = vi.fn()
    const onsaved = vi.fn()
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(ScheduleRunCard, { target, props: { conversationId: 'conv-1', onclose, onsaved, ...props } }))
    await settle()
    return { root: target, onclose, onsaved }
}

function fill(root: HTMLElement, values: { text?: string, date?: string, time?: string }): void {
    for (const [id, value] of Object.entries({ 'schedule-run-text': values.text, 'schedule-run-date': values.date, 'schedule-run-time': values.time })) {
        if (value === undefined) continue
        const input = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-testid="${id}"]`)!
        input.value = value
        input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    flushSync()
}

async function pickRepeat(root: HTMLElement, kind: string): Promise<void> {
    root.querySelector<HTMLInputElement>(`[data-testid="schedule-run-repeat-${kind}"]`)!.click()
    await settle()
}

const saveButton = (root: HTMLElement): HTMLButtonElement => [...root.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === text.cardSave)!

async function save(root: HTMLElement): Promise<void> {
    saveButton(root).click()
    await settle()
}

const errorOf = (root: HTMLElement): string | undefined => root.querySelector('[data-testid="schedule-run-error"]')?.textContent ?? undefined
const dayButton = (root: HTMLElement, day: number): HTMLButtonElement => root.querySelector<HTMLButtonElement>(`[data-testid="week-picker"] button[data-day="${day}"]`)!

beforeEach(() => {
    vi.clearAllMocks()
    mocks.createRun.mockResolvedValue({ ok: true, id: 'r1', armed: true })
    mocks.editRun.mockResolvedValue({ ok: true, armed: true })
    mocks.prepareRun.mockResolvedValue({ ok: true, presetName: 'Alpha', caps })
})

afterEach(() => {
    for (const component of mounted.splice(0)) unmount(component)
    document.body.replaceChildren()
})

describe('creating', () => {
    test('sends the conversation id, the text, the split time and a daily repeat by default, then toasts, reports and closes', async () => {
        const { root, onclose, onsaved } = await open({ conversationId: 'saved-77' })
        fill(root, { text: 'Summarize', time: '08:05' })
        await save(root)
        expect(mocks.createRun).toHaveBeenCalledWith({ conversationId: 'saved-77', text: 'Summarize', h: 8, m: 5, repeat: { kind: 'daily' } })
        expect(mocks.alertToast).toHaveBeenCalledWith(text.saved)
        expect(onsaved).toHaveBeenCalledTimes(1)
        expect(onclose).toHaveBeenCalledTimes(1)
    })

    test('a run saved without an arm says so', async () => {
        mocks.createRun.mockResolvedValue({ ok: true, id: 'r1', armed: false })
        const { root, onclose } = await open()
        fill(root, { text: 'x', time: '08:05' })
        await save(root)
        expect(mocks.alertToast).toHaveBeenCalledWith(text.savedNotArmed)
        expect(onclose).toHaveBeenCalledTimes(1)
    })

    test.each([
        ['weekdays', { kind: 'weekdays' }],
        ['daily', { kind: 'daily' }],
    ])('the %s repeat sends only its kind', async (kind, repeat) => {
        const { root } = await open()
        fill(root, { text: 'x', time: '08:05' })
        await pickRepeat(root, kind)
        await save(root)
        expect(mocks.createRun.mock.calls[0][0].repeat).toEqual(repeat)
    })

    test('once shows the date input and sends it; the other kinds hide it', async () => {
        const { root } = await open()
        expect(root.querySelector('[data-testid="schedule-run-date"]')).toBeNull()
        await pickRepeat(root, 'once')
        fill(root, { text: 'x', time: '08:05', date: '2027-01-05' })
        await save(root)
        expect(mocks.createRun.mock.calls[0][0].repeat).toEqual({ kind: 'once', date: '2027-01-05' })
    })

    test('once with an empty date is refused before any command', async () => {
        const { root, onclose } = await open()
        await pickRepeat(root, 'once')
        fill(root, { text: 'x', date: '' })
        await save(root)
        expect(errorOf(root)).toBe(text.failInvalidTime)
        expect(mocks.createRun).not.toHaveBeenCalled()
        expect(onclose).not.toHaveBeenCalled()
    })

    test('an empty time is refused before any command', async () => {
        const { root } = await open()
        fill(root, { text: 'x', time: '' })
        await save(root)
        expect(errorOf(root)).toBe(text.failInvalidTime)
        expect(mocks.createRun).not.toHaveBeenCalled()
    })

    test('the repeat control is a radio group of the four kinds', async () => {
        const { root } = await open()
        const group = root.querySelector('[role="radiogroup"]')!
        expect([...group.querySelectorAll<HTMLInputElement>('input[type="radio"]')].map((radio) => radio.value)).toEqual(['once', 'daily', 'weekdays', 'weekly'])
        expect(group.querySelector<HTMLInputElement>('input[value="daily"]')!.checked).toBe(true)
    })

    test.each<[RunFailureReason, string]>([
        ['empty-text', text.failEmptyText],
        ['text-too-long', text.failTextTooLong],
        ['invalid-time', text.failInvalidTime],
        ['invalid-days', text.failInvalidDays],
        ['past', text.failPast],
        ['too-soon', text.failTooSoon],
        ['conversation-gone', text.failConversationGone],
        ['no-preset', text.failNoPreset],
        ['assistant', text.failAssistant],
        ['no-model', text.failNoModel],
        ['state-unreadable', text.failStateUnreadable],
        ['sealed', text.failSealed],
        ['arm-failed', text.failArmFailed],
        ['list-refused', text.failListRefused],
    ])('a refusal %s shows its message and keeps the card open', async (reason, message) => {
        mocks.createRun.mockResolvedValue({ ok: false, reason })
        const { root, onclose, onsaved } = await open()
        fill(root, { text: 'x', time: '08:05' })
        await save(root)
        const alert = root.querySelector('[data-testid="schedule-run-error"]')!
        expect(alert.getAttribute('role')).toBe('alert')
        expect(errorOf(root)).toBe(message)
        expect(onclose).not.toHaveBeenCalled()
        expect(onsaved).not.toHaveBeenCalled()
        expect(mocks.alertToast).not.toHaveBeenCalled()
    })

    test('a max-schedules refusal names the limit it carries, even when the preview was refused', async () => {
        mocks.prepareRun.mockResolvedValue({ ok: false, reason: 'no-model' })
        mocks.createRun.mockResolvedValue({ ok: false, reason: 'max-schedules', max: 5 })
        const { root } = await open()
        fill(root, { text: 'x', time: '08:05' })
        await save(root)
        expect(errorOf(root)).toBe(text.failMaxSchedules(5))
        expect(errorOf(root)).not.toBe(text.failMaxSchedules(0))
    })

    test('a preset refusal shows the preset text', async () => {
        mocks.createRun.mockResolvedValue({ ok: false, reason: 'preset-refused', presetText: 'Pick another preset' })
        const { root } = await open()
        fill(root, { text: 'x', time: '08:05' })
        await save(root)
        expect(errorOf(root)).toBe('Pick another preset')
    })

    test('a throwing command shows the generic message', async () => {
        mocks.createRun.mockRejectedValue(new Error('boom'))
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const { root } = await open()
        fill(root, { text: 'x', time: '08:05' })
        await save(root)
        expect(errorOf(root)).toBe(text.failGeneric)
    })
})

describe('weekly days', () => {
    test('toggling sets aria-pressed, sends the sorted days, and a toggle off removes one', async () => {
        const { root } = await open()
        fill(root, { text: 'x', time: '08:05' })
        await pickRepeat(root, 'weekly')
        for (const day of [5, 1, 3]) {
            dayButton(root, day).click()
            await settle()
        }
        expect(dayButton(root, 1).getAttribute('aria-pressed')).toBe('true')
        expect(dayButton(root, 2).getAttribute('aria-pressed')).toBe('false')
        dayButton(root, 3).click()
        await settle()
        expect(dayButton(root, 3).getAttribute('aria-pressed')).toBe('false')
        await save(root)
        expect(mocks.createRun.mock.calls[0][0].repeat).toEqual({ kind: 'weekly', days: [1, 5] })
    })

    test('no day is refused before any command with the days message', async () => {
        const { root } = await open()
        fill(root, { text: 'x', time: '08:05' })
        await pickRepeat(root, 'weekly')
        await save(root)
        expect(errorOf(root)).toBe(text.failInvalidDays)
        expect(mocks.createRun).not.toHaveBeenCalled()
    })

    // jsdom has no layout, so this pins the classes that keep the week on one line in a card narrower than seven 44 px
    // squares, as the schedule cards are on a 360 CSS px phone.
    test('the seven toggles sit in one seven-column row, each 44 px high with no minimum width', async () => {
        const { root } = await open()
        await pickRepeat(root, 'weekly')
        const picker = root.querySelector<HTMLElement>('[data-testid="week-picker"]')!
        expect(picker.classList.contains('grid')).toBe(true)
        expect(picker.classList.contains('grid-cols-7')).toBe(true)
        expect(picker.classList.contains('flex-wrap')).toBe(false)
        const buttons = Array.from(picker.querySelectorAll<HTMLButtonElement>('button'))
        expect(buttons).toHaveLength(7)
        for (const button of buttons) {
            expect(button.classList.contains('min-h-11')).toBe(true)
            expect(button.classList.contains('min-w-11')).toBe(false)
        }
    })
})

describe('runs with', () => {
    test('a new run shows the preset and the limits from prepareRun', async () => {
        const { root } = await open({ conversationId: 'conv-9' })
        expect(mocks.prepareRun).toHaveBeenCalledWith('conv-9')
        const line = root.querySelector('[data-testid="schedule-run-runs-with"]')!.textContent!
        expect(line).toContain(text.runsWith('Alpha'))
        expect(line).toContain(text.limitsInForce(1000, 5))
    })

    test('an edit and Turn on again show the preset Save will store, not the stored one', async () => {
        mocks.prepareRun.mockResolvedValue({ ok: true, presetName: 'Refreshed', caps })
        const view = { status: 'readable', raw: {}, index: 0, envelope: {} } as unknown as ScheduleView
        const fields: RunFields = { id: 'r9', conversationId: 'conv-1', presetId: 'old', text: 'Old', h: 7, m: 0, repeat: { kind: 'daily' } }
        const { root } = await open({ editing: { view, fields } })
        expect(mocks.prepareRun).toHaveBeenCalledWith('conv-1')
        const line = root.querySelector('[data-testid="schedule-run-runs-with"]')!.textContent!
        expect(line).toContain(text.runsWith('Refreshed'))
        expect(line).not.toContain('old')
    })

    test('a refused preview shows its message and hides the line', async () => {
        mocks.prepareRun.mockResolvedValue({ ok: false, reason: 'no-preset' })
        const { root } = await open()
        expect(root.querySelector('[data-testid="schedule-run-runs-with"]')).toBeNull()
        expect(errorOf(root)).toBe(text.failNoPreset)
    })
})

describe('editing', () => {
    const view = { status: 'readable', raw: {}, index: 4, envelope: {} } as unknown as ScheduleView
    const fields: RunFields = { id: 'r9', conversationId: 'conv-1', presetId: 'p1', text: 'Old text', h: 7, m: 0, repeat: { kind: 'weekly', days: [2, 4] } }

    test('starts from the saved fields and sends the edited ones for that view', async () => {
        const { root, onclose } = await open({ editing: { view, fields } })
        expect(root.querySelector<HTMLTextAreaElement>('[data-testid="schedule-run-text"]')!.value).toBe('Old text')
        expect(root.querySelector<HTMLInputElement>('[data-testid="schedule-run-time"]')!.value).toBe('07:00')
        expect(root.querySelector<HTMLInputElement>('[data-testid="schedule-run-repeat-weekly"]')!.checked).toBe(true)
        expect(dayButton(root, 2).getAttribute('aria-pressed')).toBe('true')
        fill(root, { text: 'New text', time: '09:45' })
        await save(root)
        expect(mocks.editRun).toHaveBeenCalledWith(view, { text: 'New text', h: 9, m: 45, repeat: { kind: 'weekly', days: [2, 4] } })
        expect(mocks.createRun).not.toHaveBeenCalled()
        expect(onclose).toHaveBeenCalledTimes(1)
    })

    test.each<[RunFailureReason, string]>([
        ['absent', text.failAbsent],
        ['not-editable', text.failNotEditable],
        ['edit-failed', text.failEditFailed],
        ['past', text.failPast],
    ])('a refusal %s shows its message', async (reason, message) => {
        mocks.editRun.mockResolvedValue({ ok: false, reason })
        const { root } = await open({ editing: { view, fields } })
        await save(root)
        expect(errorOf(root)).toBe(message)
    })
})

describe('the busy guard', () => {
    test('two Save clicks while the command is pending make one call, Save is disabled meanwhile', async () => {
        let release: (value: unknown) => void = () => {}
        mocks.createRun.mockReturnValue(new Promise((resolve) => { release = resolve }))
        const { root, onclose } = await open()
        fill(root, { text: 'x', time: '08:05' })
        saveButton(root).click()
        saveButton(root).click()
        await settle()
        expect(mocks.createRun).toHaveBeenCalledTimes(1)
        expect(saveButton(root).disabled).toBe(true)
        release({ ok: true, id: 'r1', armed: true })
        await settle()
        expect(onclose).toHaveBeenCalledTimes(1)
    })

    test('Save is enabled again after a refusal', async () => {
        mocks.createRun.mockResolvedValue({ ok: false, reason: 'arm-failed' })
        const { root } = await open()
        fill(root, { text: 'x', time: '08:05' })
        await save(root)
        expect(saveButton(root).disabled).toBe(false)
        await save(root)
        expect(mocks.createRun).toHaveBeenCalledTimes(2)
    })
})
