// @vitest-environment happy-dom

/**
 * The native route of the `.bin` import on an Android page (`src/ts/drive/nativeImport.ts` and the native branch of
 * `LoadLocalBackup`): the page opens the picked file's content link in Rust, checks it is the file the page holds, lists
 * and plans, and Rust copies the assets; no asset byte travels through the page. The seven `native_import_*` commands are
 * the TypeScript fake of `nativeImportFake.ts` over the shared vectors of `binGoldens/native-copy`. A mocked command is
 * not evidence about the native backend; the Rust side is covered by the `native_import` tests of `src-tauri`.
 *
 * Pinned: an opened file and a picked file with a captured link take the native route and store the vectors' expected
 * bytes (regression reproducers T1 and T1c); every refusal before the copy falls back to the JS route or ends the
 * restore as named; the copy ends before the first inlay write and the commit; a restore the native side refuses as busy
 * never falls back.
 */
import { describe, test, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from 'src/ts/storage/database.svelte'

//#region module mocks

const platformBox = vi.hoisted(() => {
    // globalApi.svelte.ts reads navigator.locks once, at module evaluation.
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true })
    return { isTauri: true }
})
const osBox = vi.hoisted(() => ({ os: 'android' }))
// A `.svelte.test.ts` module is compiled by Svelte, which does not take a top-level await, so the fakes are built in one
// hoisted promise that the mock factories await and the file-level bindings below are taken from.
const harness = vi.hoisted(() => Promise.all([
    import('src/ts/storage/tests/tauriFsFake'),
    import('./nativeImportFake'),
    import('src/ts/storage/tests/tauriDesktopFake'),
]).then(([fsModule, fakeModule, desktopModule]) => {
    const fakeFs = fsModule.createFakeTauriFs({ strict: true })
    return {
        fakeFs,
        nativeFake: fakeModule.createNativeImportFake(fakeFs.files),
        desktop: desktopModule.createDesktopInvoke(fakeFs, { cap: 4 * 1024 * 1024 }),
    }
}))
let fakeFs: Awaited<typeof harness>['fakeFs']
let nativeFake: Awaited<typeof harness>['nativeFake']
let desktop: Awaited<typeof harness>['desktop']

interface WireBatch {
    command: 'put_assets_batch' | 'put_assets_batch_b64'
    maxEntryBytes: number | undefined
    keys: string[]
    entryBytes: number
}
/** What reached the stand-in batch commands and the chunk command, in order. */
const wire = vi.hoisted(() => ({
    batches: [] as WireBatch[],
    chunkKeys: [] as string[],
    /** The key whose frame is answered `error` without being written. */
    errorKey: null as string | null,
    /** The 0-based call that rejects as a whole, before anything is written. */
    rejectCall: -1,
    rangeErrors: [] as unknown[],
    /** Stand-in batch calls running now; chunk calls made inside one are not the page's own. */
    inBatch: 0,
    /** Batch calls made and not yet answered, the most at once, and a hold every call waits at before it is recorded. */
    batchOutstanding: 0,
    maxBatchOutstanding: 0,
    batchHold: null as Promise<void> | null,
    /** How many batch calls had started a tick after the first failing call answered; no call may start after that. */
    failureSeen: null as number | null,
}))
const getDatabaseMock = vi.hoisted(() => vi.fn(() => ({}) as unknown as Database))
const setDatabaseMock = vi.hoisted(() => vi.fn())
const alertErrorMock = vi.hoisted(() => vi.fn())
const alertNormalWaitMock = vi.hoisted(() => vi.fn(async (_message: string): Promise<void> => { }))
const reloadMark = vi.hoisted(() => ({ marked: false }))

