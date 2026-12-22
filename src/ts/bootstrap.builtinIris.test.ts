/**
 * loadData() runs the built-in Iris step once, on both boot branches (the first-run install and the already-installed
 * `checkNewFormat` branch), before `loadedStore` is set, inside a try so a throwing step cannot break the boot. An ordinary boot
 * with Iris off never changes the built-in's app-data switch. The mocked/real split mirrors bootstrap.folderGrants.test.ts; a
 * mocked file system is not evidence of native behavior.
 */
import { describe, test, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { COLD_TRANSFORM_HOOK_MS } from 'src/ts/tests/coldTransform.test-helpers'
import { warmBootstrap, expectBootstrapTransformed } from 'src/ts/tests/bootstrapWarmup.test-helpers'
import { registerRealDispatch } from 'src/ts/tests/realDispatchBoot.test-helpers'

const world = vi.hoisted(() => ({
    events: [] as string[],
    stepCalls: 0,
    loadedAtCall: [] as boolean[],
    stepThrows: false,
    inStep: false,
    readOnly: false,
    notices: [] as string[],
}))

const holder = await vi.hoisted(async () => {
    const { writable } = await import('svelte/store')
    const make = () => ({
        botMakerMode: writable(false),
        selectedCharID: writable(-1),
        loadedStore: writable(false),
        alertStore: writable({ type: 'none', msg: 'n' }),
        settingsOpen: writable(false),
        CustomGUISettingMenuStore: writable(false),
        PlaygroundStore: writable(0),
        OpenRealmStore: writable(false),
    })
    return { make, current: make() }
})
const stores = new Proxy({} as ReturnType<typeof holder.make>, {
    get: (_target, name: string) => holder.current[name as keyof typeof holder.current],
})

const moduleUpdateSpy = vi.hoisted(() => vi.fn(async () => { }))

vi.mock('localforage', () => ({
    default: {
        createInstance: vi.fn(() => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => { }),
            removeItem: vi.fn(async () => { }),
            keys: vi.fn(async () => []),
            dropInstance: vi.fn(async () => { }),
        })),
        dropInstance: vi.fn(async () => { }),
    },
}))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: true,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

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

const dbState = { current: {} as Record<string, unknown> }

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => dbState.current),
    setDatabase: vi.fn((data: Record<string, unknown>) => { dbState.current = data }),
    prepareDatabase: vi.fn(),
    defaultSdDataFunc: vi.fn(() => ({})),
    presetTemplate: { name: 'test-preset' },
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/update'), () => ({
    checkRisuUpdate: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/update'))

// `DBState.db` follows the database the boot loaded, so the step under test reads what `loadData` read.
vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { get db() { return dbState.current } },
    LoadingStatusState: { text: '' },
    MobileGUI: { subscribe: vi.fn() },
    get botMakerMode() { return stores.botMakerMode },
    get selectedCharID() { return stores.selectedCharID },
    get loadedStore() { return stores.loadedStore },
    get alertStore() { return stores.alertStore },
    get settingsOpen() { return stores.settingsOpen },
    get CustomGUISettingMenuStore() { return stores.CustomGUISettingMenuStore },
    get PlaygroundStore() { return stores.PlaygroundStore },
    get OpenRealmStore() { return stores.OpenRealmStore },
}) as unknown as typeof import('src/ts/stores.svelte'))

