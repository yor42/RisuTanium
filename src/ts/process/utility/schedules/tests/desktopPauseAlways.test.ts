// @vitest-environment happy-dom
/**
 * "Always" in the window of a desktop schedule's question: the real answer flow over the local store and the real folder
 * permissions. REAL and FAKE: see `desktopPauseRig.ts`; the window is faked and records each view.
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
import { createDesktopPauseWatch } from '../desktopPauses'
import { createDesktopRig, grantId, HANDLE, KEY, type DesktopRig } from './desktopPauseRig'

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

afterEach(() => {
    desk.afterEach()
})

const text = language.scheduledRuns
const handleOf = (id: string): string => (id === grantId(1) ? HANDLE : `f${id.slice(1)}`)
/** The handles an "always" was set through. */
let sets: string[] = []

/** The native side's "always" write; `kept: false` is a setting the grants file does not hold. */
function wireAlways(kept = true) {
    sets = []
    const prior = desk.folder.fw.reply
    desk.folder.fw.reply = (cmd, args, options) => {
        if (cmd !== 'folder_grant_always_set') {
            return prior(cmd, args, options)
        }
        const { handle } = args as { handle: string }
        sets.push(handle)
        const row = desk.rows.find((candidate) => handleOf(candidate.id) === handle)
        if (row !== undefined && kept) {
            row.always = { changes: true, delete: null }
        }
        return { kept }
    }
}

const trigger = vi.fn()
const press = async (...picks: Array<'once' | 'always' | 'deny' | 'later'>): Promise<void> => {
    posted.picks = picks
    await createDesktopPauseWatch({ trigger, now: () => desk.now }).answer!(KEY)
}

beforeEach(() => {
    trigger.mockClear()
})

describe('T15: "Always" on the desktop', () => {
    test('the named folder of two gets "always", the question is answered in the same press and the run is asked to go on', async () => {
        await desk.start()
        desk.rows = [desk.row(1, 'docs'), desk.row(2, 'music')]
        await desk.pause()
        wireAlways()

        await press('always')

        expect(sets).toEqual([HANDLE])
        expect(desk.rows.map((row) => (row.always as { changes: boolean }).changes)).toEqual([true, false])
        expect(posted.views[0]).toMatchObject({ grantFolder: 'docs', offerAlways: true })
        expect(posted.views[0].assistantFolder).toBeUndefined()
        expect(posted.views[0].changesNote).toBe(text.pauseAlwaysNoteFolder(posted.views[0].changeLimit!))
        expect(desk.entry()).toMatchObject({ state: 'answered', answer: { d: 'once', auth: { grants: 1 } } })
        expect(trigger).toHaveBeenCalledTimes(1)
        expect(desk.openRuns()).toBe(0)
    })

    test('the asked folder unplugged, another with its name: "Always" fails and nothing is set', async () => {
        await desk.start()
        await desk.pause()
        desk.rows = [desk.row(1, 'docs', { state: 'root-missing' }), desk.row(2, 'docs', { at: 0 })]
        wireAlways()

        await press('always')

        expect(sets).toEqual([])
        expect(desk.rows.map((row) => (row.always as { changes: boolean }).changes)).toEqual([false, false])
        expect(posted.views[1].notes).toContain(text.pauseSendFailed)
        expect(desk.entry()!.state).toBe('waiting')
        expect(trigger).not.toHaveBeenCalled()
        expect(desk.openRuns()).toBe(0)
    })

    test('a setting that would not be kept counts as failed and the call is asked again', async () => {
        await desk.start()
        await desk.pause()
        wireAlways(false)

        await press('always')

        expect(sets).toEqual([HANDLE])
        expect(posted.views[1].notes).toContain(text.pauseSendFailed)
        expect(desk.entry()!.state).toBe('waiting')
    })

    test('a folder that already has "always" offers none', async () => {
        await desk.start()
        await desk.pause()
        desk.rows = [desk.row(1, 'docs', { always: { changes: true, delete: null } })]

        await press('later')

        expect(posted.views[0].offerAlways).toBe(false)
    })

    test('the asked folder removed: the window says how to add it and offers neither Allow nor "Always"', async () => {
        await desk.start()
        await desk.pause()
        desk.rows = []

        await press('later')

        expect(posted.views[0]).toMatchObject({ onceBlocked: true, offerAlways: false })
        expect(posted.views[0].notes).toContain(text.pauseFolderOffDesktop('Fixer'))
        expect(posted.views[0].notes).not.toContain(text.pauseFolderOff('Fixer'))
    })
})