vi.mock(import('src/ts/reloadGuard'), () => ({
    markAppInitiatedReload: () => { reloadMark.marked = true },
    isAppInitiatedReload: () => reloadMark.marked,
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

vi.mock('@tauri-apps/plugin-fs', async () => ({ ...(await harness).fakeFs.module }))

vi.mock('@tauri-apps/plugin-process', () => ({
    relaunch: vi.fn(async () => { }),
}))

/** The desktop dialog's `open`: what it answers, and every call's options. */
const dialogBox = vi.hoisted(() => ({
    answer: null as (() => Promise<string | string[] | null>) | null,
    calls: [] as unknown[],
}))

vi.mock('@tauri-apps/plugin-dialog', () => ({
    save: vi.fn(async () => 'backup-output.bin'),
    open: async (options: unknown) => {
        dialogBox.calls.push(options)
        if (dialogBox.answer === null) {
            throw new Error('scratch: the dialog was not arranged')
        }
        return dialogBox.answer()
    },
}))

/** What the `.rtb` restore was asked: the run options of each call. The restore itself is replaced. */
const rtbBox = vi.hoisted(() => ({ runs: [] as ({ firstRun?: boolean, card?: boolean } | undefined)[] }))

vi.mock('src/ts/drive/rtbRestoreEntry', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/drive/rtbRestoreEntry')>()
    return {
        ...original,
        runRtbRestore: async (_picked: unknown, _options: unknown, run?: { firstRun?: boolean, card?: boolean }) => {
            rtbBox.runs.push(run)
            return { outcome: 'committed', cause: null }
        },
    }
})

/**
 * The batch commands as recording stand-ins over the page's store. The real
 * `encodePutFrames` runs first, so a call above its size limit rejects here as
 * it does on the page, and the recorded sizes are those of the real frames.
 */
vi.mock('src/ts/storage/tauriAssetBatch', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/storage/tauriAssetBatch')>()
    const { getAppStore } = await import('src/ts/storage/store/appStore')
    const { StoreInvalidKeyError } = await import('src/ts/storage/store/errors')
    function noteFailureAnswered(): void {
        // A macrotask later every consequence of the answer has run, so a call counted after this one started after the failure settled.
        setTimeout(() => { wire.failureSeen ??= wire.batches.length }, 0)
    }
    /** Counts the calls outstanding at once, and holds each at `wire.batchHold` before it is recorded. */
    async function counted(command: WireBatch['command'], entries: readonly { key: string, data: Uint8Array }[], maxEntryBytes: number | undefined) {
        wire.batchOutstanding += 1
        wire.maxBatchOutstanding = Math.max(wire.maxBatchOutstanding, wire.batchOutstanding)
        try {
            if (wire.batchHold !== null) {
                await wire.batchHold
            }
            return await run(command, entries, maxEntryBytes)
        } finally {
            wire.batchOutstanding -= 1
        }
    }
    async function run(command: WireBatch['command'], entries: readonly { key: string, data: Uint8Array }[], maxEntryBytes: number | undefined) {
        const callIndex = wire.batches.length
        try {
            original.encodePutFrames(entries, maxEntryBytes)
        } catch (error) {
            wire.rangeErrors.push(error)
            throw error
        }
        wire.batches.push({
            command,
            maxEntryBytes,
            keys: entries.map((entry) => entry.key),
            entryBytes: entries.reduce((sum, entry) => sum + entry.data.length, 0),
        })
        await Promise.resolve()
        if (callIndex === wire.rejectCall) {
            noteFailureAnswered()
            throw new Error('scratch: the bridge went away')
        }
        const store = await getAppStore()
        const results: Awaited<ReturnType<typeof original.writeAssetBatch>> = []
        // The stand-in writes through the store, whose chunk calls are the native command's own work here.
        wire.inBatch += 1
        try {
            for (const entry of entries) {
                if (entry.key === wire.errorKey) {
                    results.push({ k: 'error', message: 'scratch: disk full' })
                    noteFailureAnswered()
                    continue
                }
                try {
                    await store.write(entry.key, entry.data, 'unconditional')
                    results.push({ k: 'ok' })
                } catch (error) {
                    if (error instanceof StoreInvalidKeyError) {
                        results.push({ k: 'invalid', reason: error.message })
                    } else {
                        throw error
                    }
                }
            }
        } finally {
            wire.inBatch -= 1
        }
        return results
    }
    return {
        ...original,
        writeAssetBatch: (entries: readonly { key: string, data: Uint8Array }[], maxEntryBytes?: number) => counted('put_assets_batch', entries, maxEntryBytes),
        writeAssetBatchB64: (entries: readonly { key: string, data: Uint8Array }[], maxEntryBytes: number) => counted('put_assets_batch_b64', entries, maxEntryBytes),
    }
})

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
    alertConfirm: vi.fn(async () => true),
    alertError: alertErrorMock,
    alertWait: vi.fn(),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
    alertToast: vi.fn(),
    alertInput: vi.fn(),
    alertNormalWait: alertNormalWaitMock,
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

vi.mock('@tauri-apps/api/core', async () => {
    const made = await harness
    return {
        convertFileSrc: vi.fn((p: string) => p),
        invoke: async (command: string, args?: unknown, options?: unknown) => {
            if (made.nativeFake.handles(command)) {
                return made.nativeFake.invoke(command, (args ?? {}) as Record<string, unknown>)
            }
            if (command === 'write_chunk' && wire.inBatch === 0) {
                wire.chunkKeys.push((args as { key: string }).key)
            }
            if (command === 'list_assets_sized') {
                // As the command answers: every key under assets/ with its size, and no temp file of a write in progress.
                return made.fakeFs.listing('assets')
                    .filter((name) => !name.includes('risu-write'))
                    .map((name) => [`assets/${name}`, made.fakeFs.files.get(`assets/${name}`)?.length ?? 0])
            }
            return (made.desktop.invoke as (command: string, args?: unknown, options?: unknown) => Promise<unknown>)(command, args, options)
        },
    }
})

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
vi.mock(import('src/ts/drive/storeImport'), (importOriginal) => store2ShellMock(shell)(importOriginal))

/** What a card restore reported to the seam, in order; `done` is -1 for a call that carries no amount. */
interface SeamCall {
    kind: 'phase' | 'bytes'
    step: string
    done: number
    text: string | null
}
const seam = vi.hoisted(() => ({ calls: [] as SeamCall[], token: null as { cancel(): void, readonly cancelled: boolean } | null }))

// The real card seam, recording the progress calls the restore makes on it. The legacy `LoadLocalBackup()` route never
// builds a card, so the tests above run as before.
vi.mock('src/ts/drive/restoreProgress', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/drive/restoreProgress')>()
    const { ExportCancelToken } = await import('src/ts/exportCancel')
    return {
        ...actual,
        cardRestoreProgress: (...args: Parameters<typeof actual.cardRestoreProgress>) => {
            // The card's cancel switch, kept so a test can press Cancel as the person does.
            const token = args[1] === undefined ? new ExportCancelToken() : args[1]
            seam.token = token
            const real = actual.cardRestoreProgress(args[0], token)
            return {
                ...real,
                get cancelRequested() { return real.cancelRequested },
                lockCancel() {
                    timeline.marks.push('lockCancel')
                    return real.lockCancel()
                },
                phase(step: string, text: string | null) {
                    seam.calls.push({ kind: 'phase', step, done: -1, text })
                    real.phase(step, text)
                },
                bytes(step: string, done: number, total: number, text: string | null) {
                    seam.calls.push({ kind: 'bytes', step, done, text })
                    real.bytes(step, done, total, text)
                },
            }
        },
    }
})

/** The bytes a `content://` link opens for the opened-file route's source. */
const openedBytes = vi.hoisted(() => new Map<string, Uint8Array>())

/** The desktop sources opened by path: how many, how many were closed, and whether the next open fails. */
const sourceLog = vi.hoisted(() => ({ opened: [] as string[], closed: 0, failOpen: false }))

vi.mock('src/ts/importSource', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/importSource')>()
    return {
        ...original,
        openDesktopImportSource: vi.fn(async (path: string) => {
            sourceLog.opened.push(path)
            if (sourceLog.failOpen) {
                throw new Error('scratch: the file cannot be opened')
            }
            const source = original.importSourceOfBytes('backup.bin', openedBytes.get(path) ?? new Uint8Array())
            const close = source.close.bind(source)
            source.close = async () => {
                sourceLog.closed += 1
                await close()
            }
            return source
        }),
    }
})

/** Whether the Tauri piece source (the reader of held values) is absent, as on a page whose store cannot read pieces. */
const pieceSource = vi.hoisted(() => ({ absent: false, throws: false, threw: 0 }))

vi.mock('src/ts/drive/assetPieces', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/drive/assetPieces')>()
    return {
        ...original,
        exportTauriPieceSource: async () => {
            if (pieceSource.throws) {
                pieceSource.threw += 1
                throw new Error('scratch: the piece source failed')
            }
            return pieceSource.absent ? null : original.exportTauriPieceSource()
        },
    }
})

// The real inlay store with each inlay write recorded in `shell.events`, so a test can tell it from the close and the commit.
vi.mock('src/ts/process/files/inlayStore', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/process/files/inlayStore')>()
    return {
        ...original,
        writeAppInlay: async (...args: Parameters<typeof original.writeAppInlay>) => {
            shell.events.push('inlay')
            return original.writeAppInlay(...args)
        },
    }
})

/** Ordered marks of the settle step and the native commands, to prove the settle precedes the copy. */
const timeline = vi.hoisted(() => ({ marks: [] as string[] }))

vi.mock('src/ts/storage/assetDeleteHold', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/storage/assetDeleteHold')>()
    return {
        ...original,
        assetDeletionSettled: async () => {
            await original.assetDeletionSettled()
            timeline.marks.push('settled')
        },
    }
})

//#endregion

