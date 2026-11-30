// @vitest-environment jsdom
/**
 * #706 stage f, S-m10 and U-1: what a Studio mode step stores exports exactly as the same state made by classic's own writers,
 * through the real `.bin` export (`SaveLocalBackup` over a store2 page) and the real `downloadPreset`; an upstream-made preset
 * with no per-task modes key takes a Studio mode step and leaves the `.bin` in upstream's shape (#929 S1b), every other field intact.
 *
 * The producers are the real ones: classic's `setTaskMode` and `setAllTaskModes` on the working record or the saved slot, and the
 * Studio `modeStepBuild` through the real history service and the real preset adapter over a `$state` database. The presets are
 * `presetFromWorkingSettings` output; the upstream preset is what `upstreamSaveCurrentPreset` (the mirror of upstream's save)
 * builds, imported with the real `importPreset`. The browser writer stand-in keeps every chunk of the file and the database entry is
 * decoded through `decodeRisuSave`. A passing test says nothing about a native writer or a real store.
 *
 * Classes: `guard` passes on the base (the classic producer and the export exist there); `new-behaviour` fails on the base only
 * because the Studio mode step (`modeStepBuild`, the history service's `sessionEdit`) does not exist.
 * Mutants each test kills: the mode step's pair `after` omits the flag (stored state differs from classic's, so the exports differ),
 * copies are written from the wrong source or into a non-empty block, the pair op is written before the copies (key order), the
 * step leaves a `taskModes` the export leaves in the file (the key-free assertions).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { Database, StoredDatabase } from 'src/ts/storage/database.svelte'

//#region module mocks

const platformBox = vi.hoisted(() => {
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true })
    return { isTauri: false }
})

/** What the writer stand-in is handed, kept by reference. */
const sink = vi.hoisted(() => ({
    chunks: [] as Uint8Array[],
    closedFile: null as Uint8Array | null,
}))

/** The files `downloadPreset` hands to the download seam, in order. */
const downloads = vi.hoisted(() => ({ files: [] as { name: string; bytes: Uint8Array }[] }))

const forageKeysMock = vi.hoisted(() => vi.fn(async (): Promise<string[]> => []))
const forageGetItemMock = vi.hoisted(() => vi.fn(async (_key: string): Promise<Uint8Array | null> => null))
const forageSetItemMock = vi.hoisted(() => vi.fn(async (_key: string, _data: Uint8Array): Promise<void> => {}))
const getDatabaseMock = vi.hoisted(() => vi.fn(() => ({}) as unknown as Database))
const alertConfirmMock = vi.hoisted(() => vi.fn(async (_message: string) => true))
const alertErrorMock = vi.hoisted(() => vi.fn())
const saveDialogMock = vi.hoisted(() => vi.fn(async (): Promise<string | null> => 'backup-output.bin'))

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

vi.mock(import('src/ts/platform'), () => ({
    get isTauri() { return platformBox.isTauri },
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock('@tauri-apps/plugin-fs', () => ({
    BaseDirectory: { AppData: 0, Download: 1 },
    writeFile: vi.fn(async () => { }),
    readFile: vi.fn(async () => {
        throw new Error('the Tauri backend is not under test')
    }),
    readDir: vi.fn(async () => []),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(async () => { }),
    remove: vi.fn(async () => { }),
}))

vi.mock('@tauri-apps/plugin-process', () => ({
    relaunch: vi.fn(async () => { }),
}))

vi.mock('@tauri-apps/plugin-dialog', () => ({
    save: saveDialogMock,
}))

vi.mock('src/ts/vendor/streamSaver', () => ({
    default: {
        useBlobFallback: false,
        createWriteStream: () => ({
            ready: Promise.resolve(),
            writable: {
                getWriter: () => ({
                    write: async (chunk: Uint8Array) => {
                        sink.chunks.push(chunk)
                    },
                    close: async () => {
                        const file = new Uint8Array(sink.chunks.reduce((n, chunk) => n + chunk.length, 0))
                        let offset = 0
                        for (const chunk of sink.chunks) {
                            file.set(chunk, offset)
                            offset += chunk.length
                        }
                        sink.closedFile = file
                    },
                }),
            },
        }),
    },
}))

// The real database module: `downloadPreset`, `importPreset` and `presetFromWorkingSettings` are under test. Only the page's
// database accessor is replaced, so the `.bin` export reads the store2 page and `downloadPreset` reads the working `DBState`.
vi.mock(import('src/ts/storage/database.svelte'), async (importOriginal) => ({
    ...await importOriginal(),
    getDatabase: getDatabaseMock,
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Record<string, unknown> })
    return {
        DBState: state,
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
        settingsOpen: writable(false),
        clearCharEmotionCache: vi.fn(),
    } as unknown as typeof import('src/ts/stores.svelte')
})

// The seam `downloadPreset` writes through (`globalApi.svelte` re-exports it).
vi.mock(import('src/ts/downloadFile'), () => ({
    downloadFile: vi.fn(async (name: string, bytes: Uint8Array) => {
        downloads.files.push({ name, bytes })
        return true
    }),
}) as unknown as typeof import('src/ts/downloadFile'))

vi.mock(import('src/ts/process/index.svelte'), () => ({
    doingChat: writable(false),
}) as unknown as typeof import('src/ts/process/index.svelte'))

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
    alertNormalWait: vi.fn(),
    alertAddCharacter: vi.fn(),
    alertStore: writable({ type: 'none', msg: '' }),
    waitAlert: vi.fn(async () => { }),
}))

