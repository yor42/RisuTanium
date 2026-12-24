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

const mocks = vi.hoisted(() => ({
    alertToast: vi.fn(), createRun: vi.fn(), editRun: vi.fn(), prepareRun: vi.fn(),
    scheduleToolHost: vi.fn(), fileOperationsAvailable: vi.fn(), fileOperationLimits: vi.fn(),
    readNote: vi.fn(), lastNote: vi.fn(), lastZone: vi.fn(),
}))
// The runner's zone is a scripted answer, and the page's own zone is pinned, so no row reads the host's zone.
vi.mock('../../ts/process/utility/schedules/nodeRunnerNote', () => ({
    readNodeRunnerNote: mocks.readNote, lastNodeRunnerNote: mocks.lastNote, lastNodeRunnerZone: mocks.lastZone,
}))
vi.mock('../../ts/process/utility/schedules/remindRuntime', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../ts/process/utility/schedules/remindRuntime')>()), localZone: () => 'UTC',
}))
vi.mock('../../ts/alert', () => ({ alertToast: mocks.alertToast }))
vi.mock('../../ts/process/utility/schedules/scheduleToolHost', () => ({
    scheduleToolHost: mocks.scheduleToolHost, fileOperationsAvailable: mocks.fileOperationsAvailable, fileOperationLimits: mocks.fileOperationLimits,
}))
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

