// @vitest-environment happy-dom

/**
 * A `.bin` export leaves out the Iris tool rounds (`irisToolRounds`): the key never reaches the database entry, the page
 * keeps its value, and one leave-out entry (summary, sheet and per-kind prompt) names the setting before the writer opens;
 * declining writes nothing. `SaveLocalBackup` runs for real over the page store stand-ins, so a mocked command is not evidence
 * about the native backend.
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
import { leaveOutSheetDef, leftOutKindLabels } from 'src/ts/setting/dataLeaveOutSheet'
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

function page(fields: { irisToolRounds?: unknown, irisCardLimit?: unknown, irisHigherLimits?: unknown }): Database {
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

const TOOL_ROUNDS_PROMPT = 'Iris limits you set'
const prompts = (): string[] => alertConfirmMock.mock.calls.map((call) => String(call[0]))
const toolRoundsPrompts = (): string[] => prompts().filter((text) => text.includes(TOOL_ROUNDS_PROMPT))

async function summaryOf(fields: { irisToolRounds?: unknown, irisCardLimit?: unknown, irisHigherLimits?: unknown }): Promise<readonly BinLeaveOutEntry[]> {
    page(fields)
    let summary: readonly BinLeaveOutEntry[] = []
    const outcome = await SaveLocalBackup({ askLeaveOut: async (given) => { summary = given; return true } })
    expect(outcome).toMatchObject({ status: 'saved' })
    return summary
}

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

describe('S-I11 a .bin export carries no tool rounds field', () => {
    test('guard: the written database has no irisToolRounds and the page keeps its value', async () => {
        const db = page({ irisToolRounds: 40 })

        const outcome = await SaveLocalBackup()

        expect(outcome).toMatchObject({ status: 'saved' })
        const written = await decodedDatabase()
        expect(Object.hasOwn(written, 'irisToolRounds')).toBe(false)
        expect((db as unknown as { irisToolRounds?: unknown, irisCardLimit?: unknown, irisHigherLimits?: unknown }).irisToolRounds).toBe(40)
    }, 120_000)

    test('reproducer: none of the three Iris limit keys reaches the written database, and the page keeps all three', async () => {
        const db = page({ irisToolRounds: 40, irisCardLimit: 5, irisHigherLimits: true })

        expect(await SaveLocalBackup()).toMatchObject({ status: 'saved' })

        const written = await decodedDatabase()
        for (const key of ['irisToolRounds', 'irisCardLimit', 'irisHigherLimits']) {
            expect(Object.hasOwn(written, key), key).toBe(false)
        }
        expect(db).toMatchObject({ irisToolRounds: 40, irisCardLimit: 5, irisHigherLimits: true })
    }, 120_000)

    test('E5-T8b reproducer: neither pending limit reaches the written database, and the page keeps both', async () => {
        const db = page({ irisPendingDeleteLimit: 5, irisPendingCreateLimit: 4, irisHigherLimits: true } as never)

        expect(await SaveLocalBackup()).toMatchObject({ status: 'saved' })

        const written = await decodedDatabase()
        for (const key of ['irisPendingDeleteLimit', 'irisPendingCreateLimit']) {
            expect(Object.hasOwn(written, key), key).toBe(false)
        }
        expect(db).toMatchObject({ irisPendingDeleteLimit: 5, irisPendingCreateLimit: 4 })
    }, 120_000)
    test('guard: a stored junk or out-of-range value is left out as well and stays on the page', async () => {
        const db = page({ irisToolRounds: 'x' })
        await SaveLocalBackup()
        expect(Object.hasOwn(await decodedDatabase(), 'irisToolRounds')).toBe(false)
        expect((db as unknown as { irisToolRounds?: unknown, irisCardLimit?: unknown, irisHigherLimits?: unknown }).irisToolRounds).toBe('x')

        backupSink.writes.length = 0
        page({ irisToolRounds: 400 })
        await SaveLocalBackup()
        expect(Object.hasOwn(await decodedDatabase(), 'irisToolRounds')).toBe(false)
    }, 120_000)
})

describe('S-I11 the tool rounds leave-out entry and prompt', () => {
    test('guard: the field alone gives one irisToolRounds entry; junk counts; absent gives none', async () => {
        expect((await summaryOf({ irisToolRounds: 40 })).filter((entry) => entry.kind === 'irisLimits')).toEqual([{ kind: 'irisLimits', count: 1 }])
        expect(await summaryOf({ irisToolRounds: 'x' })).toEqual([{ kind: 'irisLimits', count: 1 }])
        expect(await summaryOf({})).toEqual([])
    }, 120_000)

    test('reproducer: any one of the three fields alone names the kind, whatever its value', async () => {
        const entry = [{ kind: 'irisLimits', count: 1 }]
        expect(await summaryOf({ irisCardLimit: 5 })).toEqual(entry)
        expect(await summaryOf({ irisHigherLimits: false })).toEqual(entry)
        expect(await summaryOf({ irisHigherLimits: 'x' })).toEqual(entry)
        expect(await summaryOf({ irisCardLimit: null })).toEqual(entry)
    }, 120_000)

    test('E5-T8b reproducer: a pending limit alone names the irisLimits kind', async () => {
        const entry = [{ kind: 'irisLimits', count: 1 }]
        expect(await summaryOf({ irisPendingDeleteLimit: 5 } as never)).toEqual(entry)
        expect(await summaryOf({ irisPendingCreateLimit: 'x' } as never)).toEqual(entry)
    }, 120_000)
    test('guard: the sheet names the setting in its app line and the kind label', async () => {
        const summary = await summaryOf({ irisToolRounds: 40 })
        expect(leftOutKindLabels(summary)).toEqual([language.settingsShellDataKindIrisLimits])
        const sheet = leaveOutSheetDef(summary)
        expect(sheet.consequences.join('\n')).toContain(language.settingsShellDataLeaveOutIrisLimits)
    }, 120_000)

    test('guard: no askLeaveOut asks the per-kind prompt before the writer opens, and declining writes nothing', async () => {
        page({ irisToolRounds: 40 })
        let writesAtPrompt = -1
        alertConfirmMock.mockImplementation(async (message: string) => {
            if (message.includes(TOOL_ROUNDS_PROMPT)) {
                writesAtPrompt = backupSink.writes.length
            }
            return true
        })
        expect(await SaveLocalBackup()).toMatchObject({ status: 'saved' })
        expect(toolRoundsPrompts()).toHaveLength(1)
        expect(writesAtPrompt).toBe(0)

        backupSink.writes.length = 0
        alertConfirmMock.mockReset()
        alertConfirmMock.mockImplementation(async (message: string) => !message.includes(TOOL_ROUNDS_PROMPT))
        expect(await SaveLocalBackup()).toEqual({ status: 'declined', cause: 'incomplete-data-declined' })
        expect(backupSink.writes).toEqual([])
    }, 120_000)

    test('guard: an askLeaveOut that answers null falls back to the per-kind prompt', async () => {
        page({ irisToolRounds: 40 })
        expect(await SaveLocalBackup({ askLeaveOut: async () => null })).toMatchObject({ status: 'saved' })
        expect(toolRoundsPrompts()).toHaveLength(1)
    }, 120_000)

    test('guard: an absent field asks nothing', async () => {
        page({})
        let asked = 0
        await SaveLocalBackup({ askLeaveOut: async () => { asked++; return true } })
        await SaveLocalBackup()
        expect(asked).toBe(0)
        expect(toolRoundsPrompts()).toEqual([])
    }, 120_000)
})

/** The character `createBlankChar` makes, key for key: the producer's shape, written out because the module is mocked here. */
function blankChar(chaId: string): Record<string, unknown> {
    return {
        name: '', firstMessage: '', desc: '', notes: '',
        chats: [{ id: `${chaId}-chat`, message: [], note: '', name: 'Chat 1', localLore: [] }],
        chatFolders: [], chatPage: 0, emotionImages: [], bias: [], viewScreen: 'none', globalLore: [], chaId, type: 'character',
        sdData: [], utilityBot: false, customscript: [], exampleMessage: '', creatorNotes: '', systemPrompt: '', postHistoryInstructions: '',
        alternateGreetings: [], tags: [], creator: '', characterVersion: '', personality: '', scenario: '', firstMsgIndex: -1, replaceGlobalNote: '',
        triggerscript: [{ comment: '', type: 'manual', conditions: [], effect: [{ type: 'v2Header', code: '', indent: 0 }] }, { comment: 'New Event', type: 'manual', conditions: [], effect: [] }],
        additionalText: '',
    }
}

describe('E5-T7 a created and a trashed character keep upstream shape in a .bin (compatibility guard: passes before and after)', () => {
    test('the written database holds the same characters with the same keys and no new field', async () => {
        const created = { ...blankChar('created-1'), name: 'Mira', desc: 'About', firstMessage: 'Hi' }
        const trashed = { ...blankChar('trashed-1'), name: 'Gone', trashTime: 1_700_000_000_000 }
        const db = page({})
        db.characters = [created, trashed] as unknown as Database['characters']
        db.characterOrder = ['created-1', 'trashed-1']
        const keysOf = (value: object) => Object.keys(value).sort()

        expect(await SaveLocalBackup()).toMatchObject({ status: 'saved' })

        const written = await decodedDatabase()
        const characters = written.characters as Array<Record<string, unknown>>
        expect(characters.map((slot) => slot.chaId)).toEqual(['created-1', 'trashed-1'])
        expect(keysOf(characters[0])).toEqual(keysOf(created))
        expect(keysOf(characters[1])).toEqual(keysOf(trashed))
        expect(characters[0]).toMatchObject({ name: 'Mira', desc: 'About', firstMessage: 'Hi' })
        expect(characters[1].trashTime).toBe(1_700_000_000_000)
    }, 120_000)
})