// @vitest-environment jsdom

/**
 * E2-T13 (MC-14640): the Iris model slot holds a plugin model (`pluginmodel:::X`) whose provider is registered through the real
 * `addProvider`. The built-in Iris seed copies it into the bundled preset and is never refused for it; the Utility refusal
 * accepts that preset, `canStartHybrid` accepts the seeded built-in (its persona is the shipped Iris text), and a send through
 * `requestWithPreset` with the preset reaches the provider with no tools. Compatibility guard: it passes once the seed exists.
 *
 * Drives the real `requestChatData`, `requestWithPreset`, `modellist` and `v3.svelte`; the sandbox host, the network and the
 * platform/IO packages are mocked, so nothing here says anything about a native backend. The module-mock set comes from
 * `pluginProviderRuns.svelte.test.ts`.
 */
import { describe, test, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'
import '../../polyfill'

//#region module mocks

const spies = vi.hoisted(() => ({
    globalFetch: vi.fn(async (_url: string, _opts?: unknown) => ({ ok: true, data: { choices: [{ message: { content: 'net' } }] } })),
    fetchNative: vi.fn(async (_url: string, _opts?: unknown) => new Response('', { status: 500 })),
    alertToast: vi.fn(),
    getTools: vi.fn(async () => [] as unknown[]),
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
        DBState: state, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
        additionalChatMenu: [], additionalFloatingActionButtons: [], additionalHamburgerMenu: [], additionalSettingsMenu: [],
        bodyIntercepterStore: [], chatPanelStore: [],
    }
})

vi.mock('../../alert', () => ({
    alertError: vi.fn(), alertToast: spies.alertToast, alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(),
}))
vi.mock('../../alertPrompts', () => ({ queueNotice: vi.fn() }))
vi.mock('../../bootWindow', () => ({ markBootWrite: vi.fn() }))
vi.mock('../utility/utilityAvailable', () => ({ utilityAvailable: () => true }))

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
vi.mock('../command', () => ({ processMultiCommand: vi.fn(async () => {}) }))
vi.mock('../files/inlays', () => ({
    getInlayAsset: vi.fn(), getInlayAssetBlob: vi.fn(async () => undefined), writeInlayImage: vi.fn(async () => 'x'), supportsInlayImage: vi.fn(() => false),
}))
vi.mock('../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../tts', () => ({ sayTTS: vi.fn() }))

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
vi.mock('../mcp/pluginmcp', () => ({ registeredCustomPluginMCPs: new Map(), registerMCPModule: vi.fn(), unregisterMCPModule: vi.fn() }))
vi.mock('../coldstorage.svelte', () => ({ setColdStorageItem: vi.fn(), readColdStorageItem: vi.fn() }))
vi.mock('../ttsHooks', () => ({
    registerTTSPreprocessor: vi.fn(), unregisterTTSPreprocessor: vi.fn(), registerTTSPostprocessor: vi.fn(), unregisterTTSPostprocessor: vi.fn(),
}))

vi.mock('../mcp/mcp', () => ({ getTools: spies.getTools, callTool: vi.fn() }))
vi.mock('../transformers', () => ({ runTransformers: vi.fn(), runImageEmbedding: vi.fn() }))

vi.mock('../../util', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../util')>()),
    sleep: async () => {},
}))

vi.mock('../request/anthropic', () => ({ requestClaude: vi.fn() }))
vi.mock('../request/google', () => ({ requestGoogleCloudVertex: vi.fn() }))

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

type Result = { type: string, result: unknown, model?: string }
type ProviderArg = { temperature?: number, top_p?: number, mode?: string }

let DBState: { db: Database }
let v3: typeof import('../../plugins/apiV3/v3.svelte')
let pluginV2: { providers: Map<string, unknown>, providerOptions: Map<string, unknown> }
let customProviderStore: ReturnType<typeof writable<string[]>>

