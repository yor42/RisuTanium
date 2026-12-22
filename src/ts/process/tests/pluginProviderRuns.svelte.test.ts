// @vitest-environment jsdom

/**
 * A plugin provider on the real request path: Utility-preset sampler overrides reach it, a scheduled page request is not
 * blocked, the main chat says when it left its tools out, and the Utility refusal accepts a registered plugin model and
 * refuses an unregistered one without a request.
 *
 * Drives the real `requestChatData`, `requestWithPreset`, `modellist` and `v3.svelte` (real `addProvider`); the sandbox host, the
 * network and the platform/IO packages are mocked, so nothing here says anything about a native backend. The provider is a
 * `vi.fn` registered through `makeRisuaiAPIV3(...).addProvider`.
 *
 * Labels: R = regression reproducer (fails on the pre-fix code), G = compatibility guard (passes before and after). P3 and P4
 * exercise `utilityRefusal` through the real resolve path. The module-mock set comes from `pluginModelUnresolved.svelte.test.ts`.
 */
import { describe, test, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'
import { language } from '../../../lang'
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
type RequestArg = Record<string, unknown>

let requestChatData: (arg: RequestArg, model: string, abortSignal?: AbortSignal | null) => Promise<Result>
let DBState: { db: Database }
let v3: typeof import('../../plugins/apiV3/v3.svelte')
let pluginV2: { providers: Map<string, unknown>, providerOptions: Map<string, unknown> }
let customProviderStore: ReturnType<typeof writable<string[]>>
const fetchSpy = vi.fn(async () => new Response('', { status: 500 }))

if (!('sandbox' in HTMLIFrameElement.prototype)) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'sandbox', {
        configurable: true,
        get() { return { add() {} } },
    })
}

beforeAll(async () => {
    requestChatData = (await import('../request/request')).requestChatData as never
    DBState = (await import('../../stores.svelte')).DBState as unknown as { db: Database }
    v3 = await import('../../plugins/apiV3/v3.svelte')
    const plugins = await import('../../plugins/plugins.svelte')
    pluginV2 = plugins.pluginV2 as never
    customProviderStore = plugins.customProviderStore as never
}, 60000)