vi.mock(import('src/ts/util'), () => ({
    changeFullscreen: vi.fn(),
    checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
    sleep: vi.fn(async () => { }),
    sleepForever: vi.fn(async () => { }),
    decryptBuffer: vi.fn(async (d: unknown) => d),
    encryptBuffer: vi.fn(async (d: unknown) => d),
    selectSingleFile: vi.fn(async () => null),
}) as unknown as typeof import('src/ts/util'))

vi.mock('@tauri-apps/api/core', () => ({
    convertFileSrc: vi.fn((p: string) => p),
    invoke: vi.fn(async () => undefined),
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

vi.mock(import('src/ts/parser/parser.svelte'), async (importOriginal) => ({
    ...await importOriginal(),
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
        realStorage: unknown = undefined
        getItem = forageGetItemMock
        setItem = forageSetItemMock
        keys = forageKeysMock
        removeItem = vi.fn(async () => { })
    },
}) as unknown as typeof import('src/ts/storage/autoStorage'))

vi.mock(import('src/ts/gui/animation'), () => ({
    updateAnimationSpeed: vi.fn(),
}) as unknown as typeof import('src/ts/gui/animation'))

vi.mock(import('src/ts/gui/colorscheme'), () => ({
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
    defaultColorScheme: { bgcolor: '#000000' },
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

//#endregion

//#region the legacy OPFS stand-in

class MockNotFoundError extends Error {
    name = 'NotFoundError'
}

const mockDirectoryHandle = {
    async getFileHandle(name: string) {
        throw new MockNotFoundError("not found: " + name)
    },
    async removeEntry() { },
    entries() {
        return {
            [Symbol.asyncIterator]() {
                return {
                    async next() {
                        return { done: true as const, value: undefined }
                    },
                }
            },
        }
    },
}
Object.defineProperty(globalThis.navigator, 'storage', {
    configurable: true,
    value: {
        getDirectory: async () => mockDirectoryHandle,
    },
})

//#endregion

import { SaveLocalBackup, type BackupExportOptions, type ExportOutcome } from 'src/ts/drive/backuplocal'
import { dbWriteLock } from 'src/ts/globalApi.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { downloadPreset, importPreset, presetFromWorkingSettings } from 'src/ts/storage/database.svelte'
import { injectAppStore } from 'src/ts/storage/store/appStore'
import { createForageBackedStore } from 'src/ts/storage/tests/forageBackedStore'
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import { assembleDatabase } from 'src/ts/storage/store2/codec'
import { previousOfTree } from 'src/ts/storage/store2/previousOfTree'
import { createResidency } from 'src/ts/storage/store2/residency'
import { registerResidency, resetResidencyForTest } from 'src/ts/storage/store2/residencyActive'
import { createSaveEncoder } from 'src/ts/storage/store2/saveEncoder'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import { decodeRisuSave } from 'src/ts/storage/risuSave'
import { createClock, seedTree, testEnv } from 'src/ts/storage/tests/store2SaveKit'
import { buildSmall, fakeLists, seededEnv, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'
import { setAllTaskModes, setTaskMode, type MainValueFields, type TaskKey, type TaskMode, type TaskModeRecord } from 'src/ts/storage/taskParameterModes'
import { upstreamSaveCurrentPreset } from 'src/ts/drive/tests/upstreamPresetMirror'
import { presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { modeStepBuild } from 'src/ts/studio/edit/presetSepParams'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import type { OwnerKey } from 'src/ts/studio/history/ownerPhase'

//#region helpers

const decoder = new TextDecoder()
const NOW = 1_700_000_000_000

interface WrittenEntry {
    name: string
    data: Uint8Array
}

/** The entries of a container, in order: a name length, the name, a data length and the data, each length 32 bits little-endian. */
function entriesOf(bytes: Uint8Array): WrittenEntry[] {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const entries: WrittenEntry[] = []
    let offset = 0
    while (offset + 4 <= bytes.length) {
        const nameLength = view.getUint32(offset, true)
        offset += 4
        const name = decoder.decode(bytes.subarray(offset, offset + nameLength))
        offset += nameLength
        const dataLength = view.getUint32(offset, true)
        offset += 4
        entries.push({ name, data: bytes.subarray(offset, offset + dataLength) })
        offset += dataLength
    }
    return entries
}

/** msgpackr under Node rejects strings of 64 or more characters, so the fixture keeps them short. */
function shortened(value: unknown): unknown {
    if (typeof value === 'string') {
        return value.slice(0, 50)
    }
    if (Array.isArray(value)) {
        return value.map(shortened)
    }
    if (typeof value === 'object' && value !== null) {
        return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, shortened(inner)]))
    }
    return value
}

/** A store2 page of two resident characters that holds `fields` in its config root. */
async function pageOf(fields: Obj): Promise<Database> {
    const memory = createMemoryBackend()
    const clock = createClock()
    const env = testEnv(clock, 4242)
    const fixture = { ...(shortened(buildSmall(2)) as Obj), ...(shortened(fields) as Obj) } as unknown as Database
    const seeded = await seedTree(memory, JSON.parse(JSON.stringify(fixture)) as Database, env, fakeLists)
    const read = await readTreeBytes(memory, seeded.manifestKey)
    if (read.status !== 'ok') {
        throw new Error(`The seeded tree read ${read.status}.`)
    }
    const db = assembleDatabase(read.tree.manifest, read.tree.source)
    const previous = previousOfTree(read.tree)
    const context = { lists: fakeLists, env: seededEnv(77), encoder: createSaveEncoder({ previous, lists: fakeLists, env: seededEnv(77), now: () => NOW }) }
    registerResidency(createResidency({ backend: memory, context }))
    getDatabaseMock.mockImplementation(() => db)
    return db
}

type Runner = (options?: BackupExportOptions) => Promise<ExportOutcome>

const run: Runner = (options) => (SaveLocalBackup as Runner)({ mode: 'inline', ...options })

interface BinExport {
    /** The database entry exactly as the file holds it. */
    bytes: Uint8Array
    root: Record<string, unknown>
}

/** The page's `DBState` fields a `.bin` export of it reads, exported by the real `SaveLocalBackup`. */
const PAGE_KEYS = ['botPresets', 'botPresetsId', 'seperateParametersEnabled', 'seperateParameters', 'temperature', 'top_k', 'repetition_penalty', 'min_p', 'top_a', 'top_p', 'frequencyPenalty', 'PresensePenalty', 'reasoningEffort', 'thinkingTokens', 'verbosity', 'mainPrompt', 'apiType']

async function exportBin(): Promise<BinExport> {
    const state = DBState.db as unknown as Record<string, unknown>
    const fields: Obj = {}
    for (const key of PAGE_KEYS) {
        if (state[key] !== undefined) {
            fields[key] = JSON.parse(JSON.stringify(state[key]))
        }
    }
    resetResidencyForTest()
    sink.chunks.length = 0
    sink.closedFile = null
    await pageOf(fields)
    const outcome = await run()
    expect(outcome).toMatchObject({ status: 'saved' })
    const entry = entriesOf(sink.closedFile as Uint8Array).find((candidate) => candidate.name === 'database.risudat')
    if (!entry) {
        throw new Error('the export wrote no database entry')
    }
    const root = await decodeRisuSave(entry.data) as unknown as Record<string, unknown>
    getDatabaseMock.mockImplementation(() => DBState.db as unknown as Database)
    return { bytes: entry.data.slice(), root }
}

/** The preset file `downloadPreset(index, 'json')` writes, as bytes. */
async function presetFile(index: number): Promise<Uint8Array> {
    downloads.files.length = 0
    await downloadPreset(index, 'json')
    expect(downloads.files).toHaveLength(1)
    return downloads.files[0].bytes
}

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const asRecord = (record: Record<string, unknown>): TaskModeRecord & MainValueFields => record as unknown as TaskModeRecord & MainValueFields
const containerOf = (record: unknown): Record<string, unknown> => (record as { seperateParameters: Record<string, unknown> }).seperateParameters
const FIVE = (): Record<string, unknown> => ({ memory: {}, emotion: {}, translate: {}, otherAx: {}, overrides: {} })
const plain = (value: unknown): string => JSON.stringify(value)
const sameBytes = (left: Uint8Array, right: Uint8Array): boolean => Buffer.compare(Buffer.from(left), Buffer.from(right)) === 0

let service: OwnerHistoryService
let ids: string[]
let keys: OwnerKey[]

/** Two presets as the product mints them; the slot of the second differs from the working values in every main value. */
function seedPresets(): void {
    seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b')], 0, 'a')
    // Minted ids are random; the two producers are compared byte for byte, so the ids are pinned.
    ids = ['id-A', 'id-B']
    DBState.db.botPresets.forEach((preset, index) => { preset.id = ids[index] })
    keys = ids.map((id) => presetOwnerKey(id))
    Object.assign(dbBag(), { temperature: 80, top_k: 40, repetition_penalty: 1.1, min_p: 0.1, top_a: 0.2, top_p: 0.9, frequencyPenalty: 30, PresensePenalty: 30, reasoningEffort: 2, thinkingTokens: 2048, verbosity: 2 })
    dbBag().seperateParameters = { ...FIVE(), overrides: { 'model-x': { temperature: 5 } } }
    dbBag().seperateParametersEnabled = false
    const slotB = { ...presetFromWorkingSettings(DBState.db as unknown as Database, 'B', ''), id: ids[1] }
    Object.assign(slotB, { temperature: 70, top_k: 30, repetition_penalty: 1.2, min_p: 0.3, top_a: 0.4, top_p: 0.8, frequencyPenalty: 20, PresensePenalty: 25, reasonEffort: 1, thinkingTokens: 1024, verbosity: 0 })
    DBState.db.botPresets[1] = slotB
}

function freshService(): void {
    service = createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }),
        claim: createClaimDouble(),
        clock: createFakeClock(1000),
        pageSession: 'p1',
        getVisitId: () => 'v1',
        getMarkCount: () => 0,
        registerLeaveFlush: () => () => {},
        openModuleId: () => null,
    })
}