import { resetStore2ShellBox, store2ShellMock, useStore2RestorePage, type Store2ShellBox } from './store2ShellStub'
import { LoadOpenedLocalBackup, restoreOpenedBackup } from 'src/ts/drive/backuplocal'
import { loadBackupFromPicker } from 'src/ts/drive/backupRouter'
import { dbWriteLock, listAssetsWrittenThisPage } from 'src/ts/globalApi.svelte'
import { overrideNativePollSleepForTests, nativeImportJobActive, setNativeImportJob } from 'src/ts/drive/nativeImport'
import { language } from 'src/lang'
import { alertWait } from 'src/ts/alert'
import { importSourceOfBytes } from 'src/ts/importSource'
import { inlayEntryName, inlayIdHash } from 'src/ts/drive/inlayBackupCodec'
import { readAppInlayBody } from 'src/ts/process/files/inlayStore'
import { getAppStore } from 'src/ts/storage/store/appStore'
import { createTauriFilesStore } from 'src/ts/storage/store/tauriFilesStore'
import { resetByteTransportForTests } from 'src/ts/storage/tauriByteTransport'
import { resetAssetBatchAvailabilityForTests } from 'src/ts/storage/tauriAssetBatch'
import { overrideBackupWindowBytes } from 'src/ts/drive/backupContainer'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { vectorBytes, type Vectors } from './nativeCopyVectors'
import { encodeRisuSaveLegacy } from 'src/ts/storage/risuSave'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import * as path from 'node:path'

//#region helpers

const URI = 'content://com.android.providers.downloads.documents/document/1'
/** A path the desktop dialog answers; synthetic, never read from disk. */
const DPATH = 'C:\\scratch\\picked\\backup.bin'
const VECTOR_DIR = path.resolve(process.cwd(), 'src/ts/drive/tests/binGoldens/native-copy')

function sha256Of(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex')
}

function committedVectors(): { bin: Uint8Array, json: Vectors } {
    return {
        bin: new Uint8Array(fs.readFileSync(path.join(VECTOR_DIR, 'vectors.bin'))),
        json: JSON.parse(fs.readFileSync(path.join(VECTOR_DIR, 'vectors.json'), 'utf8')) as Vectors,
    }
}

function asBlobPart(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
    return bytes as unknown as Uint8Array<ArrayBuffer>
}

/** The assets the store holds now, by key, as the hash of their bytes. */
function storedHashes(): Record<string, string> {
    const stored: Record<string, string> = {}
    for (const [key, bytes] of fakeFs.files) {
        if (key.startsWith('assets/')) {
            stored[key] = sha256Of(bytes)
        }
    }
    return stored
}

/** The vectors as the bytes of a picked or opened file, with the held plant and the refused key of `vectors.json.expected`. */
function arrangeVectors(): { bin: Uint8Array, json: Vectors } {
    const vectors = committedVectors()
    for (const name of vectors.json.expected.heldPlanted) {
        fakeFs.plant(`assets/${name}`, vectorBytes(name))
    }
    for (const skipped of vectors.json.expected.skipped) {
        nativeFake.ctl.invalidKeys.add(`assets/${skipped.name}`)
    }
    nativeFake.sources.set(URI, vectors.bin)
    openedBytes.set(URI, vectors.bin)
    return vectors
}

/** The vectors with one valid single-part inlay in front of them, as the bytes of a picked or opened file. */
async function arrangeVectorsWithInlay(): Promise<{ bin: Uint8Array, json: Vectors, id: string }> {
    const vectors = arrangeVectors()
    const id = 'native-route-inlay'
    const encoder = new TextEncoder()
    const body = new Uint8Array(64).map((_, i) => (i * 7 + 3) % 251)
    const header = encoder.encode(JSON.stringify({
        v: 1, id, repr: 'blob', mime: 'image/x', fields: { name: id, ext: 'bin', type: 'image' }, len: body.length, parts: 1,
    }))
    const name = encoder.encode(inlayEntryName(await inlayIdHash(id), 0))
    const data = new Uint8Array(4 + header.length + body.length)
    new DataView(data.buffer).setUint32(0, header.length, true)
    data.set(header, 4)
    data.set(body, 4 + header.length)
    const chunk = new Uint8Array(4 + name.length + 4 + data.length)
    const view = new DataView(chunk.buffer)
    view.setUint32(0, name.length, true)
    chunk.set(name, 4)
    view.setUint32(4 + name.length, data.length, true)
    chunk.set(data, 8 + name.length)
    const bin = new Uint8Array(chunk.length + vectors.bin.length)
    bin.set(chunk, 0)
    bin.set(vectors.bin, chunk.length)
    nativeFake.sources.set(URI, bin)
    openedBytes.set(URI, bin)
    return { bin, json: vectors.json, id }
}

/** The vectors as a desktop pick: the same bytes served by path to the native fake and to the page's source. */
function arrangeDesktopPick(bin?: Uint8Array): { bin: Uint8Array, json: Vectors } {
    const vectors = arrangeVectors()
    const bytes = bin ?? vectors.bin
    osBox.os = 'windows'
    nativeFake.sources.set(DPATH, bytes)
    openedBytes.set(DPATH, bytes)
    dialogBox.answer = async () => DPATH
    return { bin: bytes, json: vectors.json }
}

/** The vectors with a database entry in front whose `didFirstSetup` is false, so a first-run restore is visible in the commit. */
function vectorsWithDatabase(vectorsBin: Uint8Array): Uint8Array {
    const database = { characters: [], personas: [], characterOrder: [], botPresets: [], didFirstSetup: false } as unknown as Database
    const body = encodeRisuSaveLegacy(database, 'noCompression')
    const name = new TextEncoder().encode('database.risudat')
    const chunk = new Uint8Array(4 + name.length + 4 + body.length)
    const view = new DataView(chunk.buffer)
    view.setUint32(0, name.length, true)
    chunk.set(name, 4)
    view.setUint32(4 + name.length, body.length, true)
    chunk.set(body, 8 + name.length)
    const out = new Uint8Array(chunk.length + vectorsBin.length)
    out.set(chunk, 0)
    out.set(vectorsBin, chunk.length)
    return out
}

/** A sealed `.rtb` header: classified `rtb` whatever the file is named. */
function sealedRtb(): Uint8Array {
    return new Uint8Array([0x52, 0x54, 0x42, 0x58, 0x0D, 0x0A, 0x1A, 0x0A, 1, 0, 9, 9, 9, 9, 9, 9])
}

/** Runs an opened-file restore that carries the native link of `URI` over `bin`. */
function loadNative(bin: Uint8Array): ReturnType<typeof LoadOpenedLocalBackup> {
    const source = importSourceOfBytes('backup.bin', bin)
    const run = LoadOpenedLocalBackup({ source, name: 'backup.bin', lastModified: 0, native: { kind: 'contentUri', uri: URI } } as Parameters<typeof LoadOpenedLocalBackup>[0], { card: true })
    lastRestore = run
    return run
}

/** Asset bytes that went through the page: a batch call, or a per-asset chunk write made by the page itself. */
function pageAssetWrites(): number {
    return wire.batches.length + wire.chunkKeys.filter((key) => key.startsWith('assets/')).length
}

function commandsCalled(): string[] {
    return nativeFake.calls.map((call) => call.command)
}

/** What the page posted on the host channel, and the order of the arm and the click. */
const posts: { bridge: string, method: string, args: unknown[], id?: number }[] = []
const order: string[] = []

/**
 * A host channel that answers `importPick.take` with `uri` only for the token it saw armed, and never answers an arm. The
 * reply comes in a later turn, as the host's does.
 */
