/**
 * The boot wiring of the sign-in copy: `loadData()` on a writable Node page starts `copyNodeTokens` once, with the sweep,
 * after the boot save started, never awaited; the runner page does not. The copy itself is pinned by
 * mcpOAuthNode.svelte.test.ts. The harness follows the store2 boot tests: the real `loadData()` and dispatch over a profile
 * the real writer built. Mocks say nothing about a real Node server.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync } from 'svelte'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import type { GuardedOperations } from 'src/ts/storage/store/contract'
import { buildSmall } from 'src/ts/storage/tests/store2/codecFixtures'
import { createClock, seedTree, testEnv } from 'src/ts/storage/tests/store2SaveKit'
import type { Database } from 'src/ts/storage/database.svelte'
import { COLD_TRANSFORM_HOOK_MS } from 'src/ts/tests/coldTransform.test-helpers'
import { warmBootstrap, expectBootstrapTransformed } from 'src/ts/tests/bootstrapWarmup.test-helpers'
import { registerRealDispatch } from 'src/ts/tests/realDispatchBoot.test-helpers'

const world = vi.hoisted(() => ({ events: [] as string[], runner: false, hang: false }))
const copySpy = vi.hoisted(() => vi.fn())
const saveDbMock = vi.hoisted(() => vi.fn(async (): Promise<void> => { }))

vi.mock('src/ts/process/mcp/library/mcpOAuthStore', () => ({
    copyNodeTokens: (...args: unknown[]) => {
        world.events.push('copy')
        copySpy(...args)
        return world.hang ? new Promise<void>(() => { }) : Promise.resolve()
    },
    bearerFor: () => null,
}))
vi.mock(import('src/ts/process/utility/schedules/runnerPage'), async (importOriginal) => ({
    ...(await importOriginal()),
    isRunnerPage: () => world.runner,
}))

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
    isTauri: false,
    isNodeServer: true,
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

vi.mock(import('src/ts/update'), () => ({
    checkRisuUpdate: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/update'))

vi.mock(import('src/ts/alert'), async (importOriginal) => ({
    ...(await importOriginal()),
    alertError: vi.fn(),
    alertToast: vi.fn(),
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

vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({
    ...(await importOriginal()),
    saveDb: async () => {
        world.events.push('saveDb')
        await saveDbMock()
    },
    forageStorage: {
        staleAccountProfile: false,
        Init: vi.fn(async () => { }),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => { }),
        keys: vi.fn(async (): Promise<string[]> => []),
        removeItem: vi.fn(async () => { }),
    },
}) as unknown as typeof import('src/ts/globalApi.svelte'))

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

// The parser module starts an effect when it loads and reads `selIdState`; loaded first, the stores are whole by then.
beforeAll(async () => {
    await import('src/ts/parser/parser.svelte')
    await warmBootstrap()
}, COLD_TRANSFORM_HOOK_MS)
beforeEach(expectBootstrapTransformed)

beforeEach(() => {
    localStorage.clear()
    world.events.length = 0
    world.runner = false
    world.hang = false
    copySpy.mockClear()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
    vi.stubGlobal('open', vi.fn())
    vi.spyOn(window.location, 'reload').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'log').mockImplementation(() => { })
    vi.resetModules()
})

afterEach(async () => {
    flushSync()
    await new Promise<void>((resolve) => setTimeout(resolve, 300))
    const { resetToastHostForTests } = await import('src/ts/toast/toastHost.svelte')
    resetToastHostForTests()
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

async function boot(): Promise<void> {
    await import('src/ts/parser/parser.svelte')
    const store = createMemoryByteStore()
    store.guarded = guardedOps()
    const { injectAppStore } = await import('src/ts/storage/store/appStore')
    injectAppStore(store, 'node')
    const backend = createMemoryBackend()
    await seedTree(backend, { ...(buildSmall(1) as object), modules: [] } as unknown as Database, testEnv(createClock(), 4242))
    await registerRealDispatch({ kind: 'node', backend, acknowledgeAlerts: true })
    const stores = await import('src/ts/stores.svelte')
    const { loadData } = await import('src/ts/bootstrap')
    stores.loadedStore.set(false)
    await loadData()
    await new Promise((resolve) => setTimeout(resolve, 50))
}

describe('loadData(): the sign-in copy wiring', () => {
    test('a writable Node page copies once, with the sweep, after the boot save started', async () => {
        await boot()
        await vi.waitFor(() => expect(copySpy).toHaveBeenCalled())
        expect(copySpy.mock.calls).toEqual([[10_000, true]])
        expect(world.events.indexOf('saveDb')).toBeGreaterThanOrEqual(0)
        expect(world.events.indexOf('saveDb')).toBeLessThan(world.events.indexOf('copy'))
    })

    test('a copy that never settles does not hold the boot', async () => {
        world.hang = true
        await boot()
        await vi.waitFor(() => expect(copySpy).toHaveBeenCalledTimes(1))
    })

    test('the runner page does not copy', async () => {
        world.runner = true
        await boot()
        await new Promise((resolve) => setTimeout(resolve, 100))
        expect(copySpy).not.toHaveBeenCalled()
    })
})
