// @vitest-environment happy-dom
/**
 * R-T5r: a Node arm store that cannot load stops the step with `ok:false` and holds no seal. The seal stays synchronous with the
 * call (the claim registry's contract), so the state clear has already run when the load failure is seen. The mutant "a failed
 * load keeps the seal" turns this red.
 */
import { beforeEach, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({ store: null as unknown }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => 'tauri',
    }
})
vi.mock('../remindArmsLocal', () => {
    throw new Error('chunk load failed')
})

import { disarmSchedulesForRestore } from '../scheduleRestoreClear'
import { SCHEDULE_STATE_KEY, resetScheduleStateForTests, scheduleStateSealed } from '../scheduleState'

let state: MemoryByteStore

beforeEach(() => {
    state = createMemoryByteStore()
    rig.store = state
    resetScheduleStateForTests()
})

test('a failed load answers ok:false, lifts the seal and leaves the state file cleared of arms', async () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, arms: { s: { hv: 1, hash: 'h', at: 1 } } }))
    state.files.set(SCHEDULE_STATE_KEY, bytes)
    vi.spyOn(console, 'error').mockImplementation(() => { })

    const result = await disarmSchedulesForRestore()

    expect(result.ok).toBe(false)
    expect(scheduleStateSealed()).toBe(false)
    const written = state.files.get(SCHEDULE_STATE_KEY)
    expect(written).not.toBe(bytes)
    expect(JSON.parse(new TextDecoder().decode(written))).toEqual({ v: 1, arms: {} })
})
