/**
 * A real restore producer chained to the next app starts (`loadData()` on Tauri, #2595). The producer is the real
 * `copyRtbEntries` over a real `.rtb` (`writeRtbFile`, `planOfBytes`) whose first asset write never settles and whose run is
 * abandoned, which is the state a killed process leaves: the marker is set and no end ran. The page store of the copy is a
 * memory byte store; the marker goes through the real Tauri byte store over the mocked file system the boot reads. Each start is
 * a fresh module graph over the same files, with the real boot check and the real `nativeRtbRestoreAtBoot` over the fake of
 * the native `.rtb` commands (an empty slot). A model of Rust is not evidence about the native side.
 *
 * Labels: the row is a regression reproducer. It never imports the marker module, so on the pre-fix base it fails on the
 * assertion about the notice count (the base sets no marker), not on a missing export.
 */

import { describe, test, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { COLD_TRANSFORM_HOOK_MS } from 'src/ts/tests/coldTransform.test-helpers'
import { warmBootstrap, expectBootstrapTransformed } from 'src/ts/tests/bootstrapWarmup.test-helpers'
import { registerRealDispatch, stopAcknowledgingAlerts } from 'src/ts/tests/realDispatchBoot.test-helpers'

const KEY = 'derived/restore-interrupted/restore.flag'

const platformBox = vi.hoisted(() => ({ isTauri: true }))
const harness = vi.hoisted(() => import('./nativeRtbRestoreFake').then((module) => module.createNativeRtbRestoreFake(new Map<string, Uint8Array>())))
const nativeBox = vi.hoisted(() => ({ statusThrows: false }))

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
    startStore2Maintenance: vi.fn(() => null),
}))

// The import slot is empty: the import boot check is not under test here.
vi.mock(import('src/ts/drive/nativeImport'), async (importOriginal) => ({
    ...await importOriginal(),
    nativeImportAtBoot: vi.fn(async () => 'none' as const),
}) as unknown as typeof import('src/ts/drive/nativeImport'))

vi.mock(import('src/ts/android/launchTarget'), async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, startLaunchNavigation: vi.fn(async () => { }) }
})

vi.mock(import('src/ts/media/avatarThumb'), () => ({
    startAvatarThumbSweep: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/media/avatarThumb'))

vi.mock(import('src/ts/model/modellist'), () => ({
    registerModelDynamic: vi.fn(),
}) as unknown as typeof import('src/ts/model/modellist'))

// The restore commands go to the fake; every other command (telemetry and the like) answers nothing.
vi.mock('@tauri-apps/api/core', async () => {
    const made = await harness
    return {
        convertFileSrc: vi.fn((p: string) => p),
        invoke: async (command: string, args?: unknown) => {
            if (!made.handles(command)) {
                return undefined
            }
            if (nativeBox.statusThrows && command === 'native_rtb_restore_status') {
                throw 'internal: scratch'
            }
            return made.invoke(command, (args ?? {}) as Record<string, unknown>)
        },
    }
})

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
    saveDb: vi.fn(async () => { }),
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
    noteAndSettleAssetWrite: vi.fn(async () => { }),
    noteAssetWrittenThisPage: vi.fn(),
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
        mainPrompt: 'restore-marker-fixture',
        loreBookToken: 8000,
        coldstorage: false,
        didFirstSetup: true,
    }))
}

/**
 * One app start; returns the text of every normal alert the acknowledger dismissed. Every start gets a fresh page profile
 * (a fresh boot dispatch cannot continue the store2 data the previous start wrote) and keeps only the marker's key, which
 * is the one thing the restore marker carries from one process to the next.
 */
async function bootOnce(): Promise<string[]> {
    const kept = fsStore.get(KEY)
    fsStore.clear()
    if (kept !== undefined) {
        fsStore.set(KEY, kept)
    }
    // The previous start left the page loaded and may have left an alert on screen.
    holder.current = holder.make()
    armTauriBoot()
    const handle = await registerRealDispatch({ kind: 'tauri', injectBackend: true, acknowledgeAlerts: true })
    const { loadData } = await import('src/ts/bootstrap')
    await loadData()
    return handle.shownAlerts
}

