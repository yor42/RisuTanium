// @vitest-environment node
/**
 * A full `.rtb` carries the fork-only `rapidCbsEngine` and `pluginSlowNotice` switches and the upstream `useLegacyCBS` switch. Stores come from the real producer, the file is written by
 * the real `writeRtb` through `runRtbExportGuarded`, and read back by the real `planRestore` and `commitRestore`, as in
 * `rtbExport.test.ts` (same stand-ins for the platform, the stores and the alert module). Compatibility guard: it passes before and
 * after the field exists, because the store keeps every unlisted config field. A pass says nothing about a native writer.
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
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertNormal: vi.fn(), alertNormalWait: vi.fn(), alertClear: vi.fn(), alertWait: vi.fn() }))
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

let world: RtbWorld

beforeAll(async () => {
    const database = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
    database.rapidCbsEngine = true
    database.useExperimental = true
    database.useLegacyCBS = true
    database.pluginSlowNotice = true
    world = await rtbWorld({ layout: 1, database })
})

beforeEach(() => {
    resetBusyActionsForTest()
    resetPageStorageModeForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'info').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.mocked(remove).mockClear()
})

describe('the full .rtb keeps the RapidCBS switch on', () => {
    test('a full .rtb keeps the RapidCBS switch on', async () => {
        expect((assembleStore(world.store, world.manifestKey) as Obj).rapidCbsEngine).toBe(true)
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
        expect(database.rapidCbsEngine).toBe(true)
        expect(database.useExperimental).toBe(true)
        expect(database.useLegacyCBS).toBe(true)
        expect(database.pluginSlowNotice).toBe(true)
    })
})
