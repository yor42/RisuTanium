// @vitest-environment happy-dom
/**
 * R-T5r: a Node arm store that cannot load stops the step before anything is cleared. The mutant "the state clear runs before
 * the lazy import" leaves the state file cleared and the seal held, and turns this red.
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

test('the step answers ok:false before it touches the state file, and holds no seal', async () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, arms: { s: { hv: 1, hash: 'h', at: 1 } } }))
    state.files.set(SCHEDULE_STATE_KEY, bytes)
    vi.spyOn(console, 'error').mockImplementation(() => { })

    const result = await disarmSchedulesForRestore()

    expect(result.ok).toBe(false)
    expect(scheduleStateSealed()).toBe(false)
    expect(state.reads).toEqual([])
    expect(state.writes).toEqual([])
    expect(state.files.get(SCHEDULE_STATE_KEY)).toBe(bytes)
})
