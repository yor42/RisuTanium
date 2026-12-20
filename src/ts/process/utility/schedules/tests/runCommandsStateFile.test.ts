// @vitest-environment jsdom

/**
 * The switch and Stop commands on the state-file port (A2-j, A2-k, A2-T38, A2-T39). The probe is the page's real one with no
 * channel behind it, so it answers `unavailable` and every revocation passes without a call. REAL: the commands, the boot module,
 * the claim port over the state chain, the registry, the runner of the harness and the state-file writers over a memory byte
 * store. MOCKED: the page runner's factory (a spy, for the boot rows), the model request, the save loop and the byte store's
 * module. The mutants "switch on without a start", "the local abort is removed from Stop", "the local abort is removed from
 * switch off", "Stop aborts every run", "switch on writes after the start" and "the switch is written before the revocation"
 * turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import { rig } from './scheduledRunRig'

const runner = vi.hoisted(() => ({
    created: vi.fn(),
    started: vi.fn(async () => { }),
    triggered: vi.fn(async () => { }),
}))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('../../../request/request', () => ({ requestChatDataMain: rig.request, requestChatData: rig.outer }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
    transportKind: () => 'desktop',
}))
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
// The harness builds its own runner from `createScheduledRunner`; only the page's factory is replaced.
vi.mock('../scheduledRun', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../scheduledRun')>()),
    createPageScheduledRunner: (port: unknown) => {
        runner.created(port)
        return { start: runner.started, stop: () => { }, trigger: runner.triggered }
    },
}))

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { resetInFlightForTest } from '../../../inFlightWork'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { setScheduleSwitch, stopRun } from '../runCommands'
import { resetScheduleClaimsForTests } from '../scheduleClaimRegistry'
import { resetScheduleRevokeForTests } from '../scheduleRevoke'
import { resetScheduledRunBootForTests, scheduledRunsAtBoot } from '../scheduledRunBoot'
import { SCHEDULE_STATE_KEY, resetScheduleStateForTests } from '../scheduleState'
import { ITEM_ID, setup, streamOf, until, type Harness } from './scheduledRunHarness'

const stateOf = (store: MemoryByteStore): Record<string, unknown> => JSON.parse(new TextDecoder().decode(store.files.get(SCHEDULE_STATE_KEY))) as Record<string, unknown>

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    resetInFlightForTest()
    resetScheduleRevokeForTests()
    resetScheduledRunBootForTests()
    runner.created.mockReset()
    runner.started.mockClear()
    runner.triggered.mockClear()
})

afterEach(() => {
    abortAllUtilityRuns()
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    vi.restoreAllMocks()
})

describe('A2-T38 switch on starts the runner on the state-file port', () => {
    test('with the switch off at boot no runner exists; the switch-on command writes runs.on and starts one runner', async () => {
        const store = createMemoryByteStore()
        rig.store = store
        rig.kind = 'tauri'
        resetScheduleStateForTests()
        resetScheduleClaimsForTests()
        store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({ v: 1 })))

        await scheduledRunsAtBoot()
        expect(runner.created).not.toHaveBeenCalled()

        expect(await setScheduleSwitch(true)).toEqual({ ok: true })
        await vi.waitFor(() => expect(runner.started).toHaveBeenCalledTimes(1))

        expect(stateOf(store).runs).toEqual({ on: true })
        expect(runner.created).toHaveBeenCalledTimes(1)
    })

    test('switching on again asks the running runner for a pass and creates no second runner', async () => {
        const store = createMemoryByteStore()
        rig.store = store
        rig.kind = 'tauri'
        resetScheduleStateForTests()
        resetScheduleClaimsForTests()
        store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, runs: { on: true } })))
        await scheduledRunsAtBoot()
        expect(runner.created).toHaveBeenCalledTimes(1)

        await setScheduleSwitch(true)
        await vi.waitFor(() => expect(runner.triggered).toHaveBeenCalled())

        expect(runner.created).toHaveBeenCalledTimes(1)
    })

    test('a state file whose runs member is not an object refuses the switch and writes nothing', async () => {
        const store = createMemoryByteStore()
        rig.store = store
        rig.kind = 'tauri'
        resetScheduleStateForTests()
        store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, runs: 7 })))
        const writes = store.writes.length

        expect(await setScheduleSwitch(true)).toEqual({ ok: false, reason: 'state-unreadable' })

        expect(store.writes.length).toBe(writes)
        expect(runner.created).not.toHaveBeenCalled()
    })
})

describe('A2-T39 Stop and switch off abort locally', () => {
    let h: Harness
    let release: () => void

    async function holdARun(): Promise<{ running: Promise<void> }> {
        h = await setup()
        const held = new Promise<void>((resolve) => { release = resolve })
        rig.request.mockImplementation(async () => {
            await held
            return streamOf(['reply'])
        })
        const running = h.runner.trigger()
        await until(() => rig.request.mock.calls.length > 0)
        return { running }
    }

    test('(a) Stop on its id aborts the run in flight and it records stopped; another id is left alone', async () => {
        const { running } = await holdARun()

        expect(await stopRun('another-id')).toEqual({ ok: true })
        release()
        await running
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('(a) Stop on the id of the run in flight ends it failed stopped', async () => {
        const { running } = await holdARun()

        expect(await stopRun(ITEM_ID)).toEqual({ ok: true })
        release()
        await running

        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'stopped' })
    })

    test('(b) switch off writes runs.on false and aborts the run in flight', async () => {
        const { running } = await holdARun()

        expect(await setScheduleSwitch(false)).toEqual({ ok: true })
        expect(h.file().runs).toEqual({ on: false })
        release()
        await running

        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'stopped' })
    })
})
