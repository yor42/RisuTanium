// @vitest-environment node
/**
 * The `.rtb` export gate of the native `.bin` export (#1131, MC-7744): while a native export job may still write
 * (the job flag is set, including a job a previous page left), every `.rtb` export is refused before any confirm, dialog or
 * writer open. Compatibility guards of a new contract (no pre-fix base exists); each turns red on the scratch mutant that
 * drops the check from `refusalOf` in `rtbExport.ts`; the settings-only test turns red on the mutant that drops the check
 * from `startSettingsRtbExport` in `rtbExportEntry.ts`.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import { alertError } from 'src/ts/alert'
import { resetTaskHostForTests } from 'src/ts/alertTask.svelte'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { resetPageStorageModeForTests } from 'src/ts/storage/pageStorageMode'
import { buildSmall, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'
import { rtbDeps, rtbWorld, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { rtbExportRefusal, runRtbExportGuarded } from 'src/ts/drive/rtbExport'
import { rtbRefusalText, startRtbExport, startSettingsRtbExport, type RtbEntryDeps } from 'src/ts/drive/rtbExportEntry'
import { setNativeExportJob } from 'src/ts/drive/nativeExportFlag'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))

vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
vi.mock('src/ts/globalApi.svelte', () => {
    class TauriWriter {
        touchedFile = true
        constructor(public path: string) { }
        async write(): Promise<void> { }
        async close(): Promise<void> { }
    }
    return { LocalWriter: class { }, TauriWriter, isSaveClean: () => true, moduleCommitVerdict: () => 'saved' as const }
})
vi.mock('src/ts/alert', () => ({
    alertError: vi.fn(), alertNormal: vi.fn(), alertNormalWait: vi.fn(), alertClear: vi.fn(), alertWait: vi.fn(), alertConfirm: vi.fn(async () => true),
}))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { alertStore: writable({ type: 'none', msg: '' }) }
})
vi.mock('@tauri-apps/plugin-fs', () => ({ remove: vi.fn(async () => { }), writeFile: vi.fn(async () => { }), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined), convertFileSrc: (path: string) => path }))
vi.mock('src/ts/drive/exportModules', () => ({ ExportModuleUnreadableError: class extends Error { } }))
vi.mock('src/ts/drive/storeRestore', () => ({ saveFirst: vi.fn(async () => { }), SAVE_FIRST_BOUND_MS: 10_000 }))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => ({ modules: [] }), appVer: '0.0.0-test' }))
vi.mock('src/ts/process/files/inlayStore', () => ({
    fieldsOf: () => ({}),
    inlayBodyOf: async () => null,
    legacyInlayStore: { keys: async () => [], getItem: async () => null },
    listAppInlayKeys: async () => ({ ids: [], keys: new Set<string>() }),
    readAppInlayRecord: async () => null,
    withInlayLock: <T>(_id: string, work: () => Promise<T>) => work(),
}))
vi.mock('src/ts/storage/store/appStore', () => ({
    getAppStore: async () => { throw new Error('the page store is not part of this test') },
    getAppStoreKind: async () => 'tauri',
    pageStoreIsOpfsTransitional: async () => false,
}))

describe('a native export job that may still write refuses every .rtb export (MC-7744)', () => {
    let world: RtbWorld

    beforeAll(async () => {
        world = await rtbWorld({ layout: 1, database: JSON.parse(JSON.stringify(buildSmall(2))) as Obj })
    })

    beforeEach(() => {
        resetBusyActionsForTest()
        resetPageStorageModeForTests()
        resetTaskHostForTests()
        vi.spyOn(console, 'error').mockImplementation(() => { })
        vi.spyOn(console, 'warn').mockImplementation(() => { })
        vi.spyOn(console, 'info').mockImplementation(() => { })
    })

    afterEach(() => {
        setNativeExportJob(false)
        resetTaskHostForTests()
        vi.restoreAllMocks()
    })

    test('the refusal check answers export-running first, and clears with the flag', async () => {
        const { deps } = rtbDeps({ backend: await world.open(), env: world.env })
        expect(await rtbExportRefusal(deps)).toBeNull()
        setNativeExportJob(true)
        expect(await rtbExportRefusal(deps)).toBe('export-running')
        setNativeExportJob(false)
        expect(await rtbExportRefusal(deps)).toBeNull()
    })

    test('the guarded run is refused before the writer opens: nothing is opened, written or closed', async () => {
        const { deps, writer } = rtbDeps({ backend: await world.open(), env: world.env })
        const open = vi.spyOn(deps, 'openWriter')
        setNativeExportJob(true)
        expect(await runRtbExportGuarded(deps, { fileName: 'test.rtb' })).toEqual({ status: 'refused', reason: 'export-running' })
        expect(open).not.toHaveBeenCalled()
        expect(writer.writes).toBe(0)
        expect(writer.closes).toBe(0)
    })

    test('the entry shows the still-running line once and asks and runs nothing', async () => {
        const calls = {
            confirm: vi.fn(async (_msg: string) => true),
            run: vi.fn(),
            error: vi.fn(),
            normal: vi.fn(),
            clear: vi.fn(),
        }
        const { deps } = rtbDeps({ backend: await world.open(), env: world.env })
        const entry: RtbEntryDeps = { ...calls, refusal: () => rtbExportRefusal(deps), isTauri: false }
        setNativeExportJob(true)
        expect(await startRtbExport(entry)).toBeNull()
        expect(calls.error).toHaveBeenCalledTimes(1)
        expect(calls.error).toHaveBeenCalledWith(language.exportStillRunning)
        expect(rtbRefusalText('export-running')).toBe(language.exportStillRunning)
        expect(calls.confirm).not.toHaveBeenCalled()
        expect(calls.run).not.toHaveBeenCalled()
    })

    test('the settings-only entry shows the still-running line once and runs nothing; with the flag clear it runs, and a refusal leaves no start in flight', async () => {
        const run = vi.fn(async () => ({ status: 'ended' as const, outcome: { status: 'declined' as const, cause: 'save-dialog-cancelled' as const }, report: null }))
        vi.mocked(alertError).mockClear()
        setNativeExportJob(true)
        expect(await startSettingsRtbExport({ run, isTauri: false })).toBeNull()
        expect(alertError).toHaveBeenCalledTimes(1)
        expect(alertError).toHaveBeenCalledWith(language.exportStillRunning)
        expect(run).not.toHaveBeenCalled()
        setNativeExportJob(false)
        expect(await startSettingsRtbExport({ run, isTauri: false })).not.toBeNull()
        expect(run).toHaveBeenCalledTimes(1)
    })
})
