// @vitest-environment jsdom

/**
 * The scheduled runs section of the Reminders page: nothing until the first read answers; the live switch and its platform
 * confirm; the runner status line; the off-app list with no control; the banners of an unreadable state, an unreadable day and a restore; the empty line; the groups and their rows;
 * the actions that stay and go with the state read; Delete's confirmation; Turn on again through the set-time card; and the
 * refresh pattern (list change, rescan, stale answer).
 *
 * MOCKED: `stores.svelte` (a plain reactive `DBState`), `alert` and the run commands (recorded calls, scripted listings). The
 * section, the limits editor, the set-time card, the week strip, the copy lookups and the shared inputs are real.
 *
 * Labels: (G) guard over a new component; M22 and M28 name the mutants of the plan each row kills.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../ts/storage/database.svelte'
import type { RunGroup, RunListEntry, RunListing, RunStateRead } from '../../../ts/process/utility/schedules/runCommands'
import type { NodeRunnerNote } from '../../../ts/process/utility/schedules/nodeRunnerNote'
import type { ScheduleView } from '../../../ts/process/utility/schedules/scheduleList'
import type { WallRepeat } from '../../../ts/process/utility/schedules/scheduleDue'

vi.mock(import('../../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    // The parser can load late, and its effect reads the selection.
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('../../../ts/stores.svelte')
})

const hostState = vi.hoisted(() => ({ tools: false }))
const mocks = vi.hoisted(() => ({
    alertConfirm: vi.fn(async (_message: string) => true),
    alertToast: vi.fn(),
    listRuns: vi.fn(),
    setRunPaused: vi.fn(),
    deleteRun: vi.fn(),
    createRun: vi.fn(),
    editRun: vi.fn(),
    prepareRun: vi.fn(),
    saveRunCaps: vi.fn(),
    resetRunCaps: vi.fn(),
    setScheduleSwitch: vi.fn(),
    isAndroid: vi.fn(() => false),
    runNow: vi.fn(),
    runNowAction: vi.fn(),
    readNote: vi.fn(),
    lastNote: vi.fn(),
    lastZone: vi.fn(),
    stopRun: vi.fn(),
    unpair: vi.fn(),
    listPushDevices: vi.fn(),
}))

vi.mock('../../../ts/alert', () => ({ alertConfirm: mocks.alertConfirm, alertToast: mocks.alertToast }))
vi.mock('../../../ts/storage/tauriByteTransport', async (original) => ({
    ...(await original<typeof import('../../../ts/storage/tauriByteTransport')>()),
    isAndroidTransport: mocks.isAndroid,
}))
vi.mock('../../../ts/process/utility/schedules/runCommands', () => ({
    listRuns: mocks.listRuns,
    setRunPaused: mocks.setRunPaused,
    deleteRun: mocks.deleteRun,
    createRun: mocks.createRun,
    editRun: mocks.editRun,
    prepareRun: mocks.prepareRun,
    saveRunCaps: mocks.saveRunCaps,
    resetRunCaps: mocks.resetRunCaps,
    setScheduleSwitch: mocks.setScheduleSwitch,
    runNow: mocks.runNow,
    stopRun: mocks.stopRun,
}))
vi.mock('../../../ts/process/utility/schedules/nodeRunnerTransport', () => ({ runnerUnpair: mocks.unpair }))
// The push part has its own suite; here its client is a stub, so only its place in the section is checked.
vi.mock('../../../ts/push/pushClient', () => ({
    checkPush: async () => 'off', listPushDevices: mocks.listPushDevices, pushBlocker: () => null,
    removePushDevice: async () => 'ok', renamePushDevice: async () => 'ok', testPushDevice: async () => 'sent',
    turnPushOff: async () => {}, turnPushOn: async () => ({ ok: true }),
}))
// The runner status read is a stub: its answer is what the section shows on a Node page, and no store or transport loads.
vi.mock('../../../ts/process/utility/schedules/nodeRunnerNote', () => ({
    readNodeRunnerNote: mocks.readNote, lastNodeRunnerNote: mocks.lastNote, lastNodeRunnerZone: mocks.lastZone,
}))
// The card waits for the tool-host seam before Save; this suite is a page that offers no tools.
vi.mock('../../../ts/process/utility/schedules/scheduleToolHost', () => ({
    scheduleToolHost: async () => hostState.tools,
    fileOperationsAvailable: async () => hostState.tools,
    fileOperationLimits: async () => ({ changes: 20, megabytes: 5 }), serverUndoLimits: async () => null,
    libraryServersAvailable: async () => hostState.tools,
    scheduleHostKind: async () => null,
    libraryPrivateAllowed: async () => false,
}))
// The seam keeps its real `lastRunLine`; its engine-facing dependencies load only when a tap reaches them, which this suite never does.
vi.mock('../../../ts/process/utility/schedules/runNowAction', async (original) => ({
    ...(await original<typeof import('../../../ts/process/utility/schedules/runNowAction')>()),
    runNowAction: mocks.runNowAction,
}))

import { language } from '../../../lang'
import { requestRescan, resetRemindRuntimeForTests } from '../../../ts/process/utility/schedules/remindRuntime'
import { formatRunWhen } from '../../../ts/process/utility/schedules/runCopy'
import { noteNodeStateRevision } from '../../../ts/process/utility/schedules/nodeStateRevision'
import { localZone } from '../../../ts/process/utility/schedules/remindRuntime'
import type { RunNowOutcome } from '../../../ts/process/utility/schedules/runNowAction'
import { capsOf } from '../../../ts/process/utility/schedules/scheduleLedger'
import { resetRunnerStatusForTests, setRunnerStatus } from '../../../ts/process/utility/schedules/scheduleRunnerStatus'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../../ts/storage/pageStorageMode'
import { DBState } from '../../../ts/stores.svelte'
import { bindPauseWatcher, resetPausedQuestionsForTests, showPausedQuestions, type PausedQuestion } from '../../../ts/process/utility/schedules/pausedQuestions.svelte'
import { resetToastHostForTests } from '../../../ts/toast/toastHost.svelte'
import ScheduledRunsSection from './ScheduledRunsSection.svelte'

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

function okState(extra: Partial<Extract<RunStateRead, { ok: true }>> = {}): RunStateRead {
    return {
        ok: true,
        switchOn: false,
        caps,
        capNotes: { replyTokens: null, minutes: null, runsPerDay: null, tokensPerDay: null, maxSchedules: null, lateMinutes: null },
        capsShape: 'absent',
        dayUnreadable: false,
        views: new Map(),
        ...extra,
    }
}

function view(index: number, id: string, paused = false): ScheduleView {
    return { status: 'readable', raw: { id }, index, envelope: { id, paused } as never }
}

function row(id: string, group: RunGroup, options: {
    repeat?: WallRepeat, h?: number, m?: number, conversationGone?: boolean, title?: string | null, nextAt?: number | null,
    last?: RunListEntry['last'], lastUnfinished?: true, inert?: boolean, presetName?: string | null,
} = {}): RunListEntry {
    const index = Number(id.replace(/\D/g, '')) || 0
    const inert = options.inert === true
    return {
        view: inert ? { status: 'inert', raw: { id }, index, envelope: { id, paused: false } as never } : view(index, id, group === 'paused'),
        fields: inert ? null : {
            id, conversationId: `conv-${id}`, presetId: 'p1', text: `text ${id}`, h: options.h ?? 9, m: options.m ?? 30,
            repeat: options.repeat ?? { kind: 'daily' },
        },
        title: options.title === undefined ? 'Trip plan' : options.title,
        conversationGone: options.conversationGone === true,
        presetName: options.presetName === undefined ? 'Alpha' : options.presetName,
        group,
        nextAt: options.nextAt ?? null,
        last: options.last ?? null,
        ...(options.lastUnfinished ? { lastUnfinished: true as const } : {}),
    }
}

function listing(entries: RunListEntry[], state: RunStateRead = okState(), extra: Partial<RunListing> = {}): RunListing {
    return { state, listUnreadable: false, entries, ...extra }
}

async function render(value: RunListing): Promise<HTMLElement> {
    mocks.listRuns.mockResolvedValue(value)
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(ScheduledRunsSection, { target }))
    await settle()
    return target
}

/** The buttons of the rows; the Limits editor's own buttons are not among them. */
const labels = (root: ParentNode): string[] => [...root.querySelectorAll('[data-testid="scheduled-run-item"] button')].map((button) => button.textContent?.trim() ?? '')

