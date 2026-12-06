// @vitest-environment happy-dom

/**
 * `SaveLocalBackup` (`src/ts/drive/backuplocal.ts`) on an Android page whose save dialog returned a `content://` document,
 * over `nativeExportFake.ts` (the native export commands, including `native_export_open_uri`) and a stand-in of the
 * `export_append_b64` command the Android JS writer uses. The Android native route is the default in every build; the stored knob `risu-measure-native-export` is read only in a
 * measurement build and only carries the `refuse-open` and `reject-staging` switches (the token `android` is a no-op).
 *
 * T1-B (regression reproducer): with the Android page, the export opens the document through
 * `native_export_open_uri`, stages the database and the page entries through `write_chunk` only, and moves no asset byte
 * and no `export_append_b64` call through the bridge. T2-B (regression reproducer): a build without `MEASURE`, or a measurement build
 * without a knob, runs the native route; the two switches act only in a measurement build. T11-B: the in-window fallback and the refusals on the
 * document arm. T20: the route runs inside a live `backupSave` busy entry. T21: a desktop path still opens by path.
 * A mocked command is not evidence about the native side; the Rust behaviour is covered by the `native_export` tests of
 * `src-tauri`.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from 'src/ts/storage/database.svelte'

//#region module mocks

const platformBox = vi.hoisted(() => {
    // globalApi.svelte.ts reads navigator.locks once, at module evaluation.
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true })
    return { isTauri: true }
})
const DOCUMENT_URI = vi.hoisted(() => 'content://com.example.documents/document/primary%3Abackup.bin')
const DESKTOP_PATH = vi.hoisted(() => 'C:/t21-backups/t21-backup.bin')
const osBox = vi.hoisted(() => ({ os: 'android' }))
const flags = vi.hoisted(() => ({ measure: true }))
const dialog = vi.hoisted(() => ({ path: 'content://com.example.documents/document/primary%3Abackup.bin' }))
/** What the page's calls are changed by; every field is reset in `beforeEach`. */
const hooks = vi.hoisted(() => ({
    /** Replaces the answer of a command: a value, a rejection, or the real answer followed by a rejection. */
    override: null as null | ((command: string, args: unknown) => { value: unknown } | { throws: unknown } | { realThenThrows: unknown } | undefined),
    /** Called before every invoke. */
    onInvoke: null as null | ((command: string, args: unknown) => void),
}))
/** The stand-in of the Android `export_append_b64` command: what the JS writer sent and the document it built. */
const appendBox = vi.hoisted(() => ({
    calls: [] as { uri: string, create: boolean, last: boolean, bytes: number }[],
    chunks: [] as Uint8Array[],
}))
/** Paths the plugin `remove` was asked for; on an Android document it always refuses, as the file-system guard does. */
const removeLog = vi.hoisted(() => ({ paths: [] as string[] }))
const fakeFs = await vi.hoisted(async () => (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true }))
const desktop = await vi.hoisted(async () => (await import('src/ts/storage/tests/tauriDesktopFake')).createDesktopInvoke(fakeFs, { cap: 8 * 1024 * 1024 }))
const getDatabaseMock = vi.hoisted(() => vi.fn(() => ({}) as unknown as Database))
const alertErrorMock = vi.hoisted(() => vi.fn())
const alertConfirmMock = vi.hoisted(() => vi.fn(async (_message: string) => true))
/** The busy kinds and in-flight kinds seen at each native command. */
const busySeen = vi.hoisted(() => ({ rows: [] as { command: string, kinds: string[], inFlight: string[] }[] }))

vi.mock('src/ts/process/memory/measureFlag', async (importOriginal) => ({
    ...await importOriginal<typeof import('src/ts/process/memory/measureFlag')>(),
    get MEASURE() {
        return flags.measure
    },
}))

vi.mock(import('src/ts/reloadGuard'), () => ({
    markAppInitiatedReload: () => { },
    isAppInitiatedReload: () => false,
}) as unknown as typeof import('src/ts/reloadGuard'))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => { }),
            removeItem: vi.fn(async () => { }),
            keys: vi.fn(async () => []),
        }),
    },
}))

vi.mock(import('src/ts/model/modellist'), () => ({
    getModelInfo: vi.fn(),
}) as unknown as typeof import('src/ts/model/modellist'))

