// @vitest-environment happy-dom
/**
 * The question watcher of the desktop app over the local store, and Stop on a run that goes on after an answer. REAL and FAKE:
 * see `desktopPauseRig.ts`; the window is faked and records each view.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig as runRig } from './scheduledRunRig'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))
const posted = vi.hoisted(() => ({
    toasts: [] as Array<{ kind: string, text: string, sub?: string }>, notified: [] as string[], alerts: [] as string[],
    views: [] as import('src/ts/alert').ToolApprovalView[], picks: [] as Array<'once' | 'always' | 'deny' | 'later'>,
}))

/** The schedule state lives in the run harness's store, everything else (pauses, consent, journal, log) in the folder rig's. */
vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    const pick = (key: unknown): ByteStore => (key === 'consent/schedule-state.json' ? runRig.store : h.store) as ByteStore
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => new Proxy({} as ByteStore, {
            get: (_target, name) => {
                if (name === 'then') {
                    return undefined
                }
                return (...args: unknown[]) => {
                    const store = pick(args[0]) as unknown as Record<string, (...rest: unknown[]) => unknown>
                    return store[name as string](...args)
                }
            },
        }),
        getAppStoreKind: async () => runRig.kind,
    }
})
/** The runners the real boot made, so that each test can end its own. */
const booted = vi.hoisted(() => [] as Array<import('../scheduledRun').ScheduledRunner>)
vi.mock('../scheduledRun', async (importOriginal) => {
    const original = await importOriginal<typeof import('../scheduledRun')>()
    return {
        ...original,
        createPageScheduledRunner: (...args: Parameters<typeof original.createPageScheduledRunner>) => {
            const runner = original.createPageScheduledRunner(...args)
            booted.push(runner)
            return runner
        },
    }
})
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/alert', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/alert')>()),
    alertToast: (text: string) => { posted.alerts.push(text) },
    alertPausedCall: async (view: import('src/ts/alert').ToolApprovalView) => { posted.views.push(view); return posted.picks.shift() ?? 'later' },
}))
vi.mock('src/ts/toast/toastHost.svelte', () => ({
    postToast: (init: { kind: string, text: string, sub?: string }) => { posted.toasts.push(init); return 1 },
    postUndoToast: () => 1,
    toastHost: { postTask: () => 7, updateTask: () => { }, endTask: () => { } },
}))
vi.mock('../pageCanNotify', () => ({ canNotify: () => ({ ok: true }), markNotificationThrew: () => { }, pagePostsHere: () => true }))
vi.mock('../conversationNotice', () => ({ postConversationNotice: (title: string) => { posted.notified.push(title) } }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../request/request', () => ({ requestChatDataMain: runRig.request, requestChatData: runRig.outer }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true, transportKind: () => 'desktop' }))
vi.mock('../../../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} }, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: -1 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('../../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../globalApi.svelte')>()),
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => {}),
    requestSaveNow: vi.fn(),
}))
vi.mock('../../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/store2/saveLoop')>()),
    isSaveLoopStopped: () => runRig.stopped,
    isSaveLoopParked: () => runRig.parked,
}))
vi.mock('../../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: () => 128_000,
}))

import { afterNextSaveCommit, getCommittedSaveMarkCount, getSaveMarkCount, requestSaveNow } from '../../../../globalApi.svelte'
import { createDesktopPauseWatch } from '../desktopPauses'
import { pageRunIdsFor } from '../pageRunMirror.svelte'
import { answerPausedQuestion, pausedQuestions, resetPausedQuestionsForTests } from '../pausedQuestions.svelte'
import * as pausedQuestionsModule from '../pausedQuestions.svelte'
import { startPauseWatch } from '../pauseWatch'
import { emptyToolPauses, writeToolPauses } from '../toolPausesFile'
import { stopRun } from '../runCommands'
import { resetScheduledRunBootForTests, scheduledRunsAtBoot } from '../scheduledRunBoot'
import { CONVERSATION_ID, ITEM_ID, NOW, SLOT, SLOT_AT } from './scheduledRunHarness'
import { createDesktopRig, KEY, write, type DesktopRig } from './desktopPauseRig'

const desk: DesktopRig = createDesktopRig(h)

