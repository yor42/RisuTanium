/**
 * `loadData()` (`src/ts/bootstrap.ts`) on a Node server page settles the Node schedule gate from the server's caps before the
 * store2 boot runs, so every reader that also requires store2 sees the settled answer; the runner page never settles it. The
 * store2 boot is replaced by a recorder that answers `stopped`, so the page goes no further. The mutants "settle after the
 * store2 boot" and "no runner-page check" turn these red.
 */
import { describe, test, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { COLD_TRANSFORM_HOOK_MS } from 'src/ts/tests/coldTransform.test-helpers'
import { warmBootstrap, expectBootstrapTransformed } from 'src/ts/tests/bootstrapWarmup.test-helpers'

import { writable } from 'svelte/store'

//#region hoisted mutable config, shared by every dynamically-imported module instance

const platformState = vi.hoisted(() => ({ isTauri: false, isNodeServer: false }))

const dbState = vi.hoisted(() => ({
    current: {} as Record<string, unknown>,
    baseline: () => ({}) as Record<string, unknown>,
}))

const setDatabaseMock = vi.hoisted(() => vi.fn((_data: Record<string, unknown>): void => { }))
const getDatabaseMock = vi.hoisted(() => vi.fn(() => ({}) as Record<string, unknown>))
const saveDbMock = vi.hoisted(() => vi.fn(async () => { }))
const sleepForeverMock = vi.hoisted(() => vi.fn(async () => { }))
const putBackMock = vi.hoisted(() => vi.fn())
const modulePutBackMock = vi.hoisted(() => vi.fn())

//#endregion

//#region module mocks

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

vi.mock(import('src/ts/util'), () => ({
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
    getDatabase: getDatabaseMock,
    setDatabase: setDatabaseMock,
    prepareDatabase: vi.fn(),
    defaultSdDataFunc: vi.fn(() => ({})),
    presetTemplate: { name: 'test-preset' },
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/update'), () => ({
    checkRisuUpdate: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/update'))

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { get db() { return dbState.current } },
    LoadingStatusState: { text: '' },
    MobileGUI: writable(false),
    botMakerMode: writable(false),
    selectedCharID: writable(-1),
    loadedStore: writable(false),
    alertStore: writable({ type: 'none', msg: 'n' }),
}) as unknown as typeof import('src/ts/stores.svelte'))

vi.mock(import('src/ts/plugins/plugins.svelte'), () => ({
    loadPlugins: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/plugins/plugins.svelte'))

vi.mock(import('src/ts/characterCards'), () => ({
    characterURLImport: vi.fn(),
    handlePendingRealmLink: vi.fn(async () => { }),
    hubURL: 'https://realm.risuai.net',
}) as unknown as typeof import('src/ts/characterCards'))

vi.mock(import('src/ts/gui/animation'), () => ({
    updateAnimationSpeed: vi.fn(),
}) as unknown as typeof import('src/ts/gui/animation'))

vi.mock(import('src/ts/gui/colorscheme'), () => ({
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('src/ts/gui/colorscheme'))

// The pack safe-mode module reads the light colour module directly, so it needs the same stand-ins.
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
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/hotkey'), () => ({
    initMobileGesture: vi.fn(),
}) as unknown as typeof import('src/ts/hotkey'))

vi.mock(import('src/ts/process/modules'), () => ({
    moduleUpdate: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/process/modules'))

vi.mock(import('src/ts/process/memory/characterPutBack'), () => ({
    startCharacterPutBack: putBackMock,
}) as unknown as typeof import('src/ts/process/memory/characterPutBack'))

vi.mock(import('src/ts/process/memory/modulePutBack'), () => ({
    startModulePutBack: modulePutBackMock,
}) as unknown as typeof import('src/ts/process/memory/modulePutBack'))

vi.mock(import('src/ts/process/coldstorage.svelte'), () => ({
    readColdStorageItem: vi.fn(async () => ({ status: 'missing' as const })),
}) as unknown as typeof import('src/ts/process/coldstorage.svelte'))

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

vi.mock('@tauri-apps/plugin-fs', () => ({
    BaseDirectory: { AppData: 0 },
    exists: vi.fn(async () => false),
    mkdir: vi.fn(async () => { }),
    readFile: vi.fn(async (path: string) => { throw new Error(`ENOENT (mock): ${path}`) }),
    writeFile: vi.fn(async () => { }),
    readDir: vi.fn(async () => []),
    remove: vi.fn(async () => { }),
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
    saveDb: saveDbMock,
    getDbBackups: vi.fn(async (): Promise<number[]> => []),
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

//#endregion


const nodeGlobal = globalThis as typeof globalThis & { __NODE__?: boolean }

/** Boots a Node page against caps `caps`; returns what the gate read at the moment the store2 boot ran. */
async function bootWith(caps: Record<string, unknown>): Promise<{ gateAtStore2Boot: boolean[], gateAfter: () => boolean, capsReads: () => number }> {
    platformState.isTauri = false
    const store: MemoryByteStore = createMemoryByteStore()
    const { injectAppStore } = await import('src/ts/storage/store/appStore')
    injectAppStore(store, 'node')
    let reads = 0
    const { setNodeCapsSourceForTests } = await import('src/ts/storage/nodeStorage')
    setNodeCapsSourceForTests({
        fetch: async () => { reads++; return new Response(JSON.stringify(caps), { status: 200 }) },
        authHeader: async () => 'token',
    })
    const gate = await import('src/ts/process/utility/schedules/nodeRunnerGate')
    gate.resetNodeRunnerGateForTests()
    const seen: boolean[] = []
    const { registerStore2Boot } = await import('src/ts/storage/store2/bootActive')
    registerStore2Boot(async () => {
        seen.push(gate.nodeRunnerGateOpen())
        return { kind: 'stopped' } as never
    })
    const { loadData } = await import('src/ts/bootstrap')
    await loadData()
    return { gateAtStore2Boot: seen, gateAfter: () => gate.nodeRunnerGateOpen(), capsReads: () => reads }
}

beforeAll(warmBootstrap, COLD_TRANSFORM_HOOK_MS)
beforeEach(expectBootstrapTransformed)
beforeEach(() => {
    localStorage.clear()
    platformState.isTauri = false
    platformState.isNodeServer = true
    nodeGlobal.__NODE__ = true
    window.location.hash = ''
    saveDbMock.mockReset().mockResolvedValue(undefined)
    sleepForeverMock.mockReset().mockResolvedValue(undefined)
    dbState.current = baseDb()
    setDatabaseMock.mockReset().mockImplementation((data: Record<string, unknown>) => {
        dbState.current = { ...dbState.baseline(), ...data }
    })
    getDatabaseMock.mockReset().mockImplementation(() => dbState.current)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
    vi.stubGlobal('open', vi.fn())
    vi.resetModules()
})

afterEach(async () => {
    delete nodeGlobal.__NODE__
    window.location.hash = ''
    const { resetAlertPromptsForTests } = await import('src/ts/alertPrompts')
    resetAlertPromptsForTests()
    vi.unstubAllGlobals()
})

function baseDb(): Record<string, unknown> {
    return { formatversion: 999, characters: [], modules: [], personas: [], characterOrder: [], mainPrompt: 'fixture-main-prompt', loreBookToken: 8000, hotkeys: [], botPresets: [], coldstorage: false, checkCorruption: false, botSettingAtStart: false, betaMobileGUI: false, didFirstSetup: false, heightMode: 'auto' }
}
dbState.baseline = baseDb

describe('T4-4d the Node schedule gate settles before the store2 boot', () => {
    test('a paired server: the gate is already open when the store2 boot runs', async () => {
        const run = await bootWith({ checkOnly: true, scheduleRunner: true })
        expect(run.gateAtStore2Boot).toEqual([true])
        expect(run.gateAfter()).toBe(true)
    })

    test('an unpaired server: the gate is closed at the store2 boot and stays closed', async () => {
        const run = await bootWith({ checkOnly: true, scheduleRunner: false })
        expect(run.gateAtStore2Boot).toEqual([false])
        expect(run.capsReads()).toBe(1)
    })

    test('the runner page never settles the attended gate, even when the caps say paired', async () => {
        window.location.hash = '#risu-runner'
        const run = await bootWith({ checkOnly: true, scheduleRunner: true })
        expect(run.gateAtStore2Boot).toEqual([false])
        expect(run.gateAfter()).toBe(false)
    })
})
