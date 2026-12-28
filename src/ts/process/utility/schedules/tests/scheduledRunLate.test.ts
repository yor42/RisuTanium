// @vitest-environment jsdom

/**
 * The late-start limit on the page's own run (MC-17480): which missed slot a pass starts, how often, and what a changed limit
 * does to a slot that was already looked at. REAL and MOCKED as in scheduledRun.test.ts.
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
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { abortAllUtilityRuns, startUtilityRun } from '../../utilityRuns.svelte'
import { CONVERSATION_ID, NOW, SLOT_AT, flush, setup, streamOf, type Harness } from './scheduledRunHarness'

const DAY = 86_400_000
let h: Harness

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
})

afterEach(() => {
    h?.runner.stop()
    abortAllUtilityRuns()
    vi.restoreAllMocks()
})

function reply(): void {
    rig.request.mockImplementation(async () => streamOf(['Hello.']))
}

function setLate(lateMinutes: number): void {
    h.put({ ...h.file(), caps: { lateMinutes } })
}

async function pass(): Promise<void> {
    await h.runner.trigger()
    await flush()
}

describe('the late start', () => {
    test('without a limit a page opened after three days starts the latest missed run, once', async () => {
        h = await setup({ seed: { caps: { lateMinutes: 0 } } })
        reply()
        h.clock.now = NOW + 3 * DAY + 5 * 3_600_000
        await pass()
        await pass()
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(h.ledger()).toMatchObject({ state: 'done', slotAt: SLOT_AT + 3 * DAY })
        // The next coming slot still runs on its own day.
        h.clock.now = SLOT_AT + 4 * DAY
        await pass()
        expect(rig.request).toHaveBeenCalledTimes(2)
        expect(h.ledger()).toMatchObject({ state: 'done', slotAt: SLOT_AT + 4 * DAY })
    })

    test('without a limit a one-time run of ten days ago starts, and starts once', async () => {
        h = await setup({ seed: { caps: { lateMinutes: 0 } }, itemExtra: { trigger: { kind: 'wall', time: { h: 11, m: 55 }, repeat: { kind: 'once', date: '2026-12-19' } } } })
        reply()
        h.clock.now = NOW + 10 * DAY
        await pass()
        await pass()
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(h.ledger()).toMatchObject({ state: 'done', slotAt: SLOT_AT })
    })

    test.each([[60, 60 * 60_000, 'done'], [60, 60 * 60_000 + 1, 'missed'], [5, 5 * 60_000 + 1, 'missed']])('a limit of %s minutes and a slot %s ms late: %s', async (lateMinutes, late, state) => {
        h = await setup({ seed: { caps: { lateMinutes } } })
        reply()
        h.clock.now = SLOT_AT + late
        await pass()
        expect(h.ledger()).toMatchObject({ state })
        expect(rig.request).toHaveBeenCalledTimes(state === 'done' ? 1 : 0)
    })

    test('a run that was recorded as missed does not start when the limit is raised or turned off', async () => {
        h = await setup()
        reply()
        h.clock.now = SLOT_AT + 60 * 60_000
        await pass()
        expect(h.ledger()).toMatchObject({ state: 'missed', reason: 'late' })
        setLate(0)
        await pass()
        expect(rig.request).not.toHaveBeenCalled()
        expect(h.ledger()).toMatchObject({ state: 'missed', slotAt: SLOT_AT })
    })

    test.each([0, 15, 60 * 24 * 60])('with a late start of %s minutes a one-time run that is done does not repeat after the zone moved west', async (lateMinutes) => {
        h = await setup({ seed: { caps: { lateMinutes } }, itemExtra: { trigger: { kind: 'wall', time: { h: 21, m: 0 }, repeat: { kind: 'once', date: '2026-12-19' } } } })
        const zoned = h.seams as { zone: () => string }
        zoned.zone = () => 'Asia/Seoul'
        reply()
        h.clock.now = Date.UTC(2026, 11, 19, 12, 1)
        await pass()
        expect(h.ledger()).toMatchObject({ state: 'done' })
        zoned.zone = () => 'Europe/Berlin'
        h.clock.now += 20 * DAY
        await pass()
        expect(rig.request).toHaveBeenCalledTimes(1)
    })

    test('a waiting run follows the changed limit: raised it still starts, lowered it is missed', async () => {
        for (const [lateMinutes, state] of [[120, 'done'], [20, 'missed']] as const) {
            h = await setup({ seed: { caps: { lateMinutes: 60 } } })
            reply()
            const foreign = startUtilityRun(CONVERSATION_ID)
            await pass()
            expect(h.ledger()).toBeUndefined()
            setLate(lateMinutes)
            h.clock.now = SLOT_AT + 90 * 60_000
            foreign?.end()
            await pass()
            expect(h.ledger()).toMatchObject({ state })
            h.runner.stop()
        }
    })
})