function press(root: ParentNode, label: string, nth = 0): void {
    const found = [...root.querySelectorAll('button')].filter((candidate) => candidate.textContent?.trim() === label)[nth]
    if (!found) throw new Error(`no button ${label}`)
    found.click()
}

const byId = (root: ParentNode, id: string): HTMLElement | null => root.querySelector(`[data-testid="${id}"]`)
const unreadable = (): RunStateRead => ({ ok: false, reason: 'unreadable' })

beforeEach(() => {
    vi.clearAllMocks()
    resetRemindRuntimeForTests()
    resetRunnerStatusForTests()
    resetPageStorageModeForTests()
    DBState.db = { utilitySchedules: [] } as unknown as Database
    hostState.tools = false
    mocks.isAndroid.mockReturnValue(false)
    mocks.readNote.mockResolvedValue({ kind: 'not-node' })
    mocks.lastNote.mockReturnValue(null)
    mocks.lastZone.mockReturnValue(null)
    mocks.stopRun.mockResolvedValue({ ok: true })
    mocks.unpair.mockResolvedValue('removed')
    mocks.listPushDevices.mockResolvedValue({ state: 'ok', devices: [] })
    mocks.setScheduleSwitch.mockResolvedValue({ ok: true })
    mocks.alertConfirm.mockResolvedValue(true)
    mocks.setRunPaused.mockReturnValue({ ok: true })
    mocks.deleteRun.mockResolvedValue({ ok: true })
    mocks.editRun.mockResolvedValue({ ok: true, armed: true })
    mocks.prepareRun.mockResolvedValue({ ok: true, presetName: 'Alpha', caps })
    mocks.saveRunCaps.mockResolvedValue({ ok: true })
    mocks.resetRunCaps.mockResolvedValue({ ok: true })
})

afterEach(() => {
    for (const component of mounted.splice(0)) unmount(component)
    document.body.replaceChildren()
})

describe('the state of the section', () => {
    test('T-W2 nothing is rendered until the first read answers', async () => {
        let answer: (value: RunListing) => void = () => {}
        mocks.listRuns.mockReturnValue(new Promise<RunListing>((resolve) => { answer = resolve }))
        const target = document.createElement('div')
        document.body.appendChild(target)
        mounted.push(mount(ScheduledRunsSection, { target }))
        await settle()
        expect(target.querySelector('*')).toBeNull()
        answer(listing([]))
        await settle()
        expect(byId(target, 'scheduled-runs-section')).not.toBeNull()
    })

    test('T-W2 the switch is live, shows the stored value, and has no locked note', async () => {
        const off = await render(listing([row('a1', 'active')]))
        const box = off.querySelector<HTMLInputElement>('input[type="checkbox"]')!
        expect(box.disabled).toBe(false)
        expect(box.checked).toBe(false)
        expect(byId(off, 'scheduled-runs-locked-note')).toBeNull()
        document.body.replaceChildren()
        const on = await render(listing([], okState({ switchOn: true })))
        expect(on.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true)
    })

    test('T-W2 M22 off the app the list is read-only: no switch, no Limits, no button, and the off-app line', async () => {
        const root = await render(listing([row('a1', 'active'), row('p2', 'paused'), row('w3', 'newer', { inert: true })], { ok: false, reason: 'unsupported' }))
        expect(byId(root, 'scheduled-runs-off-app')?.textContent).toBe(text.offAppNote)
        expect(root.querySelector('input[type="checkbox"]')).toBeNull()
        expect(byId(root, 'scheduled-runs-limits')).toBeNull()
        expect(byId(root, 'scheduled-runs-locked-note')).toBeNull()
        expect(byId(root, 'scheduled-runs-runner-status')).toBeNull()
        expect(labels(root)).toEqual([])
        expect(root.querySelectorAll('[data-testid="scheduled-run-item"]')).toHaveLength(3)
        expect(byId(root, 'scheduled-runs-group-needs-confirmation')).toBeNull()
    })

    test('T-W2 (E2b) off the app with no run there is no empty line, since it points to a Schedule button the web page lacks', async () => {
        const root = await render(listing([], { ok: false, reason: 'unsupported' }))
        expect(byId(root, 'scheduled-runs-off-app')).not.toBeNull()
        expect(byId(root, 'scheduled-runs-empty')).toBeNull()
    })

    test('T-W2 an unreadable state shows its banner, no switch, read-only Limits, and keeps only Pause and Delete (N3)', async () => {
        const root = await render(listing([row('a1', 'active'), row('p2', 'paused')], unreadable()))
        expect(byId(root, 'scheduled-runs-state-banner')?.textContent).toBe(text.stateUnreadableBanner)
        expect(root.querySelector('input[type="checkbox"]')).toBeNull()
        expect(byId(root, 'scheduled-runs-locked-note')).toBeNull()
        expect(byId(root, 'scheduled-runs-runner-status')).toBeNull()
        const inputs = [...root.querySelectorAll<HTMLInputElement>('[data-testid^="scheduled-runs-cap-"]')].filter((node) => node.tagName === 'INPUT')
        expect(inputs).toHaveLength(6)
        expect(inputs.every((input) => input.readOnly)).toBe(true)
        const defaults = capsOf(undefined)
        expect(inputs.map((input) => input.value)).toEqual([defaults.replyTokens, defaults.minutes, defaults.runsPerDay, defaults.tokensPerDay, defaults.maxSchedules, defaults.lateMinutes].map(String))
        const limits = byId(root, 'scheduled-runs-limits')!
        expect(labels(limits)).toEqual([])
        expect(labels(root)).toEqual([text.pause, text.delete, text.resume, text.delete])
        expect(byId(root, 'scheduled-runs-group-needs-confirmation')).toBeNull()
    })

    test.each<['sealed' | 'failed']>([['sealed'], ['failed']])('T-W2 a %s read keeps Pause and Delete, drops Edit and Turn on again', async (reason) => {
        const root = await render(listing([row('a1', 'active')], { ok: false, reason }))
        expect(labels(root)).toEqual([text.pause, text.delete])
        expect(root.querySelector('input[type="checkbox"]')).toBeNull()
        if (reason === 'sealed') {
            expect(byId(root, 'scheduled-runs-sealed-note')?.textContent).toBe(text.sealedNote)
        } else {
            expect(byId(root, 'scheduled-runs-action-error')?.textContent).toBe(text.failStoreRefused)
        }
    })

    test('T-W2 M28 a read that is not ok never offers Edit or Turn on again, whatever group a row is in', async () => {
        const root = await render(listing([row('a1', 'active'), row('c2', 'needs-confirmation')], unreadable()))
        expect(labels(root)).not.toContain(text.edit)
        expect(labels(root)).not.toContain(text.turnOnAgain)
    })

    test('T-W2 an unreadable day shows the banner and no action', async () => {
        const root = await render(listing([], okState({ dayUnreadable: true })))
        const banner = byId(root, 'scheduled-runs-day-banner')!
        expect(banner.textContent).toBe(text.dayUnreadableBanner)
        expect(banner.querySelector('button')).toBeNull()
        const calm = await render(listing([]))
        expect(byId(calm, 'scheduled-runs-day-banner')).toBeNull()
    })

    test('T-W2 no run shows the empty line, and no group', async () => {
        const root = await render(listing([]))
        expect(byId(root, 'scheduled-runs-empty')?.textContent).toBe(text.empty)
        expect(root.querySelector('[data-testid^="scheduled-runs-group-"]')).toBeNull()
    })

    test('T-W2 an unreadable list container shows no empty line', async () => {
        const root = await render(listing([], okState(), { listUnreadable: true }))
        expect(byId(root, 'scheduled-runs-empty')).toBeNull()
    })
})

