/**
 * The asset sweep stops while a native import job may exist: `loadSweepFacts` in `maintenance.ts` gives the sweep a
 * `shouldStop` that reads `nativeImportJobActive()` live on every call, because Rust writes assets the page's own
 * written-this-page notes do not cover. The sweep itself is replaced by a recorder of the environment it was given, so
 * nothing is read or deleted; the page's other stop reasons are quiet stubs.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'
import type { AssetSweepEnv } from 'src/ts/storage/store2/sweep/run'
import type { Store2Session } from 'src/ts/storage/store2/session'
import type { ByteStore } from 'src/ts/storage/store/contract'

const box = vi.hoisted(() => ({ jobActive: false, restoreActive: false, env: null as null | { shouldStop(): boolean } }))

vi.mock('src/ts/drive/nativeImport', () => ({ nativeImportJobActive: () => box.jobActive }))
vi.mock('src/ts/drive/nativeRestoreFlag', () => ({ nativeRestoreJobActive: () => box.restoreActive }))
vi.mock('src/ts/storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('src/ts/storage/store2/sweep/run', () => ({
    runAssetSweep: vi.fn(async (env: AssetSweepEnv) => {
        box.env = env
        return { status: 'skipped' }
    }),
}))
vi.mock('src/ts/globalApi.svelte', () => ({
    getUncleanablesSync: () => [],
    assetsWrittenThisPageCount: () => 0,
    listAssetsWrittenThisPage: () => [],
    holdsOwnTabPresence: () => false,
    isSaveClean: () => true,
    releaseAssetObjectUrl: () => { },
    getSaveMarkCount: () => 0,
}))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => ({}) }))
vi.mock('src/ts/storage/store2/saveLoop', () => ({ isSaveLoopParked: () => false }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/storage/assetDeleteHold', () => ({ holdAssetDeletion: (remove: () => void) => remove() }))

import { runManualCleanUp, resetMaintenanceForTests } from 'src/ts/storage/store2/maintenance'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'

const session = { kind: 'tauri', backend: {}, decision: { row: 5, mode: 'normal' } } as unknown as Store2Session
const store = {} as ByteStore

async function sweepStopReading(): Promise<(() => boolean)> {
    box.env = null
    await runManualCleanUp(
        { progress: () => { }, confirm: async () => false } as unknown as Parameters<typeof runManualCleanUp>[0],
        { session: () => session, store: async () => store },
    )
    if (box.env === null) {
        throw new Error('the sweep was not run')
    }
    return () => box.env!.shouldStop()
}

beforeEach(() => {
    box.jobActive = false
    box.restoreActive = false
    resetMaintenanceForTests()
    resetBusyActionsForTest()
    vi.spyOn(console, 'info').mockImplementation(() => { })
})

describe('the asset sweep and a native import job', () => {
    test('T18: the sweep does not stop on a quiet page and stops the moment the job flag is set, then runs again once it is cleared', async () => {
        const stopped = await sweepStopReading()
        expect(stopped()).toBe(false)
        box.jobActive = true
        expect(stopped()).toBe(true)
        box.jobActive = false
        expect(stopped()).toBe(false)
    })

    test('T24: the sweep stops the moment the native .rtb restore flag is set and runs again once it is cleared', async () => {
        const stopped = await sweepStopReading()
        expect(stopped()).toBe(false)
        box.restoreActive = true
        expect(stopped()).toBe(true)
        box.restoreActive = false
        expect(stopped()).toBe(false)
    })
})
