// @vitest-environment happy-dom

/**
 * A full `.bin` export (`SaveLocalBackup`, `src/ts/drive/backuplocal.ts`) of a store2 page writes only the `assets/` keys
 * the written data references (`drive/binAssetSelection.ts`): the store holds referenced files and unreferenced ones, and
 * the file holds the referenced ones with their own bytes and none of the others. Nothing is deleted on the device. A
 * file a character gains between the early selection and the encode is written by the encode-time top-up, once.
 *
 * The harness is the desktop one of `backuplocalAssetBatch.test.ts`: the real desktop store over the in-memory file model
 * of `tauriFsFake.ts`, the asset commands answered by `assetBatchFake.ts`, the page's own writer and restore running for
 * real. The native commands are unregistered here, so every export takes the JS route; the native route is in
 * `backuplocalReferencedAssetsNative.test.ts`. A mocked command is not evidence about the native backend.
 *
 * Titles starting `guard:` hold before and after the change; every other test fails without it.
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
const BACKUP_PATH = vi.hoisted(() => 'backup-output.bin')
const backupSink = vi.hoisted(() => ({ writes: [] as Uint8Array[] }))
const fakeFs = await vi.hoisted(async () => (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true }))
const desktop = await vi.hoisted(async () => (await import('src/ts/storage/tests/tauriDesktopFake')).createDesktopInvoke(fakeFs, { cap: 4 * 1024 * 1024 }))
const batchFake = await vi.hoisted(async () => (await import('./assetBatchFake')).createAssetBatchFake())
const getDatabaseMock = vi.hoisted(() => vi.fn(() => ({}) as unknown as Database))
const setDatabaseMock = vi.hoisted(() => vi.fn())
const alertErrorMock = vi.hoisted(() => vi.fn())
const alertConfirmMock = vi.hoisted(() => vi.fn(async (_message: string) => true))
const alertMdMock = vi.hoisted(() => vi.fn())
/** The page's own phase notes, in order. */
const phaseNotes = vi.hoisted(() => ({ notes: [] as string[] }))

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

vi.mock('@tauri-apps/plugin-os', () => ({ type: () => 'windows' }))

