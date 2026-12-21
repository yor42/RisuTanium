// @vitest-environment happy-dom

/**
 * A `.bin` export leaves out the page's assistant memory: no `utilityMemory` key and no note text reaches the database entry,
 * and the page keeps its own container. One leave-out entry (summary and per-kind prompt) names the notes (the count and how
 * many this version cannot read) before the writer opens, and declining writes nothing. The legacy choice, the recall count and
 * the suppressions are dropped without being named.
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
import { getDatabase } from 'src/ts/storage/database.svelte'
import { dbWriteLock } from 'src/ts/globalApi.svelte'
import { injectRestoreStore } from './restoreSupport'
import { createTauriFilesStore } from 'src/ts/storage/store/tauriFilesStore'
import { resetByteTransportForTests } from 'src/ts/storage/tauriByteTransport'
import { resetAssetBatchAvailabilityForTests } from 'src/ts/storage/tauriAssetBatch'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { decodeRisuSave } from 'src/ts/storage/risuSave'
//#region helpers

const MEMORY_PROMPT = 'memory notes'
const ASSISTANT_MARKER = 'no place for assistants, so this backup'
const CANARY = 'note-text-canary'

interface PageFields {
    utilityMemory?: unknown
    utilityAssistants?: unknown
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
const memoryPrompts = (): string[] => prompts().filter((text) => text.includes(MEMORY_PROMPT))

async function summaryOf(fields: PageFields): Promise<readonly BinLeaveOutEntry[]> {
    page(fields)
    let summary: readonly BinLeaveOutEntry[] = []
    const outcome = await SaveLocalBackup({ askLeaveOut: async (given) => { summary = given; return true } })
    expect(outcome).toMatchObject({ status: 'saved' })
    return summary
}

function note(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { v: 1, id, assistantId: 'a-1', audience: 'private', author: { kind: 'user' }, text: CANARY, createdAt: 1, updatedAt: 1, ...extra }
}

/** A newer build's note, hand-added (no writer here produces `v: 2`). */
const NEWER_NOTE = { v: 2, id: 'future-1', assistantId: 'a-1', body: { deep: [1, 2] } }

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

describe('T-A10 a .bin export carries no assistant memory', () => {
    test('reproducer: the written database holds no utilityMemory key and no note text, and the page keeps its container', async () => {
        const container = { v: 1, notes: [note('n1'), NEWER_NOTE], legacyChats: { v: 1, choice: 'include', at: 1 }, recallCount: 5 }
        const db = page({ utilityMemory: structuredClone(container) })

        expect(await SaveLocalBackup()).toMatchObject({ status: 'saved' })

        const written = await decodedDatabase()
        expect(Object.hasOwn(written, 'utilityMemory')).toBe(false)
        expect(JSON.stringify(written)).not.toContain(CANARY)
        expect((db as unknown as PageFields).utilityMemory).toEqual(container)
    }, 120_000)

    test('reproducer: a container this version cannot read is left out as well, and the page keeps it', async () => {
        const db = page({ utilityMemory: { v: 2, future: 'container-marker' } })
        await SaveLocalBackup()
        const written = await decodedDatabase()
        expect(Object.hasOwn(written, 'utilityMemory')).toBe(false)
        expect(JSON.stringify(written)).not.toContain('container-marker')
        expect((db as unknown as PageFields).utilityMemory).toEqual({ v: 2, future: 'container-marker' })
    }, 120_000)
})

describe('S2a: the casual switch and the left-out list stay out of a .bin', () => {
    test('guard: a container with casualChats and chatLeftOut is left out whole, the page keeps it and nothing is asked or named', async () => {
        const container = {
            v: 1,
            casualChats: { v: 1, on: true, at: 1 },
            chatLeftOut: [{ v: 1, conversationId: 'c-1', rawHash: 'h-1', at: 1 }, { v: 2, future: 'left-out-marker' }],
        }
        const db = page({ utilityMemory: structuredClone(container) })
        let asked = 0

        expect(await SaveLocalBackup({ askLeaveOut: async () => { asked++; return true } })).toMatchObject({ status: 'saved' })

        const written = await decodedDatabase()
        expect(Object.hasOwn(written, 'utilityMemory')).toBe(false)
        expect(JSON.stringify(written)).not.toContain('left-out-marker')
        expect(asked).toBe(0)
        expect(memoryPrompts()).toEqual([])
        expect((db as unknown as PageFields).utilityMemory).toEqual(container)
    }, 120_000)

    test('guard: a container with a non-array chatLeftOut (inert) is left out and kept as well', async () => {
        const db = page({ utilityMemory: { v: 1, chatLeftOut: 'later-build-marker' } })

        await SaveLocalBackup()

        const written = await decodedDatabase()
        expect(Object.hasOwn(written, 'utilityMemory')).toBe(false)
        expect(JSON.stringify(written)).not.toContain('later-build-marker')
        expect((db as unknown as PageFields).utilityMemory).toEqual({ v: 1, chatLeftOut: 'later-build-marker' })
    }, 120_000)
})

