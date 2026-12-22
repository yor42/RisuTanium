// @vitest-environment jsdom

/**
 * An Iris send to a plugin provider on the real request path: the sheet's send reaches the provider registered through the real
 * `addProvider`, once, with the tool-free system prompt first and the question last, and its reply (plain or streamed) becomes
 * the Iris line.
 *
 * Drives the real `irisSession`, `getIrisSystemPrompt`, `requestChatDataMain`, `modellist` and `v3.svelte`; the sandbox host, the
 * network, the platform/IO packages, the tool list and the conversation storage are mocked, so nothing here says anything about
 * a native backend. The provider is a `vi.fn`. The module-mock set comes from `pluginProviderRuns.svelte.test.ts`.
 *
 * Labels: R = regression reproducer (fails on the base, where the sheet refuses a plugin model before any request).
 */
import { beforeAll, beforeEach, afterEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'
import '../../polyfill'

//#region module mocks

const spies = vi.hoisted(() => ({
    globalFetch: vi.fn(async (_url: string, _opts?: unknown) => ({ ok: true, data: {} })),
    fetchNative: vi.fn(async (_url: string, _opts?: unknown) => new Response('', { status: 500 })),
    alertError: vi.fn(),
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../storage/characterSaveMarks', () => ({ markCharacterForSave: vi.fn() }))

vi.mock('../../stores.svelte', () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: -1 }, irisStore: { open: true, view: 'sheet' },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
        additionalChatMenu: [], additionalFloatingActionButtons: [], additionalHamburgerMenu: [], additionalSettingsMenu: [],
        bodyIntercepterStore: [], chatPanelStore: [],
    }
})

vi.mock('../../alert', () => ({
    alertError: spies.alertError, alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(),
}))

vi.mock('../../globalApi.svelte', () => ({
    fetchNative: spies.fetchNative,
    globalFetch: spies.globalFetch,
    addFetchLog: vi.fn(), textifyReadableStream: vi.fn(), checkCharOrder: vi.fn(), getFetchLogs: vi.fn(() => []),
    readImage: vi.fn(), aiWatermarkingLawApplies: vi.fn(() => false), getFileSrc: vi.fn(async () => ''),
    forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
    AppendableBuffer: class {}, LocalWriter: class {}, VirtualWriter: class {}, downloadFile: vi.fn(), saveAsset: vi.fn(async () => ''),
}))

vi.mock('../../tokenizer', () => ({
    ChatTokenizer: class { constructor(_a: number, _b: string) {} async tokenizeChat() { return 1 } },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)), tokenizeNum: vi.fn(async () => [] as number[]),
}))

vi.mock('../../characters', () => ({ createBlankChar: vi.fn(() => ({ name: '', chaId: '' })), getCharImage: vi.fn() }))
vi.mock('../../process/command', () => ({ processMultiCommand: vi.fn(async () => {}) }))
vi.mock('../../process/files/inlays', () => ({
    getInlayAsset: vi.fn(), getInlayAssetBlob: vi.fn(async () => undefined), writeInlayImage: vi.fn(async () => 'x'), supportsInlayImage: vi.fn(() => false),
}))
vi.mock('../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../../process/tts', () => ({ sayTTS: vi.fn() }))

vi.mock('../../plugins/plugins.svelte', async () => {
    const { language: lang } = await import('../../../lang')
    return {
        allowedDbKeys: [],
        customProviderStore: writable([] as string[]),
        handlePluginInstallViaPlugin: vi.fn(),
        getV2PluginAPIs: () => ({
            safeLocalStorage: {
                getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn(), clear: vi.fn(), key: vi.fn(), keys: vi.fn(),
            },
            addRisuReplacer: vi.fn(), removeRisuReplacer: vi.fn(),
            addRisuChatListener: vi.fn(), removeRisuChatListener: vi.fn(),
            addRisuScriptHandler: vi.fn(), removeRisuScriptHandler: vi.fn(),
        }),
        pluginV2: {
            editdisplay: new Set(), editoutput: new Set(), editprocess: new Set(), editinput: new Set(), chatOutput: new Set(),
            replacerbeforeRequest: new Set(), replacerafterRequest: new Set(), providers: new Map(), providerOptions: new Map(),
        },
        pluginProcess: vi.fn(async () => ({ success: false, content: lang.pluginProviderNotFound })),
    }
})

