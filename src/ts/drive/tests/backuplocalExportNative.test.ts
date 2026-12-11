// @vitest-environment happy-dom

/**
 * `SaveLocalBackup` (`src/ts/drive/backuplocal.ts`) on a desktop page whose Tauri side is `nativeExportFake.ts`: an
 * in-memory model of the native export commands (`native_export_*`) over the desktop transport fake and the file model of
 * `tauriFsFake.ts`. The page's own asset listing, batched reads, chunked staging writes and restore run for real.
 *
 * T1 (regression reproducer for the native export route): an export of a synthetic database and assets, among them a
 * pack asset (never exported) and one asset above the confirmed oversize limit (left out), moves no asset byte across the
 * bridge, runs the native commands in the order open, stage database, seal, keys, stage page piece, take, start, and
 * encodes the database before the seal and before any chunk write. The file the native side leaves restores through the
 * real `LoadLocalBackup` with every exported asset and the database, `database.risudat` last and once. A mocked command is
 * not evidence about the native backend; the Rust side is covered by the `native_export` tests of `src-tauri`.
 *
 * On a build without the native commands the fake answers each `native_export_*` command as Tauri answers an unregistered
 * one; the export then runs through the JS route, the asset reads show asset bytes in the call log, and the order
 * assertions fail on the absent commands. The restore leg is a compatibility guard: it holds on both routes.
 */
import { describe, test, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from 'src/ts/storage/database.svelte'

//#region module mocks

const platformBox = vi.hoisted(() => {
    // globalApi.svelte.ts reads navigator.locks once, at module evaluation.
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true })
    return { isTauri: true }
})
const BACKUP_PATH = vi.hoisted(() => 'C:/t1-backups/t1-backup.bin')
const backupSink = vi.hoisted(() => ({ writes: [] as Uint8Array[] }))
const osBox = vi.hoisted(() => ({ os: 'windows' }))
/** While set, the batched asset write command answers as a build whose raw bodies do not arrive, so the restore writes per entry. */
const restoreBox = vi.hoisted(() => ({ active: false }))
/** What a scenario changes about the page's calls; every field is reset by the scenario blocks. */
const hooks = vi.hoisted(() => ({
    /** Replaces the answer of a command: a value, a rejection, or the real answer followed by a rejection (a lost reply). */
    override: null as null | ((command: string, args: unknown) => { value: unknown } | { throws: unknown } | { realThenThrows: unknown } | undefined),
    /** Called before every invoke. */
    onInvoke: null as null | ((command: string, args: unknown) => void),
    /** The size at which the page cuts a staged page-entry piece (the plan's 32 MiB, smaller so a test needs few bytes). */
    pieceBytes: 32 * 1024 * 1024,
    /** The plugin file writer rejects writes to the backup path. */
    failJsWrites: false,
    /** Stub entries `collectBackupColdStorage` is given, in place of what the library holds. */
    stubs: null as null | { uuid: string, name: string, backupName: string, rawLength: number, packed: Uint8Array }[],
}))
const fakeFs = await vi.hoisted(async () => (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true }))
const desktop = await vi.hoisted(async () => (await import('src/ts/storage/tests/tauriDesktopFake')).createDesktopInvoke(fakeFs, { cap: 4 * 1024 * 1024 }))
const getDatabaseMock = vi.hoisted(() => vi.fn(() => ({}) as unknown as Database))
const setDatabaseMock = vi.hoisted(() => vi.fn())
const alertErrorMock = vi.hoisted(() => vi.fn())
const alertConfirmMock = vi.hoisted(() => vi.fn(async (_message: string) => true))
/** The page's own phase notes, in order, with the call-log row each one landed at. */
const phaseNotes = vi.hoisted(() => ({ notes: [] as { phase: string, at: number }[], mark: null as ((name: string) => number) | null }))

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
    writeFile: async (path: string, data: Uint8Array, options?: { createNew?: boolean, baseDir?: number }) => {
        if (path === BACKUP_PATH) {
            if (hooks.failJsWrites) {
                throw new Error('the plugin file writer failed')
            }
            backupSink.writes.push(data.slice())
            return
        }
        await fakeFs.module.writeFile(path, data, options)
    },
}))

vi.mock('@tauri-apps/plugin-process', () => ({
    relaunch: vi.fn(async () => { }),
}))

vi.mock('@tauri-apps/plugin-dialog', () => ({
    save: vi.fn(async () => BACKUP_PATH),
}))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: getDatabaseMock,
    setDatabase: setDatabaseMock,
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
        if (restoreBox.active && command === 'put_assets_batch') {
            throw 'not-raw: the body did not arrive as raw bytes'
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

// A clean page: the restore's save-first step returns at its clean check instead of waiting out its bound.
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({
    ...await importOriginal<typeof import('src/ts/globalApi.svelte')>(),
    isSaveClean: () => true,
}))

// The piece cut is a constant of the page; a scenario that needs a second piece lowers it instead of staging 32 MiB.
vi.mock(import('src/ts/drive/nativeExport'), async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, get EXPORT_PIECE_BYTES() { return hooks.pieceBytes } }
})

// Stub entries as the library mints them, for the scenarios about releasing and restoring them; untouched while `hooks.stubs` is null.
vi.mock(import('src/ts/drive/exportInline'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        collectBackupColdStorage: async (...args: Parameters<typeof actual.collectBackupColdStorage>) => {
            const cold = await actual.collectBackupColdStorage(...args)
            if (hooks.stubs !== null) {
                cold.stubEntries = new Map(hooks.stubs.map((entry) => [entry.uuid, entry]))
            }
            return cold
        },
        stubEntriesInTree: (characters: unknown, stubEntries: ReadonlyMap<string, MintedStubEntry>) =>
            hooks.stubs !== null ? [...stubEntries.values()] : actual.stubEntriesInTree(characters, stubEntries),
    }
})

const shell = vi.hoisted((): Store2ShellBox => ({ commits: [], events: [] }))
// The phase notes of the export are stamped into the call log, so a test can order "database encoded" against the commands.
vi.mock(import('src/ts/drive/storeImport'), async (importOriginal) => {
    const stubbed = await store2ShellMock(shell)(importOriginal)
    return {
        ...stubbed,
        noteImportPhase: (phase: string) => {
            phaseNotes.notes.push({ phase, at: phaseNotes.mark?.(`phase:${phase}`) ?? -1 })
            stubbed.noteImportPhase(phase)
        },
    }
})//#endregion

import { resetStore2ShellBox, store2ShellMock, useStore2RestorePage, type Store2ShellBox } from './store2ShellStub'
import { SaveLocalBackup, SavePartialLocalBackup, LoadLocalBackup, exportThisTabBackup } from 'src/ts/drive/backuplocal'
import { dbWriteLock } from 'src/ts/globalApi.svelte'
import { resetTaskHostForTests } from 'src/ts/alertTask.svelte'
import { resetByteTransportForTests } from 'src/ts/storage/tauriByteTransport'
import { deflateSync } from 'fflate'
import { setTaskClockForTests, taskHostView } from 'src/ts/alertTask.svelte'
import { downloadNotice } from 'src/ts/exportNotice'
import { language } from 'src/lang'
import { collectColdStorageBackupPayloads } from 'src/ts/process/coldstorage.svelte'
import { nativeBackupCard, overrideNativeExportPollSleepForTests, setNativeExportJob } from 'src/ts/drive/nativeExport'
import { nativeExportJobActive } from 'src/ts/drive/nativeExportFlag'
import { save as saveDialogMock } from '@tauri-apps/plugin-dialog'
import type { ExportOutcome } from 'src/ts/drive/operationEnd'
import type { MintedStubEntry } from 'src/ts/drive/exportInline'
import { resetAssetBatchAvailabilityForTests } from 'src/ts/storage/tauriAssetBatch'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { createTauriFilesStore } from 'src/ts/storage/store/tauriFilesStore'
import { encodeBackupEntryHeader } from 'src/ts/exportWriters'
import { createNativeExportFake, STAGING_DIR } from './nativeExportFake'
import { injectRestoreStore } from './restoreSupport'

