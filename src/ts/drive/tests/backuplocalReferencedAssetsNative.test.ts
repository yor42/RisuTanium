// @vitest-environment happy-dom

/**
 * The native route of a full `.bin` export (`SaveLocalBackup`, `src/ts/drive/backuplocal.ts`) on a store2 page: the page
 * pushes to the native side only the `assets/` keys the written data references (`drive/binAssetSelection.ts`), the keys
 * a character gains after the early selection are pushed once by the encode-time top-up, and a late key at or over the
 * limit is not pushed and joins the finished report's missing list. A store2 stub's body-only references (its emotion and
 * additional assets live only in its entity) count: the stub is read from its entity like the page reads it.
 *
 * The Tauri side is `nativeExportFake.ts`, an in-memory model of the `native_export_*` commands over the desktop transport
 * fake and the file model of `tauriFsFake.ts`; it copies exactly the keys pushed to it. A mocked command is not evidence
 * about the native backend; the Rust side is covered by the `native_export` tests of `src-tauri`.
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
const BACKUP_PATH = vi.hoisted(() => 'C:/t1-backups/referenced-backup.bin')
const backupSink = vi.hoisted(() => ({ writes: [] as Uint8Array[] }))
const hooks = vi.hoisted(() => ({
    /** Called before every invoke. */
    onInvoke: null as null | ((command: string, args: unknown) => void),
}))
/** The characters the page's store2 entities hold, by entity key: what `readColdStorageItem` answers for a stub. */
const entityBodies = vi.hoisted(() => new Map<string, unknown>())
const fakeFs = await vi.hoisted(async () => (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true }))
const desktop = await vi.hoisted(async () => (await import('src/ts/storage/tests/tauriDesktopFake')).createDesktopInvoke(fakeFs, { cap: 4 * 1024 * 1024 }))
const getDatabaseMock = vi.hoisted(() => vi.fn(() => ({}) as unknown as Database))
const setDatabaseMock = vi.hoisted(() => vi.fn())
const alertErrorMock = vi.hoisted(() => vi.fn())
const alertConfirmMock = vi.hoisted(() => vi.fn(async (_message: string) => true))
const alertMdMock = vi.hoisted(() => vi.fn())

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
    invoke: async (command: string, args?: unknown, options?: unknown) => {
        hooks.onInvoke?.(command, args)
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

// The page's store2 entities: a stub's entity read answers the character a test registered, any other unit is missing.
vi.mock(import('src/ts/process/coldstorage.svelte'), async () => {
    const { getColdStorageBackupKey } = await import('src/ts/process/coldstorageData')
    return {
        collectColdStorageBackupPayloads: vi.fn(async () => ({ payloads: [], missingKeys: [], invalidKeys: [] })),
        readColdStorageItem: vi.fn(async (key: string) => entityBodies.has(key) ? { status: 'ok', value: { character: entityBodies.get(key) } } : { status: 'missing' }),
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
vi.mock(import('src/ts/drive/storeImport'), (importOriginal) => store2ShellMock(shell)(importOriginal))

//#endregion

import { resetStore2ShellBox, store2ShellMock, useStore2RestorePage, type Store2ShellBox } from './store2ShellStub'
import { SaveLocalBackup, type BackupExportOptions } from 'src/ts/drive/backuplocal'
import { dbWriteLock } from 'src/ts/globalApi.svelte'
import { resetTaskHostForTests } from 'src/ts/alertTask.svelte'
import { resetByteTransportForTests } from 'src/ts/storage/tauriByteTransport'
import { resetAssetBatchAvailabilityForTests } from 'src/ts/storage/tauriAssetBatch'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { createTauriFilesStore } from 'src/ts/storage/store/tauriFilesStore'
import type { ExportOutcome } from 'src/ts/drive/operationEnd'
import { injectRestoreStore } from './restoreSupport'
import { createNativeExportFake } from './nativeExportFake'
import { assetKeyOf, characterOf, databaseOf, duplicatesOf, entriesOfBackup, hashedName } from './referencedAssetFixtures'

const nativeFake = createNativeExportFake({ fs: fakeFs, desktop })

//#region helpers

function filled(size: number, fill: number): Uint8Array {
    return new Uint8Array(size).fill(fill)
}

/** Referenced by a character, as the application writes them. */
const A = hashedName('0a1b2c3d', 'png')
const E = hashedName('1b2c3d4e', 'webp')
/** Referenced only by a stub's entity body. */
const STUB_IMAGE = hashedName('3d4e5f60', 'png')
const STUB_EMOTION = hashedName('4e5f6071', 'webp')
const STUB_EXTRA = hashedName('5f607182', 'mp3')
/** Referenced after the early selection by the hook of R7n/R8n. */
const F = hashedName('2c3d4e5f', 'png')
/** Unreferenced. */
const O = '0-orphan.png'
const ENTITY = '0123456789abcdefghijklmnop'

function plant(name: string, bytes: Uint8Array): void {
    fakeFs.plant(assetKeyOf(name), bytes)
    if (bytes.length >= 32) {
        nativeFake.watchAsset(assetKeyOf(name), bytes)
    }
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

/** The keys the page pushed to the native side, in push order. */
function pushedKeys(): string[] {
    return pushed
}
let pushed: string[] = []

/** The entry names the native side wrote to the file, except the database. */
function outputAssetNames(): string[] {
    const output = nativeFake.outputBytes()
    return output === null ? [] : entriesOfBackup(output).map((entry) => entry.name).filter((name) => name !== 'database.risudat')
}

function savedOmittedAssets(outcome: ExportOutcome): string[] {
    return outcome.status === 'saved' ? [...outcome.omitted.assets] : []
}

function expectSaved(outcome: ExportOutcome): void {
    expect(JSON.stringify(outcome)).toContain('"status":"saved"')
}

/** A database whose fork-only summary is non-empty, with a hook that adds a character holding `F` once it is asked. */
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

let dbWriteLockSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
    resetTaskHostForTests()
    platformBox.isTauri = true
    backupSink.writes.length = 0
    pushed = []
    entityBodies.clear()
    desktop.reset()
    nativeFake.reset()
    resetByteTransportForTests()
    resetAssetBatchAvailabilityForTests()
    fakeFs.reset()
    fakeFs.directories.add('assets')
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
    hooks.onInvoke = (command, args) => {
        if (command === 'native_export_keys') {
            const keys = (args as { keys?: unknown } | undefined)?.keys
            if (Array.isArray(keys)) {
                pushed.push(...keys.filter((key): key is string => typeof key === 'string'))
            }
        }
    }
})

afterEach(() => {
    hooks.onInvoke = null
    resetBusyActionsForTest()
    dbWriteLockSpy.mockRestore()
    vi.restoreAllMocks()
})

describe('the native route pushes the referenced assets only', () => {
    test('R3 the keys pushed are the referenced ones, each once, and the file holds them with their bytes', async () => {
        plant(O, filled(64, 1))
        plant(A, filled(64, 7))
        plant(E, filled(64, 8))
        useDatabase(referencingDatabase())
        onStore2Page()

        expectSaved(await SaveLocalBackup())

        expect(nativeFake.callsOf('native_export_start')).toHaveLength(1)
        expect(pushedKeys()).toContain(assetKeyOf(A))
        expect(pushedKeys()).toContain(assetKeyOf(E))
        expect(pushedKeys()).not.toContain(assetKeyOf(O))
        expect(duplicatesOf(pushedKeys()), 'every pushed key occurs once').toEqual([])
        expect(outputAssetNames().sort()).toEqual([A, E].sort())
    })

    test('R9n a stub of an entity: the assets only its entity body names are pushed, an unreferenced one is not', async () => {
        plant(O, filled(64, 1))
        plant(STUB_IMAGE, filled(64, 3))
        plant(STUB_EMOTION, filled(64, 4))
        plant(STUB_EXTRA, filled(64, 5))
        entityBodies.set(ENTITY, characterOf({ chaId: 'cha-stub', name: 'Stub', image: STUB_IMAGE, emotionImages: [STUB_EMOTION], additionalAssets: [STUB_EXTRA] }))
        // The stub as the page holds it: the shard entry's own fields only.
        useDatabase(databaseOf({ characters: [characterOf({ chaId: 'cha-stub', name: 'Stub', image: STUB_IMAGE, coldstorage: ENTITY })] }))
        onStore2Page()

        expectSaved(await SaveLocalBackup())

        const names = outputAssetNames()
        expect(names.some((name) => /^coldstorage_.+\.json$/.test(name)), 'the stub was exported as a unit entry (stub mode)').toBe(true)
        expect(pushedKeys()).toContain(assetKeyOf(STUB_EMOTION))
        expect(pushedKeys()).toContain(assetKeyOf(STUB_EXTRA))
        expect(pushedKeys()).toContain(assetKeyOf(STUB_IMAGE))
        expect(pushedKeys()).not.toContain(assetKeyOf(O))
        expect(duplicatesOf(pushedKeys())).toEqual([])
    })
})

describe('a key referenced after the early selection, on the native route', () => {
    test('R7n guard: the key is pushed once and every pushed key occurs once', async () => {
        plant(O, filled(64, 1))
        plant(A, filled(64, 7))
        plant(E, filled(64, 8))
        plant(F, filled(2048, 9))
        const { db, asked, options } = lateReferencingDatabase()
        useDatabase(db)
        onStore2Page()

        expectSaved(await SaveLocalBackup(options))

        expect(asked(), 'the hook ran').toBe(1)
        expect(pushedKeys()).toContain(assetKeyOf(F))
        expect(duplicatesOf(pushedKeys()), 'every pushed key occurs once').toEqual([])
        expect(outputAssetNames()).toContain(F)
    })

    test('R8n behaviour change: a late key at or over the limit is not pushed and the finished report names it', async () => {
        plant(A, filled(64, 7))
        plant(E, filled(64, 8))
        plant(F, filled(2048, 9))
        const { db, options } = lateReferencingDatabase()
        useDatabase(db)
        onStore2Page()

        const outcome = await SaveLocalBackup({ ...options, limitBytes: 1024 })

        expectSaved(outcome)
        expect(pushedKeys(), 'F is not pushed when the late size rule is kept').not.toContain(assetKeyOf(F))
        expect(savedOmittedAssets(outcome)).toContain(assetKeyOf(F))
    })
})
