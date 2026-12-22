// @vitest-environment happy-dom

/**
 * A `.bin` export leaves out the page's custom slash commands: no `slashCommands` key and no expansion text reaches the
 * database entry, and the page keeps its own list. One leave-out entry (summary and per-kind prompt) names the commands
 * before the writer opens, and declining writes nothing.
 *
 * `SaveLocalBackup` runs for real on an Android page over an `invoke` stand-in that follows the frame rules of the Rust
 * command. A mocked command is not evidence about the native backend. Titles: `reproducer` fails when the omission is
 * absent; `guard` passes before and after.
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
const BACKUP_PATH = vi.hoisted(() => 'backup-output.bin')
const backupSink = vi.hoisted(() => ({ writes: [] as Uint8Array[] }))

/** The file-system and desktop-command stand-ins, built once on first use (a `.svelte.test.ts` file has no top-level await). */
const kit = vi.hoisted(() => {
    interface Kit {
        fakeFs: ReturnType<typeof import('src/ts/storage/tests/tauriFsFake').createFakeTauriFs>
        desktop: ReturnType<typeof import('src/ts/storage/tests/tauriDesktopFake').createDesktopInvoke>
    }
    let built: Promise<Kit> | undefined
    return {
        get(): Promise<Kit> {
            built ??= (async () => {
                const fakeFs = (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true })
                const desktop = (await import('src/ts/storage/tests/tauriDesktopFake')).createDesktopInvoke(fakeFs, { cap: 8 * 1024 * 1024 })
                return { fakeFs, desktop }
            })()
            return built
        },
    }
})

/** The Android bridge stand-in: what it was asked, and the sizes its listing reports instead of the files' own. */
const bridge = vi.hoisted(() => ({
    calls: [] as { command: string, keys: string[] }[],
    listedSizes: new Map<string, number>(),
    sizedAnswers: true,
}))

const RUST_RESPONSE_MAX = 4 * 1024 * 1024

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

vi.mock('@tauri-apps/plugin-os', () => ({ type: () => 'android' }))

vi.mock('@tauri-apps/plugin-fs', async () => {
    const { fakeFs } = await kit.get()
    return {
        ...fakeFs.module,
        writeFile: async (path: string, data: Uint8Array, options?: { createNew?: boolean, baseDir?: number }) => {
            if (path === BACKUP_PATH) {
                backupSink.writes.push(data.slice())
                return
            }
            await fakeFs.module.writeFile(path, data, options)
        },
    }
})

vi.mock('@tauri-apps/plugin-process', () => ({
    relaunch: vi.fn(async () => { }),
}))

vi.mock('@tauri-apps/plugin-dialog', () => ({
    save: vi.fn(async () => BACKUP_PATH),
}))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({ characters: [], personas: [], characterOrder: [], botPresets: [] })),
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

// The built-in seed asks whether the page may use Utility; this page is a mocked one.
vi.mock('src/ts/process/utility/utilityAvailable', () => ({ utilityAvailable: () => true }))

const alertConfirmMock = vi.hoisted(() => vi.fn(async (_message: string) => true))
const alertMdMock = vi.hoisted(() => vi.fn())
const alertErrorMock = vi.hoisted(() => vi.fn())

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

/** Answers one `get_assets_batch` call with the frame rules of the Rust command. */
function batchReply(fakeFs: Awaited<ReturnType<typeof kit.get>>['fakeFs'], keys: readonly string[]): ArrayBuffer {
    const frames: Uint8Array[] = []
    let served = 0
    let exhausted = false
    const push = (status: number, body: Uint8Array) => {
        const frame = new Uint8Array(5 + body.length)
        frame[0] = status
        new DataView(frame.buffer).setUint32(1, body.length, true)
        frame.set(body, 5)
        frames.push(frame)
    }
    for (const key of keys) {
        const file = fakeFs.files.get(key)
        if (exhausted) {
            push(5, new Uint8Array(0))
        } else if (file === undefined) {
            push(1, new Uint8Array(0))
        } else if (file.length > RUST_RESPONSE_MAX) {
            push(4, new Uint8Array(0))
        } else if (served > 0 && served + file.length > RUST_RESPONSE_MAX) {
            exhausted = true
            push(5, new Uint8Array(0))
        } else {
            served += file.length
            push(0, file)
        }
    }
    const out = new Uint8Array(frames.reduce((n, frame) => n + frame.length, 0))
    let offset = 0
    for (const frame of frames) {
        out.set(frame, offset)
        offset += frame.length
    }
    return out.buffer
}

