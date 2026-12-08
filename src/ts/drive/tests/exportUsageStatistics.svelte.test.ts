// @vitest-environment happy-dom

/**
 * A `.bin` export (full and partial) leaves out the page's usage statistics and price overrides: no usage key reaches the
 * database entry's `statics` (the old counters stay) and no `usagePriceOverrides` key is written. One prompt names the
 * usage data before the writer opens in both flows; declining writes nothing; a page without usage data gets no prompt and
 * an unchanged `statics`. The page's own values are never changed.
 *
 * `SaveLocalBackup` and `SavePartialLocalBackup` run for real on an Android page over the file-system and command
 * stand-ins `exportThemePacks.svelte.test.ts` uses. A mocked command is not evidence about the native backend. Titles:
 * `reproducer` fails when the leave-out is absent; `guard` passes before and after.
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
            return fakeFs.listing('assets').map((name) => {
                const key = `assets/${name}`
                return [key, fakeFs.files.get(key)?.length ?? 0]
            })
        }
        if (command === 'get_assets_batch') {
            const keys = (args as { keys: string[] }).keys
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

import type { BinLeaveOutEntry } from 'src/ts/drive/binLeaveOut'
import { SaveLocalBackup, SavePartialLocalBackup, type BackupExportOptions, type ExportOutcome } from 'src/ts/drive/backuplocal'
import { getDatabase } from 'src/ts/storage/database.svelte'
import { dbWriteLock } from 'src/ts/globalApi.svelte'
import { injectRestoreStore } from './restoreSupport'
import { createTauriFilesStore } from 'src/ts/storage/store/tauriFilesStore'
import { resetByteTransportForTests } from 'src/ts/storage/tauriByteTransport'
import { resetAssetBatchAvailabilityForTests } from 'src/ts/storage/tauriAssetBatch'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { decodeRisuSave } from 'src/ts/storage/risuSave'

//#region helpers

/** The keys `recordUsage` writes for one reported chat request (literal: the ledger test pins the same set). */
const USAGE_KEYS: Record<string, number> = {
    'u1|2026-06|chat|n|gpt-test': 3,
    'u1|2026-06|chat|i|gpt-test': 120,
    'u1|2026-06|chat|o|gpt-test': 45,
    'u1|ovf|n': 1,
}
/** The daily family as the record path writes it, with the overflow of that family (literal; the capture test pins the shape). */
const DAILY_KEYS: Record<string, number> = {
    'u2|2026-06-15|chat|n': 3,
    'u2|2026-06-15|chat|i': 120,
    'u2|2026-06-14|utility|n': 1,
    'u2|ovf|chat|n': 2,
}
const OVERRIDES = { 'gpt-test': { input: '2.5', output: '10' } }
const USAGE_PROMPT = 'usage statistics'

interface PageFields {
    statics?: Record<string, number>
    usagePriceOverrides?: unknown
    usageRetentionMonths?: number
    presetFieldLocks?: string[]
    doNotChangeFallbackModels?: boolean
    taskPresets?: unknown
    themePacks?: unknown
}

/** The page's database. */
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

const usagePrompts = (): string[] => alertConfirmMock.mock.calls.map((call) => String(call[0])).filter((text) => text.includes(USAGE_PROMPT))

const PRESET_LOCK_PROMPT = 'preset field locks'
const presetLockPrompts = (): string[] => alertConfirmMock.mock.calls.map((call) => String(call[0])).filter((text) => text.includes(PRESET_LOCK_PROMPT))

type Runner = (options?: BackupExportOptions) => Promise<ExportOutcome>

//#endregion

let dbWriteLockSpy: ReturnType<typeof vi.spyOn>
let fakeFs: Awaited<ReturnType<typeof kit.get>>['fakeFs']
let desktop: Awaited<ReturnType<typeof kit.get>>['desktop']