//#endregion

beforeEach(() => {
    platformBox.isTauri = false
    sink.chunks.length = 0
    sink.closedFile = null
    downloads.files.length = 0
    forageKeysMock.mockReset()
    forageGetItemMock.mockReset()
    forageSetItemMock.mockClear()
    alertConfirmMock.mockReset()
    alertConfirmMock.mockImplementation(async () => true)
    alertErrorMock.mockClear()
    saveDialogMock.mockReset()
    saveDialogMock.mockImplementation(async () => 'backup-output.bin')
    resetResidencyForTest()
    resetStudioScreenForTests()
    forageKeysMock.mockImplementation(async () => [])
    forageGetItemMock.mockImplementation(async () => null)
    forageSetItemMock.mockImplementation(async () => { })
    injectAppStore(createForageBackedStore({
        getItem: async (key) => forageGetItemMock(key),
        setItem: async (key, value) => { await forageSetItemMock(key, value) },
        keys: async () => [...(await forageKeysMock())],
        removeItem: async () => { },
    }))
    getDatabaseMock.mockImplementation(() => DBState.db as unknown as Database)
    vi.spyOn(console, 'log').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(dbWriteLock, 'acquire').mockResolvedValue(() => { })
    freshService()
})

afterEach(() => {
    resetResidencyForTest()
    resetStudioScreenForTests()
    vi.restoreAllMocks()
})

