// @vitest-environment happy-dom

/**
 * The shared vectors of the native `.bin` import copy (`binGoldens/native-copy/`) and the pure planner
 * (`src/ts/drive/nativeImportPlan.ts`) that the JS import loop and the native plan share. T3 is a compatibility guard:
 * the JS route over `vectors.bin` gives the facts and bytes of `vectors.json.expected`, before and after the planner was
 * extracted. T4 pins the planner against `vectors.json.plan`. The page is the desktop one of `backuplocalHeldAssetSkip.test.ts`
 * (mocked commands over an in-memory file model); a mocked command is not evidence about the native backend.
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
const osBox = vi.hoisted(() => ({ os: 'windows' }))
const fakeFs = await vi.hoisted(async () => (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true }))
const desktop = await vi.hoisted(async () => (await import('src/ts/storage/tests/tauriDesktopFake')).createDesktopInvoke(fakeFs, { cap: 4 * 1024 * 1024 }))
/** What the page called, in order: every command, and the asset keys it noted and read. */
const eventLog = vi.hoisted(() => ({ events: [] as string[] }))
/** A size the trailer of every `read_range` of a key reports instead of the file's own. */
const reportedTotals = vi.hoisted(() => new Map<string, number>())
const batchFake = await vi.hoisted(async () => (await import('./assetBatchFake')).createAssetBatchFake())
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

vi.mock('@tauri-apps/plugin-fs', () => ({ ...fakeFs.module }))

vi.mock('@tauri-apps/plugin-process', () => ({
    relaunch: vi.fn(async () => { }),
}))

