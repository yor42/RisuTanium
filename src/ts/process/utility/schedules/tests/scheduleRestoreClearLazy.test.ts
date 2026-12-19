// @vitest-environment happy-dom
/**
 * R-T5r, the module-graph and ordering rows: the Node arm store is loaded only when the step runs, before the state file is
 * touched. The mutants "remindArmsLocal imported statically" and "the Node clear runs before the state clear" turn these red.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({
    store: null as unknown,
    evaluated: 0,
    onClear: null as (() => void) | null,
}))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => 'tauri',
    }
})
vi.mock('../remindArmsLocal', () => {
    rig.evaluated += 1
    return { clearRemindArmsForRestore: async () => { rig.onClear?.(); return { ok: true } } }
})

import { disarmSchedulesForRestore } from '../scheduleRestoreClear'
import { SCHEDULE_STATE_KEY, resetScheduleStateForTests, scheduleStateSealed } from '../scheduleState'

let state: MemoryByteStore

beforeEach(() => {
    state = createMemoryByteStore()
    rig.store = state
    rig.onClear = null
    resetScheduleStateForTests()
})

describe('the lazy Node arm store', () => {
    test('importing the step does not evaluate the Node arm store; calling it does', async () => {
        expect(rig.evaluated).toBe(0)

        await disarmSchedulesForRestore()

        expect(rig.evaluated).toBe(1)
    })

    test('the Node clear runs after the state file is cleared, with the seal set', async () => {
        state.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, arms: { s: { hv: 1, hash: 'h', at: 1 } } })))
        const seen: { sealed: boolean, arms: unknown }[] = []
        rig.onClear = () => {
            const bytes = state.files.get(SCHEDULE_STATE_KEY)
            seen.push({ sealed: scheduleStateSealed(), arms: bytes === undefined ? null : JSON.parse(new TextDecoder().decode(bytes)).arms })
        }

        await disarmSchedulesForRestore()

        expect(seen).toEqual([{ sealed: true, arms: {} }])
    })
})
