/**
 * T8: the boot start. REAL: the boot module, the claim port over the state chain, the claim registry and the event door.
 * MOCKED: the byte store (a memory store) and the runner module (a spy), so the test sees whether the runner was ever loaded.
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
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()), transportKind: () => 'desktop' }))
vi.mock('../scheduledRun', () => ({
    createPageScheduledRunner: (port: unknown) => {
        runner.created(port)
        return { start: runner.started, stop: () => { }, trigger: runner.triggered }
    },
}))

import { resetScheduleClaimsForTests } from '../scheduleClaimRegistry'
import { onScheduleRunEvent, resetScheduleRunEventsForTests, type ScheduleRunEvent } from '../scheduleRunEvents'
import { resetScheduledRunBootForTests, scheduledRunsAtBoot, startScheduledRunsIfOn } from '../scheduledRunBoot'
import { SCHEDULE_STATE_KEY, resetScheduleStateForTests } from '../scheduleState'

let store: MemoryByteStore
const put = (value: unknown) => store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify(value)))

beforeEach(() => {
    store = createMemoryByteStore()
    rig.store = store
    rig.kind = 'tauri'
    runner.created.mockReset()
    runner.started.mockClear()
    runner.triggered.mockClear()
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    resetScheduleRunEventsForTests()
    resetScheduledRunBootForTests()
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('scheduledRunsAtBoot', () => {
    test('a Node store does nothing: no read of the state file, no write, no runner', async () => {
        rig.kind = 'node'
        put({ v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        expect(store.reads).toEqual([])
        expect(store.writes).toEqual([])
        expect(runner.created).not.toHaveBeenCalled()
    })

    test('an absent state file stays absent and the runner is never created', async () => {
        await scheduledRunsAtBoot()
        expect(store.files.has(SCHEDULE_STATE_KEY)).toBe(false)
        expect(store.writes).toEqual([])
        expect(runner.created).not.toHaveBeenCalled()
    })

    test('the switch off writes nothing and creates no runner', async () => {
        put({ v: 1, runs: { on: false } })
        await scheduledRunsAtBoot()
        expect(store.writes).toEqual([])
        expect(runner.created).not.toHaveBeenCalled()
    })

    test('the switch on creates the runner once and starts it once, however often the start is asked', async () => {
        put({ v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        await startScheduledRunsIfOn()
        await startScheduledRunsIfOn()
        expect(runner.created).toHaveBeenCalledTimes(1)
        expect(runner.started).toHaveBeenCalledTimes(1)
        // The runner that already runs is asked for a pass by each later start.
        expect(runner.triggered).toHaveBeenCalledTimes(2)
    })

    test('a claim of an earlier incarnation is converted to failed interrupted and reported once, whatever the switch', async () => {
        const events: ScheduleRunEvent[] = []
        const off = onScheduleRunEvent((event) => { events.push(event) })
        put({
            v: 1, runs: { on: false },
            ledger: { r1: { slot: '2026-12-19T07:00', slotAt: 1, state: 'claimed', at: 2, owner: { host: 'desktop', incarnation: 'earlier', instance: 'x' }, attempts: 1 } },
        })
        await scheduledRunsAtBoot()
        off()
        const ledger = JSON.parse(new TextDecoder().decode(store.files.get(SCHEDULE_STATE_KEY))).ledger.r1
        expect(ledger).toMatchObject({ state: 'failed', reason: 'interrupted' })
        expect(events).toMatchObject([{ kind: 'outcome', report: { id: 'r1', state: 'failed', reason: 'interrupted' } }])
        expect(runner.created).not.toHaveBeenCalled()
    })

    test('the start asked before boot did anything starts nothing', async () => {
        put({ v: 1, runs: { on: true } })
        expect(await startScheduledRunsIfOn()).toBe(false)
        expect(runner.created).not.toHaveBeenCalled()
    })
})