vi.mock(import('src/ts/plugins/plugins.svelte'), () => ({
    loadPlugins: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/plugins/plugins.svelte'))

vi.mock(import('src/ts/characterCards'), () => ({
    characterURLImport: vi.fn(),
    handlePendingRealmLink: vi.fn(async () => { }),
    hubURL: 'https://realm.risuai.net',
}) as unknown as typeof import('src/ts/characterCards'))

vi.mock(import('src/ts/desktopLaunch'), () => ({
    desktopLaunchImport: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/desktopLaunch'))

vi.mock(import('src/ts/android/openedFiles'), () => ({
    androidOpenedFilesImport: vi.fn(() => { }),
}) as unknown as typeof import('src/ts/android/openedFiles'))

vi.mock(import('src/ts/gui/animation'), () => ({
    updateAnimationSpeed: vi.fn(),
}) as unknown as typeof import('src/ts/gui/animation'))

vi.mock(import('src/ts/gui/colorscheme'), () => ({
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('src/ts/gui/colorscheme'))

vi.mock(import('src/ts/gui/colorschemeCore'), async (importOriginal) => ({
    ...(await importOriginal()),
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('src/ts/gui/colorschemeCore'))

vi.mock(import('src/ts/observer.svelte'), () => ({
    startObserveDom: vi.fn(),
}) as unknown as typeof import('src/ts/observer.svelte'))

vi.mock(import('src/ts/gui/guisize'), () => ({
    updateGuisize: vi.fn(),
}) as unknown as typeof import('src/ts/gui/guisize'))

vi.mock(import('src/ts/characters'), () => ({
    updateLorebooks: vi.fn((v: unknown) => v),
    changeCharGeneration: vi.fn(() => 0),
    supersedeChangeChar: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/characterPick'), () => ({
    changeCharOrAlert: vi.fn(async () => 'selected'),
}) as unknown as typeof import('src/ts/characterPick'))

vi.mock(import('src/ts/hotkey'), () => ({
    initMobileGesture: vi.fn(),
}) as unknown as typeof import('src/ts/hotkey'))

vi.mock(import('src/ts/process/modules'), () => ({
    moduleUpdate: moduleUpdateSpy,
}) as unknown as typeof import('src/ts/process/modules'))

vi.mock(import('src/ts/storage/store2/maintenance'), async (importOriginal) => ({
    ...await importOriginal(),
    startStore2Maintenance: vi.fn(),
}))

vi.mock(import('src/ts/media/avatarThumb'), () => ({
    startAvatarThumbSweep: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/media/avatarThumb'))

vi.mock(import('src/ts/model/modellist'), () => ({
    registerModelDynamic: vi.fn(),
}) as unknown as typeof import('src/ts/model/modellist'))

vi.mock(import('src/ts/process/utility/schedules/reminderTimer'), () => ({
    startReminders: () => Promise.resolve(),
}) as unknown as typeof import('src/ts/process/utility/schedules/reminderTimer'))

// The real step, wrapped so the test sees when it runs relative to `loadedStore`, and can make it throw.
vi.mock(import('src/ts/process/utility/assistants/builtinIrisReconcile'), async (importOriginal) => {
    const original = await importOriginal()
    return {
        ...original,
        builtinIrisAtBoot: () => {
            world.stepCalls += 1
            world.loadedAtCall.push(holder.current.loadedStore !== undefined && (() => { let value = false; holder.current.loadedStore.subscribe((v) => { value = v })(); return value })())
            world.events.push('iris-step')
            if (world.stepThrows) {
                throw new Error('iris step threw')
            }
            world.inStep = true
            try {
                original.builtinIrisAtBoot()
            } finally {
                world.inStep = false
            }
        },
    }
})

vi.mock(import('src/ts/alertPrompts'), async (importOriginal) => {
    const original = await importOriginal()
    return {
        ...original,
        queueNotice: (msg: string) => {
            world.notices.push(msg)
            original.queueNotice(msg)
        },
    }
})

vi.mock(import('src/ts/bootWindow'), async (importOriginal) => {
    const original = await importOriginal()
    return {
        ...original,
        markBootWrite: () => {
            world.events.push(world.inStep ? 'markBootWrite-in-step' : 'markBootWrite')
            original.markBootWrite()
        },
    }
})

vi.mock('@tauri-apps/api/core', () => ({
    convertFileSrc: vi.fn((p: string) => p),
}))

vi.mock('@tauri-apps/api/path', () => ({
    appDataDir: vi.fn(async () => '/appdata'),
    join: vi.fn(async (...p: string[]) => p.join('/')),
}))

vi.mock('@tauri-apps/api/webviewWindow', () => ({
    getCurrentWebviewWindow: vi.fn(() => ({
        maximize: vi.fn(async () => { }),
    })),
}))

const fsStore = new Map<string, Uint8Array>()

/** A path relative to AppData: the byte store addresses every key with a leading `./`. */
const bare = (path: string): string => path.replace(/^\.\//, '')

vi.mock('@tauri-apps/plugin-fs', () => ({
    BaseDirectory: { AppData: 0 },
    exists: vi.fn(async (path: string) => fsStore.has(bare(path))),
    mkdir: vi.fn(async () => { }),
    readFile: vi.fn(async (path: string) => {
        if (!fsStore.has(bare(path))) {
            throw new Error(`ENOENT (mock): ${path} (os error 2)`)
        }
        return fsStore.get(bare(path))!
    }),
    writeFile: vi.fn(async (path: string, data: Uint8Array) => { fsStore.set(bare(path), data) }),
    rename: vi.fn(async (from: string, to: string) => {
        const found = fsStore.get(bare(from))
        if (!found) {
            throw `no such file ${from} (os error 2)`
        }
        fsStore.set(bare(to), found)
        fsStore.delete(bare(from))
    }),
    readDir: vi.fn(async (path: string) => {
        if ((fsStore.get(bare(path))?.length ?? 0) > 0) {
            throw new Error(`Not a directory (mock): ${path} (os error 20)`)
        }
        return []
    }),
    remove: vi.fn(async (path: string) => { fsStore.delete(bare(path)) }),
}))

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    forageStorage: {
        staleAccountProfile: false,
        Init: vi.fn(async () => { }),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => { }),
        keys: vi.fn(async (): Promise<string[]> => []),
        removeItem: vi.fn(async () => { }),
    },
    saveDb: vi.fn(async () => { world.events.push('saveDb') }),
    getDbBackups: vi.fn(async (): Promise<number[]> => []),
    buildAssetKeepSet: vi.fn(async () => ({ uncleanable: new Set<string>(), complete: true })),
    getBasename: (p: string) => p.split('/').pop(),
    checkCharOrder: vi.fn(),
    getUncleanablesSync: vi.fn((): string[] => []),
    wasAssetWrittenThisPage: vi.fn(() => false),
    listAssetsWrittenThisPage: vi.fn((): string[] => []),
    AppendableBuffer: class {
        chunks: Uint8Array[] = []
        append(chunk: Uint8Array) { this.chunks.push(chunk) }
        get buffer() { return new Uint8Array() }
    },
    requiresFullEncoderReload: { state: false },
    fetchNative: vi.fn(async () => new Response(null, { status: 404 })),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

const { encodeRisuSaveLegacy } = await import('src/ts/storage/risuSave')

const BUILTIN_ID = '0f3c9a52-7d1e-4b8a-9c21-5e6f4a7b8c90'
const BUILTIN_PRESET = '6a2d4e81-3b5c-4f97-a0d8-1c2e3f4a5b6d'

function armTauriBoot(extra: Record<string, unknown> = {}) {
    fsStore.set('', new Uint8Array())
    fsStore.set('database', new Uint8Array())
    fsStore.set('assets', new Uint8Array())
    fsStore.set('database/database.bin', encodeRisuSaveLegacy({
        formatversion: 999,
        characters: [
            { chaId: 'c1', name: 'One', type: 'character', chats: [] },
            { chaId: 'c2', name: 'Two', type: 'character', chats: [] },
        ],
        modules: [],
        personas: [],
        characterOrder: [],
        mainPrompt: 'vector-sweep-fixture',
        loreBookToken: 8000,
        coldstorage: false,
        didFirstSetup: true,
        ...extra,
    }))
}

/** One boot over a legacy file holding `arm`: a writable page installs it (the install record branch), a read-only page reads it (the live `checkNewFormat` branch). */
async function bootOnce(arm: Record<string, unknown> = {}): Promise<void> {
    armTauriBoot(arm)
    await registerRealDispatch({ kind: 'tauri', injectBackend: !world.readOnly, acknowledgeAlerts: true })
    const { loadData } = await import('src/ts/bootstrap')
    await loadData()
}

beforeAll(warmBootstrap, COLD_TRANSFORM_HOOK_MS)
afterEach(async () => {
    const { resetToastHostForTests } = await import('src/ts/toast/toastHost.svelte')
    resetToastHostForTests()
})

beforeEach(expectBootstrapTransformed)
beforeEach(() => {
    holder.current = holder.make()
    localStorage.clear()
    fsStore.clear()
    dbState.current = {}
    world.events.length = 0
    world.stepCalls = 0
    world.loadedAtCall = []
    world.stepThrows = false
    world.readOnly = false
    world.notices = []
    moduleUpdateSpy.mockClear()
    vi.stubGlobal('open', vi.fn())
    vi.resetModules()
})

afterEach(() => {
    vi.unstubAllGlobals()
    window.history.replaceState({}, '', '/')
})

describe('E2-T8b: the built-in Iris step in loadData()', () => {
    test('the install branch runs it once, before loadedStore, and before the boot save', async () => {
        await bootOnce()

        expect(world.stepCalls).toBe(1)
        expect(world.loadedAtCall).toEqual([false])
        expect(world.events.indexOf('iris-step')).toBeLessThan(world.events.indexOf('saveDb'))
    })

    test('the read-only page branch (the live checkNewFormat pass, no install record) runs it once too, and it writes nothing there', async () => {
        world.readOnly = true

        await bootOnce()

        const { getPageStorageMode } = await import('src/ts/storage/pageStorageMode')
        expect(getPageStorageMode().kind).toBe('read-only')
        expect(world.stepCalls).toBe(1)
        expect(world.loadedAtCall).toEqual([false])
        expect(world.events.filter((event) => event === 'markBootWrite-in-step')).toEqual([])
    })

    test('a step that throws does not break the boot', async () => {
        world.stepThrows = true
        const errors = vi.spyOn(console, 'error').mockImplementation(() => { })

        await expect(bootOnce()).resolves.toBeUndefined()

        expect(errors).toHaveBeenCalledWith(expect.objectContaining({ message: 'iris step threw' }))
        expect(moduleUpdateSpy).toHaveBeenCalled()
        errors.mockRestore()
    })
})

describe('E2-T23: an ordinary boot never changes the built-in reads (compatibility guard: passes before and after)', () => {
    test('Iris absent, the built-in reads on: the reads stay on, nothing is seeded, no notice and no boot write from the step', async () => {
        const record = { v: 1, id: BUILTIN_ID, presetId: BUILTIN_PRESET, name: 'Iris', readsAppData: true }
        await bootOnce({ utilityAssistants: [record], taskPresets: [{ id: BUILTIN_PRESET, name: 'Iris', instructions: '', model: 'm' }] })

        const list = dbState.current.utilityAssistants as Array<Record<string, unknown>>
        expect(list).toHaveLength(1)
        expect(list[0].readsAppData).toBe(true)
        expect(world.notices.filter((text) => text.includes('Iris is now one of your assistants'))).toEqual([])
        expect(world.events.filter((event) => event === 'markBootWrite-in-step')).toEqual([])
    })
})
