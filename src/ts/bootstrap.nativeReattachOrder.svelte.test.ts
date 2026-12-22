/**
 * `loadData()` on Tauri finds a native import or restore copy a previous page left running right after the write-temp sweep
 * and before the boot dispatch, so the flag, the busy entry and the card stand before any boot screen, the store2 maintenance
 * step (whose asset sweep reads the job flag live) and the launch drains. A page that is not Tauri never asks. The
 * mocked/real split mirrors `bootstrap.vectorSweep.test.ts`; the native boot and the maintenance step are recorded, not run.
 * A mocked file system is not evidence of native behavior.
 */
import { describe, test, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { COLD_TRANSFORM_HOOK_MS } from 'src/ts/tests/coldTransform.test-helpers'
import { warmBootstrap, expectBootstrapTransformed } from 'src/ts/tests/bootstrapWarmup.test-helpers'
import { registerRealDispatch } from 'src/ts/tests/realDispatchBoot.test-helpers'

const world = vi.hoisted(() => ({
    events: [] as string[],
    hooks: [] as boolean[],
    interrupted: [] as { slots: string[], mode: string }[],
}))
const platformBox = vi.hoisted(() => ({ isTauri: true }))

// A `.svelte.test.ts` module is compiled by Svelte, which does not take a top-level await: the stores come from one hoisted
// promise whose value is taken in `beforeAll`.
const holderPromise = vi.hoisted(() => import('svelte/store').then(({ writable }) => {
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
}))
let holder: Awaited<typeof holderPromise>
const stores = new Proxy({} as ReturnType<Awaited<typeof holderPromise>['make']>, {
    get: (_target, name: string) => holder.current[name as keyof typeof holder.current],
})
let encodeRisuSaveLegacy: typeof import('src/ts/storage/risuSave').encodeRisuSaveLegacy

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
    get isTauri() { return platformBox.isTauri },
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
    moduleUpdate: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/process/modules'))

vi.mock(import('src/ts/storage/store2/maintenance'), async (importOriginal) => ({
    ...await importOriginal(),
    startStore2Maintenance: vi.fn(() => { world.events.push('maintenance'); return null }),
}))

// The two slot checks answer different decisions, so a swapped or dropped decision shows in the interrupted-restore check's arguments.
vi.mock(import('src/ts/drive/nativeImport'), async (importOriginal) => ({
    ...await importOriginal(),
    nativeImportAtBoot: vi.fn(async (deps?: { beforeFollow?: () => Promise<void> }) => {
        world.events.push('native-boot-start')
        world.hooks.push(deps?.beforeFollow !== undefined)
        await Promise.resolve()
        world.events.push('native-boot-end')
        return 'following' as const
    }),
}))

// The native .rtb restore boot check is recorded in the same sequence: it must finish after the import check, before the
// boot dispatch is entered and before maintenance.
vi.mock(import('src/ts/drive/nativeRtbRestore'), async (importOriginal) => ({
    ...await importOriginal(),
    nativeRtbRestoreAtBoot: vi.fn(async (deps?: { beforeFollow?: () => Promise<void> }) => {
        world.events.push('restore-boot-start')
        world.hooks.push(deps?.beforeFollow !== undefined)
        // A timer, not a microtask: a boot that does not await this check reaches maintenance before it ends.
        await new Promise<void>((resolve) => setTimeout(resolve, 20))
        world.events.push('restore-boot-end')
        return 'closed' as const
    }),
}))

// The write-temp sweep ends before either native check starts: the Rust sweep holds `assets/` from the native slots as they
// stand then.
vi.mock(import('src/ts/storage/tauriAtomicWrite'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        sweepAllWriteTemps: vi.fn(async () => {
            await actual.sweepAllWriteTemps()
            world.events.push('sweep-end')
        }),
    }
})

// The interrupted-restore check runs once, after the install, with the decisions the early checks returned in slot order.
vi.mock(import('src/ts/drive/restoreMarker'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        restoreInterruptedAtBoot: vi.fn(async (slots: readonly string[]) => {
            const { getPageStorageMode } = await import('src/ts/storage/pageStorageMode')
            world.events.push('interrupted-check')
            world.interrupted.push({ slots: [...slots], mode: getPageStorageMode().kind })
        }),
    }
})

// The rtb native boot runs over a seam whose command never answers: the page must not wait for it. The seam records whether
// loadedStore was already true when the command left; the table it reads is set per test through rtbBoot.
const rtbBoot = vi.hoisted(() => ({ on: false }))

vi.mock(import('src/ts/drive/rtbNative'), async (importOriginal) => {
    const actual = await importOriginal()
    const { get } = await import('svelte/store')
    return {
        ...actual,
        rtbNativeAtBoot: vi.fn(() => actual.rtbNativeAtBoot({
            platform: () => 'android',
            knob: () => null,
            table: { android: { plain: rtbBoot.on, sealed: false }, desktop: { plain: false, sealed: false } },
            invoke: (command: string) => {
                world.events.push(`rtb:${command}:loaded=${get(stores.loadedStore)}`)
                return new Promise<never>(() => { })
            },
        })),
    }
})

