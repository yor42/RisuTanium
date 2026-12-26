// @vitest-environment node
/**
 * The slot commands of `tauriSyncNative` (#410 S5, C15): a code Rust rejects with reaches a run as a `SyncNativeError`, so
 * `not-bound` and `marker-not-ok` are stops of their own. `invoke` is mocked; no native code runs. Guard.
 */
import { describe, expect, test, vi } from 'vitest'
import { SyncNativeError, tauriSyncNative, tauriSyncSessionNative, type CleanItem } from '../syncNative'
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

describe('S6: the sweep, the clean-up and the Check commands', () => {
    const item: CleanItem = { kind: 'pack', name: 'pppppppppppppppppppppppppp.rtp', size: 1, bytes: 2, firstSeen: 3, why: null }
    const commands: readonly (readonly [string, string, Record<string, unknown>, () => Promise<unknown>])[] = [
        ['sweep', 'sync_folder_sweep', { token: 7 }, () => tauriSyncSessionNative.sweep(7)],
        ['cleanList', 'sync_folder_clean_list', { token: 7 }, () => tauriSyncSessionNative.cleanList(7)],
        ['cleanApply', 'sync_folder_clean_apply', { token: 7, items: [item] }, () => tauriSyncSessionNative.cleanApply(7, [item])],
        ['checkBegin', 'sync_folder_check_begin', { token: 7 }, () => tauriSyncSessionNative.checkBegin(7)],
        ['checkStep', 'sync_folder_check_step', { token: 7 }, () => tauriSyncSessionNative.checkStep(7)],
    ]

    test.each(commands)('%s calls its command with the token and answers what Rust did; a code is a SyncNativeError', async (_name, command, args, run) => {
        const reply = { stop: null }
        invoke.mockClear()
        invoke.mockResolvedValueOnce(reply)
        await expect(run()).resolves.toBe(reply)
        expect(invoke).toHaveBeenCalledWith(command, args)
        invoke.mockRejectedValueOnce('session-gone')
        const error = await run().then(() => null, (thrown: unknown) => thrown)
        expect(error).toBeInstanceOf(SyncNativeError)
        expect((error as SyncNativeError).code).toBe('session-gone')
    })
})
