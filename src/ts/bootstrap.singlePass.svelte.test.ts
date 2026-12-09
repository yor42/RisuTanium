/**
 * The boot's repair pass on a store2 profile, through the real `loadData()`, the real dispatch over a profile the real
 * store2 writer built, the real `database.svelte`, the real `DBState` and the real write hook with a counting sink.
 * What this pins: a store2 boot repairs the raw decoded tree before the install, so the library goes through the
 * reactive proxy once (one root mark from the install's start to the end of the format check); the install is
 * content-equal to the order the boot used before (setDatabase, repairs on the live tree, setDatabase, checkCharOrder);
 * the boot-write mark of the shared tail is made on the fast path, before the first save; the repairs speak the saved
 * language; a lorebook question is asked once, on the live list, after the install; every purged character is queued
 * for inlay cleanup once. A mocked store and a mocked platform say nothing about a native page.
 *
 * Labels: (R) regression reproducer, fails on the boot that walks the library through the proxy a second time;
 * (G) compatibility guard, passes before and after (the oracle is the same run's own old order). This file imports no
 * module the single-pass change added at load time: `bootRepair.ts` is loaded by dynamic import inside the guards that
 * need it, so the reproducer runs against the code before the change.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import type { GuardedOperations } from 'src/ts/storage/store/contract'
import { buildSmall } from 'src/ts/storage/tests/store2/codecFixtures'
import { createClock, seedTree, testEnv } from 'src/ts/storage/tests/store2SaveKit'
import type { Database } from 'src/ts/storage/database.svelte'
import { languageKorean } from 'src/lang/ko'
import { COLD_TRANSFORM_HOOK_MS } from 'src/ts/tests/coldTransform.test-helpers'
import { warmBootstrap, expectBootstrapTransformed } from 'src/ts/tests/bootstrapWarmup.test-helpers'
import { registerRealDispatch } from 'src/ts/tests/realDispatchBoot.test-helpers'

type Entry = Record<string, unknown>

const platformState = vi.hoisted(() => ({ isTauri: false, isNodeServer: true }))

/** One ordered log of boot marks (`mark:<label>`), hook-sink marks (`sink:<label>`) and the alert calls the test watches. */
const trace = vi.hoisted(() => ({
    log: [] as string[],
    uuid: 0,
    uuidReset: false,
    /** Whether the hook sink had already seen the root install mark at each `alertError` call. */
    alertErrorAfterRoot: [] as { message: unknown, afterRoot: boolean }[],
    toasts: [] as string[],
    atMark: null as ((label: string) => void) | null,
    /** The current run's `DBState`. */
    state: null as { db: unknown } | null,
}))

const saveDbMock = vi.hoisted(() => vi.fn(async (): Promise<void> => { }))
const markBootWriteMock = vi.hoisted(() => vi.fn((): void => { }))
const queueInlayMock = vi.hoisted(() => vi.fn((_characters: readonly unknown[]): void => { }))

vi.mock('localforage', () => ({
    default: {
        createInstance: vi.fn(() => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => { }),
            removeItem: vi.fn(async () => { }),
            keys: vi.fn(async () => []),
            clear: vi.fn(async () => { }),
            dropInstance: vi.fn(async () => { }),
        })),
        dropInstance: vi.fn(async () => { }),
    },
}))