vi.mock(import('src/ts/android/launchTarget'), async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, startLaunchNavigation: vi.fn(() => { world.events.push('launch-navigation'); return actual.startLaunchNavigation() }) }
})

vi.mock(import('src/ts/media/avatarThumb'), () => ({
    startAvatarThumbSweep: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/media/avatarThumb'))

vi.mock(import('src/ts/model/modellist'), () => ({
    registerModelDynamic: vi.fn(),
}) as unknown as typeof import('src/ts/model/modellist'))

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
        mainPrompt: 'native-reattach-fixture',
        loreBookToken: 8000,
        coldstorage: false,
        didFirstSetup: true,
    }))
}

async function bootOnce(): Promise<void> {
    armTauriBoot()
    await registerRealDispatch({ kind: 'tauri', injectBackend: true, acknowledgeAlerts: true, onEnter: () => { world.events.push('dispatch-enter') } })
    const { loadData } = await import('src/ts/bootstrap')
    await loadData()
}

beforeAll(async () => {
    holder = await holderPromise
    ;({ encodeRisuSaveLegacy } = await import('src/ts/storage/risuSave'))
})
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
    world.hooks.length = 0
    world.interrupted.length = 0
    platformBox.isTauri = true
    rtbBoot.on = false
    vi.stubGlobal('open', vi.fn())
    vi.resetModules()
})

afterEach(() => {
    vi.unstubAllGlobals()
    window.history.replaceState({}, '', '/')
})

describe('loadData(): the native import reattach', () => {
    test('R1: a Tauri page finishes the native boot check before the maintenance step starts', async () => {
        await bootOnce()

        expect(world.events.filter((event) => event.startsWith('native-boot') || event === 'maintenance'))
            .toEqual(['native-boot-start', 'native-boot-end', 'maintenance'])
    })

    test('T23: the native .rtb restore boot check is awaited after the import check and before the maintenance step', async () => {
        await bootOnce()

        expect(world.events.filter((event) => event.startsWith('native-boot') || event.startsWith('restore-boot') || event === 'maintenance'))
            .toEqual(['native-boot-start', 'native-boot-end', 'restore-boot-start', 'restore-boot-end', 'maintenance'])
    })

    test('T11: a native rtb boot is issued before loadedStore is true and never held up by its answer', async () => {
        rtbBoot.on = true
        await bootOnce()

        const rtb = world.events.filter((event) => event.startsWith('rtb:'))
        expect(rtb).toEqual(['rtb:rtb_native_boot:loaded=false'])
        // The call never resolves; every step the page takes after it still ran, in order. The export-slot dispose
        // (`rtb_native_boot`) has no ordering contract with the restore and import status reads, so the native boot checks are
        // not part of this order.
        const order = world.events.filter((event) => event.startsWith('rtb:') || event === 'maintenance' || event === 'launch-navigation')
        expect(order[0]).toBe('rtb:rtb_native_boot:loaded=false')
        expect(order).toContain('maintenance')
        expect(order).toContain('launch-navigation')
        expect(world.events).toContain('native-boot-end')
    })

    test('T1: both native boot checks end after the write-temp sweep and before the boot dispatch is entered (regression reproducer)', async () => {
        await bootOnce()

        const early = world.events.filter((event) => event === 'sweep-end' || event.startsWith('native-boot') || event.startsWith('restore-boot') || event === 'dispatch-enter')
        expect(early).toEqual(['sweep-end', 'native-boot-start', 'native-boot-end', 'restore-boot-start', 'restore-boot-end', 'dispatch-enter'])
    })

    test('T2: each native boot check runs exactly once per load (compatibility guard)', async () => {
        await bootOnce()

        expect(world.events.filter((event) => event === 'native-boot-start')).toHaveLength(1)
        expect(world.events.filter((event) => event === 'restore-boot-start')).toHaveLength(1)
    })

    test('T2b: both native boot checks are handed the boot-screen language hook (regression reproducer)', async () => {
        await bootOnce()

        expect(world.hooks).toEqual([true, true])
    })

    test('T3: the interrupted-restore check runs once after the install, in a store2 page, with the early decisions in slot order (compatibility guard)', async () => {
        await bootOnce()

        expect(world.interrupted).toEqual([{ slots: ['following', 'closed'], mode: 'store2' }])
        expect(world.events.indexOf('interrupted-check')).toBeGreaterThan(world.events.indexOf('dispatch-enter'))
        expect(world.events.indexOf('interrupted-check')).toBeLessThan(world.events.indexOf('maintenance'))
    })

    test('T12: with every cell off and no knob the page makes no rtb native call at boot', async () => {
        rtbBoot.on = false
        await bootOnce()

        expect(world.events.filter((event) => event.startsWith('rtb:'))).toEqual([])
        expect(world.events).toContain('maintenance')
    })

    test('G1: a page that is not Tauri never asks the native side', async () => {
        platformBox.isTauri = false
        await bootOnce().catch(() => { })

        expect(world.events).not.toContain('native-boot-start')
        expect(world.events).not.toContain('restore-boot-start')
    })
})