const nativeFake = createNativeExportFake({ fs: fakeFs, desktop })
phaseNotes.mark = (name) => {
    nativeFake.mark(name)
    return nativeFake.log.length - 1
}

//#region helpers

const MIB = 1024 * 1024
/** Assets of this size or larger are left out after the oversize question; one byte less is kept. */
const LIMIT_BYTES = 8 * MIB
const PACK_KEY = `assets/tp-${'ab'.repeat(32)}.png`
const OVERSIZE_PROMPT = /\bitems? (?:is|are|in this backup)\b/

/** Seeded pseudo-random bytes: no 32-byte run of one asset occurs in another, so a watched slice names its asset alone. */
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

/** The entries of a backup file in order; the header is read with the independent layout (u32 name length, name, u32 data length). */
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

/** Five assets: three exported, one pack asset (never exported), one above the oversize limit (left out). */
function plantAssets(): { exported: PlantedAsset[], pack: PlantedAsset, over: PlantedAsset } {
    const exported = [
        { key: 'assets/a1.png', bytes: patterned(600, 1) },
        { key: 'assets/a2.mp3', bytes: patterned(40_000, 2) },
        { key: 'assets/big.bin', bytes: patterned(5 * MIB, 3) },
    ]
    const pack = { key: PACK_KEY, bytes: patterned(300, 4) }
    const over = { key: 'assets/over.bin', bytes: patterned(LIMIT_BYTES, 5) }
    for (const asset of [...exported, pack, over]) {
        fakeFs.plant(asset.key, asset.bytes)
        nativeFake.watchAsset(asset.key, asset.bytes)
    }
    return { exported, pack, over }
}

function databaseWith(fields: Record<string, unknown>): Database {
    return { characters: [], personas: [], characterOrder: [], botPresets: [], ...fields } as unknown as Database
}

/**
 * The page's database as the scenarios below need it: one character whose retained paths (`risutanium_asset_retained` rows,
 * the paths a character keeps for Undo) name every file planted under `assets/` when the export starts (a reference the
 * export's report does not name by asset, so a skipped file stays named by its key). A store2 export writes the referenced assets only, so
 * the planted files must be referenced, as a stored character references its files.
 */
function databaseReferencingPlanted(fields: Record<string, unknown>): Database {
    const names = [...fakeFs.files.keys()].filter((key) => key.startsWith('assets/')).map((key) => key.slice('assets/'.length))
    return databaseWith({ ...fields, characters: [{ chaId: 'planted-character', name: 'Planted', type: 'character', chatPage: 0, chats: [{ id: 'planted-chat', message: [], note: '', name: '', localLore: [] }], risutanium_asset_retained: names.map((name, index) => [`planted-${index}`, `assets/${name}`]) }] })
}

let capturedInput: HTMLInputElement | null = null
let createElementSpy: ReturnType<typeof vi.spyOn>
let dbWriteLockSpy: ReturnType<typeof vi.spyOn>

// msgpackr 1.10.1 passes a length past the buffer's end to `Buffer.prototype.utf8Write` for a string of 64 or more
// characters (the pack key the database now references is one), which the Node running the tests rejects; the browser build
// has no `Buffer`, so production is unaffected. Clamping the length to the room left changes no byte written.
interface Utf8Writer {
    utf8Write(this: Uint8Array, text: string, position: number, length: number): number
}
const utf8WriterProto = Buffer.prototype as unknown as Utf8Writer
const nativeUtf8Write = utf8WriterProto.utf8Write

beforeAll(() => {
    utf8WriterProto.utf8Write = function (text, position, length) {
        return nativeUtf8Write.call(this, text, position, Math.min(length, this.length - position))
    }
})

afterAll(() => { utf8WriterProto.utf8Write = nativeUtf8Write })

async function restoreBytes(bytes: Uint8Array): Promise<void> {
    LoadLocalBackup()
    const input = capturedInput
    if (!input) {
        throw new Error('LoadLocalBackup did not create a file input')
    }
    const file = new File([bytes as unknown as Uint8Array<ArrayBuffer>], 'backup.bin')
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    await (input.onchange as unknown as (ev: Event) => Promise<void>).call(input, new Event('change'))
}//#endregion

beforeEach(() => {
    resetTaskHostForTests()
    platformBox.isTauri = true
    osBox.os = 'windows'
    restoreBox.active = false
    backupSink.writes.length = 0
    phaseNotes.notes.length = 0
    desktop.reset()
    nativeFake.reset()
    resetByteTransportForTests()
    resetAssetBatchAvailabilityForTests()
    fakeFs.reset()
    fakeFs.directories.add('assets')
    setDatabaseMock.mockReset()
    alertErrorMock.mockReset()
    alertConfirmMock.mockReset()
    alertConfirmMock.mockImplementation(async () => true)
    resetStore2ShellBox(shell)
    vi.spyOn(console, 'error').mockImplementation(() => { })
    injectRestoreStore(createTauriFilesStore({ platform: 'posix' }))
    getDatabaseMock.mockImplementation(() => databaseReferencingPlanted({ username: 't1-user' }))
    dbWriteLockSpy = vi.spyOn(dbWriteLock, 'acquire').mockResolvedValue(() => { })
    capturedInput = null
    const realCreateElement = document.createElement.bind(document)
    createElementSpy = vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
        const el = realCreateElement(tag)
        if (tag === 'input') {
            capturedInput = el as HTMLInputElement
        }
        return el
    })
})

afterEach(() => {
    resetBusyActionsForTest()
    createElementSpy.mockRestore()
    dbWriteLockSpy.mockRestore()
    vi.restoreAllMocks()
})

