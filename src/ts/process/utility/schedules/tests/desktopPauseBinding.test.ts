// @vitest-environment happy-dom
/**
 * The permissions an approval of the desktop app holds under, the folder the question was asked about, and the folders a run
 * opens and closes. REAL and FAKE: see `desktopPauseRig.ts`.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig as runRig } from './scheduledRunRig'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))
const posted = vi.hoisted(() => ({ toasts: [] as Array<{ kind: string, text: string, sub?: string }>, notified: [] as string[], alerts: [] as string[] }))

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
const thrown = vi.hoisted(() => ({ callTool: false }))
vi.mock('../../../mcp/mcp', async (importOriginal) => {
    const real = await importOriginal<typeof import('../../../mcp/mcp')>()
    return {
        ...real,
        callTool: async (...args: Parameters<typeof real.callTool>) => {
            if (thrown.callTool) {
                throw new Error('the call threw')
            }
            return await real.callTool(...args)
        },
    }
})
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/alert', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/alert')>()), alertToast: (text: string) => { posted.alerts.push(text) } }))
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

import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { ALL_RIGHTS, createDesktopRig, grantId, KEY, PAIR_IDS, TOOL_PAUSES_STORE_KEY, write, type DesktopRig } from './desktopPauseRig'

const desk: DesktopRig = createDesktopRig(h)

beforeAll(async () => {
    await import('../unattendedRun')
}, 120_000)

beforeEach(() => desk.beforeEach())
afterEach(() => desk.afterEach())

const OTHER = `f${grantId(2).slice(1)}`
const last = () => desk.turns().at(-1)!
const folderCalls = () => desk.folder.sent.filter((sent) => sent.cmd === 'folder_write').length
/** The permissions a read gives the person, and the status of answering with them. */
const allow = async () => (await desk.answer()).status
const readAuth = async () => ((await desk.pauses().read(KEY)).body as { auth: { epoch: string | null, grants: number }, question: number, state: string })

async function paused(): Promise<void> {
    await desk.start()
    await desk.pause()
}

describe('T14: the folder the question was asked about', () => {
    test.each([
        ['with no other folder', () => { desk.rows = [] }],
        ['with another folder left', () => { desk.rows = [desk.row(2, 'notes')] }],
        ['under the same name, added after the asked one was removed', () => { desk.rows = [desk.row(2, 'docs')] }],
        ['under the same name, beside it as the newer folder', () => { desk.rows = [desk.row(1, 'docs'), desk.row(2, 'docs')] }],
    ] as const)('when it is not the folder of that name %s, Allow is refused, nothing is saved and Deny works', async (_name, change) => {
        await paused()
        change()
        const before = desk.fileBytes()

        expect((await readAuth()).auth.epoch).toBeNull()
        const refused = await desk.answer()

        expect(refused).toMatchObject({ status: 409, body: { code: 'pause-folder-off' } })
        expect(desk.fileBytes()).toBe(before)
        expect((await desk.answer('deny')).status).toBe(200)
    })

    test('the asked folder removed and added again, under a new id, can be allowed', async () => {
        await paused()
        desk.rows = [desk.row(9, 'docs', { canon: desk.folder.canon })]

        expect(await allow()).toBe(200)
    })

    test('a folder narrowed before the answer makes the person\'s earlier read stale', async () => {
        await paused()
        const seen = await readAuth()
        desk.rows = [desk.row(1, 'docs', { rights: ALL_RIGHTS.filter((right) => right !== 'delete') })]

        const stale = await desk.pauses().answer(KEY, { question: seen.question, d: 'once', auth: { epoch: seen.auth.epoch!, grants: seen.auth.grants } })

        expect(stale.status).toBe(409)
    })

    test('a folder narrowed after the answer asks again', async () => {
        await paused()
        expect(await allow()).toBe(200)
        desk.rows = [desk.row(1, 'docs', { rights: ALL_RIGHTS.filter((right) => right !== 'delete') })]

        await desk.runner.trigger()

        expect(desk.entry()).toMatchObject({ state: 'answered' })
        expect(await readAuth()).toMatchObject({ state: 'waiting', question: 2 })
        expect(folderCalls()).toBe(0)
    })

    test('an unplugged asked folder can be allowed and the change lands as unavailable', async () => {
        await paused()
        desk.rows = [desk.row(1, 'docs', { state: 'root-missing' })]
        expect(await allow()).toBe(200)

        await desk.runner.trigger()

        expect(folderCalls()).toBe(0)
        expect(last().steps).toMatchObject([{ outcome: 'refused', reason: 'unavailable' }])
        expect(desk.entry()).toBeUndefined()
    })

    test('a second folder of the same name never gets the change when the asked one is unplugged', async () => {
        await desk.start({ round: async (loop, n) => { if (n === 1) { await write(loop) } } })
        desk.rows = [desk.row(1, 'docs', { at: 5 }), desk.row(2, 'docs', { at: 2 })]
        desk.folder.fake.grant(OTHER, { rights: ALL_RIGHTS as never })
        await desk.pause()
        desk.rows = [desk.row(1, 'docs', { at: 5, state: 'root-missing' }), desk.row(2, 'docs', { at: 2 })]
        expect(await allow()).toBe(200)

        await desk.runner.trigger()

        expect(folderCalls()).toBe(0)
        expect(desk.fileText()).toBe('old\n')
        expect(last().steps).toMatchObject([{ outcome: 'refused', reason: 'unavailable' }])
    })
})

