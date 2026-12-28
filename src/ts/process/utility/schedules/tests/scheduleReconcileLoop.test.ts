// @vitest-environment jsdom

/**
 * The loop bound (A2-T35, A2-i, A2-T29 end to end): the triggers cannot feed themselves. REAL: the wiring module with its tick
 * and midnight logic, the reconcile, the revocation channel and the list and state-file writers over a memory byte store. FAKED:
 * the host's `sync` (counted), the preparer (reads the counter around itself), the claim port a round reads, the intake's
 * listeners, the clock, the timers and the counter. The mutants "the timer runs without a counter move", "a round moves the
 * counter" and "an identical round sends a patch" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { SchedSyncPatch } from 'src/ts/android/schedHost'
import { rig } from './scheduledRunRig'

const host = vi.hoisted(() => ({ sync: undefined as unknown as (patch: unknown) => Promise<unknown> }))
const intake = vi.hoisted(() => ({ settled: new Set<() => void>(), stale: new Set<(ids: readonly string[]) => void>() }))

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
    syncScheduledRuns: (patch: unknown) => host.sync(patch),
}))
vi.mock('../scheduleIntake', () => ({
    onIntakeSettled: (fn: () => void) => { intake.settled.add(fn); return () => { intake.settled.delete(fn) } },
    onStaleScheduleIds: (fn: (ids: readonly string[]) => void) => { intake.stale.add(fn); return () => { intake.stale.delete(fn) } },
}))
vi.mock('../schedulePrepare', () => ({ prepareDueEntry: async () => ({ ok: false, reason: 'unarmed' }) }))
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
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))

import { DBState } from '../../../../stores.svelte'
import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { makeArm, scheduleArmHash } from '../scheduleArmHash'
import type { ScheduleSnapshotRead } from '../scheduleClaimPort'
import { MARK_TICK_MS, resetNativeSyncForTests, startNativeSync } from '../scheduleNativeSync'
import { resetScheduleRevokeForTests } from '../scheduleRevoke'
import { scheduleRunModel } from '../scheduleRunTarget'
import { resetScheduleStateForTests, writeScheduleArm } from '../scheduleState'
import { createSchedule } from '../scheduleStore'
import { NOW, buildWorld, presetOf, putFile, runRaw, viewOf } from './runCommandsFixture'

const CAPS = { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 20, lateMinutes: 15 }

type Timer = { ms: number, fn: () => void, live: boolean }
let timers: Timer[]
let clock: number
let marks: number
let sent: SchedSyncPatch[]
let prepareCalls: number
let marksSeenByPrepare: number[]

const liveTick = (): Timer => {
    const live = timers.filter((timer) => timer.live && timer.ms === MARK_TICK_MS)
    expect(live).toHaveLength(1)
    return live[0]
}

/** One tick of the page: the clock advances, the tick timer fires, and the real asynchronous steps of a round get to run. */
async function tick(): Promise<void> {
    clock += MARK_TICK_MS
    const timer = liveTick()
    timer.live = false
    timer.fn()
    await new Promise<void>((resolve) => { setTimeout(resolve, 40) })
}

beforeEach(async () => {
    const world = buildWorld()
    setPageStorageMode({ kind: 'store2' })
    resetScheduleRevokeForTests()
    resetScheduleStateForTests()
    putFile(world, { v: 1, runs: { on: true } })
    expect(createSchedule(runRaw('A', 'c1')).ok).toBe(true)
    const hash = await scheduleArmHash(viewOf('A').raw as JsonObject, scheduleRunModel(DBState.db, presetOf('p1')))
    await writeScheduleArm('A', makeArm(hash as string, NOW - 1000))
    timers = []
    clock = NOW
    marks = 7
    sent = []
    prepareCalls = 0
    marksSeenByPrepare = []
    intake.settled.clear()
    intake.stale.clear()
    host.sync = async (patch) => {
        sent.push(patch as SchedSyncPatch)
        return { ok: true, gen: sent.length }
    }
})

afterEach(() => {
    resetNativeSyncForTests()
    resetScheduleStateForTests()
})

async function begin() {
    const handle = await startNativeSync({
        marks: () => marks,
        now: () => clock,
        zone: () => 'UTC',
        visible: () => true,
        gate: () => true,
        timers: {
            set: (fn, ms) => {
                const timer: Timer = { ms, fn, live: true }
                timers.push(timer)
                return timer as unknown as ReturnType<typeof setTimeout>
            },
            clear: (handle) => {
                ;(handle as unknown as Timer).live = false
            },
        },
        prepare: async (item) => {
            prepareCalls += 1
            marksSeenByPrepare.push(marks)
            return { ok: true, entry: { v: 1, kind: 'run', id: item.id, rev: 'tok' }, token: 'tok' }
        },
        startRunner: async () => true,
        port: () => ({ snapshot: async (): Promise<ScheduleSnapshotRead> => ({ ok: true, switchOn: false, caps: CAPS, views: new Map() }) }),
    })
    return handle
}

describe('A2-T35 the loop bound', () => {
    test('a round with a Gen leaves the counter where it was and starts exactly one round; later ticks start none', async () => {
        const handle = await begin()

        await handle.reconciler.reconcileContent('boot')
        expect(prepareCalls).toBe(1)
        expect(sent).toHaveLength(1)
        expect(marksSeenByPrepare).toEqual([7])

        for (let i = 0; i < 20; i++) {
            await tick()
        }

        expect(prepareCalls).toBe(1)
        expect(sent).toHaveLength(1)
        expect(marks).toBe(7)
    })

    test('an intake import moves the counter once: it causes at most one more round, which sends nothing', async () => {
        const handle = await begin()
        await handle.reconciler.reconcileContent('boot')
        expect(sent).toHaveLength(1)

        marks += 1
        for (const settled of intake.settled) {
            settled()
        }
        for (let i = 0; i < 20; i++) {
            await tick()
        }

        expect(sent).toHaveLength(1)
        expect(prepareCalls).toBeLessThanOrEqual(3)
        const rounds = prepareCalls
        for (let i = 0; i < 20; i++) {
            await tick()
        }
        expect(prepareCalls).toBe(rounds)
    })

    test('a counter that moved and held still runs one marks round whose identical content sends nothing', async () => {
        const handle = await begin()
        await handle.reconciler.reconcileContent('boot')

        marks += 3
        await tick()
        await tick()
        const afterMove = prepareCalls
        for (let i = 0; i < 20; i++) {
            await tick()
        }

        expect(afterMove).toBe(2)
        expect(prepareCalls).toBe(2)
        expect(sent).toHaveLength(1)
    })
})
