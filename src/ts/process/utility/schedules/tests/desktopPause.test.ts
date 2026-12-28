// @vitest-environment happy-dom
/**
 * A scheduled run of the desktop app that stops at a file change, asks, goes on and lands. REAL and FAKE: see
 * `desktopPauseRig.ts`.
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

import { afterNextSaveCommit, getCommittedSaveMarkCount, getSaveMarkCount, requestSaveNow } from '../../../../globalApi.svelte'
import { getSavedConversation } from '../../conversations/conversationStore'
import { showReport, type ScheduleRunEvent } from '../scheduleRunEvents'
import { resetScheduledRunBootForTests, scheduledRunsAtBoot } from '../scheduledRunBoot'
import { scheduledReplyFolders, pageReplyRun } from '../scheduleToolReport'
import { flushAudit, listAudit } from '../../../mcp/toolAudit'
import { schedRunId } from '../schedTools'
import { CONVERSATION_ID, ITEM_ID, NOW, SLOT, SLOT_AT } from './scheduledRunHarness'
import { ASSISTANT, createDesktopRig, FOLDER, HOUR, MESSAGE_ID, PAIR_IDS, SCHEDULE_TEXT, write, type DesktopRig } from './desktopPauseRig'

const desk: DesktopRig = createDesktopRig(h)

beforeAll(async () => {
    await import('../unattendedRun')
}, 120_000)

beforeEach(() => {
    posted.toasts = []
    posted.notified = []
    posted.alerts = []
    desk.beforeEach()
})

afterEach(() => {
    desk.afterEach()
})

const usage = (input: number) => ({ modelKey: 'm', reported: { input, output: 0, cacheRead: 0, cacheWrite: 0 }, estimated: null })
const stored = () => desk.entry()!
const last = () => desk.turns().at(-1)!
const conversationUsage = () => (getSavedConversation(CONVERSATION_ID)!.record.usage as { byModel: Array<{ i: number }> }).byModel.reduce((sum, row) => sum + row.i, 0)
const day = () => (desk.harness.file().day as { tokens: number }).tokens

/** Pause, answer, run the pass that resumes. */
async function answered(d: 'once' | 'deny' = 'once') {
    await desk.pause()
    expect((await desk.answer(d)).status).toBe(200)
    await desk.runner.trigger()
}

describe('T1: a due desktop schedule meets a change without approval', () => {
    test('the question is stored, the run ends paused and the conversation holds nothing of it', async () => {
        await desk.start()

        await desk.runner.trigger()

        expect(desk.harness.ledger()).toMatchObject({ state: 'failed', reason: 'paused' })
        expect(stored()).toMatchObject({ state: 'waiting', question: 1 })
        expect(stored().pause.folderKey).toBe(await desk.folderKey())
        expect(desk.turns().map((turn) => turn.content)).toEqual(['earlier question', 'earlier answer'])
        expect(desk.writes()).toEqual([])
        expect(desk.fileText()).toBe('old\n')
        expect(desk.openRuns()).toBe(0)
    })

    test('the message is taken back at the pause even when no later pass can run', async () => {
        await desk.start({ round: async (loop, n) => { if (n === 1) { desk.harness.visible.value = false; await write(loop) } } })

        await desk.runner.trigger()

        expect(stored().state).toBe('waiting')
        expect(desk.turnIds()).not.toContain(MESSAGE_ID)
        expect(desk.turns()).toHaveLength(2)
    })
})

describe('T7: an allowed change is made once and the message and reply land once', () => {
    test('one write, one pair at the slot time, the message once in the continuation, usage counted once and Undo finds the run', async () => {
        await desk.start({ reply: 'Done.' })
        desk.setUsage([usage(100), usage(7)])
        desk.setRound(async (loop, n) => {
            if (n === 1) {
                desk.harness.visible.value = false
                await write(loop)
            }
        })
        await desk.pause()
        expect(desk.turns()).toHaveLength(2)
        expect(desk.entry()!.pause.blob.readRule).toMatchObject({ usage: { input: 100 } })
        expect((await desk.answer()).status).toBe(200)
        desk.harness.visible.value = true

        await desk.runner.trigger()

        expect(desk.writes()).toHaveLength(1)
        expect(desk.fileText()).toBe('new\n')
        expect(desk.turnIds()).toEqual(['t1', 't2', ...PAIR_IDS])
        expect(desk.turns()[2]).toMatchObject({ role: 'user', content: SCHEDULE_TEXT, at: SLOT_AT, sched: { id: ITEM_ID, slot: SLOT } })
        expect(last()).toMatchObject({ role: 'assistant', content: 'Done.' })
        expect(last().steps).toMatchObject([{ name: 'folder_write', outcome: 'ran' }])
        expect(desk.providerRequests()).toBe(2)
        expect(desk.userTurns(2).filter((text) => text.startsWith(SCHEDULE_TEXT))).toHaveLength(1)
        expect(desk.userTurns(2).at(-1)!.startsWith(SCHEDULE_TEXT)).toBe(true)
        expect(conversationUsage()).toBe(107)
        expect(day()).toBe(107)
        expect(desk.entry()).toBeUndefined()
        const run = schedRunId(ITEM_ID, SLOT, SLOT_AT)
        expect(pageReplyRun(desk.turns(), PAIR_IDS[1])).toBe(run)
        expect(await scheduledReplyFolders(ASSISTANT, run)).toMatchObject([{ control: 'undo' }])
    })
})

