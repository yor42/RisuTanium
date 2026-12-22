// @vitest-environment node
/**
 * #2646 E7: the record of removed Iris history imports and the imported conversations travel in a full `.rtb` together.
 * The `.rtb` is written by the real `writeRtb` through `runRtbExportGuarded` and read back by the real `planRestore` and
 * `commitRestore` (stand-ins as in `rtbBuiltinIrisRestore.test.ts`; a pass says nothing about a native writer).
 *
 * T6c, compatibility guard (passes before and after: the config root is generic): the map and an imported conversation both
 * come back from a full backup. T26, compatibility guard (passes once the pass exists): a backup written over a profile with
 * no imports, a pass that imports the buckets, then the restore replaces the page's database with the backup's; the next pass
 * gives exactly one conversation per bucket key, with no duplicate. The Iris store is an in-memory stand-in for localforage.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { remove } from '@tauri-apps/plugin-fs'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { resetPageStorageModeForTests } from 'src/ts/storage/pageStorageMode'
import { omittedTailsOf, planRestore } from 'src/ts/storage/store2/rtb/restoreBuild'
import type { Ref } from 'src/ts/storage/store2/format'
import { runRtbExportGuarded } from 'src/ts/drive/rtbExport'
import { buildSmall, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'
import { conversation, turn } from 'src/ts/storage/tests/store2/conversationFixtures'
import {
    assembleStore, commitRestore, framesOfRtbFile, readRtbFile, rtbDeps as baseRtbDeps, rtbManifestOf, rtbWorld, type RtbWorld,
} from 'src/ts/storage/tests/store2/rtbFixtures'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { BUILTIN_IRIS_ID } from 'src/ts/process/utility/assistants/builtinIris'
import { readableConversations, resetConversationWriter, setConversationHooks } from 'src/ts/process/utility/conversations/conversationStore'
import { IRIS_GENERAL_KEY, saveIrisLines } from 'src/ts/iris/irisDialogue'
import { irisImportAtBoot, setIrisImportSwitchForTests } from 'src/ts/iris/irisImport'
import { DBState } from 'src/ts/stores.svelte'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))

const forage = vi.hoisted(() => ({ values: new Map<string, unknown>() }))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: async (key: string) => forage.values.has(key) ? structuredClone(forage.values.get(key)) : null,
            setItem: async (key: string, value: unknown) => { forage.values.set(key, structuredClone(value)) },
            removeItem: async (key: string) => { forage.values.delete(key) },
            keys: async () => [...forage.values.keys()],
            clear: async () => { forage.values.clear() },
        }),
    },
}))

vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
vi.mock('src/ts/globalApi.svelte', () => {
    class TauriWriter {
        touchedFile = true
        constructor(public path: string) { }
        async write(): Promise<void> { }
        async close(): Promise<void> { }
    }
    return { LocalWriter: class { }, TauriWriter, isSaveClean: () => true, moduleCommitVerdict: () => 'saved' as const, requestSaveNow: vi.fn() }
})
vi.mock('src/ts/alert', () => ({
    alertError: vi.fn(), alertNormal: vi.fn(), alertNormalWait: vi.fn(), alertClear: vi.fn(), alertWait: vi.fn(), alertToast: vi.fn(), alertConfirm: vi.fn(async () => true),
}))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: vi.fn() }))
vi.mock('src/ts/bootWindow', () => ({ markBootWrite: vi.fn() }))
vi.mock('src/ts/process/utility/utilityAvailable', () => ({ utilityAvailable: () => true }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/storage/store2/saveLoop', () => ({ isSaveLoopStopped: () => false, isSaveLoopParked: () => false }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { alertStore: writable({ type: 'none', msg: '' }), DBState: { db: {} }, selIdState: { selId: -1 } }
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

const BUILTIN_RECORD = { v: 1, id: BUILTIN_IRIS_ID, presetId: 'preset-1', name: 'Iris' }
const TURNS = [turn('t1', 'user', 'hello'), turn('t2', 'assistant', 'hi')]
const MAP = { 'dialogue:gone': { at: 9, future: ['kept'] } }

/** The database of a profile that holds the built-in and, when asked, an imported conversation and the map. */
function profile(extra: Obj): Obj {
    const database = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
    database.archiveCharacters = false
    database.utilityAssistants = [BUILTIN_RECORD]
    return Object.assign(database, extra)
}

/** A full `.rtb` of `database`, restored by the real planner and committer, and the database read back from it. */
async function roundTrip(database: Obj): Promise<Obj> {
    const world: RtbWorld = await rtbWorld({ layout: 1, database })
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
    return assembleStore(restored.units, restored.manifestKey) as Obj
}

beforeAll(() => {
    setConversationHooks({ requestSaveNow: () => { }, fetchLogRedactor: () => (_field, text) => text })
})

beforeEach(() => {
    resetBusyActionsForTest()
    resetPageStorageModeForTests()
    resetConversationWriter()
    forage.values.clear()
    setIrisImportSwitchForTests(true)
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'info').mockImplementation(() => { })
})

afterEach(() => {
    setIrisImportSwitchForTests(null)
    resetConversationWriter()
    vi.restoreAllMocks()
    vi.mocked(remove).mockClear()
})

describe('T6c: a full .rtb carries the removed-import record with the imported conversation', () => {
    test('guard: the map and the conversation with its importedFrom both come back from the restore', async () => {
        const imported = conversation('imp-1', TURNS, { mode: 'hybrid', assistantId: BUILTIN_IRIS_ID, importedFrom: 'current_dialogue' })
        const restored = await roundTrip(profile({ irisHistoryImports: MAP, utilityConversations: [imported] }))

        expect(restored.irisHistoryImports).toEqual(MAP)
        const conversations = restored.utilityConversations as Array<{ id: string, record: Obj }>
        expect(conversations.map((item) => item.id)).toEqual(['imp-1'])
        expect(conversations[0].record.importedFrom).toBe('current_dialogue')
    })
})

describe('T26: a restore over a page that imported gives one conversation per bucket key', () => {
    test('guard: backup with no imports, a pass imports, the restore replaces the database, the next pass imports each key once', async () => {
        const backup = await roundTrip(profile({}))
        expect(Object.hasOwn(backup, 'irisHistoryImports')).toBe(false)
        expect(backup.utilityConversations ?? []).toEqual([])

        await saveIrisLines(IRIS_GENERAL_KEY, [{ speaker: 'You', text: 'general question' }, { speaker: 'Iris', text: 'general answer' }])
        await saveIrisLines('dialogue:abc', [{ speaker: 'You', text: 'entry question' }, { speaker: 'Iris', text: 'entry answer' }])

        // The page that imported before the restore.
        DBState.db = profile({}) as never
        resetConversationWriter()
        expect(await irisImportAtBoot()).toMatchObject({ kind: 'done', imported: 2 })
        expect(readableConversations()).toHaveLength(2)

        // The restore replaces the whole database with the backup's: the list and the map both come from the backup.
        DBState.db = backup as never
        resetConversationWriter()
        expect(readableConversations()).toHaveLength(0)
        expect(await irisImportAtBoot()).toMatchObject({ kind: 'done', imported: 2 })

        const keys = readableConversations().map((item) => item.record.importedFrom).sort()
        expect(keys).toEqual(['current_dialogue', 'dialogue:abc'])
        expect(await irisImportAtBoot()).toMatchObject({ kind: 'done', imported: 0 })
        expect(readableConversations()).toHaveLength(2)
    })
})