async function open(props: { conversationId?: string, editing?: { view: ScheduleView, fields: RunFields, auth?: { tools: boolean, files: boolean } } } = {}): Promise<{ root: HTMLElement, onclose: ReturnType<typeof vi.fn>, onsaved: ReturnType<typeof vi.fn> }> {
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
    mocks.prepareRun.mockResolvedValue({ ok: true, presetName: 'Alpha', caps, assistantName: null })
    mocks.scheduleToolHost.mockResolvedValue(false)
    mocks.fileOperationsAvailable.mockResolvedValue(false)
    mocks.fileOperationLimits.mockResolvedValue({ changes: 20, megabytes: 5 })
    mocks.readNote.mockResolvedValue({ kind: 'not-node' })
    mocks.lastNote.mockReturnValue(null)
    mocks.lastZone.mockReturnValue(null)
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

describe('T3b-14 the tool switches', () => {
    const view = { status: 'readable', raw: {}, index: 4, envelope: {} } as unknown as ScheduleView
    const fields: RunFields = { id: 'r9', conversationId: 'conv-1', presetId: 'p1', text: 'Old text', h: 7, m: 0, repeat: { kind: 'daily' } }
    const toolsFields: RunFields = { ...fields, tools: true, onException: 'skip' }
    const switchOf = (root: HTMLElement, testid: string): HTMLInputElement | null => root.querySelector<HTMLInputElement>(`[data-testid="${testid}"] input[type="checkbox"]`)
    const exception = (root: HTMLElement, value: string): HTMLInputElement => root.querySelector<HTMLInputElement>(`[data-testid="schedule-run-exception-${value}"]`)!
    const toolHost = (assistantName: string | null = 'Ada'): void => {
        mocks.scheduleToolHost.mockResolvedValue(true)
        mocks.prepareRun.mockResolvedValue({ ok: true, presetName: 'Alpha', caps, assistantName })
    }
    const toggle = async (input: HTMLInputElement): Promise<void> => {
        input.click()
        await settle()
    }

    test('a page that is no tool host shows no switch and Save sends exactly the input of before', async () => {
        const { root } = await open()
        for (const id of ['schedule-run-tools', 'schedule-run-exceptions', 'schedule-run-files', 'schedule-run-tools-off']) {
            expect(root.querySelector(`[data-testid="${id}"]`)).toBeNull()
        }
        fill(root, { text: 'x', time: '08:05' })
        await save(root)
        expect(Object.keys(mocks.createRun.mock.calls[0][0]).sort()).toEqual(['conversationId', 'h', 'm', 'repeat', 'text'])
    })

    test('a page that is no tool host shows no switch even when the conversation has an assistant', async () => {
        mocks.prepareRun.mockResolvedValue({ ok: true, presetName: 'Alpha', caps, assistantName: 'Ada' })
        const { root } = await open()
        expect(root.querySelector('[data-testid="schedule-run-tools"]')).toBeNull()
        expect(root.querySelector('[data-testid="schedule-run-exceptions"]')).toBeNull()
        fill(root, { text: 'x', time: '08:05' })
        await save(root)
        expect(mocks.createRun.mock.calls[0][0]).not.toHaveProperty('authority')
    })

    test('a tool host with no assistant shows no switch for a run without tools', async () => {
        toolHost(null)
        const { root } = await open()
        expect(root.querySelector('[data-testid="schedule-run-tools"]')).toBeNull()
        expect(root.querySelector('[data-testid="schedule-run-tools-off"]')).toBeNull()
        fill(root, { text: 'x', time: '08:05' })
        await save(root)
        expect(mocks.createRun.mock.calls[0][0]).not.toHaveProperty('authority')
    })

    test('Save stays disabled until the seam has answered, then is enabled', async () => {
        let answer: (value: boolean) => void = () => {}
        mocks.scheduleToolHost.mockReturnValue(new Promise<boolean>((resolve) => { answer = resolve }))
        const { root } = await open()
        expect(saveButton(root).disabled).toBe(true)
        answer(false)
        await settle()
        expect(saveButton(root).disabled).toBe(false)
    })

    test('a throwing seam answers false and enables Save', async () => {
        mocks.scheduleToolHost.mockRejectedValue(new Error('no store'))
        const { root } = await open()
        expect(saveButton(root).disabled).toBe(false)
        expect(root.querySelector('[data-testid="schedule-run-tools"]')).toBeNull()
    })

    test('a tool host with an assistant shows the switch with the assistant named, and the exception options disabled while tools is off', async () => {
        toolHost()
        const { root } = await open()
        expect(switchOf(root, 'schedule-run-tools')!.checked).toBe(false)
        expect(root.querySelector('[data-testid="schedule-run-tools-note"]')!.textContent).toBe(
            'Nobody is present when it runs. It uses the tool permissions Ada has in its settings on this server. A restore clears these permissions, and the run stays off until you turn it on again.',
        )
        expect(text.cardToolsNote('Ada')).toContain('Ada')
        for (const value of ['deny', 'skip', 'notify']) {
            expect(exception(root, value).disabled).toBe(true)
        }
        expect(root.querySelector('[data-testid="schedule-run-files"]')).toBeNull()
        fill(root, { text: 'x', time: '08:05' })
        await save(root)
        expect(mocks.createRun).toHaveBeenCalledTimes(1)
        expect(mocks.createRun.mock.calls[0][0].authority).toEqual({ tools: false, files: false, onException: 'deny' })
    })

    test('turning tools on and picking notify sends that authority once', async () => {
        toolHost()
        const { root } = await open()
        await toggle(switchOf(root, 'schedule-run-tools')!)
        expect(exception(root, 'notify').disabled).toBe(false)
        await toggle(exception(root, 'notify'))
        fill(root, { text: 'x', time: '08:05' })
        await save(root)
        expect(mocks.createRun).toHaveBeenCalledTimes(1)
        expect(mocks.createRun.mock.calls[0][0].authority).toEqual({ tools: true, files: false, onException: 'notify' })
    })

    test('File operations is absent while the seam says unavailable and sends files false', async () => {
        toolHost()
        const { root } = await open()
        await toggle(switchOf(root, 'schedule-run-tools')!)
        expect(root.querySelector('[data-testid="schedule-run-files"]')).toBeNull()
        fill(root, { text: 'x', time: '08:05' })
        await save(root)
        expect(mocks.createRun.mock.calls[0][0].authority.files).toBe(false)
    })

    test('T3b-34 (NR) a seam that rejects counts as unavailable: no File operations switch and files false', async () => {
        toolHost()
        mocks.fileOperationsAvailable.mockRejectedValue(new Error('seam'))
        const { root } = await open()
        await toggle(switchOf(root, 'schedule-run-tools')!)
        expect(root.querySelector('[data-testid="schedule-run-files"]')).toBeNull()
        fill(root, { text: 'x', time: '08:05' })
        await save(root)
        expect(mocks.createRun.mock.calls[0][0].authority.files).toBe(false)
    })

    test('T3b-34 (NR) Save waits for the file-operations answer, so an edit that holds files cannot be saved without it', async () => {
        toolHost()
        let answer: (value: boolean) => void = () => { }
        mocks.fileOperationsAvailable.mockReturnValue(new Promise<boolean>((resolve) => { answer = resolve }))
        const { root } = await open({ editing: { view, fields: toolsFields, auth: { tools: true, files: true } } })
        expect(saveButton(root).disabled).toBe(true)
        answer(true)
        await settle()
        expect(saveButton(root).disabled).toBe(false)
        await save(root)
        expect(mocks.editRun.mock.calls[0][1].authority).toEqual({ tools: true, files: true, onException: 'skip' })
    })

    test('File operations, when available, is disabled while tools is off, states the limits when on, and tools off sends files false', async () => {
        toolHost()
        mocks.fileOperationsAvailable.mockResolvedValue(true)
        mocks.fileOperationLimits.mockResolvedValue({ changes: 20, megabytes: 5 })
        const { root } = await open()
        expect(switchOf(root, 'schedule-run-files')!.disabled).toBe(true)
        await toggle(switchOf(root, 'schedule-run-tools')!)
        expect(switchOf(root, 'schedule-run-files')!.disabled).toBe(false)
        expect(root.querySelector('[data-testid="schedule-run-files-limits"]')).toBeNull()
        await toggle(switchOf(root, 'schedule-run-files')!)
        expect(root.querySelector('[data-testid="schedule-run-files-limits"]')!.textContent).toBe(text.cardFilesLimits(20, 5))
        fill(root, { text: 'x', time: '08:05' })
        await save(root)
        expect(mocks.createRun.mock.calls[0][0].authority).toEqual({ tools: true, files: true, onException: 'deny' })
        mocks.createRun.mockClear()
        await toggle(switchOf(root, 'schedule-run-tools')!)
        await save(root)
        expect(mocks.createRun.mock.calls[0][0].authority).toEqual({ tools: false, files: false, onException: 'deny' })
    })

    test('the file limits line is singular for one change', () => {
        expect(text.cardFilesLimits(1, 5)).toContain('1 file change per run')
        expect(text.cardFilesLimits(2, 5)).toContain('2 file changes per run')
    })

    test('an edit starts from the item and the arm: tools on, the stored exception, files from the arm', async () => {
        toolHost()
        mocks.fileOperationsAvailable.mockResolvedValue(true)
        const { root } = await open({ editing: { view, fields: toolsFields, auth: { tools: true, files: true } } })
        expect(switchOf(root, 'schedule-run-tools')!.checked).toBe(true)
        expect(switchOf(root, 'schedule-run-files')!.checked).toBe(true)
        expect(exception(root, 'skip').checked).toBe(true)
        await save(root)
        expect(mocks.editRun.mock.calls[0][1].authority).toEqual({ tools: true, files: true, onException: 'skip' })
    })

    test('MC-15311 a non-tool host with a tools item shows one "Use tools" switch, on, and no other tool controls', async () => {
        const { root } = await open({ editing: { view, fields: toolsFields } })
        const only = switchOf(root, 'schedule-run-tools-off')!
        expect(only.checked).toBe(true)
        expect(only.disabled).toBe(false)
        expect(root.querySelector('[data-testid="schedule-run-tools-off"]')!.textContent).toContain(text.cardToolsOffLabel)
        expect(root.querySelector('[data-testid="schedule-run-tools-off"]')!.textContent).toContain(
            "This device can't run tools, so this run is skipped here until you turn this off.",
        )
        expect(root.querySelector('[data-testid="schedule-run-tools-off"]')!.textContent).not.toContain(text.cardToolsOffNoteNoAssistant)
        expect(root.querySelector('[data-testid="schedule-run-tools"]')).toBeNull()
        expect(root.querySelector('[data-testid="schedule-run-files"]')).toBeNull()
        expect(root.querySelector('[data-testid="schedule-run-exceptions"]')).toBeNull()
        expect(root.querySelectorAll('input[type="checkbox"]')).toHaveLength(1)
    })

    test('MC-15311 leaving the switch on sends no authority', async () => {
        const { root } = await open({ editing: { view, fields: toolsFields } })
        await save(root)
        expect(mocks.editRun.mock.calls[0][1]).not.toHaveProperty('authority')
    })

    test('MC-15311 turning it off sends the removal authority and it cannot be turned back on', async () => {
        const { root } = await open({ editing: { view, fields: toolsFields } })
        await toggle(switchOf(root, 'schedule-run-tools-off')!)
        expect(switchOf(root, 'schedule-run-tools-off')!.checked).toBe(false)
        expect(switchOf(root, 'schedule-run-tools-off')!.disabled).toBe(true)
        await toggle(switchOf(root, 'schedule-run-tools-off')!)
        expect(switchOf(root, 'schedule-run-tools-off')!.checked).toBe(false)
        await save(root)
        expect(mocks.editRun.mock.calls[0][1].authority).toEqual({ tools: false, files: false, onException: 'deny' })
    })

    test('MC-15311 a non-tool host with an item without tools shows no switch', async () => {
        const { root } = await open({ editing: { view, fields } })
        expect(root.querySelector('[data-testid="schedule-run-tools-off"]')).toBeNull()
        expect(root.querySelector('[data-testid="schedule-run-tools"]')).toBeNull()
    })

    test('MC-15311 a tool host whose conversation has no assistant shows the same single switch for a tools item', async () => {
        toolHost(null)
        const { root } = await open({ editing: { view, fields: toolsFields } })
        expect(switchOf(root, 'schedule-run-tools-off')!.checked).toBe(true)
        expect(root.querySelector('[data-testid="schedule-run-tools"]')).toBeNull()
        const note = root.querySelector('[data-testid="schedule-run-tools-off"]')!.textContent
        expect(note).toContain("This conversation has no assistant, so tool permissions can't be set here. Turn this off to run the schedule without tools.")
        expect(note).not.toContain(text.cardToolsOffNote)
        await toggle(switchOf(root, 'schedule-run-tools-off')!)
        await save(root)
        expect(mocks.editRun.mock.calls[0][1].authority).toEqual({ tools: false, files: false, onException: 'deny' })
    })

    test('MC-15311 a tool host whose preview failed shows the single switch without claiming the conversation has no assistant', async () => {
        toolHost(null)
        mocks.prepareRun.mockResolvedValue({ ok: false, reason: 'no-model' })
        const { root } = await open({ editing: { view, fields: toolsFields } })
        expect(switchOf(root, 'schedule-run-tools-off')!.checked).toBe(true)
        const note = root.querySelector('[data-testid="schedule-run-tools-off"]')!.textContent
        expect(note).not.toContain(text.cardToolsOffNoteNoAssistant)
        expect(note).not.toContain(text.cardToolsOffNote)
    })

    test('MC-15311 a tool host with an assistant shows the full controls, not the single switch', async () => {
        toolHost()
        const { root } = await open({ editing: { view, fields: toolsFields } })
        expect(root.querySelector('[data-testid="schedule-run-tools"]')).not.toBeNull()
        expect(root.querySelector('[data-testid="schedule-run-tools-off"]')).toBeNull()
    })
})

/**
 * T4-26 T4-28: on a Node page the card reads times in the zone the server's runner reports. The clock is fixed at
 * 2026-06-01T12:00Z and the page's own zone is UTC, so the defaults one hour ahead are 13:00Z read in each zone. A card that read
 * the host's clock would give one answer for every zone, so at least one of each pair below fails on every host.
 */
describe('T4-26 the runner zone', () => {
    type PairedNote = { kind: 'paired', offline: boolean, zone: string | null, zoneRejected: string | null }
    const known = (zone: string): PairedNote => ({ kind: 'paired', offline: false, zone, zoneRejected: null })
    const timeOf = (root: HTMLElement): string => root.querySelector<HTMLInputElement>('[data-testid="schedule-run-time"]')!.value
    const dateOf = (root: HTMLElement): string => root.querySelector<HTMLInputElement>('[data-testid="schedule-run-date"]')!.value
    const zoneLine = (root: HTMLElement): string | undefined => root.querySelector('[data-testid="schedule-run-zone"]')?.textContent ?? undefined
    const editFields: RunFields = { id: 'r9', conversationId: 'conv-1', presetId: 'p1', text: 'Old text', h: 9, m: 30, repeat: { kind: 'daily' } }
    const view = { status: 'readable', raw: {}, index: 0, envelope: { id: 'r9' } } as unknown as ScheduleView

    function answerWith(note: PairedNote | { kind: 'unknown' }): void {
        mocks.readNote.mockResolvedValue(note)
        mocks.lastNote.mockReturnValue(note.kind === 'paired' ? note : null)
        mocks.lastZone.mockReturnValue(note.kind === 'paired' ? note.zone : null)
    }

    beforeEach(() => {
        vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 5, 1, 12, 0))
    })

    afterEach(() => {
        vi.restoreAllMocks()
    })

    test('the default time is the wall clock one hour ahead in the runner zone', async () => {
        answerWith(known('Asia/Kathmandu'))
        expect(timeOf((await open()).root)).toBe('18:45')
        for (const component of mounted.splice(0)) unmount(component)
        document.body.replaceChildren()
        answerWith(known('America/St_Johns'))
        expect(timeOf((await open()).root)).toBe('10:30')
    })

    test('with no runner zone the default is the page zone', async () => {
        expect(timeOf((await open()).root)).toBe('13:00')
    })

    test('the line names the zone, or says it is unknown, or says the page cannot use it; none off Node pages', async () => {
        answerWith(known('Asia/Kathmandu'))
        expect(zoneLine((await open()).root)).toBe(text.nodeTimeZone('Asia/Kathmandu'))
        for (const component of mounted.splice(0)) unmount(component)
        document.body.replaceChildren()

        mocks.readNote.mockResolvedValue({ kind: 'paired', offline: false, zone: null, zoneRejected: null })
        mocks.lastNote.mockReturnValue({ kind: 'paired', offline: false, zone: null, zoneRejected: null })
        mocks.lastZone.mockReturnValue(null)
        expect(zoneLine((await open()).root)).toBe(text.nodeZoneUnknown('UTC'))
        for (const component of mounted.splice(0)) unmount(component)
        document.body.replaceChildren()

        mocks.readNote.mockResolvedValue({ kind: 'paired', offline: false, zone: null, zoneRejected: 'Not/AZone' })
        mocks.lastNote.mockReturnValue({ kind: 'paired', offline: false, zone: null, zoneRejected: 'Not/AZone' })
        expect(zoneLine((await open()).root)).toBe(text.nodeZoneUnsupported('Not/AZone', 'UTC'))
        for (const component of mounted.splice(0)) unmount(component)
        document.body.replaceChildren()

        mocks.readNote.mockResolvedValue({ kind: 'unknown' })
        mocks.lastNote.mockReturnValue(null)
        expect(zoneLine((await open()).root)).toBe(text.nodeZoneUnknown('UTC'))
        for (const component of mounted.splice(0)) unmount(component)
        document.body.replaceChildren()

        mocks.readNote.mockResolvedValue({ kind: 'not-node' })
        expect(zoneLine((await open()).root)).toBeUndefined()
    })

    test('T4-28 an unknown zone leaves the page zone in the defaults and the line names it', async () => {
        mocks.readNote.mockResolvedValue({ kind: 'paired', offline: false, zone: null, zoneRejected: null })
        mocks.lastNote.mockReturnValue({ kind: 'paired', offline: false, zone: null, zoneRejected: null })
        const { root } = await open()
        expect(timeOf(root)).toBe('13:00')
        expect(zoneLine(root)).toBe(text.nodeZoneUnknown('UTC'))
    })

    test('a late answer moves an untouched time and once date, and never a typed time', async () => {
        let answer: (note: PairedNote) => void = () => { }
        mocks.readNote.mockReturnValue(new Promise<PairedNote>((resolve) => { answer = resolve }))
        const { root } = await open()
        expect(timeOf(root)).toBe('13:00')
        await pickRepeat(root, 'once')
        expect(dateOf(root)).toBe('2026-06-01')
        const note = known('Pacific/Kiritimati')
        mocks.lastNote.mockReturnValue(note)
        mocks.lastZone.mockReturnValue(note.zone)
        answer(note)
        await settle()
        expect(timeOf(root)).toBe('03:00')
        expect(dateOf(root)).toBe('2026-06-02')
    })

    test('a time the person typed is not rewritten by a late answer; neither is a typed date', async () => {
        let answer: (note: PairedNote) => void = () => { }
        mocks.readNote.mockReturnValue(new Promise<PairedNote>((resolve) => { answer = resolve }))
        const { root } = await open()
        await pickRepeat(root, 'once')
        fill(root, { time: '07:15', date: '2027-01-05' })
        const note = known('Pacific/Kiritimati')
        mocks.lastNote.mockReturnValue(note)
        mocks.lastZone.mockReturnValue(note.zone)
        answer(note)
        await settle()
        expect(timeOf(root)).toBe('07:15')
        expect(dateOf(root)).toBe('2027-01-05')
    })

    test('an edited run keeps its stored time whatever the runner zone, and a stored once date', async () => {
        answerWith(known('Pacific/Kiritimati'))
        const { root } = await open({ editing: { view, fields: editFields } })
        expect(timeOf(root)).toBe('09:30')
        for (const component of mounted.splice(0)) unmount(component)
        document.body.replaceChildren()
        const onceFields: RunFields = { ...editFields, repeat: { kind: 'once', date: '2027-02-03' } }
        const second = await open({ editing: { view, fields: onceFields } })
        expect(timeOf(second.root)).toBe('09:30')
        expect(dateOf(second.root)).toBe('2027-02-03')
    })

    test('editing a daily run and switching to once gives the date in the runner zone', async () => {
        answerWith(known('Pacific/Kiritimati'))
        const { root } = await open({ editing: { view, fields: editFields } })
        await pickRepeat(root, 'once')
        expect(dateOf(root)).toBe('2026-06-02')
    })

    test('the fallback once date of an edited run is in the runner zone from the first paint, before any answer returns', async () => {
        mocks.readNote.mockReturnValue(new Promise(() => { }))
        mocks.lastZone.mockReturnValue('Pacific/Kiritimati')
        const { root } = await open({ editing: { view, fields: editFields } })
        await pickRepeat(root, 'once')
        expect(dateOf(root)).toBe('2026-06-02')
    })
})