describe('the rows', () => {
    test('T-W2 each group shows in the fixed order with its heading', async () => {
        const root = await render(listing([
            row('w4', 'newer', { inert: true }), row('c3', 'needs-confirmation'), row('p2', 'paused'), row('a1', 'active'),
        ]))
        const order = [...root.querySelectorAll('[data-testid^="scheduled-runs-group-"]')].map((node) => node.getAttribute('data-testid'))
        expect(order).toEqual(['active', 'paused', 'needs-confirmation', 'newer'].map((group) => `scheduled-runs-group-${group}`))
        expect(byId(root, 'scheduled-runs-group-active')!.querySelector('h4')?.textContent).toBe(text.groupActive)
        expect(byId(root, 'scheduled-runs-group-newer')!.querySelector('h4')?.textContent).toBe(text.groupNewer)
    })

    test('T-W2 a row leads with its time, then its text, conversation and preset, repeat, next and last', async () => {
        const root = await render(listing([
            row('a1', 'active', { repeat: { kind: 'weekly', days: [1, 3] }, nextAt: Date.UTC(2027, 0, 5, 9, 30), last: { state: 'done', at: Date.UTC(2027, 0, 4, 9, 31), slotAt: 1 } as never }),
        ]))
        const item = root.querySelector<HTMLElement>('[data-testid="scheduled-run-item"]')!
        const time = byId(item, 'scheduled-run-time')!
        expect(time.className).toContain('text-xl')
        expect(time.className).toContain('font-semibold')
        expect(time.className).toContain('tabular-nums')
        expect(time.textContent).toContain('9:30')
        expect(byId(item, 'scheduled-run-text')?.textContent).toBe('text a1')
        expect(byId(item, 'scheduled-run-meta')?.textContent).toBe('Trip plan')
        expect(byId(item, 'scheduled-run-preset')?.textContent).toBe(language.scheduledRuns.runsWith('Alpha'))
        const strip = item.querySelector('[data-testid="week-strip"]')!
        expect(strip.getAttribute('aria-hidden')).toBe('true')
        expect([...strip.querySelectorAll('[data-day]')].filter((day) => day.getAttribute('data-filled') === 'true').map((day) => day.getAttribute('data-day'))).toEqual(['1', '3'])
        expect(byId(item, 'scheduled-run-next')?.textContent).toContain('Next:')
        expect(byId(item, 'scheduled-run-last')?.textContent).toContain('Last: done')
    })

    test('T-W2 (F1) the title and the preset are separate elements, and a run with no preset has no preset element', async () => {
        const root = await render(listing([row('a1', 'active'), row('a2', 'active', { presetName: null })]))
        const items = [...root.querySelectorAll('[data-testid="scheduled-run-item"]')]
        expect(byId(items[0] as HTMLElement, 'scheduled-run-meta')?.textContent).toBe('Trip plan')
        expect(byId(items[0] as HTMLElement, 'scheduled-run-preset')?.textContent).toBe('Runs with Alpha')
        expect(byId(items[1] as HTMLElement, 'scheduled-run-meta')?.textContent).toBe('Trip plan')
        expect(byId(items[1] as HTMLElement, 'scheduled-run-preset')).toBeNull()
    })

    test('T-W2 weekdays fill Monday to Friday, daily fills seven, and a once run shows its date and no strip', async () => {
        const root = await render(listing([
            row('a1', 'active', { repeat: { kind: 'weekdays' } }),
            row('a2', 'active', { repeat: { kind: 'daily' } }),
            row('a3', 'active', { repeat: { kind: 'once', date: '2027-03-03' } }),
        ]))
        const items = [...root.querySelectorAll('[data-testid="scheduled-run-item"]')]
        const filled = (item: Element) => [...item.querySelectorAll('[data-filled="true"]')].map((node) => node.getAttribute('data-day'))
        expect(filled(items[0])).toEqual(['1', '2', '3', '4', '5'])
        expect(filled(items[1])).toHaveLength(7)
        expect(items[2].querySelector('[data-testid="week-strip"]')).toBeNull()
        expect(byId(items[2], 'scheduled-run-repeat')?.textContent).toContain('2027')
    })

    test.each<[string, WallRepeat, string]>([
        ['every 4 hours', { kind: 'hours', every: 4 }, text.repeatHoursOn(4)],
        ['monthly', { kind: 'monthly', day: 31 }, text.repeatMonthlyOn(31)],
    ])('T18 a run that repeats %s shows its sentence and no week strip', async (_name, repeat, sentence) => {
        const root = await render(listing([row('h1', 'active', { repeat })]))
        const item = root.querySelector('[data-testid="scheduled-run-item"]')!
        expect(item.querySelector('[data-testid="week-strip"]')).toBeNull()
        expect(byId(item, 'scheduled-run-repeat')?.textContent?.trim()).toBe(sentence)
    })

    test('T-W2 a paused row says Paused and offers Resume', async () => {
        const root = await render(listing([row('p1', 'paused')]))
        expect(byId(root, 'scheduled-run-paused')?.textContent).toBe(text.paused)
        expect(labels(root)).toContain(text.resume)
        expect(labels(root)).not.toContain(text.pause)
    })

    test('T-W2 a needs-confirmation row has its note, Edit, Turn on again, Pause and Delete', async () => {
        const root = await render(listing([row('c1', 'needs-confirmation')]))
        expect(byId(root, 'scheduled-run-note')?.textContent).toBe(text.needsConfirmationNote)
        expect(labels(root)).toEqual([text.edit, text.turnOnAgain, text.pause, text.delete])
    })

    test('T-W2 (N4) a newer row shows only the newer note: no next, no last, and Delete only', async () => {
        const opaque = row('n1', 'newer', { nextAt: 5, last: { state: 'done', at: 5, slotAt: 5 } as never })
        const root = await render(listing([opaque, row('w2', 'newer', { inert: true })]))
        for (const item of root.querySelectorAll('[data-testid="scheduled-run-item"]')) {
            expect(item.querySelector('[data-testid="scheduled-run-note"]')?.textContent).toBe(text.newerNote)
            expect(item.querySelector('[data-testid="scheduled-run-next"]')).toBeNull()
            expect(item.querySelector('[data-testid="scheduled-run-last"]')).toBeNull()
        }
        expect(labels(root)).toEqual([text.delete, text.delete])
    })

    test('T-W2 (E1) a row whose conversation was deleted reads Conversation deleted and has no Edit or Turn on again', async () => {
        const root = await render(listing([
            row('a1', 'active', { conversationGone: true, title: null }),
            row('c2', 'needs-confirmation', { conversationGone: true, title: null }),
        ]))
        for (const meta of root.querySelectorAll('[data-testid="scheduled-run-meta"]')) {
            expect(meta.textContent).toContain(language.reminders.conversationDeleted)
        }
        expect(labels(root)).toEqual([text.pause, text.delete, text.pause, text.delete])
        expect(labels(root)).not.toContain(text.turnOnAgain)
    })

    test('T-W2 a conversation with no title reads Untitled conversation', async () => {
        const root = await render(listing([row('a1', 'active', { title: null })]))
        expect(byId(root, 'scheduled-run-meta')?.textContent).toContain(language.reminders.untitledConversation)
    })
})