vi.mock('@tauri-apps/plugin-fs', () => ({
    ...fakeFs.module,
    writeFile: async (path: string, data: Uint8Array, options?: { createNew?: boolean, baseDir?: number }) => {
        if (path === BACKUP_PATH) {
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

vi.mock('src/ts/storage/tauriAssetBatch', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriAssetBatch')>()),
    ...batchFake.module,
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
    alertMd: alertMdMock,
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
    invoke: async (command: string, args?: unknown, options?: unknown) => await (desktop.invoke as (command: string, args?: unknown, options?: unknown) => Promise<unknown>)(command, args, options),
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

const shell = vi.hoisted((): Store2ShellBox => ({ commits: [], events: [] }))
vi.mock(import('src/ts/drive/storeImport'), async (importOriginal) => {
    const stubbed = await store2ShellMock(shell)(importOriginal)
    return {
        ...stubbed,
        noteImportPhase: (phase: string) => {
            phaseNotes.notes.push(phase)
            stubbed.noteImportPhase(phase)
        },
    }
})

//#endregion

import { resetStore2ShellBox, store2ShellMock, useStore2RestorePage, type Store2ShellBox } from './store2ShellStub'
import { SaveLocalBackup, LoadLocalBackup, type BackupExportOptions } from 'src/ts/drive/backuplocal'
import { dbWriteLock } from 'src/ts/globalApi.svelte'
import { resetTaskHostForTests } from 'src/ts/alertTask.svelte'
import { resetByteTransportForTests } from 'src/ts/storage/tauriByteTransport'
import { resetAssetBatchAvailabilityForTests } from 'src/ts/storage/tauriAssetBatch'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { createTauriFilesStore } from 'src/ts/storage/store/tauriFilesStore'
import { getAppStore } from 'src/ts/storage/store/appStore'
import { setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ExportOutcome } from 'src/ts/drive/operationEnd'
import { injectRestoreStore } from './restoreSupport'
import { assetKeyOf, characterOf, databaseOf, duplicatesOf, entriesOfBackup, hashedName } from './referencedAssetFixtures'

//#region helpers

const encoder = new TextEncoder()

function filled(size: number, fill: number): Uint8Array {
    return new Uint8Array(size).fill(fill)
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

function same(actual: Uint8Array | null | undefined, expected: Uint8Array): boolean {
    return actual !== null && actual !== undefined && Buffer.compare(Buffer.from(actual), Buffer.from(expected)) === 0
}

/** Referenced by a character (`image`, `emotionImages`), as the application writes them. */
const A = hashedName('0a1b2c3d', 'png')
const E = hashedName('1b2c3d4e', 'webp')
/** Late-referenced by the hook of R7/R8. */
const F = hashedName('2c3d4e5f', 'png')
/** Unreferenced; sorts before every referenced name, so a listing-order filter that drops by index shows. */
const O = '0-orphan.png'
/** Unreferenced, nested under a directory. */
const O2 = 'sub/O2.png'

const BYTES = { A: filled(32, 7), E: filled(40, 8), F: filled(2048, 9), O: filled(32, 1), O2: filled(32, 2) }

function plant(name: string, bytes: Uint8Array): void {
    fakeFs.plant(assetKeyOf(name), bytes)
}

function plantStore(): void {
    plant(O, BYTES.O)
    plant(O2, BYTES.O2)
    plant(A, BYTES.A)
    plant(E, BYTES.E)
}

function onStore2Page(): void {
    useStore2RestorePage(createTauriFilesStore({ platform: 'posix' }))
}

function useDatabase(db: Database): Database {
    getDatabaseMock.mockImplementation(() => db)
    return db
}

function referencingDatabase(extra: Record<string, unknown> = {}): Database {
    return databaseOf({ characters: [characterOf({ chaId: 'cha-1', name: 'Alice', image: A, emotionImages: [E] })], ...extra })
}

function exportedFile(): Uint8Array {
    return concat(backupSink.writes)
}

/** Every entry name of the file except the database. */
function assetEntryNames(): string[] {
    return entriesOfBackup(exportedFile()).map((entry) => entry.name).filter((name) => name !== 'database.risudat')
}

function storedAssetBytes(): Map<string, string> {
    return new Map([...fakeFs.files.entries()].filter(([key]) => key.startsWith('assets/')).map(([key, data]) => [key, Buffer.from(data).toString('hex')]))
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

const confirmTexts = (): string[] => alertConfirmMock.mock.calls.map((call) => String(call[0]))

function expectSaved(outcome: ExportOutcome): void {
    expect(JSON.stringify(outcome)).toContain('"status":"saved"')
}

//#endregion

// msgpackr 1.10.1 passes a length past the buffer's end to `Buffer.prototype.utf8Write` for a string of 64 or more
// characters (an `assets/<64 hex>.<ext>` value is one), which the Node running the tests rejects; the browser build has no
// `Buffer`, so production is unaffected. Clamping the length to the room left changes no byte written.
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

beforeEach(() => {
    resetTaskHostForTests()
    platformBox.isTauri = true
    backupSink.writes.length = 0
    phaseNotes.notes.length = 0
    desktop.reset()
    resetByteTransportForTests()
    resetAssetBatchAvailabilityForTests()
    fakeFs.reset()
    fakeFs.directories.add('assets')
    batchFake.reset()
    batchFake.useStore(getAppStore)
    batchFake.ctl.available = true
    setDatabaseMock.mockReset()
    alertErrorMock.mockReset()
    alertMdMock.mockClear()
    alertConfirmMock.mockReset()
    alertConfirmMock.mockImplementation(async () => true)
    resetStore2ShellBox(shell)
    vi.spyOn(console, 'error').mockImplementation(() => { })
    injectRestoreStore(createTauriFilesStore({ platform: 'posix' }))
    getDatabaseMock.mockImplementation(() => databaseOf({}))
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

describe('a full .bin export of a store2 page writes the referenced assets only', () => {
    test('R1 desktop JS route, sized listing: the unreferenced files are not entries, a referenced one has its own bytes and came in a batch', async () => {
        plantStore()
        useDatabase(referencingDatabase())
        onStore2Page()

        expectSaved(await SaveLocalBackup())

        const names = assetEntryNames()
        expect(names).toContain(A)
        expect(names).toContain(E)
        expect(names.some((name) => name.includes('orphan')), 'the unreferenced file is not an entry').toBe(false)
        expect(names.some((name) => name.includes('O2')), 'the nested unreferenced file is not an entry').toBe(false)
        expect(duplicatesOf(names), 'every entry name occurs once').toEqual([])
        const entries = entriesOfBackup(exportedFile())
        expect(same(entries.find((entry) => entry.name === A)?.data, BYTES.A), 'the bytes of A are its own, not another file\'s').toBe(true)
        expect(same(entries.find((entry) => entry.name === E)?.data, BYTES.E)).toBe(true)
        expect(batchFake.ctl.calls.some((call) => call.kind === 'read' && call.keys.includes(assetKeyOf(A))), 'A was delivered by a batch read').toBe(true)
        expect(phaseNotes.notes.some((note) => note.includes('export assets done') && note.includes('fallback=0'))).toBe(true)
        // The store is unchanged, and nothing was removed.
        expect(fakeFs.removeLog).toEqual([])
        expect(same(fakeFs.files.get(assetKeyOf(O)), BYTES.O)).toBe(true)
        expect(same(fakeFs.files.get(assetKeyOf(O2)), BYTES.O2)).toBe(true)
    })

    test('R1 control: the nested file the listing returns is an entry once a character references it', async () => {
        plantStore()
        useDatabase(databaseOf({ characters: [characterOf({ chaId: 'cha-1', name: 'Alice', additionalAssets: [O2] })] }))
        onStore2Page()

        expectSaved(await SaveLocalBackup())

        expect(assetEntryNames(), 'the nested file is listed, so its absence in R1 is a selection result').toContain('O2.png')
    })

    test('R2 the listing without sizes (the web and Node route): the unreferenced file is not an entry', async () => {
        batchFake.ctl.failListing = true
        plantStore()
        useDatabase(referencingDatabase())
        onStore2Page()

        expectSaved(await SaveLocalBackup())

        const names = assetEntryNames()
        expect(names).toContain(A)
        expect(names.some((name) => name.includes('orphan'))).toBe(false)
        expect(duplicatesOf(names)).toEqual([])
        expect(batchFake.ctl.calls.filter((call) => call.kind === 'read')).toHaveLength(0)
    })

    test('R5 the leave-out prompt of the desktop route names no unreferenced file', async () => {
        plantStore()
        plant('0-big-orphan.bin', filled(4096, 3))
        useDatabase(referencingDatabase())
        onStore2Page()

        expectSaved(await SaveLocalBackup({ limitBytes: 1024 }))

        expect(confirmTexts().some((text) => text.includes('big-orphan'))).toBe(false)
        expect(assetEntryNames().some((name) => name.includes('big-orphan'))).toBe(false)
    })

    test('guard: a referenced file at or over the limit is still named by the leave-out prompt', async () => {
        plantStore()
        plant(F, BYTES.F)
        useDatabase(databaseOf({ characters: [characterOf({ chaId: 'cha-1', image: A, emotionImages: [F] })] }))
        onStore2Page()

        expectSaved(await SaveLocalBackup({ limitBytes: 1024 }))

        expect(confirmTexts().some((text) => text.includes('emotion-0') && text.includes('cha-1'))).toBe(true)
        expect(assetEntryNames()).not.toContain(F)
    })

    test('P1 guard: a theme pack archive and a skill library file the data references stay out of the file', async () => {
        const pack = `tp-${'ab'.repeat(32)}.risutheme`
        const library = `sk-${'cd'.repeat(32)}.risuskill`
        plantStore()
        plant(pack, filled(32, 5))
        plant(library, filled(32, 6))
        useDatabase(referencingDatabase({
            themePacks: [{ id: 'pack-one', name: 'Pack One', version: 1, archive: assetKeyOf(pack) }],
            utilityLibrary: [{ v: 1, id: 'skill-one', kind: 'skill', name: 'skill-one', asset: assetKeyOf(library) }],
        }))
        onStore2Page()

        expectSaved(await SaveLocalBackup({ askLeaveOut: async () => true }))

        const names = assetEntryNames()
        expect(names).toContain(A)
        expect(names).not.toContain(pack)
        expect(names).not.toContain(library)
    })

    test('guard: an image only a Hybrid assistant names stays out of the file, one a persona also names is written once', async () => {
        const shared = hashedName('3d4e5f60', 'png')
        const assistantOnly = hashedName('4e5f6071', 'gif')
        plantStore()
        plant(shared, filled(32, 5))
        plant(assistantOnly, filled(32, 6))
        useDatabase(referencingDatabase({
            personas: [{ id: 'persona-one', name: 'Persona', icon: assetKeyOf(shared) }],
            utilityAssistants: [{ v: 1, id: 'assistant-one', presetId: 'preset-one', name: 'A', icon: assetKeyOf(shared), states: { working: assetKeyOf(assistantOnly) } }],
        }))
        onStore2Page()

        expectSaved(await SaveLocalBackup())

        const names = assetEntryNames()
        expect(names).toContain(A)
        expect(names.filter((name) => name === shared)).toHaveLength(1)
        expect(names).not.toContain(assistantOnly)
        expect(fakeFs.removeLog).toEqual([])
    })

    test('E1 an export changes nothing in the store: the same keys and bytes, no removal', async () => {
        plantStore()
        useDatabase(referencingDatabase())
        onStore2Page()
        const before = storedAssetBytes()

        expectSaved(await SaveLocalBackup())

        expect(storedAssetBytes()).toEqual(before)
        expect(fakeFs.removeLog).toEqual([])
    })
})

describe('the selection falls back to every asset', () => {
    test('F1 guard: a page whose mode is unset exports every listed file', async () => {
        plantStore()
        useDatabase(referencingDatabase())

        expectSaved(await SaveLocalBackup())

        expect(assetEntryNames()).toContain(O)
        expect(assetEntryNames()).toContain(A)
    })

    test('F1 guard: a read-only page exports every listed file', async () => {
        plantStore()
        useDatabase(referencingDatabase())
        setPageStorageMode({ kind: 'read-only', reason: 'backend-unavailable' })

        expectSaved(await SaveLocalBackup())

        expect(assetEntryNames()).toContain(O)
        expect(assetEntryNames()).toContain(A)
    })
})

describe('a file referenced after the early selection (the encode-time top-up)', () => {
    /** A database holding a theme pack, so the fork-only summary is non-empty and `askLeaveOut` is asked. */
    function lateReferencingDatabase(): { db: Database, asked: () => number, options: BackupExportOptions } {
        const db = referencingDatabase({ themePacks: [{ id: 'pack-one', name: 'Pack One', version: 1 }] })
        let asked = 0
        const options: BackupExportOptions = {
            askLeaveOut: async () => {
                asked += 1
                ;(db.characters as unknown as Record<string, unknown>[]).push(characterOf({ chaId: 'cha-late', name: 'Late', image: F }))
                return true
            },
        }
        return { db, asked: () => asked, options }
    }

    test('R7 guard: a character gaining image F after the listing has F in the file once, before the database, and it restores', async () => {
        plantStore()
        plant(F, BYTES.F)
        const { db, asked, options } = lateReferencingDatabase()
        useDatabase(db)
        onStore2Page()

        expectSaved(await SaveLocalBackup(options))

        expect(asked(), 'the hook ran').toBe(1)
        const entries = entriesOfBackup(exportedFile())
        const names = entries.map((entry) => entry.name)
        expect(names).toContain(F)
        expect(duplicatesOf(names), 'every entry name occurs once').toEqual([])
        expect(names.indexOf(F)).toBeLessThan(names.indexOf('database.risudat'))
        expect(same(entries.find((entry) => entry.name === F)?.data, BYTES.F)).toBe(true)

        const file = exportedFile()
        for (const key of [...fakeFs.files.keys()].filter((key) => key.startsWith('assets/'))) {
            fakeFs.files.delete(key)
        }
        await restoreBytes(file)
        expect(same(fakeFs.files.get(assetKeyOf(F)), BYTES.F), 'F is stored by the restore').toBe(true)
    })

    test('R8 behaviour change: a late file at or over the limit is left out and named in the finished report', async () => {
        plantStore()
        plant(F, BYTES.F)
        const { db, options } = lateReferencingDatabase()
        useDatabase(db)
        onStore2Page()

        const outcome = await SaveLocalBackup({ ...options, limitBytes: 1024 })

        expectSaved(outcome)
        expect(assetEntryNames(), 'F becomes an entry when the late size rule is dropped').not.toContain(F)
        expect(outcome.status === 'saved' ? outcome.omitted.assets : []).toContain(assetKeyOf(F))
        expect(alertMdMock.mock.calls.map((call) => String(call[0])).join('\n')).toContain(assetKeyOf(F))
        void encoder
    })
})
