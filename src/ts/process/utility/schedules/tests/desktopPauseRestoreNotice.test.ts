// @vitest-environment happy-dom
/**
 * The notice for the questions a restore dropped on the desktop app, shown once and then removed. REAL and FAKE: see
 * `desktopPauseRig.ts`.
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

import { language } from 'src/lang'
import { afterNextSaveCommit, getCommittedSaveMarkCount, getSaveMarkCount, requestSaveNow } from '../../../../globalApi.svelte'
import { noticeDroppedPauses } from '../desktopPauses'
import { resetOutboxDrainForTests } from '../nodeOutboxDrain'
import { resetPausedQuestionsForTests } from '../pausedQuestions.svelte'
import { resetScheduledRunBootForTests, scheduledRunsAtBoot } from '../scheduledRunBoot'
import { clearToolPausesForRestore } from '../toolPausesFile'
import { createDesktopRig, KEY, type DesktopRig } from './desktopPauseRig'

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

beforeEach(() => {
    resetOutboxDrainForTests()
})

afterEach(() => {
    resetScheduledRunBootForTests()
    resetPausedQuestionsForTests()
    desk.afterEach()
})

const dropped = () => posted.toasts.filter((toast) => toast.text === language.scheduledRuns.pauseDroppedRestore)

/** A stored question that a restore then dropped. */
async function restored() {
    await desk.start()
    await desk.pause()
    expect(await clearToolPausesForRestore()).toEqual({ ok: true })
    expect(desk.entry()).toMatchObject({ state: 'dropped' })
}

describe('T16: the markers a restore left', () => {
    test('they give one notice with the schedule name and go', async () => {
        await restored()

        await noticeDroppedPauses()
        await noticeDroppedPauses()

        expect(dropped()).toHaveLength(1)
        expect(dropped()[0].sub).toBeTruthy()
        expect(desk.entry(KEY)).toBeUndefined()
    })

    test('the next start of the app shows the notice', async () => {
        await restored()
        desk.runner.stop()
        const save = desk.harness.loop.deps
        vi.mocked(getSaveMarkCount).mockImplementation(save.getMarkCount)
        vi.mocked(getCommittedSaveMarkCount).mockImplementation(save.getCommittedMarkCount)
        vi.mocked(afterNextSaveCommit).mockImplementation(save.afterNextCommit)
        vi.mocked(requestSaveNow).mockImplementation(save.requestSaveNow)

        await scheduledRunsAtBoot()

        await vi.waitFor(() => expect(desk.entry()).toBeUndefined(), { timeout: 5_000 })
        expect(dropped()).toHaveLength(1)
    })
})