describe('the actions', () => {
    test('T-W2 Delete asks first: a cancel calls nothing, a confirm calls the command with the view', async () => {
        const target = row('a1', 'active')
        const root = await render(listing([target]))
        mocks.alertConfirm.mockResolvedValueOnce(false)
        press(root, text.delete)
        await settle()
        expect(mocks.alertConfirm).toHaveBeenCalledWith(text.deleteConfirm)
        expect(mocks.deleteRun).not.toHaveBeenCalled()
        press(root, text.delete)
        await settle()
        expect(mocks.deleteRun).toHaveBeenCalledWith(target.view)
    })

    test('T-W2 Pause and Resume call the command with the view and the new state', async () => {
        const active = row('a1', 'active')
        const paused = row('p2', 'paused')
        const root = await render(listing([active, paused]))
        press(root, text.pause)
        await settle()
        expect(mocks.setRunPaused).toHaveBeenLastCalledWith(active.view, true)
        press(root, text.resume)
        await settle()
        expect(mocks.setRunPaused).toHaveBeenLastCalledWith(paused.view, false)
    })

    test('T-W2 (E4) a second action reaching the handler while the first is pending calls nothing again', async () => {
        let release: (value: { ok: true }) => void = () => {}
        mocks.setRunPaused.mockReturnValue(new Promise((resolve) => { release = resolve }))
        const root = await render(listing([row('a1', 'active')]))
        // No flush between the two clicks: the button is not yet disabled, so the second click reaches the handler.
        press(root, text.pause)
        press(root, text.pause)
        expect(mocks.setRunPaused).toHaveBeenCalledTimes(1)
        release({ ok: true })
        await settle()
    })

    test('T-W2 Turn on again opens the card pre-filled, and its Save calls editRun with the stored fields', async () => {
        const target = row('c1', 'needs-confirmation', { repeat: { kind: 'weekly', days: [2, 4] }, h: 7, m: 5 })
        const root = await render(listing([target]))
        press(root, text.turnOnAgain)
        await settle()
        expect(root.querySelector<HTMLTextAreaElement>('[data-testid="schedule-run-text"]')?.value).toBe('text c1')
        expect(root.querySelector<HTMLInputElement>('[data-testid="schedule-run-time"]')?.value).toBe('07:05')
        press(byId(root, 'schedule-run-card')!, text.cardSave)
        await settle()
        expect(mocks.editRun).toHaveBeenCalledWith(target.view, { text: 'text c1', h: 7, m: 5, repeat: { kind: 'weekly', days: [2, 4] } })
    })

    test('T3b-14 Edit hands the card the item members and the arm auth of its row', async () => {
        hostState.tools = true
        mocks.prepareRun.mockResolvedValue({ ok: true, presetName: 'Alpha', caps, assistantName: 'Ada' })
        const target = row('t1', 'active')
        target.fields = { ...target.fields!, tools: true, onException: 'notify' }
        target.auth = { tools: true, files: true }
        const root = await render(listing([target]))
        press(root, text.edit)
        await settle()
        expect(root.querySelector<HTMLInputElement>('[data-testid="schedule-run-tools"] input')?.checked).toBe(true)
        expect(root.querySelector<HTMLInputElement>('[data-testid="schedule-run-files"] input')?.checked).toBe(true)
        expect(root.querySelector<HTMLInputElement>('[data-testid="schedule-run-exception-notify"]')?.checked).toBe(true)
    })

    test('the card of a row is handed its picked servers, and Save hands them back', async () => {
        hostState.tools = true
        mocks.prepareRun.mockResolvedValue({ ok: true, presetName: 'Alpha', caps, assistantName: 'Ada' })
        mocks.editRun.mockResolvedValue({ ok: true, armed: true })
        const pick = { id: 'one', hash: 'e'.repeat(64) }
        const server = { v: 1, id: 'one', kind: 'http', name: 'First', http: { url: 'https://one.example.invalid/mcp' }, rev: 'a'.repeat(32), createdAt: 1, updatedAt: 1 }
        DBState.db.utilityMcpServers = [server] as unknown as typeof DBState.db.utilityMcpServers
        const target = row('t1', 'active')
        target.fields = { ...target.fields!, tools: true, onException: 'deny' }
        target.auth = { tools: true, files: false, services: [pick] }
        const root = await render(listing([target]))
        press(root, text.edit)
        await settle()
        expect(byId(root, 'schedule-run-server')).not.toBeNull()
        press(byId(root, 'schedule-run-card')!, text.cardSave)
        await settle()
        expect(mocks.editRun.mock.calls[0][1].authority).toEqual({ tools: true, files: false, onException: 'deny', services: [pick] })
        delete DBState.db.utilityMcpServers
    })

    test('T-W2 Edit opens the card and Cancel closes it', async () => {
        const root = await render(listing([row('a1', 'active')]))
        press(root, text.edit)
        await settle()
        expect(byId(root, 'schedule-run-card')).not.toBeNull()
        press(byId(root, 'schedule-run-card')!, text.cardCancel)
        await settle()
        expect(byId(root, 'schedule-run-card')).toBeNull()
    })

    test('T-W2 a refused action shows its message, and a throwing one the generic message', async () => {
        mocks.deleteRun.mockResolvedValueOnce({ ok: false, reason: 'absent' })
        const root = await render(listing([row('a1', 'active')]))
        press(root, text.delete)
        await settle()
        expect(root.querySelector('[role="alert"]')?.textContent).toBe(text.failAbsent)
        mocks.deleteRun.mockRejectedValueOnce(new Error('boom'))
        vi.spyOn(console, 'error').mockImplementation(() => {})
        press(root, text.delete)
        await settle()
        expect(root.querySelector('[role="alert"]')?.textContent).toBe(text.failGeneric)
    })
})

describe('the refresh', () => {
    test('T-W2 the list is read again on a list change and on a rescan', async () => {
        await render(listing([]))
        expect(mocks.listRuns).toHaveBeenCalledTimes(1)
        requestRescan()
        await settle()
        expect(mocks.listRuns).toHaveBeenCalledTimes(2)
        DBState.db.utilitySchedules = []
        await settle()
        expect(mocks.listRuns.mock.calls.length).toBeGreaterThanOrEqual(3)
    })

    test('T-W2 a slow older answer never replaces a newer one', async () => {
        const slow = listing([row('a1', 'active')])
        let release: (value: RunListing) => void = () => {}
        mocks.listRuns.mockReturnValueOnce(new Promise<RunListing>((resolve) => { release = resolve }))
        const target = document.createElement('div')
        document.body.appendChild(target)
        mounted.push(mount(ScheduledRunsSection, { target }))
        await settle()
        mocks.listRuns.mockResolvedValueOnce(listing([]))
        requestRescan()
        await settle()
        expect(byId(target, 'scheduled-runs-empty')).not.toBeNull()
        release(slow)
        await settle()
        expect(byId(target, 'scheduled-runs-empty')).not.toBeNull()
        expect(target.querySelector('[data-testid="scheduled-run-item"]')).toBeNull()
    })

    test('T-W2 the section adds no themeable part and has exactly one switch', async () => {
        const root = await render(listing([row('a1', 'active')]))
        expect(root.innerHTML).not.toContain('data-part')
        expect(root.querySelectorAll('input[type="checkbox"]')).toHaveLength(1)
    })
})