beforeEach(async () => {
    ;({ fakeFs, desktop } = await kit.get())
    platformBox.isTauri = true
    backupSink.writes.length = 0
    desktop.reset()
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

describe.each([
    ['SaveLocalBackup', SaveLocalBackup as Runner],
    ['SavePartialLocalBackup', SavePartialLocalBackup as Runner],
])('%s of a page that holds usage statistics', (_name, run) => {
    test('T11 reproducer: one prompt names the usage data before the writer opens, the file holds no usage key and no overrides, and the page keeps both', async () => {
        const db = page({ statics: { messages: 7, imports: 2, ...USAGE_KEYS }, usagePriceOverrides: OVERRIDES })
        let writesAtPrompt = -1
        alertConfirmMock.mockImplementation(async (message: string) => {
            if (message.includes(USAGE_PROMPT)) {
                writesAtPrompt = backupSink.writes.length
            }
            return true
        })

        const outcome = await run()

        expect(outcome).toMatchObject({ status: 'saved' })
        expect(usagePrompts()).toHaveLength(1)
        expect(writesAtPrompt).toBe(0)
        const written = await decodedDatabase()
        expect(written.statics).toEqual({ messages: 7, imports: 2 })
        expect(Object.hasOwn(written, 'usagePriceOverrides')).toBe(false)
        expect(JSON.stringify(written)).not.toContain('u1|')
        expect(db.statics).toEqual({ messages: 7, imports: 2, ...USAGE_KEYS })
        expect((db as unknown as { usagePriceOverrides: unknown }).usagePriceOverrides).toEqual(OVERRIDES)
    }, 120_000)

    test('C-BIN guard (passes before and after): the daily keys and the daily overflow are left out too, and the page keeps them', async () => {
        const db = page({ statics: { messages: 7, imports: 2, ...USAGE_KEYS, ...DAILY_KEYS } })

        const outcome = await run()

        expect(outcome).toMatchObject({ status: 'saved' })
        expect(usagePrompts()).toHaveLength(1)
        const written = await decodedDatabase()
        expect(written.statics).toEqual({ messages: 7, imports: 2 })
        expect(JSON.stringify(written)).not.toContain('u2|')
        expect(db.statics).toEqual({ messages: 7, imports: 2, ...USAGE_KEYS, ...DAILY_KEYS })
    }, 120_000)

    test('C-BIN guard (passes before and after): a profile holding only daily keys still gets the usage prompt, and declining writes nothing', async () => {
        const db = page({ statics: { messages: 7, imports: 2, ...DAILY_KEYS } })
        alertConfirmMock.mockImplementation(async (message: string) => !message.includes(USAGE_PROMPT))

        const outcome = await run()

        expect(usagePrompts()).toHaveLength(1)
        expect(outcome).toMatchObject({ status: 'declined' })
        expect(backupSink.writes).toHaveLength(0)
        expect(db.statics).toEqual({ messages: 7, imports: 2, ...DAILY_KEYS })
    }, 120_000)

    test('#149 reproducer: the fork-only preset field locks are never written, and the upstream flag is', async () => {
        const db = page({ presetFieldLocks: ['sampling'], doNotChangeFallbackModels: true })

        const outcome = await run()

        expect(outcome).toMatchObject({ status: 'saved' })
        const written = await decodedDatabase()
        expect(Object.hasOwn(written, 'presetFieldLocks')).toBe(false)
        expect(written.doNotChangeFallbackModels).toBe(true)
        expect(db.presetFieldLocks).toEqual(['sampling'])
    }, 120_000)

    test('L8 reproducer: with a fork-only lock on, the sheet names the groups, no per-kind prompt is asked, and the file holds no list', async () => {
        const db = page({ presetFieldLocks: ['sampling', 'reasoning'], doNotChangeFallbackModels: true })
        let summary: readonly BinLeaveOutEntry[] = []
        const askLeaveOut = vi.fn(async (given: readonly BinLeaveOutEntry[]) => {
            summary = given
            return true
        })

        const outcome = await run({ askLeaveOut })

        expect(outcome).toMatchObject({ status: 'saved' })
        expect(askLeaveOut).toHaveBeenCalledTimes(1)
        expect(summary).toEqual([{ kind: 'presetLocks', ids: ['sampling', 'reasoning'] }])
        expect(presetLockPrompts()).toEqual([])
        const written = await decodedDatabase()
        expect(Object.hasOwn(written, 'presetFieldLocks')).toBe(false)
        expect(written.doNotChangeFallbackModels).toBe(true)
        expect(db.presetFieldLocks).toEqual(['sampling', 'reasoning'])
    }, 120_000)

    test('L8 guard (passes before and after): the legacy flags alone, an empty list and a list that is not an array ask nothing', async () => {
        for (const fields of [{ doNotChangeFallbackModels: true }, { presetFieldLocks: [] }, { presetFieldLocks: 'sampling' as unknown as string[] }, { presetFieldLocks: [7] as unknown as string[] }]) {
            backupSink.writes.length = 0
            page(fields)
            const askLeaveOut = vi.fn(async () => true)

            const outcome = await run({ askLeaveOut })

            expect(outcome).toMatchObject({ status: 'saved' })
            expect(askLeaveOut).not.toHaveBeenCalled()
            expect(Object.hasOwn(await decodedDatabase(), 'presetFieldLocks')).toBe(false)
        }
        expect(presetLockPrompts()).toEqual([])
    }, 120_000)

    test('L8 reproducer: an unanswered sheet falls back to one prompt that names the groups, and declining writes nothing', async () => {
        page({ presetFieldLocks: ['sampling'] })
        alertConfirmMock.mockImplementation(async (message: string) => !message.includes(PRESET_LOCK_PROMPT))

        const outcome = await run({ askLeaveOut: async () => null })

        expect(presetLockPrompts()).toHaveLength(1)
        expect(presetLockPrompts()[0]).toContain('sampling')
        expect(outcome).toEqual({ status: 'declined', cause: 'incomplete-data-declined' })
        expect(backupSink.writes).toEqual([])
    }, 120_000)

    test('T11 reproducer: price overrides alone are named and left out too', async () => {
        const db = page({ statics: { messages: 7, imports: 2 }, usagePriceOverrides: OVERRIDES })

        const outcome = await run()

        expect(outcome).toMatchObject({ status: 'saved' })
        expect(usagePrompts()).toHaveLength(1)
        const written = await decodedDatabase()
        expect(Object.hasOwn(written, 'usagePriceOverrides')).toBe(false)
        expect(written.statics).toEqual({ messages: 7, imports: 2 })
        expect((db as unknown as { usagePriceOverrides: unknown }).usagePriceOverrides).toEqual(OVERRIDES)
    }, 120_000)

    test('T11 reproducer: declining the prompt ends the export as declined, with nothing written', async () => {
        page({ statics: { messages: 7, imports: 2, ...USAGE_KEYS } })
        alertConfirmMock.mockImplementation(async (message: string) => !message.includes(USAGE_PROMPT))

        const outcome = await run()

        expect(usagePrompts()).toHaveLength(1)
        expect(outcome).toEqual({ status: 'declined', cause: 'incomplete-data-declined' })
        expect(backupSink.writes).toEqual([])
        expect(alertErrorMock).not.toHaveBeenCalled()
    }, 120_000)

    test('T11b guard: a page without usage data gets no usage prompt and an unchanged statics', async () => {
        page({ statics: { messages: 7, imports: 2 } })

        const outcome = await run()

        expect(outcome).toMatchObject({ status: 'saved' })
        expect(usagePrompts()).toEqual([])
        const written = await decodedDatabase()
        expect(written.statics).toEqual({ messages: 7, imports: 2 })
        expect(Object.hasOwn(written, 'usagePriceOverrides')).toBe(false)
    }, 120_000)

    test('T-E1 reproducer: the retention period is a fork-only device preference, left out of the file silently, and the page keeps it', async () => {
        const db = page({ statics: { messages: 7, imports: 2 }, usageRetentionMonths: 6 })

        const outcome = await run()

        expect(outcome).toMatchObject({ status: 'saved' })
        expect(usagePrompts()).toEqual([])
        const written = await decodedDatabase()
        expect(Object.hasOwn(written, 'usageRetentionMonths')).toBe(false)
        expect((db as unknown as { usageRetentionMonths: unknown }).usageRetentionMonths).toBe(6)
    }, 120_000)

    test('T11 reproducer: the usage prompt comes after the task preset and theme pack prompts, and each prompt asks once', async () => {
        page({
            statics: { messages: 7, imports: 2, ...USAGE_KEYS },
            taskPresets: [{ id: 't', name: 'Summarize', instructions: 'x', model: 'm' }],
            themePacks: [{ v: 1, id: 'pack-1', name: 'Origin Navy', archive: 'assets/tp-one.risutheme' }],
        })

        const outcome = await run()

        expect(outcome).toMatchObject({ status: 'saved' })
        const order = alertConfirmMock.mock.calls.map((call) => String(call[0]))
        const preset = order.findIndex((text) => text.includes('task preset'))
        const pack = order.findIndex((text) => text.includes('theme pack'))
        const usage = order.findIndex((text) => text.includes(USAGE_PROMPT))
        expect(preset).toBeGreaterThanOrEqual(0)
        expect(pack).toBeGreaterThan(preset)
        expect(usage).toBeGreaterThan(pack)
        expect(usagePrompts()).toHaveLength(1)
    }, 120_000)
})