function installChannel(uri: string): { armed: () => string | null } {
    let armed: string | null = null
    let listener: ((event: { data: unknown }) => void) | null = null
    window.__risuTaniumHost = {
        postMessage(message: string) {
            const parsed = JSON.parse(message) as { bridge: string, method: string, args: unknown[], id?: number }
            posts.push(parsed)
            if (parsed.bridge !== 'importPick') {
                return
            }
            if (parsed.method === 'arm') {
                armed = String(parsed.args[0])
                order.push('arm')
                return
            }
            if (parsed.method === 'take') {
                const matches = parsed.args[0] === armed
                setTimeout(() => {
                    listener?.({ data: JSON.stringify({ id: parsed.id, method: 'importPick.take', uri: matches ? uri : null }) })
                }, 0)
            }
        },
        addEventListener(_type, next) { listener = next },
        removeEventListener() { listener = null },
    }
    return { armed: () => armed }
}

let capturedInput: HTMLInputElement | null = null
let createElementSpy: ReturnType<typeof vi.spyOn>
let dbWriteLockSpy: ReturnType<typeof vi.spyOn>
let lastRestore: Promise<unknown> | null = null
/** When set, a click on the router's file input answers with this file, as the person's pick does. */
let domPick: File | null = null

/** Picks `file` on the input the router opened and runs the router's `change` handler. */
function pickOnto(file: File): Promise<void> {
    const input = capturedInput
    if (!input) {
        throw new Error('the router did not create a file input')
    }
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    const handler = input.onchange as unknown as (ev: Event) => Promise<void>
    const run = handler.call(input, new Event('change'))
    lastRestore = run
    return run
}

//#endregion

beforeAll(async () => {
    ;({ fakeFs, nativeFake, desktop } = await harness)
})

beforeEach(() => {
    platformBox.isTauri = true
    osBox.os = 'android'
    desktop.reset()
    nativeFake.reset()
    openedBytes.clear()
    dialogBox.answer = null
    dialogBox.calls.length = 0
    rtbBox.runs.length = 0
    sourceLog.opened.length = 0
    sourceLog.closed = 0
    sourceLog.failOpen = false
    domPick = null
    posts.length = 0
    order.length = 0
    wire.batches.length = 0
    wire.chunkKeys.length = 0
    wire.errorKey = null
    wire.rejectCall = -1
    wire.rangeErrors.length = 0
    wire.inBatch = 0
    resetByteTransportForTests()
    resetAssetBatchAvailabilityForTests()
    fakeFs.reset()
    fakeFs.directories.add('assets')
    resetStore2ShellBox(shell)
    seam.calls.length = 0
    seam.token = null
    pieceSource.absent = false
    pieceSource.throws = false
    pieceSource.threw = 0
    timeline.marks.length = 0
    setNativeImportJob(false)
    overrideNativePollSleepForTests(async () => { })
    localStorage.setItem('risu-measure-import', 'on')
    ;(globalThis as unknown as { __risuImportPhases?: { reset(): void } }).__risuImportPhases?.reset()
    setDatabaseMock.mockReset()
    alertErrorMock.mockReset()
    alertNormalWaitMock.mockReset().mockImplementation(async () => { })
    reloadMark.marked = false
    vi.spyOn(console, 'error').mockImplementation(() => { })
    useStore2RestorePage(createTauriFilesStore({ platform: 'posix' }))
    getDatabaseMock.mockImplementation(() => ({ characters: [], personas: [], characterOrder: [], botPresets: [] }) as unknown as Database)
    dbWriteLockSpy = vi.spyOn(dbWriteLock, 'acquire').mockResolvedValue(() => { })

    capturedInput = null
    const realCreateElement = document.createElement.bind(document)
    createElementSpy = vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
        const el = realCreateElement(tag)
        if (tag === 'input') {
            capturedInput = el as HTMLInputElement
            vi.spyOn(el as HTMLInputElement, 'click').mockImplementation(() => {
                order.push('click')
                if (domPick !== null) {
                    const file = domPick
                    setTimeout(() => { void pickOnto(file) }, 0)
                }
            })
        }
        return el
    })
})

afterEach(async () => {
    if (lastRestore !== null) {
        await Promise.race([lastRestore.then(() => true, () => true), new Promise((resolve) => setTimeout(resolve, 2000))])
    }
    lastRestore = null
    capturedInput = null
    window.__risuTaniumHost = undefined
    delete (window as unknown as { __risuTaniumImportPickHost?: unknown }).__risuTaniumImportPickHost
    resetBusyActionsForTest()
    overrideBackupWindowBytes(null)
    overrideNativePollSleepForTests(null)
    localStorage.removeItem('risu-measure-import')
    localStorage.removeItem('risu-measure-native-workers')
    localStorage.removeItem('risu-measure-native-identity')
    vi.mocked(alertWait).mockReset()
    osBox.os = 'android'
    createElementSpy.mockRestore()
    dbWriteLockSpy.mockRestore()
    vi.restoreAllMocks()
})