const interrupted = async (alerts: readonly string[]): Promise<number> => {
    const { language } = await import('src/lang')
    return alerts.filter((text) => text === language.nativeImportReattachDone).length
}

const hasKey = (): boolean => fsStore.has(KEY)

beforeAll(async () => {
    holder = await holderPromise
    ;({ encodeRisuSaveLegacy } = await import('src/ts/storage/risuSave'))
})
beforeAll(warmBootstrap, COLD_TRANSFORM_HOOK_MS)

beforeEach(expectBootstrapTransformed)
beforeEach(async () => {
    holder.current = holder.make()
    localStorage.clear()
    fsStore.clear()
    dbState.current = {}
    platformBox.isTauri = true
    nativeBox.statusThrows = false
    ;(await harness).reset()
    vi.stubGlobal('open', vi.fn())
    vi.resetModules()
    // The follower's poll wait is a tick, never a real wait.
    const { overrideNativeRtbPollSleepForTests } = await import('src/ts/drive/nativeRtbRestore')
    overrideNativeRtbPollSleepForTests(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
})

afterEach(async () => {
    stopAcknowledgingAlerts()
    const { resetToastHostForTests } = await import('src/ts/toast/toastHost.svelte')
    resetToastHostForTests()
    vi.unstubAllGlobals()
    window.history.replaceState({}, '', '/')
})


vi.mock('src/ts/storage/tests/nodeServerFixture', () => ({ startNodeServer: vi.fn() }))
const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))

const HASH = `${'a1'.repeat(32)}.png`
const ASSET_BYTES = new TextEncoder().encode('a synthetic asset body')

/** The real `.rtb` copy over a plan whose first asset write never settles, abandoned once the marker is on disk. */
async function abandonedRtbCopy(): Promise<void> {
    const { rtbWorld } = await import('src/ts/storage/tests/store2/rtbFixtures')
    const { writeRtbFile } = await import('./rtb/rtbRestoreFixtures')
    const { MemoryByteStore, planOfBytes } = await import('./rtb/rtbInstallFixtures')
    const { copyRtbEntries } = await import('src/ts/drive/rtbRestoreCopy')
    const { beginBusy } = await import('src/ts/process/memory/busyActions')
    const built = await writeRtbFile({ world: await rtbWorld({ layout: 1 }), assets: { [HASH]: ASSET_BYTES } })
    const plan = await planOfBytes(built.bytes)
    const pageBytes = new MemoryByteStore()
    const realWrite = pageBytes.write.bind(pageBytes)
    let assetWriteStarted = false
    pageBytes.write = (async (...args: Parameters<typeof realWrite>) => {
        if (String(args[0]).startsWith('assets/')) {
            assetWriteStarted = true
            return new Promise<never>(() => { })
        }
        return realWrite(...args)
    }) as typeof pageBytes.write
    void copyRtbEntries(plan, { busy: beginBusy('backupLoad') }, {
        store: async () => pageBytes,
        createPipeline: async () => null,
        assetJobs: async () => false,
        nativeOffered: async () => false,
        error: () => { },
        wait: () => { },
    })
    await vi.waitFor(() => { expect(assetWriteStarted).toBe(true) }, { timeout: 5000 })
    expect(hasKey()).toBe(true)
}

describe('loadData() after a real restore producer', () => {
    test('RC1: a real .rtb copy abandoned in its first asset write shows the interrupted text at the next start once, then never', async () => {
        await abandonedRtbCopy()

        vi.resetModules()
        const first = await bootOnce()
        expect(await interrupted(first)).toBe(1)
        expect(hasKey()).toBe(false)

        vi.resetModules()
        const second = await bootOnce()
        expect(await interrupted(second)).toBe(0)
    })
})