//#region S-m10

type Producer = 'classic' | 'studio'

interface Scenario {
    name: string
    /** The preset the step lands on: 0 is the active one (the working settings), 1 the saved one. */
    index: 0 | 1
    task: TaskKey
    mode: TaskMode
    /** Classic's own writer run on both producers first, so the step starts from a state only classic could make. */
    arrange?: (record: TaskModeRecord & MainValueFields) => void
}

const SCENARIOS: Scenario[] = [
    { name: 'the active preset sets memory own (copies the working values)', index: 0, task: 'memory', mode: 'own' },
    { name: 'a saved preset sets emotion own (copies the slot values)', index: 1, task: 'emotion', mode: 'own' },
    { name: 'a saved preset after EasyPanel\'s setAllTaskModes(own) sets translate same (no copy)', index: 1, task: 'translate', mode: 'same', arrange: (record) => setAllTaskModes(record, 'own') },
    { name: 'the active preset after setAllTaskModes(own) sets otherAx same (no copy)', index: 0, task: 'otherAx', mode: 'same', arrange: (record) => setAllTaskModes(record, 'own') },
]

interface Made {
    stored: string
    bin: BinExport
    files: Uint8Array[]
}

/** The state one producer leaves, and everything the page exports from it. */
async function produce(scenario: Scenario, producer: Producer): Promise<Made> {
    seedPresets()
    freshService()
    const target = scenario.index === 0 ? dbBag() : slotBag(1)
    scenario.arrange?.(asRecord(target))
    if (producer === 'classic') {
        setTaskMode(asRecord(target), scenario.task, scenario.mode, { copyIntoEmpty: scenario.index === 0 ? 'working' : 'slot' })
    } else {
        expect(service.sessionEdit(keys[scenario.index], modeStepBuild(scenario.task, scenario.mode))).toEqual({ ok: true })
    }
    const stored = plain(DBState.db)
    const bin = await exportBin()
    const files = [await presetFile(0), await presetFile(1)]
    return { stored, bin, files }
}