describe('a desktop export through the native export commands', () => {
    // Regression reproducer (T1): before the native route existed, every asset was read into the page and written back
    // through the plugin file writer, so asset bytes crossed the bridge and no native_export_* command was called.
    test('T1: no asset byte crosses the bridge, the commands run in order, and the file the native side leaves restores whole', async () => {
        const { exported, pack, over } = plantAssets()
        useStore2RestorePage(createTauriFilesStore({ platform: 'posix' }))

        const outcome = await SaveLocalBackup({ limitBytes: LIMIT_BYTES })

        expect(outcome.status).toBe('saved')
        expect(alertConfirmMock.mock.calls.map((call) => String(call[0])).filter((text) => OVERSIZE_PROMPT.test(text))).toHaveLength(1)

        // (a) No invoke carries asset bytes, in either direction, and the plugin writer receives none.
        expect.soft(nativeFake.callsWithAssetBytes().map((call) => `${call.command} ${JSON.stringify(call.assetBytes)}`)).toEqual([])
        expect.soft(backupSink.writes.reduce((n, part) => n + part.length, 0), 'bytes the plugin file writer received').toBe(0)

        // (b) The command order; the staged database and the first page piece are chunked writes of the staging names.
        const log = nativeFake.log
        const at = (match: (call: (typeof log)[number]) => boolean, from = 0): number => {
            const found = log.findIndex((call, index) => index >= from && match(call))
            return found
        }
        const open = at((call) => call.command === 'native_export_open_path')
        const job = nativeFake.lastJob()
        const dbWrite = at((call) => call.command === 'write_chunk_raw' && call.summary.key === `${STAGING_DIR}${job}-db.bin`)
        const seal = at((call) => call.command === 'native_export_seal')
        const keys = at((call) => call.command === 'native_export_keys')
        const pieceWrite = at((call) => call.command === 'write_chunk_raw' && call.summary.key === `${STAGING_DIR}${job}-p0.bin`)
        const take = at((call) => call.command === 'native_export_take')
        const start = at((call) => call.command === 'native_export_start')
        const order = { open, dbWrite, seal, keys, pieceWrite, take, start }
        expect.soft(Object.values(order).every((index) => index >= 0), `every step is in the log: ${JSON.stringify(order)}`).toBe(true)
        expect.soft(Object.values(order), `the steps are in order: ${JSON.stringify(order)}`).toEqual([...Object.values(order)].sort((x, y) => x - y))
        expect.soft(job, 'the open call returned a job').not.toBeNull()

        // (c) The database is encoded before the seal and before any chunked write.
        const encoded = at((call) => call.command === 'mark:phase:export database encoded')
        const firstChunk = at((call) => call.command === 'write_chunk_raw' || call.command === 'write_chunk')
        expect.soft(encoded, 'the database encode note is in the log').toBeGreaterThanOrEqual(0)
        expect.soft(seal, 'the seal is in the log').toBeGreaterThanOrEqual(0)
        expect.soft(firstChunk, 'a chunked write is in the log').toBeGreaterThanOrEqual(0)
        expect.soft(encoded < seal && encoded < firstChunk, `encode (${encoded}) precedes seal (${seal}) and the first chunk write (${firstChunk})`).toBe(true)

        // (d) The resulting file restores through the real LoadLocalBackup (compatibility guard: it holds on either route).
        const file = nativeFake.outputBytes() ?? concat(backupSink.writes)
        const entries = entriesOf(file)
        expect(entries.map((entry) => entry.name).filter((name) => name === 'database.risudat')).toHaveLength(1)
        expect(entries[entries.length - 1].name).toBe('database.risudat')
        expect([...entries.slice(0, -1).map((entry) => entry.name)].sort()).toEqual(exported.map((asset) => asset.key.slice('assets/'.length)).sort())
        expect(entries.some((entry) => entry.name === pack.key.slice('assets/'.length) || entry.name === over.key.slice('assets/'.length))).toBe(false)
        for (const asset of exported) {
            expect(same(entries.find((entry) => entry.name === asset.key.slice('assets/'.length))?.data, asset.bytes), asset.key).toBe(true)
        }
        // The entry framing is the writer's own: a header built by the shared encoder precedes each asset body.
        const head = encodeBackupEntryHeader(new TextEncoder().encode('a1.png'), 600)
        expect(Buffer.from(file).includes(Buffer.from(head))).toBe(true)

        for (const key of [...fakeFs.files.keys()].filter((key) => key.startsWith('assets/'))) {
            fakeFs.files.delete(key)
        }
        restoreBox.active = true
        resetAssetBatchAvailabilityForTests()
        resetByteTransportForTests()
        shell.commits.length = 0
        alertErrorMock.mockClear()

        await restoreBytes(file)

        expect(alertErrorMock).not.toHaveBeenCalled()
        for (const asset of exported) {
            expect(same(fakeFs.files.get(asset.key), asset.bytes), `restored ${asset.key}`).toBe(true)
        }
        expect(fakeFs.files.has(pack.key)).toBe(false)
        expect(fakeFs.files.has(over.key)).toBe(false)
        expect(shell.commits).toHaveLength(1)
        expect((shell.commits[0].decoded as { username?: string } | null)?.username).toBe('t1-user')
    })
})

//#region native route scenarios (T2-T5, T11, T13)

const PIECE_DEFAULT = 32 * MIB
const FULL_CARD_LABELS = [language.backupStepCollect, language.backupStepSizes, language.exportStepAssets, language.backupStepInlays, language.backupStepColdData, language.backupStepDatabase, language.exportStepWrite]
const NATIVE_CARD_LABELS = nativeBackupCard().def.steps.map((step) => step.label)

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

/** A stub entry as `collectBackupColdStorage` mints it: the body raw-deflated, its length, and the name it takes in the file. */
function mintStub(index: number, size: number): { entry: MintedStubEntry, body: Uint8Array } {
    const body = patterned(size, 200 + index)
    return { entry: { uuid: `stub-uuid-${index}`, name: `Stub ${index}`, backupName: `stub-${index}.bin`, rawLength: body.length, packed: deflateSync(body, { level: 1 }) }, body }
}

async function exportNow(): Promise<ExportOutcome> {
    useStore2RestorePage(createTauriFilesStore({ platform: 'posix' }))
    return await SaveLocalBackup({ limitBytes: LIMIT_BYTES })
}

function nativeCommandsCalled(): string[] {
    return nativeFake.commands().filter((command) => command.startsWith('native_export_'))
}

function countOf(command: string): number {
    return nativeFake.callsOf(command).length
}

function fileOutcomeOf(outcome: ExportOutcome): string | null {
    return outcome.status === 'failed' ? outcome.file : null
}

/** The file the JS route wrote: every given asset byte-exact, the database once and last. */
function expectValidJsFile(exported: readonly PlantedAsset[], extraNames: readonly string[] = []): Uint8Array {
    const file = concat(backupSink.writes)
    const entries = entriesOf(file)
    expect(entries.filter((entry) => entry.name === 'database.risudat')).toHaveLength(1)
    expect(entries[entries.length - 1].name).toBe('database.risudat')
    expect(entries.slice(0, -1).map((entry) => entry.name).sort()).toEqual([...exported.map((asset) => asset.key.slice('assets/'.length)), ...extraNames].sort())
    for (const asset of exported) {
        expect(same(entries.find((entry) => entry.name === asset.key.slice('assets/'.length))?.data, asset.bytes), asset.key).toBe(true)
    }
    return file
}

function summaryOfCard(): readonly string[] | undefined {
    return taskHostView()?.result?.summary
}

function failureDetail(): string | undefined {
    return taskHostView()?.failure?.detail
}

function resetHooks(): void {
    hooks.override = null
    hooks.onInvoke = null
    hooks.pieceBytes = PIECE_DEFAULT
    hooks.failJsWrites = false
    hooks.stubs = null
    restoreColdCollect()
}

/** What a second export in one test starts from: the page and the fake as `beforeEach` leaves them, the planted files kept. */
function startSecondRun(): void {
    backupSink.writes.length = 0
    nativeFake.reset()
    resetHooks()
    resetByteTransportForTests()
    resetAssetBatchAvailabilityForTests()
    resetTaskHostForTests()
    resetBusyActionsForTest()
    resetStore2ShellBox(shell)
    alertErrorMock.mockClear()
    fakeFs.removeLog.length = 0
}

interface CardSample { command: string, id: number | undefined, labels: string[], index: number }