vi.mock('@tauri-apps/plugin-dialog', () => ({
    save: vi.fn(async () => 'backup-output.bin'),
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

vi.mock('@tauri-apps/api/core', () => ({
    convertFileSrc: vi.fn((p: string) => p),
    invoke: async (command: string, args?: unknown, options?: unknown) => {
        eventLog.events.push(command === 'read_range' ? `read_range ${(args as { key: string }).key}` : command)
        const reply = await (desktop.invoke as (command: string, args?: unknown, options?: unknown) => Promise<unknown>)(command, args, options)
        const reported = command === 'read_range' ? reportedTotals.get((args as { key: string }).key) : undefined
        if (reported !== undefined && reply instanceof ArrayBuffer) {
            // The trailer is the last 56 bytes; its first word is the file size.
            new DataView(reply, reply.byteLength - 56).setBigUint64(0, BigInt(reported), true)
        }
        return reply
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

// A clean page: the restore's save-first step returns at its clean check instead of waiting out its bound. Every key the
// restore notes for the startup sweep is logged, so a test can order the note against the held read.
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/globalApi.svelte')>()
    return {
        ...original,
        isSaveClean: () => true,
        noteAssetWrittenThisPage: (key: string) => {
            eventLog.events.push(`note ${key}`)
            original.noteAssetWrittenThisPage(key)
        },
    }
})

const shell = vi.hoisted((): Store2ShellBox => ({ commits: [], events: [] }))
vi.mock(import('src/ts/drive/storeImport'), (importOriginal) => store2ShellMock(shell)(importOriginal))

/** What a card restore reported to the seam, in order. */
interface SeamCall {
    kind: 'phase' | 'bytes'
    step: string
    done: number
}
const seam = vi.hoisted(() => ({ calls: [] as SeamCall[] }))

// The real card seam, recording the progress calls the restore makes on it.
vi.mock('src/ts/drive/restoreProgress', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/drive/restoreProgress')>()
    return {
        ...actual,
        cardRestoreProgress: (...args: Parameters<typeof actual.cardRestoreProgress>) => {
            const real = actual.cardRestoreProgress(...args)
            return {
                ...real,
                get cancelRequested() { return real.cancelRequested },
                phase(step: string, text: string | null) {
                    seam.calls.push({ kind: 'phase', step, done: -1 })
                    real.phase(step, text)
                },
                bytes(step: string, done: number, total: number, text: string | null) {
                    seam.calls.push({ kind: 'bytes', step, done })
                    real.bytes(step, done, total, text)
                },
            }
        },
    }
})

//#endregion

import { resetStore2ShellBox, store2ShellMock, useStore2RestorePage, type Store2ShellBox } from './store2ShellStub'
import { LoadPickedLocalBackup, type LocalBackupEnd } from 'src/ts/drive/backuplocal'
import { overrideBackupWindowBytes } from 'src/ts/drive/backupContainer'
import { dbWriteLock } from 'src/ts/globalApi.svelte'
import { language } from 'src/lang'
import { alertWait } from 'src/ts/alert'
import { createTauriFilesStore } from 'src/ts/storage/store/tauriFilesStore'
import { getAppStore } from 'src/ts/storage/store/appStore'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { resetByteTransportForTests } from 'src/ts/storage/tauriByteTransport'
import { createNativeImportPlanner, type PlannedEntry } from 'src/ts/drive/nativeImportPlan'
import { createHeldAssetJudge } from 'src/ts/drive/binAssetHeld'
import { buildVectorBin, buildVectorJson, vectorBytes, type VectorPlanRow, type Vectors } from './nativeCopyVectors'
import { decodeEntryName } from 'src/ts/drive/backupContainer'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import * as path from 'node:path'
//#region helpers

function asBlobPart(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
    return bytes as unknown as Uint8Array<ArrayBuffer>
}

function sha256Of(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex')
}

const VECTOR_DIR = path.resolve(process.cwd(), 'src/ts/drive/tests/binGoldens/native-copy')

function committedVectors(): { bin: Uint8Array, json: Vectors } {
    return {
        bin: new Uint8Array(fs.readFileSync(path.join(VECTOR_DIR, 'vectors.bin'))),
        json: JSON.parse(fs.readFileSync(path.join(VECTOR_DIR, 'vectors.json'), 'utf8')) as Vectors,
    }
}

let lastRestore: Promise<unknown> | null = null

/** The row the planner answered for one entry, reduced to the vector's fields. */
function rowOf(name: string, planned: PlannedEntry): VectorPlanRow {
    if (planned.kind !== 'asset') {
        return { name, kind: planned.kind }
    }
    return { name, kind: 'asset', key: planned.key, compare: planned.compare, group: planned.group }
}

function planOver(json: Vectors, judge: ReturnType<typeof createHeldAssetJudge> | null): { rows: VectorPlanRow[], noted: string[] } {
    const noted: string[] = []
    const planner = createNativeImportPlanner({ judge, noteWritten: (key) => { noted.push(key) }, withGroups: true })
    const rows = json.entries.map((entry) => rowOf(entry.routingName, planner.route(entry.routingName, entry.size, json.oversized.includes(entry.routingName))))
    return { rows, noted }
}

//#endregion

beforeEach(() => {
    platformBox.isTauri = true
    osBox.os = 'windows'
    desktop.reset()
    eventLog.events.length = 0
    reportedTotals.clear()
    resetByteTransportForTests()
    fakeFs.reset()
    fakeFs.directories.add('assets')
    batchFake.reset()
    batchFake.useStore(getAppStore)
    batchFake.ctl.available = true
    batchFake.ctl.sizeOf = (key) => fakeFs.files.get(key)?.length
    seam.calls.length = 0
    setDatabaseMock.mockReset()
    alertErrorMock.mockReset()
    alertNormalWaitMock.mockReset().mockImplementation(async () => { })
    reloadMark.marked = false
    resetStore2ShellBox(shell)
    shell.batchesSettled = () => batchFake.ctl.calls.every((call) => call.settled)
    vi.spyOn(console, 'error').mockImplementation(() => { })
    useStore2RestorePage(createTauriFilesStore({ platform: 'posix' }))
    getDatabaseMock.mockImplementation(() => ({ characters: [], personas: [], characterOrder: [], botPresets: [] }) as unknown as Database)
    vi.spyOn(dbWriteLock, 'acquire').mockResolvedValue(() => { })
})

afterEach(async () => {
    if (lastRestore !== null) {
        await lastRestore.then(() => true, () => true)
    }
    lastRestore = null
    resetBusyActionsForTest()
    overrideBackupWindowBytes(null)
    vi.mocked(alertWait).mockReset()
    vi.restoreAllMocks()
})

describe('shared vectors of the native copy', () => {
    // Generator guard: the committed files are what the builder produces. NATIVE_COPY_WRITE=1 rewrites them first, which
    // is the one way to regenerate (see the README beside the files).
    test('the committed vectors equal the builder output', () => {
        const bin = buildVectorBin()
        const json = buildVectorJson()
        if (process.env.NATIVE_COPY_WRITE === '1') {
            fs.mkdirSync(VECTOR_DIR, { recursive: true })
            fs.writeFileSync(path.join(VECTOR_DIR, 'vectors.bin'), bin)
            fs.writeFileSync(path.join(VECTOR_DIR, 'vectors.json'), JSON.stringify(json, null, 2) + '\n')
        }
        const committed = committedVectors()
        expect(Buffer.compare(Buffer.from(committed.bin), Buffer.from(bin))).toBe(0)
        expect(committed.json).toEqual(json)
        // The producer part is hash-named and its largest asset is over 1 MiB; the hand-placed part is named apart.
        expect(committed.json.entries.some((entry) => entry.section === 'producer' && entry.size > 1024 * 1024)).toBe(true)
        expect(committed.json.entries.some((entry) => entry.section === 'hand-placed')).toBe(true)
        // The routing name is what the container's own decoder makes of the name bytes (it drops a leading byte-order mark).
        for (const entry of committed.json.entries) {
            const bytes = new TextEncoder().encode(entry.name)
            const framed = new Uint8Array(4 + bytes.length)
            framed.set(bytes, 4)
            expect(decodeEntryName(framed, bytes.length), entry.name).toBe(entry.routingName)
        }
    })

    // Compatibility guard (passes before and after A0): the JS route over the vectors leaves the facts and bytes the
    // vectors name, so the outcome a later native copy must equal is pinned.
    test('T3: the JS route over vectors.bin gives the expected facts, skip report and stored bytes', async () => {
        const { bin, json } = committedVectors()
        for (const name of json.expected.heldPlanted) {
            fakeFs.plant(`assets/${name}`, vectorBytes(name))
        }
        const run = LoadPickedLocalBackup(new File([asBlobPart(bin)], 'backup.bin'), undefined, { card: true })
        lastRestore = run
        const end = await run
        expect(end.detail.assets).not.toBeNull()
        const assets = end.detail.assets!
        expect(assets.written).toBe(json.expected.written)
        expect(assets.present ?? 0).toBe(json.expected.present)
        expect(assets.skipped).toEqual(json.expected.skipped)
        const stored: Record<string, string> = {}
        for (const [key, bytes] of fakeFs.files) {
            if (key.startsWith('assets/')) {
                stored[key] = sha256Of(bytes)
            }
        }
        expect(stored).toEqual(json.expected.stored)
    })

    // Compatibility guard on the planner (a new module cannot fail before it exists; the plan's mutants make it bite).
    test('T4: the planner equals vectors.json.plan, fold groups included', () => {
        const { json } = committedVectors()
        const judge = createHeldAssetJudge({ listing: json.held, smallLimit: 1024 * 1024 })
        const { rows, noted } = planOver(json, judge)
        expect(rows).toEqual(json.plan)
        // Every asset key is noted, in file order.
        expect(noted).toEqual(json.plan.filter((row) => row.kind === 'asset').map((row) => row.key))
        // The NFC/NFD pair and the case pair each share one group; every other group is a singleton; ids are dense.
        const groups = json.plan.filter((row) => row.kind === 'asset').map((row) => row.group as number)
        expect(new Set(groups).size).toBe(Math.max(...groups) + 1)
        const members = (group: number): string[] => json.plan.filter((row) => row.group === group).map((row) => row.name)
        expect(members(2)).toEqual(['café.png', 'café.png'])
        expect(members(3)).toEqual(['Case.png', 'case.png'])
    })

    test('T4: with no judge every compare is false and the groups are unchanged', () => {
        const { json } = committedVectors()
        const { rows } = planOver(json, null)
        expect(rows).toEqual(json.planNoJudge)
    })

    // A listed fold is observed once: a later member of a fold an earlier entry already used may not be compared.
    test('T4: observe runs for every asset key in file order, so a later fold member is never compared', () => {
        const judge = createHeldAssetJudge({ listing: [{ key: 'assets/a.png', size: 3 }, { key: 'assets/A.png', size: 3 }], smallLimit: 10 })
        const planner = createNativeImportPlanner({ judge, noteWritten: () => { }, withGroups: true })
        const first = planner.route('a.png', 3, false)
        const second = planner.route('A.png', 3, false)
        expect(first).toMatchObject({ kind: 'asset', compare: true, group: 0 })
        expect(second).toMatchObject({ kind: 'asset', compare: false, group: 0 })
    })

    test('T4: the listed length decides compare, and the judge reports it read-only', () => {
        const judge = createHeldAssetJudge({ listing: [{ key: 'assets/a.png', size: 3 }], smallLimit: 10 })
        expect(judge.listedSize('assets/a.png')).toBe(3)
        expect(judge.listedSize('assets/b.png')).toBeUndefined()
        const planner = createNativeImportPlanner({ judge, noteWritten: () => { } })
        expect(planner.route('a.png', 4, false)).toMatchObject({ kind: 'asset', observed: true, compare: false })
    })

    test('T4: groups stay 0 with groups off, and an oversized entry takes none', () => {
        const planner = createNativeImportPlanner({ judge: null, noteWritten: () => { } })
        expect(planner.route('x.png', 1, false)).toMatchObject({ kind: 'asset', group: 0 })
        expect(planner.route('y.png', 1, false)).toMatchObject({ kind: 'asset', group: 0 })
        const grouped = createNativeImportPlanner({ judge: null, noteWritten: () => { }, withGroups: true })
        expect(grouped.route('big.png', 1, true)).toEqual({ kind: 'tooLarge' })
        expect(grouped.route('x.png', 1, false)).toMatchObject({ group: 0 })
    })

    test('T18 reproducer: a skill library file is classified library, upper-case leg included, and is never noted written', () => {
        const hex = 'ab'.repeat(32)
        const noted: string[] = []
        const planner = createNativeImportPlanner({ judge: null, noteWritten: (key) => { noted.push(key) } })
        expect(planner.classify(`sk-${hex}.risuskill`, false)).toEqual({ kind: 'library' })
        expect(planner.classify(`SK-${hex.toUpperCase()}.RISUSKILL`, false)).toEqual({ kind: 'library' })
        expect(planner.route(`sk-${hex}.risuskill`, 3, false)).toEqual({ kind: 'library' })
        expect(noted).toEqual([])
        // guard: passes before and after
        expect(planner.classify(`sk-${hex}`, false)).toEqual({ kind: 'asset' })
        expect(planner.classify('skill.png', false)).toEqual({ kind: 'asset' })
        expect(planner.classify(`sk-${hex}.risuskill`, true)).toEqual({ kind: 'tooLarge' })
    })
})
