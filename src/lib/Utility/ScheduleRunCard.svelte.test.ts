// @vitest-environment jsdom

/**
 * The set-time card: the fields it sends per repeat kind, the weekly day toggles and their one-day minimum, the message of every
 * refusal, Save calling create or edit then toasting and closing, the "Runs with" line from `prepareRun` in every mode, and the
 * busy guard on Save.
 *
 * MOCKED: `alert` (a recording toast), the three commands (scripted results), the host seams, and what the server library's writers
 * need of the page (the database holder, the platform flags, the vault). The card, its server list, the week strip, the copy
 * lookups, the shared button and the library's record writers are real.
 *
 * Labels: (G) guard over a new component.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi, type Mock } from 'vitest'
import type { Database } from '../../ts/storage/database.svelte'
import type { RunFailureReason, RunFields } from '../../ts/process/utility/schedules/runCommands'
import type { ScheduleView } from '../../ts/process/utility/schedules/scheduleList'
import type { ScheduleArmAuth } from '../../ts/process/utility/schedules/scheduleState'

const mocks = vi.hoisted(() => ({
    alertToast: vi.fn(), createRun: vi.fn(), editRun: vi.fn(), prepareRun: vi.fn(), battery: vi.fn(async () => {}),
    scheduleToolHost: vi.fn(), fileOperationsAvailable: vi.fn(), fileOperationLimits: vi.fn(),
    libraryServersAvailable: vi.fn(), libraryPrivateAllowed: vi.fn(), pauseAvailable: vi.fn(),
    fileOperationFolders: vi.fn(), serverUndoLimits: vi.fn(), scheduleHostKind: vi.fn(), getAllowPrivate: vi.fn(), hasServerLanConsent: vi.fn(),
    page: { isMobile: false, isTauri: false },
    readNote: vi.fn(), lastNote: vi.fn(), lastZone: vi.fn(),
}))
// The runner's zone is a scripted answer, and the page's own zone is pinned, so no row reads the host's zone.
vi.mock('../../ts/process/utility/schedules/nodeRunnerNote', () => ({
    readNodeRunnerNote: mocks.readNote, lastNodeRunnerNote: mocks.lastNote, lastNodeRunnerZone: mocks.lastZone,
}))
vi.mock('../../ts/process/utility/schedules/remindRuntime', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../ts/process/utility/schedules/remindRuntime')>()), localZone: () => 'UTC',
}))
// The plugin part has its own suite; here a model nobody registered shows its line, so only its place in the card is checked.
vi.mock('../../ts/plugins/apiV3/v3.svelte', () => ({ pluginOfModel: () => null, allowPluginOnServer: vi.fn() }))
vi.mock('../../ts/alert', () => ({
    alertToast: mocks.alertToast, alertInput: vi.fn(async () => ''), alertError: vi.fn(), alertConfirm: vi.fn(async () => false),
    waitUnreadNotice: vi.fn(async () => {}),
}))
vi.mock(import('../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selectedCharID: writable(-1), selIdState: { selId: -1 } } as typeof import('../../ts/stores.svelte')
})
vi.mock('../../ts/storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../ts/globalApi.svelte', () => ({
    fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn(), addFetchLog: vi.fn(), fetchLogRedactor: () => (_field: string, value: string) => value,
    // Read only by the real command module, which one row loads for its reading of a stored item.
    readImage: vi.fn(), saveAsset: vi.fn(), loadAsset: vi.fn(), getFileSrc: vi.fn(), downloadFile: vi.fn(),
}))
vi.mock('../../ts/platform', () => ({ get isTauri() { return mocks.page.isTauri }, isNodeServer: true, get isMobile() { return mocks.page.isMobile } }))
vi.mock('../../ts/process/utility/schedules/pageCanNotify', () => ({ pagePostsHere: () => false, markNotificationThrew: vi.fn() }))
vi.mock('../../ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../ts/storage/tauriByteTransport')>()), isAndroidTransport: () => false,
}))
vi.mock('../../ts/process/utility/schedules/scheduleToolHost', () => ({
    scheduleToolHost: mocks.scheduleToolHost, fileOperationsAvailable: mocks.fileOperationsAvailable, fileOperationLimits: mocks.fileOperationLimits,
    libraryServersAvailable: mocks.libraryServersAvailable, libraryPrivateAllowed: mocks.libraryPrivateAllowed, pauseAvailable: mocks.pauseAvailable,
    scheduleHostKind: mocks.scheduleHostKind, fileOperationFolders: mocks.fileOperationFolders, serverUndoLimits: mocks.serverUndoLimits,
}))
vi.mock('../../ts/network/privateNetworkConsent', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../ts/network/privateNetworkConsent')>()), getAllowPrivate: mocks.getAllowPrivate,
}))
vi.mock('../../ts/network/mcpServerNetworkConsent', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../ts/network/mcpServerNetworkConsent')>()), hasServerLanConsent: mocks.hasServerLanConsent,
}))
vi.mock('../../ts/process/utility/schedules/batteryNotice', () => ({ askAboutBattery: mocks.battery }))
vi.mock('../../ts/process/utility/schedules/runCommands', () => ({ createRun: mocks.createRun, editRun: mocks.editRun, prepareRun: mocks.prepareRun }))

import { language } from '../../lang'
import { resetVaultStoreForTest } from '../../ts/connections/keyVaultStore.svelte'
import { defHash } from '../../ts/process/mcp/library/mcpServerHash'
import { addServerRecord, writeOAuthSlotValue, writeServerRecord } from '../../ts/process/mcp/library/mcpServerModel.svelte'
import { addHttp, originOf, pickOf, recordOf } from '../../ts/process/utility/schedules/tests/runServicesRig'
import { pauseNoticesPossible } from '../../ts/process/utility/schedules/pauseNotify'
import { runTimesText } from '../../ts/process/utility/schedules/runCopy'
import { DBState } from '../../ts/stores.svelte'
import ScheduleRunCard from './ScheduleRunCard.svelte'

const text = language.scheduledRuns
const caps = { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 3, lateMinutes: 15 }
const mounted: Array<ReturnType<typeof mount>> = []

async function settle(): Promise<void> {
    for (let round = 0; round < 4; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

async function open(props: { conversationId?: string, editing?: { view: ScheduleView, fields: RunFields, auth?: ScheduleArmAuth } } = {}): Promise<{ root: HTMLElement, onclose: ReturnType<typeof vi.fn>, onsaved: ReturnType<typeof vi.fn> }> {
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
    mocks.serverUndoLimits.mockResolvedValue({ changes: 70, megabytes: 80, days: 9 })
    mocks.fileOperationLimits.mockResolvedValue({ changes: 20, megabytes: 5 })
    mocks.libraryServersAvailable.mockResolvedValue(false)
    mocks.libraryPrivateAllowed.mockResolvedValue(false)
    mocks.pauseAvailable.mockResolvedValue(false)
    mocks.scheduleHostKind.mockResolvedValue('node')
    mocks.getAllowPrivate.mockResolvedValue(false)
    mocks.hasServerLanConsent.mockResolvedValue(false)
    mocks.page.isMobile = false
    resetVaultStoreForTest()
    DBState.db = {} as unknown as Database
    mocks.readNote.mockResolvedValue({ kind: 'not-node' })
    mocks.lastNote.mockReturnValue(null)
    mocks.lastZone.mockReturnValue(null)
})

afterEach(() => {
    for (const component of mounted.splice(0)) unmount(component)
    document.body.replaceChildren()
    vi.unstubAllGlobals()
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
        expect(mocks.battery).toHaveBeenCalledTimes(1)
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

    test('the repeat control is a radio group of the six kinds', async () => {
        const { root } = await open()
        const group = root.querySelector('[role="radiogroup"]')!
        expect([...group.querySelectorAll<HTMLInputElement>('input[type="radio"]')].map((radio) => radio.value)).toEqual(['once', 'daily', 'weekdays', 'weekly', 'hours', 'monthly'])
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

describe('T17 the repeats of several times a day and of a month', () => {
    const testid = (root: HTMLElement, id: string): HTMLElement | null => root.querySelector(`[data-testid="${id}"]`)

    async function choose(root: HTMLElement, id: string, value: number): Promise<void> {
        const select = testid(root, id) as HTMLSelectElement
        select.selectedIndex = [...select.options].findIndex((option) => option.textContent === (id === 'schedule-run-interval' ? text.cardIntervalOption(value) : String(value)))
        select.dispatchEvent(new Event('change', { bubbles: true }))
        await settle()
    }

    async function openHours(time: string, every = 4): Promise<HTMLElement> {
        const { root } = await open()
        fill(root, { text: 'x', time })
        await pickRepeat(root, 'hours')
        await choose(root, 'schedule-run-interval', every)
        return root
    }

    test('saves both kinds, with a default interval of 4 hours', async () => {
        const { root } = await open()
        fill(root, { text: 'x', time: '08:05' })
        await pickRepeat(root, 'hours')
        await save(root)
        expect(mocks.createRun.mock.calls[0][0].repeat).toEqual({ kind: 'hours', every: 4 })
        await choose(root, 'schedule-run-interval', 12)
        await save(root)
        expect(mocks.createRun.mock.calls[1][0].repeat).toEqual({ kind: 'hours', every: 12 })
        await pickRepeat(root, 'monthly')
        await choose(root, 'schedule-run-month-day', 17)
        await save(root)
        expect(mocks.createRun.mock.calls[2][0].repeat).toEqual({ kind: 'monthly', day: 17 })
    })

    test.each<[RunFields['repeat'], string, string]>([
        [{ kind: 'hours', every: 6 }, 'schedule-run-interval', text.cardIntervalOption(6)],
        [{ kind: 'monthly', day: 30 }, 'schedule-run-month-day', '30'],
    ])('an edit of %o starts from the stored value', async (repeat, id, shown) => {
        const view = { status: 'readable', raw: {}, index: 4, envelope: {} } as unknown as ScheduleView
        const fields: RunFields = { id: 'r9', conversationId: 'conv-1', presetId: 'p1', text: 'Old', h: 7, m: 0, repeat }
        const { root } = await open({ editing: { view, fields } })
        const select = testid(root, id) as HTMLSelectElement
        expect(select.options[select.selectedIndex].textContent).toBe(shown)
        await save(root)
        expect(mocks.editRun.mock.calls[0][1].repeat).toEqual(repeat)
    })

    test('the times line follows the time and the interval', async () => {
        const root = await openHours('08:00')
        const line = () => testid(root, 'schedule-run-times')?.textContent
        expect(line()).toBe(text.cardRunsAt(runTimesText([8, 12, 16, 20], 0)))
        fill(root, { time: '09:30' })
        await settle()
        expect(line()).toBe(text.cardRunsAt(runTimesText([9, 13, 17, 21], 30)))
        await choose(root, 'schedule-run-interval', 12)
        expect(line()).toBe(text.cardRunsAt(runTimesText([9, 21], 30)))
        fill(root, { time: '' })
        await settle()
        expect(testid(root, 'schedule-run-times')).toBeNull()
    })

    test.each<[string, string, number, number, number | null]>([
        ['24 runs against a limit of 10', '00:00', 1, 10, 24],
        ['4 runs against a limit of 10', '08:00', 4, 10, null],
        ['10 runs against a limit of 10', '05:00', 2, 10, null],
        ['24 runs with the limit off', '00:00', 1, 0, null],
    ])('the limit line: %s', async (_name, time, every, runsPerDay, runs) => {
        mocks.prepareRun.mockResolvedValue({ ok: true, presetName: 'Alpha', caps: { ...caps, runsPerDay }, assistantName: null })
        const root = await openHours(time, every)
        expect(testid(root, 'schedule-run-over-limit')?.textContent).toBe(runs === null ? undefined : text.cardOverDayLimit(runs, runsPerDay))
    })

    test('the server line shows on a server page with hours only', async () => {
        const root = await openHours('08:00')
        expect(testid(root, 'schedule-run-server-keeps')?.textContent).toBe(text.cardServerKeeps)
        await pickRepeat(root, 'monthly')
        expect(testid(root, 'schedule-run-server-keeps')).toBeNull()
        mocks.scheduleHostKind.mockResolvedValue('desktop')
        expect(testid(await openHours('08:00'), 'schedule-run-server-keeps')).toBeNull()
    })

    test('the shorter-month line shows from day 29', async () => {
        const { root } = await open()
        await pickRepeat(root, 'monthly')
        await choose(root, 'schedule-run-month-day', 28)
        expect(testid(root, 'schedule-run-month-short')).toBeNull()
        await choose(root, 'schedule-run-month-day', 29)
        expect(testid(root, 'schedule-run-month-short')?.textContent).toBe(text.cardMonthShort)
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

    test.each([
        ['an untouched day of the month moves to the start date there', null, '2'],
        ['a chosen day of the month stays', 17, '17'],
    ])('a late answer: %s', async (_name, chosen, expected) => {
        let answer: (note: PairedNote) => void = () => { }
        mocks.readNote.mockReturnValue(new Promise<PairedNote>((resolve) => { answer = resolve }))
        const { root } = await open()
        await pickRepeat(root, 'monthly')
        const select = root.querySelector('[data-testid="schedule-run-month-day"]') as HTMLSelectElement
        const day = () => select.selectedOptions[0]?.textContent
        expect(day()).toBe('1')
        if (chosen !== null) {
            select.selectedIndex = chosen - 1
            select.dispatchEvent(new Event('change', { bubbles: true }))
            await settle()
        }
        const note = known('Pacific/Kiritimati')
        mocks.lastNote.mockReturnValue(note)
        mocks.lastZone.mockReturnValue(note.zone)
        answer(note)
        await settle()
        expect(day()).toBe(expected)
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

describe('T35 the External services switch', () => {
    const view = { status: 'readable', raw: {}, index: 4, envelope: {} } as unknown as ScheduleView
    const fields: RunFields = { id: 'r9', conversationId: 'conv-1', presetId: 'p1', text: 'Old text', h: 7, m: 0, repeat: { kind: 'daily' }, tools: true, onException: 'deny' }
    const editingWith = (...services: Array<{ id: string, hash: string }>) => ({ view, fields, auth: { tools: true, files: false, services } })

    const byId = (root: HTMLElement, testid: string): HTMLElement | null => root.querySelector<HTMLElement>(`[data-testid="${testid}"]`)
    const box = (root: HTMLElement, testid: string): HTMLInputElement => root.querySelector<HTMLInputElement>(`[data-testid="${testid}"] input[type="checkbox"]`)!
    const rows = (root: HTMLElement): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[data-testid="schedule-run-server"]')]
    const names = (root: HTMLElement): string[] => rows(root).map((row) => row.querySelector('[data-testid="schedule-run-server-name"]')!.textContent!)
    const serverBox = (root: HTMLElement, name: string): HTMLInputElement => root.querySelector<HTMLInputElement>(`input[type="checkbox"][aria-label="${name}"]`)!
    const described = (input: Element): string => input.getAttribute('aria-describedby')!.split(' ')
        .map((id) => document.getElementById(id)!.textContent!.trim()).join(' | ')

    async function toggle(input: HTMLInputElement): Promise<void> {
        input.click()
        await settle()
    }

    async function openFull(editing?: ReturnType<typeof editingWith>): Promise<HTMLElement> {
        mocks.scheduleToolHost.mockResolvedValue(true)
        mocks.libraryServersAvailable.mockResolvedValue(true)
        mocks.prepareRun.mockResolvedValue({ ok: true, presetName: 'Alpha', caps, assistantName: 'Ada' })
        const { root } = await open(editing === undefined ? {} : { editing })
        return root
    }

    /** A new run with tools and External services on. */
    async function openOn(): Promise<HTMLElement> {
        const root = await openFull()
        await toggle(box(root, 'schedule-run-tools'))
        await toggle(box(root, 'schedule-run-services'))
        fill(root, { text: 'x', time: '08:05' })
        return root
    }

    async function savedAuthority(root: HTMLElement): Promise<unknown> {
        await save(root)
        const edited = mocks.editRun.mock.calls.at(-1)
        return edited === undefined ? mocks.createRun.mock.calls.at(-1)![0].authority : edited[1].authority
    }
    const savedServices = async (root: HTMLElement): Promise<unknown> => (await savedAuthority(root) as { services?: unknown }).services

    const changeAddress = (id: string): void => {
        expect(writeServerRecord(id, { url: `${originOf(id)}/moved` }, 'user-edit').ok).toBe(true)
    }
    const remove = (id: string): void => {
        DBState.db.utilityMcpServers = (DBState.db.utilityMcpServers ?? []).filter((entry) => (entry as { id?: string }).id !== id)
    }
    const addProgram = (name: string): void => {
        expect(addServerRecord({ kind: 'stdio', name, command: 'run-me', args: [], env: [] }, { newId: () => 'prog', newRev: () => 'b'.repeat(32), now: () => 1 }).ok).toBe(true)
    }
    const signIn = (id: string): void => {
        const binding = { url: recordOf(id).http!.url, clientId: 'client-1', tokenUrl: 'https://auth.example.invalid/token', at: 5 }
        expect(writeServerRecord(id, { oauth: binding, values: { refresh: 'REFRESH-1', clientSecret: 'SECRET-1' } }, 'oauth-write').ok).toBe(true)
    }

    test('it follows File operations, is off by default, disabled while tools is off, and names no server until turned on', async () => {
        addHttp('one', 'First')
        mocks.fileOperationsAvailable.mockResolvedValue(true)
        const root = await openFull()

        expect(byId(root, 'schedule-run-files')!.nextElementSibling).toBe(byId(root, 'schedule-run-deletes'))
        // The server page's "Change characters and settings" switch stands between them.
        expect(byId(root, 'schedule-run-deletes')!.nextElementSibling).toBe(byId(root, 'schedule-run-appdata'))
        expect(byId(root, 'schedule-run-appdata')!.nextElementSibling).toBe(byId(root, 'schedule-run-services'))
        expect(byId(root, 'schedule-run-services')!.textContent).toContain(text.cardExternalLabel)
        expect(box(root, 'schedule-run-services').checked).toBe(false)
        expect(box(root, 'schedule-run-services').disabled).toBe(true)

        await toggle(box(root, 'schedule-run-tools'))
        expect(box(root, 'schedule-run-services').disabled).toBe(false)
        expect(rows(root)).toEqual([])
        expect(byId(root, 'schedule-run-services-warning')).toBeNull()
    })

    test('a page whose server has no library route shows no switch', async () => {
        addHttp('one', 'First')
        const root = await openFull()
        for (const component of mounted.splice(0)) unmount(component)
        document.body.replaceChildren()
        mocks.libraryServersAvailable.mockResolvedValue(false)
        const without = (await open()).root
        expect(byId(root, 'schedule-run-services')).toBeNull()
        expect(byId(without, 'schedule-run-tools')).not.toBeNull()
        expect(byId(without, 'schedule-run-services')).toBeNull()
    })

    test('turned on: the HTTP servers in library order, name and host only, none ticked, with the hint and the warning', async () => {
        addHttp('one', 'First', { url: 'https://user.example.invalid:8443/secret-path?token=QUERYSECRET', slots: [{ slot: 'auth', use: 'bearer' }, { slot: 'extra', use: 'header', header: 'X-Hidden-Header' }], secretValues: { auth: 'KEYSECRET', extra: 'HEADERSECRET' } })
        addProgram('Local program')
        addHttp('two', 'Second')
        const root = await openOn()

        expect(names(root)).toEqual(['First', 'Second'])
        expect(rows(root).map((row) => row.querySelector('[data-testid="schedule-run-server-host"]')!.textContent)).toEqual(['user.example.invalid:8443', 'two.example.invalid'])
        for (const hidden of ['secret-path', 'QUERYSECRET', 'KEYSECRET', 'HEADERSECRET', 'X-Hidden-Header', 'Local program', 'run-me']) {
            expect(root.innerHTML).not.toContain(hidden)
        }
        expect(rows(root).map((row) => row.querySelector<HTMLInputElement>('input')!.checked)).toEqual([false, false])
        expect(byId(root, 'schedule-run-services-none')!.textContent).toBe(text.cardExternalNoneTicked)
        expect(byId(root, 'schedule-run-server-key')).toBeNull()
        expect(byId(root, 'schedule-run-server-private')).toBeNull()

        const warning = byId(root, 'schedule-run-services-warning')!
        expect(warning.textContent).toBe(text.cardExternalWarning)
        expect(root.querySelector(`[role="group"][aria-label="${text.cardExternalServers}"]`)!.getAttribute('aria-describedby')).toBe(warning.id)

        expect(serverBox(root, 'Second').closest('label')!.classList.contains('min-h-11')).toBe(true)
        expect(described(serverBox(root, 'Second'))).toBe('two.example.invalid')
        expect(await savedAuthority(root)).toEqual({ tools: true, files: false, onException: 'deny' })
    })

    test('ticked servers are saved with the hash of their row; unticking and switching off save none', async () => {
        addHttp('one', 'First')
        addHttp('two', 'Second')
        const root = await openOn()

        await toggle(serverBox(root, 'Second'))
        expect(byId(root, 'schedule-run-services-none')).toBeNull()
        expect(await savedServices(root)).toEqual([pickOf('two')])

        await toggle(serverBox(root, 'First'))
        await toggle(serverBox(root, 'Second'))
        expect(await savedServices(root)).toEqual([pickOf('one')])

        await toggle(box(root, 'schedule-run-services'))
        expect(byId(root, 'schedule-run-services-warning')).toBeNull()
        expect(await savedServices(root)).toBeUndefined()
    })

    test('no HTTP server in the library is said in one line that says where to add one', async () => {
        addProgram('Local program')
        const root = await openOn()

        expect(byId(root, 'schedule-run-services-empty')!.textContent).toBe(text.cardExternalNoServers)
        expect(rows(root)).toEqual([])
        expect(byId(root, 'schedule-run-services-none')).toBeNull()
    })

    const emptySlot = (id: string): void => {
        expect(writeOAuthSlotValue(id, { url: recordOf(id).http!.url, clientId: 'client-1', tokenUrl: 'https://auth.example.invalid/token', at: 5 }, 'oauth-refresh', '')).toBeNull()
    }

    test('C1 a signed-in server can be ticked, is saved with its hash and shows no sign-in note', async () => {
        addHttp('one', 'First')
        signIn('one')
        const root = await openOn()
        const input = serverBox(root, 'First')

        expect(input.disabled).toBe(false)
        expect(byId(root, 'schedule-run-server-signin')).toBeNull()
        expect(described(input)).toBe('one.example.invalid')
        await toggle(input)
        expect(await savedServices(root)).toEqual([pickOf('one')])
    })

    test('C2 a tick made before the sign-in shows ticked, and after a changed address as changed', async () => {
        addHttp('one', 'First')
        const old = pickOf('one')
        signIn('one')
        const root = await openFull(editingWith(old))
        const input = serverBox(root, 'First')

        expect(input.checked).toBe(true)
        expect(byId(root, 'schedule-run-server-changed')).toBeNull()
        expect(await savedServices(root)).toEqual([old])

        changeAddress('one')
        await settle()
        expect(serverBox(root, 'First').checked).toBe(false)
        expect(byId(root, 'schedule-run-server-changed')!.textContent).toBe(text.cardExternalChanged)
    })

    test('C3 a sign-in with an empty refresh slot shows the note, and the box still works', async () => {
        addHttp('one', 'First')
        signIn('one')
        const root = await openOn()
        expect(byId(root, 'schedule-run-server-signin')).toBeNull()

        emptySlot('one')
        await settle()
        const input = serverBox(root, 'First')
        expect(input.disabled).toBe(false)
        expect(described(input)).toBe(`one.example.invalid | ${text.cardExternalSignIn}`)
        await toggle(input)
        expect(await savedServices(root)).toEqual([pickOf('one')])
    })

    test('a server without its key can be ticked and carries a warning', async () => {
        addHttp('one', 'First', { slots: [{ slot: 'auth', use: 'bearer' }] })
        const root = await openOn()

        expect(described(serverBox(root, 'First'))).toBe(`one.example.invalid | ${text.cardExternalKeyMissing}`)
        await toggle(serverBox(root, 'First'))
        expect(await savedServices(root)).toEqual([pickOf('one')])
    })

    test.each([[false, true], [true, false]])('a private address with private addresses allowed %s carries a warning %s and can be ticked', async (allowed, warned) => {
        addHttp('one', 'First', { url: 'http://192.168.1.5:3000/mcp' })
        mocks.libraryPrivateAllowed.mockResolvedValue(allowed)
        const root = await openOn()

        expect(byId(root, 'schedule-run-server-private')?.textContent).toBe(warned ? text.cardExternalPrivate : undefined)
        await toggle(serverBox(root, 'First'))
        expect(await savedServices(root)).toEqual([pickOf('one')])
    })

    test('a failing private-address answer reads as not allowed', async () => {
        addHttp('one', 'First', { url: 'http://192.168.1.5:3000/mcp' })
        mocks.libraryPrivateAllowed.mockRejectedValue(new Error('caps'))
        const root = await openOn()

        expect(byId(root, 'schedule-run-server-private')).not.toBeNull()
    })

    test('a server edited since the tick is unticked with the changed line; its stored hash is kept until it is ticked again', async () => {
        addHttp('one', 'First')
        const old = pickOf('one')
        changeAddress('one')
        const root = await openFull(editingWith(old))
        const input = serverBox(root, 'First')

        expect(input.checked).toBe(false)
        expect(described(input)).toBe(`one.example.invalid | ${text.cardExternalChanged}`)
        expect(byId(root, 'schedule-run-services-none')).toBeNull()
        expect(await savedServices(root)).toEqual([old])

        await toggle(input)
        expect(byId(root, 'schedule-run-server-changed')).toBeNull()
        expect(await savedServices(root)).toEqual([pickOf('one')])
        expect(pickOf('one')).not.toEqual(old)
    })

    test('a server renamed since the tick stays ticked', async () => {
        addHttp('one', 'First')
        const old = pickOf('one')
        expect(writeServerRecord('one', { name: 'Renamed' }, 'rename').ok).toBe(true)
        const root = await openFull(editingWith(old))

        expect(serverBox(root, 'Renamed').checked).toBe(true)
        expect(byId(root, 'schedule-run-server-changed')).toBeNull()
    })

    test('the saved hash is the one of the row that was ticked, also when the server changes before Save', async () => {
        addHttp('one', 'First')
        const root = await openOn()
        await toggle(serverBox(root, 'First'))
        const seen = defHash(recordOf('one'))

        changeAddress('one')
        await settle()

        expect(serverBox(root, 'First').checked).toBe(false)
        expect(byId(root, 'schedule-run-server-changed')).not.toBeNull()
        expect(await savedServices(root)).toEqual([{ id: 'one', hash: seen }])
        expect(seen).not.toBe(defHash(recordOf('one')))
    })

    test('deleted ticked servers are one count line and are gone from the save', async () => {
        addHttp('one', 'First')
        addHttp('two', 'Second')
        addHttp('three', 'Third')
        const picks = [pickOf('one'), pickOf('two'), pickOf('three')]
        remove('one')
        remove('three')
        const root = await openFull(editingWith(...picks))

        expect(byId(root, 'schedule-run-services-deleted')!.textContent).toBe(text.cardExternalDeleted(2))
        expect(names(root)).toEqual(['Second'])
        expect(await savedServices(root)).toEqual([picks[1]])
    })

    test('a ticked server this version cannot read is counted and stays saved', async () => {
        addHttp('one', 'First')
        const pick = pickOf('one')
        DBState.db.utilityMcpServers = [{ ...recordOf('one'), v: 2 }] as unknown as Database['utilityMcpServers']
        const root = await openFull(editingWith(pick))

        expect(byId(root, 'schedule-run-services-hidden')!.textContent).toBe(text.cardExternalHidden(1))
        expect(byId(root, 'schedule-run-services-deleted')).toBeNull()
        expect(byId(root, 'schedule-run-services-none')).toBeNull()
        expect(await savedServices(root)).toEqual([pick])
    })

    test('an unreadable server list is said and keeps the stored picks', async () => {
        DBState.db.utilityMcpServers = { later: true } as unknown as Database['utilityMcpServers']
        const pick = { id: 'one', hash: 'c'.repeat(64) }
        const root = await openFull(editingWith(pick))

        expect(byId(root, 'schedule-run-services-unreadable')!.textContent).toBe(text.cardExternalListUnreadable)
        expect(byId(root, 'schedule-run-services-deleted')).toBeNull()
        expect(await savedServices(root)).toEqual([pick])
    })

    test.each([
        ['answers false', () => { mocks.libraryServersAvailable.mockResolvedValue(false) }],
        ['fails', () => { mocks.libraryServersAvailable.mockRejectedValue(new Error('caps')) }],
    ])('when the route check %s, an edit hands the stored picks back unchanged', async (_name, arrange) => {
        addHttp('one', 'First')
        const picks = [pickOf('one'), { id: 'gone', hash: 'd'.repeat(64) }]
        mocks.scheduleToolHost.mockResolvedValue(true)
        mocks.prepareRun.mockResolvedValue({ ok: true, presetName: 'Alpha', caps, assistantName: 'Ada' })
        arrange()
        const { root } = await open({ editing: editingWith(...picks) })

        expect(byId(root, 'schedule-run-services')).toBeNull()
        expect(await savedServices(root)).toEqual(picks)
    })

    test('Save waits for the route check', async () => {
        let answer: (value: boolean) => void = () => { }
        mocks.scheduleToolHost.mockResolvedValue(true)
        mocks.libraryServersAvailable.mockReturnValue(new Promise<boolean>((resolve) => { answer = resolve }))
        const { root } = await open()
        expect(saveButton(root).disabled).toBe(true)
        answer(true)
        await settle()
        expect(saveButton(root).disabled).toBe(false)
    })

    test('existing picks survive an edit that does not touch them', async () => {
        addHttp('one', 'First')
        addHttp('two', 'Second')
        const picks = [pickOf('two')]
        const root = await openFull(editingWith(...picks))

        expect(box(root, 'schedule-run-services').checked).toBe(true)
        expect(serverBox(root, 'Second').checked).toBe(true)
        expect(serverBox(root, 'First').checked).toBe(false)
        fill(root, { text: 'New text' })
        expect(await savedServices(root)).toEqual(picks)
    })

    test('turning tools off disables the switch, hides the list and saves no picks', async () => {
        addHttp('one', 'First')
        const root = await openFull(editingWith(pickOf('one')))

        await toggle(box(root, 'schedule-run-tools'))

        expect(box(root, 'schedule-run-services').disabled).toBe(true)
        expect(rows(root)).toEqual([])
        expect(byId(root, 'schedule-run-services-warning')).toBeNull()
        expect(await savedAuthority(root)).toEqual({ tools: false, files: false, onException: 'deny' })
    })

    test('a server name holding markup or bidi controls is shown as text', async () => {
        addHttp('one', '<img src=x onerror=alert(1)>')
        // Built at run time, so no bidi control stands in the source or its build output.
        addHttp('two', `abc${String.fromCharCode(0x202e)}def`)
        const root = await openOn()

        expect(names(root)).toEqual(['<img src=x onerror=alert(1)>', 'abc\\u202edef'])
        expect(byId(root, 'schedule-run-services')!.querySelector('img')).toBeNull()
    })
})