beforeAll(async () => {
    DBState = (await import('../../stores.svelte')).DBState as unknown as { db: Database }
    v3 = await import('../../plugins/apiV3/v3.svelte')
    const plugins = await import('../../plugins/plugins.svelte')
    pluginV2 = plugins.pluginV2 as never
    customProviderStore = plugins.customProviderStore as never
}, 60000)

async function registerProvider(fn: (arg: ProviderArg) => Promise<{ success: boolean, content: string }>): Promise<string> {
    const plugin = {
        name: 'iris-slot-provider', script: 'script-iris-slot-provider', arguments: {}, realArg: {}, customLink: [], argMeta: {},
    } as unknown as Parameters<typeof v3.executePluginV3>[0]
    await v3.executePluginV3(plugin)
    v3.makeRisuaiAPIV3({} as HTMLIFrameElement, plugin).addProvider('X', fn)
    return 'pluginmodel:::X'
}

function installDb(extra: Record<string, unknown> = {}): void {
    DBState.db = {
        characters: [], enabledModules: [], modules: [], templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 0, banCharacterset: [],
        aiModel: 'gpt4o', subModel: 'gpt4o', maxResponse: 100, temperature: 80, maxContext: 4000, username: 'GlobalUser', personas: [], selectedPersona: 0,
        seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, customModels: [], additionalParams: [],
        cipherChat: false, newOAIHandle: false, useStreaming: false, openAIKey: 'k',
        useInstructPrompt: false, localStopStrings: [], PresensePenalty: 0, frequencyPenalty: 0, customAPIFormat: 0,
        ...extra,
    } as unknown as Database
}

beforeEach(() => {
    spies.globalFetch.mockClear()
    spies.fetchNative.mockClear()
    spies.getTools.mockClear()
    pluginV2.providers.clear()
    pluginV2.providerOptions.clear()
    customProviderStore.set([])
    v3.customV3ProviderMetaStore.length = 0
    installDb()
})

afterEach(async () => {
    await v3.loadV3Plugins([])
    v3.customV3ProviderMetaStore.length = 0
    pluginV2.providers.clear()
    pluginV2.providerOptions.clear()
})

//#endregion

describe('E2-T13: a plugin model in the Iris slot', () => {
    test('the seed copies it, the refusal accepts the preset, the built-in can start Hybrid and a send reaches the provider without tools', async () => {
        const fn = vi.fn(async (_arg: ProviderArg & { tools?: unknown }) => ({ success: true, content: 'ok' }))
        const id = await registerProvider(fn)
        installDb({ irisEnabled: true, seperateModels: { otherAx: id } })

        const { reconcileBuiltinIris } = await import('../utility/assistants/builtinIrisReconcile')
        expect(reconcileBuiltinIris('toggle')).toEqual({ kind: 'seeded' })

        const preset = (DBState.db.taskPresets ?? [])[0]
        expect(preset.model).toBe(id)

        const { utilityRefusal, requestWithPreset } = await import('../utility/utilityConversation.svelte')
        expect(utilityRefusal(preset, DBState.db)).toBeNull()

        const { canStartHybrid } = await import('../utility/assistants/hybridPersona')
        expect(canStartHybrid('0f3c9a52-7d1e-4b8a-9c21-5e6f4a7b8c90')).toBe(true)

        const copy = { model: preset.model, connectionPin: null, parameterOverrides: undefined, thinkingOverrides: undefined } as never
        const result = await requestWithPreset(copy, { formated: [{ role: 'user', content: 'hi' }], bias: {}, useStreaming: false, noMultiGen: true, tools: [] } as never, null) as Result

        expect(result).toMatchObject({ type: 'success', result: 'ok' })
        expect(fn).toHaveBeenCalledTimes(1)
        expect(fn.mock.calls[0][0].tools).toBeUndefined()
        expect(spies.globalFetch).not.toHaveBeenCalled()
        expect(spies.fetchNative).not.toHaveBeenCalled()
    })
})