vi.mock(import('src/ts/platform'), () => ({
    get isTauri() { return platformBox.isTauri },
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock('@tauri-apps/plugin-os', () => ({ type: () => osBox.os }))

vi.mock('@tauri-apps/plugin-fs', () => ({
    ...fakeFs.module,
    remove: async (path: string, options?: unknown) => {
        if (path.startsWith('content://')) {
            removeLog.paths.push(path)
            throw new Error('the file-system guard refuses remove of a document')
        }
        return await (fakeFs.module.remove as (path: string, options?: unknown) => Promise<void>)(path, options)
    },
    writeFile: async (path: string, data: Uint8Array, options?: { createNew?: boolean, baseDir?: number }) => {
        if (path === DESKTOP_PATH) {
            return
        }
        await fakeFs.module.writeFile(path, data, options)
    },
}))

vi.mock('@tauri-apps/plugin-process', () => ({
    relaunch: vi.fn(async () => { }),
}))

vi.mock('@tauri-apps/plugin-dialog', () => ({
    save: vi.fn(async () => dialog.path),
}))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: getDatabaseMock,
    setDatabase: vi.fn(),
    presetTemplate: { name: 'test-preset' },
    defaultSdDataFunc: vi.fn(() => ({})),
    appVer: 'test',
    appSubVer: 'test',
    getCurrentCharacter: vi.fn(),
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: {} as unknown as Database },
    selectedCharID: writable(-1),
    selIdState: { selId: -1 },
    alertStore: writable({ type: 'none', msg: '' }),
    MobileGUI: writable(false),
    botMakerMode: writable(false),
    loadedStore: writable(false),
    LoadingStatusState: { text: '' },
    ReloadGUIPointer: writable(0),
    bodyIntercepterStore: writable(null),
    savingStoppedReason: writable(null),
}) as unknown as typeof import('src/ts/stores.svelte'))

vi.mock(import('src/ts/alert'), () => ({
    alertClear: vi.fn(),
    alertConfirm: alertConfirmMock,
    alertError: alertErrorMock,
    alertWait: vi.fn(),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
    alertToast: vi.fn(),
    alertInput: vi.fn(),
    alertNormalWait: vi.fn(async () => { }),
    alertAddCharacter: vi.fn(),
    alertStore: writable({ type: 'none', msg: '' }),
    waitAlert: vi.fn(async () => { }),
}))

