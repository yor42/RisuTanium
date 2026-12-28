// @vitest-environment jsdom

/**
 * The outcome toast of a claimed Once run, end to end on the page side (#2433, the integration clause of #2424). REAL: the
 * runner, the native claim port with its 2 s poll, the host bridge, the content reconcile with its revocation channel, the
 * commands, the run-event door, `showReport` and the notice listener (`installRunNotices`, with a post spy). FAKED: the host
 * behind the bridge (its replies have the encoder's shapes; a terminal row is kept with its reason), the intake (a settled host
 * row is handed to `showReport` as the intake would), the preparer (scripted to the refusal the real preparer gives a Once whose
 * slot is claimed), the model request, and the listener's timers and visibility. A passing test says nothing about the native
 * host. The mutants "the reconcile nulls a claimed id" and "the listener posts nothing / posts twice" turn I1 red; "a stop posts
 * an outcome toast" turns G2 red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { connectHostBridge } from 'src/ts/android/hostBridge'
import { createHostChannelFake, type HostChannelFake } from 'src/ts/android/hostChannelFake'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { PlainToastInit } from 'src/ts/toast/toastHost.svelte'
import { rig } from './scheduledRunRig'

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('src/ts/android/schedHost', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/android/schedHost')>()),
    peekNativeSyncState: () => 'open',
    nativeSyncState: async () => 'open',
}))
vi.mock('../../../request/request', () => ({ requestChatDataMain: rig.request, requestChatData: rig.outer }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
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
    isSaveLoopStopped: () => rig.stopped,
    isSaveLoopParked: () => rig.parked,
}))
vi.mock('../../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: () => 128_000,
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { resetInFlightForTest } from '../../../inFlightWork'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { createNativeClaimPort, type NativeClaimPort } from '../nativeClaimPort'
import { deleteRun, setRunPaused, stopRun } from '../runCommands'
import { outcomeHeadline } from '../runCopy'
import { installRunNotices, resetRunNoticesForTests } from '../runNotices'
import { resetScheduleClaimsForTests } from '../scheduleClaimRegistry'
import { createReconciler, type Reconciler } from '../scheduleReconcile'
import { registerReconcile, resetScheduleRevokeForTests, sentToken } from '../scheduleRevoke'
import { emitScheduleRunEvent, showReport } from '../scheduleRunEvents'
import { createScheduledRunner } from '../scheduledRun'
import type { PrepareDueEntry, PrepareResult } from '../scheduledRequestRest'
import { resetScheduleStateForTests } from '../scheduleState'
import { viewOf } from './runCommandsFixture'
import { ITEM_ID, NOW, OWNER, setup, until, type Harness } from './scheduledRunHarness'

const CAPS = { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 20, lateMinutes: 15 }

type HostRow = { key: string, id: string, slot: string, slotAt: number, state: string, reason: string | null, cancel: string | null, shown: boolean }
type SyncBody = { entries?: Record<string, unknown>, cancel?: string[] }
type Timer = { ms: number, fn: () => void, live: boolean }

let h: Harness
let fake: HostChannelFake
let rows: HostRow[]
let syncs: SyncBody[]
let nativePort: NativeClaimPort
let reconciler: Reconciler
let answers: Map<string, PrepareResult>
let posts: PlainToastInit[]
let noticeTimers: Timer[]
let release: (result: unknown) => void

const nulls = (): SyncBody[] => syncs.filter((body) => Object.values(body.entries ?? {}).some((value) => value === null))

function hostReply(method: string, args: unknown[]): Record<string, unknown> {
    switch (method) {
        case 'sync': {
            const body = JSON.parse(args[0] as string) as SyncBody
            syncs.push(body)
            for (const [id, value] of Object.entries(body.entries ?? {})) {
                if (value === null) {
                    rows.filter((row) => row.id === id && row.state === 'claimed').forEach((row) => { row.cancel = 'delete' })
                }
            }
            for (const id of body.cancel ?? []) {
                rows.filter((row) => row.id === id && row.state === 'claimed').forEach((row) => { row.cancel = 'user' })
            }
            return { ok: true, gen: syncs.length }
        }
        case 'snapshot': {
            const items = JSON.parse(args[0] as string) as { id: string }[]
            const views = items.map(({ id }) => {
                const own = rows.filter((row) => row.id === id).sort((a, b) => b.slotAt - a.slotAt)[0]
                return { id, arm: null, entry: own === undefined ? null : { slot: own.slot, slotAt: own.slotAt, state: own.state, at: own.slotAt + 1000 } }
            })
            return { ok: true, switchOn: true, caps: CAPS, views }
        }
        case 'claim': {
            const [, id, slot, slotAt] = args as [string, string, string, number]
            const row: HostRow = { key: `${id}|${slot}|${slotAt}`, id, slot, slotAt, state: 'claimed', reason: null, cancel: null, shown: false }
            rows.push(row)
            return { ok: true, claimKey: row.key, recordKey: 'rec' }
        }
        case 'claimState': {
            const row = rows.find((candidate) => candidate.key === args[0])
            return row === undefined ? { ok: false, code: 'not-owned' } : { ok: true, owned: true, state: row.state, cancel: row.cancel }
        }
        case 'resolveAbandoned':
            return { ok: true, rows: [] }
        case 'noteAttempt':
            return { ok: true }
        case 'settle': {
            const row = rows.find((candidate) => candidate.key === args[0])
            if (row === undefined) {
                return { ok: false, code: 'not-owned' }
            }
            row.state = args[2] as string
            row.reason = (args[3] as string | null) ?? null
            return { ok: true }
        }
        default:
            return { ok: false, code: 'other' }
    }
}

/** What the intake does with a settled host row: the report goes through the one door, once. */
async function deliverTerminalRows(): Promise<void> {
    for (const row of rows.filter((candidate) => candidate.state !== 'claimed' && !candidate.shown)) {
        row.shown = true
        showReport({
            id: row.id, slot: row.slot, slotAt: row.slotAt, state: row.state as 'failed', at: NOW,
            ...(row.reason === null ? {} : { reason: row.reason }),
        })
    }
}