describe('T8: a denial and questions that run out of time', () => {
    const answers = async () => {
        await flushAudit()
        return (await listAudit()).filter((entry) => entry.dec === 'deny' || entry.dec === 'unanswered')
    }
    const logged = (dec: 'deny' | 'unanswered') => [expect.objectContaining({
        dec, src: dec === 'deny' ? 'dialog' : null, tool: 'folder_write', srv: FOLDER, mode: 'utility',
        conv: `utility:${CONVERSATION_ID}`, run: schedRunId(ITEM_ID, SLOT, SLOT_AT),
    })]

    test('a Deny makes no change and the run goes on and replies', async () => {
        await desk.start({ reply: 'Fine.' })

        await answered('deny')

        expect(desk.writes()).toEqual([])
        expect(desk.fileText()).toBe('old\n')
        expect(desk.turnIds()).toEqual(['t1', 't2', ...PAIR_IDS])
        expect(last().content).toBe('Fine.')
        expect(last().steps).toMatchObject([{ name: 'folder_write', outcome: 'denied' }])
        expect(desk.entry()).toBeUndefined()
        expect(await answers()).toEqual(logged('deny'))
    })

    test('a first question that expires leaves a line and no toast or failure notice', async () => {
        await desk.start()
        await desk.pause()
        desk.harness.clock.now += 6 * HOUR

        await desk.runner.trigger()

        expect(desk.writes()).toEqual([])
        expect(desk.turnIds()).toEqual(['t1', 't2', ...PAIR_IDS])
        expect(last().content).toBe('')
        expect(last().steps).toMatchObject([{ outcome: 'denied', reason: 'expired' }])
        expect(posted.toasts).toEqual([])
        expect(desk.entry()).toBeUndefined()
        expect(await answers()).toEqual(logged('unanswered'))
    })

    test('a refused call before the question is reported once, by the landing', async () => {
        await desk.start({
            round: async (loop, n) => {
                if (n === 1) {
                    await write(loop, 'x.txt', 'y', 'nope')
                    await write(loop)
                }
            },
        })
        await desk.pause()
        expect(desk.reports).toEqual([])
        desk.harness.clock.now += 6 * HOUR

        await desk.runner.trigger()

        expect(desk.reports).toHaveLength(1)
        expect(desk.reports[0].tools).toMatchObject({ exceptions: [expect.objectContaining({ n: 1 })] })
    })

    test('a second question that expires gives one line and one failure notice after the slot report was shown', async () => {
        await desk.start({ round: async (loop, n) => { await write(loop, n === 1 ? 'a.txt' : 'b.txt') } })
        await desk.pause()
        const slot = { id: ITEM_ID, slot: SLOT, slotAt: SLOT_AT, state: 'failed' as const, reason: 'paused', at: desk.now }
        showReport(slot, (event) => desk.harness.seams.notify(event))
        expect((await desk.answer()).status).toBe(200)
        await desk.runner.trigger()
        expect(stored()).toMatchObject({ state: 'waiting', question: 2 })
        expect(desk.turns()).toHaveLength(2)
        const shown: ScheduleRunEvent[] = []
        const { onScheduleRunEvent } = await import('../scheduleRunEvents')
        const off = onScheduleRunEvent((event) => { shown.push(event) })
        desk.harness.clock.now += 6 * HOUR

        await desk.runner.trigger()
        off()

        expect(desk.turnIds()).toEqual(['t1', 't2', ...PAIR_IDS])
        expect(last().content).toBe('')
        expect(shown.filter((event) => event.kind === 'outcome')).toHaveLength(1)
    })

    test('a third question works and a fourth change is refused without one', async () => {
        await desk.start({ round: async (loop, n) => { await write(loop, `f${n}.txt`) } })
        await desk.pause()
        for (const question of [2, 3]) {
            expect((await desk.answer()).status).toBe(200)
            await desk.runner.trigger()
            expect(stored()).toMatchObject({ state: 'waiting', question })
        }
        expect((await desk.answer()).status).toBe(200)

        await desk.runner.trigger()

        expect(desk.entry()).toBeUndefined()
        expect(Object.keys(desk.folder.fake.dump().files).sort()).toEqual(['a.txt', 'f1.txt', 'f2.txt', 'f3.txt'])
        expect(desk.writes()).toHaveLength(3)
    })
})

describe('T1: through the real boot of the desktop app', () => {
    test('the boot hands the runner the pauses, so a due change asks instead of being denied', async () => {
        await desk.start()
        desk.runner.stop()
        const save = desk.harness.loop.deps
        vi.mocked(getSaveMarkCount).mockImplementation(save.getMarkCount)
        vi.mocked(getCommittedSaveMarkCount).mockImplementation(save.getCommittedMarkCount)
        vi.mocked(afterNextSaveCommit).mockImplementation(save.afterNextCommit)
        vi.mocked(requestSaveNow).mockImplementation(save.requestSaveNow)
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(NOW)
        // The page reads its zone from the machine; the slot of the fixture is a UTC one.
        const resolved = Intl.DateTimeFormat.prototype.resolvedOptions
        vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
            return { ...resolved.call(this), timeZone: 'UTC' }
        })
        let requests = 0
        runRig.request.mockImplementation(async (arg: { toolLoop: Parameters<typeof write>[0] }) => {
            if (++requests === 1) {
                await write(arg.toolLoop)
            }
            return { type: 'success', result: 'Done.' }
        })
        try {
            await scheduledRunsAtBoot()
            await vi.waitFor(() => expect(desk.harness.ledger()?.state).toMatch(/^(failed|done)$/), { timeout: 10_000 })

            expect(desk.harness.ledger()).toMatchObject({ state: 'failed', reason: 'paused' })
            expect(desk.entry()).toMatchObject({ state: 'waiting' })
            expect(desk.turns()).toHaveLength(2)
        } finally {
            resetScheduledRunBootForTests()
            runRig.request.mockReset()
            vi.useRealTimers()
        }
    })
})