describe('the pause choice (T27 to T29)', () => {
    const view = { status: 'readable', raw: {}, index: 4, envelope: {} } as unknown as ScheduleView
    const fields: RunFields = { id: 'r9', conversationId: 'conv-1', presetId: 'p1', text: 'Old text', h: 7, m: 0, repeat: { kind: 'daily' }, tools: true, onException: 'deny' }
    const paused = (hours: number): RunFields => ({ ...fields, onException: 'pause', pauseHours: hours })

    const byId = (root: HTMLElement, testid: string): HTMLElement | null => root.querySelector<HTMLElement>(`[data-testid="${testid}"]`)
    const box = (root: HTMLElement, testid: string): HTMLInputElement => root.querySelector<HTMLInputElement>(`[data-testid="${testid}"] input[type="checkbox"]`)!
    const radio = (root: HTMLElement, value: string): HTMLInputElement | null => root.querySelector<HTMLInputElement>(`[data-testid="schedule-run-exception-${value}"]`)
    const hoursSelect = (root: HTMLElement): HTMLSelectElement => root.querySelector<HTMLSelectElement>('[data-testid="schedule-run-pause-hours"]')!
    const limitsLine = (root: HTMLElement): string | undefined => byId(root, 'schedule-run-files-limits')?.textContent ?? undefined
    const savedAuthority = async (root: HTMLElement): Promise<unknown> => {
        await save(root)
        const edited = mocks.editRun.mock.calls.at(-1)
        return edited === undefined ? mocks.createRun.mock.calls.at(-1)![0].authority : edited[1].authority
    }
    const click = async (input: HTMLInputElement): Promise<void> => {
        input.click()
        await settle()
    }
    async function choose(root: HTMLElement, hours: string): Promise<void> {
        const select = hoursSelect(root)
        select.value = [...select.options].find((option) => option.textContent === hours)!.value
        select.dispatchEvent(new Event('change', { bubbles: true }))
        await settle()
    }

    /** A page whose host has tools and File operations; `pause` says whether the server holds waiting calls. */
    function host(pause = true, files = true): void {
        mocks.scheduleToolHost.mockResolvedValue(true)
        mocks.fileOperationsAvailable.mockResolvedValue(files)
        mocks.pauseAvailable.mockResolvedValue(pause)
        mocks.prepareRun.mockResolvedValue({ ok: true, presetName: 'Alpha', caps, assistantName: 'Ada', goesOn: true })
    }

    const editing = (stored: RunFields, files = true) => ({ view, fields: stored, auth: { tools: true as const, files } })

    /** The browser's notification permission, and whether the page is secure. */
    function browser(permission: NotificationPermission, secure = true): { requestPermission: Mock<() => Promise<NotificationPermission>>, answer: (next: NotificationPermission) => Promise<void> } {
        let release: (next: NotificationPermission) => void = () => {}
        const stub = {
            permission,
            requestPermission: vi.fn<() => Promise<NotificationPermission>>(() => new Promise((resolve) => { release = resolve })),
        }
        vi.stubGlobal('Notification', stub)
        vi.stubGlobal('isSecureContext', secure)
        return {
            requestPermission: stub.requestPermission,
            answer: async (next) => {
                stub.permission = next
                release(next)
                await settle()
            },
        }
    }

    test('T27 offered: disabled while tools is off, disabled with the reason while File operations is off, then pickable', async () => {
        browser('granted')
        host()
        const { root } = await open()

        expect(radio(root, 'pause')!.disabled).toBe(true)
        expect(byId(root, 'schedule-run-pause-files-off')).toBeNull()
        await click(box(root, 'schedule-run-tools'))
        expect(radio(root, 'pause')!.disabled).toBe(true)
        expect(byId(root, 'schedule-run-pause-files-off')!.textContent).toBe(text.cardPauseFilesOff)
        await click(box(root, 'schedule-run-files'))
        expect(radio(root, 'pause')!.disabled).toBe(false)
        expect(byId(root, 'schedule-run-pause-files-off')).toBeNull()
        expect(byId(root, 'schedule-run-pause-note')).toBeNull()
        expect(byId(root, 'schedule-run-pause-hours')).toBeNull()
    })

    test('T27 the note, the hours and the limits line appear with the pause and go with every other choice', async () => {
        browser('granted')
        host()
        const { root } = await open()
        await click(box(root, 'schedule-run-tools'))
        await click(box(root, 'schedule-run-files'))

        for (const other of ['deny', 'skip', 'notify']) {
            await click(radio(root, other)!)
            expect(limitsLine(root)).toBe(text.cardFilesLimits(20, 5))
            await click(radio(root, 'pause')!)
            expect(byId(root, 'schedule-run-pause-note')!.textContent).toBe(text.cardPauseNote)
            expect(limitsLine(root)).toBe(text.cardFilesLimitsPause(20, 5))
            expect(limitsLine(root)).not.toContain('refused')
            expect([...hoursSelect(root).options].map((option) => option.textContent)).toEqual(['1 hour', '6 hours', '1 day', '3 days', '7 days'])
            expect(hoursSelect(root).selectedOptions[0].textContent).toBe('1 day')
            await click(radio(root, other)!)
            expect(byId(root, 'schedule-run-pause-note')).toBeNull()
            expect(byId(root, 'schedule-run-pause-hours')).toBeNull()
            expect(limitsLine(root)).toBe(text.cardFilesLimits(20, 5))
        }
    })

    test('T27 a limit of one change reads "after the first in a run"', async () => {
        browser('granted')
        host()
        mocks.fileOperationLimits.mockResolvedValue({ changes: 1, megabytes: 5 })
        const { root } = await open({ editing: editing(paused(24)) })
        expect(limitsLine(root)).toContain('after the first in a run')
        expect(limitsLine(root)).toBe(text.cardFilesLimitsPause(1, 5))
    })

    test('T27 File operations turned off keeps the chosen pause selected, disabled, and saves it', async () => {
        browser('granted')
        host()
        const { root } = await open({ editing: editing(paused(5)) })
        expect(byId(root, 'schedule-run-pause-note')).not.toBeNull()

        await click(box(root, 'schedule-run-files'))

        expect(radio(root, 'pause')!.checked).toBe(true)
        expect(radio(root, 'pause')!.disabled).toBe(true)
        expect(byId(root, 'schedule-run-pause-note')).toBeNull()
        expect(byId(root, 'schedule-run-pause-hours')).toBeNull()
        expect(await savedAuthority(root)).toEqual({ tools: true, files: false, onException: 'pause' })
    })

    test.each([
        ['the server holds no waiting calls', false, true],
        ['the server has no File operations', true, false],
    ])('T27 not offered when %s', async (_label, pause, files) => {
        host(pause, files)
        const { root } = await open()
        expect(radio(root, 'deny')).not.toBeNull()
        expect(radio(root, 'pause')).toBeNull()
    })

    test('T27 a stored pause on a server without the feature is shown selected and disabled, with the words of a run that cannot pause', async () => {
        browser('granted')
        host(false)
        const { root } = await open({ editing: editing(paused(24)) })

        expect(radio(root, 'pause')!.checked).toBe(true)
        expect(radio(root, 'pause')!.disabled).toBe(true)
        expect(limitsLine(root)).toBe(text.cardFilesLimits(20, 5))
        expect(byId(root, 'schedule-run-pause-note')).toBeNull()
        expect(byId(root, 'schedule-run-pause-hours')).toBeNull()
        expect(byId(root, 'schedule-run-pause-files-off')).toBeNull()
        expect(byId(root, 'schedule-run-pause-in-app')).toBeNull()
    })

    test('T27 a stored time that is not one of the five is a sixth choice and stays selected', async () => {
        browser('granted')
        host()
        const { root } = await open({ editing: editing(paused(5)) })
        expect([...hoursSelect(root).options].map((option) => option.textContent)).toEqual(['1 hour', '5 hours', '6 hours', '1 day', '3 days', '7 days'])
        expect(hoursSelect(root).selectedOptions[0].textContent).toBe('5 hours')
    })

    test('a save writes the hours only when the pause is new here or the hours were chosen', async () => {
        browser('granted')
        host()
        const untouched = (await open({ editing: editing(paused(5)) })).root
        expect(await savedAuthority(untouched)).toEqual({ tools: true, files: true, onException: 'pause' })

        await choose(untouched, '6 hours')
        expect(await savedAuthority(untouched)).toEqual({ tools: true, files: true, onException: 'pause', pauseHours: 6 })

        const fresh = (await open({ editing: editing(fields) })).root
        await click(radio(fresh, 'pause')!)
        expect(await savedAuthority(fresh)).toEqual({ tools: true, files: true, onException: 'pause', pauseHours: 24 })
    })

    let readRunFields: typeof import('../../ts/process/utility/schedules/runCommands').readRunFields
    // The real module loads slowly on a busy machine, so its load has a limit of its own.
    beforeAll(async () => {
        ({ readRunFields } = await vi.importActual<typeof import('../../ts/process/utility/schedules/runCommands')>('../../ts/process/utility/schedules/runCommands'))
    }, 60_000)

    test('T28 a stored pause on a page that cannot offer it is saved as it was', async () => {
        const stored = readRunFields({
            v: 1, id: 'r9', action: 'run', target: { kind: 'utility', conversationId: 'conv-1' },
            trigger: { kind: 'wall', time: { h: 7, m: 0 }, repeat: { kind: 'daily' } }, run: { presetId: 'p1' }, text: 'Old text',
            tools: true, onException: 'pause', pauseHours: 500,
        })!
        host(false)
        const { root } = await open({ editing: editing(stored) })

        expect(await savedAuthority(root)).toEqual({ tools: true, files: true, onException: 'pause' })
        expect(radio(root, 'pause')!.checked).toBe(true)
        expect(radio(root, 'pause')!.disabled).toBe(true)
    })

    test('T29 picking the pause asks for the permission once, inside the press, and not again when picked twice', async () => {
        const notifications = browser('default')
        host()
        const { root } = await open({ editing: editing(fields) })
        expect(notifications.requestPermission).not.toHaveBeenCalled()

        radio(root, 'pause')!.click()
        // Before anything is awaited: browsers answer only a request made by the press itself.
        expect(notifications.requestPermission).toHaveBeenCalledTimes(1)
        await settle()
        expect(byId(root, 'schedule-run-pause-in-app')).toBeNull()

        await notifications.answer('default')
        expect(byId(root, 'schedule-run-pause-in-app')!.textContent).toBe(text.cardPauseInAppOnly)
        await click(radio(root, 'deny')!)
        await click(radio(root, 'pause')!)
        expect(notifications.requestPermission).toHaveBeenCalledTimes(1)
    })

    test.each<[NotificationPermission, boolean]>([['granted', false], ['denied', true]])('T29 after the answer %s the in-app line is shown: %s', async (answer, shown) => {
        const notifications = browser('default')
        host()
        const { root } = await open({ editing: editing(fields) })
        await click(radio(root, 'pause')!)
        await notifications.answer(answer)
        expect(byId(root, 'schedule-run-pause-in-app') !== null).toBe(shown)
    })

    test('T29 opening a stored pause asks nothing, and says where questions are seen when the permission is blocked', async () => {
        const notifications = browser('denied')
        host()
        const { root } = await open({ editing: editing(paused(24)) })
        expect(notifications.requestPermission).not.toHaveBeenCalled()
        expect(byId(root, 'schedule-run-pause-in-app')!.textContent).toBe(text.cardPauseInAppOnly)
    })

    test('T29 opening a stored pause with an undecided permission asks nothing', async () => {
        const notifications = browser('default')
        host()
        await open({ editing: editing(paused(24)) })
        expect(notifications.requestPermission).not.toHaveBeenCalled()
    })

    test.each([
        ['an insecure page', false, false],
        ['a phone', true, true],
    ])('T29 %s is never asked and shows the in-app line', async (_label, secure, phone) => {
        const notifications = browser('default', secure)
        mocks.page.isMobile = phone
        host()
        const { root } = await open({ editing: editing(fields) })
        await click(radio(root, 'pause')!)
        expect(notifications.requestPermission).not.toHaveBeenCalled()
        expect(byId(root, 'schedule-run-pause-in-app')!.textContent).toBe(text.cardPauseInAppOnly)
    })

    test('Save waits for the answer whether the server holds waiting calls', async () => {
        host()
        let answer: (value: boolean) => void = () => {}
        mocks.pauseAvailable.mockReturnValue(new Promise<boolean>((resolve) => { answer = resolve }))
        const { root } = await open({ editing: editing(fields) })
        expect(saveButton(root).disabled).toBe(true)
        answer(true)
        await settle()
        expect(saveButton(root).disabled).toBe(false)
        expect(radio(root, 'pause')).not.toBeNull()
    })
})