const prepare: PrepareDueEntry = async (item) =>
    answers.get(item.id) ?? { ok: true, entry: { v: 1, kind: 'run', id: item.id, rev: `tok-${item.id}` }, token: `tok-${item.id}` }

/** Fires the notice listener's debounce and cap timers, as the clock would. */
function fireNoticeTimers(): void {
    for (const timer of noticeTimers.filter((candidate) => candidate.live)) {
        timer.live = false
        timer.fn()
    }
}

beforeEach(async () => {
    setPageStorageMode({ kind: 'store2' })
    resetInFlightForTest()
    h = await setup()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    resetScheduleRevokeForTests()
    rows = []
    syncs = []
    answers = new Map()
    posts = []
    noticeTimers = []
    fake = createHostChannelFake()
    window.__risuTaniumHost = fake.channel
    fake.channel.postMessage.mockImplementation((message: string) => {
        const sent = JSON.parse(message) as { bridge: string, method: string, args: unknown[], id?: number }
        if (sent.bridge !== 'sched' || sent.id === undefined) {
            return
        }
        const reply = hostReply(sent.method, sent.args)
        queueMicrotask(() => fake.deliver(JSON.stringify({ id: sent.id, method: `sched.${sent.method}`, ...reply })))
    })
    nativePort = createNativeClaimPort({ owner: OWNER })
    reconciler = createReconciler({
        prepare, marks: () => 0, startRunner: async () => true, now: () => NOW, zone: () => 'UTC', port: () => nativePort, gate: () => true,
        timers: { set: () => 0 as unknown as ReturnType<typeof setTimeout>, clear: () => { } },
    })
    installRunNotices({
        post: (init) => { posts.push(init) },
        visible: () => true,
        onVisible: () => () => { },
        after: (ms, fn) => {
            const timer: Timer = { ms, fn, live: true }
            noticeTimers.push(timer)
            return () => { timer.live = false }
        },
        nameOf: () => null,
    })
    // A request that stays open until the test releases it, so the reconcile and the poll run while the run is claimed.
    rig.request.mockImplementation(() => new Promise((resolve) => { release = resolve }))
})

afterEach(() => {
    h.runner.stop()
    reconciler.dispose()
    registerReconcile(null)
    resetRunNoticesForTests()
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    abortAllUtilityRuns()
    delete window.__risuTaniumHost
    connectHostBridge()
    vi.useRealTimers()
    vi.restoreAllMocks()
})

/** The runner over the native claim port and the real event door; its outcome goes through the faked intake. */
function nativeRunner(): ReturnType<typeof createScheduledRunner> {
    return createScheduledRunner({
        ...h.seams, port: nativePort, notify: emitScheduleRunEvent,
        outcomes: async () => { await deliverTerminalRows() },
    })
}

/** The item is sent by a boot round, then the runner claims it and sits in the model request. */
async function runningClaimed(): Promise<{ done: Promise<void> }> {
    await reconciler.reconcileContent('boot')
    expect(sentToken(ITEM_ID)).toBe(`tok-${ITEM_ID}`)
    const runner = nativeRunner()
    const done = runner.trigger()
    await until(() => rows.length === 1 && rig.request.mock.calls.length === 1)
    syncs.length = 0
    return { done }
}

describe('I1 a failing claimed Once run posts exactly one outcome toast', () => {
    test('the reconcile and the poll run during the run; the request then fails', async () => {
        const { done } = await runningClaimed()
        // The preparer refuses the slot for good while the run is claimed (a Once whose slot is claimed).
        answers.set(ITEM_ID, { ok: false, reason: 'no-slots' })

        await reconciler.reconcileContent('marks')
        await vi.advanceTimersByTimeAsync(2000)
        await until(() => true)

        expect(nulls()).toEqual([])
        expect(rows.map((row) => row.cancel)).toEqual([null])
        expect(posts).toEqual([])

        release({ type: 'fail', result: 'bad key' })
        await done
        fireNoticeTimers()

        expect(rows[0]).toMatchObject({ state: 'failed', reason: expect.not.stringMatching(/stopped|native-refused/) })
        expect(posts).toEqual([{ kind: 'info', text: outcomeHeadline('failed') }])
    })
})

describe('G2 a person stops, deletes or pauses a running item: the run ends stopped and posts nothing', () => {
    const commands: [string, () => Promise<unknown>][] = [
        ['stop', () => stopRun(ITEM_ID)],
        ['delete', () => deleteRun(viewOf(ITEM_ID))],
        ['pause', () => setRunPaused(viewOf(ITEM_ID), true)],
    ]

    test.each(commands)('guard: %s of a claimed item posts no toast', async (_name, command) => {
        const { done } = await runningClaimed()

        await command()
        await vi.advanceTimersByTimeAsync(2000)
        release({ type: 'fail', result: 'late' })
        await done
        fireNoticeTimers()

        expect(rows[0]).toMatchObject({ state: 'failed', reason: 'stopped' })
        expect(posts).toEqual([])
    })
})