describe('the switch', () => {
    const box = (root: ParentNode): HTMLInputElement => root.querySelector<HTMLInputElement>('input[type="checkbox"]')!

    test('T1 cancelling the confirm leaves the box off and writes nothing; confirming writes true once', async () => {
        const root = await render(listing([]))
        mocks.alertConfirm.mockResolvedValueOnce(false)
        box(root).click()
        await settle()
        expect(mocks.alertConfirm).toHaveBeenCalledTimes(1)
        expect(mocks.setScheduleSwitch).not.toHaveBeenCalled()
        expect(box(root).checked).toBe(false)
        box(root).click()
        await settle()
        expect(mocks.setScheduleSwitch).toHaveBeenCalledTimes(1)
        expect(mocks.setScheduleSwitch).toHaveBeenCalledWith(true)
    })

    test('T1b ON asks the Android text on Android and the desktop text elsewhere, and the two differ', async () => {
        expect(text.switchConfirmAndroid).not.toBe(text.switchConfirmDesktop)
        const desktop = await render(listing([]))
        box(desktop).click()
        await settle()
        expect(mocks.alertConfirm).toHaveBeenLastCalledWith(text.switchConfirmDesktop)
        document.body.replaceChildren()
        mocks.isAndroid.mockReturnValue(true)
        const android = await render(listing([]))
        box(android).click()
        await settle()
        expect(mocks.alertConfirm).toHaveBeenLastCalledWith(text.switchConfirmAndroid)
    })

    test('T1c a refresh while the confirm is pending does not flip the box; the final refresh syncs it', async () => {
        const root = await render(listing([]))
        let answer: (ok: boolean) => void = () => { }
        mocks.alertConfirm.mockReturnValueOnce(new Promise<boolean>((resolve) => { answer = resolve }))
        box(root).click()
        await settle()
        expect(box(root).checked).toBe(true)
        mocks.listRuns.mockResolvedValue(listing([], okState({ switchOn: false })))
        requestRescan()
        await settle()
        expect(box(root).checked).toBe(true)
        mocks.listRuns.mockResolvedValue(listing([], okState({ switchOn: true })))
        answer(true)
        await settle()
        expect(mocks.setScheduleSwitch).toHaveBeenCalledWith(true)
        expect(box(root).checked).toBe(true)
    })

    test('E-b a second toggle during the ON confirm starts no concurrent write', async () => {
        const root = await render(listing([]))
        let answer: (ok: boolean) => void = () => { }
        mocks.alertConfirm.mockReturnValueOnce(new Promise<boolean>((resolve) => { answer = resolve }))
        box(root).click()
        await settle()
        box(root).click()
        await settle()
        expect(mocks.setScheduleSwitch).not.toHaveBeenCalled()
        answer(true)
        await settle()
        expect(mocks.setScheduleSwitch).toHaveBeenCalledTimes(1)
        expect(mocks.setScheduleSwitch).toHaveBeenCalledWith(true)
    })

    test('T2 OFF writes false without asking, and a native refusal shows its own message', async () => {
        mocks.setScheduleSwitch.mockResolvedValueOnce({ ok: false, reason: 'native-refused' })
        const root = await render(listing([], okState({ switchOn: true })))
        box(root).click()
        await settle()
        expect(mocks.alertConfirm).not.toHaveBeenCalled()
        expect(mocks.setScheduleSwitch).toHaveBeenCalledWith(false)
        expect(byId(root, 'scheduled-runs-action-error')?.textContent).toBe(text.failNativeRefused)
    })

    test('T-E3 the box is disabled while another command runs and live again afterwards', async () => {
        let release: (value: { ok: true }) => void = () => { }
        mocks.setRunPaused.mockReturnValue(new Promise((resolve) => { release = resolve }))
        const root = await render(listing([row('a1', 'active')]))
        press(root, text.pause)
        await settle()
        expect(box(root).disabled).toBe(true)
        release({ ok: true })
        await settle()
        expect(box(root).disabled).toBe(false)
    })
})

describe('the runner status line', () => {
    const line = (root: ParentNode): HTMLElement | null => byId(root, 'scheduled-runs-runner-status')

    test('T4 it shows for waiting and gave-up with the switch on, follows the status live, and is absent for running and no-host', async () => {
        const root = await render(listing([], okState({ switchOn: true })))
        expect(line(root)?.textContent).toBe(text.runnerWaiting)
        expect(line(root)?.getAttribute('role')).toBe('status')
        setRunnerStatus('gave-up')
        await settle()
        expect(line(root)?.textContent).toBe(text.runnerGaveUp)
        expect(line(root)?.className).toContain('text-draculared')
        setRunnerStatus('running')
        await settle()
        expect(line(root)).toBeNull()
        setRunnerStatus('no-host')
        await settle()
        expect(line(root)).toBeNull()
    })

    test('T4 the switch off shows no line, whatever the status', async () => {
        const root = await render(listing([], okState({ switchOn: false })))
        expect(line(root)).toBeNull()
        setRunnerStatus('gave-up')
        await settle()
        expect(line(root)).toBeNull()
    })

    test('T4 a status that changed before the section mounted is shown at mount', async () => {
        setRunnerStatus('gave-up')
        const root = await render(listing([], okState({ switchOn: true })))
        expect(line(root)?.textContent).toBe(text.runnerGaveUp)
    })

    test('T4b a read-only page shows no line; a store2 page shows it', async () => {
        setPageStorageMode({ kind: 'read-only', reason: 'backend-unavailable' })
        setRunnerStatus('gave-up')
        const root = await render(listing([], okState({ switchOn: true })))
        expect(line(root)).toBeNull()
        setRunnerStatus('waiting-for-host')
        await settle()
        expect(line(root)).toBeNull()
        setPageStorageMode({ kind: 'store2' })
        await settle()
        expect(line(root)?.textContent).toBe(text.runnerWaiting)
    })
})