vi.mock(import('src/ts/util'), () => ({
    changeFullscreen: vi.fn(),
    checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
    sleep: vi.fn(async () => { }),
    sleepForever: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/util'))

vi.mock('@tauri-apps/api/core', () => ({
    convertFileSrc: vi.fn((p: string) => p),
    invoke: async (command: string, args?: unknown, options?: unknown) => {
        hooks.onInvoke?.(command, args)
        if (command.startsWith('native_export_')) {
            busySeen.rows.push({ command, kinds: busyKinds(), inFlight: inFlightKinds() })
        }
        const forced = hooks.override?.(command, args)
        if (forced !== undefined) {
            if ('value' in forced) {
                nativeFake.log.push({ seq: nativeFake.log.length, command, summary: {}, requestBytes: 0, responseBytes: 0, assetBytes: [] })
                return forced.value
            }
            if ('throws' in forced) {
                nativeFake.log.push({ seq: nativeFake.log.length, command, summary: {}, requestBytes: 0, responseBytes: 0, assetBytes: [], rejected: String(forced.throws) })
                throw forced.throws
            }
            await nativeFake.invoke(command, args, options as { headers?: Record<string, string> } | undefined)
            throw forced.realThenThrows
        }
        if (command === 'export_append_b64') {
            const { uri, data, create, last } = args as { uri: string, data: string, create: boolean, last: boolean }
            const bytes = new Uint8Array(Buffer.from(data, 'base64'))
            nativeFake.log.push({ seq: nativeFake.log.length, command, summary: { uri, last }, requestBytes: bytes.length, responseBytes: 0, assetBytes: [] })
            if (create) {
                appendBox.chunks.length = 0
            }
            appendBox.calls.push({ uri, create, last, bytes: bytes.length })
            appendBox.chunks.push(bytes)
            const total = appendBox.chunks.reduce((n, chunk) => n + chunk.length, 0)
            return { written: bytes.length, synced: true, ...(last ? { reopenSize: total } : {}) }
        }
        return await nativeFake.invoke(command, args, options as { headers?: Record<string, string> } | undefined)
    },
}))

vi.mock('@tauri-apps/api/path', () => ({
    appDataDir: vi.fn(async () => '/appdata'),
    join: vi.fn(async (...p: string[]) => p.join('/')),
    basename: vi.fn(async (p: string) => p.split('/').pop()),
}))

vi.mock('@tauri-apps/plugin-shell', () => ({
    open: vi.fn(async () => { }),
}))

vi.mock('@tauri-apps/api/webviewWindow', () => ({
    getCurrentWebviewWindow: vi.fn(() => ({
        listen: vi.fn(),
        setTitle: vi.fn(),
    })),
}))

vi.mock('@tauri-apps/plugin-http', () => ({
    fetch: vi.fn(async () => new Response(null, { status: 404 })),
}))

vi.mock('@tauri-apps/api/event', () => ({
    listen: vi.fn(async () => vi.fn()),
}))

vi.mock(import('src/ts/update'), () => ({
    checkRisuUpdate: vi.fn(async () => { }),
}))

vi.mock(import('src/ts/plugins/plugins.svelte'), () => ({
    loadPlugins: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/plugins/plugins.svelte'))

vi.mock(import('src/ts/parser/parser.svelte'), () => ({
    hasher: vi.fn((s: string) => s),
}) as unknown as typeof import('src/ts/parser/parser.svelte'))

vi.mock(import('src/ts/characterCards'), () => ({
    characterURLImport: vi.fn(),
    hubURL: 'https://example.invalid',
}) as unknown as typeof import('src/ts/characterCards'))

vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({
    registerDbChangeEffects: vi.fn(),
}) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))

vi.mock(import('src/ts/storage/autoStorage'), () => ({
    AutoStorage: class {
        getItem = vi.fn(async () => null)
        setItem = vi.fn(async () => { })
        keys = vi.fn(async () => [])
        removeItem = vi.fn(async () => { })
    },
}) as unknown as typeof import('src/ts/storage/autoStorage'))

vi.mock(import('src/ts/gui/animation'), () => ({
    updateAnimationSpeed: vi.fn(),
}) as unknown as typeof import('src/ts/gui/animation'))

vi.mock(import('src/ts/gui/colorscheme'), () => ({
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('src/ts/gui/colorscheme'))

vi.mock(import('src/ts/observer.svelte'), () => ({
    startObserveDom: vi.fn(),
}) as unknown as typeof import('src/ts/observer.svelte'))

vi.mock(import('src/ts/gui/guisize'), () => ({
    updateGuisize: vi.fn(),
}) as unknown as typeof import('src/ts/gui/guisize'))

vi.mock(import('src/ts/characters'), () => ({
    updateLorebooks: vi.fn((v: unknown) => v),
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/hotkey'), () => ({
    initMobileGesture: vi.fn(),
}) as unknown as typeof import('src/ts/hotkey'))

vi.mock(import('src/ts/process/modules'), () => ({
    moduleUpdate: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/process/modules'))

vi.mock(import('src/ts/process/coldstorage.svelte'), async () => {
    const { getColdStorageBackupKey } = await import('src/ts/process/coldstorageData')
    return {
        collectColdStorageBackupPayloads: vi.fn(async () => ({ payloads: [], missingKeys: [], invalidKeys: [] })),
        readColdStorageItem: vi.fn(async () => ({ status: 'missing' })),
        confirmIncompleteColdStorageOperation: vi.fn(async () => true),
        getColdStorageBackupKey,
        getColdStorageItem: vi.fn(async () => null),
        isColdStorageBackupData: vi.fn(() => true),
        setColdStorageItem: vi.fn(async () => true),
    } as unknown as typeof import('src/ts/process/coldstorage.svelte')
})

//#endregion

import { SaveLocalBackup } from 'src/ts/drive/backuplocal'
import { dbWriteLock } from 'src/ts/globalApi.svelte'
import { resetTaskHostForTests, setTaskClockForTests, taskHostView } from 'src/ts/alertTask.svelte'
import { CHUNK_MAX, WRITE_CHUNK_BYTES, resetByteTransportForTests } from 'src/ts/storage/tauriByteTransport'
import { resetAssetBatchAvailabilityForTests } from 'src/ts/storage/tauriAssetBatch'
import { busyKinds, resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { inFlightKinds } from 'src/ts/process/inFlightWork'
import { downloadNotice } from 'src/ts/exportNotice'
import { language } from 'src/lang'
import { collectColdStorageBackupPayloads } from 'src/ts/process/coldstorage.svelte'
import { setNativeExportJob } from 'src/ts/drive/nativeExport'
import type { ExportOutcome } from 'src/ts/drive/operationEnd'
import { injectRestoreStore } from './restoreSupport'
import { createTauriFilesStore } from 'src/ts/storage/store/tauriFilesStore'
import { createNativeExportFake, STAGING_DIR } from './nativeExportFake'

const nativeFake = createNativeExportFake({ fs: fakeFs, desktop })

//#region helpers

const KNOB_KEY = 'risu-measure-native-export'

function patterned(size: number, seed: number): Uint8Array {
    const out = new Uint8Array(size)
    let state = (seed * 2654435761) >>> 0 || 1
    for (let i = 0; i < size; i++) {
        state ^= state << 13
        state >>>= 0
        state ^= state >>> 17
        state ^= state << 5
        state >>>= 0
        out[i] = state & 0xff
    }
    return out
}

function same(actual: Uint8Array | null | undefined, expected: Uint8Array | null | undefined): boolean {
    return actual !== null && actual !== undefined && expected !== null && expected !== undefined && Buffer.compare(Buffer.from(actual), Buffer.from(expected)) === 0
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
    let at = 0
    for (const part of parts) {
        out.set(part, at)
        at += part.length
    }
    return out
}

/** The entries of a backup file in order (u32 name length, name, u32 data length, data; little-endian). */
function entriesOf(bytes: Uint8Array): { name: string, data: Uint8Array }[] {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const out: { name: string, data: Uint8Array }[] = []
    let offset = 0
    while (offset + 4 <= bytes.length) {
        const nameLength = view.getUint32(offset, true)
        offset += 4
        const name = new TextDecoder().decode(bytes.subarray(offset, offset + nameLength))
        offset += nameLength
        const dataLength = view.getUint32(offset, true)
        offset += 4
        out.push({ name, data: bytes.subarray(offset, offset + dataLength) })
        offset += dataLength
    }
    return out
}

interface PlantedAsset { key: string, bytes: Uint8Array }

function plantSmall(): PlantedAsset[] {
    const exported = [
        { key: 'assets/a1.png', bytes: patterned(600, 1) },
        { key: 'assets/a2.mp3', bytes: patterned(40_000, 2) },
    ]
    for (const asset of exported) {
        fakeFs.plant(asset.key, asset.bytes)
        nativeFake.watchAsset(asset.key, asset.bytes)
    }
    return exported
}

function nativeCommandsCalled(): string[] {
    return nativeFake.commands().filter((command) => command.startsWith('native_export_'))
}

function setKnob(value: string | null): void {
    if (value === null) {
        localStorage.removeItem(KNOB_KEY)
    } else {
        localStorage.setItem(KNOB_KEY, value)
    }
}

async function exportNow(): Promise<ExportOutcome> {
    return await SaveLocalBackup()
}

/** The file the Android JS route built through `export_append_b64`: every given asset byte-exact, the database once and last. */
function expectValidJsFile(exported: readonly PlantedAsset[]): void {
    const entries = entriesOf(concat(appendBox.chunks))
    expect(entries.filter((entry) => entry.name === 'database.risudat')).toHaveLength(1)
    expect(entries[entries.length - 1].name).toBe('database.risudat')
    expect(entries.slice(0, -1).map((entry) => entry.name).sort()).toEqual(exported.map((asset) => asset.key.slice('assets/'.length)).sort())
    for (const asset of exported) {
        expect(same(entries.find((entry) => entry.name === asset.key.slice('assets/'.length))?.data, asset.bytes), asset.key).toBe(true)
    }
}

function fileOutcomeOf(outcome: ExportOutcome): string | null {
    return outcome.status === 'failed' ? outcome.file : null
}

const coldCollect = vi.mocked(collectColdStorageBackupPayloads)

/**
 * The JS route fails in its late cold-storage collection, which follows its asset loop and precedes its first put (the
 * writer buffers the small assets): the failure a hand-over has to report as touched or untouched. The native route never
 * reads an asset through the bridge, so the first asset read marks the start of the JS route.
 */
function failJsRouteBeforeFirstPut(): void {
    let jsRoute = false
    const previous = hooks.override
    hooks.override = (command, args) => {
        if (command === 'get_assets_batch' || command === 'read_range') {
            jsRoute = true
        }
        return previous?.(command, args)
    }
    coldCollect.mockImplementation(async () => {
        if (jsRoute) {
            throw new Error('the late collection failed')
        }
        return { payloads: [], missingKeys: [], invalidKeys: [] }
    })
}

function resetHooks(): void {
    hooks.override = null
    hooks.onInvoke = null
    coldCollect.mockImplementation(async () => ({ payloads: [], missingKeys: [], invalidKeys: [] }))
}

//#endregion

let dbWriteLockSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
    resetTaskHostForTests()
    platformBox.isTauri = true
    osBox.os = 'android'
    flags.measure = true
    dialog.path = DOCUMENT_URI
    appBoxReset()
    removeLog.paths.length = 0
    busySeen.rows.length = 0
    desktop.reset()
    nativeFake.reset()
    resetByteTransportForTests()
    resetAssetBatchAvailabilityForTests()
    fakeFs.reset()
    fakeFs.directories.add('assets')
    setNativeExportJob(false)
    alertErrorMock.mockReset()
    alertConfirmMock.mockReset()
    alertConfirmMock.mockImplementation(async () => true)
    vi.spyOn(console, 'error').mockImplementation(() => { })
    injectRestoreStore(createTauriFilesStore({ platform: 'posix' }))
    getDatabaseMock.mockImplementation(() => ({ characters: [], personas: [], characterOrder: [], botPresets: [], username: 't1b-user' }) as unknown as Database)
    dbWriteLockSpy = vi.spyOn(dbWriteLock, 'acquire').mockResolvedValue(() => { })
    resetHooks()
    setKnob(null)
    let tick = 0
    setTaskClockForTests({ now: () => (tick += 1000), setTimeout: (run, ms) => setTimeout(run, ms), clearTimeout: (timer) => clearTimeout(timer), hidden: () => false })
})

function appBoxReset(): void {
    appendBox.calls.length = 0
    appendBox.chunks.length = 0
}

afterEach(() => {
    resetBusyActionsForTest()
    dbWriteLockSpy.mockRestore()
    vi.restoreAllMocks()
    setTaskClockForTests(null)
    setKnob(null)
    resetHooks()
})

describe('an Android export through the native export commands (T1-B)', () => {
    // Regression reproducer: on the base the Android page always ran the JS route, which reads every asset through the bridge
    // and writes the document through `export_append_b64`; no `native_export_open_uri` was ever called.
    test('T1-B: opens the document by URI, stages only through write_chunk, and moves no asset byte or append call', async () => {
        const exported = plantSmall()
        // A database whose encoding is larger than one Android chunk, so the chunk size of the staging writer shows in the call log.
        const bulk = patterned(18 * 1024 * 1024, 9)
        getDatabaseMock.mockImplementation(() => ({ characters: [], personas: [], characterOrder: [], botPresets: [], bulkBytes: bulk }) as unknown as Database)
        setKnob('android')

        const outcome = await exportNow()

        const log = nativeFake.log
        const at = (match: (call: (typeof log)[number]) => boolean): number => log.findIndex(match)
        const job = nativeFake.lastJob()
        const order = {
            open: at((call) => call.command === 'native_export_open_uri'),
            dbWrite: at((call) => call.command === 'write_chunk' && call.summary.key === `${STAGING_DIR}${job}-db.bin`),
            seal: at((call) => call.command === 'native_export_seal'),
            keys: at((call) => call.command === 'native_export_keys'),
            pieceWrite: at((call) => call.command === 'write_chunk' && call.summary.key === `${STAGING_DIR}${job}-p0.bin`),
            take: at((call) => call.command === 'native_export_take'),
            start: at((call) => call.command === 'native_export_start'),
        }
        expect(Object.values(order).every((index) => index >= 0), `every step is in the log: ${JSON.stringify(order)}`).toBe(true)
        expect(Object.values(order), `the steps are in order: ${JSON.stringify(order)}`).toEqual([...Object.values(order)].sort((x, y) => x - y))
        expect(job, 'the open call returned a job').not.toBeNull()
        expect(nativeFake.callsOf('native_export_open_uri')[0].summary.uri).toBe(DOCUMENT_URI)
        expect(nativeFake.callsOf('native_export_open_path')).toHaveLength(0)

        expect(outcome.status).toBe('saved')
        expect(nativeFake.callsOf('export_append_b64')).toHaveLength(0)
        expect(nativeFake.callsOf('get_assets_batch')).toHaveLength(0)
        expect(nativeFake.callsWithAssetBytes().map((call) => `${call.command} ${JSON.stringify(call.assetBytes)}`)).toEqual([])

        // Page bytes reach staging only through write_chunk, each decoded chunk within the Android chunk size; no other command carries any.
        // The staging writer hands the chunked writer buffers of CHUNK_MAX, so a database larger than one buffer shows full CHUNK_MAX chunks (a smaller chunk size of the staging writer would not).
        const chunks = nativeFake.callsOf('write_chunk')
        expect(chunks.length).toBeGreaterThanOrEqual(2)
        for (const call of chunks) {
            expect(String(call.summary.key).startsWith(STAGING_DIR), String(call.summary.key)).toBe(true)
            expect(call.requestBytes).toBeLessThanOrEqual(WRITE_CHUNK_BYTES)
        }
        const dbChunks = chunks.filter((call) => call.summary.key === `${STAGING_DIR}${job}-db.bin`).map((call) => call.requestBytes)
        expect(dbChunks.length, JSON.stringify(dbChunks)).toBeGreaterThanOrEqual(2)
        expect(Math.max(...dbChunks), JSON.stringify(dbChunks)).toBe(CHUNK_MAX)
        const carrying = log.filter((call) => call.command !== 'write_chunk' && call.requestBytes > 0).map((call) => call.command)
        expect(carrying).toEqual([])

        // The document Rust left holds every asset and the database last, once.
        const entries = entriesOf(nativeFake.outputBytes() ?? new Uint8Array(0))
        expect(entries.filter((entry) => entry.name === 'database.risudat')).toHaveLength(1)
        expect(entries[entries.length - 1].name).toBe('database.risudat')
        expect(entries.slice(0, -1).map((entry) => entry.name).sort()).toEqual(exported.map((asset) => asset.key.slice('assets/'.length)).sort())
        expect(nativeFake.outputPath()).toBe(DOCUMENT_URI)
    })
})

describe('the shipped default on Android (T2-B)', () => {
    // Regression reproducer: on the base a build without the measurement knob always ran the JS route.
    test.each([
        ['MEASURE false, no knob', false, null],
        ['MEASURE false, knob android,refuse-open (ignored outside a measurement build)', false, 'android,refuse-open'],
        ['MEASURE false, knob android,reject-staging (ignored outside a measurement build)', false, 'android,reject-staging'],
        ['MEASURE false, knob refuse-open', false, 'refuse-open'],
        ['MEASURE true, no knob', true, null],
        ['MEASURE true, knob android (a no-op)', true, 'android'],
        ['MEASURE true, wrong knob', true, 'on'],
        ['MEASURE true, knob in the wrong case', true, 'Android'],
    ] as const)('T2-B: %s runs the native route and moves no asset byte through export_append_b64', async (_name, measure, knob) => {
        flags.measure = measure
        setKnob(knob)
        const exported = plantSmall()

        const outcome = await exportNow()

        expect(outcome.status).toBe('saved')
        expect(nativeCommandsCalled()).toContain('native_export_open_uri')
        expect(nativeFake.callsOf('export_append_b64')).toHaveLength(0)
        const entries = entriesOf(nativeFake.outputBytes() ?? new Uint8Array(0))
        expect(entries.slice(0, -1).map((entry) => entry.name).sort()).toEqual(exported.map((asset) => asset.key.slice('assets/'.length)).sort())
    })

    // Measurement-only switches: refuse-open and reject-staging act only in a measurement build, and alone (without android).
    test.each([
        ['refuse-open', 'refuse-open', []],
        ['reject-staging', 'reject-staging', ['native_export_open_uri', 'native_export_close']],
    ] as const)('T2-B: a measurement build with knob %s alone takes the refusal branch and the JS route writes a valid file', async (_name, knob, commands) => {
        flags.measure = true
        setKnob(knob)
        const exported = plantSmall()

        const outcome = await exportNow()

        expect(outcome.status).toBe('saved')
        expect(nativeCommandsCalled()).toEqual(commands)
        expectValidJsFile(exported)
    })
})

describe('the document arm and its fences (T11-B)', () => {
    test('T11-B (a): a rejected database staging closes the job released, then the JS route truncates and writes the document', async () => {
        const exported = plantSmall()
        setKnob('android,reject-staging')

        const outcome = await exportNow()

        expect(outcome.status).toBe('saved')
        expect(nativeCommandsCalled()).toEqual(['native_export_open_uri', 'native_export_close'])
        expect(nativeFake.currentJob()).toBeNull()
        expect(appendBox.calls[0].create).toBe(true)
        expect(appendBox.calls[0].uri).toBe(DOCUMENT_URI)
        expectValidJsFile(exported)
        expect(taskHostView()?.result?.summary).toEqual([downloadNotice(language.rtbExportSaved)])
        expect(alertErrorMock).not.toHaveBeenCalled()
        expect(removeLog.paths).toEqual([])
    })

    test.each([
        ['busy', { refused: 'busy' }],
        ['notEmpty', { refused: 'notEmpty' }],
    ] as const)('T11-B (e): a close that answers %s after the in-window trigger aborts the job and never starts the JS route', async (_name, answer) => {
        plantSmall()
        setKnob('android,reject-staging')
        nativeFake.knobs.closeAnswer = answer

        const outcome = await exportNow()

        expect(outcome.status).toBe('failed')
        expect(nativeFake.callsOf('native_export_abort')).toHaveLength(1)
        expect(nativeFake.callsOf('export_append_b64')).toHaveLength(0)
        expect(appendBox.calls).toEqual([])
        expect(fileOutcomeOf(outcome)).toBe('kept')
        expect(taskHostView()?.failure?.detail).toBeTruthy()
    })

    test('T11-B (e): a close that rejects after the in-window trigger aborts the job and never starts the JS route', async () => {
        plantSmall()
        setKnob('android,reject-staging')
        hooks.override = (command) => (command === 'native_export_close' ? { throws: 'the blocking task failed' } : undefined)

        const outcome = await exportNow()

        expect(outcome.status).toBe('failed')
        expect(nativeFake.callsOf('native_export_abort')).toHaveLength(1)
        expect(nativeFake.callsOf('export_append_b64')).toHaveLength(0)
        expect(appendBox.calls).toEqual([])
        expect(fileOutcomeOf(outcome)).toBe('kept')
    })

    // The document was truncated by the open, so a JS failure before its first write still reports it kept: the remove is
    // attempted and the Android file-system guard refuses it.
    test('T11-B (f): a JS failure right after a released fallback reports the document kept, not untouched', async () => {
        plantSmall()
        setKnob('android,reject-staging')
        failJsRouteBeforeFirstPut()

        const outcome = await exportNow()

        expect(outcome.status).toBe('failed')
        expect(nativeCommandsCalled()).toEqual(['native_export_open_uri', 'native_export_close'])
        expect(appendBox.calls).toEqual([])
        expect(removeLog.paths).toEqual([DOCUMENT_URI])
        expect(fileOutcomeOf(outcome)).toBe('kept')
    })

    test.each([
        ['kept', 'kept'],
        ['none', 'untouched'],
    ] as const)('T11-B (r): an open refused with touched %s makes a JS failure before its first write report %s', async (touched, expected) => {
        plantSmall()
        setKnob('android')
        nativeFake.knobs.refuseOpen = { reason: 'open-failed', touched }
        failJsRouteBeforeFirstPut()

        const outcome = await exportNow()

        expect(outcome.status).toBe('failed')
        expect(nativeCommandsCalled()).toEqual(['native_export_open_uri'])
        expect(fileOutcomeOf(outcome)).toBe(expected)
        expect(removeLog.paths).toEqual(touched === 'kept' ? [DOCUMENT_URI] : [])
    })

    // Compatibility guard: the touched claim after a rejected open leaves the truncation in place, so the JS route's first
    // append still creates the document from scratch.
    test('T11-B (j) guard: a rejected open invoke with boot none runs the JS route, whose first append truncates', async () => {
        const exported = plantSmall()
        setKnob('android')
        hooks.override = (command) => command === 'native_export_open_uri' ? { throws: 'the export task failed: panicked' } : undefined

        const outcome = await exportNow()

        expect(outcome.status).toBe('saved')
        expect(nativeCommandsCalled()).toEqual(['native_export_open_uri', 'native_export_boot'])
        expect(appendBox.calls[0].create).toBe(true)
        expect(appendBox.calls.filter((call) => call.create)).toHaveLength(1)
        expectValidJsFile(exported)
    })
    // A rejected open invoke with an empty slot runs the JS route, but the `wt` open may have run first, so the document
    // counts as touched: a JS failure before its first write attempts the remove and reports it kept.
    test('T11-B (j): a rejected open invoke with boot none makes a JS failure before its first write report kept', async () => {
        plantSmall()
        setKnob('android')
        hooks.override = (command) => command === 'native_export_open_uri' ? { throws: 'the export task failed: panicked' } : undefined
        failJsRouteBeforeFirstPut()

        const outcome = await exportNow()

        expect(outcome.status).toBe('failed')
        expect(nativeCommandsCalled()).toEqual(['native_export_open_uri', 'native_export_boot'])
        expect(appendBox.calls).toEqual([])
        expect(removeLog.paths).toEqual([DOCUMENT_URI])
        expect(fileOutcomeOf(outcome)).toBe('kept')
    })

    // Compatibility guard: the refusal that touched nothing runs the JS route over the untouched document.
    test('T11-B (r): an open refused with touched none runs the JS route and says nothing about it', async () => {
        const exported = plantSmall()
        setKnob('android')
        nativeFake.knobs.refuseOpen = { reason: 'target', touched: 'none' }

        const outcome = await exportNow()

        expect(outcome.status).toBe('saved')
        expect(nativeCommandsCalled()).toEqual(['native_export_open_uri'])
        expectValidJsFile(exported)
        expect(taskHostView()?.result?.summary).toEqual([downloadNotice(language.rtbExportSaved)])
    })

    test('knob refuse-open: the page takes the refusal branch without calling any open, and the JS route writes a valid file', async () => {
        const exported = plantSmall()
        setKnob('android,refuse-open')

        const outcome = await exportNow()

        expect(outcome.status).toBe('saved')
        expect(nativeCommandsCalled()).toEqual([])
        expect(appendBox.calls[0].create).toBe(true)
        expectValidJsFile(exported)
        expect(alertErrorMock).not.toHaveBeenCalled()
    })

    test('knob refuse-open: a JS failure before its first write reports the document untouched', async () => {
        plantSmall()
        setKnob('android,refuse-open')
        failJsRouteBeforeFirstPut()

        const outcome = await exportNow()

        expect(outcome.status).toBe('failed')
        expect(nativeCommandsCalled()).toEqual([])
        expect(fileOutcomeOf(outcome)).toBe('untouched')
    })
})

describe('keep-alive and the arm pick', () => {
    // The Android keep-alive service reads the in-flight `busy` kind, which a live `backupSave` busy entry feeds.
    test('T20: the native route runs inside a live backupSave busy entry from the open to the close', async () => {
        plantSmall()
        setKnob('android')

        const outcome = await exportNow()

        expect(outcome.status).toBe('saved')
        const commands = busySeen.rows.map((row) => row.command)
        expect(commands[0]).toBe('native_export_open_uri')
        expect(commands).toContain('native_export_close')
        for (const row of busySeen.rows) {
            expect(row.kinds, row.command).toContain('backupSave')
            expect(row.inFlight, row.command).toContain('busy')
        }
        expect(busyKinds()).toEqual([])
    })

    // Compatibility guard (stage A behaviour): a desktop path writer opens by path, whatever the knob says.
    test('T21: a desktop path writer calls native_export_open_path only', async () => {
        osBox.os = 'windows'
        resetByteTransportForTests()
        dialog.path = DESKTOP_PATH
        setKnob('android')
        plantSmall()

        const outcome = await exportNow()

        expect(outcome.status).toBe('saved')
        expect(nativeFake.callsOf('native_export_open_path')).toHaveLength(1)
        expect(nativeFake.callsOf('native_export_open_uri')).toHaveLength(0)
    })
})
