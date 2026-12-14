/**
 * The module preset boot apply in the real `bootstrap.ts` `loadData()`, on a page that is neither Tauri nor Android, so the
 * launch signal is 'launch' on the first boot of a page session. The profile is a legacy main file built by the real
 * `encodeRisuSaveLegacy` and converted by the real dispatch; the boot's other collaborators are mocked as in
 * `bootstrap.connectionsBootWrite.test.ts`.
 *
 * T8 (reproducer): a profile whose defaultDesktop names a preset turns on exactly that preset's modules, marks the boot
 * write after the last `setDatabase` and before `loadedStore` is true, and sets the page marker. On a tree without the boot
 * step the list stays as saved and nothing is marked.
 * T8r (guard, passes before and after): a read-only page applies nothing and sets no marker.
 * T8n: a list already equal to the preset writes nothing and keeps the same array object.
 * T8s: a second `loadData` in the same page session (the marker is present) keeps a hand change.
 */
import { describe, test, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { writable, get } from 'svelte/store'
import { BLOCK, composeSave, corruptBlockPayload } from 'src/ts/storage/tests/manualCleanupHarness'
import { createForageBackedStore, type ForageLike } from 'src/ts/storage/tests/forageBackedStore'
import { COLD_TRANSFORM_HOOK_MS } from 'src/ts/tests/coldTransform.test-helpers'
import { warmBootstrap, expectBootstrapTransformed } from 'src/ts/tests/bootstrapWarmup.test-helpers'
import { registerRealDispatch } from 'src/ts/tests/realDispatchBoot.test-helpers'

const MAIN_KEY = 'database/database.bin'

const platformState = vi.hoisted(() => ({ isTauri: false, isNodeServer: false, isMobile: false, readOnly: false }))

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
    get isMobile() { return platformState.isMobile },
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

vi.mock(import('src/ts/storage/pageStorageMode'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        getPageStorageMode: () => platformState.readOnly ? ({ kind: 'read-only', reason: 'backend-unavailable' }) as ReturnType<typeof actual.getPageStorageMode> : actual.getPageStorageMode(),
    }
})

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
    SafeModeStore: writable(false),
    alertStore: writable({ type: 'none', msg: 'n' }),
}) as unknown as typeof import('src/ts/stores.svelte'))

vi.mock(import('src/ts/bootWindow'), async (importOriginal) => ({
    ...(await importOriginal()),
    markBootWrite: markBootWriteMock,
}))

