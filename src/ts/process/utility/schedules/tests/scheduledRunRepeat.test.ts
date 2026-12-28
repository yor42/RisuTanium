// @vitest-environment jsdom

/**
 * The page's runner with runs that repeat several times a day, and with a run whose time was edited after it ran. REAL and MOCKED
 * as in scheduledRun.test.ts.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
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
import { DBState } from '../../../../stores.svelte'
import type { TaskPreset } from '../../taskPreset'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { makeArm, scheduleArmHash } from '../scheduleArmHash'
import { readSchedules } from '../scheduleList'
import { scheduleRunModel } from '../scheduleRunTarget'
import { updateSchedule } from '../scheduleStore'
import { ITEM_ID, NOW, flush, setup, streamOf, type Harness } from './scheduledRunHarness'

const HOUR = 3_600_000
const at = (h: number, m = 0) => Date.UTC(2026, 11, 19, h, m)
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

async function pass(): Promise<void> {
    await h.runner.trigger()
    await flush()
}

const clockEvents = () => h.events.filter((event) => event.kind === 'clock-changed')
const HOURLY = { trigger: { kind: 'wall', time: { h: 0, m: 0 }, repeat: { kind: 'hours', every: 1 } } }

/** Sets the item's time as an Edit does and confirms the new definition with an arm at the clock. */
async function editTime(time: { h: number, m: number }): Promise<void> {
    const list = readSchedules(DBState.db.utilitySchedules)
    const view = list.kind === 'list' ? list.items[0] : undefined
    expect(updateSchedule(view!, (copy) => { (copy.trigger as { time: unknown }).time = time }, h.clock.now).ok).toBe(true)
    const db = DBState.db as unknown as Database
    const model = scheduleRunModel(db, (db.taskPresets as TaskPreset[])[0])
    const hash = await scheduleArmHash((db.utilitySchedules as unknown[])[0], model)
    h.put({ ...h.file(), arms: { [ITEM_ID]: makeArm(hash as string, h.clock.now) } })
}

describe('a run edited after it ran (T2)', () => {
    test('T2 a later time gives no notice, and at the new time exactly one request', async () => {
        h = await setup()
        reply()
        await pass()
        expect(rig.request).toHaveBeenCalledTimes(1)

        h.clock.now = at(13)
        await editTime({ h: 18, m: 0 })
        await pass()
        expect(clockEvents()).toEqual([])
        expect(rig.request).toHaveBeenCalledTimes(1)

        h.clock.now = at(18)
        await pass()
        await pass()
        expect(rig.request).toHaveBeenCalledTimes(2)
        expect(h.ledger()).toMatchObject({ state: 'done', slotAt: at(18) })
    })
})

describe('a clock really set back with an hourly run (T4)', () => {
    test.each([[12, 30], [13, 50]])('T4 set back to %s:%s: a notice and no request until the time catches up', async (hour, minute) => {
        h = await setup({ itemExtra: HOURLY })
        reply()
        h.clock.now = at(14)
        await pass()
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(h.ledger()).toMatchObject({ state: 'done', slotAt: at(14) })

        h.clock.now = at(hour, minute)
        await pass()
        expect(clockEvents()).toEqual([{ kind: 'clock-changed', id: ITEM_ID, slotAt: at(14) }])
        expect(rig.request).toHaveBeenCalledTimes(1)

        h.clock.now = at(14)
        await pass()
        expect(rig.request).toHaveBeenCalledTimes(1)

        h.clock.now = at(15)
        await pass()
        expect(rig.request).toHaveBeenCalledTimes(2)
        expect(h.ledger()).toMatchObject({ state: 'done', slotAt: at(15) })
    })
})

describe('several missed times (T9)', () => {
    test('T9 without a limit, five missed hourly times give one request for the latest, and the next hour one more', async () => {
        h = await setup({ seed: { caps: { lateMinutes: 0 } }, itemExtra: HOURLY })
        reply()
        h.clock.now = NOW + 2 * HOUR + HOUR / 2
        await pass()
        await pass()
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(h.ledger()).toMatchObject({ state: 'done', slotAt: at(14) })

        h.clock.now = at(15)
        await pass()
        expect(rig.request).toHaveBeenCalledTimes(2)
        expect(h.ledger()).toMatchObject({ state: 'done', slotAt: at(15) })
    })
})
