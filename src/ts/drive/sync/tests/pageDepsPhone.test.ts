/**
 * The phone part of the page's deps: it is there exactly where the platform has a key vault, and never without the two
 * questions. The page modules are recorders.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { VaultPlatform } from 'src/ts/connections/keyVaultStore.svelte'
import { folderKeys } from '../folderKeys'
import { syncPageDeps, type PageSyncOwn } from '../pageDeps'

const vault = vi.hoisted(() => ({ platform: 'none' }))

vi.mock(import('src/ts/connections/keyVaultStore.svelte'), async (importOriginal) => ({
    ...await importOriginal(),
    vaultPlatform: () => vault.platform as VaultPlatform,
}))
vi.mock('src/ts/storage/store/appStore', () => ({
    getAppStoreKind: async () => 'tauri',
    getAppStore: async () => ({ openWriter: () => ({}) }),
}))
vi.mock('src/ts/storage/store2/bootActive', () => ({ getStore2BootSession: () => ({ backend: {}, committer: {}, reflush: null }) }))
vi.mock('src/ts/storage/tauriAssetBatch', () => ({ listAssetsSized: async () => [] }))
vi.mock('src/ts/process/files/inlayStore', () => ({ listAppInlayKeys: async () => ({ ids: [] }), readAppInlayRecord: async () => null }))
vi.mock('src/ts/drive/inlayBackupExport', () => ({ openInlay: async () => null }))
vi.mock('src/ts/drive/rtbRestoreHold', () => ({
    acquireRestoreHold: async () => ({ kind: 'refused' }),
    isRtbBusyAbort: () => false,
    rtbGuardedCommitter: (committer: unknown) => committer,
}))
vi.mock('src/ts/globalApi.svelte', () => ({ noteAndSettleAssetWrite: async () => { } }))
vi.mock('src/ts/drive/rtbExportSources', () => ({ livePlatform: () => ({ platform: 'desktop-test' }) }))

afterEach(() => {
    vault.platform = 'none'
})

const questions: NonNullable<PageSyncOwn['phone']> = {
    onLostKeys: async () => 'cancel',
    onLeftOut: async () => 'cancel',
}

const own = (phone?: PageSyncOwn['phone']): PageSyncOwn => ({
    device: { label: 'Desk', tag: 'abcdefgh' },
    writer: '1.2.3',
    flush: async () => { },
    onLowSpace: async () => 'continue',
    finishLanded: async () => { },
    ...(phone === undefined ? {} : { phone }),
})

describe('the phone part of the deps', () => {
    test.each(['vault', 'android-legacy'])('on %s it holds the unlock step and the two questions of the caller', async platform => {
        vault.platform = platform
        const deps = await syncPageDeps(own(questions))
        expect(deps.phone?.keys).toBe(folderKeys)
        expect(deps.phone?.onLostKeys).toBe(questions.onLostKeys)
        expect(deps.phone?.onLeftOut).toBe(questions.onLeftOut)
    })

    test.each(['vault', 'android-legacy'])('on %s a caller without the questions gets no deps', async platform => {
        vault.platform = platform
        await expect(syncPageDeps(own())).rejects.toThrow('questions')
    })

    test('on a platform with no vault there is no phone member, also when the questions are given', async () => {
        expect('phone' in await syncPageDeps(own(questions))).toBe(false)
        expect('phone' in await syncPageDeps(own())).toBe(false)
    })
})
