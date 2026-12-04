// @vitest-environment happy-dom

/**
 * A `.bin` export leaves out the page's skill library: neither `utilityLibrary` nor `utilityLibraryLimits` reaches the
 * database entry, no `assets/sk-*` file is written, and no oversize prompt names a library file, on the sized and the store
 * listing. One leave-out entry (summary and per-kind prompt) names the records and the limits before the writer opens, and
 * the workspaces entry names the workspaces that carry a config.
 *
 * `SaveLocalBackup` runs for real on an Android page (the sized listing and the batch reader are the page's own, over an
 * `invoke` stand-in that follows the frame rules of the Rust command). A mocked command is not evidence about the native
 * backend. Titles: `reproducer` fails when the omission is absent; `guard` passes before and after.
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

const MIB = 1024 * 1024
const HEX_LIB = 'c3'.repeat(32)
const HEX_SECOND = '7e'.repeat(32)
const LIB_KEY = `assets/sk-${HEX_LIB}.risuskill`
const SECOND_KEY = `assets/sk-${HEX_SECOND}.risuskill`
const LIBRARY_PROMPT = 'skill library'
const WORKSPACE_PROMPT = 'utility workspace'
const OVERSIZE_PROMPT = /\bitems? (?:is|are|in this backup)\b/

/**
 * A stored record's shape with short strings: msgpackr under Node refuses a string of 64 or more characters, so a record
 * carrying a full hash or key would fail the encoder of the page's own database entry for a reason that is not under
 * test. The files the export lists are planted under the full keys.
 */
function record(id: string, name: string): Record<string, unknown> {
    return { v: 1, id, kind: 'skill', name, description: 'd', hash: 'h', bytes: 1, files: 1, importedAt: 1, source: { type: 'zip', name: 'a.zip' }, asset: 'assets/sk-one.risuskill' }
}

interface PageFields {
    utilityLibrary?: unknown
    utilityLibraryLimits?: unknown
    utilityWorkspaces?: unknown[]
}

function page(fields: PageFields): Database {
    const db = { characters: [], personas: [], characterOrder: [], botPresets: [], ...fields } as unknown as Database
    vi.mocked(getDatabase).mockImplementation(() => db)
    return db
}