describe('Run now', () => {
    const missed = (at = Date.UTC(2027, 0, 4, 9, 31)): RunListEntry['last'] => ({ slot: 's1', slotAt: 1000, state: 'missed', at, owner: null })
    const runNowButton = (root: ParentNode): HTMLButtonElement | null => byId(root, 'scheduled-run-now')?.querySelector('button') ?? null

    beforeEach(() => {
        setRunnerStatus('running')
        mocks.runNowAction.mockResolvedValue({ kind: 'none' } satisfies RunNowOutcome)
    })

    test('R1 an eligible missed row offers Run now', async () => {
        const root = await render(listing([row('a1', 'active', { last: missed() })]))
        expect(byId(root, 'scheduled-run-now')).not.toBeNull()
        expect(runNowButton(root)?.textContent?.trim()).toBe(text.runNow)
        expect(labels(root)[0]).toBe(text.runNow)
    })

    test('R2 a tap hands the entry to the action once, shows its error or note, and reads the list again', async () => {
        const target = row('a1', 'active', { last: missed() })
        const root = await render(listing([target]))
        mocks.runNowAction.mockResolvedValueOnce({ kind: 'error', text: 'It failed.' })
        const before = mocks.listRuns.mock.calls.length
        runNowButton(root)!.click()
        await settle()
        expect(mocks.runNowAction).toHaveBeenCalledTimes(1)
        expect(mocks.runNowAction.mock.calls[0][0].fields).toEqual(target.fields)
        expect(byId(root, 'scheduled-runs-action-error')?.textContent).toBe('It failed.')
        expect(mocks.listRuns.mock.calls.length).toBeGreaterThan(before)
        mocks.runNowAction.mockResolvedValueOnce({ kind: 'note', text: 'It was sent.' })
        runNowButton(root)!.click()
        await settle()
        expect(byId(root, 'scheduled-runs-action-note')?.textContent).toBe('It was sent.')
        expect(byId(root, 'scheduled-runs-action-error')).toBeNull()
    })

    test('R3 an answer of none shows no error and no note', async () => {
        const root = await render(listing([row('a1', 'active', { last: missed() })]))
        expect(byId(root, 'scheduled-run-now')).not.toBeNull()
        runNowButton(root)!.click()
        await settle()
        expect(mocks.runNowAction).toHaveBeenCalledTimes(1)
        expect(byId(root, 'scheduled-runs-action-error')).toBeNull()
        expect(byId(root, 'scheduled-runs-action-note')).toBeNull()
    })

    test('R4 a run done by you reads done by you, and a plain done run keeps its line', async () => {
        const at = Date.UTC(2027, 0, 4, 9, 31)
        const byYou = await render(listing([row('a1', 'active', { last: { slot: 's1', slotAt: 1000, state: 'done', reason: 'by-you', at, owner: null } })]))
        const line = byId(byYou, 'scheduled-run-last')!.textContent
        expect(line).not.toBe(text.lastDone(formatRunWhen(at)))
        expect(line).toBe(text.lastDoneByYou(formatRunWhen(at)))
    })

    test('R5 while a Run now is in flight its buttons are disabled, a second tap does nothing, and only the row\'s own actions lock', async () => {
        let release: (value: RunNowOutcome) => void = () => {}
        mocks.runNowAction.mockReturnValue(new Promise<RunNowOutcome>((resolve) => { release = resolve }))
        const root = await render(listing([row('a1', 'active', { last: missed() }), row('a2', 'active', { last: missed() })]))
        const items = [...root.querySelectorAll<HTMLElement>('[data-testid="scheduled-run-item"]')]
        const deleteOf = (item: HTMLElement): HTMLButtonElement => [...item.querySelectorAll('button')].find((button) => button.textContent?.trim() === text.delete)!
        expect(runNowButton(items[0])).not.toBeNull()
        runNowButton(items[0])!.click()
        runNowButton(items[0])!.click()
        await settle()
        expect(mocks.runNowAction).toHaveBeenCalledTimes(1)
        expect(runNowButton(items[0])!.disabled).toBe(true)
        expect(runNowButton(items[1])!.disabled).toBe(true)
        expect(deleteOf(items[0]).disabled).toBe(true)
        expect(deleteOf(items[1]).disabled).toBe(false)
        release({ kind: 'none' })
        await settle()
        expect(runNowButton(items[0])!.disabled).toBe(false)
        expect(deleteOf(items[0]).disabled).toBe(false)
    })

    test.each<[string, RunListEntry['last']]>([
        ['done', { slot: 's1', slotAt: 1000, state: 'done', at: 5, owner: null }],
        ['done by you', { slot: 's1', slotAt: 1000, state: 'done', reason: 'by-you', at: 5, owner: null }],
        ['failed', { slot: 's1', slotAt: 1000, state: 'failed', at: 5, owner: null }],
        ['no entry', null],
    ])('G1 (G) a row whose last outcome is %s has no Run now', async (_name, last) => {
        const root = await render(listing([row('a1', 'active', { last })]))
        expect(byId(root, 'scheduled-run-item')).not.toBeNull()
        expect(byId(root, 'scheduled-run-now')).toBeNull()
    })

    test('G1 (G) a row whose conversation is gone has no Run now', async () => {
        const root = await render(listing([row('a1', 'active', { last: missed(), conversationGone: true, title: null })]))
        expect(byId(root, 'scheduled-run-item')).not.toBeNull()
        expect(byId(root, 'scheduled-run-now')).toBeNull()
    })

    test('G2 (G) with no host to run on there is no Run now, and it comes back with the host', async () => {
        setRunnerStatus('no-host')
        const root = await render(listing([row('a1', 'active', { last: missed() })]))
        expect(byId(root, 'scheduled-run-item')).not.toBeNull()
        expect(byId(root, 'scheduled-run-now')).toBeNull()
        setRunnerStatus('running')
        await settle()
        expect(byId(root, 'scheduled-run-now')).not.toBeNull()
    })

    test('G3 (G) a read-only page has no Run now', async () => {
        setPageStorageMode({ kind: 'read-only', reason: 'backend-unavailable' })
        const root = await render(listing([row('a1', 'active', { last: missed() })]))
        expect(byId(root, 'scheduled-run-item')).not.toBeNull()
        expect(byId(root, 'scheduled-run-now')).toBeNull()
    })

    test('G4 (G) off the app there is no Run now', async () => {
        const root = await render(listing([row('a1', 'active', { last: missed() })], { ok: false, reason: 'unsupported' }))
        expect(byId(root, 'scheduled-run-item')).not.toBeNull()
        expect(byId(root, 'scheduled-run-now')).toBeNull()
    })

    test('G5 (G) a plain done run keeps the done line', async () => {
        const at = Date.UTC(2027, 0, 4, 9, 31)
        const root = await render(listing([row('a1', 'active', { last: { slot: 's1', slotAt: 1000, state: 'done', at, owner: null } })]))
        expect(byId(root, 'scheduled-run-last')?.textContent).toBe(text.lastDone(formatRunWhen(at)))
    })
})
describe('a last run whose reply was left unfinished', () => {
    test('the row does not say done, and says how to get the rest', async () => {
        const at = Date.UTC(2027, 0, 4, 9, 31)
        const root = await render(listing([row('a1', 'active', { last: { slot: 's1', slotAt: 1000, state: 'done', at, owner: null }, lastUnfinished: true })]))
        expect(byId(root, 'scheduled-run-last')?.textContent).toBe(text.lastUnfinished(formatRunWhen(at)))
        expect(byId(root, 'scheduled-run-last-reason')?.textContent).toBe(text.lastReasonUnfinished)
    })
})
describe('T31 why the last run was skipped', () => {
    const skipped = (reason: string, state: 'skipped' | 'failed' | 'done' = 'skipped') => ({ slot: 's1', slotAt: 1000, state, reason, at: Date.UTC(2027, 0, 4, 9, 31), owner: null }) as never
    const reasonOf = async (last: never): Promise<string | null> => {
        const root = await render(listing([row('a1', 'active', { last })]))
        return byId(root, 'scheduled-run-last-reason')?.textContent ?? null
    }

    test('T31 (R) a skip for the cap or for the length shows its reason and remedy', async () => {
        expect(await reasonOf(skipped('conversation-cap'))).toContain('token cap')
        expect(await reasonOf(skipped('prompt-too-long'))).toContain(language.utility.compactNow)
    })

    test('T31 (G) another reason, a slot done by hand and a failed run show none', async () => {
        expect(await reasonOf(skipped('outbox-full'))).toBeNull()
        expect(await reasonOf(skipped('by-you', 'done'))).toBeNull()
        expect(await reasonOf(skipped('conversation-cap', 'failed'))).toBeNull()
    })
})
describe('T4-11 the Node runner lines', () => {
    const lineIds = (root: ParentNode): string[] => [...root.querySelectorAll('[data-testid^="scheduled-runs-node-"]:not([data-testid$="-unpair"])')].map((node) => node.getAttribute('data-testid') ?? '')

    test('a closed gate shows the no-runner line in place of the app-only note', async () => {
        mocks.readNote.mockResolvedValue({ kind: 'no-runner' })
        const root = await render(listing([], { ok: false, reason: 'unsupported' }))
        expect(byId(root, 'scheduled-runs-no-runner')?.textContent).toBe(text.nodeNoRunner)
        expect(byId(root, 'scheduled-runs-off-app')).toBeNull()
    })

    test('a paired runner shows the offline, zone and key-reference lines under the switch', async () => {
        mocks.readNote.mockResolvedValue({ kind: 'paired', offline: true, zone: 'Asia/Seoul', zoneRejected: null })
        const root = await render(listing([]))
        expect(lineIds(root)).toEqual(['scheduled-runs-node-offline', 'scheduled-runs-node-zone', 'scheduled-runs-node-key-ref'])
        expect(byId(root, 'scheduled-runs-node-zone')?.textContent).toBe(text.nodeTimeZone('Asia/Seoul'))
        expect(byId(root, 'scheduled-runs-node-offline')?.textContent).toBe(text.nodeRunnerOffline('15 minutes'))
        expect(byId(root, 'scheduled-runs-node-key-ref')?.textContent).toBe(text.nodeKeyRefNote)
    })

    test('an online runner with no zone yet shows the unknown-zone line and no offline line', async () => {
        mocks.readNote.mockResolvedValue({ kind: 'paired', offline: false, zone: null, zoneRejected: null })
        const root = await render(listing([]))
        expect(lineIds(root)).toEqual(['scheduled-runs-node-zone', 'scheduled-runs-node-key-ref'])
        expect(byId(root, 'scheduled-runs-node-zone')?.textContent).toMatch(/isn't known yet/)
    })

    test.each([['unpaired', text.nodeUnpairedReload], ['not-holder', text.nodeNotHolder]] as const)('a %s note shows only its own line', async (kind, line) => {
        mocks.readNote.mockResolvedValue({ kind })
        const root = await render(listing([]))
        expect(lineIds(root)).toEqual([`scheduled-runs-node-${kind}`])
        expect(byId(root, `scheduled-runs-node-${kind}`)?.textContent).toBe(line)
    })

    test('a Tauri page (not-node) shows no Node line', async () => {
        const root = await render(listing([]))
        expect(lineIds(root)).toEqual([])
    })

    test('turning the switch on on a Node page asks the Node confirm', async () => {
        mocks.readNote.mockResolvedValue({ kind: 'paired', offline: false, zone: 'UTC', zoneRejected: null })
        const root = await render(listing([]))
        root.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()
        await settle()
        expect(mocks.alertConfirm).toHaveBeenLastCalledWith(text.switchConfirmNode)
    })
})
describe('T4-22 T4-28 T4-31 T4-32 T4-34 a Node page', () => {
    const PAIRED: NodeRunnerNote = { kind: 'paired', offline: false, zone: 'Pacific/Kiritimati', zoneRejected: null }
    const missed = (): RunListEntry['last'] => ({ slot: 's1', slotAt: 1000, state: 'missed', at: Date.UTC(2027, 0, 4, 9, 31), owner: null })
    const claimed = (slot = 's1'): RunListEntry['last'] => ({ slot, slotAt: 1000, state: 'claimed', at: Date.UTC(2027, 0, 4, 9, 31), owner: null })
    const button = (root: ParentNode, id: string): HTMLButtonElement | null => byId(root, id)?.querySelector('button') ?? null

    beforeEach(() => {
        setRunnerStatus('no-host')
        mocks.readNote.mockResolvedValue(PAIRED)
    })

    describe('T4-22 Run now', () => {
        test('it is offered on a paired page with an answered note, though the page has no runner of its own', async () => {
            const root = await render(listing([row('a1', 'active', { last: missed() })]))
            expect(button(root, 'scheduled-run-now')).not.toBeNull()
        })

        test.each(['unpaired', 'unknown'] as const)('a %s note still offers it: only arming refuses', async (kind) => {
            mocks.readNote.mockResolvedValue({ kind })
            const root = await render(listing([row('a1', 'active', { last: missed() })]))
            expect(button(root, 'scheduled-run-now')).not.toBeNull()
        })

        test('a process that does not hold the schedule lock offers none', async () => {
            mocks.readNote.mockResolvedValue({ kind: 'not-holder' })
            const root = await render(listing([row('a1', 'active', { last: missed() })]))
            expect(byId(root, 'scheduled-run-item')).not.toBeNull()
            expect(byId(root, 'scheduled-run-now')).toBeNull()
        })

        test('a closed gate offers none, and nothing is shown before the first note answers', async () => {
            mocks.readNote.mockResolvedValue({ kind: 'no-runner' })
            const closed = await render(listing([row('a1', 'active', { last: missed() })], { ok: false, reason: 'unsupported' }))
            expect(byId(closed, 'scheduled-run-now')).toBeNull()

            mocks.readNote.mockReturnValue(new Promise(() => { }))
            const target = document.createElement('div')
            document.body.appendChild(target)
            mounted.push(mount(ScheduledRunsSection, { target }))
            await settle()
            expect(target.querySelector('*')).toBeNull()
        })

        test('a Tauri or Android page with no runner still offers none', async () => {
            mocks.readNote.mockResolvedValue({ kind: 'not-node' })
            const root = await render(listing([row('a1', 'active', { last: missed() })]))
            expect(byId(root, 'scheduled-run-now')).toBeNull()
        })
    })

    describe('T4-31 Unpair', () => {
        test.each([
            ['a paired note', PAIRED, true],
            ['an offline paired note', { ...PAIRED, offline: true }, true],
            ['a not-holder note', { kind: 'not-holder' }, false],
            ['an unpaired note', { kind: 'unpaired' }, false],
            ['an unknown note with nothing answered before', { kind: 'unknown' }, false],
            ['a closed gate', { kind: 'no-runner' }, false],
            ['a page with no Node store', { kind: 'not-node' }, false],
        ] as const)('%s: the button is %s', async (_name, note, shown) => {
            mocks.readNote.mockResolvedValue(note)
            const root = await render(listing([]))
            expect(byId(root, 'scheduled-runs-node-unpair') !== null).toBe(shown)
        })

        test('an unknown read keeps what the last answered note said: a paired page still offers it', async () => {
            mocks.readNote.mockResolvedValue({ kind: 'unknown' })
            mocks.lastNote.mockReturnValue(PAIRED)
            const root = await render(listing([]))
            expect(byId(root, 'scheduled-runs-node-unpair')).not.toBeNull()
        })

        test('cancel sends nothing; the confirm names what happens', async () => {
            mocks.alertConfirm.mockResolvedValue(false)
            const root = await render(listing([]))
            button(root, 'scheduled-runs-node-unpair')?.click()
            await settle()
            expect(mocks.alertConfirm).toHaveBeenLastCalledWith(text.nodeUnpairConfirm)
            expect(mocks.unpair).not.toHaveBeenCalled()
        })

        test('confirm sends one unpair, then the page shows the reload line and no button', async () => {
            const root = await render(listing([]))
            mocks.readNote.mockResolvedValue({ kind: 'unpaired' })
            button(root, 'scheduled-runs-node-unpair')?.click()
            await settle()
            expect(mocks.unpair).toHaveBeenCalledTimes(1)
            expect(byId(root, 'scheduled-runs-node-unpaired')?.textContent).toBe(text.nodeUnpairedReload)
            expect(byId(root, 'scheduled-runs-node-unpair')).toBeNull()
            expect(byId(root, 'scheduled-runs-action-error')).toBeNull()
        })

        test.each([['not-holder', text.nodeNotHolder], ['failed', text.nodeUnpairFailed]] as const)('a %s answer shows its error and leaves the runner paired', async (answer, line) => {
            mocks.unpair.mockResolvedValue(answer)
            const root = await render(listing([]))
            button(root, 'scheduled-runs-node-unpair')?.click()
            await settle()
            expect(byId(root, 'scheduled-runs-action-error')?.textContent).toBe(line)
            expect(byId(root, 'scheduled-runs-node-unpair')).not.toBeNull()
        })
    })

    describe('T4-32 Stop for a run the server holds', () => {
        test('a claimed row shows Stop; a tap stops that run once and the button stays off while the claim stands', async () => {
            const root = await render(listing([row('a1', 'active', { last: claimed() })]))
            expect(button(root, 'scheduled-run-stop')?.textContent?.trim()).toBe(language.utility.stop)
            button(root, 'scheduled-run-stop')?.click()
            await settle()
            expect(mocks.stopRun).toHaveBeenCalledTimes(1)
            expect(mocks.stopRun).toHaveBeenCalledWith('a1')
            expect(button(root, 'scheduled-run-stop')?.disabled).toBe(true)
            requestRescan()
            await settle()
            expect(button(root, 'scheduled-run-stop')?.disabled).toBe(true)
            button(root, 'scheduled-run-stop')?.click()
            await settle()
            expect(mocks.stopRun).toHaveBeenCalledTimes(1)
        })

        test('another claim of that run frees the button; a settled one removes it', async () => {
            const root = await render(listing([row('a1', 'active', { last: claimed() })]))
            button(root, 'scheduled-run-stop')?.click()
            await settle()
            mocks.listRuns.mockResolvedValue(listing([row('a1', 'active', { last: claimed('s2') })]))
            requestRescan()
            await settle()
            expect(button(root, 'scheduled-run-stop')?.disabled).toBe(false)
            mocks.listRuns.mockResolvedValue(listing([row('a1', 'active', { last: missed() })]))
            requestRescan()
            await settle()
            expect(byId(root, 'scheduled-run-stop')).toBeNull()
        })

        test('a refusal shows its text and frees the button', async () => {
            mocks.stopRun.mockResolvedValue({ ok: false, reason: 'store-refused' })
            const root = await render(listing([row('a1', 'active', { last: claimed() })]))
            button(root, 'scheduled-run-stop')?.click()
            await settle()
            expect(byId(root, 'scheduled-runs-action-error')?.textContent).toBe(text.failStoreRefused)
            expect(button(root, 'scheduled-run-stop')?.disabled).toBe(false)
        })

        test('no Stop on a settled row, on a process that does not hold the lock, or on a Tauri or Android row', async () => {
            const done = await render(listing([row('a1', 'active', { last: { slot: 's1', slotAt: 1000, state: 'done', at: 5, owner: null } })]))
            expect(byId(done, 'scheduled-run-stop')).toBeNull()
            for (const kind of ['not-holder', 'not-node'] as const) {
                mocks.readNote.mockResolvedValue({ kind })
                const root = await render(listing([row('a1', 'active', { last: claimed() })]))
                expect(byId(root, 'scheduled-run-item')).not.toBeNull()
                expect(byId(root, 'scheduled-run-stop')).toBeNull()
            }
        })

        test('a stale unpaired page still offers Stop: it only reduces what runs', async () => {
            mocks.readNote.mockResolvedValue({ kind: 'unpaired' })
            const root = await render(listing([row('a1', 'active', { last: claimed() })]))
            expect(byId(root, 'scheduled-run-stop')).not.toBeNull()
        })
    })

    describe('T4-34 the revision signal', () => {
        test('a state revision the viewer saw lists again on a Node page and not on another', async () => {
            await render(listing([row('a1', 'active', { last: claimed() })]))
            const before = mocks.listRuns.mock.calls.length
            noteNodeStateRevision()
            await settle()
            expect(mocks.listRuns.mock.calls.length).toBeGreaterThan(before)

            for (const component of mounted.splice(0)) unmount(component)
            document.body.replaceChildren()
            mocks.readNote.mockResolvedValue({ kind: 'not-node' })
            await render(listing([]))
            const other = mocks.listRuns.mock.calls.length
            noteNodeStateRevision()
            await settle()
            expect(mocks.listRuns.mock.calls.length).toBe(other)
        })
    })

    describe('T4-28 and the run zone in the lines', () => {
        test('the next and last lines are written in the zone the runner reports', async () => {
            mocks.lastZone.mockReturnValue('Pacific/Kiritimati')
            const nextAt = Date.UTC(2026, 5, 1, 12, 0)
            const root = await render(listing([row('a1', 'active', { nextAt, last: missed() })]))
            expect(byId(root, 'scheduled-run-next')?.textContent).toBe(text.nextAt(formatRunWhen(nextAt, 'Pacific/Kiritimati')))
            expect(byId(root, 'scheduled-run-last')?.textContent).toContain(formatRunWhen(Date.UTC(2027, 0, 4, 9, 31), 'Pacific/Kiritimati'))
            expect(formatRunWhen(nextAt, 'Pacific/Kiritimati')).not.toBe(formatRunWhen(nextAt, 'Pacific/Pago_Pago'))
        })

        test('with no zone answered the lines stay in the device zone and the zone line names it', async () => {
            mocks.readNote.mockResolvedValue({ kind: 'paired', offline: false, zone: null, zoneRejected: null })
            const nextAt = Date.UTC(2026, 5, 1, 12, 0)
            const root = await render(listing([row('a1', 'active', { nextAt })]))
            expect(byId(root, 'scheduled-run-next')?.textContent).toBe(text.nextAt(formatRunWhen(nextAt)))
            expect(byId(root, 'scheduled-runs-node-zone')?.textContent).toBe(text.nodeZoneUnknown(localZone()))
        })

        test('a zone this page cannot use is named with the device zone in use', async () => {
            mocks.readNote.mockResolvedValue({ kind: 'paired', offline: false, zone: null, zoneRejected: 'Not/AZone' })
            const root = await render(listing([]))
            expect(byId(root, 'scheduled-runs-node-zone')?.textContent).toBe(text.nodeZoneUnsupported('Not/AZone', localZone()))
        })
    })
})

describe('T23 the waiting questions of a schedule', () => {
    const EXPIRES = Date.UTC(2027, 0, 6, 12, 0)
    const reads = vi.fn()
    const answers = vi.fn()
    const question = (key: string, extra: Partial<PausedQuestion> = {}): PausedQuestion => ({
        key, id: 'a1', name: 'text a1', slot: '2026-12-25T10:00', slotAt: 1, state: 'waiting', answer: null, question: 1, firstQuestion: 1, expired: false, expires: EXPIRES, ...extra,
    })
    const once = { d: 'once', at: 1 } as const
    const deny = { d: 'deny', at: 1 } as const
    let unbind = (): void => {}

    beforeEach(() => {
        resetToastHostForTests()
        resetPausedQuestionsForTests()
        unbind = bindPauseWatcher({ read: reads, answer: answers })
    })

    afterEach(() => {
        unbind()
        resetPausedQuestionsForTests()
        resetToastHostForTests()
    })

    const itemsOf = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[data-testid="scheduled-run-item"]')]
    const linesOf = (item: ParentNode): Array<[string, boolean]> => [...item.querySelectorAll('[data-testid="scheduled-run-question"]')]
        .map((line) => [line.querySelector('p')?.textContent ?? '', line.querySelector('[data-testid="scheduled-run-answer"]') !== null])

    test.each([
        ['waiting', {}, () => text.pauseWaitingUntil(formatRunWhen(EXPIRES)), true],
        ['denied', { state: 'answered', answer: deny }, () => text.pauseDenied, false],
        ['allowed', { state: 'answered', answer: once }, () => text.pauseAllowed, false],
        ['running past the time limit', { state: 'resuming', answer: once, expired: true }, () => text.pauseAllowed, false],
        ['never answered in time', { expired: true }, () => text.pauseExpired, false],
        ['allowed but not started in time', { state: 'answered', answer: once, expired: true }, () => text.pauseExpired, false],
    ] as const)('%s: its words, and Answer only while it waits', async (_name, extra, words, offers) => {
        showPausedQuestions([question('k1', extra)])
        const root = await render(listing([row('a1', 'active')]))
        expect(linesOf(itemsOf(root)[0])).toEqual([[words(), offers]])
    })

    test('a schedule shows its own questions only, and Answer opens the one of its row', async () => {
        showPausedQuestions([question('k1'), question('k2', { id: 'a2', state: 'answered', answer: deny })])
        const root = await render(listing([row('a1', 'active'), row('a2', 'active'), row('a3', 'active')]))
        expect(itemsOf(root).map(linesOf)).toEqual([
            [[text.pauseWaitingUntil(formatRunWhen(EXPIRES)), true]],
            [[text.pauseDenied, false]],
            [],
        ])
        press(itemsOf(root)[0], text.pauseAnswer)
        expect(answers).toHaveBeenCalledExactlyOnceWith('k1')
    })

    test('opening the section asks for one read, and a row follows the rows as they change', async () => {
        const root = await render(listing([row('a1', 'active')]))
        expect(reads).toHaveBeenCalledTimes(1)
        expect(linesOf(itemsOf(root)[0])).toEqual([])
        showPausedQuestions([question('k1')])
        await settle()
        expect(linesOf(itemsOf(root)[0])).toHaveLength(1)
        showPausedQuestions([])
        await settle()
        expect(linesOf(itemsOf(root)[0])).toEqual([])
    })
})

describe('the push part', () => {
    const offApp = (): RunStateRead => ({ ok: false, reason: 'unsupported' })

    test.each([
        ['a paired runner', { kind: 'paired' }, okState()],
        ['no runner', { kind: 'no-runner' }, offApp()],
    ] as const)('shows on a Node page with %s', async (_name, answered, state) => {
        mocks.readNote.mockResolvedValue({ zone: null, ...answered } as unknown as NodeRunnerNote)
        const root = await render(listing([], state))
        expect(byId(root, 'push-devices')).not.toBeNull()
    })

    test.each([
        ['the desktop app', okState()],
        ['a plain web page', offApp()],
    ] as const)('is not shown on %s', async (_name, state) => {
        const root = await render(listing([], state))
        expect(byId(root, 'push-devices')).toBeNull()
        expect(mocks.listPushDevices).not.toHaveBeenCalled()
    })
})