describe('the desktop app (#3045)', () => {
    const view = { status: 'readable', raw: {}, index: 4, envelope: {} } as unknown as ScheduleView
    const fields: RunFields = { id: 'r9', conversationId: 'conv-1', presetId: 'p1', text: 'Old text', h: 7, m: 0, repeat: { kind: 'daily' }, tools: true, onException: 'deny' }
    const LAN_URL = 'http://192.168.1.20:8080/mcp'
    const byId = (root: HTMLElement, testid: string): HTMLElement | null => root.querySelector<HTMLElement>(`[data-testid="${testid}"]`)
    const lineOf = (root: HTMLElement, testid: string): string | undefined => byId(root, testid)?.textContent ?? undefined
    const privateLines = (root: HTMLElement): string[] => [...root.querySelectorAll('[data-testid="schedule-run-server"]')]
        .map((row) => `${row.querySelector('[data-testid="schedule-run-server-name"]')!.textContent}: ${row.querySelector('[data-testid="schedule-run-server-private"]')?.textContent ?? ''}`)
    const serverBox = (root: HTMLElement, name: string): HTMLInputElement => root.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!

    function host(kind: 'node' | 'desktop', pluginModel = false): void {
        mocks.scheduleHostKind.mockResolvedValue(kind)
        mocks.scheduleToolHost.mockResolvedValue(true)
        mocks.libraryServersAvailable.mockResolvedValue(true)
        mocks.prepareRun.mockResolvedValue({ ok: true, presetName: 'Alpha', caps, assistantName: 'Ada', ...(pluginModel ? { pluginModel: true } : {}) })
    }

    async function openStored(stored: RunFields = fields, services: ReturnType<typeof pickOf>[] = []): Promise<HTMLElement> {
        const auth = { tools: true as const, files: false, ...(services.length === 0 ? {} : { services }) }
        const { root } = await open({ editing: { view, fields: stored, auth } })
        await vi.waitFor(async () => {
            await settle()
            expect(byId(root, 'schedule-run-tools')).not.toBeNull()
        })
        return root
    }

    test('tool switches without files or a pause choice, and the desktop words', async () => {
        host('desktop')
        const root = await openStored()

        expect(lineOf(root, 'schedule-run-tools-note')).toBe(text.cardToolsNoteDesktop)
        expect(lineOf(root, 'schedule-run-tools-note')).not.toContain('on this server')
        expect(byId(root, 'schedule-run-exceptions')).not.toBeNull()
        expect(byId(root, 'schedule-run-services')).not.toBeNull()
        expect(byId(root, 'schedule-run-files')).toBeNull()
        expect(byId(root, 'schedule-run-exception-pause')).toBeNull()
        expect(byId(root, 'schedule-run-pause-unavailable')).toBeNull()
        expect(byId(root, 'schedule-run-tools-plugin')).toBeNull()
    })

    test('a Node page keeps its words and shows the plugin line but no desktop line', async () => {
        host('node', true)
        const root = await openStored({ ...fields, onException: 'pause', pauseHours: 6 })

        expect(lineOf(root, 'schedule-run-tools-note')).toBe(text.cardToolsNote('Ada'))
        expect(byId(root, 'schedule-run-pause-unavailable')).toBeNull()
        expect(lineOf(root, 'schedule-run-tools-plugin')).toBe(text.cardToolsPluginModel)
    })

    test.each(['node', 'desktop'] as const)('the plugin part of a plugin preset shows on a Node page only (%s)', async (kind) => {
        host(kind)
        mocks.prepareRun.mockResolvedValue({ ok: true, presetName: 'Alpha', caps, assistantName: 'Ada', pluginModel: true, pluginModelId: 'pluginmodel:::x' })
        const root = await openStored()

        if (kind === 'node') {
            await vi.waitFor(async () => {
                await settle()
                expect(byId(root, 'schedule-run-plugin')).not.toBeNull()
            })
        } else {
            await settle()
            expect(byId(root, 'schedule-run-plugin')).toBeNull()
        }
    })

    describe('Change characters and settings', () => {
        const appBox = (root: HTMLElement): HTMLInputElement => root.querySelector<HTMLInputElement>('[data-testid="schedule-run-appdata"] input[type="checkbox"]')!
        async function openApp(auth: ScheduleArmAuth, readsAppData: boolean, kind: 'node' | 'desktop' = 'desktop'): Promise<HTMLElement> {
            host(kind)
            mocks.prepareRun.mockResolvedValue({ ok: true, presetName: 'Alpha', caps, assistantName: 'Ada', assistantId: 'as-9' })
            DBState.db = { utilityAssistants: [{ v: 1, id: 'as-9', name: 'Ada', presetId: 'p1', readsAppData, readsEpoch: 'e' }] } as unknown as Database
            const { root } = await open({ editing: { view, fields, auth } })
            await vi.waitFor(async () => {
                await settle()
                expect(byId(root, 'schedule-run-tools')).not.toBeNull()
            })
            return root
        }

        test('is off by default, shows its note and no warning, and a save sends no member', async () => {
            const root = await openApp({ tools: true, files: false }, true)
            expect(appBox(root).checked).toBe(false)
            expect(appBox(root).getAttribute('aria-label')).toBe(text.cardAppDataLabel)
            expect(lineOf(root, 'schedule-run-appdata')).toContain(text.cardAppDataNote)
            expect(byId(root, 'schedule-run-appdata-warning')).toBeNull()
            await save(root)
            expect(mocks.editRun.mock.calls[0][1].authority).not.toHaveProperty('appData')
        })

        test('a stored switch is shown ticked with its warning and survives an edit', async () => {
            const root = await openApp({ tools: true, files: false, appData: true }, true)
            expect(appBox(root).checked).toBe(true)
            expect(lineOf(root, 'schedule-run-appdata-warning')).toBe(text.cardAppDataWarning)
            expect(byId(root, 'schedule-run-appdata-reading-off')).toBeNull()
            fill(root, { text: 'New text' })
            await save(root)
            expect(mocks.editRun.mock.calls[0][1].authority).toMatchObject({ tools: true, appData: true })
        })

        test('an assistant that does not read app data gets a line, and Save still works', async () => {
            const root = await openApp({ tools: true, files: false, appData: true }, false)
            expect(lineOf(root, 'schedule-run-appdata-reading-off')).toBe(text.cardAppDataReadingOff('Ada'))
            await save(root)
            expect(mocks.editRun).toHaveBeenCalledTimes(1)
        })

        test('with tools turned off it is disabled and saved as absent', async () => {
            const root = await openApp({ tools: true, files: false, appData: true }, true)
            root.querySelector<HTMLInputElement>('[data-testid="schedule-run-tools"] input[type="checkbox"]')!.click()
            await settle()
            expect(appBox(root).disabled).toBe(true)
            expect(byId(root, 'schedule-run-appdata-warning')).toBeNull()
            await save(root)
            expect(mocks.editRun.mock.calls[0][1].authority).not.toHaveProperty('appData')
        })

        // T3: on the base a server page renders no switch at all.
        test('a server page offers it, off by default, with the server\'s own words', async () => {
            const root = await openApp({ tools: true, files: false }, true, 'node')
            expect(appBox(root).checked).toBe(false)
            expect(lineOf(root, 'schedule-run-appdata')).toContain(text.cardAppDataNoteServer)
            expect(lineOf(root, 'schedule-run-appdata')).toContain(text.cardAppDataRepeatNoteServer)
            expect(lineOf(root, 'schedule-run-appdata')).not.toContain(text.cardAppDataNote)
            expect(byId(root, 'schedule-run-appdata-warning')).toBeNull()
            await save(root)
            expect(mocks.editRun.mock.calls[0][1].authority).not.toHaveProperty('appData')
        })

        test('ticked on a server page it shows the warning and saves the member', async () => {
            const root = await openApp({ tools: true, files: false, appData: true }, true, 'node')
            expect(appBox(root).checked).toBe(true)
            expect(lineOf(root, 'schedule-run-appdata-warning')).toBe(text.cardAppDataWarning)
            await save(root)
            expect(mocks.editRun.mock.calls[0][1].authority).toMatchObject({ tools: true, appData: true })
        })

        // T28: jsdom has no `navigator.locks`, so a page with Web Locks has to define it.
        describe('the warning of a page open over http', () => {
            const withLocks = (): void => { Object.defineProperty(navigator, 'locks', { value: {}, configurable: true }) }
            afterEach(() => { delete (navigator as unknown as { locks?: unknown }).locks })

            test('shows on a server page without Web Locks while the switch is on, and not while it is off', async () => {
                expect('locks' in navigator).toBe(false)
                const root = await openApp({ tools: true, files: false, appData: true }, true, 'node')
                expect(lineOf(root, 'schedule-run-appdata-http')).toBe(text.cardAppDataHttpWarning)
                appBox(root).click()
                await settle()
                expect(byId(root, 'schedule-run-appdata-http')).toBeNull()
            })

            test('is absent on a server page with Web Locks', async () => {
                withLocks()
                const root = await openApp({ tools: true, files: false, appData: true }, true, 'node')
                expect(byId(root, 'schedule-run-appdata-warning')).not.toBeNull()
                expect(byId(root, 'schedule-run-appdata-http')).toBeNull()
            })

            test('is absent on the desktop, locks or not', async () => {
                const root = await openApp({ tools: true, files: false, appData: true }, true, 'desktop')
                expect(byId(root, 'schedule-run-appdata-warning')).not.toBeNull()
                expect(byId(root, 'schedule-run-appdata-http')).toBeNull()
            })
        })
    })

    describe('File operations (#2679)', () => {
        async function openFiles(kind: 'node' | 'desktop', folders: { names: string[], newFiles: number, deletable?: boolean } | null, over: { services?: ReturnType<typeof pickOf>[], autoApprove?: true, files?: boolean, deletes?: true } = {}): Promise<HTMLElement> {
            host(kind)
            mocks.fileOperationsAvailable.mockResolvedValue(true)
            mocks.fileOperationLimits.mockResolvedValue({ changes: 20, megabytes: 5 })
            mocks.fileOperationFolders.mockResolvedValue(folders)
            mocks.prepareRun.mockResolvedValue({ ok: true, presetName: 'Alpha', caps, assistantName: 'Ada', assistantId: 'a1', ...(over.autoApprove ? { autoApprove: true } : {}) })
            const { root } = await open({ editing: { view, fields, auth: { tools: true, files: over.files ?? true, ...(over.deletes ? { deletes: true } : {}), ...(over.services ? { services: over.services } : {}) } } })
            await vi.waitFor(async () => {
                await settle()
                expect(byId(root, 'schedule-run-files')).not.toBeNull()
                expect(byId(root, 'schedule-run-files-limits') !== null).toBe(over.files ?? true)
            })
            return root
        }

        test('names the folders that count and the limits that hold there', async () => {
            const root = await openFiles('desktop', { names: ['notes', 'docs'], newFiles: 1 })
            expect(mocks.fileOperationFolders).toHaveBeenCalledWith('a1')
            expect(lineOf(root, 'schedule-run-files-note')).toBe(text.cardFilesNoteDesktop('Ada'))
            expect(lineOf(root, 'schedule-run-files-folders')).toBe('Folders: notes, docs')
            expect(lineOf(root, 'schedule-run-files-limits')).toBe(text.cardFilesLimitsDesktop(20, 1, 5))
            expect(byId(root, 'schedule-run-files-online')).toBeNull()
        })

        test('with auto-approve on it states no limit and no refusal', async () => {
            expect(lineOf(await openFiles('desktop', { names: ['docs'], newFiles: 1 }, { autoApprove: true }), 'schedule-run-files-limits')).toBe(text.cardFilesAutoApproved)
        })

        test('says how to add a folder when there is none, and nothing when they cannot be listed', async () => {
            expect(lineOf(await openFiles('desktop', { names: [], newFiles: 0 }), 'schedule-run-files-folders')).toBe(text.cardFilesNoFolders('Ada'))
            expect(byId(await openFiles('desktop', null), 'schedule-run-files-folders')).toBeNull()
        })

        test('warns while files are on together with a ticked server', async () => {
            addHttp('two', 'Notes server')
            expect(lineOf(await openFiles('desktop', null, { services: [pickOf('two')] }), 'schedule-run-files-online')).toBe(text.cardFilesOnlineWarning)
            expect(byId(await openFiles('desktop', null, { services: [pickOf('two')], files: false }), 'schedule-run-files-online')).toBeNull()
        })

        const deleteBox = (root: HTMLElement): HTMLInputElement => root.querySelector<HTMLInputElement>('[data-testid="schedule-run-deletes"] input[type="checkbox"]')!

        test('Delete files is off by default, files are said never to be deleted, and a save sends no member', async () => {
            const root = await openFiles('desktop', { names: ['docs'], newFiles: 1, deletable: true })
            expect(deleteBox(root).checked).toBe(false)
            expect(deleteBox(root).getAttribute('aria-label')).toBe(text.cardDeletesLabel)
            expect(lineOf(root, 'schedule-run-files-never-deleted')).toBe(text.cardFilesNeverDeleted)
            expect(lineOf(root, 'schedule-run-files-undo')).toBe(text.cardFilesUndo)
            expect(byId(root, 'schedule-run-deletes-warning')).toBeNull()
            await save(root)
            expect(mocks.editRun.mock.calls.at(-1)![1].authority).not.toHaveProperty('deletes')
        })

        test('ticked, it warns with the Undo limits, the sentence goes, and a save sends it', async () => {
            const root = await openFiles('desktop', { names: ['docs'], newFiles: 1, deletable: true })
            deleteBox(root).click()
            await settle()
            expect(byId(root, 'schedule-run-files-never-deleted')).toBeNull()
            expect(lineOf(root, 'schedule-run-deletes-warning')).toBe(text.cardDeletesWarning)
            expect(lineOf(root, 'schedule-run-deletes-undo')).toBe(text.cardFilesUndo)
            expect(lineOf(root, 'schedule-run-deletes-large')).toBe(text.cardDeletesLarge(5))
            expect(byId(root, 'schedule-run-deletes-no-right')).toBeNull()
            await save(root)
            expect(mocks.editRun.mock.calls.at(-1)![1].authority).toMatchObject({ tools: true, files: true, deletes: true })
        })

        test('it says when no folder allows deleting', async () => {
            const root = await openFiles('desktop', { names: ['docs'], newFiles: 1, deletable: false }, { deletes: true })
            expect(lineOf(root, 'schedule-run-deletes-no-right')).toBe(text.cardDeletesNoRight)
        })

        test('with File operations turned off it is disabled and saved as absent', async () => {
            const root = await openFiles('desktop', { names: ['docs'], newFiles: 1, deletable: true }, { deletes: true })
            expect(deleteBox(root).checked).toBe(true)
            root.querySelector<HTMLInputElement>('[data-testid="schedule-run-files"] input[type="checkbox"]')!.click()
            await settle()
            expect(deleteBox(root).disabled).toBe(true)
            expect(byId(root, 'schedule-run-deletes-warning')).toBeNull()
            await save(root)
            expect(mocks.editRun.mock.calls.at(-1)![1].authority).not.toHaveProperty('deletes')
        })

        test('a server page offers it with the server\'s own Undo limits, and without numbers when they are unknown', async () => {
            expect(lineOf(await openFiles('node', null, { deletes: true }), 'schedule-run-deletes-undo')).toBe(text.cardFilesUndoServer(70, 80, 9))
            mocks.serverUndoLimits.mockResolvedValue(null)
            const root = await openFiles('node', null, { deletes: true })
            expect(byId(root, 'schedule-run-deletes-undo')).toBeNull()
            expect(lineOf(root, 'schedule-run-deletes-large')).toBe(text.cardDeletesLarge(5))
        })

        test('a Node page keeps its words, lists no folder and shows no warning', async () => {
            addHttp('two', 'Notes server')
            const root = await openFiles('node', { names: ['docs'], newFiles: 0 }, { services: [pickOf('two')] })
            expect(mocks.fileOperationFolders).not.toHaveBeenCalled()
            expect(lineOf(root, 'schedule-run-files-note')).toBe(text.cardFilesNote('Ada'))
            expect(byId(root, 'schedule-run-files-folders')).toBeNull()
            expect(byId(root, 'schedule-run-files-online')).toBeNull()
        })
    })

    describe('the pause (T2)', () => {
        async function openPause(over: { autoApprove?: true, newFiles?: number } = {}): Promise<HTMLElement> {
            host('desktop')
            mocks.pauseAvailable.mockResolvedValue(true)
            mocks.fileOperationsAvailable.mockResolvedValue(true)
            mocks.fileOperationLimits.mockResolvedValue({ changes: 20, megabytes: 5 })
            mocks.fileOperationFolders.mockResolvedValue({ names: ['docs'], newFiles: over.newFiles ?? 3 })
            mocks.prepareRun.mockResolvedValue({ ok: true, presetName: 'Alpha', caps, assistantName: 'Ada', assistantId: 'a1', goesOn: true, ...(over.autoApprove ? { autoApprove: true } : {}) })
            const { root } = await open({ editing: { view, fields: { ...fields, onException: 'pause', pauseHours: 6 }, auth: { tools: true, files: true } } })
            await vi.waitFor(async () => {
                await settle()
                expect(byId(root, 'schedule-run-files-limits')).not.toBeNull()
            })
            return root
        }

        test('the desktop offers it, with the hours, the note and the limits that need approval, and saves it', async () => {
            const root = await openPause()

            const pause = root.querySelector<HTMLInputElement>('[data-testid="schedule-run-exception-pause"]')!
            expect(pause.disabled).toBe(false)
            expect(pause.checked).toBe(true)
            expect(byId(root, 'schedule-run-pause-unavailable')).toBeNull()
            expect(lineOf(root, 'schedule-run-pause-note')).toBe(text.cardPauseNote)
            expect(byId(root, 'schedule-run-pause-hours')).not.toBeNull()
            expect(lineOf(root, 'schedule-run-files-limits')).toBe(text.cardFilesLimitsDesktopPause(20, 3, 5))
            await save(root)
            expect(mocks.editRun.mock.calls.at(-1)![1].authority).toEqual({ tools: true, files: true, onException: 'pause' })
        })

        test('the desktop app can post a notification without a secure page, a browser cannot', () => {
            vi.stubGlobal('isSecureContext', false)
            vi.stubGlobal('Notification', { permission: 'granted' })
            try {
                expect(pauseNoticesPossible()).toBe(false)
                mocks.page.isTauri = true
                expect(pauseNoticesPossible()).toBe(true)
            } finally {
                mocks.page.isTauri = false
                vi.unstubAllGlobals()
            }
        })

        test('the desktop limits read true for one change and no new files', () => {
            expect(text.cardFilesLimitsDesktopPause(1, 0, 5)).toContain('any change after the first in a run')
            expect(text.cardFilesLimitsDesktopPause(1, 0, 5)).not.toContain('new file')
            expect(text.cardFilesLimitsDesktopPause(20, 1, 5)).toContain('Up to 1 new file is made')
        })

        test('with auto-approve on the pause note goes and the auto-approve line stands', async () => {
            const root = await openPause({ autoApprove: true })

            expect(byId(root, 'schedule-run-pause-note')).toBeNull()
            expect(lineOf(root, 'schedule-run-files-limits')).toBe(text.cardFilesAutoApproved)
        })
    })

    test('a stored pause on a desktop that cannot offer it is shown disabled and saved as it was', async () => {
        host('desktop')
        mocks.pauseAvailable.mockResolvedValue(false)
        const root = await openStored({ ...fields, onException: 'pause', pauseHours: 6 })

        expect(root.querySelector<HTMLInputElement>('[data-testid="schedule-run-exception-pause"]')!.disabled).toBe(true)
        await save(root)
        expect(mocks.editRun.mock.calls.at(-1)![1].authority).toEqual({ tools: true, files: false, onException: 'pause' })
    })

    test('a plugin model says the run goes without tools, only while tools are on', async () => {
        host('desktop', true)
        const root = await openStored()

        expect(lineOf(root, 'schedule-run-tools-plugin')).toBe(text.cardToolsPluginModel)
        root.querySelector<HTMLInputElement>('[data-testid="schedule-run-tools"] input[type="checkbox"]')!.click()
        await settle()
        expect(byId(root, 'schedule-run-tools-plugin')).toBeNull()
    })

    test('each private server is judged by its own permission, and the tick is never blocked', async () => {
        addHttp('one', 'Allowed', { url: LAN_URL })
        addHttp('two', 'Refused', { url: 'http://192.168.1.21:8080/mcp' })
        addHttp('three', 'Public')
        host('desktop')
        mocks.hasServerLanConsent.mockImplementation(async (id: string) => id === 'one')
        const root = await openStored(fields, [pickOf('two')])

        await vi.waitFor(async () => {
            await settle()
            expect(privateLines(root)).toEqual(['Allowed: ', `Refused: ${text.cardExternalPrivateDesktop}`, 'Public: '])
        })
        expect(mocks.hasServerLanConsent).toHaveBeenCalledWith('one', LAN_URL)
        expect(serverBox(root, 'Refused').checked).toBe(true)
        expect(serverBox(root, 'Refused').disabled).toBe(false)
    })

    test('the app-wide switch allows every private server', async () => {
        addHttp('two', 'Refused', { url: LAN_URL })
        host('desktop')
        mocks.getAllowPrivate.mockResolvedValue(true)
        const root = await openStored(fields, [pickOf('two')])

        await vi.waitFor(() => { expect(mocks.getAllowPrivate).toHaveBeenCalled() })
        await settle()
        expect(privateLines(root)).toEqual(['Refused: '])
    })

    test('an http host name needs its own permission, which the app-wide switch does not replace', async () => {
        addHttp('one', 'Allowed', { url: 'http://nas:3000/mcp' })
        addHttp('two', 'Refused', { url: 'http://pc.tailnet.example:3000/mcp' })
        host('desktop')
        mocks.getAllowPrivate.mockResolvedValue(true)
        mocks.hasServerLanConsent.mockImplementation(async (id: string) => id === 'one')
        const root = await openStored(fields, [pickOf('two')])

        await vi.waitFor(async () => {
            await settle()
            expect(privateLines(root)).toEqual(['Allowed: ', `Refused: ${language.utility.servers.workspace.run.needsConsent}`])
        })
        expect(serverBox(root, 'Refused').disabled).toBe(false)
    })

    test('no private line shows before the permissions answered', async () => {
        addHttp('two', 'Refused', { url: LAN_URL })
        host('desktop')
        mocks.getAllowPrivate.mockReturnValue(new Promise<boolean>(() => { }))
        const root = await openStored(fields, [pickOf('two')])

        await vi.waitFor(() => { expect(mocks.getAllowPrivate).toHaveBeenCalled() })
        await settle()
        expect(privateLines(root)).toEqual(['Refused: '])
    })
})