function sampleCards(into: CardSample[]): void {
    hooks.onInvoke = (command) => {
        const view = taskHostView()
        into.push({ command, id: view?.id, labels: view === null ? [] : view.steps.map((step) => step.label ?? ''), index: view?.stepIndex ?? -1 })
    }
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

function restoreColdCollect(): void {
    coldCollect.mockImplementation(async () => ({ payloads: [], missingKeys: [], invalidKeys: [] }))
}

function useTickingTaskClock(): void {
    let tick = 0
    setTaskClockForTests({ now: () => (tick += 1000), setTimeout: (run, ms) => setTimeout(run, ms), clearTimeout: (timer) => clearTimeout(timer), hidden: () => false })
}

describe('the native route and its refusals (T2)', () => {
    beforeEach(() => {
        resetHooks()
        useTickingTaskClock()
    })

    afterEach(() => {
        resetHooks()
        setTaskClockForTests(null)
    })

    // Compatibility guard (T2): the JS route is the answer to every refusal, and the person is told nothing about it.
    test.each([
        ['busy', 'none'], ['path', 'none'], ['staging', 'none'], ['platform', 'none'], ['in-scope', 'none'], ['open-failed', 'none'], ['open-failed', 'kept'],
    ] as const)('T2: an open refused as %s (touched %s) runs the JS route and says nothing about it', async (reason, touched) => {
        const exported = plantSmall()
        nativeFake.knobs.refuseOpen = { reason, touched }
        const outcome = await exportNow()
        expect(outcome.status).toBe('saved')
        expect(nativeCommandsCalled()).toEqual(['native_export_open_path'])
        expectValidJsFile(exported)
        expect(nativeFake.callsWithAssetBytes().length, 'the JS route reads the assets through the bridge').toBeGreaterThan(0)
        expect(summaryOfCard()).toEqual([downloadNotice(language.rtbExportSaved)])
        expect(taskHostView()?.steps.map((step) => step.label)).toEqual(FULL_CARD_LABELS)
        expect(alertErrorMock).not.toHaveBeenCalled()
    })

    test('T2: a key list over the bound is an in-window refusal: the job is closed released, nothing is taken, the JS route writes the file', async () => {
        const exported = plantSmall()
        nativeFake.knobs.keysOverBound = true
        const outcome = await exportNow()
        expect(outcome.status).toBe('saved')
        expect(nativeCommandsCalled()).toEqual(['native_export_open_path', 'native_export_seal', 'native_export_keys', 'native_export_close'])
        expect(nativeFake.currentJob()).toBeNull()
        expectValidJsFile(exported)
        expect(summaryOfCard()).toEqual([downloadNotice(language.rtbExportSaved)])
    })

    // The orchestrator's rulings: no answer is a refusal `unavailable`; a rejected open consults `boot`.
    test.each([[undefined], [null]])('T2: an open that answers %s is a refusal that touched nothing, so the JS route runs', async (answer) => {
        const exported = plantSmall()
        hooks.override = (command) => (command === 'native_export_open_path' ? { value: answer } : undefined)
        const outcome = await exportNow()
        expect(outcome.status).toBe('saved')
        expect(nativeCommandsCalled()).toEqual(['native_export_open_path'])
        expectValidJsFile(exported)
    })

    test('T2: a rejected open whose boot says none runs the JS route', async () => {
        const exported = plantSmall()
        hooks.override = (command) => (command === 'native_export_open_path' ? { throws: 'the blocking task failed' } : undefined)
        const outcome = await exportNow()
        expect(outcome.status).toBe('saved')
        expect(nativeCommandsCalled()).toEqual(['native_export_open_path', 'native_export_boot'])
        expectValidJsFile(exported)
    })

    // Compatibility guard: only a content document counts as touched after a rejected open with an empty slot; a desktop
    // path the native side never opened stays untouched, so an existing file there is never removed.
    test('T2 guard: a rejected open whose boot says none leaves the file untouched when the JS route fails before its first put', async () => {
        plantSmall()
        hooks.override = (command) => (command === 'native_export_open_path' ? { throws: 'the blocking task failed' } : undefined)
        failJsRouteBeforeFirstPut()
        const outcome = await exportNow()
        expect(outcome.status).toBe('failed')
        expect(nativeCommandsCalled()).toEqual(['native_export_open_path', 'native_export_boot'])
        expect(fileOutcomeOf(outcome)).toBe('untouched')
        expect(fakeFs.removeLog).not.toContain(BACKUP_PATH)
    })
    test('T2: a rejected open whose boot names an open job closes it released, then runs the JS route', async () => {
        const exported = plantSmall()
        hooks.override = (command) => (command === 'native_export_open_path' ? { realThenThrows: 'the reply was lost' } : undefined)
        const outcome = await exportNow()
        expect(outcome.status).toBe('saved')
        expect(nativeCommandsCalled()).toEqual(['native_export_open_path', 'native_export_boot', 'native_export_close'])
        expect(nativeFake.callsOf('native_export_close')[0].summary.job).toBe(nativeFake.lastJob())
        expect(nativeFake.currentJob()).toBeNull()
        expectValidJsFile(exported)
    })

    test('T2: a build without the commands (open and boot both unregistered) runs the JS route', async () => {
        const exported = plantSmall()
        nativeFake.knobs.unknownCommands = true
        const outcome = await exportNow()
        expect(outcome.status).toBe('saved')
        expect(nativeCommandsCalled()).toEqual(['native_export_open_path', 'native_export_boot'])
        expectValidJsFile(exported)
    })

    test.each([
        ['the open says not found, the boot fails for another reason', 'Command native_export_open_path not found', 'the disk exploded'],
        ['the open fails for another reason, the boot says not found', 'the disk exploded', 'Command native_export_boot not found'],
        ['both fail for another reason', 'the disk exploded', 'the disk exploded again'],
    ])('T2: when %s, the export fails with the file kept and the JS route never runs', async (_name, openText, bootText) => {
        plantSmall()
        hooks.override = (command) => (command === 'native_export_open_path' ? { throws: openText } : command === 'native_export_boot' ? { throws: bootText } : undefined)
        const outcome = await exportNow()
        expect(outcome.status).toBe('failed')
        expect(fileOutcomeOf(outcome)).toBe('kept')
        expect(backupSink.writes).toEqual([])
        expect(nativeFake.callsOf('get_assets_batch')).toEqual([])
        expect(failureDetail()).toBe(language.backupFailedFileKept(null))
    })

    test('T2: a rejected open whose boot names an open job that will not close released aborts it and fails, never running the JS route', async () => {
        plantSmall()
        hooks.override = (command) => (command === 'native_export_open_path' ? { realThenThrows: 'the reply was lost' } : undefined)
        nativeFake.knobs.closeAnswer = { refused: 'notEmpty' }
        const outcome = await exportNow()
        expect(outcome.status).toBe('failed')
        expect(backupSink.writes).toEqual([])
        expect(nativeFake.callsOf('get_assets_batch')).toEqual([])
        expect(countOf('native_export_abort')).toBe(1)
    })
})

describe('failures after the native job owns the output (T3)', () => {
    beforeEach(() => {
        resetHooks()
        useTickingTaskClock()
    })

    afterEach(() => {
        resetHooks()
        setTaskClockForTests(null)
    })

    function expectNoJsRoute(): void {
        expect(backupSink.writes.reduce((n, part) => n + part.length, 0), 'bytes the plugin file writer received').toBe(0)
        expect(nativeFake.callsOf('get_assets_batch')).toEqual([])
        expect(nativeFake.callsOf('read_range')).toEqual([])
    }

    // Compatibility guard of the new contract (T3): each ends the export as a failure with the file outcome Rust reports.
    test.each([
        ['changed', { outcome: 'changed' as const, outcomeKey: 'assets/a2.mp3' }, `'assets/a2.mp3'`],
        ['changed without a key', { outcome: 'changed' as const, outcomeKey: null }, null],
        ['failed (size)', { outcome: { failed: 'size' }, outcomeKey: null }, null],
    ])('T3: a copy that ends %s fails with the file deleted and no JS route', async (_name, knobs, asset) => {
        plantSmall()
        Object.assign(nativeFake.knobs, knobs)
        const outcome = await exportNow()
        expect(outcome.status).toBe('failed')
        expect(fileOutcomeOf(outcome)).toBe('deleted')
        expect(failureDetail()).toBe(language.backupFailedFileDeleted(asset))
        expectNoJsRoute()
        expect(countOf('native_export_abort')).toBe(1)
        expect(nativeFake.outputExists()).toBe(false)
    })

    test('T3: a too-large asset fails with its own text and the file deleted', async () => {
        plantSmall()
        nativeFake.knobs.outcome = 'tooLarge'
        nativeFake.knobs.outcomeKey = 'assets/a2.mp3'
        const outcome = await exportNow()
        expect(outcome.status).toBe('failed')
        expect(failureDetail()).toBe(language.backupFailedAssetTooLarge(`'assets/a2.mp3'`, 'deleted'))
        expectNoJsRoute()
    })

    test.each([
        ['take answers an I/O error', 'native_export_take', { error: 'io' }],
        ['take answers badStaging', 'native_export_take', { error: 'badStaging' }],
        ['seal answers badStaging', 'native_export_seal', { error: 'badStaging' }],
        ['start answers badStaging', 'native_export_start', { error: 'badStaging' }],
        ['start answers spawn', 'native_export_start', { error: 'spawn' }],
    ])('T3: when %s the export fails, the job is aborted, the JS route never runs and nothing was written', async (_name, command, answer) => {
        plantSmall()
        hooks.override = (called) => (called === command ? { value: answer } : undefined)
        const outcome = await exportNow()
        expect(outcome.status).toBe('failed')
        expect(fileOutcomeOf(outcome)).toBe('untouched')
        expect(failureDetail()).toBe(language.backupFailedNothingWritten())
        expectNoJsRoute()
        expect(countOf('native_export_abort')).toBe(1)
        expect(countOf('native_export_close')).toBe(0)
    })

    test('T3: a failure after a take reports the file as the abort answers (deleted), not as untouched', async () => {
        plantSmall()
        nativeFake.knobs.outcome = { failed: 'size' }
        const outcome = await exportNow()
        expect(fileOutcomeOf(outcome)).toBe('deleted')
        expect(nativeFake.callsOf('native_export_take').length).toBeGreaterThan(0)
    })
})

describe('the missing list and the snapshot sentence (T4, T5)', () => {
    beforeEach(() => {
        resetHooks()
        useTickingTaskClock()
    })

    afterEach(() => {
        resetHooks()
        setTaskClockForTests(null)
    })

    // Compatibility guard (T4): assets that vanish between the listing and the copy are named in the notice the JS route posts.
    test('T4: 300 assets gone before the copy are named like the JS route names them, across the status pages, plus the snapshot sentence', async () => {
        const exported = plantSmall()
        const vanishing = Array.from({ length: 300 }, (_, i) => `assets/m${String(i).padStart(3, '0')}.png`)
        const plantVanishing = () => {
            vanishing.forEach((key, i) => fakeFs.plant(key, patterned(40, 300 + i)))
        }
        const dropVanishing = () => {
            for (const key of vanishing) {
                fakeFs.files.delete(key)
            }
        }
        // Baseline: the JS route over the same library; the files disappear before its first read.
        nativeFake.knobs.unknownCommands = true
        plantVanishing()
        let dropped = false
        hooks.onInvoke = (command) => {
            if (command === 'get_assets_batch' && !dropped) {
                dropped = true
                dropVanishing()
            }
        }
        const baseline = await exportNow()
        expect(baseline.status).toBe('saved')
        const baselineNotice = baseline.status === 'saved' ? baseline.notices[0] : ''
        expect(baselineNotice.length).toBeGreaterThan(0)

        startSecondRun()
        plantVanishing()
        let droppedNative = false
        hooks.onInvoke = (command) => {
            if (command === 'native_export_start' && !droppedNative) {
                droppedNative = true
                dropVanishing()
            }
        }
        const outcome = await exportNow()
        expect(outcome.status).toBe('saved')
        if (outcome.status !== 'saved') {
            return
        }
        expect(outcome.omitted.assets).toEqual(vanishing)
        expect(countOf('native_export_status')).toBeGreaterThan(1)
        expect(outcome.notices[0]).toBe(baselineNotice + (baselineNotice.endsWith('\n') ? '\n' : '\n\n') + language.backupSnapshotNote)
        for (const key of vanishing) {
            expect(outcome.notices[0]).toContain(key)
        }
        const entries = entriesOf(nativeFake.outputBytes() ?? new Uint8Array(0))
        expect(entries.slice(0, -1).map((entry) => entry.name).sort()).toEqual(exported.map((asset) => asset.key.slice('assets/'.length)).sort())
    })

    // Compatibility guard (T5): the encode comes before the keys push, and the snapshot sentence ends both report forms.
    test('T5: the database is encoded before the keys are pushed, the seal and the first chunk; a clean export says the snapshot sentence in its summary', async () => {
        plantSmall()
        const outcome = await exportNow()
        expect(outcome.status).toBe('saved')
        const at = (command: string) => nativeFake.log.findIndex((call) => call.command === command)
        const encoded = at('mark:phase:export database encoded')
        expect(encoded).toBeGreaterThanOrEqual(0)
        for (const command of ['native_export_seal', 'native_export_keys', 'write_chunk_raw', 'native_export_start']) {
            expect(at(command), command).toBeGreaterThan(encoded)
        }
        expect(outcome.status === 'saved' ? outcome.notices : null).toEqual([])
        expect(summaryOfCard()).toEqual([downloadNotice(language.rtbExportSaved), language.backupSnapshotNote])
    })

    test('T5: an export that has a notice ends the notice with the snapshot sentence; the JS route does not say it', async () => {
        plantAssets()
        const native = await exportNow()
        expect(native.status === 'saved' ? native.notices[0].endsWith(language.backupSnapshotNote) : null).toBe(true)
        startSecondRun()
        nativeFake.knobs.unknownCommands = true
        const js = await exportNow()
        expect(js.status === 'saved' ? js.notices.join('') : null).not.toContain(language.backupSnapshotNote)
        expect(summaryOfCard() ?? []).not.toContain(language.backupSnapshotNote)
    })
})

describe('the fallback window and the handover fence (T11, T13)', () => {
    beforeEach(() => {
        resetHooks()
        useTickingTaskClock()
    })

    afterEach(() => {
        resetHooks()
        setTaskClockForTests(null)
    })

    function databaseEntryOf(file: Uint8Array): Uint8Array | undefined {
        return entriesOf(file).find((entry) => entry.name === 'database.risudat')?.data
    }

    function expectSilentFallback(exported: readonly PlantedAsset[], extraNames: readonly string[] = []): Uint8Array {
        expect(countOf('native_export_take')).toBe(0)
        expect(countOf('native_export_start')).toBe(0)
        expect(countOf('native_export_close')).toBe(1)
        expect(countOf('native_export_abort')).toBe(0)
        expect(nativeFake.currentJob()).toBeNull()
        expect(nativeFake.stagingKeys()).toEqual([])
        expect(alertErrorMock).not.toHaveBeenCalled()
        expect(taskHostView()?.state).toBe('done')
        expect(summaryOfCard()).toEqual([downloadNotice(language.rtbExportSaved)])
        return expectValidJsFile(exported, extraNames)
    }

    // Compatibility guard of the new contract (T11 a): a staging rejection with zero output bytes falls back silently.
    test('T11 (a): a rejected database staging write with zero output bytes closes the job released and writes a valid JS file, with no notice', async () => {
        const exported = plantSmall()
        // The database a native run stages, for the equivalence the plan requires of a fallback.
        const native = await exportNow()
        expect(native.status).toBe('saved')
        const nativeDatabase = databaseEntryOf(nativeFake.outputBytes() ?? new Uint8Array(0))
        expect(nativeDatabase).toBeDefined()

        startSecondRun()
        nativeFake.knobs.rejectChunk = (key) => key.endsWith('-db.bin')
        const outcome = await exportNow()
        expect(outcome.status).toBe('saved')
        expect(nativeFake.callsOf('native_export_seal')).toEqual([])
        expect(nativeFake.callsOf('native_export_keys')).toEqual([])
        const file = expectSilentFallback(exported)
        expect(same(databaseEntryOf(file), nativeDatabase)).toBe(true)
    })

    test('T11 (b): a rejected page-piece staging write before any take falls back the same way', async () => {
        const exported = plantSmall()
        nativeFake.knobs.rejectChunk = (key) => key.endsWith('-p0.bin')
        const outcome = await exportNow()
        expect(outcome.status).toBe('saved')
        expect(countOf('native_export_seal')).toBe(1)
        expectSilentFallback(exported)
    })

    test('T11 (g): a seal that answers an I/O refusal with zero output bytes falls back; the database staging name is gone and nothing is said', async () => {
        const exported = plantSmall()
        nativeFake.knobs.sealRefusedIo = true
        const outcome = await exportNow()
        expect(outcome.status).toBe('saved')
        expect(countOf('native_export_seal')).toBe(1)
        expect(countOf('native_export_keys')).toBe(0)
        expectSilentFallback(exported)
        expect(nativeFake.stagingKeys().filter((key) => key.endsWith('-db.bin'))).toEqual([])
    })

    // Once a take put bytes into the output the export is a failure, never a fallback (T11 c).
    test('T11 (c): a rejection after a take is a failure: the job is aborted, the file is deleted and the JS route never runs', async () => {
        plantSmall()
        hooks.pieceBytes = 2000
        hooks.stubs = [mintStub(0, 1500), mintStub(1, 1500), mintStub(2, 1500)].map((stub) => stub.entry)
        nativeFake.knobs.rejectChunk = (key) => key.endsWith('-p1.bin')
        const outcome = await exportNow()
        expect(outcome.status).toBe('failed')
        expect(fileOutcomeOf(outcome)).toBe('deleted')
        expect(countOf('native_export_take')).toBeGreaterThan(0)
        expect(countOf('native_export_close')).toBe(0)
        expect(countOf('native_export_abort')).toBe(1)
        expect(backupSink.writes).toEqual([])
        expect(nativeFake.callsOf('get_assets_batch')).toEqual([])
        expect(failureDetail()).toBe(language.backupFailedFileDeleted(null))
    })

    // T11 (d): the stubs are released from the library as they are staged; a fallback restores them for the JS route.
    test('T11 (d): a rejection while the stub entries are staged falls back, and the JS file holds every stub entry intact', async () => {
        const exported = plantSmall()
        const stubs = [mintStub(0, 3000), mintStub(1, 2000)]
        hooks.stubs = stubs.map((stub) => stub.entry)
        nativeFake.knobs.rejectChunk = (key) => key.endsWith('-p0.bin')
        const outcome = await exportNow()
        expect(outcome.status).toBe('saved')
        const file = expectSilentFallback(exported, stubs.map((stub) => stub.entry.backupName))
        for (const stub of stubs) {
            expect(same(entriesOf(file).find((entry) => entry.name === stub.entry.backupName)?.data, stub.body), stub.entry.backupName).toBe(true)
        }
    })

    test('T11 (d): the native route stages the same stub entries when nothing is rejected (the guard the fallback is compared with)', async () => {
        const exported = plantSmall()
        const stubs = [mintStub(0, 3000), mintStub(1, 2000)]
        hooks.stubs = stubs.map((stub) => stub.entry)
        const outcome = await exportNow()
        expect(outcome.status).toBe('saved')
        const entries = entriesOf(nativeFake.outputBytes() ?? new Uint8Array(0))
        for (const stub of stubs) {
            expect(same(entries.find((entry) => entry.name === stub.entry.backupName)?.data, stub.body), stub.entry.backupName).toBe(true)
        }
        expect(entries.slice(0, -1).map((entry) => entry.name).sort()).toEqual([...exported.map((asset) => asset.key.slice('assets/'.length)), ...stubs.map((stub) => stub.entry.backupName)].sort())
    })

    // T11 (e): the JS route never runs unless close answered `released`.
    test.each([
        ['close rejects', { throws: 'the blocking task failed' }, undefined],
        ['close answers notEmpty', undefined, { refused: 'notEmpty' }],
        ['close answers busy', undefined, { refused: 'busy' }],
        ['close answers noJob', undefined, { refused: 'noJob' }],
        ['close answers an unknown shape', undefined, { ok: true }],
    ])('T11 (e): when %s after the trigger, the JS route does not run, the job is aborted and the export fails', async (_name, rejection, closeAnswer) => {
        plantSmall()
        nativeFake.knobs.rejectChunk = (key) => key.endsWith('-db.bin')
        if (rejection !== undefined) {
            hooks.override = (command) => (command === 'native_export_close' ? rejection : undefined)
        }
        if (closeAnswer !== undefined) {
            nativeFake.knobs.closeAnswer = closeAnswer
        }
        const outcome = await exportNow()
        expect(outcome.status).toBe('failed')
        expect(backupSink.writes).toEqual([])
        expect(nativeFake.callsOf('get_assets_batch')).toEqual([])
        expect(nativeFake.callsOf('read_range')).toEqual([])
        expect(countOf('native_export_close')).toBe(1)
        expect(countOf('native_export_abort')).toBe(1)
        expect(nativeFake.commands().lastIndexOf('native_export_abort')).toBeGreaterThan(nativeFake.commands().indexOf('native_export_close'))
        expect(nativeFake.currentJob()).toBeNull()
    })

    // T11 (f) and the fence-(c) amendment cases: what the failure of a JS export reports depends on what Rust left at the path.
    describe('a JS failure before its first put reports what Rust left at the path', () => {
        beforeEach(() => {
            fakeFs.plant(BACKUP_PATH, new Uint8Array(0))
        })

        test('T11 (f): after an in-window fallback the file counts as touched, so the failure reports it deleted', async () => {
            plantSmall()
            nativeFake.knobs.rejectChunk = (key) => key.endsWith('-db.bin')
            failJsRouteBeforeFirstPut()
            const outcome = await exportNow()
            expect(outcome.status).toBe('failed')
            expect(fileOutcomeOf(outcome)).toBe('deleted')
            expect(fakeFs.removeLog).toContain(BACKUP_PATH)
        })

        test('T11 (f): a rejected open whose boot names an open job (released) counts as touched too', async () => {
            plantSmall()
            hooks.override = (command) => (command === 'native_export_open_path' ? { realThenThrows: 'the reply was lost' } : undefined)
            failJsRouteBeforeFirstPut()
            const outcome = await exportNow()
            expect(fileOutcomeOf(outcome)).toBe('deleted')
            expect(fakeFs.removeLog).toContain(BACKUP_PATH)
        })

        test('T11 amendment: a refusal that touched nothing leaves the file untouched when the JS route then fails before its first put', async () => {
            plantSmall()
            nativeFake.knobs.refuseOpen = { reason: 'busy', touched: 'none' }
            failJsRouteBeforeFirstPut()
            const outcome = await exportNow()
            expect(fileOutcomeOf(outcome)).toBe('untouched')
            expect(fakeFs.removeLog).not.toContain(BACKUP_PATH)
            expect(failureDetail()).toBe(language.backupFailedNothingWritten())
        })

        test('T11 amendment: a refusal after which Rust removed the file it created leaves the file untouched', async () => {
            plantSmall()
            nativeFake.knobs.refuseOpen = { reason: 'open-failed', touched: 'removed' }
            failJsRouteBeforeFirstPut()
            const outcome = await exportNow()
            expect(fileOutcomeOf(outcome)).toBe('untouched')
            expect(fakeFs.removeLog).not.toContain(BACKUP_PATH)
        })

        test('T11 amendment: a refusal that left a file it created or truncated (kept) counts as touched', async () => {
            plantSmall()
            nativeFake.knobs.refuseOpen = { reason: 'open-failed', touched: 'kept' }
            failJsRouteBeforeFirstPut()
            const outcome = await exportNow()
            expect(fileOutcomeOf(outcome)).toBe('deleted')
            expect(fakeFs.removeLog).toContain(BACKUP_PATH)
        })
    })

    test('T11: the inlay, cold and late inputs are intact for the JS rerun: its file equals the file of a run that never tried the native route', async () => {
        const exported = plantSmall()
        const stubs = [mintStub(0, 2500)]
        hooks.stubs = stubs.map((stub) => stub.entry)
        nativeFake.knobs.unknownCommands = true
        const baseline = await exportNow()
        expect(baseline.status).toBe('saved')
        const baselineFile = concat(backupSink.writes)

        startSecondRun()
        hooks.stubs = stubs.map((stub) => stub.entry)
        nativeFake.knobs.rejectChunk = (key) => key.endsWith('-p0.bin')
        const outcome = await exportNow()
        expect(outcome.status).toBe('saved')
        const fallbackFile = expectValidJsFile(exported, stubs.map((stub) => stub.entry.backupName))
        expect(entriesOf(fallbackFile).map((entry) => entry.name).sort()).toEqual(entriesOf(baselineFile).map((entry) => entry.name).sort())
        expect(same(databaseEntryOf(fallbackFile), databaseEntryOf(baselineFile))).toBe(true)
    })

    // Compatibility guard (T13): the native route reports on its own card in its real order; a fallback goes back to the full card.
    test('T13: the native route moves along nativeBackupCard in non-decreasing steps, on a card of its own', async () => {
        plantSmall()
        const samples: CardSample[] = []
        sampleCards(samples)
        const outcome = await exportNow()
        expect(outcome.status).toBe('saved')
        const open = samples.findIndex((sample) => sample.command === 'native_export_open_path')
        expect(open).toBeGreaterThanOrEqual(0)
        // The card is held aside while the save dialog is open, so only a sample with a card in the slot says which card ran.
        for (const sample of samples.slice(0, open).filter((entry) => entry.id !== undefined)) {
            expect(sample.labels, `${sample.command} before the open`).toEqual(FULL_CARD_LABELS)
        }
        const after = samples.slice(open + 1)
        expect(after.length).toBeGreaterThan(0)
        for (const sample of after) {
            expect(sample.labels, sample.command).toEqual(NATIVE_CARD_LABELS)
        }
        const indexes = after.map((sample) => sample.index)
        expect(indexes).toEqual([...indexes].sort((x, y) => x - y))
        const stepAt = (command: string) => after.find((sample) => sample.command === command)?.index
        const ids = nativeBackupCard().def.steps.map((step) => step.id)
        expect(stepAt('native_export_seal')).toBe(ids.indexOf('nativeDatabase'))
        expect(stepAt('native_export_keys')).toBe(ids.indexOf('nativeDatabase'))
        expect(stepAt('native_export_take')).toBe(ids.indexOf('nativePageEntries'))
        expect(stepAt('native_export_status')).toBe(ids.indexOf('nativeAssets'))
        expect(new Set(after.map((sample) => sample.id)).size).toBe(1)
        expect(taskHostView()?.steps.map((step) => step.label)).toEqual(NATIVE_CARD_LABELS)
    })

    test('T13: an in-window fallback swaps to the full card on a card of its own, and its steps never run backwards', async () => {
        plantSmall()
        const samples: CardSample[] = []
        sampleCards(samples)
        nativeFake.knobs.rejectChunk = (key) => key.endsWith('-p0.bin')
        const outcome = await exportNow()
        expect(outcome.status).toBe('saved')
        const close = samples.findIndex((sample) => sample.command === 'native_export_close')
        expect(close).toBeGreaterThanOrEqual(0)
        expect(samples[close].labels, 'the native card is still shown when the close is asked').toEqual(NATIVE_CARD_LABELS)
        const after = samples.slice(close + 1)
        expect(after.length).toBeGreaterThan(0)
        for (const sample of after) {
            expect(sample.labels, sample.command).toEqual(FULL_CARD_LABELS)
        }
        const indexes = after.map((sample) => sample.index)
        expect(indexes).toEqual([...indexes].sort((x, y) => x - y))
        expect(new Set(after.map((sample) => sample.id)).size).toBe(1)
        expect(after[0].id).not.toBe(samples[close].id)
        expect(taskHostView()?.steps.map((step) => step.label)).toEqual(FULL_CARD_LABELS)
    })
})

describe('an export that is still running refuses a new one, and a busy Rust slot never runs the JS route (F1)', () => {
    beforeEach(() => {
        vi.mocked(saveDialogMock).mockClear()
        alertConfirmMock.mockClear()
        resetHooks()
        useTickingTaskClock()
    })

    afterEach(() => {
        setNativeExportJob(false)
        resetHooks()
        setTaskClockForTests(null)
    })

    test('F1: the open answers exportBusy (an export job is still writing): the export fails with nothing written, and the JS route never runs', async () => {
        plantSmall()
        nativeFake.knobs.refuseOpen = { reason: 'exportBusy', touched: 'none' }
        const outcome = await exportNow()
        expect(outcome.status).toBe('failed')
        expect(fileOutcomeOf(outcome)).toBe('untouched')
        expect(backupSink.writes).toEqual([])
        expect(nativeCommandsCalled()).toEqual(['native_export_open_path'])
        expect(nativeFake.callsWithAssetBytes()).toEqual([])
        expect(failureDetail()).toBe(language.backupFailedNothingWritten())
        expect(fakeFs.removeLog).not.toContain(BACKUP_PATH)
    })

    test('F1 gate: a full .bin is refused with the still-running line while the job flag is set: no prompt, no dialog, no writer, no command', async () => {
        plantSmall()
        setNativeExportJob(true)
        const outcome = await exportNow()
        expect(outcome.status).toBe('declined')
        expect(alertErrorMock).toHaveBeenCalledWith(language.exportStillRunning)
        expect(alertConfirmMock).not.toHaveBeenCalled()
        expect(saveDialogMock).not.toHaveBeenCalled()
        expect(backupSink.writes).toEqual([])
        expect(nativeFake.commands()).toEqual([])
    })

    test('F1 gate: a partial .bin is refused the same way, before its two explanatory confirms', async () => {
        plantSmall()
        setNativeExportJob(true)
        useStore2RestorePage(createTauriFilesStore({ platform: 'posix' }))
        const outcome = await SavePartialLocalBackup({ limitBytes: LIMIT_BYTES })
        expect(outcome.status).toBe('declined')
        expect(alertErrorMock).toHaveBeenCalledWith(language.exportStillRunning)
        expect(alertConfirmMock).not.toHaveBeenCalled()
        expect(saveDialogMock).not.toHaveBeenCalled()
        expect(backupSink.writes).toEqual([])
        expect(nativeFake.commands()).toEqual([])
    })

    test('F1 gate: the parked-page partial .bin (exportThisTabBackup) is refused the same way: no prompt, no dialog, no writer, no command', async () => {
        plantSmall()
        setNativeExportJob(true)
        useStore2RestorePage(createTauriFilesStore({ platform: 'posix' }))
        const outcome = await exportThisTabBackup({ limitBytes: LIMIT_BYTES })
        expect(outcome.status).toBe('declined')
        expect(alertErrorMock).toHaveBeenCalledWith(language.exportStillRunning)
        expect(alertConfirmMock).not.toHaveBeenCalled()
        expect(saveDialogMock).not.toHaveBeenCalled()
        expect(backupSink.writes).toEqual([])
        expect(nativeFake.commands()).toEqual([])
    })

    test('F1 gate: with the flag clear the same export runs (the gate is the flag, nothing else)', async () => {
        const exported = plantSmall()
        const outcome = await exportNow()
        expect(outcome.status).toBe('saved')
        expect(alertErrorMock).not.toHaveBeenCalled()
        expect(exported.length).toBeGreaterThan(0)
    })
})

describe('the job flag after a failure while Rust still holds the job', () => {
    beforeEach(() => {
        resetHooks()
        overrideNativeExportPollSleepForTests(() => new Promise((resolve) => setTimeout(resolve, 0)))
    })

    afterEach(async () => {
        // Every follow ends inside its own test, so a leaked follow cannot clear the flag of a later one.
        await vi.waitFor(() => expect(nativeExportJobActive()).toBe(false)).catch(() => { })
        overrideNativeExportPollSleepForTests(null)
        resetHooks()
        setNativeExportJob(false)
    })

    // Regression reproducer (T-E3a): the start ran, its reply was lost and the job still writes, so the abort answers busy
    // and the page flag stayed set for good.
    test('T-E3a: a start whose reply is lost while the job writes clears the flag once Rust ends it, with no extra card', async () => {
        plantSmall()
        nativeFake.knobs.writingPolls = 2
        hooks.override = (command) => (command === 'native_export_start' ? { realThenThrows: 'the reply was lost' } : undefined)
        const flagAtStatus: boolean[] = []
        const stateAtClose: string[] = []
        hooks.onInvoke = (command) => {
            if (command === 'native_export_status') {
                flagAtStatus.push(nativeExportJobActive())
            }
            if (command === 'native_export_close') {
                stateAtClose.push(nativeFake.jobState())
            }
        }
        const outcome = await exportNow()
        expect(outcome.status).toBe('failed')
        const cardAfterFailure = taskHostView()
        expect(cardAfterFailure?.failure).toBeDefined()
        await vi.waitFor(() => expect(nativeExportJobActive()).toBe(false))
        expect(flagAtStatus.length).toBeGreaterThan(0)
        expect(flagAtStatus.every((flag) => flag)).toBe(true)
        expect(countOf('native_export_close')).toBe(1)
        expect(stateAtClose).toEqual(['done'])
        expect(nativeFake.currentJob()).toBeNull()
        expect(taskHostView()?.id).toBe(cardAfterFailure?.id)
        expect(taskHostView()?.failure).toEqual(cardAfterFailure?.failure)
    })

    // Regression reproducer (T-E3b): one rejected status read ended a healthy export as failed.
    test('T-E3b: one rejected status read while the job writes does not fail the export', async () => {
        plantSmall()
        nativeFake.knobs.writingPolls = 3
        let statusCalls = 0
        hooks.override = (command) => (command === 'native_export_status' && (statusCalls += 1) === 1 ? { throws: 'the status read was rejected' } : undefined)
        const outcome = await exportNow()
        expect(outcome.status).toBe('saved')
        expect(nativeFake.jobState()).toBe('none')
        expect(nativeExportJobActive()).toBe(false)
    })

    // Regression reproducer (T-E3c): the start and the first abort are rejected while the job is open with bytes, so the
    // abort has to be asked again, by the follow, for the output to go and the flag to clear.
    test('T-E3c: an open job whose abort is rejected is aborted by the follow, which removes the output and clears the flag', async () => {
        plantSmall()
        hooks.stubs = [mintStub(0, 3000), mintStub(1, 2000)].map((stub) => stub.entry)
        let aborts = 0
        hooks.override = (command) => {
            if (command === 'native_export_start') {
                return { throws: 'the start was rejected' }
            }
            if (command === 'native_export_abort' && (aborts += 1) === 1) {
                return { throws: 'the abort was rejected' }
            }
            return undefined
        }
        const outcome = await exportNow()
        expect(outcome.status).toBe('failed')
        expect(fileOutcomeOf(outcome)).toBe('kept')
        await vi.waitFor(() => expect(nativeExportJobActive()).toBe(false))
        expect(countOf('native_export_abort')).toBe(2)
        expect(nativeFake.outputExists()).toBe(false)
        expect(nativeFake.currentJob()).toBeNull()
    })

    // Regression reproducer (T-E3h, MC-8393): a status read that keeps being rejected stops the route after 20 reads in a row,
    // and the follow then closes the job it cannot release.
    test('T-E3h: twenty rejected status reads in a row fail the export, then the follow closes the job and clears the flag', async () => {
        plantSmall()
        nativeFake.knobs.writingPolls = 1
        let statusCalls = 0
        hooks.override = (command) => (command === 'native_export_status' && (statusCalls += 1) <= 20 ? { throws: 'the status read was rejected' } : undefined)
        const outcome = await exportNow()
        expect(outcome.status).toBe('failed')
        const commands = nativeFake.commands()
        const firstAbort = commands.indexOf('native_export_abort')
        expect(firstAbort).toBeGreaterThan(0)
        expect(commands.slice(0, firstAbort).filter((command) => command === 'native_export_status')).toHaveLength(20)
        await vi.waitFor(() => expect(nativeExportJobActive()).toBe(false))
        expect(nativeFake.currentJob()).toBeNull()
    })
})
//#endregion