describe('T13: no folder stays open', () => {
    test('after an allowed change and after a denial', async () => {
        await paused()
        expect(await allow()).toBe(200)
        await desk.runner.trigger()
        expect(folderCalls()).toBe(1)
        expect(desk.openRuns()).toBe(0)
    })

    test('after a denial the continuation is closed', async () => {
        await paused()
        expect((await desk.answer('deny')).status).toBe(200)
        await desk.runner.trigger()
        expect(desk.openRuns()).toBe(0)
    })

    test('after a run that was stopped while its question was stored', async () => {
        await desk.start({ round: async (loop) => { await Promise.all([write(loop), Promise.resolve().then(() => abortAllUtilityRuns())]) } })
        await desk.runner.trigger()
        expect(desk.openRuns()).toBe(0)
    })

    test('after a resumed call that throws', async () => {
        await paused()
        expect(await allow()).toBe(200)
        thrown.callTool = true

        await desk.runner.trigger()

        thrown.callTool = false
        expect(desk.openRuns()).toBe(0)
        expect(desk.entry()).toBeUndefined()
    })

    test('while the landing of a continuation is retried', async () => {
        const open: number[] = []
        await desk.start({ seams: { sleep: async (ms) => { open.push(desk.openRuns()); runRig.parked = false; desk.harness.clock.now += ms } } })
        desk.setRound(async (loop, n) => { if (n === 1) { await write(loop) } else { runRig.parked = true } })
        await desk.pause()
        expect(await allow()).toBe(200)

        await desk.runner.trigger()

        expect(open).toEqual([0])
        expect(desk.entry()).toBeUndefined()
        expect(desk.turnIds()).toEqual(['t1', 't2', ...PAIR_IDS])
    })

    test.each([
        ['the only folder cannot be opened', () => { desk.rows = [desk.row(1, 'docs', { state: 'root-missing' })] }],
        ['the only folder is removed while the claim is written', () => { desk.rows = [] }],
    ] as const)('when %s, the loop opens without the folder tool and is closed', async (_name, change) => {
        await paused()
        expect(await allow()).toBe(200)
        const store = h.store!
        const write_ = store.write.bind(store)
        store.write = async (key, bytes, condition) => {
            const result = await write_(key, bytes, condition)
            if (key === TOOL_PAUSES_STORE_KEY) {
                change()
            }
            return result
        }

        await desk.runner.trigger()

        store.write = write_
        expect(folderCalls()).toBe(0)
        expect(desk.openRuns()).toBe(0)
        expect(desk.entry()).toBeUndefined()
    })
})