vi.mock('../../plugins/apiV3/factory', () => ({ SandboxHost: class { constructor(_api: unknown) {} run() {} terminate() {} } }))

vi.mock('../../plugins/pluginSafeClass', () => ({ SafeLocalPluginStorage: class {}, tagWhitelist: [] }))
vi.mock('../../gui/colorscheme', () => ({ changeColorScheme: vi.fn(), updateColorScheme: vi.fn(), updateTextThemeAndCSS: vi.fn() }))
vi.mock('../../process/mcp/pluginmcp', () => ({ registeredCustomPluginMCPs: new Map(), registerMCPModule: vi.fn(), unregisterMCPModule: vi.fn() }))
vi.mock('../../process/coldstorage.svelte', () => ({ setColdStorageItem: vi.fn(), readColdStorageItem: vi.fn() }))
vi.mock('../../process/ttsHooks', () => ({
    registerTTSPreprocessor: vi.fn(), unregisterTTSPreprocessor: vi.fn(), registerTTSPostprocessor: vi.fn(), unregisterTTSPostprocessor: vi.fn(),
}))

vi.mock('../../process/mcp/mcp', () => ({ getTools: vi.fn(async () => [] as unknown[]), callTool: vi.fn() }))
vi.mock('../../process/mcp/irisclient', () => ({ irisToolList: vi.fn(async () => [] as unknown[]), IRIS_URL: 'iris://test' }))
vi.mock('../../process/transformers', () => ({ runTransformers: vi.fn(), runImageEmbedding: vi.fn() }))
vi.mock('../../process/moduleRefList', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../process/moduleRefList')>()), hasModuleStubs: vi.fn(() => false) }))
vi.mock('../../process/moduleEnsure', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../process/moduleEnsure')>()), ensureCurrentModulesOrAlert: vi.fn(async () => true) }))

vi.mock('../../util', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../util')>()),
    sleep: async () => {},
}))

vi.mock('../../process/request/anthropic', () => ({ requestClaude: vi.fn() }))
vi.mock('../../process/request/google', () => ({ requestGoogleCloudVertex: vi.fn() }))

vi.mock('../../storage/database.svelte', async () => {
    const stores = await import('../../stores.svelte')
    const state = stores.DBState as unknown as { db: Record<string, unknown> }
    return {
        appVer: '0.0.0', presetTemplate: {}, changeToPreset: vi.fn(), setCurrentChat: vi.fn(), setDatabase: vi.fn(),
        getDatabase: vi.fn(() => state.db), getCurrentCharacter: vi.fn(() => undefined), getCurrentChat: vi.fn(() => undefined),
    }
})

//#endregion

//#region fixtures

type ProviderArg = { prompt_chat: Array<{ role: string, content: string }>, mode?: string }
type ProviderResult = { success: boolean, content: string | ReadableStream<string> }

let DBState: { db: Database }
let v3: typeof import('../../plugins/apiV3/v3.svelte')
let pluginV2: { providers: Map<string, unknown>, providerOptions: Map<string, unknown> }
let customProviderStore: ReturnType<typeof writable<string[]>>
let session: typeof import('../irisSession.svelte')

if (!('sandbox' in HTMLIFrameElement.prototype)) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'sandbox', {
        configurable: true,
        get() { return { add() {} } },
    })
}

beforeAll(async () => {
    DBState = (await import('../../stores.svelte')).DBState as unknown as { db: Database }
    v3 = await import('../../plugins/apiV3/v3.svelte')
    const plugins = await import('../../plugins/plugins.svelte')
    pluginV2 = plugins.pluginV2 as never
    customProviderStore = plugins.customProviderStore as never
    session = await import('../irisSession.svelte')
}, 120000)

