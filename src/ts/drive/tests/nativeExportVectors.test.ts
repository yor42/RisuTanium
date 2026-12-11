// @vitest-environment happy-dom

/**
 * The cross-language goldens of the native `.bin` export (`src-tauri/src/native_export.rs`), page side.
 *
 * T10 (compatibility guard): the entry headers the Rust side wrote into `native-export/vectors.json` equal what the page's
 * `encodeBackupEntryHeader` builds for the basename the page's own export derives from the key (`getBasename`).
 *
 * T9 (compatibility guard): the real `SaveLocalBackup` native route, over `nativeExportFake.ts`, exports a synthetic
 * library (nested, multi-byte and empty assets plus one stub entry). The staged database (`page-db.bin`), the staged page
 * pieces joined (`page-out.bin`) and the file the fake leaves (`expected.bin`, pieces, framed assets in key order, then the
 * database) are the producer's bytes; the Rust side feeds the first two through its core and must equal the third.
 * `assets.json` holds the asset bytes (base64) and the key order the page sent. The committed files are compared byte for
 * byte when the database encode is deterministic, and the file restores through the real `LoadLocalBackup` with every
 * asset and the database, `database.risudat` last and once.
 *
 * Regenerate (writes the four files into the named directory, normally the golden directory, and skips the byte compare):
 * `NATIVE_EXPORT_GOLDENS_OUT=src/ts/drive/tests/binGoldens/native-export node node_modules/vitest/vitest.mjs run src/ts/drive/tests/nativeExportVectors.test.ts`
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
})

//#endregion

import { resetStore2ShellBox, store2ShellMock, useStore2RestorePage, type Store2ShellBox } from './store2ShellStub'
import { SaveLocalBackup, LoadLocalBackup } from 'src/ts/drive/backuplocal'
import { dbWriteLock, getBasename } from 'src/ts/globalApi.svelte'
import { resetTaskHostForTests } from 'src/ts/alertTask.svelte'
import { resetByteTransportForTests } from 'src/ts/storage/tauriByteTransport'
import { deflateSync } from 'fflate'
import type { MintedStubEntry } from 'src/ts/drive/exportInline'
import { resetAssetBatchAvailabilityForTests } from 'src/ts/storage/tauriAssetBatch'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { createTauriFilesStore } from 'src/ts/storage/store/tauriFilesStore'
import { encodeBackupEntryHeader } from 'src/ts/exportWriters'
import { createNativeExportFake, STAGING_DIR } from './nativeExportFake'
import { injectRestoreStore } from './restoreSupport'
import { characterOf } from './referencedAssetFixtures'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const nativeFake = createNativeExportFake({ fs: fakeFs, desktop })
phaseNotes.mark = (name) => {
    nativeFake.mark(name)
    return nativeFake.log.length - 1
}

//#region helpers

const GOLDEN_DIR = 'src/ts/drive/tests/binGoldens/native-export'
const GENERATE_DIR = process.env.NATIVE_EXPORT_GOLDENS_OUT ?? null
const LIMIT_BYTES = 8 * 1024 * 1024

/** Seeded pseudo-random bytes, so the fixture assets are the same on every run. */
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

function concat(parts: readonly Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
    let at = 0
    for (const part of parts) {
        out.set(part, at)
        at += part.length
    }
    return out
}

function sameBytes(actual: Uint8Array | null | undefined, expected: Uint8Array): boolean {
    return actual !== null && actual !== undefined && Buffer.compare(Buffer.from(actual), Buffer.from(expected)) === 0
}

function hex(bytes: Uint8Array): string {
    return Buffer.from(bytes).toString('hex')
}

/** The entries of a backup file in order, read with the independent layout (u32 name length, name, u32 data length). */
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

function golden(name: string): Uint8Array {
    return new Uint8Array(readFileSync(join(GOLDEN_DIR, name)))
}

/** The fixture assets: a multi-byte name (the page lists a flat asset directory; nested keys are covered by the header vectors), an empty body and plain names. Backslash keys are refused by the export. */
const FIXTURE_ASSETS: { key: string, bytes: Uint8Array }[] = [
    { key: 'assets/a1.png', bytes: patterned(600, 1) },
    { key: 'assets/d.webp', bytes: patterned(300, 2) },
    { key: 'assets/한글-é.png', bytes: patterned(9, 3) },
    { key: 'assets/empty.bin', bytes: new Uint8Array(0) },
    { key: 'assets/c.bin', bytes: patterned(5000, 4) },
]

function mintStub(): MintedStubEntry {
    const body = patterned(2000, 200)
    return { uuid: 'stub-uuid-1', name: 'Stub 1', backupName: 'stub-1.bin', rawLength: body.length, packed: deflateSync(body, { level: 1 }) }
}

let capturedInput: HTMLInputElement | null = null
let createElementSpy: ReturnType<typeof vi.spyOn>
let dbWriteLockSpy: ReturnType<typeof vi.spyOn>

async function restoreBytes(bytes: Uint8Array): Promise<void> {
    LoadLocalBackup()
    const input = capturedInput
    if (!input) {
        throw new Error('LoadLocalBackup did not create a file input')
    }
    const file = new File([bytes as unknown as Uint8Array<ArrayBuffer>], 'backup.bin')
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    await (input.onchange as unknown as (ev: Event) => Promise<void>).call(input, new Event('change'))
}

//#endregion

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
    getDatabaseMock.mockImplementation(() => ({ characters: [], personas: [], characterOrder: [], botPresets: [], username: 'golden-user' }) as unknown as Database)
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
    hooks.onInvoke = null
    hooks.stubs = null
    resetBusyActionsForTest()
    createElementSpy.mockRestore()
    dbWriteLockSpy.mockRestore()
    vi.restoreAllMocks()
})