beforeAll(async () => {
    await import('../unattendedRun')
}, 120_000)

beforeEach(() => {
    posted.toasts = []
    posted.alerts = []
    posted.views = []
    posted.picks = []
    desk.beforeEach()
})

const stops: Array<() => void> = []

afterEach(async () => {
    stops.splice(0).forEach((stop) => stop())
    // A booted runner left alive wakes when a run of the next test ends, and works on that test's store with the real clock.
    for (const runner of booted.splice(0)) {
        runner.stop()
        // Resolves once a pass still under way has ended; a stopped runner starts no other.
        await runner.trigger()
    }
    resetScheduledRunBootForTests()
    resetPausedQuestionsForTests()
    runRig.request.mockReset()
    vi.useRealTimers()
    desk.afterEach()
})

const rowState = () => pausedQuestions.rows[0]?.state

/**
 * The real boot over the harness's page, started at `at`, with a model that writes once and then replies, or with `model`. It
 * resolves when the boot's first pass has ended.
 */
async function boot({ at = NOW, model }: { at?: number, model?: () => Promise<unknown> } = {}) {
    const save = desk.harness.loop.deps
    vi.mocked(getSaveMarkCount).mockImplementation(save.getMarkCount)
    vi.mocked(getCommittedSaveMarkCount).mockImplementation(save.getCommittedMarkCount)
    vi.mocked(afterNextSaveCommit).mockImplementation(save.afterNextCommit)
    vi.mocked(requestSaveNow).mockImplementation(save.requestSaveNow)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(at)
    const resolved = Intl.DateTimeFormat.prototype.resolvedOptions
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
        return { ...resolved.call(this), timeZone: 'UTC' }
    })
    let requests = 0
    runRig.request.mockImplementation(async (arg: { toolLoop: Parameters<typeof write>[0] }) => {
        if (model !== undefined) {
            return await model()
        }
        if (++requests === 1) {
            await write(arg.toolLoop)
        }
        return { type: 'success', result: 'Done.' }
    })
    await scheduledRunsAtBoot()
}

describe('T20: the watcher of the desktop app', () => {
    test('a write of the store is read without a timer', async () => {
        await desk.start()
        await desk.pause()
        stops.push(startPauseWatch(createDesktopPauseWatch({ trigger: () => { }, now: () => desk.now })))
        await vi.waitFor(() => expect(rowState()).toBe('waiting'))

        expect((await desk.answer('deny')).status).toBe(200)

        await vi.waitFor(() => expect(rowState()).toBe('answered'), { timeout: 3_000 })
    })

    test('an answer given in the window makes the run go on at once', async () => {
        await desk.start()
        desk.runner.stop()
        await boot()
        await vi.waitFor(() => expect(rowState()).toBe('waiting'), { timeout: 5_000 })
        posted.picks = ['once']

        answerPausedQuestion(KEY)

        await vi.waitFor(() => expect(desk.writes()).toHaveLength(1), { timeout: 5_000 })
        await vi.waitFor(() => expect(desk.entry()).toBeUndefined(), { timeout: 5_000 })
        expect(desk.fileText()).toBe('new\n')
    })

    test('a start with no waiting call leaves the watcher unloaded until the first one is written', async () => {
        await desk.start()
        desk.runner.stop()
        const state = JSON.parse(new TextDecoder().decode((await desk.harness.store.read('consent/schedule-state.json')).bytes!)) as { runs: { on: boolean } }
        state.runs.on = false
        await desk.harness.store.write('consent/schedule-state.json', new TextEncoder().encode(JSON.stringify(state)), 'unconditional')
        const bound = vi.spyOn(pausedQuestionsModule, 'bindPauseWatcher')

        await boot()
        await new Promise((resolve) => setTimeout(resolve, 100))
        expect(bound).not.toHaveBeenCalled()

        await writeToolPauses(desk.harness.store, emptyToolPauses())
        await vi.waitFor(() => expect(bound).toHaveBeenCalledTimes(1), { timeout: 5_000 })
        bound.mockRestore()
    })

    test('the waiting question shows when the app starts with scheduled runs off', async () => {
        await desk.start()
        await desk.pause()
        desk.runner.stop()
        const state = JSON.parse(new TextDecoder().decode((await desk.harness.store.read('consent/schedule-state.json')).bytes!)) as { runs: { on: boolean } }
        state.runs.on = false
        await desk.harness.store.write('consent/schedule-state.json', new TextEncoder().encode(JSON.stringify(state)), 'unconditional')

        await boot()

        await vi.waitFor(() => expect(rowState()).toBe('waiting'), { timeout: 5_000 })
    })

    test('a question of an earlier start shows while a due run goes, and an answer given then is run once after it', async () => {
        await desk.start({ itemExtra: { pauseHours: 48 } })
        await desk.pause()
        desk.runner.stop()
        let release = () => { }
        const held = new Promise<void>((resolve) => { release = resolve })
        let requests = 0
        // A day later the next slot is due, and its request does not come back until it is released.
        const booted = boot({
            at: NOW + 86_400_000,
            model: async () => {
                if (++requests === 1) {
                    await held
                }
                return { type: 'success', result: 'Done.' }
            },
        })
        try {
            await vi.waitFor(() => expect(requests).toBe(1), { timeout: 5_000 })
            await vi.waitFor(() => expect(rowState()).toBe('waiting'), { timeout: 5_000 })
            posted.picks = ['once']
            answerPausedQuestion(KEY)
            await vi.waitFor(() => expect(desk.entry()?.state).toBe('answered'), { timeout: 5_000 })
            expect(desk.writes()).toEqual([])
        } finally {
            release()
            await booted
        }

        await vi.waitFor(() => expect(desk.entry()).toBeUndefined(), { timeout: 5_000 })
        expect(desk.writes()).toHaveLength(1)
        expect(desk.fileText()).toBe('new\n')
    })
})

