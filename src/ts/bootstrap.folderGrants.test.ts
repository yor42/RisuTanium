/**
 * loadData() registers the folder grants step of the assistant delete at app init (writable and read-only pages alike) and
 * starts the grants' launch work (the page reset and the boot reconcile) on a writable page only, once, never awaited and
 * inside a try of its own, so a throwing, rejecting or never-settling hook cannot hold or break the boot. The grants client
 * itself is pinned by the folderGrants suite; this file pins the wiring through the real boot. The mocked/real split mirrors
 * bootstrap.folderJournal.test.ts. A mocked file system is not evidence of native behavior.
 */
import { describe, test, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import { COLD_TRANSFORM_HOOK_MS } from 'src/ts/tests/coldTransform.test-helpers'
import { warmBootstrap, expectBootstrapTransformed } from 'src/ts/tests/bootstrapWarmup.test-helpers'
import { registerRealDispatch } from 'src/ts/tests/realDispatchBoot.test-helpers'

const world = vi.hoisted(() => ({
    events: [] as string[],
    readOnly: false,
    hook: 'ok' as 'ok' | 'throw-sync' | 'reject' | 'never',
    steps: [] as string[],
    memoryThrows: false,
    workspaceThrows: false,
    remindThrows: false,
    /** Clears the one delete-step registry the boot and the mocked modules share; null until the first boot imports it. */
    resetRegistry: null as (() => void) | null,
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

const hookSpy = vi.hoisted(() => vi.fn())
const registerSpy = vi.hoisted(() => vi.fn())
const remindSpy = vi.hoisted(() => vi.fn())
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

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: {} },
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

vi.mock(import('src/ts/process/mcp/folder/folderGrants'), async (importOriginal) => {
    const original = await importOriginal()
    const assistantSteps = await import('src/ts/process/utility/assistants/assistantDeleteSteps')
    return {
        ...original,
        registerFolderGrantsDeleteStep: (...args: Parameters<typeof original.registerFolderGrantsDeleteStep>) => {
            world.events.push('register')
            registerSpy(...args)
            const result = original.registerFolderGrantsDeleteStep(...args)
            // Read from the registry the mocked module itself registers into.
            world.steps = assistantSteps.assistantDeleteStepsInOrder().map((step) => `${step.key}:${step.order}`)
            return result
        },
        folderGrantsAtBoot: (...args: Parameters<typeof original.folderGrantsAtBoot>) => {
            world.events.push('grants-boot')
            hookSpy(...args)
            if (world.hook === 'throw-sync') {
                throw new Error('grants threw')
            }
            if (world.hook === 'reject') {
                return Promise.reject(new Error('grants rejected'))
            }
            if (world.hook === 'never') {
                return new Promise<void>(() => { })
            }
            return original.folderGrantsAtBoot(...args)
        },
    }
})

// The reminder start is pinned here as a call: the timer and the cleanup have their own suites.
vi.mock(import('src/ts/process/utility/schedules/reminderTimer'), () => ({
    startReminders: () => {
        world.events.push('reminders-boot')
        remindSpy()
        if (world.remindThrows) {
            throw new Error('reminders threw')
        }
        return Promise.resolve()
    },
}) as unknown as typeof import('src/ts/process/utility/schedules/reminderTimer'))

// Pins one registry instance for every importer (the boot, the mocked modules and the test), so a read after the boot sees what
// the boot registered; the module reset between tests does not clear a factory result, so the registry is emptied explicitly.
vi.mock(import('src/ts/process/utility/assistants/assistantDeleteSteps'), async (importOriginal) => {
    const original = await importOriginal()
    world.resetRegistry = original.resetAssistantDeleteSteps
    return original
})

vi.mock(import('src/ts/process/utility/nodeWorkspace/nodeWorkspace'), async (importOriginal) => {
    const original = await importOriginal()
    return {
        ...original,
        registerNodeWorkspaceDeleteStep: (...args: Parameters<typeof original.registerNodeWorkspaceDeleteStep>) => {
            if (world.workspaceThrows) {
                throw new Error('workspace registration threw')
            }
            return original.registerNodeWorkspaceDeleteStep(...args)
        },
    }
})

vi.mock(import('src/ts/process/utility/assistants/memoryLifecycle'), async (importOriginal) => {
    const original = await importOriginal()
    return {
        ...original,
        registerAssistantMemoryDeleteStep: (...args: Parameters<typeof original.registerAssistantMemoryDeleteStep>) => {
            if (world.memoryThrows) {
                throw new Error('memory registration threw')
            }
            return original.registerAssistantMemoryDeleteStep(...args)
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

function armTauriBoot() {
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
    }))
}

async function bootOnce(): Promise<void> {
    armTauriBoot()
    await registerRealDispatch({ kind: 'tauri', injectBackend: !world.readOnly, acknowledgeAlerts: true })
    const { loadData } = await import('src/ts/bootstrap')
    await loadData()
}

beforeAll(warmBootstrap, COLD_TRANSFORM_HOOK_MS)
afterEach(async () => {
    const { resetToastHostForTests } = await import('src/ts/toast/toastHost.svelte')
    resetToastHostForTests()
})
// The boot starts work it never awaits (dynamic imports whose mocked modules lack exports, so they log an error some
// milliseconds after the last test body returned). Left alone, that console write is still in flight when the worker
// tears down and vitest reports an EnvironmentTeardownError after all tests passed. The last test drains it here.
afterAll(async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => { })
    await new Promise((resolve) => setTimeout(resolve, 300))
    errors.mockRestore()
})

beforeEach(expectBootstrapTransformed)
beforeEach(() => {
    holder.current = holder.make()
    localStorage.clear()
    fsStore.clear()
    dbState.current = {}
    world.events.length = 0
    world.readOnly = false
    hookSpy.mockReset()
    registerSpy.mockReset()
    remindSpy.mockReset()
    world.remindThrows = false
    world.steps = []
    world.memoryThrows = false
    world.workspaceThrows = false
    world.resetRegistry?.()
    moduleUpdateSpy.mockClear()
    world.hook = 'ok'
    vi.stubGlobal('open', vi.fn())
    vi.resetModules()
})

afterEach(() => {
    vi.unstubAllGlobals()
    window.history.replaceState({}, '', '/')
})

describe('loadData(): the folder grants wiring', () => {
    test('B1 (a) a writable page registers the delete step first and starts the launch work once, after the boot save started', async () => {
        await bootOnce()

        expect(registerSpy).toHaveBeenCalledTimes(1)
        expect(hookSpy).toHaveBeenCalledTimes(1)
        expect(world.events.indexOf('register')).toBeGreaterThanOrEqual(0)
        expect(world.events.indexOf('register')).toBeLessThan(world.events.indexOf('saveDb'))
        expect(world.events.indexOf('saveDb')).toBeLessThan(world.events.indexOf('grants-boot'))
    })

    test('B1 (b) a read-only page registers the step but does not start the launch work', async () => {
        world.readOnly = true

        await bootOnce()

        const { getPageStorageMode } = await import('src/ts/storage/pageStorageMode')
        expect(getPageStorageMode().kind).toBe('read-only')
        expect(registerSpy).toHaveBeenCalled()
        expect(hookSpy).not.toHaveBeenCalled()
    })

    test('B1 (c) a hook that throws synchronously does not break the boot', async () => {
        world.hook = 'throw-sync'
        const errors = vi.spyOn(console, 'error').mockImplementation(() => { })

        await expect(bootOnce()).resolves.toBeUndefined()

        expect(hookSpy).toHaveBeenCalledTimes(1)
        expect(errors).toHaveBeenCalledWith(expect.objectContaining({ message: 'grants threw' }))
        expect(moduleUpdateSpy).toHaveBeenCalled()
        errors.mockRestore()
    })

    test('B1 (d) a hook that rejects does not break the boot', async () => {
        world.hook = 'reject'
        // The hook's own rejection is the only one the boot may leave unhandled (the real hook never rejects).
        const unhandled: unknown[] = []
        const record = (reason: unknown) => { unhandled.push(reason) }
        process.on('unhandledRejection', record)

        await expect(bootOnce()).resolves.toBeUndefined()
        await new Promise((resolve) => setTimeout(resolve, 20))

        process.off('unhandledRejection', record)
        expect(hookSpy).toHaveBeenCalledTimes(1)
        expect(moduleUpdateSpy).toHaveBeenCalled()
        expect(unhandled).toEqual([expect.objectContaining({ message: 'grants rejected' })])
    })

    test('B1 (e) a hook that never settles does not hold the boot (never awaited)', async () => {
        world.hook = 'never'

        await expect(bootOnce()).resolves.toBeUndefined()

        expect(hookSpy).toHaveBeenCalledTimes(1)
    })

    test.each([
        ['a writable page', false],
        ['a read-only page', true],
    ])('T-A5 (a) %s: the registry read after the boot holds the workspace, grants and memory steps in order', async (_label, readOnly) => {
        world.readOnly = readOnly

        await bootOnce()

        // Imported after the boot, in the module epoch the boot itself used.
        const { assistantDeleteStepsInOrder } = await import('src/ts/process/utility/assistants/assistantDeleteSteps')
        expect(assistantDeleteStepsInOrder().map((step) => `${step.key}:${step.order}`)).toEqual(['workspace:50', 'grants:100', 'memory:200'])
    })

    test('T-A5 (b) a throwing memory registration does not break the boot and leaves the grants step registered', async () => {
        world.memoryThrows = true
        const errors = vi.spyOn(console, 'error').mockImplementation(() => { })

        await expect(bootOnce()).resolves.toBeUndefined()

        const { assistantDeleteStepsInOrder } = await import('src/ts/process/utility/assistants/assistantDeleteSteps')
        expect(assistantDeleteStepsInOrder().map((step) => `${step.key}:${step.order}`)).toEqual(['workspace:50', 'grants:100'])
        expect(errors).toHaveBeenCalledWith(expect.objectContaining({ message: 'memory registration threw' }))
        expect(moduleUpdateSpy).toHaveBeenCalled()
        errors.mockRestore()
    })

    test('B1 (f) the registry the grants registration sees holds the workspace step at 50 and the grants step at 100', async () => {
        await bootOnce()

        expect(world.steps).toEqual(['workspace:50', 'grants:100'])
    })

    test('T-BOOT a throwing workspace registration does not break the boot and leaves the grants and memory steps registered', async () => {
        world.workspaceThrows = true
        const errors = vi.spyOn(console, 'error').mockImplementation(() => { })

        await expect(bootOnce()).resolves.toBeUndefined()

        const { assistantDeleteStepsInOrder } = await import('src/ts/process/utility/assistants/assistantDeleteSteps')
        expect(assistantDeleteStepsInOrder().map((step) => `${step.key}:${step.order}`)).toEqual(['grants:100', 'memory:200'])
        expect(errors).toHaveBeenCalledWith(expect.objectContaining({ message: 'workspace registration threw' }))
        errors.mockRestore()
    })
})

describe('loadData(): the reminder start', () => {
    test('a writable page starts the reminders once, after the boot save started', async () => {
        await bootOnce()

        expect(remindSpy).toHaveBeenCalledTimes(1)
        expect(world.events.indexOf('saveDb')).toBeLessThan(world.events.indexOf('reminders-boot'))
    })

    test('a read-only page does not start them', async () => {
        world.readOnly = true

        await bootOnce()

        expect(remindSpy).not.toHaveBeenCalled()
    })

    test('a start that throws does not break the boot', async () => {
        world.remindThrows = true
        const errors = vi.spyOn(console, 'error').mockImplementation(() => { })

        await expect(bootOnce()).resolves.toBeUndefined()

        expect(errors).toHaveBeenCalledWith(expect.objectContaining({ message: 'reminders threw' }))
        expect(moduleUpdateSpy).toHaveBeenCalled()
        errors.mockRestore()
    })
})