vi.mock(import('src/ts/plugins/plugins.svelte'), () => ({
    loadPlugins: vi.fn(async () => { }),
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

vi.mock(import('src/ts/observer.svelte'), () => ({ startObserveDom: vi.fn() }) as unknown as typeof import('src/ts/observer.svelte'))

vi.mock(import('src/ts/gui/colorschemeCore'), async (importOriginal) => ({
    ...(await importOriginal()),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('src/ts/gui/colorschemeCore'))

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

const { encodeRisuSaveLegacy, decodeRisuSave } = await import('src/ts/storage/risuSave')
const { RisuSaveEncoder } = await import('src/ts/storage/tests/risuSaveEncoder')

function baseDb(extra: Record<string, unknown> = {}): Record<string, unknown> {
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

/**
 * Imports a fresh `loadData` and the matching `stores.svelte` pair, after `vi.resetModules()`. The real dispatch is
 * registered, so the legacy main file is converted to a store2 profile as on a production page; the person agrees to
 * leave out the entries a lenient conversion names.
 */
async function freshLoadData() {
    // The boot reads through the page's byte store; here it is the storage-object model above.
    const { injectAppStore } = await import('src/ts/storage/store/appStore')
    const { forageStorage } = await import('src/ts/globalApi.svelte')
    injectAppStore(createForageBackedStore(forageStorage as unknown as ForageLike), 'tauri')
    const dispatch = await registerRealDispatch({ kind: 'tauri', acknowledgeAlerts: true, convertWithoutAnswer: 'convert' })
    const { loadData } = await import('src/ts/bootstrap')
    const { alertStore, loadedStore } = await import('src/ts/stores.svelte') as unknown as {
        alertStore: ReturnType<typeof writable<{ type: string, msg: string }>>
        loadedStore: ReturnType<typeof writable<boolean>>
    }
    loadedStore.set(false)
    alertStore.set({ type: 'none', msg: 'n' })
    return { loadData, alertStore, loadedStore, dispatch }
}

beforeAll(warmBootstrap, COLD_TRANSFORM_HOOK_MS)
// A toast the test posted must not outlive it: the host is a singleton whose timers outlast the test.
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
    markBootWriteMock.mockReset()
    characterURLImportMock.mockReset().mockImplementation(() => { world.events.push('characterURLImport') })
    setDatabaseMock.mockReset().mockImplementation((data: Record<string, unknown>) => {
        world.events.push('setDatabase')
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

function profile(extra: Record<string, unknown> = {}): Record<string, unknown> {
    const mod = (id: string) => ({ name: id.toUpperCase(), description: '', id, lorebook: [], regex: [] })
    return baseDb({
        modules: [mod('a'), mod('b'), mod('c')],
        enabledModules: ['a'],
        risutaniumModulePresets: { v: 1, presets: [{ name: 'Lean', modules: ['b'] }], defaultDesktop: 'Lean', defaultMobile: 'Lean' },
        ...extra,
    })
}

async function bootProfile(db: Record<string, unknown>) {
    world.items.set(MAIN_KEY, encodeRisuSaveLegacy(db))
    const booted = await freshLoadData()
    booted.loadedStore.subscribe((value) => { if (value) world.events.push('loadedStore') })
    markBootWriteMock.mockImplementation(() => { world.events.push('markBootWrite') })
    await booted.loadData()
    return booted
}

function installed(): Record<string, unknown> {
    return dbState.current
}

beforeEach(() => {
    platformState.isMobile = false
    platformState.readOnly = false
    sessionStorage.clear()
})

describe('loadData() and the module preset boot apply', () => {
    test('T8 (R) a launch turns on the default preset, marks the boot write after the last setDatabase and before loadedStore, and sets the marker', async () => {
        await bootProfile(profile())

        expect(installed().enabledModules).toEqual(['b'])
        expect(markBootWriteMock).toHaveBeenCalledTimes(1)
        expect(world.events.lastIndexOf('markBootWrite')).toBeGreaterThan(world.events.lastIndexOf('setDatabase'))
        expect(world.events.indexOf('markBootWrite')).toBeLessThan(world.events.indexOf('loadedStore'))
        expect(sessionStorage.getItem('risutanium-module-preset-launch')).toBe('1')
    })

    test('T8m the mobile flag picks defaultMobile', async () => {
        platformState.isMobile = true
        await bootProfile(profile({
            risutaniumModulePresets: {
                v: 1,
                presets: [{ name: 'Lean', modules: ['b'] }, { name: 'Wide', modules: ['a', 'c'] }],
                defaultMobile: 'Wide',
                defaultDesktop: 'Lean',
            },
        }))

        expect(installed().enabledModules).toEqual(['a', 'c'])
    })

    test('T8r (G, passes before and after) a read-only page applies nothing and sets no marker', async () => {
        platformState.readOnly = true
        await bootProfile(profile())

        expect(installed().enabledModules).toEqual(['a'])
        expect(markBootWriteMock).not.toHaveBeenCalled()
        expect(sessionStorage.getItem('risutanium-module-preset-launch')).toBeNull()
    })

    test('T8n a list already equal to the default writes nothing', async () => {
        await bootProfile(profile({ enabledModules: ['b'] }))

        expect(installed().enabledModules).toEqual(['b'])
        expect(markBootWriteMock).not.toHaveBeenCalled()
        expect(sessionStorage.getItem('risutanium-module-preset-launch')).toBe('1')
    })

    test('T8s a second loadData in the same page session keeps a hand change', async () => {
        await bootProfile(profile())
        expect(installed().enabledModules).toEqual(['b'])
        installed().enabledModules = ['a', 'c']
        markBootWriteMock.mockClear()

        vi.resetModules()
        world.events.length = 0
        const again = await freshLoadData()
        await again.loadData()

        // The second boot re-installs the saved profile (['a']); the marker keeps the default from replacing it.
        expect(installed().enabledModules).toEqual(['a'])
        expect(markBootWriteMock).not.toHaveBeenCalled()
    })

    test('no default writes nothing', async () => {
        await bootProfile(profile({ risutaniumModulePresets: { v: 1, presets: [{ name: 'Lean', modules: ['b'] }] } }))

        expect(installed().enabledModules).toEqual(['a'])
        expect(markBootWriteMock).not.toHaveBeenCalled()
    })

    test('an unreadable value writes nothing and is kept', async () => {
        const unreadable = { v: 2, presets: [], extra: true }
        await bootProfile(profile({ risutaniumModulePresets: unreadable }))

        expect(installed().enabledModules).toEqual(['a'])
        expect(installed().risutaniumModulePresets).toEqual(unreadable)
    })
})