function patterned(size: number, seed: number): Uint8Array {
    const out = new Uint8Array(size)
    for (let i = 0; i < size; i++) {
        out[i] = (i * 13 + seed) % 251
    }
    return out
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
const libraryPrompts = (): string[] => prompts().filter((text) => text.includes(LIBRARY_PROMPT))
const oversizePrompts = (): string[] => prompts().filter((text) => OVERSIZE_PROMPT.test(text))

async function summaryOf(fields: PageFields): Promise<readonly BinLeaveOutEntry[]> {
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

describe('T14 a .bin export carries no skill library field', () => {
    test('reproducer: the written database holds neither utilityLibrary nor utilityLibraryLimits, and the page keeps both', async () => {
        const db = page({ utilityLibrary: [record('s1', 'one')], utilityLibraryLimits: { fileBytes: 2048, future: 'kept' } })

        const outcome = await SaveLocalBackup()

        expect(outcome).toMatchObject({ status: 'saved' })
        const written = await decodedDatabase()
        expect(Object.hasOwn(written, 'utilityLibrary')).toBe(false)
        expect(Object.hasOwn(written, 'utilityLibraryLimits')).toBe(false)
        expect((db as unknown as PageFields).utilityLibrary).toHaveLength(1)
        expect((db as unknown as PageFields).utilityLibraryLimits).toEqual({ fileBytes: 2048, future: 'kept' })
    }, 120_000)

    test('reproducer: the limits field alone is also left out', async () => {
        page({ utilityLibraryLimits: { entries: 5 } })
        await SaveLocalBackup()
        expect(Object.hasOwn(await decodedDatabase(), 'utilityLibraryLimits')).toBe(false)
    }, 120_000)

    test('reproducer: a container that is not an array is left out as well', async () => {
        page({ utilityLibrary: { v: 9, items: [] } })
        await SaveLocalBackup()
        expect(Object.hasOwn(await decodedDatabase(), 'utilityLibrary')).toBe(false)
    }, 120_000)
})

describe('T15 a full export lists no skill library file', () => {
    test('reproducer: sized listing, a library key between two ordinary keys: only the ordinary assets are written, in order, with their own bytes', async () => {
        const first = patterned(600, 1)
        const last = patterned(650, 2)
        fakeFs.plant('assets/a-first.png', first)
        fakeFs.plant(LIB_KEY, patterned(777, 3))
        fakeFs.plant('assets/z-last.png', last)
        page({ utilityLibrary: [record('s1', 'one')] })

        const outcome = await SaveLocalBackup()

        expect(outcome).toMatchObject({ status: 'saved' })
        expect(bridge.calls.some((call) => call.command === 'list_assets_sized')).toBe(true)
        const written = new Map(exportedEntries().filter((entry) => entry.name !== 'database.risudat').map((entry) => [entry.name, entry.data]))
        expect([...written.keys()]).toEqual(['a-first.png', 'z-last.png'])
        expect(Buffer.compare(Buffer.from(written.get('a-first.png')!), Buffer.from(first))).toBe(0)
        expect(Buffer.compare(Buffer.from(written.get('z-last.png')!), Buffer.from(last))).toBe(0)
        expect(bridge.calls.filter((call) => call.command === 'get_assets_batch').flatMap((call) => call.keys)).toEqual(['assets/a-first.png', 'assets/z-last.png'])
        expect(fakeFs.files.has(LIB_KEY)).toBe(true)
    }, 120_000)

    test('reproducer: store listing (no sized command): no sk- entry is written and the store keeps the file', async () => {
        bridge.sizedAnswers = false
        fakeFs.plant('assets/a-first.png', patterned(600, 1))
        fakeFs.plant(LIB_KEY, patterned(777, 3))
        fakeFs.plant('assets/z-last.png', patterned(650, 2))
        page({ utilityLibrary: [record('s1', 'one')] })

        const outcome = await SaveLocalBackup()

        expect(outcome).toMatchObject({ status: 'saved' })
        const written = exportedEntries().filter((entry) => entry.name !== 'database.risudat').map((entry) => entry.name)
        expect(written).toEqual(['a-first.png', 'z-last.png'])
        expect(fakeFs.files.has(LIB_KEY)).toBe(true)
    }, 120_000)

    test('reproducer: an upper-case spelling of the library name is left out as well', async () => {
        const upper = `assets/SK-${HEX_LIB.toUpperCase()}.RISUSKILL`
        fakeFs.plant('assets/a-first.png', patterned(600, 1))
        fakeFs.plant(upper, patterned(500, 4))
        page({ utilityLibrary: [record('s1', 'one')] })

        await SaveLocalBackup()

        expect(exportedEntries().filter((entry) => entry.name !== 'database.risudat').map((entry) => entry.name)).toEqual(['a-first.png'])
    }, 120_000)

    test('reproducer: a library file listed over the upstream Node limit is named by no oversize prompt, an ordinary asset is', async () => {
        fakeFs.plant('assets/a-first.png', patterned(600, 1))
        fakeFs.plant(LIB_KEY, patterned(777, 3))
        fakeFs.plant('assets/z-big.bin', patterned(700, 4))
        bridge.listedSizes.set(LIB_KEY, 101 * MIB)
        bridge.listedSizes.set('assets/z-big.bin', 101 * MIB)
        page({ utilityLibrary: [record('s1', 'one')] })

        const outcome = await SaveLocalBackup()

        expect(outcome).toMatchObject({ status: 'saved' })
        expect(oversizePrompts()).toHaveLength(1)
        expect(oversizePrompts()[0]).toContain('assets/z-big.bin')
        for (const prompt of prompts()) {
            expect(prompt).not.toContain('sk-')
        }
    }, 120_000)

    test('reproducer: a library file at or over a lowered limit raises no oversize prompt', async () => {
        fakeFs.plant(LIB_KEY, patterned(2500, 3))
        page({ utilityLibrary: [record('s1', 'one')] })

        const outcome = await SaveLocalBackup({ limitBytes: 2000 })

        expect(outcome).toMatchObject({ status: 'saved' })
        expect(oversizePrompts()).toEqual([])
        expect(outcome.status === 'saved' && outcome.omitted.oversize.join('\n')).not.toContain('sk-')
    }, 120_000)

    test('guard: a name that only holds the stem inside a longer name is an ordinary asset and is written', async () => {
        fakeFs.plant(`assets/xsk-${HEX_LIB}.risuskill`, patterned(300, 5))
        page({})

        await SaveLocalBackup()

        expect(exportedEntries().filter((entry) => entry.name !== 'database.risudat').map((entry) => entry.name)).toEqual([`xsk-${HEX_LIB}.risuskill`])
    }, 120_000)
})

describe('T16 the skill library leave-out entry and prompt', () => {
    test('reproducer: records and limits give one skillLibrary entry, last, naming each record', async () => {
        const summary = await summaryOf({ utilityLibrary: [record('s1', 'writing-help'), record('s2', 'review')], utilityLibraryLimits: { entries: 5 } })
        expect(summary.filter((entry) => entry.kind === 'skillLibrary')).toEqual([{ kind: 'skillLibrary', count: 2, names: ['writing-help', 'review'], limits: true }])
        expect(summary[summary.length - 1]).toMatchObject({ kind: 'skillLibrary' })
    }, 120_000)

    test('reproducer: the limits field alone counts, with no record named', async () => {
        expect(await summaryOf({ utilityLibraryLimits: { fileBytes: 0 } })).toEqual([{ kind: 'skillLibrary', count: 0, names: [], limits: true }])
    }, 120_000)

    test('reproducer: an unreadable record alone counts and is labelled by its position', async () => {
        expect(await summaryOf({ utilityLibrary: [{ v: 9, future: true }] })).toEqual([{ kind: 'skillLibrary', count: 1, names: ['#1'], limits: false }])
        expect(await summaryOf({ utilityLibrary: [record('s1', 'one'), 5] })).toEqual([{ kind: 'skillLibrary', count: 2, names: ['one', '#2'], limits: false }])
    }, 120_000)

    test('reproducer: a container that is not an array counts once and is labelled by position', async () => {
        expect(await summaryOf({ utilityLibrary: { v: 9, items: [] } })).toEqual([{ kind: 'skillLibrary', count: 1, names: ['#1'], limits: false }])
    }, 120_000)

    test('guard: neither field, and an empty list, leave nothing to name', async () => {
        page({})
        let asked = 0
        await SaveLocalBackup({ askLeaveOut: async () => { asked++; return true } })
        page({ utilityLibrary: [] })
        await SaveLocalBackup({ askLeaveOut: async () => { asked++; return true } })
        await SaveLocalBackup()
        expect(asked).toBe(0)
        expect(libraryPrompts()).toEqual([])
    }, 120_000)

    test('M63 reproducer: an askLeaveOut that answers null falls back to the per-kind prompt, which names the entries', async () => {
        page({ utilityLibrary: [record('s1', 'writing-help')] })
        const outcome = await SaveLocalBackup({ askLeaveOut: async () => null })
        expect(outcome).toMatchObject({ status: 'saved' })
        expect(libraryPrompts()).toHaveLength(1)
        expect(libraryPrompts()[0]).toContain('writing-help')
        expect(libraryPrompts()[0]).toContain('1 skill library entry')
    }, 120_000)

    test('M63 reproducer: no askLeaveOut at all asks the per-kind prompt before the writer opens, and declining writes nothing', async () => {
        page({ utilityLibrary: [record('s1', 'writing-help')], utilityLibraryLimits: { entries: 5 } })
        let writesAtPrompt = -1
        alertConfirmMock.mockImplementation(async (message: string) => {
            if (message.includes(LIBRARY_PROMPT)) {
                writesAtPrompt = backupSink.writes.length
            }
            return true
        })
        expect(await SaveLocalBackup()).toMatchObject({ status: 'saved' })
        expect(libraryPrompts()).toHaveLength(1)
        expect(libraryPrompts()[0]).toContain('writing-help')
        expect(libraryPrompts()[0]).toContain('the limits you set for the skill library')
        expect(writesAtPrompt).toBe(0)

        backupSink.writes.length = 0
        alertConfirmMock.mockReset()
        alertConfirmMock.mockImplementation(async (message: string) => !message.includes(LIBRARY_PROMPT))
        expect(await SaveLocalBackup()).toEqual({ status: 'declined', cause: 'incomplete-data-declined' })
        expect(backupSink.writes).toEqual([])
    }, 120_000)

    test('reproducer: the limits-only variant names the limits and no entry', async () => {
        page({ utilityLibraryLimits: { entries: 5 } })
        await SaveLocalBackup()
        expect(libraryPrompts()).toHaveLength(1)
        expect(libraryPrompts()[0]).toContain('the limits you set for the skill library')
        expect(libraryPrompts()[0]).not.toContain('skill library entr')
    }, 120_000)
})

describe('E1 the workspaces leave-out names the workspaces that carry a config', () => {
    const plainWorkspace = { id: 'w1', name: 'Notes', createdAt: 1, files: [] }
    const configuredWorkspace = { id: 'w2', name: 'Drafts', createdAt: 1, files: [], config: { v: 1, presetId: 'p' } }

    test('reproducer: the summary entry lists the configured workspace by name, and a faulted config or record by position', async () => {
        const summary = await summaryOf({ utilityWorkspaces: [plainWorkspace, configuredWorkspace, { ...plainWorkspace, name: 'Odd', config: 5 }, null] })
        expect(summary.filter((entry) => entry.kind === 'workspaces')).toEqual([{ kind: 'workspaces', count: 4, names: ['Notes', 'Drafts', 'Odd', '#4'], configured: ['Drafts', 'Odd', '#4'] }])
    }, 120_000)

    test('guard: workspaces with no config keep the entry without a configured field', async () => {
        const summary = await summaryOf({ utilityWorkspaces: [plainWorkspace] })
        const entry = summary.find((candidate) => candidate.kind === 'workspaces')
        expect(entry).toEqual({ kind: 'workspaces', count: 1, names: ['Notes'] })
        expect(Object.hasOwn(entry!, 'configured')).toBe(false)
    }, 120_000)

    test('reproducer: the per-kind prompt names the configured workspaces, and a config-less profile gets the unchanged prompt', async () => {
        page({ utilityWorkspaces: [plainWorkspace, configuredWorkspace] })
        await SaveLocalBackup()
        const asked = prompts().filter((text) => text.includes(WORKSPACE_PROMPT))
        expect(asked).toHaveLength(1)
        expect(asked[0]).toContain(language.settingsShellDataLeaveOutWorkspacesConfigured(1, ['Drafts'], 0))

        alertConfirmMock.mockClear()
        page({ utilityWorkspaces: [plainWorkspace] })
        await SaveLocalBackup()
        const plainAsked = prompts().filter((text) => text.includes(WORKSPACE_PROMPT))
        expect(plainAsked).toEqual([language.backupWorkspacesConfirm(1, ['Notes'])])
    }, 120_000)
})
