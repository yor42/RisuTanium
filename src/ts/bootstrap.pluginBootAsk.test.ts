/**
 * The question the real `bootstrap.ts` asks before it loads plugins when the last start died while V3 plugins were
 * loading (#1588). The harness is that of `bootstrap.vaultBootOrder.test.ts`; `loadPlugins` and `markBootWrite` are
 * recorders in the shared event list, the alert is the real `alert.ts` answered through the mocked `alertStore`, and
 * the record is planted in the injected store (kind `tauri`) under its key.
 * Regression reproducers: the select alert precedes `loadPlugins`, and "Turn off" is marked for the save before
 * `loadPlugins` runs. Guards that pass before and after: no ask for a record that names no enabled V3 plugin.
 */
import { describe, test, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { writable, get } from 'svelte/store'
import { createForageBackedStore, type ForageLike } from 'src/ts/storage/tests/forageBackedStore'
import { COLD_TRANSFORM_HOOK_MS } from 'src/ts/tests/coldTransform.test-helpers'
import { warmBootstrap, expectBootstrapTransformed } from 'src/ts/tests/bootstrapWarmup.test-helpers'
import { registerRealDispatch } from 'src/ts/tests/realDispatchBoot.test-helpers'

const MAIN_KEY = 'database/database.bin'
const RECORD_KEY = 'derived/plugin-boot/loading.json'

const platformState = vi.hoisted(() => ({ isTauri: false, isNodeServer: false }))
const runnerState = vi.hoisted(() => ({ isRunner: false }))

vi.mock('src/ts/process/utility/schedules/runnerPage', async (original) => ({
    ...(await original<typeof import('src/ts/process/utility/schedules/runnerPage')>()),
    isRunnerPage: () => runnerState.isRunner,
}))
vi.mock('src/ts/plugins/apiV3/runnerPluginConsent.svelte', () => ({
    loadRunnerPlugins: vi.fn(async () => { world.events.push('loadRunnerPlugins') }),
    runnerPluginHas: () => false,
    runnerPluginEdits: () => false,
}))

const dbState = vi.hoisted(() => ({
    current: {} as Record<string, unknown>,
    baseline: () => ({}) as Record<string, unknown>,
}))

const world = vi.hoisted(() => ({
    events: [] as string[],
    staleAccountProfile: false,
    items: new Map<string, Uint8Array>(),
    failingKeys: new Set<string>(),
    blockCache: new Map<string, unknown>(),
    readKeys: [] as string[],
    setItemKeys: [] as string[],
}))

const sleepForeverMock = vi.hoisted(() => vi.fn(async (): Promise<void> => { }))
const getDbBackupsMock = vi.hoisted(() => vi.fn(async (): Promise<number[]> => []))
const characterURLImportMock = vi.hoisted(() => vi.fn((): void => { }))
const setDatabaseMock = vi.hoisted(() => vi.fn((_data: Record<string, unknown>): void => { }))
const saveDbMock = vi.hoisted(() => vi.fn(async (): Promise<void> => { }))
const requestSaveNowMock = vi.hoisted(() => vi.fn((): void => { }))
const markBootWriteMock = vi.hoisted(() => vi.fn((): void => { }))

vi.mock('localforage', () => ({
    default: {
        createInstance: vi.fn(() => ({
            getItem: vi.fn(async (key: string) => world.blockCache.get(key) ?? null),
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

vi.mock(import('src/ts/util'), () => ({
    decryptBuffer: vi.fn(async (d: unknown) => d),
    encryptBuffer: vi.fn(async (d: unknown) => d),
    selectSingleFile: vi.fn(async () => null),
    changeFullscreen: vi.fn(async () => { }),
    checkNullish: (v: unknown) => v === null || v === undefined,
    sleep: vi.fn(async () => { }),
    sleepForever: sleepForeverMock,
    getKeypairStore: vi.fn(async () => null),
    saveKeypairStore: vi.fn(async () => { }),
    base64url: (b: Uint8Array) => Buffer.from(b).toString('base64url'),
    asBuffer: (v: Uint8Array) => Buffer.from(v),
}) as unknown as typeof import('src/ts/util'))

vi.mock(import('src/ts/reloadGuard'), () => ({
    markAppInitiatedReload: vi.fn(),
    isAppInitiatedReload: vi.fn(() => false),
}) as unknown as typeof import('src/ts/reloadGuard'))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => dbState.current),
    setDatabase: setDatabaseMock,
    prepareDatabase: vi.fn(),
    defaultSdDataFunc: vi.fn(() => ({})),
    presetTemplate: { name: 'test-preset' },
    presetFromWorkingSettings: vi.fn((_db: unknown, name: string, image: string) => ({ name, image })),
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/update'), () => ({
    checkRisuUpdate: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/update'))

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: {} as Record<string, unknown> },
    selIdState: { selId: -1 },
    LoadingStatusState: { text: '' },
    MobileGUI: writable(false),
    botMakerMode: writable(false),
    selectedCharID: writable(-1),
    loadedStore: writable(false),
    alertStore: writable({ type: 'none', msg: 'n' }),
}) as unknown as typeof import('src/ts/stores.svelte'))

vi.mock(import('src/ts/bootWindow'), async (importOriginal) => ({
    ...(await importOriginal()),
    markBootWrite: markBootWriteMock,
}))

vi.mock(import('src/ts/plugins/plugins.svelte'), () => ({
    loadPlugins: vi.fn(async () => { world.events.push('loadPlugins') }),
}) as unknown as typeof import('src/ts/plugins/plugins.svelte'))

vi.mock(import('src/ts/characterCards'), () => ({
    characterURLImport: characterURLImportMock,
    handlePendingRealmLink: vi.fn(async () => { }),
    hubURL: 'https://realm.risuai.net',
}) as unknown as typeof import('src/ts/characterCards'))

vi.mock(import('src/ts/gui/animation'), () => ({ updateAnimationSpeed: vi.fn() }) as unknown as typeof import('src/ts/gui/animation'))

vi.mock(import('src/ts/gui/colorscheme'), async (importOriginal) => ({
    ...(await importOriginal()),
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('src/ts/gui/colorscheme'))

// The pack safe-mode module reads the light colour module directly, so it needs the same stand-ins.
vi.mock(import('src/ts/gui/colorschemeCore'), async (importOriginal) => ({
    ...(await importOriginal()),
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('src/ts/gui/colorschemeCore'))

vi.mock(import('src/ts/observer.svelte'), () => ({ startObserveDom: vi.fn() }) as unknown as typeof import('src/ts/observer.svelte'))

vi.mock(import('src/ts/gui/guisize'), () => ({ updateGuisize: vi.fn() }) as unknown as typeof import('src/ts/gui/guisize'))

vi.mock(import('src/ts/characters'), () => ({ updateLorebooks: vi.fn((v: unknown) => v) }) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/hotkey'), () => ({ initMobileGesture: vi.fn() }) as unknown as typeof import('src/ts/hotkey'))

vi.mock(import('src/ts/process/modules'), () => ({ moduleUpdate: vi.fn(async () => { }) }) as unknown as typeof import('src/ts/process/modules'))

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

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    saveAsset: vi.fn(async () => ''),
    downloadFile: vi.fn(async () => { }),
    forageStorage: {
        get staleAccountProfile() { return world.staleAccountProfile },
        set staleAccountProfile(v: boolean) { world.staleAccountProfile = v },
        Init: vi.fn(async () => { world.events.push('init') }),
        getItem: vi.fn(async (key: string) => {
            world.readKeys.push(key)
            if (key === MAIN_KEY) {
                world.events.push('read-main')
            }
            if (world.failingKeys.has(key)) {
                throw 'getItem Error'
            }
            return world.items.get(key) ?? null
        }),
        setItem: vi.fn(async (key: string) => { world.setItemKeys.push(key) }),
        keys: vi.fn(async (): Promise<string[]> => []),
        removeItem: vi.fn(async () => { }),
    },
    saveDb: saveDbMock,
    requestSaveNow: requestSaveNowMock,
    getDbBackups: getDbBackupsMock,
    buildAssetKeepSet: vi.fn(async () => ({ uncleanable: new Set<string>(), complete: true })),
    getBasename: (p: string) => p.split('/').pop(),
    setUsingSw: vi.fn(),
    checkCharOrder: vi.fn(),
    getUncleanablesSync: vi.fn((): string[] => []),
    AppendableBuffer: class {
        chunks: Uint8Array[] = []
        append(chunk: Uint8Array) { this.chunks.push(chunk) }
        get buffer() { return new Uint8Array() }
    },
    requiresFullEncoderReload: { state: false },
    fetchNative: vi.fn(async () => new Response(null, { status: 404 })),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

const vaultOrder = vi.hoisted(() => ({
    gate: null as null | Promise<void>,
}))

vi.mock(import('src/ts/connections/vaultBoot'), () => ({
    vaultBoot: vi.fn(() => {
        world.events.push('vaultBoot')
        return { afterLoad: vi.fn(async () => { world.events.push('afterLoad') }) }
    }),
}) as unknown as typeof import('src/ts/connections/vaultBoot'))

vi.mock(import('src/ts/connections/keyVaultStore.svelte'), async (importOriginal) => ({
    ...(await importOriginal()),
    whenVaultReady: vi.fn(async () => {
        world.events.push('whenVaultReady')
        await vaultOrder.gate
        world.events.push('vaultReady')
    }),
}) as unknown as typeof import('src/ts/connections/keyVaultStore.svelte'))
const { encodeRisuSaveLegacy } = await import('src/ts/storage/risuSave')

type Json = Record<string, unknown>

function pluginEntry(name: string, extra: Json = {}): Json {
    return { name, script: `// ${name}`, arguments: {}, realArg: {}, customLink: [], argMeta: {}, version: '3.0', enabled: true, ...extra }
}

function baseDb(extra: Json = {}): Json {
    return {
        formatversion: 999,
        characters: [{ chaId: 'a', name: 'A', type: 'character', chats: [] }],
        modules: [],
        personas: [{ name: 'User', personaPrompt: '', icon: '', note: '', largePortrait: false, id: 'p0' }],
        selectedPersona: 0,
        characterOrder: [],
        mainPrompt: 'fixture-main-prompt',
        loreBookToken: 8000,
        hotkeys: [],
        botPresets: [],
        coldstorage: false,
        checkCorruption: false,
        botSettingAtStart: false,
        betaMobileGUI: false,
        didFirstSetup: true,
        heightMode: 'auto',
        ...extra,
    }
}
dbState.baseline = () => baseDb({ characters: [] })

function plant(names: string[]): void {
    world.items.set(RECORD_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, loading: names })))
}

async function freshLoadData() {
    const { injectAppStore } = await import('src/ts/storage/store/appStore')
    const { forageStorage } = await import('src/ts/globalApi.svelte')
    injectAppStore(createForageBackedStore(forageStorage as unknown as ForageLike), 'tauri')
    await registerRealDispatch({ kind: 'tauri', acknowledgeAlerts: true, convertWithoutAnswer: 'convert' })
    const { loadData } = await import('src/ts/bootstrap')
    const { alertStore, loadedStore } = await import('src/ts/stores.svelte') as unknown as {
        alertStore: ReturnType<typeof writable<{ type: string, msg: string, cancelAnswer?: string }>>
        loadedStore: ReturnType<typeof writable<boolean>>
    }
    loadedStore.set(false)
    alertStore.set({ type: 'none', msg: 'n' })
    return { loadData, alertStore }
}

/** Presses `answer` on every select alert once the prompt's answer guard has passed. */
function answerSelects(alertStore: Awaited<ReturnType<typeof freshLoadData>>['alertStore'], answer: string) {
    const shown: { msg: string, cancelAnswer?: string }[] = []
    const stop = alertStore.subscribe((value) => {
        if (value.type !== 'select') {
            return
        }
        shown.push({ msg: value.msg, cancelAnswer: value.cancelAnswer })
        world.events.push('select')
        setTimeout(() => alertStore.set({ type: 'none', msg: answer }), 500)
    })
    return { shown, stop }
}

async function boot(db: Json, answer: string) {
    armLegacy(db)
    const booted = await freshLoadData()
    const prompts = answerSelects(booted.alertStore, answer)
    await booted.loadData()
    prompts.stop()
    return prompts
}

function armLegacy(db: Json): void {
    world.items.set(MAIN_KEY, encodeRisuSaveLegacy(db))
}

function plugins(): Json[] {
    return dbState.current.plugins as Json[]
}

beforeAll(warmBootstrap, COLD_TRANSFORM_HOOK_MS)
afterEach(async () => {
    const { resetToastHostForTests } = await import('src/ts/toast/toastHost.svelte')
    resetToastHostForTests()
})

beforeEach(expectBootstrapTransformed)
beforeEach(() => {
    localStorage.clear()
    world.events.length = 0
    world.staleAccountProfile = false
    world.items.clear()
    world.failingKeys.clear()
    world.blockCache.clear()
    world.readKeys.length = 0
    world.setItemKeys.length = 0
    sleepForeverMock.mockReset().mockResolvedValue(undefined)
    platformState.isTauri = false
    platformState.isNodeServer = true
    dbState.current = baseDb({ characters: [] })
    getDbBackupsMock.mockReset().mockResolvedValue([])
    saveDbMock.mockClear()
    requestSaveNowMock.mockClear()
    markBootWriteMock.mockReset().mockImplementation(() => { world.events.push('markBootWrite') })
    characterURLImportMock.mockReset()
    setDatabaseMock.mockReset().mockImplementation((data: Record<string, unknown>) => {
        dbState.current = { ...dbState.baseline(), ...data }
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
    vi.stubGlobal('open', vi.fn())
    vi.spyOn(window.location, 'reload').mockImplementation(() => { })
    vi.resetModules()
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('the question after the app died while plugins were loading', () => {
    beforeAll(async () => {
        await vi.importActual('src/ts/storage/database.svelte')
    }, COLD_TRANSFORM_HOOK_MS)

    const twoPlugins = () => baseDb({ plugins: [pluginEntry('Crashy'), pluginEntry('Bystander')] })

    test('R-ask1: Turn off switches off only the named plugin and is marked for the save before plugins load', async () => {
        plant(['Crashy'])

        const prompts = await boot(twoPlugins(), '0')

        expect(world.events.indexOf('select')).toBeGreaterThan(-1)
        expect(world.events.indexOf('select')).toBeLessThan(world.events.indexOf('loadPlugins'))
        expect(prompts.shown).toHaveLength(1)
        expect(prompts.shown[0].msg).toContain('Crashy')
        expect(prompts.shown[0].cancelAnswer).toBe('1')
        expect(world.events.indexOf('markBootWrite')).toBeGreaterThan(world.events.indexOf('select'))
        expect(world.events.indexOf('markBootWrite')).toBeLessThan(world.events.indexOf('loadPlugins'))
        expect(plugins().find((p) => p.name === 'Crashy')?.enabled).toBe(false)
        expect(plugins().find((p) => p.name === 'Bystander')?.enabled).toBe(true)
    })

    test('R-ask2: Keep on changes nothing and plugins load afterwards', async () => {
        plant(['Crashy'])

        await boot(twoPlugins(), '1')

        expect(world.events.indexOf('select')).toBeGreaterThan(-1)
        expect(world.events.indexOf('select')).toBeLessThan(world.events.indexOf('loadPlugins'))
        expect(markBootWriteMock).not.toHaveBeenCalled()
        expect(plugins().every((p) => p.enabled === true)).toBe(true)
    })

    test('G-ask3: a record naming only disabled, removed, V2 or V2.1 plugins gives no question', async () => {
        plant(['Off', 'Gone', 'Old', 'Old21'])
        const db = baseDb({
            plugins: [
                pluginEntry('Off', { enabled: false }),
                pluginEntry('Old', { version: 2 }),
                pluginEntry('Old21', { version: '2.1' }),
            ],
        })

        const prompts = await boot(db, '0')

        expect(prompts.shown).toHaveLength(0)
        expect(world.events).toContain('loadPlugins')
        expect(markBootWriteMock).not.toHaveBeenCalled()
    })

    test('G-ask4: with no record there is no question', async () => {
        const prompts = await boot(twoPlugins(), '0')

        expect(prompts.shown).toHaveLength(0)
        expect(world.events).toContain('loadPlugins')
    })
})

describe('the plugins allowed on the server', () => {
    afterEach(() => { runnerState.isRunner = false })

    test.each([[true], [false]])('are read before the plugins load on the runner page only (runner page: %s)', async (isRunner) => {
        runnerState.isRunner = isRunner

        await boot(baseDb({ plugins: [] }), '')

        expect(world.events).toContain('loadPlugins')
        expect(world.events.includes('loadRunnerPlugins')).toBe(isRunner)
        if (isRunner) {
            expect(world.events.indexOf('loadRunnerPlugins')).toBeLessThan(world.events.indexOf('loadPlugins'))
        }
    })
})
