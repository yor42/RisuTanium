// @vitest-environment node
/**
 * The `.rtb` export core (CHORE-128 S8), through `runRtbExportGuarded`: it holds the refusals, the real busy
 * registry and the real S7 shell, so nothing here registers busy itself. Stores come from the real producer
 * (`encodeDatabase`, `rtbFixtures.ts`), the file is written by the real `writeRtb` and read back by the real
 * `classifyRtb`, `readEntry`, `decodeBlock`, `planRestore` and `commitRestore`. Platform writers and the asset and
 * inlay stores are fakes: a fake writer says nothing about a native one (the device rows cover that).
 *
 * Labels: every test is a compatibility guard of a new contract (no pre-fix base exists); each turns red on a named
 * scratch mutant, not on a pre-fix run.
 */
import { randomBytes } from 'node:crypto'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { remove } from '@tauri-apps/plugin-fs'
import { ExportCancelToken } from 'src/ts/exportCancel'
import { nobleAead, type AeadBackend } from 'src/ts/drive/rtb/sealed/aead'
import { isBusy, resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { resetPageStorageModeForTests } from 'src/ts/storage/pageStorageMode'
import { exportClosure, ExportClosureError } from 'src/ts/storage/store2/rtb/exportClosure'
import { omittedTailsOf, planRestore } from 'src/ts/storage/store2/rtb/restoreBuild'
import { UNIT_TYPE, type Ref } from 'src/ts/storage/store2/format'
import { TauriWriter } from 'src/ts/globalApi.svelte'
import { ExportAssetReader } from 'src/ts/drive/assetBatchPipeline'
import type { ExportableInlay } from 'src/ts/drive/inlayBackupExport'
import { assetEntryName } from 'src/ts/drive/rtb/assetName'
import { inlayEntryNames, decodeInlayMeta } from 'src/ts/drive/rtb/inlayEntries'
import { classifyRtb } from 'src/ts/drive/rtb/rtbClassify'
import { decodeSideLines } from 'src/ts/drive/rtb/sideLines'
import { RTB_SIDE_TAGS } from 'src/ts/drive/rtb/sideTags'
import { alertWait } from 'src/ts/alert'
import { language } from 'src/lang'
import { endOfExport } from 'src/ts/drive/operationEnd'
import { liveRtbExportConversations } from 'src/ts/drive/exportConversations'
import { rtbSavedNotice } from 'src/ts/drive/rtbExportEntry'
import { liveRtbExportDeps, rtbExportRefusal, runRtbExportGuarded, type RtbExportDeps, type RtbExportProgress, type RtbExportResult } from 'src/ts/drive/rtbExport'
import { rangeSourceOfBytes } from './sparseSource'
import { buildSmall, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'
import {
    assembleStore, commitRestore, conversationUnitsOf, CURRENT_AT, damagedFrame, FakeLocalWriter, framesOfRtbFile, moveCurrent, readRtbFile, rtbDeps as baseRtbDeps,
    RTB_TEST_CLOCK, rtbManifestOf, rtbWorld, type RtbDepsOptions, type RtbWorld,
} from 'src/ts/storage/tests/store2/rtbFixtures'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { createBlockDeflater, liveBlockDeflater, type BlockDeflaterHandle } from 'src/ts/drive/rtbBlockClient'
import { installFakeBlockWorker, type FakeBlockController, type FakeBlockOptions } from 'src/ts/drive/tests/fakeBlockWorker'
import { referenceOpen, sequenceRandom, VECTOR_INPUT } from './sealed/sealedReference'
import { bytesSource, parseZip } from './zipTestParser'
import { MANIFEST_ENTRY } from 'src/ts/drive/rtb/entryNames'
// Every `deflateSync` is recorded with whether it ran on the calling thread and whether the export was cancelled by then.
const deflateProbe = vi.hoisted(() => ({
    inWorker: (): boolean => false,
    cancelled: (): boolean => false,
    calls: [] as { size: number, inWorker: boolean, cancelled: boolean }[],
    // Every streaming `Deflate.push`, with whether it ran on the calling thread.
    pushes: [] as { size: number, inWorker: boolean }[],
}))
vi.mock('fflate', async (importOriginal) => {
    const actual = await importOriginal<typeof import('fflate')>()
    class CountingDeflate extends actual.Deflate {
        push(chunk: Uint8Array, final?: boolean): void {
            deflateProbe.pushes.push({ size: chunk.length, inWorker: deflateProbe.inWorker() })
            super.push(chunk, final)
        }
    }
    return {
        ...actual,
        Deflate: CountingDeflate,
        deflateSync: (data: Uint8Array, options?: Parameters<typeof actual.deflateSync>[1]) => {
            deflateProbe.calls.push({ size: data.length, inWorker: deflateProbe.inWorker(), cancelled: deflateProbe.cancelled() })
            return actual.deflateSync(data, options)
        },
    }
})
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

// The vector-persist hold is the only part of the cache engine the export touches; the spy records the order of its
// grant and release against the export's other effects, and everything else of the module stays real.
const holdLog = vi.hoisted(() => ({ events: [] as string[], holds: 0, releases: 0, reject: false }))
vi.mock('src/ts/process/memory/chroMemory/vectorPersist', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/process/memory/chroMemory/vectorPersist')>()
    return {
        ...actual,
        holdVectorPersist: async () => {
            if (holdLog.reject) {
                throw new Error('the hold could not be taken')
            }
            holdLog.holds++
            holdLog.events.push('hold')
            return () => {
                holdLog.releases++
                holdLog.events.push('release')
            }
        },
    }
})

/** The byte store the export reads the vector folders from; the page store of these tests is unavailable. */
let vectorStore: MemoryByteStore = createMemoryByteStore()

/** `rtbDeps` with an in-memory vector store, which a test's own `over.sideBackends` keeps unless it names one. */
function rtbDeps(options: RtbDepsOptions): ReturnType<typeof baseRtbDeps> {
    const built = baseRtbDeps(options)
    const backends = built.deps.sideBackends
    built.deps.sideBackends = { ...backends, vectors: backends.vectors ?? (async () => vectorStore) }
    return built
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const HEX_A = 'a1'.repeat(32)
const HEX_UNREF = 'b2'.repeat(32)
const HEX_PACK = 'ab'.repeat(32)
const ASSET_A = `assets/${HEX_A}.png`
const ASSET_UNREF = `assets/${HEX_UNREF}.png`
const ARCHIVE = `assets/tp-${HEX_PACK}.risutheme`
const INLAY_APP = '0123abcd-0123-4123-a123-0123456789ab'
const INLAY_OLD = '0123abcd-0123-4123-a123-0123456789cd'
const INLAY_UNREF = '0123abcd-0123-4123-a123-0123456789ef'

const FILES = {
    [ASSET_A]: encoder.encode('asset-a-bytes'),
    [ASSET_UNREF]: encoder.encode('unreferenced-asset'),
    [ARCHIVE]: encoder.encode('theme-pack-archive'),
}

function inlayOf(text: string, over: Partial<ExportableInlay> = {}): ExportableInlay {
    const bytes = encoder.encode(text)
    let position = 0
    return {
        repr: 'blob', mime: 'image/png', fields: { name: `${text}.png` }, len: bytes.length,
        source: {
            take: async (count: number) => {
                const part = bytes.subarray(position, position + count)
                position += count
                return part
            },
            close: async () => { },
        },
        ...over,
    }
}

const themeRecord: Obj = {
    v: 1, id: 'pack-1', packId: 'origin-navy', name: 'Origin Navy', version: '1.0.0', license: 'MIT', attribution: 'A. Author',
    modes: ['light', 'dark'], fonts: [{ file: 'fonts/a.woff2', license: 'OFL-1.1' }], archive: ARCHIVE, bytes: 4096, installedAt: 1_700_000_000_000,
}

function profile(extra: (db: Obj) => void = () => { }): Obj {
    const db = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
    const character = (db.characters as Obj[])[0]
    character.additionalAssets = [['extra', ASSET_A, 'png']]
    const chat = (character.chats as Obj[])[0]
    ;(chat.message as Obj[]).push({ role: 'char', data: `see {{inlay::${INLAY_APP}}} and {{inlay::${INLAY_OLD}}}`, time: 1 })
    db.themePacks = [themeRecord]
    db.activeThemePack = 'pack-1'
    db.taskPresets = [{ name: 'tp1', x: 1 }, { name: 'tp2', y: 2 }]
    extra(db)
    return db
}

let world: RtbWorld
let edited: RtbWorld

beforeAll(async () => {
    world = await rtbWorld({ layout: 1, database: profile() })
    edited = await rtbWorld({ layout: 1, seed: 9, database: profile((db) => { (db.characters as Obj[])[0].name = 'edited name' }) })
})

beforeEach(() => {
    vectorStore = createMemoryByteStore()
    holdLog.events.length = 0
    holdLog.holds = 0
    holdLog.releases = 0
    holdLog.reject = false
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

const inlays = () => ({ appInlays: { [INLAY_APP]: inlayOf('inlay-app'), [INLAY_UNREF]: inlayOf('unref') }, oldInlays: { [INLAY_OLD]: inlayOf('inlay-old', { mime: 'image/webp' }) } })

async function exportFrom(source: RtbWorld, extra: Partial<Parameters<typeof rtbDeps>[0]> = {}, replace?: ReadonlyMap<string, Uint8Array | null>) {
    const backend = await source.open(replace)
    const built = rtbDeps({ backend, env: source.env, files: FILES, iris: { a: { x: 1 }, b: 'two' }, ...inlays(), ...extra })
    const result = await runRtbExportGuarded(built.deps, { fileName: 'test.rtb' })
    return { ...built, backend, result }
}

function saved(result: RtbExportResult) {
    if (result.status !== 'ended' || result.outcome.status !== 'saved' || result.report === null) {
        throw new Error(`the export did not save: ${JSON.stringify(result.status === 'ended' ? result.outcome.status : result.reason)}`)
    }
    return { outcome: result.outcome, report: result.report }
}

describe('the round trip (T-S8-1)', () => {
    test('the file classifies ok and everything the export carried reads back equal', async () => {
        const { result, writer, backend } = await exportFrom(world)
        const { outcome, report } = saved(result)
        const bytes = writer.bytes()
        expect((await classifyRtb(rangeSourceOfBytes(bytes))).kind).toBe('ok')
        const files = await readRtbFile(bytes)
        const manifest = rtbManifestOf(files)

        // Referenced assets (the pack archive included) are byte-equal; the unreferenced one is absent.
        expect(files.get(assetEntryName(`${HEX_A}.png`))).toEqual(FILES[ASSET_A])
        expect(files.get(assetEntryName(`tp-${HEX_PACK}.risutheme`))).toEqual(FILES[ARCHIVE])
        expect(files.has(assetEntryName(`${HEX_UNREF}.png`))).toBe(false)

        // Inlays of both stores, referenced ones only, with their meta.
        for (const [id, text, mime] of [[INLAY_APP, 'inlay-app', 'image/png'], [INLAY_OLD, 'inlay-old', 'image/webp']] as const) {
            const names = inlayEntryNames(id)
            expect(decoder.decode(files.get(names.bodyName))).toBe(text)
            const meta = decodeInlayMeta(files.get(names.metaName) ?? new Uint8Array(0), text.length)
            expect(meta.kind === 'ok' && meta.meta.mime).toBe(mime)
        }
        expect(files.has(inlayEntryNames(INLAY_UNREF).bodyName)).toBe(false)

        // Side records decode.
        const iris = decodeSideLines(files.get('s/iris/data.jsonl') ?? new Uint8Array(0), RTB_SIDE_TAGS)
        expect(iris.kind === 'ok' && iris.values.map((entry) => entry.key)).toEqual(['a', 'b'])

        // meta.refs is the closure's own row list, and the manifest's commit time is the exported commit's.
        const closure = await exportClosure(await world.open(), { onUnits: async () => { } })
        const store2 = manifest.sections.find((row) => row.id === 'store2')
        expect(store2?.meta?.refs).toEqual(closure.refRows)
        expect(manifest.source.committedAt).toBe(CURRENT_AT)
        expect(manifest.source).toMatchObject({ device: { label: 'Browser', platform: 'web' }, unsavedExcluded: false })
        expect(manifest.omitted).toEqual([])

        // The units restore, through the real planner and commit, to the source database.
        const root = store2?.meta?.root as Ref
        const request = planRestore({ frames: framesOfRtbFile(files), root, omitted: omittedTailsOf(manifest.omitted), target: { legacyKeep: null, req: [] } })
        const restored = await commitRestore(request)
        expect(assembleStore(restored.units, restored.manifestKey)).toEqual(assembleStore(world.store, world.manifestKey))

        // The last bytes (the directory and end records) reach the writer before it is closed, and it is closed once.
        expect(writer.closes).toBe(1)

        // The report is the manifest's and the outcome names the file.
        expect(report.omitted).toEqual(manifest.omitted)
        expect(report).toMatchObject({ fileName: 'test.rtb', length: bytes.length, committedAt: CURRENT_AT, unsavedExcluded: false, counts: { assets: 2, inlays: 2 } })
        expect(outcome).toMatchObject({ status: 'saved', suggestedName: 'test.rtb', inlays: { exported: 2, leftOut: [], oldStoreUnlisted: false } })
        expect(backend).toBeDefined()
    })

    test('a damaged type 26 unit is omitted and named, the planner accepts the file, and the manifest entry is exactly kind, name, reason', async () => {
        const key = world.keysOfType(UNIT_TYPE.taskPreset)[0]
        const tail = key.slice('store2/'.length)
        const replace = new Map([[key, damagedFrame(world.store.get(key) as Uint8Array)]])
        const { result, writer } = await exportFrom(world, {}, replace)
        const { outcome, report } = saved(result)
        const files = await readRtbFile(writer.bytes())
        const manifest = rtbManifestOf(files)
        expect(manifest.omitted).toEqual([{ kind: 'unit', name: tail, reason: 'damaged' }])
        expect(Object.keys(manifest.omitted[0]).sort()).toEqual(['kind', 'name', 'reason'])
        expect(report.omitted).toEqual(manifest.omitted)
        expect(outcome.status === 'saved' && outcome.omitted.units).toEqual([tail])
        const store2 = manifest.sections.find((row) => row.id === 'store2')
        const request = planRestore({ frames: framesOfRtbFile(files), root: store2?.meta?.root as Ref, omitted: omittedTailsOf(manifest.omitted), target: { legacyKeep: null, req: [] } })
        expect(request.newUnits).toBeGreaterThan(0)
    })
})

describe('what the file leaves out and the outcome that says so (T-S8-1, AS-S8-6)', () => {
    const INLAY_UNSUP = '0123abcd-0123-4123-a123-0123456789aa'

    test('an unreadable asset, an inlay no copy opens, an unsupported inlay, an unlisted old store and an unreadable side store are named in the manifest, the report and the outcome', async () => {
        const rich = await rtbWorld({
            layout: 1, seed: 7,
            database: profile((db) => {
                const chat = ((db.characters as Obj[])[0].chats as Obj[])[0]
                ;(chat.message as Obj[]).push({ role: 'char', data: `and {{inlay::${INLAY_UNSUP}}}`, time: 3 })
            }),
        })
        const backend = await rich.open()
        const sized = [ASSET_A, ARCHIVE, ASSET_UNREF].map((key) => ({ key, size: FILES[key].length }))
        const built = rtbDeps({
            backend, env: rich.env,
            over: {
                assets: {
                    listSized: async () => sized,
                    readBatch: async (keys) => keys.map((key) => (key === ASSET_A ? { status: 'missing' as const } : { status: 'ok' as const, bytes: FILES[key] })),
                    readerLimits: {},
                    pieceSource: async () => null,
                },
                inlays: {
                    legacyKeys: async () => { throw new Error('the old inlay store is gone') },
                    appIds: async () => [INLAY_APP, INLAY_OLD, INLAY_UNSUP],
                    open: async (_store, id, _streaming, fromApp) => (id === INLAY_APP && fromApp ? inlayOf('inlay-app') : id === INLAY_UNSUP && fromApp ? 'unsupported' : null),
                    withLock: (_id, work) => work(),
                    options: async () => ({ streaming: false }),
                },
                sideBackends: {
                    forage: () => ({ ready: async () => { throw new Error('the store is unavailable') } }) as never,
                    local: () => ({ length: 0, key: () => null, getItem: () => null }) as never,
                },
            },
        })
        const result = await runRtbExportGuarded(built.deps, { fileName: 'test.rtb' })
        const { outcome, report } = saved(result)
        const manifest = rtbManifestOf(await readRtbFile(built.writer.bytes()))

        // Order: the late list (inlays, then assets), then the writer's own (the unreadable side stores).
        expect(manifest.omitted.slice(0, 3)).toEqual([
            { kind: 'inlay', name: INLAY_OLD, reason: 'unreadable' },
            { kind: 'inlay', name: INLAY_UNSUP, reason: 'unreadable' },
            { kind: 'asset', name: `${HEX_A}.png`, reason: 'unreadable' },
        ])
        const sides = manifest.omitted.slice(3)
        expect(sides.length).toBeGreaterThan(0)
        expect(sides.every((entry) => entry.kind === 'side' && entry.reason === 'unreadable')).toBe(true)
        expect(sides.map((entry) => entry.name)).toContain('side.iris')
        expect(report.omitted).toEqual(manifest.omitted)
        expect(report.oldInlayStoreUnlisted).toBe(true)

        expect(outcome.omitted).toEqual({
            assets: [`${HEX_A}.png`],
            oversize: [],
            units: [],
            inlays: [{ id: INLAY_OLD, reason: 'unreadable' }, { id: INLAY_UNSUP, reason: 'unsupported' }],
            oldStoreUnlisted: true,
            repaired: null,
        })
        expect(outcome.inlays).toEqual({
            exported: 1,
            leftOut: [{ id: INLAY_OLD, reason: 'unreadable' }, { id: INLAY_UNSUP, reason: 'unsupported' }],
            oldStoreUnlisted: true,
        })
        expect(report.counts).toMatchObject({ inlays: 1, assets: 1 })
    })
})

describe('save first (T-S8-3)', () => {
    test('a save that publishes a newer manifest before the walk is the exported root, and the file clock is read after it', async () => {
        const backend = await world.open()
        for (const [key, bytes] of edited.store) {
            await backend.putUnit(key, bytes)
        }
        const clock = { now: RTB_TEST_CLOCK }
        let savedAt = 0
        const built = rtbDeps({
            backend, env: world.env, files: FILES, ...inlays(),
            over: {
                clock: () => clock.now,
                saveFirst: async () => {
                    await moveCurrent(backend, edited.manifestKey, world.env)
                    clock.now = RTB_TEST_CLOCK + 5000
                    savedAt = clock.now
                },
            },
        })
        const result = await runRtbExportGuarded(built.deps, { fileName: 'test.rtb' })
        const { report } = saved(result)
        const manifest = rtbManifestOf(await readRtbFile(built.writer.bytes()))
        const root = manifest.sections.find((row) => row.id === 'store2')?.meta?.root
        expect(root?.[0]).toBe(edited.manifestKey.slice('store2/'.length))
        expect(manifest.source.committedAt).toBe(CURRENT_AT + 1)
        expect(report.createdAt).toBeGreaterThanOrEqual(savedAt)
        expect(manifest.createdAt).toBe(report.createdAt)
    })
})

describe('what was left unsaved (T-S8-4)', () => {
    async function flagged(over: Partial<RtbExportDeps>) {
        const { result, writer } = await exportFrom(world, { over })
        const { report } = saved(result)
        const manifest = rtbManifestOf(await readRtbFile(writer.bytes()))
        return { report, manifest }
    }

    test('(a) clean before and after: not excluded', async () => {
        const { report, manifest } = await flagged({ isSaveClean: () => true })
        expect(manifest.source.unsavedExcluded).toBe(false)
        expect(report.unsavedExcluded).toBe(false)
    })

    test('(b) a page that stays dirty exports its saved state flagged, with the commit time from the walk', async () => {
        const { report, manifest } = await flagged({ isSaveClean: () => false })
        expect(manifest.source.unsavedExcluded).toBe(true)
        expect(manifest.source.committedAt).toBe(CURRENT_AT)
        expect(report.unsavedExcluded).toBe(true)
    })

    test('(c) a clean page with an unsavable module is flagged', async () => {
        const { report, manifest } = await flagged({ moduleVerdicts: () => ['saved', 'unsavable'] })
        expect(manifest.source.unsavedExcluded).toBe(true)
        expect(report.unsavedExcluded).toBe(true)
    })

    test('(d) a blocked module is flagged too, and report and manifest agree', async () => {
        const { report, manifest } = await flagged({ moduleVerdicts: () => ['blocked'] })
        expect(report.unsavedExcluded).toBe(manifest.source.unsavedExcluded)
        expect(report.unsavedExcluded).toBe(true)
    })

    test('(e) dirty when the call starts and clean once the save finished: not flagged in the manifest and the report', async () => {
        let dirty = true
        const { report, manifest } = await flagged({
            isSaveClean: () => !dirty,
            saveFirst: async () => { dirty = false },
        })
        expect(manifest.source.unsavedExcluded).toBe(false)
        expect(report.unsavedExcluded).toBe(false)
    })
})

describe('refusals (T-S8-5)', () => {
    interface Case {
        name: string
        mode: ReturnType<RtbExportDeps['pageMode']>
        session: ReturnType<RtbExportDeps['session']>
        reason: 'read-only' | 'not-store2' | 'no-session'
    }
    const live = { committer: {} as never, backend: {} as never }
    const cases: Case[] = [
        { name: 'a read-only page with a session that has no committer', mode: { kind: 'read-only', reason: 'backend-unavailable' }, session: { committer: null, backend: live.backend }, reason: 'read-only' },
        { name: 'a read-only page with no session', mode: { kind: 'read-only', reason: 'server-capability' }, session: { committer: null, backend: null }, reason: 'read-only' },
        { name: 'a page that has not booted', mode: { kind: 'unset' }, session: null, reason: 'not-store2' },
        { name: 'a store2 page with a null committer', mode: { kind: 'store2' }, session: { committer: null, backend: live.backend }, reason: 'no-session' },
        { name: 'a store2 page with a null backend', mode: { kind: 'store2' }, session: { committer: live.committer, backend: null }, reason: 'no-session' },
        { name: 'a store2 page with no session', mode: { kind: 'store2' }, session: null, reason: 'no-session' },
    ]

    test.each(cases)('$name is refused as $reason, with nothing opened, saved or registered', async ({ mode, session, reason }) => {
        const backend = await world.open()
        const sampled: boolean[] = []
        const openWriter = vi.fn(async () => null)
        const saveFirst = vi.fn(async () => { })
        const { deps } = rtbDeps({
            backend, env: world.env,
            over: {
                pageMode: () => { sampled.push(isBusy()); return mode },
                session: () => { sampled.push(isBusy()); return session },
                openWriter,
                saveFirst,
            },
        })
        const result = await runRtbExportGuarded(deps)
        expect(result).toEqual({ status: 'refused', reason })
        expect(openWriter).not.toHaveBeenCalled()
        expect(saveFirst).not.toHaveBeenCalled()
        expect(sampled.length).toBeGreaterThan(0)
        expect(sampled.every((busy) => !busy)).toBe(true)
        expect(isBusy()).toBe(false)
    })
})

describe('the pre-check agrees with the guarded entry (refusal parity)', () => {
    const live = { committer: {} as never, backend: {} as never }
    const pairs: { name: string, mode: ReturnType<RtbExportDeps['pageMode']>, session: ReturnType<RtbExportDeps['session']> }[] = [
        { name: 'a read-only page', mode: { kind: 'read-only', reason: 'backend-unavailable' }, session: { committer: null, backend: live.backend } },
        { name: 'a page that has not booted', mode: { kind: 'unset' }, session: null },
        { name: 'a store2 page without a committer', mode: { kind: 'store2' }, session: { committer: null, backend: live.backend } },
    ]

    test.each(pairs)('$name: rtbExportRefusal equals the reason the guarded entry refuses with', async ({ mode, session }) => {
        const backend = await world.open()
        const { deps } = rtbDeps({ backend, env: world.env, over: { pageMode: () => mode, session: () => session } })
        const asked = await rtbExportRefusal(deps)
        const result = await runRtbExportGuarded(deps)
        expect(asked).not.toBeNull()
        expect(result).toEqual({ status: 'refused', reason: asked })
    })

    test('a page that can save has no refusal, and the guarded entry runs', async () => {
        const backend = await world.open()
        const { deps } = rtbDeps({ backend, env: world.env, files: FILES })
        expect(await rtbExportRefusal(deps)).toBeNull()
        expect((await runRtbExportGuarded(deps, { fileName: 'test.rtb' })).status).toBe('ended')
    })
})

describe('the progress text on the wait gate (S1, N-2)', () => {
    const textOf = (event: RtbExportProgress): string => JSON.stringify(event)
    const waits = () => vi.mocked(alertWait).mock.calls

    beforeEach(() => {
        vi.mocked(alertWait).mockClear()
    })

    test('with progressText every event posts its text through the real wait gate, after onProgress and in event order, and the file has the same entries', async () => {
        const log: string[] = []
        const events: RtbExportProgress[] = []
        const backend = await world.open()
        const withText = rtbDeps({ backend, env: world.env, files: FILES, ...inlays() })
        const result = await runRtbExportGuarded(withText.deps, {
            fileName: 'test.rtb',
            onProgress: (event) => { events.push(event); log.push(`progress ${textOf(event)}`) },
            progressText: (event) => { log.push(`text ${textOf(event)}`); return textOf(event) },
        })
        saved(result)
        expect(events.length).toBeGreaterThan(8)
        expect(waits().map((call) => call[0])).toEqual(events.map(textOf))
        expect(log).toEqual(events.flatMap((event) => [`progress ${textOf(event)}`, `text ${textOf(event)}`]))
        // On the web the wait dialog carries the Cancel.
        expect(waits().every((call) => typeof call[1] === 'function')).toBe(true)

        const plain = rtbDeps({ backend: await world.open(), env: world.env, files: FILES, ...inlays() })
        saved(await runRtbExportGuarded(plain.deps, { fileName: 'test.rtb' }))
        const names = async (bytes: Uint8Array) => [...(await readRtbFile(bytes)).keys()].sort()
        expect(await names(withText.writer.bytes())).toEqual(await names(plain.writer.bytes()))
    })

    test('without progressText no wait dialog is posted', async () => {
        const { deps } = rtbDeps({ backend: await world.open(), env: world.env, files: FILES })
        saved(await runRtbExportGuarded(deps, { fileName: 'test.rtb' }))
        expect(waits()).toHaveLength(0)
    })

    test('the dialog\'s Cancel during the units ends the run as declined/export-cancelled, busy ends only after the walk settled, and nothing posts afterwards', async () => {
        const backend = await world.open()
        const state = { calls: 0, held: false, reads: 0 }
        let release: () => void = () => { }
        const gate = new Promise<void>((resolve) => { release = resolve })
        const original = backend.readUnits.bind(backend)
        backend.readUnits = async (keys) => {
            state.calls++
            if (state.calls === 3) {
                state.held = true
                await gate
            }
            state.reads++
            return original(keys)
        }
        const writer = new FakeLocalWriter()
        const { deps } = rtbDeps({ backend, env: world.env, files: FILES, writer })
        let settled = false
        const run = runRtbExportGuarded(deps, { fileName: 'test.rtb', progressText: textOf }).finally(() => { settled = true })

        for (let waited = 0; !state.held && waited < 200; waited++) {
            await new Promise((resolve) => setTimeout(resolve, 10))
        }
        expect(state.held, 'the walk is suspended in a read').toBe(true)
        const cancel = waits().at(-1)?.[1]
        expect(cancel).toBeTypeOf('function')
        cancel?.()
        await new Promise((resolve) => setTimeout(resolve, 50))
        expect(settled, 'the export waits for the walk').toBe(false)
        expect(isBusy()).toBe(true)
        const postedAtCancel = waits().length

        release()
        const result = await run
        expect(result).toMatchObject({ status: 'ended', outcome: { status: 'declined', cause: 'export-cancelled' }, report: null })
        expect(writer.closes).toBe(0)
        expect(isBusy()).toBe(false)
        expect(waits().length, 'a cancelled gate posts nothing').toBe(postedAtCancel)
        const readsAtEnd = state.reads
        await new Promise((resolve) => setTimeout(resolve, 30))
        expect(state.reads).toBe(readsAtEnd)
    })
})

describe('cancel and failure through the shell (T-S8-9)', () => {
    function readCounter(backend: Awaited<ReturnType<RtbWorld['open']>>) {
        const state = { reads: 0 }
        const original = backend.readUnits.bind(backend)
        backend.readUnits = (keys) => {
            state.reads++
            return original(keys)
        }
        return state
    }

    test('(a) a cancel at the second unit batch ends declined, closes nothing, reads nothing more and leaves no walk running', async () => {
        const backend = await world.open()
        const counter = readCounter(backend)
        let cancel: ExportCancelToken | null = null
        let batches = 0
        let readsAtCancel = -1
        const writer = new FakeLocalWriter()
        const { deps } = rtbDeps({
            backend, env: world.env, files: FILES, writer,
            over: {
                openWriter: async (session) => {
                    cancel = session.cancel
                    writer.cancel = session.cancel
                    session.writer = writer as never
                    return writer as never
                },
                afterUnitBatch: async () => {
                    batches++
                    if (batches === 2) {
                        readsAtCancel = counter.reads
                        cancel?.cancel()
                    }
                },
            },
        })
        const result = await runRtbExportGuarded(deps, { fileName: 'test.rtb' })
        expect(result).toMatchObject({ status: 'ended', outcome: { status: 'declined', cause: 'export-cancelled' }, report: null })
        expect(writer.closes).toBe(0)
        expect(batches).toBe(2)
        expect(isBusy()).toBe(false)
        const readsAtReturn = counter.reads
        expect(readsAtReturn).toBe(readsAtCancel)
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(counter.reads).toBe(readsAtReturn)
    })

    const big = { [ASSET_A]: new Uint8Array(2 * 1024 * 1024).fill(7) }

    test('(b) a sink failure during the assets ends failed and deleted on a touched file writer, and the batch reader is closed', async () => {
        const backend = await world.open()
        const close = vi.spyOn(ExportAssetReader.prototype, 'close')
        const writer = new FakeLocalWriter({ file: new TauriWriter('out.rtb') as never, failWriteNumber: 2 })
        const { deps } = rtbDeps({
            backend, env: world.env, files: big, writer,
            over: {
                assets: {
                    listSized: async () => [{ key: ASSET_A, size: big[ASSET_A].length }],
                    readBatch: async () => [{ status: 'ok', bytes: big[ASSET_A] }],
                    readerLimits: { batchBytes: 4 * 1024 * 1024 },
                    pieceSource: async () => null,
                },
            },
        })
        const result = await runRtbExportGuarded(deps, { fileName: 'test.rtb' })
        expect(result).toMatchObject({ status: 'ended', outcome: { status: 'failed', file: 'deleted' }, report: null })
        expect(vi.mocked(remove)).toHaveBeenCalledWith('out.rtb')
        expect(writer.closes).toBe(0)
        expect(close).toHaveBeenCalled()
        expect(isBusy()).toBe(false)
    })

    test('(b) the same failure on a stream writer is kept, and on a memory writer untouched', async () => {
        for (const [held, file] of [['stream', 'kept'], ['memory', 'untouched']] as const) {
            const backend = await world.open()
            const writer = new FakeLocalWriter({ held, failWriteNumber: 2 })
            const { deps } = rtbDeps({ backend, env: world.env, files: big, writer })
            const result = await runRtbExportGuarded(deps, { fileName: 'test.rtb' })
            expect(result).toMatchObject({ status: 'ended', outcome: { status: 'failed', file } })
        }
    })

    test('(c) a close that rejects is a failure and never saved', async () => {
        const backend = await world.open()
        const writer = new FakeLocalWriter({ failClose: true })
        const { deps } = rtbDeps({ backend, env: world.env, files: FILES, writer })
        const result = await runRtbExportGuarded(deps, { fileName: 'test.rtb' })
        expect(writer.closes).toBe(1)
        expect(result).toMatchObject({ status: 'ended', outcome: { status: 'failed' }, report: null })
    })

    test('(d) a failure inside the walk fails the export, the walk has settled, and busy has ended', async () => {
        const backend = await world.open()
        const counter = readCounter(backend)
        let batches = 0
        const { deps, writer } = rtbDeps({
            backend, env: world.env,
            over: { afterUnitBatch: async () => { if (++batches === 2) { throw new Error('the walk was interrupted') } } },
        })
        const result = await runRtbExportGuarded(deps, { fileName: 'test.rtb' })
        expect(result).toMatchObject({ status: 'ended', outcome: { status: 'failed' }, report: null })
        expect(writer.closes).toBe(0)
        expect(isBusy()).toBe(false)
        const reads = counter.reads
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(counter.reads).toBe(reads)
    })

    test('(e) a writer that fails before it pulls a unit never starts the walk and leaves no busy entry', async () => {
        const backend = await world.open()
        const counter = readCounter(backend)
        const { deps } = rtbDeps({
            backend, env: world.env,
            over: { clock: () => { throw new Error('the clock failed') } },
        })
        const result = await runRtbExportGuarded(deps, { fileName: 'test.rtb' })
        expect(result).toMatchObject({ status: 'ended', outcome: { status: 'failed' }, report: null })
        expect(counter.reads).toBe(0)
        expect(isBusy()).toBe(false)
    })

    test('(f) a writer failure while the walk is suspended in a read keeps busy until that read settles, and nothing is read after busy ends', async () => {
        // One chat unit of about 5 MB of incompressible text: its block is written (and the fake writer fails) while
        // the walk, released from its push at once, is already asking the store for the next batch.
        const heavy = await rtbWorld({
            layout: 1, seed: 5,
            database: profile((db) => {
                const chat = ((db.characters as Obj[])[0].chats as Obj[])[0]
                ;(chat.message as Obj[]).push({ role: 'char', data: randomBytes(2_500_000).toString('hex'), time: 2 })
            }),
        })
        const backend = await heavy.open()
        const state = { bigSeen: false, held: false, reads: 0 }
        let release: () => void = () => { }
        const gate = new Promise<void>((resolve) => { release = resolve })
        const original = backend.readUnits.bind(backend)
        backend.readUnits = async (keys) => {
            if (state.bigSeen && !state.held) {
                state.held = true
                await gate
            }
            state.reads++
            const read = await original(keys)
            for (const bytes of read.values()) {
                if (bytes !== null && bytes.length > 4 * 1024 * 1024) {
                    state.bigSeen = true
                }
            }
            return read
        }
        const writer = new FakeLocalWriter({ failWriteNumber: 1 })
        const { deps } = rtbDeps({ backend, env: heavy.env, files: FILES, writer })
        let settled = false
        const run = runRtbExportGuarded(deps, { fileName: 'test.rtb' }).finally(() => { settled = true })

        for (let waited = 0; (!state.held || writer.writes < 1) && waited < 200; waited++) {
            await new Promise((resolve) => setTimeout(resolve, 25))
        }
        expect(state.held, 'the walk reached a read after the large unit').toBe(true)
        expect(writer.writes, 'the writer failed').toBeGreaterThanOrEqual(1)
        await new Promise((resolve) => setTimeout(resolve, 50))
        expect(settled, 'the export waits for the walk').toBe(false)
        expect(isBusy(), 'busy lasts as long as the walk').toBe(true)
        const readsWhileHeld = state.reads

        release()
        const result = await run
        expect(result).toMatchObject({ status: 'ended', outcome: { status: 'failed' }, report: null })
        expect(isBusy()).toBe(false)
        const readsAtEnd = state.reads
        expect(readsAtEnd - readsWhileHeld, 'only the read in flight finished').toBeLessThanOrEqual(1)
        await new Promise((resolve) => setTimeout(resolve, 50))
        expect(state.reads, 'no read after busy ended').toBe(readsAtEnd)
    })

    test('a cancelled save dialog is declined and nothing is saved', async () => {
        const backend = await world.open()
        const saveFirst = vi.fn(async () => { })
        const { deps } = rtbDeps({ backend, env: world.env, over: { openWriter: async () => null, saveFirst } })
        const result = await runRtbExportGuarded(deps)
        expect(result).toMatchObject({ status: 'ended', outcome: { status: 'declined', cause: 'save-dialog-cancelled' }, report: null })
        expect(saveFirst).not.toHaveBeenCalled()
        expect(isBusy()).toBe(false)
    })
})

describe('a sealed export wipes its key on every exit (issue 357)', () => {
    const allZero = (bytes: Uint8Array) => bytes.every((byte) => byte === 0)

    /** Cheap seal seams; `payloadKey()` is the byte array the sink would seal with (the second key imported). */
    function sealSeam(afterPayloadKey: () => void = () => { }) {
        const inner = nobleAead()
        const keys: Uint8Array[] = []
        const aead: AeadBackend = {
            ...inner,
            importKey: async (raw) => {
                const key = await inner.importKey(raw)
                keys.push(key as Uint8Array)
                if (keys.length === 2) {
                    afterPayloadKey()
                }
                return key
            },
        }
        return {
            seal: { params: { m: 8, t: 1, chunkSize: 65_536 }, kdf: async () => new Uint8Array(32).fill(9), aead },
            payloadKey: () => {
                expect(keys.length, 'the payload key was imported').toBe(2)
                return keys[1]
            },
        }
    }

    test('a cancel during the walk leaves the key zero', async () => {
        const seam = sealSeam()
        let batches = 0
        // `rtbDeps` ties the writer to the run's cancel switch when it opens the writer.
        const writer = new FakeLocalWriter()
        const { deps } = rtbDeps({
            backend: await world.open(), env: world.env, files: FILES, writer,
            over: {
                seal: seam.seal,
                afterUnitBatch: async () => {
                    batches++
                    if (batches === 2) {
                        writer.cancel?.cancel()
                    }
                },
            },
        })
        const result = await runRtbExportGuarded(deps, { fileName: 'test.rtb', password: 'password one' })
        expect(result).toMatchObject({ status: 'ended', outcome: { status: 'declined', cause: 'export-cancelled' } })
        expect(batches).toBe(2)
        expect(allZero(seam.payloadKey())).toBe(true)
    })

    test('a write failure leaves the key zero', async () => {
        const seam = sealSeam()
        const writer = new FakeLocalWriter({ failWriteNumber: 1 })
        const { deps } = rtbDeps({ backend: await world.open(), env: world.env, files: FILES, writer, over: { seal: seam.seal } })
        const result = await runRtbExportGuarded(deps, { fileName: 'test.rtb', password: 'password one' })
        expect(result).toMatchObject({ status: 'ended', outcome: { status: 'failed' } })
        expect(allZero(seam.payloadKey())).toBe(true)
    })

    test('a failure before any sink is taken leaves the key zero', async () => {
        const seam = sealSeam()
        const { deps } = rtbDeps({
            backend: await world.open(), env: world.env,
            over: { seal: seam.seal, saveFirst: async () => { throw new Error('the save failed') } },
        })
        const result = await runRtbExportGuarded(deps, { fileName: 'test.rtb', password: 'password one' })
        expect(result).toMatchObject({ status: 'ended', outcome: { status: 'failed' } })
        expect(allZero(seam.payloadKey())).toBe(true)
    })

    test('a declined writer leaves the key zero', async () => {
        const seam = sealSeam()
        const { deps } = rtbDeps({ backend: await world.open(), env: world.env, over: { seal: seam.seal, openWriter: async () => null } })
        const result = await runRtbExportGuarded(deps, { fileName: 'test.rtb', password: 'password one' })
        expect(result).toMatchObject({ status: 'ended', outcome: { status: 'declined', cause: 'save-dialog-cancelled' } })
        expect(allZero(seam.payloadKey())).toBe(true)
    })

    test('a cancel right after the derivation, before the writer opens, leaves the key zero', async () => {
        vi.mocked(alertWait).mockClear()
        const seam = sealSeam(() => {
            vi.mocked(alertWait).mock.calls.at(-1)?.[1]?.()
        })
        const openWriter = vi.fn(async () => null)
        const { deps } = rtbDeps({ backend: await world.open(), env: world.env, over: { seal: seam.seal, openWriter } })
        const result = await runRtbExportGuarded(deps, { fileName: 'test.rtb', password: 'password one', progressText: (event) => JSON.stringify(event) })
        expect(result).toMatchObject({ status: 'ended', outcome: { status: 'declined', cause: 'export-cancelled' } })
        expect(openWriter).not.toHaveBeenCalled()
        expect(allZero(seam.payloadKey())).toBe(true)
    })

    test('a successful export still writes the file and leaves the key zero', async () => {
        const seam = sealSeam()
        const { deps, writer } = rtbDeps({ backend: await world.open(), env: world.env, over: { seal: seam.seal } })
        saved(await runRtbExportGuarded(deps, { fileName: 'test.rtb', password: 'password one' }))
        expect(writer.bytes().length).toBeGreaterThan(0)
        expect(allZero(seam.payloadKey())).toBe(true)
    })
})

describe('progress (T-S8-10)', () => {
    test('the phases come in order, counters never decrease and the totals are the filtered counts', async () => {
        const events: RtbExportProgress[] = []
        const backend = await world.open()
        const { deps } = rtbDeps({ backend, env: world.env, files: FILES, iris: { a: 1 }, ...inlays() })
        const result = await runRtbExportGuarded(deps, { fileName: 'test.rtb', onProgress: (event) => events.push(event) })
        saved(result)
        const firsts: string[] = []
        for (const event of events) {
            if (!firsts.includes(event.phase)) {
                firsts.push(event.phase)
            }
        }
        expect(firsts).toEqual(['opening', 'saving', 'units', 'side', 'inlays', 'assets', 'finishing'])
        const phases: string[] = events.map((event) => event.phase)
        const lastIndex = (phase: string) => phases.lastIndexOf(phase)
        const firstIndex = (phase: string) => phases.indexOf(phase)
        expect(lastIndex('units')).toBeLessThan(firstIndex('side'))
        expect(lastIndex('side')).toBeLessThan(firstIndex('inlays'))
        expect(lastIndex('inlays')).toBeLessThan(firstIndex('assets'))
        for (const phase of ['inlays', 'assets'] as const) {
            const own = events.filter((event): event is Extract<RtbExportProgress, { phase: 'inlays' | 'assets' }> => event.phase === phase)
            expect(own.map((event) => event.total).every((total) => total === own[0].total)).toBe(true)
            expect(own.map((event) => event.done)).toEqual([...own.map((event) => event.done)].sort((a, b) => a - b))
            expect(own[own.length - 1].done).toBe(own[0].total)
        }
        expect(events.find((event) => event.phase === 'inlays')).toMatchObject({ total: 2 })
        expect(events.find((event) => event.phase === 'assets')).toMatchObject({ total: 2 })
        const unitCounts = events.filter((event): event is { phase: 'units', units: number } => event.phase === 'units').map((event) => event.units)
        expect(unitCounts).toEqual([...unitCounts].sort((a, b) => a - b))
    })
})

describe('the vector section and the persist hold (G10, G10c, G22, G22b)', () => {
    const VP = 'derived/chromemory-vectors/'
    const seed = (key: string, bytes: Uint8Array = Uint8Array.of(1, 2, 3)): void => { vectorStore.files.set(`${VP}${key}`, bytes) }

    async function vectorKeys(bytes: Uint8Array): Promise<string[] | null> {
        const data = (await readRtbFile(bytes)).get('s/chromemory-vectors/data.jsonl')
        if (data === undefined) {
            return null
        }
        const decoded = decodeSideLines(data, RTB_SIDE_TAGS)
        return decoded.kind === 'ok' ? decoded.values.map((entry) => entry.key) : null
    }

    test('G10: the hold is taken before the first vector read and released after the last, and the folders are carried', async () => {
        seed('seg1/c1')
        seed('seg1/head')
        vectorStore.failRead = () => { holdLog.events.push('read'); return null }
        const { result, writer } = await exportFrom(world)
        saved(result)
        expect(holdLog.events).toEqual(['hold', 'read', 'read', 'release'])
        expect(await vectorKeys(writer.bytes())).toEqual(['seg1/c1', 'seg1/head'])
    })

    test('G10c: a cancel after the hold, a rejected store and a failing walk each leave no hold behind', async () => {
        for (const how of ['cancel', 'store', 'walk'] as const) {
            holdLog.holds = 0
            holdLog.releases = 0
            const backend = await world.open()
            let cancel: ExportCancelToken | null = null
            const writer = new FakeLocalWriter()
            const { deps } = rtbDeps({
                backend, env: world.env, files: FILES, writer,
                over: {
                    openWriter: async (session) => {
                        cancel = session.cancel
                        writer.cancel = session.cancel
                        session.writer = writer as never
                        return writer as never
                    },
                    saveFirst: async () => { if (how === 'cancel') { cancel?.cancel() } },
                    store: async () => { if (how === 'store') { throw new Error('the store is gone') } return vectorStore },
                    afterUnitBatch: async () => { if (how === 'walk') { throw new Error('the walk failed') } },
                },
            })
            const result = await runRtbExportGuarded(deps, { fileName: 'test.rtb' })
            expect(result.status === 'ended' && result.outcome.status, how).toBe(how === 'cancel' ? 'declined' : 'failed')
            expect(holdLog.holds, how).toBe(1)
            expect(holdLog.releases, how).toBe(1)
        }
    })

    test('G10c: a hold that rejects holds nothing and the export fails', async () => {
        holdLog.reject = true
        const { result } = await exportFrom(world)
        expect(result.status === 'ended' && result.outcome.status).toBe('failed')
        expect(holdLog.holds).toBe(0)
        expect(holdLog.releases).toBe(0)
    })

    test('G22: a read that rejects skips the rest of that folder only, the export is saved and the warning is a console one', async () => {
        for (const key of ['seg1/c1', 'seg1/c2', 'seg1/head', 'seg2/c1', 'seg2/head']) {
            seed(key)
        }
        vectorStore.failRead = (key) => (key === `${VP}seg1/c2` ? new Error('unreadable record') : null)
        const { result, writer } = await exportFrom(world)
        const { report } = saved(result)
        expect(await vectorKeys(writer.bytes())).toEqual(['seg1/c1', 'seg2/c1', 'seg2/head'])
        expect(report.omitted.filter((entry) => entry.kind === 'side')).toEqual([])
        expect(console.warn).toHaveBeenCalled()
    })

    test('G22b: a record over the bound is skipped, its siblings stay and the export is saved', async () => {
        seed('seg1/c1')
        seed('seg1/head')
        seed('seg1/x1', new Uint8Array(4_194_304 + 1))
        const { result, writer } = await exportFrom(world)
        saved(result)
        expect(await vectorKeys(writer.bytes())).toEqual(['seg1/c1', 'seg1/head'])
    })

    test('a vector list that fails leaves the row out and names it unreadable', async () => {
        seed('seg1/head')
        vectorStore.list = async () => { throw new Error('the listing failed') }
        const { result, writer } = await exportFrom(world)
        saved(result)
        expect(await vectorKeys(writer.bytes())).toBeNull()
        expect(rtbManifestOf(await readRtbFile(writer.bytes())).omitted).toContainEqual({ kind: 'side', name: 'side.chromemory-vectors', reason: 'unreadable' })
    })

    test('with no vector folder the row is absent', async () => {
        const { result, writer } = await exportFrom(world)
        saved(result)
        expect(await vectorKeys(writer.bytes())).toBeNull()
    })
})

describe('damage in the walk (T-S8-14)', () => {
    test('a damaged type 21 unit fails the export with the closure error', async () => {
        const key = world.keysOfType(UNIT_TYPE.inlayList)[0]
        const { result } = await exportFrom(world, {}, new Map([[key, damagedFrame(world.store.get(key) as Uint8Array)]]))
        expect(result.status === 'ended' && result.outcome.status === 'failed' && result.outcome.cause).toBeInstanceOf(ExportClosureError)
        expect(result.status === 'ended' && result.outcome.status === 'failed' && (result.outcome.cause as ExportClosureError).kind).toBe('damaged')
    })

    test('a damaged type 26 unit plus a commit that lands during the walk fails the export as moved', async () => {
        const key = world.keysOfType(UNIT_TYPE.taskPreset)[0]
        const backend = await world.open(new Map([[key, damagedFrame(world.store.get(key) as Uint8Array)]]))
        for (const [unitKey, bytes] of edited.store) {
            await backend.putUnit(unitKey, bytes)
        }
        let moved = false
        const { deps } = rtbDeps({
            backend, env: world.env, files: FILES,
            over: { afterUnitBatch: async () => { if (!moved) { moved = true; await moveCurrent(backend, edited.manifestKey, world.env) } } },
        })
        const result = await runRtbExportGuarded(deps, { fileName: 'test.rtb' })
        expect(result.status === 'ended' && result.outcome.status === 'failed' && (result.outcome.cause as ExportClosureError).kind).toBe('moved')
        expect(isBusy()).toBe(false)
    })
})

describe('unreadable saved Utility conversations (T42 c-e, MC-7208)', () => {
    const turn = (id: string, role: string, content: string): Obj => ({ id, role, content, at: 10, state: 'done' })
    const record = (title: string): Obj => ({ mode: 'utility', workspaceId: null, preset: null, title, createdAt: 1, updatedAt: 2 })
    let conversations: RtbWorld

    beforeAll(async () => {
        conversations = await rtbWorld({
            layout: 1, seed: 11,
            database: profile((db) => {
                db.utilityConversations = [
                    { id: 'a', record: record('Alpha'), turns: [turn('t1', 'user', 'one'), turn('t2', 'assistant', 'two')] },
                    { id: 'b', record: record('Beta'), turns: [turn('t3', 'user', 'three')] },
                ]
            }),
        })
    })

    const damagedChunkOfA = (): { key: string, replace: ReadonlyMap<string, Uint8Array | null> } => {
        const key = conversationUnitsOf(conversations)[0].chunkKeys[0]
        return { key, replace: new Map([[key, damagedFrame(conversations.store.get(key) as Uint8Array)]]) }
    }

    async function exportWith(conversationsDep: RtbExportDeps['conversations'], replace: ReadonlyMap<string, Uint8Array | null>, log: string[]) {
        const backend = await conversations.open(replace)
        const built = rtbDeps({ backend, env: conversations.env, files: FILES })
        const openWriter = built.deps.openWriter
        built.deps.openWriter = async (session, fileName) => {
            log.push('open')
            return await openWriter(session, fileName)
        }
        built.deps.conversations = conversationsDep
        const result = await runRtbExportGuarded(built.deps, { fileName: 'test.rtb' })
        return { ...built, result }
    }

    test('(c) the confirm names the unreadable conversation and runs before the writer opens; the file leaves it out and the restore holds the other', async () => {
        const log: string[] = []
        const { key, replace } = damagedChunkOfA()
        const { result, writer } = await exportWith({
            unreadable: () => ['Alpha'],
            confirm: async (_session, names) => { log.push('confirm:' + names.join(',')); return true },
        }, replace, log)
        expect(log).toEqual(['confirm:Alpha', 'open'])
        const { report } = saved(result)
        const files = await readRtbFile(writer.bytes())
        const manifest = rtbManifestOf(files)
        expect(manifest.omitted).toEqual([{ kind: 'unit', name: key.slice('store2/'.length), reason: 'damaged' }])
        expect(report.conversationUnits).toEqual([key.slice('store2/'.length)])
        const store2 = manifest.sections.find((row) => row.id === 'store2')
        const request = planRestore({ frames: framesOfRtbFile(files), root: store2?.meta?.root as Ref, omitted: omittedTailsOf(manifest.omitted), target: { legacyKeep: null, req: [] } })
        const restored = await commitRestore(request)
        const database = assembleStore(restored.units, restored.manifestKey) as { utilityConversations?: { id: string }[] }
        expect(database.utilityConversations?.map((item) => item.id)).toEqual(['b'])
    })

    test('(c) the live name source reads the kept conversation off the page, so the confirm names it before the writer opens', async () => {
        const log: string[] = []
        const { replace } = damagedChunkOfA()
        pageBox.db = { modules: [], utilityConversations: [{ id: 'a', cause: 'damaged', title: 'Alpha', storedEntry: { id: 'a' } }, { id: 'b', record: {}, turns: [] }] }
        try {
            const { result } = await exportWith({
                unreadable: liveRtbExportConversations().unreadable,
                confirm: async (_session, names) => { log.push('confirm:' + names.join(',')); return true },
            }, replace, log)
            saved(result)
        } finally {
            pageBox.db = { modules: [] }
        }
        expect(log).toEqual(['confirm:Alpha', 'open'])
    })

    test('(c) declining the confirm ends declined with incomplete-data-declined, the writer is never opened and nothing is written', async () => {
        const log: string[] = []
        const { replace } = damagedChunkOfA()
        const { result, writer } = await exportWith({ unreadable: () => ['Alpha'], confirm: async () => { log.push('confirm'); return false } }, replace, log)
        expect(result).toEqual({ status: 'ended', outcome: { status: 'declined', cause: 'incomplete-data-declined' }, report: null })
        expect(log).toEqual(['confirm'])
        expect(writer.bytes().length).toBe(0)
        expect(isBusy()).toBe(false)
    })

    test('(d) with no unreadable conversation no confirm is asked and the export saves', async () => {
        const log: string[] = []
        const { result } = await exportWith({ unreadable: () => [], confirm: async () => { log.push('confirm'); return true } }, new Map(), log)
        saved(result)
        expect(log).toEqual(['open'])
    })

    test('(e) damage that came after boot: nothing is asked, the export is saved, the report names the unit and the outcome is permitted-partial', async () => {
        const log: string[] = []
        const { key, replace } = damagedChunkOfA()
        const { result } = await exportWith(null, replace, log)
        const { outcome, report } = saved(result)
        expect(log).toEqual(['open'])
        expect(report.omitted).toEqual([{ kind: 'unit', name: key.slice('store2/'.length), reason: 'damaged' }])
        expect(report.conversationUnits).toEqual([key.slice('store2/'.length)])
        expect(report.conversationIds).toEqual(['a'])
        expect(rtbSavedNotice(report, false)).toContain(language.rtbExportConversationsLeftOut(1))
        expect(rtbSavedNotice(report, false)).not.toContain(language.rtbExportUnitsLeftOut(1))
        expect(endOfExport('export', outcome).outcome).toBe('permitted-partial')
    })
    test('T42 (e) count: a damaged record and chunk of one conversation count once; a second conversation counts again', async () => {
        const [a, b] = conversationUnitsOf(conversations)
        const damage = (keys: string[]) => new Map(keys.map((key) => [key, damagedFrame(conversations.store.get(key) as Uint8Array)] as const))
        const one = saved((await exportWith(null, damage([a.recordKey, a.chunkKeys[0]]), [])).result).report
        expect(one.conversationUnits).toHaveLength(2)
        expect(one.conversationIds).toEqual(['a'])
        expect(rtbSavedNotice(one, false)).toContain(language.rtbExportConversationsLeftOut(1))
        const two = saved((await exportWith(null, damage([a.recordKey, a.chunkKeys[0], b.chunkKeys[0]]), [])).result).report
        expect(two.conversationUnits).toHaveLength(3)
        expect([...two.conversationIds].sort()).toEqual(['a', 'b'])
        expect(rtbSavedNotice(two, false)).toContain(language.rtbExportConversationsLeftOut(2))
        expect(two.omitted.every((entry) => Object.keys(entry).sort().join() === 'kind,name,reason')).toBe(true)
    })
})

describe('scheduled replies held outside the database (T-B5)', () => {
    const counted = { kind: 'counted', total: 4, unreadable: 1 } as const

    async function exportWith(scheduledReplies: RtbExportDeps['scheduledReplies'], log: string[], withKeysAndConversations = false) {
        const backend = await world.open()
        const built = rtbDeps({ backend, env: world.env, files: FILES })
        const openWriter = built.deps.openWriter
        built.deps.openWriter = async (session, fileName) => {
            log.push('open')
            return await openWriter(session, fileName)
        }
        const saveFirst = built.deps.saveFirst
        built.deps.saveFirst = async (quiet) => {
            log.push('saveFirst')
            await saveFirst(quiet)
        }
        if (withKeysAndConversations) {
            built.deps.keys = {
                snapshot: async () => {
                    log.push('keys:snapshot')
                    return { values: new Map(), unreadable: new Set(), unavailableNow: new Set(), unreadableNames: [], unavailableNames: [] }
                },
                confirm: async () => { log.push('keys:confirm'); return true },
                lines: () => ({ records: [], late: [] }),
            }
            built.deps.conversations = {
                unreadable: () => ['Alpha'],
                confirm: async () => { log.push('conversations:confirm'); return true },
            }
        }
        built.deps.scheduledReplies = scheduledReplies
        const result = await runRtbExportGuarded(built.deps, { fileName: 'test.rtb' })
        return { ...built, result }
    }

    test('the count runs before the key snapshot and the confirm follows the conversation confirm, both before the writer and the save', async () => {
        const log: string[] = []
        const { result } = await exportWith({
            leftOut: async () => { log.push('replies:leftOut'); return counted },
            confirm: async (_session, leftOut) => { log.push(`replies:confirm:${leftOut.kind}`); return true },
        }, log, true)
        saved(result)
        expect(log).toEqual([
            'replies:leftOut', 'keys:snapshot', 'keys:confirm', 'conversations:confirm', 'replies:confirm:counted', 'open', 'saveFirst',
        ])
    })

    test('declining the confirm ends declined with incomplete-data-declined, with no writer and nothing written', async () => {
        const log: string[] = []
        const { result, writer } = await exportWith({
            leftOut: async () => counted,
            confirm: async () => { log.push('replies:confirm'); return false },
        }, log)
        expect(result).toEqual({ status: 'ended', outcome: { status: 'declined', cause: 'incomplete-data-declined' }, report: null })
        expect(log).toEqual(['replies:confirm'])
        expect(writer.bytes().length).toBe(0)
        expect(isBusy()).toBe(false)
    })

    test('guard: with nothing left out the confirm gets the none answer and the export saves', async () => {
        const log: string[] = []
        const { result } = await exportWith({
            leftOut: async () => ({ kind: 'none' }),
            confirm: async (_session, leftOut) => { log.push(`replies:confirm:${leftOut.kind}`); return true },
        }, log)
        saved(result)
        expect(log).toEqual(['replies:confirm:none', 'open', 'saveFirst'])
    })

    test('guard: a caller with no scheduled-reply side saves without a confirm', async () => {
        const log: string[] = []
        saved((await exportWith(null, log)).result)
        expect(log).toEqual(['open', 'saveFirst'])
    })

    test('the live deps carry the scheduled-reply side', () => {
        expect(liveRtbExportDeps().scheduledReplies).not.toBeNull()
    })
})

describe('the block worker in the export (T-E1 to T-E5)', () => {
    const BLOCK_MIN = 256 * 1024

    function randomText(length: number, seed: number): string {
        const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
        let state = (seed >>> 0) || 1
        const chars: string[] = []
        for (let i = 0; i < length; i++) {
            state = (Math.imul(state, 1664525) + 1013904223) >>> 0
            chars.push(alphabet[state >>> 26])
        }
        return chars.join('')
    }

    let bigWorld: RtbWorld
    beforeAll(async () => {
        // Each character carries one message of about 2.4 MB of incompressible-ish text, so the walk makes blocks of its own.
        bigWorld = await rtbWorld({
            layout: 1,
            database: profile((db) => {
                for (const [at, character] of (db.characters as Obj[]).entries()) {
                    ;((character.chats as Obj[])[0].message as Obj[]).push({ role: 'char', data: randomText(2_400_000, 17 + at), time: 5 })
                }
            }),
        })
    })

    /** Every entry but the manifest, which carries run-specific ids, equal in name, method, CRC, sizes, offset and compressed bytes. */
    function expectSameEntries(actual: Uint8Array, expected: Uint8Array): void {
        const entriesOf = (bytes: Uint8Array) => {
            const zip = parseZip(bytesSource(bytes))
            return zip.entries.filter((entry) => entry.name !== MANIFEST_ENTRY).map((entry) => ({
                head: [entry.name, entry.method, entry.crc, entry.compressedSize, entry.uncompressedSize, entry.offset].join('|'),
                body: Buffer.from(zip.source.read(entry.local.dataStart, entry.compressedSize)),
            }))
        }
        const want = entriesOf(expected)
        const got = entriesOf(actual)
        expect(got.map((entry) => entry.head)).toEqual(want.map((entry) => entry.head))
        for (const [at, entry] of got.entries()) {
            expect(entry.body.equals(want[at].body), entry.head).toBe(true)
        }
        expect(got.length).toBeGreaterThan(5)
    }

    let installed: FakeBlockController | null = null
    let handles: BlockDeflaterHandle[] = []
    let afterCancelCalls = 0

    beforeEach(() => {
        deflateProbe.calls.length = 0
        deflateProbe.pushes.length = 0
        deflateProbe.inWorker = () => false
        deflateProbe.cancelled = () => false
        handles = []
        afterCancelCalls = 0
    })

    afterEach(() => {
        installed?.uninstall()
        installed = null
    })

    function fake(options: FakeBlockOptions = {}): FakeBlockController {
        installed = installFakeBlockWorker(options)
        deflateProbe.inWorker = installed.inWorker
        return installed
    }

    /** The deflater factory of the deps: the real client over the fake worker, recording each handle and each call that follows a cancel. */
    function withWorker(): NonNullable<RtbExportDeps['blockDeflater']> {
        return (cancel) => {
            const handle = createBlockDeflater({ cancel })
            const counted: BlockDeflaterHandle = {
                ...handle,
                deflate: (data, level) => {
                    if (cancel.cancelled) {
                        afterCancelCalls++
                    }
                    return handle.deflate(data, level)
                },
            }
            handles.push(counted)
            return counted
        }
    }

    async function exportBig(over: Partial<RtbExportDeps> = {}, options: { password?: string, writer?: FakeLocalWriter, iris?: Record<string, unknown> } = {}) {
        const backend = await bigWorld.open()
        const built = rtbDeps({ backend, env: bigWorld.env, files: FILES, iris: options.iris ?? { a: { x: 1 }, b: 'two' }, ...inlays(), writer: options.writer, over })
        deflateProbe.cancelled = () => built.writer.cancel?.cancelled ?? false
        const result = await runRtbExportGuarded(built.deps, { fileName: 'test.rtb', password: options.password })
        return { ...built, result }
    }

    const mainBigDeflates = () => deflateProbe.calls.filter((call) => !call.inWorker && call.size >= BLOCK_MIN)

    test('T-E1 the blocks deflate in the worker, none of at least 256 KiB on the calling thread', async () => {
        const controller = fake()
        const { result } = await exportBig({ blockDeflater: withWorker() })
        saved(result)
        expect(controller.deflateJobs()).toBeGreaterThanOrEqual(2)
        expect(controller.posts.every((post) => post.length >= BLOCK_MIN)).toBe(true)
        expect(mainBigDeflates()).toEqual([])
        expect(controller.terminations()).toBe(controller.spawns())
        expect(handles[0].stats().worker).toBe(controller.deflateJobs())
    })

    test('T-E4 a side section over the buffer limit streams its spill through the worker, and the file equals the main export', async () => {
        const iris: Record<string, unknown> = {}
        for (let i = 0; i < 18; i++) {
            iris[`k${i}`] = `v${i}: ${'lorem ipsum dolor sit amet, '.repeat(Math.ceil(1024 * 1024 / 28)).slice(0, 1024 * 1024)}`
        }
        const main = await exportBig({}, { iris })
        saved(main.result)
        deflateProbe.pushes.length = 0
        const controller = fake()
        const worker = await exportBig({ blockDeflater: withWorker() }, { iris })
        saved(worker.result)
        expect(controller.streamJobs()).toBeGreaterThanOrEqual(1)
        expect(deflateProbe.pushes.filter((push) => !push.inWorker && push.size >= BLOCK_MIN)).toEqual([])
        expect(controller.terminations()).toBe(controller.spawns())
        expectSameEntries(worker.writer.bytes(), main.writer.bytes())
    })
    test('the live export deps carry the page\'s block deflater (liveBlockDeflater)', () => {
        expect(liveRtbExportDeps().blockDeflater).toBe(liveBlockDeflater)
    })

    test('T-E1 the realistic block: a block of over 2 MB goes through the worker whole', async () => {
        const controller = fake()
        const { result } = await exportBig({ blockDeflater: withWorker() })
        saved(result)
        expect(Math.max(...controller.posts.map((post) => post.length))).toBeGreaterThan(2_000_000)
    })

    test('T-E2 the file equals the main-thread export byte for byte (guard)', async () => {
        const main = await exportBig()
        saved(main.result)
        fake()
        const worker = await exportBig({ blockDeflater: withWorker() })
        saved(worker.result)
        expectSameEntries(worker.writer.bytes(), main.writer.bytes())
    })

    function sealOver(): NonNullable<RtbExportDeps['seal']> {
        return { params: { m: 256, t: 2, chunkSize: 4096 }, random: sequenceRandom([VECTOR_INPUT.master, VECTOR_INPUT.salt, VECTOR_INPUT.wrapNonce, VECTOR_INPUT.fileId]) }
    }

    test('T-E3 a sealed export with the worker saves, and its opened plaintext equals the main export (guard)', async () => {
        const main = await exportBig({ seal: sealOver() }, { password: 'rtb-test-pw' })
        saved(main.result)
        fake()
        const worker = await exportBig({ seal: sealOver(), blockDeflater: withWorker() }, { password: 'rtb-test-pw' })
        saved(worker.result)
        expectSameEntries(referenceOpen(Buffer.from(worker.writer.bytes()), 'rtb-test-pw'), referenceOpen(Buffer.from(main.writer.bytes()), 'rtb-test-pw'))
    })

    test('T-E3b a sealed export whose jobs are delivered one at a time saves with no overlap', async () => {
        const main = await exportBig({ seal: sealOver() }, { password: 'rtb-test-pw' })
        const controller = fake({ policy: 'hold' })
        let done = false
        const running = exportBig({ seal: sealOver(), blockDeflater: withWorker() }, { password: 'rtb-test-pw' }).finally(() => {
            done = true
        })
        while (!done) {
            if (controller.pendingCount() > 0) {
                controller.deliver()
            }
            await new Promise((resolve) => setTimeout(resolve, 0))
        }
        const worker = await running
        saved(worker.result)
        expect(controller.deflateJobs()).toBeGreaterThanOrEqual(2)
        expectSameEntries(referenceOpen(Buffer.from(worker.writer.bytes()), 'rtb-test-pw'), referenceOpen(Buffer.from(main.writer.bytes()), 'rtb-test-pw'))
    })

    /** The 0-based unit batch whose consumption starts the first block deflate (a worker job, or on a base without the seam a calling-thread deflate): the batch a cancel must precede to catch a block mid-deflate. */
    async function batchOfFirstBlockJob(): Promise<number> {
        const controller = fake()
        let calls = 0
        let first = -1
        const { result } = await exportBig({
            blockDeflater: withWorker(),
            afterUnitBatch: async () => {
                if (first < 0 && controller.deflateJobs() + deflateProbe.calls.filter((call) => call.size >= BLOCK_MIN).length > 0) {
                    first = calls
                }
                calls++
            },
        })
        saved(result)
        installed?.uninstall()
        installed = null
        deflateProbe.calls.length = 0
        handles = []
        // The job was posted while the previous batch was being consumed.
        expect(first).toBeGreaterThan(0)
        return first - 1
    }

    test('T-E4a a cancel while the consumer still deflates the batch it took: no block deflates on the calling thread after it', async () => {
        const cancelAt = await batchOfFirstBlockJob()
        const controller = fake()
        const writer = new FakeLocalWriter()
        let calls = 0
        const { result } = await exportBig({
            blockDeflater: withWorker(),
            afterUnitBatch: async () => {
                if (calls++ === cancelAt) {
                    writer.cancel?.cancel()
                }
            },
        }, { writer })
        expect(result).toMatchObject({ status: 'ended', outcome: { status: 'declined', cause: 'export-cancelled' }, report: null })
        expect(deflateProbe.calls.filter((call) => !call.inWorker && call.cancelled)).toEqual([])
        expect(afterCancelCalls, 'the deflater was asked for a block after the cancel').toBeGreaterThanOrEqual(1)
        expect(controller.terminations()).toBe(controller.spawns())
    })

    test('T-E4b a cancel while a block job is pending ends cancelled, deflates nothing on main and ends the worker', async () => {
        const controller = fake({ policy: 'hold' })
        const writer = new FakeLocalWriter()
        let sawPending = false
        let cancelledOnce = false
        const { result } = await exportBig({
            blockDeflater: withWorker(),
            afterUnitBatch: async () => {
                if (!cancelledOnce) {
                    sawPending = await controller.whenPending(20)
                    if (sawPending) {
                        cancelledOnce = true
                        writer.cancel?.cancel()
                    }
                }
            },
        }, { writer })
        expect(sawPending).toBe(true)
        expect(result).toMatchObject({ status: 'ended', outcome: { status: 'declined', cause: 'export-cancelled' }, report: null })
        expect(deflateProbe.calls.filter((call) => !call.inWorker && call.cancelled)).toEqual([])
        expect(controller.terminations()).toBe(controller.spawns())
    })

    test('T-E5 the worker ends on success, on a writer failure and on a cancel', async () => {
        for (const how of ['saved', 'failed', 'cancelled'] as const) {
            const controller = fake()
            const writer = new FakeLocalWriter(how === 'failed' ? { failWriteNumber: 3 } : {})
            let batches = 0
            const { result } = await exportBig({
                blockDeflater: withWorker(),
                afterUnitBatch: async () => {
                    batches++
                    if (how === 'cancelled' && batches === 2) {
                        writer.cancel?.cancel()
                    }
                },
            }, { writer })
            expect(result.status === 'ended' && result.outcome.status, how).toBe(how === 'saved' ? 'saved' : how === 'failed' ? 'failed' : 'declined')
            expect(controller.terminations(), how).toBe(controller.spawns())
            expect(controller.pendingCount(), how).toBe(0)
            installed?.uninstall()
            installed = null
        }
    })
})