describe('the native route of an Android restore', () => {
    // Regression reproducer (T1a): on the base the JS route sends every asset through the batch command.
    test('T1a: a file another app opened is copied by native, and the page sends no asset byte', async () => {
        const vectors = arrangeVectors()

        const end = await restoreOpenedBackup({ name: 'backup.bin', path: URI })

        expect(pageAssetWrites()).toBe(0)
        expect(commandsCalled()).toContain('native_import_open_uri')
        expect(nativeFake.calls.find((call) => call.command === 'native_import_open_uri')?.args.uri).toBe(URI)
        expect(commandsCalled()).toContain('native_import_copy')
        expect(storedHashes()).toEqual(vectors.json.expected.stored)
        expect(shell.commits).toHaveLength(1)
        expect(end).toBe('pageEnding')
    })

    // Regression reproducer (#1088): on the base the done message carries no route note.
    test('#1088: the done message names the native route, and holds no path or file name', async () => {
        arrangeVectors()

        await restoreOpenedBackup({ name: 'backup.bin', path: URI })

        const shown = vi.mocked(alertWait).mock.calls.map((call) => String(call[0]))
        const done = shown.find((text) => text.startsWith(language.store2ImportDone))
        expect(done).toBe(`${language.store2ImportDone} ${language.store2ImportRouteNative}`)
        for (const note of [language.store2ImportRouteNative, language.store2ImportRouteStandard, language.store2ImportRouteFallback]) {
            expect(note).not.toMatch(/backup\.bin|content:|[\\/]/)
        }
    })

    test('#1088: a refused native route names the standard route in the done message', async () => {
        arrangeVectors()
        nativeFake.ctl.sizeOverride = 1

        await restoreOpenedBackup({ name: 'backup.bin', path: URI })

        const shown = vi.mocked(alertWait).mock.calls.map((call) => String(call[0]))
        expect(shown).toContain(`${language.store2ImportDone} ${language.store2ImportRouteFallback}`)
    })

    test('#1088: a restore the native route was never offered to names the standard route', async () => {
        const vectors = arrangeVectors()

        const outcome = loadBackupFromPicker({}, { card: true })
        await pickOnto(new File([asBlobPart(vectors.bin)], 'backup.bin'))
        await outcome

        const shown = vi.mocked(alertWait).mock.calls.map((call) => String(call[0]))
        expect(shown).toContain(`${language.store2ImportDone} ${language.store2ImportRouteStandard}`)
    })

    // Regression reproducer (T1b): the same through the opened-file entry that carries the link.
    test('T1b: LoadOpenedLocalBackup with a native source reports the facts of the vectors and stores their bytes', async () => {
        const vectors = arrangeVectors()
        const source = importSourceOfBytes('backup.bin', vectors.bin)

        const run = LoadOpenedLocalBackup({ source, name: 'backup.bin', lastModified: 0, native: { kind: 'contentUri', uri: URI } } as Parameters<typeof LoadOpenedLocalBackup>[0], { card: true })
        lastRestore = run
        const end = await run

        expect(pageAssetWrites()).toBe(0)
        expect(commandsCalled()).toContain('native_import_copy')
        const assets = end.detail.assets
        expect(assets).not.toBeNull()
        expect(assets!.written).toBe(vectors.json.expected.written)
        expect(assets!.present ?? 0).toBe(vectors.json.expected.present)
        expect(assets!.skipped).toEqual(vectors.json.expected.skipped)
        // The inlay facts of the JS route over the same vectors: the one inlay entry of the file holds no inlay header.
        const inlayName = vectors.json.entries.find((entry) => entry.name.startsWith('risu-inlay-'))!.name
        expect(end.detail.inlays).toEqual({ written: 0, skipped: [{ label: inlayName, reason: 'invalid' }], changed: false })
        expect(storedHashes()).toEqual(vectors.json.expected.stored)
    })

    // Regression reproducer (T1c, channel): the arm is posted and the picker clicked in one turn; the link is taken once.
    test('T1c: a hand pick arms before the click in the same turn, takes the link with the same token, and copies natively', async () => {
        const vectors = arrangeVectors()
        const channel = installChannel(URI)

        const outcome = loadBackupFromPicker({}, { card: true })
        // Synchronously, before any await: the arm was posted, and then the click.
        expect(order).toEqual(['arm', 'click'])
        const token = channel.armed()
        expect(token).toMatch(/^[0-9a-f]{32}$/)

        await pickOnto(new File([asBlobPart(vectors.bin)], 'backup.bin'))
        await outcome

        const take = posts.find((post) => post.bridge === 'importPick' && post.method === 'take')
        expect(take?.args).toEqual([token])
        expect(nativeFake.calls.find((call) => call.command === 'native_import_open_uri')?.args.uri).toBe(URI)
        expect(pageAssetWrites()).toBe(0)
        expect(storedHashes()).toEqual(vectors.json.expected.stored)
        expect(shell.commits).toHaveLength(1)
    })

    // Regression reproducer (T1c, legacy bridge): the same over the separate host object.
    test('T1c: over the legacy host object the arm is posted before the click and the copy is native', async () => {
        const vectors = arrangeVectors()
        let armed: string | null = null
        ;(window as unknown as { __risuTaniumImportPickHost: unknown }).__risuTaniumImportPickHost = {
            arm: (token: string) => { armed = token; order.push('arm'); return true },
            take: (token: string) => token === armed ? URI : '',
        }

        const outcome = loadBackupFromPicker({}, { card: true })
        expect(order).toEqual(['arm', 'click'])

        await pickOnto(new File([asBlobPart(vectors.bin)], 'backup.bin'))
        await outcome

        expect(nativeFake.calls.find((call) => call.command === 'native_import_open_uri')?.args.uri).toBe(URI)
        expect(pageAssetWrites()).toBe(0)
        expect(storedHashes()).toEqual(vectors.json.expected.stored)
    })
})