describe('T-A10 the memory leave-out entry and prompt', () => {
    test('reproducer: the entry names the note count and the unreadable count, and comes after the assistants entry', async () => {
        const summary = await summaryOf({
            utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1', name: 'Helper' }],
            utilityMemory: { v: 1, notes: [note('n1'), note('n2'), NEWER_NOTE] },
        })
        expect(summary.map((entry) => entry.kind)).toEqual(['utilityAssistants', 'assistantMemory'])
        expect(summary.filter((entry) => entry.kind === 'assistantMemory')).toEqual([{ kind: 'assistantMemory', count: 3, unreadable: 1 }])
    }, 120_000)

    test('reproducer: unreadable-only notes are named, a v2 container and a v1 container with object notes count one unreadable', async () => {
        expect(await summaryOf({ utilityMemory: { v: 1, notes: [NEWER_NOTE] } })).toEqual([{ kind: 'assistantMemory', count: 1, unreadable: 1 }])
        expect(await summaryOf({ utilityMemory: { v: 2, notes: [note('n1')] } })).toEqual([{ kind: 'assistantMemory', count: 1, unreadable: 1 }])
        expect(await summaryOf({ utilityMemory: { v: 1, notes: { a: note('n1') } } })).toEqual([{ kind: 'assistantMemory', count: 1, unreadable: 1 }])
    }, 120_000)

    test('guard: a container with only the choice, the recall count or suppressions names nothing and asks nothing', async () => {
        let asked = 0
        const containers = [
            { v: 1, legacyChats: { v: 1, choice: 'include', at: 1 } },
            { v: 1, recallCount: 4 },
            { v: 1, casualChats: { v: 1, on: true, at: 1 }, chatLeftOut: [{ v: 1, conversationId: 'c', rawHash: 'h', at: 1 }] },
            { v: 1, suppressed: [{ v: 1, assistantId: 'a-1', conversationId: 'c', rawHash: 'h', at: 1 }] },
            { v: 1, notes: [] },
        ]
        for (const utilityMemory of containers) {
            page({ utilityMemory })
            await SaveLocalBackup({ askLeaveOut: async () => { asked++; return true } })
            await SaveLocalBackup()
        }
        expect(asked).toBe(0)
        expect(memoryPrompts()).toEqual([])
    }, 120_000)

    test('reproducer: the per-kind prompt names the count, is asked before the writer opens and a decline writes nothing', async () => {
        page({ utilityMemory: { v: 1, notes: [note('n1'), NEWER_NOTE] } })
        let writesAtPrompt = -1
        alertConfirmMock.mockImplementation(async (message: string) => {
            if (message.includes(MEMORY_PROMPT)) {
                writesAtPrompt = backupSink.writes.length
            }
            return true
        })
        expect(await SaveLocalBackup()).toMatchObject({ status: 'saved' })
        expect(memoryPrompts()).toHaveLength(1)
        expect(memoryPrompts()[0]).toContain("2 assistant memory notes (1 this version can't read)")
        expect(writesAtPrompt).toBe(0)

        backupSink.writes.length = 0
        alertConfirmMock.mockReset()
        alertConfirmMock.mockImplementation(async (message: string) => !message.includes(MEMORY_PROMPT))
        expect(await SaveLocalBackup()).toEqual({ status: 'declined', cause: 'incomplete-data-declined' })
        expect(backupSink.writes).toEqual([])
    }, 120_000)

    test('reproducer: the memory prompt is asked after the assistants prompt', async () => {
        page({ utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1', name: 'Helper' }], utilityMemory: { v: 1, notes: [note('n1')] } })
        expect(await SaveLocalBackup()).toMatchObject({ status: 'saved' })
        const order = prompts().map((text) => text.includes(MEMORY_PROMPT) ? 'memory' : text.includes(ASSISTANT_MARKER) ? 'assistants' : 'other').filter((kind) => kind !== 'other')
        expect(order).toEqual(['assistants', 'memory'])
    }, 120_000)
})
