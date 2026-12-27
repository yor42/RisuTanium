// @vitest-environment node
/**
 * The slot commands of `tauriSyncNative` (#410 S5, C15): a code Rust rejects with reaches a run as a `SyncNativeError`, so
 * `not-bound` and `marker-not-ok` are stops of their own. `invoke` is mocked; no native code runs. Guard.
 */
import { describe, expect, test, vi } from 'vitest'
import { SyncNativeError, tauriSyncFolderCommands, tauriSyncNative, tauriSyncSessionNative, type CleanItem } from '../syncNative'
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

describe('S7: the folder commands, which need no session', () => {
    const status = {
        state: 'bound', label: 'Sync', driveRoot: false, running: false, paired: true, name: null, hostName: 'host', tag: 't',
    }
    const picked = { label: 'Sync', overlap: false, pageReach: true, driveRoot: false }
    const commands: readonly (readonly [string, string, unknown[], unknown, unknown, () => Promise<unknown>])[] = [
        ['pick', 'sync_folder_pick', [], picked, { kind: 'picked', ...picked }, () => tauriSyncFolderCommands.pick()],
        ['a cancelled pick', 'sync_folder_pick', [], { cancelled: true }, { kind: 'cancelled' }, () => tauriSyncFolderCommands.pick()],
        ['forget', 'sync_folder_forget', [], {}, undefined, () => tauriSyncFolderCommands.forget()],
        ['status', 'sync_folder_status', [], status, status, () => tauriSyncFolderCommands.status()],
        ['setName', 'sync_folder_set_name', [{ name: 'PC' }], { saved: false }, { saved: false }, () => tauriSyncFolderCommands.setName('PC')],
        ['saveRemoved', 'sync_folder_removed_save', [], { saved: true }, 'saved', () => tauriSyncFolderCommands.saveRemoved()],
        ['a list that is not there', 'sync_folder_removed_save', [], { empty: true }, 'empty', () => tauriSyncFolderCommands.saveRemoved()],
        ['a cancelled save', 'sync_folder_removed_save', [], { cancelled: true }, 'cancelled', () => tauriSyncFolderCommands.saveRemoved()],
    ]

    test.each(commands)('%s calls its command and answers what Rust did; a code is a SyncNativeError', async (_name, command, args, reply, answer, run) => {
        invoke.mockClear()
        invoke.mockResolvedValueOnce(reply)
        await expect(run()).resolves.toEqual(answer)
        expect(invoke.mock.calls).toEqual([[command, ...args]])
        for (const code of ['busy', 'bad-name', 'a-code-this-page-does-not-know']) {
            invoke.mockRejectedValueOnce(code)
            const error = await run().then(() => null, (thrown: unknown) => thrown)
            expect(error).toBeInstanceOf(SyncNativeError)
            expect((error as SyncNativeError).code).toBe(code)
        }
    })

    const badReplies: readonly (readonly [string, unknown, () => Promise<unknown>])[] = [
        ['pick', null, () => tauriSyncFolderCommands.pick()],
        ['pick', {}, () => tauriSyncFolderCommands.pick()],
        ['pick', { cancelled: false }, () => tauriSyncFolderCommands.pick()],
        ['pick', { cancelled: true, label: 'x' }, () => tauriSyncFolderCommands.pick()],
        ['pick', { ...picked, pageReach: 'no' }, () => tauriSyncFolderCommands.pick()],
        ['pick', { ...picked, label: null }, () => tauriSyncFolderCommands.pick()],
        ['forget', null, () => tauriSyncFolderCommands.forget()],
        ['forget', { error: 'io' }, () => tauriSyncFolderCommands.forget()],
        ['status', undefined, () => tauriSyncFolderCommands.status()],
        ['status', { ...status, state: 'elsewhere' }, () => tauriSyncFolderCommands.status()],
        ['status', { ...status, state: 'toString' }, () => tauriSyncFolderCommands.status()],
        ['status', { ...status, paired: undefined }, () => tauriSyncFolderCommands.status()],
        ['status', { ...status, name: 3 }, () => tauriSyncFolderCommands.status()],
        ['setName', {}, () => tauriSyncFolderCommands.setName('PC')],
        ['setName', { saved: 'true' }, () => tauriSyncFolderCommands.setName('PC')],
        ['saveRemoved', null, () => tauriSyncFolderCommands.saveRemoved()],
        ['saveRemoved', {}, () => tauriSyncFolderCommands.saveRemoved()],
        ['saveRemoved', { saved: false }, () => tauriSyncFolderCommands.saveRemoved()],
        ['saveRemoved', { done: true }, () => tauriSyncFolderCommands.saveRemoved()],
        ['saveRemoved', { saved: true, empty: true }, () => tauriSyncFolderCommands.saveRemoved()],
    ]

    test.each(badReplies)('%s: the reply %j is the code `internal`, never a success', async (_name, reply, run) => {
        invoke.mockResolvedValueOnce(reply)
        const error = await run().then(() => null, (thrown: unknown) => thrown)
        expect(error).toBeInstanceOf(SyncNativeError)
        expect((error as SyncNativeError).code).toBe('internal')
    })
})
