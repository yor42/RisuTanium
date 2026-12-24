// @vitest-environment node
/**
 * E2-T7: a full `.rtb` of a database from before the built-in Iris (Iris on, no assistant record, no bundled preset) is written by
 * the real `writeRtb` through `runRtbExportGuarded`, read back by the real `planRestore` and `commitRestore`, and the boot step
 * `builtinIrisAtBoot` then runs over the restored database: it adds the bundled preset and the record with the app-data switch off
 * (DESIGN section 18). The stand-ins are those of `rtbPersonaRoundTrip.test.ts`; the page's stores and the page-only modules the
 * boot step imports are mocked. A pass says nothing about a native writer.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { remove } from '@tauri-apps/plugin-fs'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { resetPageStorageModeForTests } from 'src/ts/storage/pageStorageMode'
import { omittedTailsOf, planRestore } from 'src/ts/storage/store2/rtb/restoreBuild'
import type { Ref } from 'src/ts/storage/store2/format'
import { runRtbExportGuarded } from 'src/ts/drive/rtbExport'
import { buildSmall, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'
import {
    assembleStore, commitRestore, framesOfRtbFile, readRtbFile, rtbDeps as baseRtbDeps, rtbManifestOf, rtbWorld, type RtbWorld,
} from 'src/ts/storage/tests/store2/rtbFixtures'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))

const spies = vi.hoisted(() => ({ notice: vi.fn(), bootWrite: vi.fn() }))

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
    alertError: vi.fn(), alertNormal: vi.fn(), alertNormalWait: vi.fn(), alertClear: vi.fn(), alertWait: vi.fn(), alertToast: vi.fn(), alertConfirm: vi.fn(async () => true),
}))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: spies.notice }))
vi.mock('src/ts/bootWindow', () => ({ markBootWrite: spies.bootWrite }))
vi.mock('src/ts/process/utility/utilityAvailable', () => ({ utilityAvailable: () => true }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { alertStore: writable({ type: 'none', msg: '' }), DBState: { db: {} } }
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

let world: RtbWorld

beforeAll(async () => {
    const database = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
    database.irisEnabled = true
    database.subModel = 'sub-model'
    database.seperateModels = {}
    world = await rtbWorld({ layout: 1, database })
})

beforeEach(() => {
    resetBusyActionsForTest()
    resetPageStorageModeForTests()
    spies.notice.mockReset()
    spies.bootWrite.mockReset()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'info').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.mocked(remove).mockClear()
})

describe('E2-T7: a pre-built-in `.rtb` with Iris on re-seeds at the reload boot', () => {
    test('the restored database has no record and no bundled preset; the boot step adds the preset then the record with reads off', async () => {
        const source = assembleStore(world.store, world.manifestKey) as Obj
        expect(source.irisEnabled).toBe(true)
        expect(source.utilityAssistants).toBeUndefined()

        const backend = await world.open()
        const vectors = createMemoryByteStore()
        const built = baseRtbDeps({ backend, env: world.env, files: {}, iris: {} })
        built.deps.sideBackends = { ...built.deps.sideBackends, vectors: built.deps.sideBackends.vectors ?? (async () => vectors) }
        const result = await runRtbExportGuarded(built.deps, { fileName: 'test.rtb' })
        expect(result.status === 'ended' && result.outcome.status).toBe('saved')
        const files = await readRtbFile(built.writer.bytes())
        const manifest = rtbManifestOf(files)
        const store2 = manifest.sections.find((row) => row.id === 'store2')
        const request = planRestore({ frames: framesOfRtbFile(files), root: store2?.meta?.root as Ref, omitted: omittedTailsOf(manifest.omitted), target: { legacyKeep: null, req: [] } })
        const restored = await commitRestore(request)
        const database = assembleStore(restored.units, restored.manifestKey) as Obj
        expect(database.irisEnabled).toBe(true)
        expect(database.utilityAssistants).toBeUndefined()

        const stores = await import('src/ts/stores.svelte')
        ;(stores.DBState as { db: unknown }).db = database
        const { builtinIrisAtBoot } = await import('src/ts/process/utility/assistants/builtinIrisReconcile')
        builtinIrisAtBoot()

        const presets = database.taskPresets as Obj[]
        expect(presets.map((preset) => preset.id)).toEqual(['6a2d4e81-3b5c-4f97-a0d8-1c2e3f4a5b6d'])
        expect(presets[0].model).toBe('sub-model')
        expect(database.utilityAssistants).toEqual([{ v: 1, id: '0f3c9a52-7d1e-4b8a-9c21-5e6f4a7b8c90', presetId: '6a2d4e81-3b5c-4f97-a0d8-1c2e3f4a5b6d', name: 'Iris', readsAppData: false }])
        expect(spies.bootWrite).toHaveBeenCalledTimes(1)
        expect(spies.notice).toHaveBeenCalledTimes(1)
    })

    test('G4 a full `.rtb` carries the reads epoch and an unknown key of an assistant record inside the record, unchanged (compatibility guard)', async () => {
        const records = [
            { v: 1, id: '0f3c9a52-7d1e-4b8a-9c21-5e6f4a7b8c90', presetId: '6a2d4e81-3b5c-4f97-a0d8-1c2e3f4a5b6d', name: 'Iris', readsAppData: true, readsEpoch: '5b0c7d1e-2f3a-4b5c-8d9e-0a1b2c3d4e5f', futureKey: { n: [1] } },
            { v: 1, id: 'second', presetId: 'p-2', readsAppData: false, readsEpoch: '' },
        ]
        const database = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
        database.irisEnabled = true
        database.utilityAssistants = records
        const own = await rtbWorld({ layout: 1, database })
        const backend = await own.open()
        const vectors = createMemoryByteStore()
        const built = baseRtbDeps({ backend, env: own.env, files: {}, iris: {} })
        built.deps.sideBackends = { ...built.deps.sideBackends, vectors: built.deps.sideBackends.vectors ?? (async () => vectors) }
        const result = await runRtbExportGuarded(built.deps, { fileName: 'test.rtb' })
        expect(result.status === 'ended' && result.outcome.status).toBe('saved')
        const files = await readRtbFile(built.writer.bytes())
        const manifest = rtbManifestOf(files)
        const store2 = manifest.sections.find((row) => row.id === 'store2')
        const request = planRestore({ frames: framesOfRtbFile(files), root: store2?.meta?.root as Ref, omitted: omittedTailsOf(manifest.omitted), target: { legacyKeep: null, req: [] } })
        const restored = await commitRestore(request)
        const back = assembleStore(restored.units, restored.manifestKey) as Obj
        expect(back.utilityAssistants).toEqual(records)
    })
})