describe('the refusals and the order of the native route', () => {
    function notes(): string[] {
        const ring = (globalThis as unknown as { __risuImportPhases?: { snapshot(): { phase: string }[] } }).__risuImportPhases
        return ring === undefined ? [] : ring.snapshot().map((record) => record.phase)
    }
    function recordNativeOrder(): void {
        nativeFake.ctl.before = (command) => {
            timeline.marks.push(`native:${command}`)
            if (command === 'native_import_close') {
                shell.events.push('close')
            }
        }
    }

    test('TC1/T20/MD1: every planned key is noted written before the copy, the settle precedes the copy, and the close precedes the commit', async () => {
        const vectors = arrangeVectors()
        recordNativeOrder()
        let plannedKeys: string[] = []
        let notedAtCopy: string[] = []
        nativeFake.ctl.onCopy = (plan) => {
            plannedKeys = plan.map((item) => item.key)
            notedAtCopy = listAssetsWrittenThisPage()
        }
        nativeFake.ctl.copyingPolls = 3

        await restoreOpenedBackup({ name: 'backup.bin', path: URI })

        expect(plannedKeys.length).toBeGreaterThan(0)
        for (const key of plannedKeys) {
            expect(notedAtCopy).toContain(key)
        }
        const lastPlan = timeline.marks.lastIndexOf('native:native_import_plan')
        const copy = timeline.marks.indexOf('native:native_import_copy')
        const settledBetween = timeline.marks.findIndex((mark, index) => mark === 'settled' && index > lastPlan && index < copy)
        expect(settledBetween).toBeGreaterThan(-1)
        const events = shell.events.filter((event) => event === 'close' || event === 'commit')
        expect(events).toEqual(['close', 'commit'])
        expect(storedHashes()).toEqual(vectors.json.expected.stored)
    })

    test('TC1: a valid inlay is written after the native close and before the commit', async () => {
        const arranged = await arrangeVectorsWithInlay()
        nativeFake.ctl.before = (command) => {
            if (command === 'native_import_close') {
                shell.events.push('close')
            }
        }

        const end = await loadNative(arranged.bin)

        expect(end.outcome).toBe('committed')
        expect(pageAssetWrites()).toBe(0)
        expect(shell.events.filter((event) => event === 'close' || event === 'inlay' || event === 'commit')).toEqual(['close', 'inlay', 'commit'])
        expect(end.detail.inlays?.written).toBe(1)
        const stored = await readAppInlayBody(await getAppStore(), arranged.id)
        expect(stored).not.toBeNull()
        expect(shell.commits).toHaveLength(1)
    })

    test('TC1: a close the native side rejects ends the restore as failed with no commit and no inlay write, and the flag stays set', async () => {
        const arranged = await arrangeVectorsWithInlay()
        nativeFake.ctl.refuse.set('native_import_close', 'badState')

        const end = await loadNative(arranged.bin)

        expect(end.outcome).toBe('failed')
        expect(alertErrorMock).toHaveBeenCalledWith(language.backupRestoreFailed)
        expect(shell.events).not.toContain('inlay')
        expect(shell.commits).toHaveLength(0)
        expect(nativeImportJobActive()).toBe(true)
    })

    test('T16: a source that changed during the copy ends the restore with the changed-file message and no commit', async () => {
        arrangeVectors()
        nativeFake.ctl.terminal = 'changed'

        await restoreOpenedBackup({ name: 'backup.bin', path: URI })

        expect(alertErrorMock).toHaveBeenCalledWith(language.backupFileChangedWhileReading)
        expect(shell.commits).toHaveLength(0)
        expect(nativeFake.slotState()).toBe('none')
    })

    test('T16: a failed copy ends the restore as failed with the restore-failed message, no inlay write and no commit', async () => {
        const arranged = await arrangeVectorsWithInlay()
        nativeFake.ctl.terminal = 'failed'

        const end = await loadNative(arranged.bin)

        expect(end.outcome).toBe('failed')
        expect(alertErrorMock).toHaveBeenCalledWith(language.backupRestoreFailed)
        expect(shell.events).not.toContain('inlay')
        expect(shell.commits).toHaveLength(0)
    })

    test('T17: a native side that is busy refuses the restore, names the work in progress, and never falls back', async () => {
        arrangeVectors()
        nativeFake.ctl.refuse.set('native_import_open_uri', 'busy')

        await restoreOpenedBackup({ name: 'backup.bin', path: URI })

        expect(alertErrorMock).toHaveBeenCalledWith(language.backupLoadWorkInProgress)
        expect(shell.commits).toHaveLength(0)
        expect(pageAssetWrites()).toBe(0)
        expect(commandsCalled()).not.toContain('native_import_plan')
        expect(notes()).toContain('native route: busy')
    })

    test('a refusal before the copy falls back to the JS route over the same file and stores the same bytes', async () => {
        const vectors = arrangeVectors()
        nativeFake.ctl.sizeOverride = 1

        await restoreOpenedBackup({ name: 'backup.bin', path: URI })

        expect(notes()).toContain('native route: size mismatch')
        expect(commandsCalled()).not.toContain('native_import_copy')
        expect(pageAssetWrites()).toBeGreaterThan(0)
        expect(shell.commits).toHaveLength(1)
        expect(Object.keys(storedHashes()).sort()).toEqual(Object.keys(vectors.json.expected.stored).sort())
    })

    test('S21: a pick whose link was not captured notes it and restores through the JS route', async () => {
        const vectors = arrangeVectors()
        ;(window as unknown as { __risuTaniumImportPickHost: unknown }).__risuTaniumImportPickHost = {
            arm: () => { order.push('arm'); return true },
            take: () => '',
        }

        const outcome = loadBackupFromPicker({}, { card: true })
        await pickOnto(new File([asBlobPart(vectors.bin)], 'backup.bin'))
        await outcome

        expect(notes()).toContain('native source: none captured')
        expect(commandsCalled()).toEqual([])
        expect(pageAssetWrites()).toBeGreaterThan(0)
        expect(shell.commits).toHaveLength(1)
    })

    test('a restore on a page that cannot capture a link takes no native route and notes nothing about it', async () => {
        const vectors = arrangeVectors()

        const outcome = loadBackupFromPicker({}, { card: true })
        await pickOnto(new File([asBlobPart(vectors.bin)], 'backup.bin'))
        await outcome

        expect(order).toEqual(['click'])
        expect(commandsCalled()).toEqual([])
        expect(notes()).not.toContain('native source: none captured')
        expect(shell.commits).toHaveLength(1)
    })
})

