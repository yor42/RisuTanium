// @vitest-environment jsdom

/**
 * The Settings row of a question whose run went on: its line and its Stop button. REAL: the section and the rows of the
 * waiting questions. MOCKED: `stores.svelte`, `alert`, the run commands, the runner status and the tool-host seam.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../ts/storage/database.svelte'
import type { RunListEntry, RunListing } from '../../../ts/process/utility/schedules/runCommands'
import type { ScheduleView } from '../../../ts/process/utility/schedules/scheduleList'

vi.mock(import('../../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    // The parser can load late, and its effect reads the selection.
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('../../../ts/stores.svelte')
})
const mocks = vi.hoisted(() => ({ listRuns: vi.fn(), stopRun: vi.fn(), readNote: vi.fn() }))
vi.mock('../../../ts/alert', () => ({ alertConfirm: vi.fn(async () => false), alertToast: vi.fn() }))
vi.mock('../../../ts/storage/tauriByteTransport', async (original) => ({
    ...(await original<typeof import('../../../ts/storage/tauriByteTransport')>()),
    isAndroidTransport: () => false,
}))
vi.mock('../../../ts/process/utility/schedules/runCommands', () => ({
    listRuns: mocks.listRuns, stopRun: mocks.stopRun, setRunPaused: vi.fn(), deleteRun: vi.fn(), createRun: vi.fn(), editRun: vi.fn(),
    prepareRun: vi.fn(), saveRunCaps: vi.fn(), resetRunCaps: vi.fn(), setScheduleSwitch: vi.fn(), runNow: vi.fn(),
}))
vi.mock('../../../ts/process/utility/schedules/nodeRunnerTransport', () => ({ runnerUnpair: vi.fn() }))
vi.mock('../../../ts/process/utility/schedules/nodeRunnerNote', () => ({
    readNodeRunnerNote: mocks.readNote, lastNodeRunnerNote: () => null, lastNodeRunnerZone: () => null,
}))
vi.mock('../../../ts/process/utility/schedules/scheduleToolHost', () => ({
    scheduleToolHost: async () => false, fileOperationsAvailable: async () => false, fileOperationLimits: async () => ({ changes: 20, megabytes: 5 }), serverUndoLimits: async () => null,
    libraryServersAvailable: async () => false, libraryPrivateAllowed: async () => false,
    scheduleHostKind: async () => null,
}))

import { language } from '../../../lang'
import { failureText } from '../../../ts/process/utility/schedules/runCopy'
import { capsOf } from '../../../ts/process/utility/schedules/scheduleLedger'
import { bindPauseWatcher, resetPausedQuestionsForTests, showPausedQuestions, type PausedQuestion } from '../../../ts/process/utility/schedules/pausedQuestions.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../../ts/storage/pageStorageMode'
import { resetToastHostForTests } from '../../../ts/toast/toastHost.svelte'
import { DBState } from '../../../ts/stores.svelte'
import ScheduledRunsSection from './ScheduledRunsSection.svelte'

const text = language.scheduledRuns
const mounted: Array<ReturnType<typeof mount>> = []

async function settle(): Promise<void> {
    for (let round = 0; round < 6; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

const row: RunListEntry = {
    view: { status: 'readable', raw: { id: 'a1' }, index: 0, envelope: { id: 'a1', paused: false } as never } as ScheduleView,
    fields: { id: 'a1', conversationId: 'c', presetId: 'p1', text: 'text a1', h: 9, m: 30, repeat: { kind: 'daily' } },
    title: 'Trip', conversationGone: false, presetName: 'Alpha', group: 'active', nextAt: null, last: null,
}

const listing: RunListing = {
    state: {
        ok: true, switchOn: true, caps: capsOf(undefined),
        capNotes: { replyTokens: null, minutes: null, runsPerDay: null, tokensPerDay: null, maxSchedules: null, lateMinutes: null },
        capsShape: 'absent', dayUnreadable: false, views: new Map(),
    },
    listUnreadable: false,
    entries: [row],
}

const question = (extra: Partial<PausedQuestion> = {}): PausedQuestion => ({
    key: 'k1', id: 'a1', name: 'text a1', slot: '2026-12-25T10:00', slotAt: 5, state: 'continuing', answer: { d: 'once', at: 1 },
    question: 1, firstQuestion: 1, expired: false, expires: Date.UTC(2027, 0, 6, 12, 0), ...extra,
})

const reads = vi.fn()
let unbind = (): void => { }

beforeEach(() => {
    vi.clearAllMocks()
    mocks.listRuns.mockResolvedValue(listing)
    mocks.stopRun.mockResolvedValue({ ok: true })
    mocks.readNote.mockResolvedValue({ kind: 'paired', offline: false, zone: null, zoneRejected: null })
    DBState.db = { utilitySchedules: [] } as unknown as Database
    setPageStorageMode({ kind: 'store2' })
    resetToastHostForTests()
    resetPausedQuestionsForTests()
    unbind = bindPauseWatcher({ read: reads, answer: () => { } })
})

afterEach(() => {
    for (const component of mounted.splice(0)) {
        unmount(component)
    }
    document.body.replaceChildren()
    unbind()
    resetPausedQuestionsForTests()
    resetPageStorageModeForTests()
    resetToastHostForTests()
})

async function render(rows: PausedQuestion[]): Promise<HTMLElement> {
    showPausedQuestions(rows)
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(ScheduledRunsSection, { target }))
    await settle()
    return target
}

const lineOf = (root: HTMLElement): string | undefined => root.querySelector('[data-testid="scheduled-run-question"] p')?.textContent ?? undefined
const stopOf = (root: HTMLElement): HTMLButtonElement | null => root.querySelector('[data-testid="scheduled-run-question-stop"] button')

describe('T30b a question whose run went on', () => {
    test('the desktop app, which has no server note, offers Stop too', async () => {
        mocks.readNote.mockResolvedValue({ kind: 'not-node' })

        const root = await render([question()])

        expect(stopOf(root)).not.toBeNull()
    })

    test('says so and offers Stop, a button reached by keyboard and named by its text', async () => {
        const root = await render([question()])

        expect(lineOf(root)).toBe(text.pauseContinuing)
        expect(root.querySelector('[data-testid="scheduled-run-answer"]')).toBeNull()
        const stop = stopOf(root)!
        expect(stop.tagName).toBe('BUTTON')
        expect(stop.textContent?.trim()).toBe(language.utility.stop)
        expect(stop.tabIndex).toBe(0)
        expect(stop.classList.contains('min-h-11')).toBe(true)
    })

    test.each([
        ['waiting', { state: 'waiting', answer: null }], ['answered', { state: 'answered' }], ['resuming', { state: 'resuming' }],
    ] as const)('a %s question has no Stop', async (_name, extra) => {
        const root = await render([question(extra)])

        expect(stopOf(root)).toBeNull()
    })

    test('a press names the question, and the button is off until the state changes', async () => {
        const root = await render([question()])

        stopOf(root)!.click()
        await settle()

        expect(mocks.stopRun.mock.calls).toEqual([['a1', { key: 'k1', slot: '2026-12-25T10:00', slotAt: 5 }]])
        expect(stopOf(root)!.disabled).toBe(true)

        showPausedQuestions([question()])
        await settle()
        expect(stopOf(root)!.disabled).toBe(true)

        showPausedQuestions([question({ question: 2 })])
        await settle()
        expect(stopOf(root)!.disabled).toBe(false)
    })

    test('a Stop that was not sent says so and can be pressed again', async () => {
        mocks.stopRun.mockResolvedValue({ ok: false, reason: 'store-refused' })
        const root = await render([question()])

        stopOf(root)!.click()
        await settle()

        expect(stopOf(root)!.disabled).toBe(false)
        expect(root.textContent).toContain(failureText({ reason: 'store-refused' }))
    })

    test('a page that only reads offers none', async () => {
        setPageStorageMode({ kind: 'read-only' } as never)
        const root = await render([question()])

        expect(stopOf(root)).toBeNull()
    })
})