describe('native export cross-language goldens', () => {
    test('T10: every header the Rust side wrote equals the page encoder over the page basename', () => {
        const vectors = JSON.parse(readFileSync(join(GOLDEN_DIR, 'vectors.json'), 'utf8')) as { version: number, headers: { name: string, key: string, bodyLength: number, headerHex: string }[] }
        expect(vectors.version).toBe(1)
        expect(vectors.headers.length).toBeGreaterThanOrEqual(7)
        for (const vector of vectors.headers) {
            const header = encodeBackupEntryHeader(new TextEncoder().encode(getBasename(vector.key)), vector.bodyLength)
            expect(hex(header), vector.name).toBe(vector.headerHex)
        }
    })

    test('T9: the producer bytes are the committed goldens, and the file they make restores whole', async () => {
        for (const asset of FIXTURE_ASSETS) {
            fakeFs.plant(asset.key, asset.bytes)
        }
        hooks.stubs = [mintStub()]
        const captured = { db: null as Uint8Array | null, pieces: [] as Uint8Array[], keys: [] as string[] }
        hooks.onInvoke = (command, args) => {
            const a = (args ?? {}) as { job?: string, n?: number, keys?: string[] }
            if (command === 'native_export_seal') {
                captured.db = fakeFs.files.get(`${STAGING_DIR}${a.job}-db.bin`)?.slice() ?? null
            } else if (command === 'native_export_take') {
                const piece = fakeFs.files.get(`${STAGING_DIR}${a.job}-p${a.n}.bin`)
                if (piece) {
                    captured.pieces.push(piece.slice())
                }
            } else if (command === 'native_export_keys') {
                captured.keys.push(...(a.keys ?? []))
            }
        }
        // A store2 export writes the assets the database references: one character holds every fixture asset as an additionalAssets row.
        getDatabaseMock.mockImplementation(() => ({
            characters: [characterOf({ chaId: 'golden-asset-holder', additionalAssets: FIXTURE_ASSETS.map((asset) => getBasename(asset.key)) })],
            personas: [], characterOrder: [], botPresets: [], username: 'golden-user',
        }) as unknown as Database)
        useStore2RestorePage(createTauriFilesStore({ platform: 'posix' }))

        const outcome = await SaveLocalBackup({ limitBytes: LIMIT_BYTES })
        expect(outcome.status).toBe('saved')
        const produced = nativeFake.outputBytes()
        expect(produced).not.toBeNull()
        const pageDb = captured.db
        expect(pageDb).not.toBeNull()
        const pageOut = concat(captured.pieces)
        expect(pageOut.length).toBeGreaterThan(0)
        expect([...captured.keys].sort()).toEqual(FIXTURE_ASSETS.map((asset) => asset.key).sort())

        // The producer's file is the pieces, the framed assets in the order the page sent them, then the database.
        const framed: Uint8Array[] = []
        for (const key of captured.keys) {
            const bytes = FIXTURE_ASSETS.find((asset) => asset.key === key)!.bytes
            framed.push(encodeBackupEntryHeader(new TextEncoder().encode(getBasename(key)), bytes.length), bytes)
        }
        expect(sameBytes(produced, concat([pageOut, ...framed, pageDb!]))).toBe(true)

        if (GENERATE_DIR !== null) {
            mkdirSync(GENERATE_DIR, { recursive: true })
            writeFileSync(join(GENERATE_DIR, 'page-db.bin'), pageDb!)
            writeFileSync(join(GENERATE_DIR, 'page-out.bin'), pageOut)
            writeFileSync(join(GENERATE_DIR, 'expected.bin'), produced!)
            const assets: Record<string, string> = {}
            for (const asset of FIXTURE_ASSETS) {
                assets[asset.key] = Buffer.from(asset.bytes).toString('base64')
            }
            writeFileSync(join(GENERATE_DIR, 'assets.json'), JSON.stringify({ version: 1, keys: captured.keys, assets }, null, 2) + '\n')
        } else {
            expect(sameBytes(pageDb, golden('page-db.bin')), 'page-db.bin').toBe(true)
            expect(sameBytes(pageOut, golden('page-out.bin')), 'page-out.bin').toBe(true)
            expect(sameBytes(produced, golden('expected.bin')), 'expected.bin').toBe(true)
            const fixture = JSON.parse(readFileSync(join(GOLDEN_DIR, 'assets.json'), 'utf8')) as { version: number, keys: string[], assets: Record<string, string> }
            expect(fixture.keys).toEqual(captured.keys)
            for (const asset of FIXTURE_ASSETS) {
                expect(fixture.assets[asset.key], asset.key).toBe(Buffer.from(asset.bytes).toString('base64'))
            }
        }

        // Restore the committed file (the produced one while generating) through the real LoadLocalBackup.
        const file = GENERATE_DIR === null ? golden('expected.bin') : produced!
        const entries = entriesOf(file)
        expect(entries.filter((entry) => entry.name === 'database.risudat')).toHaveLength(1)
        expect(entries[entries.length - 1].name).toBe('database.risudat')
        for (const asset of FIXTURE_ASSETS) {
            const entry = entries.find((candidate) => candidate.name === getBasename(asset.key))
            expect(sameBytes(entry?.data, asset.bytes), asset.key).toBe(true)
        }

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
        for (const asset of FIXTURE_ASSETS) {
            expect(sameBytes(fakeFs.files.get(`assets/${getBasename(asset.key)}`), asset.bytes), `restored ${asset.key}`).toBe(true)
        }
        expect(shell.commits).toHaveLength(1)
        expect((shell.commits[0].decoded as { username?: string } | null)?.username).toBe('golden-user')
    })
})