describe('S-m10 a Studio-made state exports exactly as the classic-made same state', () => {
    test.each(SCENARIOS)('new-behaviour: $name: stored state, .bin database entry and both preset files are byte-equal', async (scenario) => {
        const classic = await produce(scenario, 'classic')
        const studio = await produce(scenario, 'studio')

        expect(studio.stored).toBe(classic.stored)
        expect(sameBytes(studio.bin.bytes, classic.bin.bytes)).toBe(true)
        expect(plain(studio.bin.root)).toBe(plain(classic.bin.root))
        expect(studio.files).toHaveLength(2)
        studio.files.forEach((file, index) => {
            expect(sameBytes(file, classic.files[index])).toBe(true)
        })
    }, 120_000)

    test.each(SCENARIOS)('guard: the classic-made state leaves no taskModes key in the .bin or the preset files, and the stepped task holds a block in them ($name)', async (scenario) => {
        const classic = await produce(scenario, 'classic')

        const root = classic.bin.root
        const slots = root.botPresets as Record<string, unknown>[]
        const records = [root, slots[1]]
        for (const record of records) {
            expect(containerOf(record)).not.toHaveProperty('taskModes')
        }
        const exportedTarget = scenario.index === 0 ? root : slots[1]
        expect(Object.keys(containerOf(exportedTarget)[scenario.task] as Record<string, unknown>).length).toBeGreaterThan(0)
        for (const file of classic.files) {
            const preset = JSON.parse(Buffer.from(file).toString('utf-8')) as Record<string, unknown>
            expect(containerOf(preset)).not.toHaveProperty('taskModes')
        }
    }, 120_000)
})

//#endregion

//#region U-1

const UPSTREAM_MAIN = { temperature: 80, top_k: 40, repetition_penalty: 1.1, min_p: 0.1, top_a: 0.2, top_p: 0.9, frequencyPenalty: 30, PresensePenalty: 30, reasoningEffort: 2, thinkingTokens: 2048, verbosity: 2 }
const UPSTREAM_BLOCKS = { memory: { temperature: 11 }, emotion: { top_k: 5 }, translate: {}, otherAx: { top_p: 0.5 }, overrides: { 'model-x': { temperature: 5 } } }

