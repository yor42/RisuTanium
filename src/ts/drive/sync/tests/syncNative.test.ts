// @vitest-environment node
/**
 * The slot commands of `tauriSyncNative` (#410 S5, C15): a code Rust rejects with reaches a run as a `SyncNativeError`, so
 * `not-bound` and `marker-not-ok` are stops of their own. `invoke` is mocked; no native code runs. Guard.
 */
import { describe, expect, test, vi } from 'vitest'
import { SyncNativeError, tauriSyncNative } from '../syncNative'
import { stopFromError } from '../syncPull'
import { stopOf } from '../syncPush'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ invoke }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

const calls: readonly (readonly [string, () => Promise<unknown>])[] = [
    ['slotsList', () => tauriSyncNative.slotsList()],
    ['initBegin', () => tauriSyncNative.initBegin()],
    ['initCommit', () => tauriSyncNative.initCommit(new Uint8Array(1), 'f', 's')],
    ['slotPublish', () => tauriSyncNative.slotPublish(new Uint8Array(1))],
    ['slotsPrune', () => tauriSyncNative.slotsPrune('s')],
]

describe('C15: a slot command rejects with a sync code', () => {
    test.each(calls)('%s: `not-bound` and `marker-not-ok` leave as themselves, for a push and a pull', async (_name, run) => {
        for (const code of ['not-bound', 'marker-not-ok']) {
            invoke.mockRejectedValueOnce(code)
            const error = await run().then(() => null, (thrown: unknown) => thrown)
            expect(error).toBeInstanceOf(SyncNativeError)
            expect(stopOf(error)?.code).toBe(code)
            expect(stopFromError(error)?.code).toBe(code)
        }
    })

    test('a rejection that is no code stays what it was', async () => {
        const thrown = new Error('the bridge failed')
        invoke.mockRejectedValueOnce(thrown)
        await expect(tauriSyncNative.slotsList()).rejects.toBe(thrown)
    })
})