describe('the desktop dialog route', () => {
    function notes(): string[] {
        const ring = (globalThis as unknown as { __risuImportPhases?: { snapshot(): { phase: string }[] } }).__risuImportPhases
        return ring === undefined ? [] : ring.snapshot().map((record) => record.phase)
    }
    function committedDatabase(): Database {
        expect(shell.commits).toHaveLength(1)
        return shell.commits[0].decoded as Database
    }

    // Regression reproducer (TD1, S15): on the base the desktop page opens the DOM file input, so the dialog is never asked
    // and every asset byte crosses the page's batch command.
    test('TD1: a desktop pick copies natively by path, asks the dialog once, and no asset byte crosses the page', async () => {
        const vectors = arrangeDesktopPick()
        domPick = new File([asBlobPart(vectors.bin)], 'backup.bin')

        const end = await loadBackupFromPicker({}, { card: true })

        expect.soft(dialogBox.calls).toHaveLength(1)
        expect.soft(pageAssetWrites()).toBe(0)
        expect(dialogBox.calls[0]).toEqual({ multiple: false, directory: false, filters: [{ name: 'bin, rtb', extensions: ['bin', 'rtb'] }] })
        const commands = commandsCalled()
        expect(commands[0]).toBe('native_import_open_path')
        expect(nativeFake.calls[0].args).toEqual({ path: DPATH })
        expect(commands.indexOf('native_import_copy')).toBeGreaterThan(commands.indexOf('native_import_open_path'))
        expect(commands).not.toContain('native_import_open_uri')
        expect(order).not.toContain('click')
        expect(storedHashes()).toEqual(vectors.json.expected.stored)
        expect(end.outcome).toBe('committed')
        expect(shell.commits).toHaveLength(1)
    })

    // Compatibility guards (TD2): they pass on a correct route and fail on the named mutants.
    test('TD2a: a first-run desktop pick persists didFirstSetup true', async () => {
        arrangeDesktopPick(vectorsWithDatabase(arrangeVectors().bin))

        const end = await loadBackupFromPicker({}, { firstRun: true, card: true })

        expect(end.outcome).toBe('committed')
        expect(commandsCalled()).toContain('native_import_open_path')
        expect(committedDatabase().didFirstSetup).toBe(true)
    })

    test('TD2a: a desktop pick without first run keeps the file\'s own didFirstSetup', async () => {
        arrangeDesktopPick(vectorsWithDatabase(arrangeVectors().bin))

        const end = await loadBackupFromPicker({}, { card: true })

        expect(end.outcome).toBe('committed')
        expect(committedDatabase().didFirstSetup).not.toBe(true)
    })

    test('TD2b: a desktop pick of an .rtb reaches the .rtb restore with the first-run and card options', async () => {
        arrangeDesktopPick(sealedRtb())

        const end = await loadBackupFromPicker({}, { firstRun: true, card: true })

        expect(end.outcome).toBe('committed')
        expect(rtbBox.runs).toEqual([{ firstRun: true, card: true }])
        expect(commandsCalled()).toEqual([])
        expect(sourceLog.closed).toBe(1)
    })

    test('TD2c: a canceled dialog is canceled with no source opened, no native call and no file input', async () => {
        arrangeDesktopPick()
        dialogBox.answer = async () => null

        const end = await loadBackupFromPicker({}, { card: true })

        expect(end.outcome).toBe('canceled')
        expect(sourceLog.opened).toEqual([])
        expect(commandsCalled()).toEqual([])
        expect(order).toEqual([])
        expect(capturedInput).toBeNull()
    })

    test('TD2c: a multiple answer is canceled as well', async () => {
        arrangeDesktopPick()
        dialogBox.answer = async () => [DPATH]

        const end = await loadBackupFromPicker({}, { card: true })

        expect(end.outcome).toBe('canceled')
        expect(sourceLog.opened).toEqual([])
    })

    test('TD2d: a dialog that fails opens the file input, and that pick restores through the JS route', async () => {
        const vectors = arrangeDesktopPick()
        dialogBox.answer = async () => { throw new Error('scratch: no dialog backend') }
        domPick = new File([asBlobPart(vectors.bin)], 'backup.bin')

        const end = await loadBackupFromPicker({}, { card: true })

        expect(dialogBox.calls).toHaveLength(1)
        expect(order).toEqual(['click'])
        expect(sourceLog.opened).toEqual([])
        expect(commandsCalled()).toEqual([])
        expect(end.outcome).toBe('committed')
        expect(pageAssetWrites()).toBeGreaterThan(0)
    })

    test('TD2e: onPicked runs once, after the dialog answered and before the native open', async () => {
        arrangeDesktopPick()
        const trace: string[] = []
        nativeFake.ctl.before = (command) => { trace.push(command) }
        const original = dialogBox.answer!
        dialogBox.answer = async () => {
            trace.push('dialog')
            return original()
        }

        await loadBackupFromPicker({}, { card: true, onPicked: () => { trace.push('picked') } })

        expect(trace.filter((mark) => mark === 'picked')).toHaveLength(1)
        expect(trace.slice(0, 3)).toEqual(['dialog', 'picked', 'native_import_open_path'])
    })

    test('TD2e: an onPicked that throws does not stop the restore', async () => {
        const vectors = arrangeDesktopPick()

        const end = await loadBackupFromPicker({}, { card: true, onPicked: () => { throw new Error('scratch: watcher') } })

        expect(end.outcome).toBe('committed')
        expect(storedHashes()).toEqual(vectors.json.expected.stored)
    })

    test.each([
        ['a refused native open', () => { nativeFake.ctl.refuse.set('native_import_open_path', 'refused-path: not in scope') }, 'committed'],
        ['a copy that ends done', () => { }, 'committed'],
        ['a file that is not a backup', () => { const junk = new Uint8Array(64).fill(7); nativeFake.sources.set(DPATH, junk); openedBytes.set(DPATH, junk) }, 'nothing-replaced'],
        ['a copy that fails', () => { nativeFake.ctl.terminal = 'failed' }, 'failed'],
    ] as const)('TD2f: the source is closed once after %s', async (_label, arrange, outcome) => {
        arrangeDesktopPick()
        arrange()

        const end = await loadBackupFromPicker({}, { card: true })

        expect(end.outcome).toBe(outcome)
        expect(sourceLog.opened).toEqual([DPATH])
        expect(sourceLog.closed).toBe(1)
    })

    test('a path the page cannot open ends nothing-replaced with the unreadable message, no native call and no source to close', async () => {
        arrangeDesktopPick()
        sourceLog.failOpen = true

        const end = await loadBackupFromPicker({}, { card: true })

        expect(end.outcome).toBe('nothing-replaced')
        expect(alertErrorMock).toHaveBeenCalledWith(language.backupFileUnreadable)
        expect(commandsCalled()).toEqual([])
        expect(sourceLog.closed).toBe(0)
        expect(shell.commits).toHaveLength(0)
    })

    test('TD2g: an Android page never asks the dialog', async () => {
        const vectors = arrangeVectors()
        dialogBox.answer = async () => DPATH

        const outcome = loadBackupFromPicker({}, { card: true })
        await pickOnto(new File([asBlobPart(vectors.bin)], 'backup.bin'))
        await outcome

        expect(dialogBox.calls).toEqual([])
        expect(order).toEqual(['click'])
    })

    test('a page that is not a Tauri page never asks the dialog', async () => {
        const vectors = arrangeDesktopPick()
        platformBox.isTauri = false

        const outcome = loadBackupFromPicker({}, { card: true })
        await pickOnto(new File([asBlobPart(vectors.bin)], 'backup.bin'))
        await outcome

        expect(dialogBox.calls).toEqual([])
    })

    // Compatibility guard (TD3, S17): a refusal of the path takes the JS route over the same source and shows nothing new.
    test('TD3: a refused path open notes it, restores through the JS route and shows no error', async () => {
        const vectors = arrangeDesktopPick()
        nativeFake.ctl.refuse.set('native_import_open_path', 'refused-path: not in scope')

        const end = await loadBackupFromPicker({}, { card: true })

        expect(notes()).toContain('native route: open refused (refused)')
        expect(end.outcome).toBe('committed')
        expect(pageAssetWrites()).toBeGreaterThan(0)
        expect(Object.keys(storedHashes()).sort()).toEqual(Object.keys(vectors.json.expected.stored).sort())
        expect(alertErrorMock).not.toHaveBeenCalled()
        expect(commandsCalled()).not.toContain('native_import_copy')
    })

    test('TD3: a busy native side refuses the restore, names the work in progress and never falls back', async () => {
        arrangeDesktopPick()
        nativeFake.ctl.refuse.set('native_import_open_path', 'busy')

        const end = await loadBackupFromPicker({}, { card: true })

        expect(end.outcome).not.toBe('committed')
        expect(alertErrorMock).toHaveBeenCalledWith(language.backupLoadWorkInProgress)
        expect(shell.commits).toHaveLength(0)
        expect(pageAssetWrites()).toBe(0)
        expect(commandsCalled()).not.toContain('native_import_plan')
        expect(notes()).toContain('native route: busy')
        expect(sourceLog.closed).toBe(1)
    })

    // Compatibility guard (TD4): a file another app opened on desktop takes no native open and is never a first-run restore.
    test('TD4: an OS-opened desktop file calls no native open command', async () => {
        const vectors = arrangeDesktopPick()

        const end = await restoreOpenedBackup({ name: 'backup.bin', path: DPATH })

        expect(end).toBe('pageEnding')
        expect(commandsCalled().filter((command) => command.startsWith('native_import_open_'))).toEqual([])
        expect(dialogBox.calls).toEqual([])
        expect(Object.keys(storedHashes()).sort()).toEqual(Object.keys(vectors.json.expected.stored).sort())
    })

    test('TD4: an OS-opened desktop file keeps its own didFirstSetup', async () => {
        arrangeDesktopPick(vectorsWithDatabase(arrangeVectors().bin))

        await restoreOpenedBackup({ name: 'backup.bin', path: DPATH })

        expect(committedDatabase().didFirstSetup).not.toBe(true)
    })
})

