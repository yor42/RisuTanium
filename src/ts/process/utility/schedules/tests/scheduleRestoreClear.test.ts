// @vitest-environment happy-dom
/**
 * T13 and T14: the schedule restore step. `scheduleSealReleased` must equal what `settleDeviceConsent` does with the seal of a
 * store that cleared, for every `.bin` outcome, and the step must return the state clear's result with a `release` that lifts
 * the arms' seal. The mutants "released for page-unconfirmed or page-threw", "kept for boot-installed" and "the step returns
 * another result" turn these red.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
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
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        botMakerMode: writable(false),
        loadedStore: writable(false),
        LoadingStatusState: { text: '' },
        ReloadGUIPointer: writable(0),
        bodyIntercepterStore: writable(null),
        savingStoppedReason: writable(''),
        frozenSaveKeysStore: writable([]),
    } as unknown as typeof import('src/ts/stores.svelte')
})

import { settleDeviceConsent, type ImportConsentClear, type ImportConsentOutcome } from '../../../../drive/deviceConsentClear'
import { disarmSchedulesForRestore, scheduleSealReleased } from '../scheduleRestoreClear'
import { SCHEDULE_STATE_KEY, resetScheduleStateForTests, scheduleStateSealed } from '../scheduleState'

const OUTCOMES: readonly ImportConsentOutcome[] = [
    'page-landed', 'page-unconfirmed', 'page-refused', 'page-threw', 'boot-installed', 'boot-cancelled', 'boot-kept', 'boot-threw',
]

let store: MemoryByteStore

beforeEach(() => {
    store = createMemoryByteStore()
    rig.store = store
    resetScheduleStateForTests()
})

describe('scheduleSealReleased', () => {
    // The device consent table is the reference: a store that cleared has its seal lifted exactly on these ends.
    test.each(OUTCOMES)('T13 %s: the schedule seal is lifted exactly when the consent table lifts the seal of a cleared store', (outcome) => {
        const release = vi.fn()
        const clear: ImportConsentClear = {
            settled: false,
            stores: [{ store: 'tool-approvals', state: 'cleared', release, removed: false, kept: null }],
        }

        settleDeviceConsent(clear, outcome)

        expect(scheduleSealReleased(outcome)).toBe(release.mock.calls.length > 0)
    })

    test('T13 the set of outcomes covers every `.bin` outcome', () => {
        expect(OUTCOMES).toHaveLength(8)
        expect(OUTCOMES.filter(scheduleSealReleased)).toEqual(['page-refused', 'boot-installed', 'boot-cancelled'])
    })
})

describe('disarmSchedulesForRestore', () => {
    test('T14 it returns the state clear\'s result, and its release lifts the seal', async () => {
        store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, arms: { a: { hv: 1, hash: 'h', at: 1 } }, ledger: { n: 1 } })))

        const result = await disarmSchedulesForRestore()

        expect(result.ok).toBe(true)
        expect(JSON.parse(new TextDecoder().decode(store.files.get(SCHEDULE_STATE_KEY)))).toEqual({ v: 1, arms: {}, ledger: { n: 1 } })
        expect(scheduleStateSealed()).toBe(true)
        if (result.ok) {
            result.release()
        }
        expect(scheduleStateSealed()).toBe(false)
    })

    test('T14 a failed clear answers ok:false with the detail and has released the seal itself', async () => {
        store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, arms: {} })))
        store.failWrite = (key) => (key === SCHEDULE_STATE_KEY ? new Error('disk full') : null)
        vi.spyOn(console, 'error').mockImplementation(() => { })

        const result = await disarmSchedulesForRestore()

        expect(result).toEqual({ ok: false, detail: 'disk full' })
        expect(scheduleStateSealed()).toBe(false)
    })

    test('T14 with no state file it reads only and writes nothing', async () => {
        const result = await disarmSchedulesForRestore()

        expect(result.ok).toBe(true)
        expect(store.writes).toEqual([])
        expect(store.files.has(SCHEDULE_STATE_KEY)).toBe(false)
    })
})
