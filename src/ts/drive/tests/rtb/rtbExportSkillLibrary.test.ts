// @vitest-environment node
/**
 * #1267 S3a: a `.rtb` library export of a profile that holds a skill library carries the library's archives byte for byte
 * (readable entries and an entry this build cannot read alike), leaves an unreferenced `sk-` file out, and a restore of the
 * exported units brings back the records and the limits. Stores come from the real producer (`encodeDatabase`,
 * `rtbFixtures.ts`); the file is written by the real `writeRtb` and read back by the real `readRtbFile`, `planRestore` and
 * `commitRestore`. The asset store and the platform writer are fakes (see `rtbExport.test.ts`).
 *
 * Titles: `reproducer` fails when the config asset list does not name the library files; `guard` passes before and after.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { remove } from '@tauri-apps/plugin-fs'
import { assetEntryName } from 'src/ts/drive/rtb/assetName'
import { classifyRtb } from 'src/ts/drive/rtb/rtbClassify'
import { runRtbExportGuarded, type RtbExportResult } from 'src/ts/drive/rtbExport'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { resetPageStorageModeForTests } from 'src/ts/storage/pageStorageMode'
import { omittedTailsOf, planRestore } from 'src/ts/storage/store2/rtb/restoreBuild'
import type { Ref } from 'src/ts/storage/store2/format'
import { rangeSourceOfBytes } from './sparseSource'
import { buildSmall, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'
import { assembleStore, commitRestore, framesOfRtbFile, readRtbFile, rtbDeps as baseRtbDeps, rtbManifestOf, rtbWorld, type RtbDepsOptions, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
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
const pageBox = vi.hoisted(() => ({ db: { modules: [] } as Record<string, unknown> }))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => pageBox.db, appVer: '0.0.0-test' }))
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
vi.mock('src/ts/process/memory/chroMemory/vectorPersist', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/process/memory/chroMemory/vectorPersist')>()
    return { ...actual, holdVectorPersist: async () => () => { } }
})

let vectorStore: MemoryByteStore = createMemoryByteStore()

function rtbDeps(options: RtbDepsOptions): ReturnType<typeof baseRtbDeps> {
    const built = baseRtbDeps(options)
    const backends = built.deps.sideBackends
    built.deps.sideBackends = { ...backends, vectors: backends.vectors ?? (async () => vectorStore) }
    return built
}

const encoder = new TextEncoder()

const HEX_ONE = 'c1'.repeat(32)
const HEX_HIDDEN = 'c2'.repeat(32)
const HEX_UNREF = 'c3'.repeat(32)
const ARCHIVE_ONE = `assets/sk-${HEX_ONE}.risuskill`
const ARCHIVE_HIDDEN = `assets/sk-${HEX_HIDDEN}.risuskill`
const ARCHIVE_UNREF = `assets/sk-${HEX_UNREF}.risuskill`

const FILES = {
    [ARCHIVE_ONE]: encoder.encode('skill-archive-one'),
    [ARCHIVE_HIDDEN]: encoder.encode('skill-archive-hidden'),
    [ARCHIVE_UNREF]: encoder.encode('unreferenced-skill-archive'),
}

const LIBRARY: Obj[] = [
    { v: 1, id: 'skill-one', kind: 'skill', name: 'Skill one', asset: ARCHIVE_ONE, bytes: 17 },
    { v: 99, future: { deep: [{ archive: ARCHIVE_HIDDEN }] } },
]
const LIMITS: Obj = { fileBytes: 2048, entryFiles: 0, future: { n: [1, 2] } }

let world: RtbWorld

beforeAll(async () => {
    const database = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
    database.utilityLibrary = LIBRARY
    database.utilityLibraryLimits = LIMITS
    world = await rtbWorld({ layout: 1, database })
})

beforeEach(() => {
    vectorStore = createMemoryByteStore()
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

function saved(result: RtbExportResult) {
    if (result.status !== 'ended' || result.outcome.status !== 'saved' || result.report === null) {
        throw new Error(`the export did not save: ${JSON.stringify(result.status === 'ended' ? result.outcome.status : result.reason)}`)
    }
    return result.report
}

describe('the .rtb export of a profile that holds a skill library', () => {
    test('T10 reproducer: the file carries both archives byte for byte and not the unreferenced one; a restore returns records and limits', async () => {
        const backend = await world.open()
        const built = rtbDeps({ backend, env: world.env, files: FILES })
        const result = await runRtbExportGuarded(built.deps, { fileName: 'test.rtb' })
        const report = saved(result)
        const bytes = built.writer.bytes()
        expect((await classifyRtb(rangeSourceOfBytes(bytes))).kind).toBe('ok')
        const files = await readRtbFile(bytes)

        expect(files.get(assetEntryName(`sk-${HEX_ONE}.risuskill`))).toEqual(FILES[ARCHIVE_ONE])
        expect(files.get(assetEntryName(`sk-${HEX_HIDDEN}.risuskill`))).toEqual(FILES[ARCHIVE_HIDDEN])
        expect(files.has(assetEntryName(`sk-${HEX_UNREF}.risuskill`))).toBe(false)
        expect(report.counts.assets).toBe(2)

        const manifest = rtbManifestOf(files)
        const store2 = manifest.sections.find((row) => row.id === 'store2')
        const request = planRestore({ frames: framesOfRtbFile(files), root: store2?.meta?.root as Ref, omitted: omittedTailsOf(manifest.omitted), target: { legacyKeep: null, req: [] } })
        const restored = await commitRestore(request)
        const database = assembleStore(restored.units, restored.manifestKey) as Obj
        expect(database.utilityLibrary).toEqual(LIBRARY)
        expect(database.utilityLibraryLimits).toEqual(LIMITS)
        expect(database).toEqual(assembleStore(world.store, world.manifestKey))
    })
})

