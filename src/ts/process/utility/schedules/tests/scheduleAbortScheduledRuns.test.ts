// @vitest-environment jsdom

/**
 * The cancel rows of the scheduled-run runner and the registry's local abort. A host cancel mark is a stop, a restore always wins
 * over a cancel in either order, and `abortScheduledRuns` reaches runs by ticket id. REAL: the runner, the claim port over the
 * state chain, the conversation engine and writer, the run registry. MOCKED: the byte store (a memory store), the model request,
 * `DBState` (a plain object), the save loop (a fake) and the clock, zone and visibility (seams).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from './scheduledRunRig'

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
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
import type { ScheduleClaimPort } from '../scheduleClaimPort'
import { abortScheduledRuns, abortScheduledRunsForRestore, dropGranted, ticketKey } from '../scheduleClaimRegistry'
import type { ScheduleAbortCause } from '../scheduleLedger'
import { SCHEDULE_GRACE_MS as RUNNER_GRACE_MS, createScheduledRunner, type ScheduledRunner } from '../scheduledRun'
import { SCHEDULE_GRACE_MS } from '../scheduleGrace'
import { NOW, SLOT, SLOT_AT, setup, streamOf, type Harness } from './scheduledRunHarness'

let h: Harness
let extra: ScheduledRunner | null = null

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    resetInFlightForTest()
})

afterEach(() => {
    h?.runner.stop()
    extra?.stop()
    extra = null
    abortAllUtilityRuns()
    vi.restoreAllMocks()
})

const transient = async () => ({ type: 'fail', result: 'x', failByServerError: true })
/** The runner over `h.seams` with some port methods replaced. */
const withPort = (replace: Partial<ScheduleClaimPort>): ScheduledRunner => {
    extra = createScheduledRunner({ ...h.seams, port: { ...h.port, ...replace } })
    return extra
}

describe('A1-T6 a noteAttempt the host cancelled', () => {
    test('a cancel mark ends the run failed stopped', async () => {
        h = await setup()
        rig.request.mockImplementation(transient)
        await withPort({ noteAttempt: async () => ({ ok: false, reason: 'cancelled', cause: 'user' }) }).trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'stopped' })
    })

    test('a cancel whose cause is restore stays failed interrupted', async () => {
        h = await setup()
        rig.request.mockImplementation(transient)
        await withPort({ noteAttempt: async () => ({ ok: false, reason: 'cancelled', cause: 'restore' }) }).trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'interrupted' })
    })
})

describe('A1-T7 cause precedence', () => {
    test('a cancel alone stops the run', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => {
            abortScheduledRuns('cancelled')
            return streamOf(['reply'])
        })
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'stopped' })
    })

    test('a restore followed by a cancel stays interrupted', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => {
            abortScheduledRuns('restore')
            abortScheduledRuns('cancelled')
            return streamOf(['reply'])
        })
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'interrupted' })
    })

    test('a cancel followed by a restore is interrupted', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => {
            abortScheduledRuns('cancelled')
            abortScheduledRuns('restore')
            return streamOf(['reply'])
        })
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'interrupted' })
    })
})

describe('the grace leaf', () => {
    test('the runner re-exports the one constant, 15 minutes', () => {
        expect(RUNNER_GRACE_MS).toBe(SCHEDULE_GRACE_MS)
        expect(SCHEDULE_GRACE_MS).toBe(15 * 60 * 1000)
    })
})

describe('A1-T33 abortScheduledRuns', () => {
    const ARM = { hv: 1, hash: 'H', at: NOW - 3_600_000 }
    type Ticket = { id: string, slot: string, slotAt: number, owner: { host: string, incarnation: string, instance: string } }

    async function twoLive(): Promise<{ a: Ticket, seenA: ScheduleAbortCause[], seenB: ScheduleAbortCause[] }> {
        h = await setup()
        h.put({ v: 1, runs: { on: true }, arms: { rA: ARM, rB: ARM } })
        const seenA: ScheduleAbortCause[] = []
        const seenB: ScheduleAbortCause[] = []
        let bThrows = true
        const claimedA = await h.port.claim({ id: 'rA', slot: SLOT, slotAt: SLOT_AT, armHash: 'H', abort: (cause) => { seenA.push(cause) } })
        const claimedB = await h.port.claim({
            id: 'rB', slot: SLOT, slotAt: SLOT_AT, armHash: 'H',
            abort: (cause) => {
                seenB.push(cause)
                if (bThrows) {
                    bThrows = false
                    throw new Error('B did not stop')
                }
            },
        })
        if (!claimedA.ok || !claimedB.ok) {
            throw new Error('claims refused')
        }
        return { a: claimedA.ticket, seenA, seenB }
    }

    test('ids reach only the named run, with the given cause, even after its granted entry is gone', async () => {
        const { a, seenA, seenB } = await twoLive()
        dropGranted(ticketKey(a))
        abortScheduledRuns('cancelled', ['rA'])
        expect(seenA).toEqual(['cancelled'])
        expect(seenB).toEqual([])
    })

    test('with no ids every run is reached and a throwing callback does not stop the others', async () => {
        const { seenA, seenB } = await twoLive()
        abortScheduledRuns('cancelled')
        expect(seenA).toEqual(['cancelled'])
        expect(seenB).toEqual(['cancelled'])
    })

    test('the restore wrapper still passes restore', async () => {
        const { seenA, seenB } = await twoLive()
        abortScheduledRunsForRestore()
        expect(seenA).toEqual(['restore'])
        expect(seenB).toEqual(['restore'])
    })
})