let scenario = 0
async function registerProvider(fn: (arg: ProviderArg) => Promise<{ success: boolean, content: string }>): Promise<string> {
    scenario += 1
    const plugin = {
        name: `provider-runs-${scenario}`, script: `script-provider-runs-${scenario}`, arguments: {}, realArg: {}, customLink: [], argMeta: {},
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

const baseArg = (): RequestArg => ({
    formated: [{ role: 'system', content: 'ORIG' }, { role: 'user', content: 'hi' }],
    bias: {}, useStreaming: false, noMultiGen: true, tools: [],
})

const noNetwork = () => {
    expect(spies.globalFetch).not.toHaveBeenCalled()
    expect(spies.fetchNative).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
}

const aTool = { name: 'lookup', description: 'Looks something up', inputSchema: { type: 'object', properties: {} } } as never

beforeEach(() => {
    spies.globalFetch.mockClear()
    spies.fetchNative.mockClear()
    spies.alertToast.mockClear()
    spies.getTools.mockClear()
    fetchSpy.mockClear()
    globalThis.fetch = fetchSpy as unknown as typeof fetch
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

describe('sampler overrides reach a plugin provider', () => {
    test('P1 R: a request temperature and a preset top_p override replace the configured values the provider receives', async () => {
        const fn = vi.fn(async (_arg: ProviderArg) => ({ success: true, content: 'ok' }))
        const id = await registerProvider(fn)

        const { requestWithPreset } = await import('../utility/utilityConversation.svelte')
        const copy = { model: id, connectionPin: null, parameterOverrides: { top_p: 0.5 }, thinkingOverrides: undefined } as never
        const result = await requestWithPreset(copy, { ...baseArg(), temperatureOverride: 0.4 } as never, null)

        expect(result).toMatchObject({ type: 'success', result: 'ok' })
        expect(fn.mock.calls[0][0].temperature).toBe(0.4)
        expect(fn.mock.calls[0][0].top_p).toBe(0.5)
    })

    test('P2 G: the main chat sets no override, so the provider keeps the configured temperature', async () => {
        const fn = vi.fn(async (_arg: ProviderArg) => ({ success: true, content: 'ok' }))
        const id = await registerProvider(fn)
        installDb({ aiModel: id })

        const result = await requestChatData(baseArg(), 'model')

        expect(result).toMatchObject({ type: 'success', result: 'ok' })
        expect(fn.mock.calls[0][0].temperature).toBe(0.8)
    })
})

describe('the Utility refusal and plugin models', () => {
    test('P3 R: a registered plugin model and the Plugin Legacy model are accepted', async () => {
        const id = await registerProvider(vi.fn(async () => ({ success: true, content: 'ok' })))
        const { utilityRefusal } = await import('../utility/utilityConversation.svelte')
        const db = DBState.db

        expect(utilityRefusal({ model: id }, db)).toBeNull()
        expect(utilityRefusal({ model: 'custom' }, db)).toBeNull()
    })

    test('P4 R: an unregistered plugin id is refused as not available, and nothing is requested', async () => {
        const { utilityRefusal } = await import('../utility/utilityConversation.svelte')

        expect(utilityRefusal({ model: 'pluginmodel:::gone' }, DBState.db)).toBe(language.pluginProviderNotFound)
        installDb({ aiModel: 'pluginmodel:::gone' })
        const result = await requestChatData(baseArg(), 'model')

        expect(result).toMatchObject({ type: 'fail', result: language.pluginProviderNotFound })
        noNetwork()
    })
})

describe('a scheduled page request', () => {
    async function scheduledRun(model: string, blockPlugins: boolean): Promise<Result> {
        const { requestWithPreset, newToolFreeLoop } = await import('../utility/utilityConversation.svelte')
        const { scheduledRequestRest } = await import('../utility/schedules/scheduledRequestRest')
        const rest = scheduledRequestRest({ formated: [{ role: 'user', content: 'hi' }], maxTokens: 100, temperature: undefined, toolLoop: newToolFreeLoop(new AbortController().signal), usagePurpose: 'utility' })
        if (blockPlugins) {
            rest.blockPlugins = true
        }
        const copy = { model, connectionPin: null, parameterOverrides: undefined, thinkingOverrides: undefined } as never
        return requestWithPreset(copy, rest, null)
    }

    test('P5 R: the page request reaches the plugin provider', async () => {
        const fn = vi.fn(async (_arg: ProviderArg) => ({ success: true, content: 'ok' }))
        const id = await registerProvider(fn)

        const result = await scheduledRun(id, false)

        expect(result).toMatchObject({ type: 'success', result: 'ok' })
        expect(fn).toHaveBeenCalledTimes(1)
    })

    test('P6 G: a caller that sets blockPlugins is still refused with the literal and the provider is not called', async () => {
        const fn = vi.fn(async (_arg: ProviderArg) => ({ success: true, content: 'ok' }))
        const id = await registerProvider(fn)

        const result = await scheduledRun(id, true)

        expect(result).toEqual({ type: 'fail', result: 'Plugin calls are blocked by the caller.' })
        expect(fn).not.toHaveBeenCalled()
    })
})

describe('the main chat notice when tools were left out', () => {
    test('P7 R: a main send with a plugin model and one listed tool toasts the notice and still replies', async () => {
        const fn = vi.fn(async (_arg: ProviderArg) => ({ success: true, content: 'ok' }))
        const id = await registerProvider(fn)
        installDb({ aiModel: id })

        const result = await requestChatData({ ...baseArg(), mainSend: true, tools: [aTool] }, 'model')

        expect(result).toMatchObject({ type: 'success', result: 'ok' })
        expect(spies.alertToast).toHaveBeenCalledTimes(1)
        expect(spies.alertToast).toHaveBeenCalledWith(language.pluginModelNoTools)
    })

    test('P8 G: no notice without tools, without mainSend, on a body preview, or for another format', async () => {
        const fn = vi.fn(async (_arg: ProviderArg) => ({ success: true, content: 'ok' }))
        const id = await registerProvider(fn)
        installDb({ aiModel: id })

        await requestChatData({ ...baseArg(), mainSend: true, tools: [] }, 'model')
        await requestChatData({ ...baseArg(), tools: [aTool] }, 'model')
        const preview = await requestChatData({ ...baseArg(), mainSend: true, tools: [aTool], previewBody: true }, 'model')
        installDb({ aiModel: 'gpt4o' })
        await requestChatData({ ...baseArg(), mainSend: true, tools: [aTool] }, 'model')

        expect(String(preview.result)).toContain('preview mode')
        expect(spies.alertToast).not.toHaveBeenCalled()
        expect(fn).toHaveBeenCalledTimes(2)
    })
})
