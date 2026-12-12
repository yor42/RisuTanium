// @vitest-environment node

/**
 * V3 `runLLMModel` over a request chunk that cannot load: the call rejects with the load error, the host raises no alert
 * (the plugin owns the failure), and the next call loads the chunk again and answers through `requestChatDataMain`.
 * The request layer, the database, the stores and the platform packages are mocked, so nothing here says anything about
 * a real provider request.
 */
import { describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import { createChunkLoader, type ChunkLoader } from 'src/ts/chunkLoader'

const h = vi.hoisted(() => ({
    alertError: vi.fn(),
    loader: null as unknown as ChunkLoader<{ requestChatDataMain: unknown }>,
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('dompurify', () => ({ default: { sanitize: (v: string) => v } }))
vi.mock('src/ts/plugins/apiV3/factory', () => ({ SandboxHost: class {} }))
vi.mock('src/ts/storage/database.svelte', () => ({
        getCurrentCharacter: vi.fn(),
        getDatabase: vi.fn(() => ({})),
        setDatabase: vi.fn(),
        setDatabaseLite: vi.fn(),
        presetTemplate: { name: 'test-preset' },
    }))
vi.mock('src/ts/plugins/pluginSafeClass', () => ({
        SafeDocument: class {}, SafeIdbFactory: class {},
        SafeLocalStorage: class { getItem = vi.fn(); setItem = vi.fn(); removeItem = vi.fn(); clear = vi.fn(); key = vi.fn(); keys = vi.fn() },
        SafeLocalPluginStorage: class {}, tagWhitelist: [],
    }))
vi.mock('src/ts/plugins/apiV3/transpiler', () => ({ pluginCodeTranspiler: vi.fn((code: string) => code) }))
vi.mock('src/ts/stores.svelte', () => ({
        DBState: { db: { plugins: [], pluginCustomStorage: {}, characters: [], characterOrder: [], modules: [], loadouts: [], botPresets: [] } },
        selectedCharID: writable(-1), hotReloading: writable(false),
        additionalChatMenu: [], additionalFloatingActionButtons: [], additionalHamburgerMenu: [], additionalSettingsMenu: [],
        bodyIntercepterStore: [], chatPanelStore: [],
    }))
vi.mock('src/ts/util', () => ({ sleep: vi.fn(async () => {}), selectSingleFile: vi.fn() }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertError: h.alertError, alertNormal: vi.fn(), alertPluginConfirm: vi.fn(async () => true) }))
vi.mock('src/ts/globalApi.svelte', () => ({
        checkCharOrder: vi.fn(),
        forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
        getFetchLogs: vi.fn(), fetchNative: vi.fn(), globalFetch: vi.fn(), readImage: vi.fn(), saveAsset: vi.fn(),
        toGetter: vi.fn((obj: unknown) => obj),
    }))
vi.mock('src/ts/gui/colorscheme', () => ({ changeColorScheme: vi.fn(), updateColorScheme: vi.fn(), updateTextThemeAndCSS: vi.fn() }))
vi.mock('src/ts/platform', () => ({ isNodeServer: false, isTauri: false }))
vi.mock('src/ts/process/mcp/pluginmcp', () => ({ registerMCPModule: vi.fn(), unregisterMCPModule: vi.fn() }))
vi.mock('src/ts/process/coldstorage.svelte', () => ({ setColdStorageItem: vi.fn(), readColdStorageItem: vi.fn() }))
vi.mock('src/ts/process/files/inlays', () => ({ getInlayAsset: vi.fn() }))
vi.mock('src/ts/translator/translator', () => ({ getLLMCache: vi.fn(), searchLLMCache: vi.fn() }))
vi.mock('src/ts/parser/parser.svelte', () => ({ hasher: vi.fn(async () => 'hash'), risuChatParser: vi.fn() }))
vi.mock('src/ts/model/types', () => ({ LLMFlags: {}, LLMFormat: {}, LLMProvider: {}, LLMTokenizer: {} }))
vi.mock('src/ts/process/index.svelte', () => ({ sendChat: vi.fn(async () => {}), doingChat: writable(false) }))
vi.mock('src/ts/process/scripts', () => ({ processScriptFull: vi.fn() }))
vi.mock('src/ts/model/modellist', () => ({ getModelInfo: vi.fn(() => ({ id: 'test-model' })) }))
vi.mock('src/ts/process/modules', () => ({ getModuleLorebooks: vi.fn() }))
vi.mock('src/ts/process/ttsHooks', () => ({
        registerTTSPreprocessor: vi.fn(), unregisterTTSPreprocessor: vi.fn(),
        registerTTSPostprocessor: vi.fn(), unregisterTTSPostprocessor: vi.fn(),
    }))

vi.mock('src/ts/process/sendChunk', () => ({
    loadSendModule: vi.fn(async () => ({ sendChat: vi.fn(async () => {}) })),
    peekSendModule: vi.fn(() => null),
    peekRequestModule: () => h.loader.peek(),
    loadRequestModule: (report?: (error: unknown) => void) => h.loader.load(report),
}))

describe('V3 runLLMModel over a request chunk that fails to load', () => {
    test('G the call rejects without a host alert, and the next call loads the chunk again', async () => {
        const request = vi.fn(async () => ({ type: 'success', result: 'ok' }))
        let attempts = 0
        const thunk = vi.fn(async () => {
            attempts++
            if (attempts === 1) throw new Error('chunk failed')
            return { requestChatDataMain: request }
        })
        h.loader = createChunkLoader(thunk)
        const v3 = await import('src/ts/plugins/apiV3/v3.svelte')
        const api = v3.makeRisuaiAPIV3({} as HTMLIFrameElement, { name: 'A', script: '' } as never)
        const options = { mode: 'model', messages: [{ role: 'user', content: 'hi' }] } as const

        await expect(api.runLLMModel({ ...options, messages: [...options.messages] })).rejects.toThrow('chunk failed')
        expect(h.alertError).not.toHaveBeenCalled()
        expect(request).not.toHaveBeenCalled()

        await expect(api.runLLMModel({ ...options, messages: [...options.messages] })).resolves.toEqual({ type: 'success', result: 'ok' })
        expect(thunk).toHaveBeenCalledTimes(2)
        expect(request).toHaveBeenCalledTimes(1)
        expect(h.alertError).not.toHaveBeenCalled()
    }, 120000)
})