describe('T19: Stop on a continuing run of the desktop app', () => {
    const waiting = { key: KEY, slot: SLOT, slotAt: SLOT_AT }

    test('the run is stopped and the conversation says so', async () => {
        await desk.start()
        desk.setRound(async (loop, n) => {
            if (n === 1) {
                await write(loop)
                return
            }
            await new Promise<void>((done) => loop.signal!.addEventListener('abort', () => done()))
        })
        await desk.pause()
        expect((await desk.answer()).status).toBe(200)
        const pass = desk.runner.trigger()
        await vi.waitFor(() => expect(desk.providerRequests()).toBe(2))
        expect(desk.entry()!.state).toBe('continuing')

        expect(await stopRun(ITEM_ID, waiting)).toEqual({ ok: true })
        await pass

        expect(desk.entry()).toBeUndefined()
        const last = desk.turns().at(-1)!
        expect(last.role).toBe('assistant')
        expect(last.steps!.map((step) => step.outcome)).toEqual(['ran'])
        expect(last.content).toBe('')
        expect(last.steps).toMatchObject([{ name: 'folder_write', noReply: 'stopped' }])
    })

    test('the chat\'s own Stop reaches it', async () => {
        await desk.start()
        desk.setRound(async (loop, n) => {
            if (n === 1) {
                await write(loop)
                return
            }
            await new Promise<void>((done) => loop.signal!.addEventListener('abort', () => done()))
        })
        await desk.pause()
        expect((await desk.answer()).status).toBe(200)
        const pass = desk.runner.trigger()
        await vi.waitFor(() => expect(desk.providerRequests()).toBe(2))

        // The ids the conversation's Stop button is given, each stopped as the button stops it.
        const ids = pageRunIdsFor(CONVERSATION_ID)
        expect(ids).toEqual([ITEM_ID])
        for (const id of ids) {
            expect(await stopRun(id)).toEqual({ ok: true })
        }
        await pass

        expect(desk.entry()).toBeUndefined()
        expect(desk.turns().at(-1)!.steps).toMatchObject([{ name: 'folder_write', outcome: 'ran', noReply: 'stopped' }])
        expect(pageRunIdsFor(CONVERSATION_ID)).toEqual([])
    })

    test('a question that only waits is left alone', async () => {
        await desk.start()
        await desk.pause()

        expect(await stopRun(ITEM_ID, waiting)).toEqual({ ok: true })

        expect(desk.entry()!.state).toBe('waiting')
    })
})