vi.mock(import('src/ts/platform'), () => ({
    get isTauri() { return platformState.isTauri },
    get isNodeServer() { return platformState.isNodeServer },
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

// A counter in place of random ids, so two runs over the same profile mint the same ids.
vi.mock('uuid', async (importOriginal) => ({
    ...(await importOriginal<typeof import('uuid')>()),
    v4: () => `id-${++trace.uuid}`,
}))

vi.mock(import('src/ts/process/memory/measureFlag'), async (importOriginal) => ({
    ...(await importOriginal()),
    MEASURE: true,
}))

vi.mock(import('src/ts/bootMarks'), async (importOriginal) => ({
    ...(await importOriginal()),
    bootMark: vi.fn((label: string) => {
        // The ids of a run start counting where its first install starts: the repair pass on a store2 boot, or the first
        // `setDatabase` of the boot that has no repair pass before it.
        if (!trace.uuidReset && (label === 'bootRepair-start' || label === 'setDatabase-start')) {
            trace.uuid = 0
            trace.uuidReset = true
        }
        trace.log.push(`mark:${label}`)
        trace.atMark?.(label)
    }),
}))

vi.mock(import('src/ts/util'), () => ({
    changeFullscreen: vi.fn(async () => { }),
    checkNullish: (v: unknown) => v === null || v === undefined,
    sleep: vi.fn(async () => { }),
    sleepForever: vi.fn(async () => { }),
    getKeypairStore: vi.fn(async () => null),
    saveKeypairStore: vi.fn(async () => { }),
    base64url: (b: Uint8Array) => Buffer.from(b).toString('base64url'),
    asBuffer: (v: Uint8Array) => Buffer.from(v),
}) as unknown as typeof import('src/ts/util'))

vi.mock(import('src/ts/reloadGuard'), () => ({
    markAppInitiatedReload: vi.fn(),
    isAppInitiatedReload: vi.fn(() => false),
}) as unknown as typeof import('src/ts/reloadGuard'))

vi.mock(import('src/ts/update'), () => ({
    checkRisuUpdate: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/update'))

vi.mock(import('src/ts/alert'), async (importOriginal) => ({
    ...(await importOriginal()),
    alertError: vi.fn((message: unknown) => {
        trace.alertErrorAfterRoot.push({ message, afterRoot: trace.log.includes('sink:root:db') })
    }),
    alertToast: vi.fn((message: string) => { trace.toasts.push(message) }),
    alertConfirm: vi.fn(async () => false),
    alertMd: vi.fn(),
    waitAlert: vi.fn(async () => { }),
}))

vi.mock(import('src/ts/plugins/plugins.svelte'), () => ({
    loadPlugins: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/plugins/plugins.svelte'))

vi.mock(import('src/ts/plugins/pluginBootAsk'), () => ({
    askAboutPluginsFromLastStart: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/plugins/pluginBootAsk'))

vi.mock(import('src/ts/characterCards'), () => ({
    characterURLImport: vi.fn(),
    handlePendingRealmLink: vi.fn(async () => { }),
    hubURL: 'https://realm.risuai.net',
}) as unknown as typeof import('src/ts/characterCards'))

vi.mock(import('src/ts/bootWindow'), async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, markBootWrite: markBootWriteMock.mockImplementation(actual.markBootWrite) }
})

vi.mock(import('src/ts/process/files/inlayCleanup'), async (importOriginal) => ({
    ...(await importOriginal()),
    queueInlayCleanupForCharacters: queueInlayMock,
}) as unknown as typeof import('src/ts/process/files/inlayCleanup'))

vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
    ...actual,
    // The factory's result outlives `vi.resetModules()`, so the default argument is the current run's state, not the
    // state of the graph the factory ran in.
    checkCharOrder: (db: Database = trace.state?.db as Database) => actual.checkCharOrder(db),
    saveDb: saveDbMock,
    forageStorage: {
        staleAccountProfile: false,
        Init: vi.fn(async () => { }),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => { }),
        keys: vi.fn(async (): Promise<string[]> => []),
        removeItem: vi.fn(async () => { }),
    },
    } as unknown as typeof import('src/ts/globalApi.svelte')
})

vi.mock(import('src/ts/gui/animation'), () => ({ updateAnimationSpeed: vi.fn() }) as unknown as typeof import('src/ts/gui/animation'))

vi.mock(import('src/ts/gui/colorscheme'), async (importOriginal) => ({
    ...(await importOriginal()),
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('src/ts/gui/colorscheme'))

vi.mock(import('src/ts/gui/colorschemeCore'), async (importOriginal) => ({
    ...(await importOriginal()),
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('src/ts/gui/colorschemeCore'))

vi.mock(import('src/ts/observer.svelte'), () => ({ startObserveDom: vi.fn() }) as unknown as typeof import('src/ts/observer.svelte'))

vi.mock(import('src/ts/gui/guisize'), () => ({ updateGuisize: vi.fn() }) as unknown as typeof import('src/ts/gui/guisize'))

vi.mock(import('src/ts/hotkey'), () => ({ initMobileGesture: vi.fn() }) as unknown as typeof import('src/ts/hotkey'))

vi.mock(import('src/ts/process/modules'), () => ({
    moduleUpdate: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/process/modules'))

vi.mock(import('src/ts/process/memory/characterPutBack'), () => ({
    startCharacterPutBack: vi.fn(),
}) as unknown as typeof import('src/ts/process/memory/characterPutBack'))

vi.mock(import('src/ts/media/avatarThumb'), () => ({ startAvatarThumbSweep: vi.fn(async () => { }) }) as unknown as typeof import('src/ts/media/avatarThumb'))

vi.mock(import('src/ts/model/modellist'), async (importOriginal) => ({
    ...(await importOriginal()),
    registerModelDynamic: vi.fn(),
}) as unknown as typeof import('src/ts/model/modellist'))

vi.mock('@tauri-apps/api/core', () => ({ convertFileSrc: vi.fn((p: string) => p) }))

vi.mock('@tauri-apps/api/path', () => ({
    appDataDir: vi.fn(async () => '/appdata'),
    join: vi.fn(async (...p: string[]) => p.join('/')),
}))

vi.mock('@tauri-apps/api/webviewWindow', () => ({
    getCurrentWebviewWindow: vi.fn(() => ({ maximize: vi.fn(async () => { }) })),
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    BaseDirectory: { AppData: 0 },
    exists: vi.fn(async () => false),
    mkdir: vi.fn(async () => { }),
    readFile: vi.fn(async () => { throw new Error('ENOENT (mock)') }),
    writeFile: vi.fn(async () => { }),
    readDir: vi.fn(async () => []),
    remove: vi.fn(async () => { }),
}))

const CLOCK = new Date('2026-12-09T00:00:00Z')

// The parser module starts an effect when it loads and reads `selIdState`; loaded first, the stores are whole by then.
beforeAll(async () => {
    await import('src/ts/parser/parser.svelte')
    await warmBootstrap()
}, COLD_TRANSFORM_HOOK_MS)
beforeEach(expectBootstrapTransformed)

beforeEach(() => {
    localStorage.clear()
    trace.log.length = 0
    trace.uuid = 0
    trace.uuidReset = false
    trace.alertErrorAfterRoot.length = 0
    trace.toasts.length = 0
    trace.atMark = null
    trace.state = null
    saveDbMock.mockClear()
    markBootWriteMock.mockClear()
    queueInlayMock.mockClear()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(CLOCK)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
    vi.stubGlobal('open', vi.fn())
    vi.spyOn(window.location, 'reload').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'log').mockImplementation(() => { })
    vi.resetModules()
})

afterEach(async () => {
    // Effects and background imports of this run settle while its modules are still the current ones; a late import after the module reset would load a second parser mid-stores.
    flushSync()
    await new Promise<void>((resolve) => setTimeout(resolve, 300))
    const { resetToastHostForTests } = await import('src/ts/toast/toastHost.svelte')
    resetToastHostForTests()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

function guardedOps(): GuardedOperations {
    const unused = async () => { throw new Error('not used') }
    return {
        probe: async () => ({ checkOnly: true, retire: true, pieces: false }),
        writeChecked: unused,
        removeChecked: unused,
        retireChecked: unused,
    }
}

//#region fixtures

/** The id of the trashed character in every fixture below. */
function trashedIdOf(db: Database): string {
    return (db.characters[1] as unknown as Entry).chaId as string
}

/**
 * A profile that needs every repair: sparse characters (missing defaults), an expired trashed character out of the
 * order, an out-of-range preset index with a root legacy key (so the preset the repair appends shows whether the
 * connections migration ran before it), a persona without an id and a selection that names none, a missing character
 * order, language `ko`.
 */
function everythingProfile(): Database {
    const db = buildSmall(3) as unknown as Entry
    const characters = db.characters as Entry[]
    characters[1].trashTime = 1
    db.characterOrder = (db.characterOrder as string[]).filter((id) => id !== characters[1].chaId)
    db.botPresets = [{ name: 'Kept', id: 'preset-kept', slot: 1 }]
    db.botPresetsId = 9
    db.proxyKey = 'sk-legacy'
    db.forceReplaceUrl = 'https://proxy.invalid/v1'
    db.personas = [{ name: 'Alone', personaPrompt: '', icon: '', note: '', largePortrait: false }]
    db.selectedPersona = 4
    delete db.characterOrder
    db.modules = []
    db.language = 'ko'
    db.formatversion = 4
    return db as unknown as Database
}

/** One cause only: a legacy proxy key. Presets and personas carry ids, the selection and the preset index are in range. */
function singleCauseProfile(): Database {
    const db = buildSmall(1) as unknown as Entry
    db.botPresets = [{ name: 'Kept', id: 'preset-kept', slot: 1 }]
    db.botPresetsId = 0
    db.proxyKey = 'sk-legacy'
    db.forceReplaceUrl = 'https://proxy.invalid/v1'
    db.modules = []
    return db as unknown as Database
}

/** The profile of `everythingProfile` with a module whose lorebook is not a list: the question the install pass defers. */
function pendingQuestionProfile(): Database {
    const db = everythingProfile() as unknown as Entry
    db.modules = [{ id: 'module-corrupt', name: 'Corrupt', description: 'd', trigger: [], regex: [], lorebook: 'not a list', assets: [] }]
    return db as unknown as Database
}

//#endregion

interface Booted {
    /** The decoded tree as the dispatch returned it, copied before any repair touched it. */
    decoded: Database
    /** `$state.snapshot` of the installed database at the end of the format check, as JSON. */
    atFormatCheckEnd: Entry | null
    stores: typeof import('src/ts/stores.svelte')
}

/** Seeds `db` with the real writer, registers the real dispatch over it, installs the counting hook and runs `loadData()`. */
async function bootProfile(db: Database, preloadOracle = false): Promise<Booted> {
    // The parser module starts an effect when it loads; loading it before the stores keeps the stores whole by then.
    await import('src/ts/parser/parser.svelte')
    if (preloadOracle) {
        // The oracle's modules load before the run's state exists, so none of them first loads inside a running boot.
        await import('src/ts/storage/bootRepair')
        await import('src/ts/storage/database.svelte')
        await import('src/ts/globalApi.svelte')
    }
    const store = createMemoryByteStore()
    store.guarded = guardedOps()
    const { injectAppStore } = await import('src/ts/storage/store/appStore')
    injectAppStore(store, 'node')
    const backend = createMemoryBackend()
    await seedTree(backend, db, testEnv(createClock(), 4242))
    await registerRealDispatch({ kind: 'node', backend, acknowledgeAlerts: true })
    const { getStore2Boot, registerStore2Boot } = await import('src/ts/storage/store2/bootActive')
    const dispatch = getStore2Boot()
    if (dispatch === null) {
        throw new Error('the dispatch was not registered')
    }
    let decoded: Database | null = null
    registerStore2Boot(async (env) => {
        const result = await dispatch(env)
        if (result.kind === 'store2') {
            decoded = JSON.parse(JSON.stringify(result.database)) as Database
        }
        return result
    })
    const stores = await import('src/ts/stores.svelte')
    trace.state = stores.DBState
    const { installDbWriteHook, describeDbWriteMark } = await import('src/ts/storage/dbWriteHook')
    installDbWriteHook(stores.DBState, {
        selectedChaId: () => undefined,
        onError: (error) => { trace.log.push(`hookError:${String(error)}`) },
        sink: (mark) => { trace.log.push(`sink:${describeDbWriteMark(mark)}`) },
    })
    const booted: Booted = { decoded: {} as Database, atFormatCheckEnd: null, stores }
    trace.atMark = (label) => {
        if (label === 'checkNewFormat-end') {
            booted.atFormatCheckEnd = JSON.parse(JSON.stringify($state.snapshot(stores.DBState.db))) as Entry
        }
    }
    const { loadData } = await import('src/ts/bootstrap')
    ;(stores.loadedStore as ReturnType<typeof writable<boolean>>).set(false)
    await loadData()
    if (decoded === null) {
        throw new Error('the boot did not come to a store2 profile')
    }
    booted.decoded = decoded
    return booted
}

/** The hook-sink marks between the first `from` mark and the next `to` mark of this run. */
function sinkMarksBetween(from: string, to: string): string[] {
    const start = trace.log.indexOf(`mark:${from}`)
    const end = trace.log.indexOf(`mark:${to}`, start + 1)
    expect(start, `mark ${from}`).toBeGreaterThanOrEqual(0)
    expect(end, `mark ${to}`).toBeGreaterThan(start)
    return trace.log.slice(start + 1, end).filter((entry) => entry.startsWith('sink:')).map((entry) => entry.slice('sink:'.length))
}

function markPresent(label: string): boolean {
    return trace.log.includes(`mark:${label}`)
}

describe('the store2 boot repair pass', () => {
    beforeAll(async () => {
        await vi.importActual('src/ts/storage/database.svelte')
    }, COLD_TRANSFORM_HOOK_MS)

    test('T5-1 (R) from the start of the install to the end of the format check the hook sink sees the one root mark', async () => {
        await bootProfile(everythingProfile())

        expect(sinkMarksBetween('setDatabase-start', 'checkNewFormat-end')).toEqual(['root:db'])
    })

    test('T5-2 (G) the installed database equals the one the old order (setDatabase, repairs, setDatabase, checkCharOrder) installs, and the live pass did not run', async () => {
        const booted = await bootProfile(everythingProfile(), true)
        expect(booted.atFormatCheckEnd).not.toBeNull()
        expect(markPresent('bootRepair-live')).toBe(false)

        const { repairBootDatabase } = await import('src/ts/storage/bootRepair')
        const { setDatabase, getDatabase } = await import('src/ts/storage/database.svelte')
        const { checkCharOrder } = await import('src/ts/globalApi.svelte')
        trace.uuid = 0
        setDatabase(JSON.parse(JSON.stringify(booted.decoded)) as Database)
        await repairBootDatabase(getDatabase(), { ask: true })
        setDatabase(getDatabase())
        checkCharOrder()
        // The state's effects run while this run's modules are still the current ones.
        flushSync()
        const oracle = JSON.parse(JSON.stringify($state.snapshot(booted.stores.DBState.db))) as Entry

        expect(booted.atFormatCheckEnd).toEqual(oracle)
        // The fixture's repairs happened: the appended preset got its migrated connection and an id, the persona an id.
        const presets = oracle.botPresets as Entry[]
        expect(presets.length).toBe(2)
        expect(typeof presets[1].proxyConnectionId).toBe('string')
        expect(typeof (oracle.personas as Entry[])[0].id).toBe('string')
    })

    test('T5-6 (G) a boot with one cause marks the boot write once, before the first save, on the fast path', async () => {
        await bootProfile(singleCauseProfile())

        expect(markPresent('bootRepair-live')).toBe(false)
        expect(markBootWriteMock).toHaveBeenCalledTimes(1)
        expect(saveDbMock).toHaveBeenCalled()
        expect(markBootWriteMock.mock.invocationCallOrder[0]).toBeLessThan(saveDbMock.mock.invocationCallOrder[0])
    })

    test('T5-L (G) the persona repair toast is in the saved language', async () => {
        await bootProfile(everythingProfile())

        expect(trace.toasts).toContain(languageKorean.personaSelectionMissingNotice)
    })

    test('T5-Q (G) a lorebook question is not asked before the install: it is asked once on the live list, and keeping the body leaves it as written', async () => {
        const booted = await bootProfile(pendingQuestionProfile())

        const { language } = await import('src/lang')
        const dialog = language.bootstrap.dataCorruptionDetected('Corrupt', 'string')
        const asked = trace.alertErrorAfterRoot.filter((call) => call.message === dialog)
        expect(markPresent('bootRepair-live')).toBe(true)
        expect(asked).toEqual([{ message: dialog, afterRoot: true }])
        const modules = booted.stores.DBState.db.modules as unknown as Entry[]
        expect(modules[0].lorebook).toBe('not a list')
    })

    describe('T5-8 (G) every purged character is queued for inlay cleanup exactly once', () => {
        const queuedIds = (): unknown[] => queueInlayMock.mock.calls.flatMap((call) => call[0]).map((c) => (c as Entry).chaId)

        test('on the fast path', async () => {
            const db = everythingProfile()
            await bootProfile(db)

            expect(markPresent('bootRepair-live')).toBe(false)
            expect(queuedIds()).toEqual([trashedIdOf(db)])
        })

        test('on the pending-question path', async () => {
            const db = pendingQuestionProfile()
            await bootProfile(db)

            expect(markPresent('bootRepair-live')).toBe(true)
            expect(queuedIds()).toEqual([trashedIdOf(db)])
        })
    })
})
