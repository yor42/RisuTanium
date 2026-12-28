// @vitest-environment happy-dom
/**
 * The plugins allowed on the server in the restore step: emptied whatever the file holds, sealed until the composed release,
 * and a failure stops the restore. The mutants "the step is left out" and "release leaves the plugin seal" turn these red. The
 * reminders the server sends are cleared after them: a failure there lifts the plugin seal too, and a plugin list that cannot be
 * emptied leaves the reminders alone.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({ store: null as unknown, clearServer: vi.fn() }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => 'tauri',
    }
})
vi.mock('../remindServer', () => ({ clearServerReminders: rig.clearServer }))
vi.mock('src/ts/android/schedHost', () => ({ clearScheduledRunsNative: async () => ({ ok: true }) }))

import { disarmSchedulesForRestore } from '../scheduleRestoreClear'
import { RUNNER_PLUGINS_KEY, allowRunnerPlugin, resetRunnerPluginsForTests } from '../../../../plugins/apiV3/runnerPluginConsent.svelte'
import { resetScheduleStateForTests, scheduleStateSealed } from '../scheduleState'

const HASH = 'a'.repeat(64)
const GRANT = { name: 'Alpha', permissions: ['provider'] as const, edits: false }

let store: MemoryByteStore

beforeEach(() => {
    store = createMemoryByteStore()
    rig.store = store
    rig.clearServer.mockReset().mockResolvedValue({ ok: true })
    resetScheduleStateForTests()
    resetRunnerPluginsForTests()
})

describe('the restore step and the plugins allowed on the server', () => {
    test('empties a damaged file and refuses a press until release', async () => {
        store.files.set(RUNNER_PLUGINS_KEY, new TextEncoder().encode('nope'))

        const result = await disarmSchedulesForRestore()

        expect(result.ok).toBe(true)
        expect(JSON.parse(new TextDecoder().decode(store.files.get(RUNNER_PLUGINS_KEY)))).toEqual({ v: 1, plugins: {} })
        expect(await allowRunnerPlugin(HASH, GRANT)).toBe('refused')
        if (result.ok) {
            result.release()
        }
        expect(await allowRunnerPlugin(HASH, GRANT)).toBe('saved')
    })

    test('a failed clear stops the restore and leaves no seal', async () => {
        await allowRunnerPlugin(HASH, GRANT)
        store.failWrite = (key) => (key === RUNNER_PLUGINS_KEY ? new Error('disk full') : null)
        vi.spyOn(console, 'error').mockImplementation(() => { })

        const result = await disarmSchedulesForRestore()

        expect(result).toEqual({ ok: false, detail: 'disk full' })
        expect(rig.clearServer).not.toHaveBeenCalled()
        expect(scheduleStateSealed()).toBe(false)
        store.failWrite = null
        expect(await allowRunnerPlugin('b'.repeat(64), GRANT)).toBe('saved')
    })

    test('a failed clear of the reminders the server sends lifts the plugin seal too', async () => {
        rig.clearServer.mockResolvedValue({ ok: false, detail: 'push-reminders-unreachable' })

        const result = await disarmSchedulesForRestore()

        expect(result).toEqual({ ok: false, detail: 'push-reminders-unreachable' })
        expect(scheduleStateSealed()).toBe(false)
        expect(await allowRunnerPlugin(HASH, GRANT)).toBe('saved')
    })
})