vi.mock('@tauri-apps/api/core', () => ({
    convertFileSrc: vi.fn((p: string) => p),
    invoke: async (command: string, args?: unknown, options?: unknown) => {
        const { fakeFs, desktop } = await kit.get()
        if (command === 'list_assets_sized') {
            bridge.calls.push({ command, keys: [] })
            if (!bridge.sizedAnswers) {
                throw new Error('the sized listing does not answer')
            }
            return fakeFs.listing('assets').map((name) => {
                const key = `assets/${name}`
                return [key, bridge.listedSizes.get(key) ?? fakeFs.files.get(key)?.length ?? 0]
            })
        }
        if (command === 'get_assets_batch') {
            const keys = (args as { keys: string[] }).keys
            bridge.calls.push({ command, keys: [...keys] })
            await Promise.resolve()
            return batchReply(fakeFs, keys)
        }
        return (desktop.invoke as (command: string, args?: unknown, options?: unknown) => Promise<unknown>)(command, args, options)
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
import type { BinLeaveOutEntry } from 'src/ts/drive/binLeaveOut'
import { language } from 'src/lang'
import { getDatabase } from 'src/ts/storage/database.svelte'
import { dbWriteLock } from 'src/ts/globalApi.svelte'
import { injectRestoreStore } from './restoreSupport'
import { createTauriFilesStore } from 'src/ts/storage/store/tauriFilesStore'
import { resetByteTransportForTests } from 'src/ts/storage/tauriByteTransport'
import { resetAssetBatchAvailabilityForTests } from 'src/ts/storage/tauriAssetBatch'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { decodeRisuSave } from 'src/ts/storage/risuSave'
//#region helpers

const ASSISTANT_PROMPT = 'no place for assistants, so this backup'
const SLASH_MARKER = 'custom slash commands'

interface PageFields {
    utilityAssistants?: unknown
    defaultUtilityAssistantId?: unknown
    sideChatAssistantId?: unknown
    slashCommands?: unknown
    taskPresets?: unknown
}

function page(fields: PageFields): Database {
    const db = { characters: [], personas: [], characterOrder: [], botPresets: [], ...fields } as unknown as Database
    vi.mocked(getDatabase).mockImplementation(() => db)
    return db
}

function exportedEntries(): { name: string, data: Uint8Array }[] {
    const total = backupSink.writes.reduce((n, part) => n + part.length, 0)
    const bytes = new Uint8Array(total)
    let at = 0
    for (const part of backupSink.writes) {
        bytes.set(part, at)
        at += part.length
    }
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

async function decodedDatabase(): Promise<Record<string, unknown>> {
    const entry = exportedEntries().find((candidate) => candidate.name === 'database.risudat')
    expect(entry, 'the file holds a database entry').toBeDefined()
    return await decodeRisuSave(entry!.data) as unknown as Record<string, unknown>
}

const prompts = (): string[] => alertConfirmMock.mock.calls.map((call) => String(call[0]))
const assistantPrompts = (): string[] => prompts().filter((text) => text.includes(ASSISTANT_PROMPT))

async function summaryOf(fields: PageFields): Promise<readonly BinLeaveOutEntry[]> {
    page(fields)
    let summary: readonly BinLeaveOutEntry[] = []
    const outcome = await SaveLocalBackup({ askLeaveOut: async (given) => { summary = given; return true } })
    expect(outcome).toMatchObject({ status: 'saved' })
    return summary
}

/** Records in the shape `createAssistant` writes, with a marker the file must not carry. */
const READABLE = { v: 1, id: 'a-1', presetId: 'p-1', name: 'Marker-helper-name', memory: true }

/** A newer build's record, hand-added (no writer here produces `v: 2`). */
const NEWER_BUILD_RECORD = { v: 2, id: 'future-1', presetId: 'p-2', future: { deep: [1, 2] } }

const CANARY = 'Marker-helper-name'
const DEFAULT_ID = 'default-id-marker-0001'
const SIDE_CHAT_ID = 'side-chat-id-marker-0002'

//#endregion

let dbWriteLockSpy: ReturnType<typeof vi.spyOn>
let fakeFs: Awaited<ReturnType<typeof kit.get>>['fakeFs']
let desktop: Awaited<ReturnType<typeof kit.get>>['desktop']

beforeEach(async () => {
    ;({ fakeFs, desktop } = await kit.get())
    platformBox.isTauri = true
    backupSink.writes.length = 0
    desktop.reset()
    bridge.calls.length = 0
    bridge.listedSizes.clear()
    bridge.sizedAnswers = true
    resetByteTransportForTests()
    resetAssetBatchAvailabilityForTests()
    fakeFs.reset()
    fakeFs.directories.add('assets')
    alertConfirmMock.mockReset()
    alertConfirmMock.mockImplementation(async () => true)
    alertMdMock.mockClear()
    alertErrorMock.mockReset()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    injectRestoreStore(createTauriFilesStore({ platform: 'posix' }))
    dbWriteLockSpy = vi.spyOn(dbWriteLock, 'acquire').mockResolvedValue(() => { })
})

afterEach(() => {
    resetBusyActionsForTest()
    dbWriteLockSpy.mockRestore()
    vi.restoreAllMocks()
})

describe('T7 a .bin export carries neither assistant field', () => {
    test('reproducer: the written database holds neither key and no assistant name, and the page keeps both', async () => {
        const db = page({ utilityAssistants: [{ ...READABLE }, NEWER_BUILD_RECORD], defaultUtilityAssistantId: DEFAULT_ID })

        const outcome = await SaveLocalBackup()

        expect(outcome).toMatchObject({ status: 'saved' })
        const written = await decodedDatabase()
        expect(Object.hasOwn(written, 'utilityAssistants')).toBe(false)
        expect(Object.hasOwn(written, 'defaultUtilityAssistantId')).toBe(false)
        expect(JSON.stringify(written)).not.toContain(CANARY)
        expect(JSON.stringify(written)).not.toContain(DEFAULT_ID)
        expect((db as unknown as PageFields).utilityAssistants).toEqual([READABLE, NEWER_BUILD_RECORD])
        expect((db as unknown as PageFields).defaultUtilityAssistantId).toBe(DEFAULT_ID)
    }, 120_000)

    test('reproducer M17: the default id alone is also left out, and the page keeps it', async () => {
        const db = page({ defaultUtilityAssistantId: DEFAULT_ID })
        await SaveLocalBackup()
        const written = await decodedDatabase()
        expect(Object.hasOwn(written, 'defaultUtilityAssistantId')).toBe(false)
        expect((db as unknown as PageFields).defaultUtilityAssistantId).toBe(DEFAULT_ID)
    }, 120_000)

    test('E2b-T20 reproducer: the side-chat assistant id is left out of the written database, and the page keeps it', async () => {
        const db = page({ utilityAssistants: [{ ...READABLE }], sideChatAssistantId: SIDE_CHAT_ID })
        expect(await SaveLocalBackup()).toMatchObject({ status: 'saved' })
        const written = await decodedDatabase()
        expect(Object.hasOwn(written, 'sideChatAssistantId')).toBe(false)
        expect(JSON.stringify(written)).not.toContain(SIDE_CHAT_ID)
        expect((db as unknown as PageFields).sideChatAssistantId).toBe(SIDE_CHAT_ID)
    }, 120_000)

    test('reproducer: a container that is not an array is left out as well, and the page keeps it', async () => {
        const db = page({ utilityAssistants: { v: 9, future: 'container-marker' } })
        await SaveLocalBackup()
        const written = await decodedDatabase()
        expect(Object.hasOwn(written, 'utilityAssistants')).toBe(false)
        expect(JSON.stringify(written)).not.toContain('container-marker')
        expect((db as unknown as PageFields).utilityAssistants).toEqual({ v: 9, future: 'container-marker' })
    }, 120_000)
})

describe('T7 the assistants leave-out entry and prompt', () => {
    test('reproducer: the entry is last and names a named record, a nameless one by its preset, a newer record and a non-object', async () => {
        const summary = await summaryOf({
            taskPresets: [{ id: 'p-1', name: 'Story preset' }],
            utilityAssistants: [{ ...READABLE }, { v: 1, id: 'a-2', presetId: 'p-1' }, NEWER_BUILD_RECORD, 5],
            defaultUtilityAssistantId: DEFAULT_ID,
        })
        expect(summary.filter((entry) => entry.kind === 'utilityAssistants')).toEqual([{ kind: 'utilityAssistants', count: 4, unreadable: 2, names: ['Marker-helper-name', 'Story preset', '#3', '#4'] }])
        expect(summary[summary.length - 1]).toMatchObject({ kind: 'utilityAssistants' })
        expect(JSON.stringify(summary)).not.toContain(DEFAULT_ID)
    }, 120_000)

    test('E2-T6 guard: the built-in Iris and its preset are named in both lists, with no filter (producer: reconcileBuiltinIris)', async () => {
        const stores = await import('src/ts/stores.svelte')
        const { reconcileBuiltinIris } = await import('src/ts/process/utility/assistants/builtinIrisReconcile')
        ;(stores.DBState as { db: unknown }).db = { irisEnabled: true, subModel: 'm', seperateModels: {} }
        expect(reconcileBuiltinIris('toggle').kind).toBe('seeded')
        const seeded = stores.DBState.db as unknown as PageFields

        const summary = await summaryOf({ taskPresets: seeded.taskPresets, utilityAssistants: seeded.utilityAssistants })

        expect(summary.find((entry) => entry.kind === 'utilityAssistants')).toMatchObject({ names: ['Iris'] })
        expect(summary.find((entry) => entry.kind === 'taskPresets')).toMatchObject({ names: ['Iris'] })
    }, 120_000)

    test('reproducer: the entry comes after the custom slash commands entry', async () => {
        const summary = await summaryOf({ slashCommands: [{ v: 1, id: 'c', name: 'greet', expansion: 'x' }], utilityAssistants: [{ ...READABLE }] })
        expect(summary.map((entry) => entry.kind)).toEqual(['slashCommands', 'utilityAssistants'])
    }, 120_000)

    test('M24 reproducer: an all-unreadable list and a container that is not an array are still named by position', async () => {
        expect(await summaryOf({ utilityAssistants: [5, null] })).toEqual([{ kind: 'utilityAssistants', count: 2, unreadable: 2, names: ['#1', '#2'] }])
        expect(await summaryOf({ utilityAssistants: { v: 9 } })).toEqual([{ kind: 'utilityAssistants', count: 1, unreadable: 1, names: ['#1'] }])
    }, 120_000)

    test('guard: no field, an empty list and a default id alone leave nothing to name', async () => {
        let asked = 0
        for (const fields of [{}, { utilityAssistants: [] }, { defaultUtilityAssistantId: DEFAULT_ID }]) {
            page(fields)
            await SaveLocalBackup({ askLeaveOut: async () => { asked++; return true } })
            await SaveLocalBackup()
        }
        expect(asked).toBe(0)
        expect(assistantPrompts()).toEqual([])
    }, 120_000)

    test('reproducer: an askLeaveOut that answers null falls back to the per-kind prompt, which names the assistants and not the default', async () => {
        page({ utilityAssistants: [{ ...READABLE }, NEWER_BUILD_RECORD], defaultUtilityAssistantId: DEFAULT_ID })
        const outcome = await SaveLocalBackup({ askLeaveOut: async () => null })
        expect(outcome).toMatchObject({ status: 'saved' })
        expect(assistantPrompts()).toHaveLength(1)
        expect(assistantPrompts()[0]).toContain('Marker-helper-name')
        expect(assistantPrompts()[0]).toContain("2 assistants (1 this version can't read)")
        expect(assistantPrompts()[0]).not.toContain(DEFAULT_ID)
    }, 120_000)

    test('reproducer: no askLeaveOut asks the per-kind prompt before the writer opens, and declining writes nothing', async () => {
        page({ utilityAssistants: [{ ...READABLE }] })
        let writesAtPrompt = -1
        alertConfirmMock.mockImplementation(async (message: string) => {
            if (message.includes(ASSISTANT_PROMPT)) {
                writesAtPrompt = backupSink.writes.length
            }
            return true
        })
        expect(await SaveLocalBackup()).toMatchObject({ status: 'saved' })
        expect(assistantPrompts()).toHaveLength(1)
        expect(assistantPrompts()[0]).toContain('1 assistant')
        expect(writesAtPrompt).toBe(0)

        backupSink.writes.length = 0
        alertConfirmMock.mockReset()
        alertConfirmMock.mockImplementation(async (message: string) => !message.includes(ASSISTANT_PROMPT))
        expect(await SaveLocalBackup()).toEqual({ status: 'declined', cause: 'incomplete-data-declined' })
        expect(backupSink.writes).toEqual([])
    }, 120_000)

    test('reproducer: the assistants prompt is asked after the slash commands prompt', async () => {
        page({ slashCommands: [{ v: 1, id: 'c', name: 'greet', expansion: 'x' }], utilityAssistants: [{ ...READABLE }] })
        expect(await SaveLocalBackup()).toMatchObject({ status: 'saved' })
        const order = prompts().map((text) => text.includes(SLASH_MARKER) ? 'slash' : text.includes(ASSISTANT_PROMPT) ? 'assistants' : 'other').filter((kind) => kind !== 'other')
        expect(order).toEqual(['slash', 'assistants'])
    }, 120_000)
})