let scenario = 0
async function registerProvider(fn: (arg: ProviderArg) => Promise<ProviderResult>): Promise<string> {
    scenario += 1
    const plugin = {
        name: `iris-send-${scenario}`, script: `script-iris-send-${scenario}`, arguments: {}, realArg: {}, customLink: [], argMeta: {},
    } as unknown as Parameters<typeof v3.executePluginV3>[0]
    await v3.executePluginV3(plugin)
    v3.makeRisuaiAPIV3({} as HTMLIFrameElement, plugin).addProvider('X', fn as never)
    return 'pluginmodel:::X'
}

function installDb(subModel: string): void {
    DBState.db = {
        characters: [], enabledModules: [], modules: [], templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 0, banCharacterset: [],
        aiModel: 'gpt4o', subModel, maxResponse: 100, temperature: 80, maxContext: 4000, username: 'GlobalUser', personas: [], selectedPersona: 0,
        seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, customModels: [], additionalParams: [],
        cipherChat: false, newOAIHandle: false, useStreaming: false, openAIKey: 'k',
        useInstructPrompt: false, localStopStrings: [], PresensePenalty: 0, frequencyPenalty: 0, customAPIFormat: 0,
    } as unknown as Database
}

async function open(): Promise<void> {
    session.syncIrisEntry()
    await vi.waitFor(() => expect(session.irisSession.status).toBe('ready'))
}

beforeEach(() => {
    spies.globalFetch.mockClear()
    spies.fetchNative.mockClear()
    spies.alertError.mockClear()
    pluginV2.providers.clear()
    pluginV2.providerOptions.clear()
    customProviderStore.set([])
    v3.customV3ProviderMetaStore.length = 0
})

afterEach(async () => {
    await v3.loadV3Plugins([])
    v3.customV3ProviderMetaStore.length = 0
    pluginV2.providers.clear()
    pluginV2.providerOptions.clear()
})

//#endregion

describe('an Iris send to a plugin provider', () => {
    test('T11 R: the provider is called once with the tool-free system prompt first and the question last, and its reply is the Iris line', async () => {
        const fn = vi.fn(async (_arg: ProviderArg): Promise<ProviderResult> => ({ success: true, content: 'plugin reply' }))
        const id = await registerProvider(fn)
        installDb(id)
        await open()

        await session.sendIris('hi')

        expect(spies.alertError).not.toHaveBeenCalled()
        expect(fn).toHaveBeenCalledTimes(1)
        const chat = fn.mock.calls[0][0].prompt_chat
        expect(chat[0].role).toBe('system')
        expect(chat[0].content).toContain('This conversation has no tools.')
        expect(chat.at(-1)).toMatchObject({ role: 'user', content: 'hi' })
        expect(session.irisSession.lines.at(-1)).toEqual({ speaker: 'Iris', text: 'plugin reply' })
        expect(spies.globalFetch).not.toHaveBeenCalled()
        expect(spies.fetchNative).not.toHaveBeenCalled()
    })

    test('T11b R: a reply the provider returns as a stream becomes the Iris line with its full text', async () => {
        const stream = (): ReadableStream<string> => new ReadableStream<string>({ start(controller) { controller.enqueue('Hel'); controller.enqueue('lo'); controller.close() } })
        const fn = vi.fn(async (_arg: ProviderArg): Promise<ProviderResult> => ({ success: true, content: stream() }))
        const id = await registerProvider(fn)
        installDb(id)
        await open()

        await session.sendIris('hi again')

        expect(spies.alertError).not.toHaveBeenCalled()
        expect(fn).toHaveBeenCalledTimes(1)
        expect(session.irisSession.lines.at(-1)).toEqual({ speaker: 'Iris', text: 'Hello' })
    })
})