describe('the cancel, the held judge and a marker listing on the native route', () => {
    function notes(): string[] {
        const ring = (globalThis as unknown as { __risuImportPhases?: { snapshot(): { phase: string }[] } }).__risuImportPhases
        return ring === undefined ? [] : ring.snapshot().map((record) => record.phase)
    }
    /** Marks every native command in `timeline` and runs `at` when `hookCommand` is about to run. */
    function hookNative(hookCommand: string | null, at: () => void): void {
        nativeFake.ctl.before = (command) => {
            timeline.marks.push(`native:${command}`)
            if (command === hookCommand) {
                at()
            }
        }
    }
    function runNative(bin: Uint8Array): ReturnType<typeof LoadOpenedLocalBackup> {
        const source = importSourceOfBytes('backup.bin', bin)
        const run = LoadOpenedLocalBackup({ source, name: 'backup.bin', lastModified: 0, native: { kind: 'contentUri', uri: URI } } as Parameters<typeof LoadOpenedLocalBackup>[0], { card: true })
        lastRestore = run
        return run
    }
    function plannedItems(): { ordinal: number, key: string, compare: boolean, group: number }[] {
        return nativeFake.calls
            .filter((call) => call.command === 'native_import_plan')
            .flatMap((call) => call.args.entries as { ordinal: number, key: string, compare: boolean, group: number }[])
    }
    /**
     * The rows a plan is judged by: key and compare, with the fold groups renumbered densely in order of appearance. The
     * oversized entry is left out: the page's size limit for it is a Node-server one, which this Android page does not
     * apply, so the page plans it as any asset and it takes a group of its own.
     */
    function asRows(items: { key: string, compare: boolean, group: number }[], vectors: Vectors) {
        const oversized = new Set(vectors.oversized.map((name) => `assets/${name}`))
        const dense = new Map<number, number>()
        return items.filter((item) => !oversized.has(item.key)).map((item) => {
            if (!dense.has(item.group)) {
                dense.set(item.group, dense.size)
            }
            return { key: item.key, compare: item.compare, group: dense.get(item.group) }
        })
    }
    /** Holds a value of the listed size under every key of the vectors' held listing that is not planted yet, so the held listing the page reads is the vectors'. */
    function holdTheVectorsListing(vectors: Vectors): void {
        for (const held of vectors.held) {
            if (!fakeFs.files.has(held.key)) {
                fakeFs.plant(held.key, new Uint8Array(held.size))
            }
        }
    }

    // Compatibility guard (T15, route level): the card's Cancel pressed before the point of no return ends the restore as
    // canceled with the job closed and nothing written. Killer of the plan-after-lock mutant (M24): with the plan below the
    // lock, `lockCancel` is called before the plan page, so the 'lockCancel' mark exists and the Cancel pressed at the plan
    // is no longer a pre-lock cancel; both assertions on the marks and the order fail.
    for (const hook of ['native_import_list', 'native_import_plan']) {
        test(`T15: a Cancel pressed from the ${hook} hook ends canceled, closes the job, copies nothing and never locks`, async () => {
            const vectors = arrangeVectors()
            const heldBefore = storedHashes()
            hookNative(hook, () => { seam.token?.cancel() })

            const end = await runNative(vectors.bin)

            expect(seam.token?.cancelled).toBe(true)
            expect(commandsCalled()).toContain(hook)
            expect(end.outcome).toBe('canceled')
            expect(commandsCalled()).toContain('native_import_close')
            expect(nativeFake.slotState()).toBe('none')
            expect(commandsCalled()).not.toContain('native_import_copy')
            expect(pageAssetWrites()).toBe(0)
            expect(storedHashes()).toEqual(heldBefore)
            expect(shell.commits).toHaveLength(0)
            expect(timeline.marks).not.toContain('lockCancel')
        })
    }

    // Compatibility guard (TJ1): with no piece source no asset is compared; with one the plan equals the vectors' rows, and
    // the whole plan is sent before `lockCancel`. Killer of MJ1 (a judge built though the source is null, or compare set with
    // no judge): the null case then plans some compare true, and a judge built without a source cannot reproduce the rows.
    test('TJ1: with no piece source every planned item has compare false, and they equal the vectors planNoJudge rows', async () => {
        const vectors = arrangeVectors()
        pieceSource.absent = true
        hookNative(null, () => { })

        await runNative(vectors.bin)

        const items = plannedItems()
        expect(items.length).toBeGreaterThan(0)
        expect(items.every((item) => item.compare === false)).toBe(true)
        expect(asRows(items, vectors.json)).toEqual(asRows(vectors.json.planNoJudge.filter((row) => row.kind === 'asset') as { key: string, compare: boolean, group: number }[], vectors.json))
        expect(commandsCalled()).toContain('native_import_copy')
    })

    test('TJ1: with a piece source the planned items equal the vectors plan rows, all sent before lockCancel', async () => {
        const vectors = arrangeVectors()
        holdTheVectorsListing(vectors.json)
        hookNative(null, () => { })

        await runNative(vectors.bin)

        const items = plannedItems()
        expect(asRows(items, vectors.json)).toEqual(asRows(vectors.json.plan.filter((row) => row.kind === 'asset') as { key: string, compare: boolean, group: number }[], vectors.json))
        expect(items.some((item) => item.compare)).toBe(true)
        const lastPlan = timeline.marks.lastIndexOf('native:native_import_plan')
        const lock = timeline.marks.indexOf('lockCancel')
        expect(lastPlan).toBeGreaterThan(-1)
        expect(lock).toBeGreaterThan(lastPlan)
    })

    // Compatibility guard (E1): a throw between a ready open and the copy closes the job and clears the flag.
    test('a throw after a ready open closes the job, frees the slot and clears the job flag', async () => {
        const vectors = arrangeVectors()
        holdTheVectorsListing(vectors.json)
        pieceSource.throws = true

        const end = await runNative(vectors.bin)

        expect(pieceSource.threw).toBeGreaterThan(0)
        expect(end.outcome).toBe('failed')
        expect(commandsCalled()).toContain('native_import_close')
        expect(commandsCalled()).not.toContain('native_import_copy')
        expect(nativeFake.slotState()).toBe('none')
        expect(nativeImportJobActive()).toBe(false)
        expect(shell.commits).toHaveLength(0)
    })

    // Compatibility guard (T14, marker case with a byte-order mark): a listed name whose raw bytes are a BOM and the
    // encryption marker name decodes to the marker, so the native route refuses it and the JS route restores the same file.
    test('T14: a listed BOM plus marker name closes the job, notes it, never copies, and the JS route stores the vectors bytes', async () => {
        const { BACKUP_ENCRYPTION_MARKER_NAME } = await import('src/ts/drive/backupContainer')
        const vectors = arrangeVectors()
        const raw = new Uint8Array([0xEF, 0xBB, 0xBF, ...new TextEncoder().encode(BACKUP_ENCRYPTION_MARKER_NAME)])
        nativeFake.ctl.listTamper = (entry) => entry.ordinal === 0 ? { ...entry, name: raw } : entry

        const end = await runNative(vectors.bin)

        expect(notes()).toContain('native route: marker name listed')
        expect(commandsCalled()).toContain('native_import_close')
        expect(nativeFake.slotState()).toBe('none')
        expect(commandsCalled()).not.toContain('native_import_copy')
        expect(commandsCalled()).not.toContain('native_import_plan')
        expect(end.outcome).toBe('committed')
        expect(pageAssetWrites()).toBeGreaterThan(0)
        expect(Object.keys(storedHashes()).sort()).toEqual(Object.keys(vectors.json.expected.stored).sort())
        expect(shell.commits).toHaveLength(1)
    })
})