/** The preset file upstream's own save of an active preset writes: a flag-on container with no per-task modes key. */
function upstreamPresetFile(): Uint8Array {
    const upstream = { ...UPSTREAM_MAIN, botPresetsId: 0, botPresets: [{ name: 'Up' }], seperateParametersEnabled: true, seperateParameters: structuredClone(UPSTREAM_BLOCKS) }
    upstreamSaveCurrentPreset(upstream as unknown as StoredDatabase)
    return Buffer.from(JSON.stringify(upstream.botPresets[0]))
}

async function importedUpstreamPreset(): Promise<void> {
    seedPresets()
    freshService()
    await importPreset({ name: 'Up_preset.json', data: upstreamPresetFile() })
    expect(typeof DBState.db.botPresets[2].id).toBe('string')
    DBState.db.botPresets[2].id = 'id-Up'
    keys = [...keys, presetOwnerKey('id-Up')]
}

const withoutContainer = (record: Record<string, unknown>): Record<string, unknown> => {
    const copy: Record<string, unknown> = { ...record }
    delete copy.seperateParameters
    return copy
}

describe('U-1 an upstream-made preset takes a Studio mode step and exports back in upstream\'s shape', () => {
    test('guard: the imported preset keeps upstream\'s container with no modes key, and an unstepped export returns it unchanged', async () => {
        await importedUpstreamPreset()
        const imported = slotBag(2)
        expect(containerOf(imported)).toEqual(UPSTREAM_BLOCKS)
        expect(imported.seperateParametersEnabled).toBe(true)

        const { root } = await exportBin()

        const exported = (root.botPresets as Record<string, unknown>[])[2]
        expect(containerOf(exported)).toEqual(UPSTREAM_BLOCKS)
        expect(exported.seperateParametersEnabled).toBe(true)
        expect(withoutContainer(exported)).toEqual(shortened(withoutContainer(JSON.parse(plain(imported)) as Record<string, unknown>)))
    }, 120_000)

    test('new-behaviour: a Studio step (memory same) exports as classic\'s, with the memory block replaced by the copy and every other field intact', async () => {
        await importedUpstreamPreset()
        const before = JSON.parse(plain(slotBag(2))) as Record<string, unknown>
        expect(service.sessionEdit(keys[2], modeStepBuild('memory', 'same'))).toEqual({ ok: true })
        const studioStored = plain(DBState.db)
        const studio = await exportBin()
        const studioFile = await presetFile(2)

        await importedUpstreamPreset()
        setTaskMode(asRecord(slotBag(2)), 'memory', 'same', { copyIntoEmpty: 'slot' })
        const classicStored = plain(DBState.db)
        const classic = await exportBin()
        const classicFile = await presetFile(2)

        expect(studioStored).toBe(classicStored)
        expect(sameBytes(studio.bytes, classic.bytes)).toBe(true)
        expect(sameBytes(studioFile, classicFile)).toBe(true)

        const exported = (studio.root.botPresets as Record<string, unknown>[])[2]
        const container = containerOf(exported)
        expect(container).not.toHaveProperty('taskModes')
        expect(exported.seperateParametersEnabled).toBe(true)
        expect(container.emotion).toEqual(UPSTREAM_BLOCKS.emotion)
        expect(container.translate).toEqual(UPSTREAM_BLOCKS.translate)
        expect(container.otherAx).toEqual(UPSTREAM_BLOCKS.otherAx)
        expect(container.overrides).toEqual(UPSTREAM_BLOCKS.overrides)
        expect(container.memory).not.toEqual(UPSTREAM_BLOCKS.memory)
        expect(container.memory).toMatchObject({ temperature: before.temperature, top_k: before.top_k })
        expect(withoutContainer(exported)).toEqual(shortened(withoutContainer(before)))
        const preset = JSON.parse(Buffer.from(studioFile).toString('utf-8')) as Record<string, unknown>
        expect(containerOf(preset)).not.toHaveProperty('taskModes')
        expect(containerOf(preset).emotion).toEqual(UPSTREAM_BLOCKS.emotion)
    }, 120_000)

    test('new-behaviour: the step stored on the page holds the key the export then leaves out, and the page is not changed by the export', async () => {
        await importedUpstreamPreset()
        expect(service.sessionEdit(keys[2], modeStepBuild('memory', 'same'))).toEqual({ ok: true })
        const stored = plain(DBState.db)
        expect(containerOf(slotBag(2))).toHaveProperty('taskModes')

        await exportBin()

        expect(plain(DBState.db)).toBe(stored)
    }, 120_000)
})

//#endregion
