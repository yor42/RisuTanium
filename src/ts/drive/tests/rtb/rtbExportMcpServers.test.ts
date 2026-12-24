// @vitest-environment node
/**
 * A full `.rtb` export of a profile that holds MCP servers carries the records, and a restore of the exported units brings
 * them back byte-equal (a newer build's record included): the config root carries unknown fields unchanged. Stores come from
 * the real producer (`encodeDatabase`, `rtbFixtures.ts`); the file is written by the real `writeRtb` and read back by the
 * real `readRtbFile`, `planRestore` and `commitRestore`. The asset store and the platform writer are fakes (see
 * `rtbExport.test.ts`).
 *
 * Titles: `guard` passes before and after (the config root carries unknown fields); it pins that the field travels.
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

import { WRITER_SHAPED, WRITER_SHAPED_STDIO, cloned } from 'src/ts/process/mcp/library/tests/mcpServerFixtures'

const encoder = new TextEncoder()

/** A newer build's record, hand-added (no S1 writer produces `v: 2`). */
const NEWER_BUILD_RECORD: Obj = { v: 2, id: 'future-1', name: 'From a newer build', future: { deep: [1, 2] } }

/** A server a Node page signed in to: the binding and its plain refresh slot, as the writer leaves them. */
function signedInRecord(): Obj {
    const record = cloned(WRITER_SHAPED) as unknown as Obj
    record.id = 'signed-in-1'
    record.name = 'Signed in'
    record.oauth = { url: 'https://as.invalid/mcp', clientId: 'client-1', tokenUrl: 'https://as.invalid/token', at: 1 }
    record.secrets = [{ id: 'mcp:signed-in-1:oauth-refresh', name: 'x', key: 'REFRESH-CANARY-2625', slot: 'oauth-refresh', use: 'oauth-refresh' }]
    return record
}

const SERVERS: Obj[] = [cloned(WRITER_SHAPED) as unknown as Obj, cloned(WRITER_SHAPED_STDIO) as unknown as Obj, NEWER_BUILD_RECORD, signedInRecord()]

let world: RtbWorld

beforeAll(async () => {
    const database = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
    database.utilityMcpServers = SERVERS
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

describe('the .rtb export of a profile that holds MCP servers', () => {
    test('T6f guard: the file restores the records byte-equal, a record of a newer build included', async () => {
        const backend = await world.open()
        const built = rtbDeps({ backend, env: world.env, files: {} })
        const result = await runRtbExportGuarded(built.deps, { fileName: 'test.rtb' })
        saved(result)
        const bytes = built.writer.bytes()
        expect((await classifyRtb(rangeSourceOfBytes(bytes))).kind).toBe('ok')
        const files = await readRtbFile(bytes)

        const manifest = rtbManifestOf(files)
        const store2 = manifest.sections.find((row) => row.id === 'store2')
        const request = planRestore({ frames: framesOfRtbFile(files), root: store2?.meta?.root as Ref, omitted: omittedTailsOf(manifest.omitted), target: { legacyKeep: null, req: [] } })
        const restored = await commitRestore(request)
        const database = assembleStore(restored.units, restored.manifestKey) as Obj
        expect(database.utilityMcpServers).toEqual(SERVERS)
        // T9r: the signed-in record's binding and plain refresh slot come back byte-equal.
        expect((database.utilityMcpServers as Obj[]).find((record) => record.id === 'signed-in-1')).toEqual(signedInRecord())
        expect(database).toEqual(assembleStore(world.store, world.manifestKey))
    })
})