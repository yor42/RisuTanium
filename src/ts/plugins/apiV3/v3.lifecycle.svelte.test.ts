// @vitest-environment jsdom

/**
 * Plugin lifecycle in `v3.svelte.ts`:
 *
 *  - `loadV3Plugins` unloads every running instance, including when several run
 *    at once (R1);
 *  - a replacer added by a plugin is removed again when the plugin unloads (R2),
 *    and a throwing unload callback never stops termination (G-c);
 *  - a mutation observer hands the plugin its records as remote references, and
 *    a record exposes the removed nodes (R6, through the real `SandboxHost`).
 *
 * Labels: R = regression reproducer (fails on the pre-fix code), G =
 * compatibility guard (passes before and after). The module-mock set comes from
 * `v3.chatPanel.svelte.test.ts`; each scenario uses its own plugin name and
 * script, because the session permission cache is keyed by the script hash.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'
import type { RisuPlugin } from '../plugins.svelte'
import type { HeartbeatEvent } from './pluginWatchdog'

//#region module mocks

const alertConfirmMock = vi.hoisted(() => vi.fn(async (_message: string) => true))
const slowToastMock = vi.hoisted(() => vi.fn())
const hasherMock = vi.hoisted(() => vi.fn(async (data: Uint8Array) => `hash:${new TextDecoder().decode(data)}`))
const replacers = vi.hoisted(() => ({
    beforeRequest: new Set<unknown>(),
    throwOnRemove: false,
}))
const chatListeners = vi.hoisted(() => new Set<unknown>())
const mcpClients = vi.hoisted(() => new Map<string, object>())
const scriptHandlers = vi.hoisted(() => ({
    editinput: new Set<unknown>(),
    editoutput: new Set<unknown>(),
    editprocess: new Set<unknown>(),
    editdisplay: new Set<unknown>(),
} as Record<string, Set<unknown>>))

const memStore = new Map<string, unknown>()

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async (key: string) => memStore.get(key) ?? null),
            setItem: vi.fn(async (key: string, value: unknown) => {
                memStore.set(key, value)
            }),
            removeItem: vi.fn(async (key: string) => {
                memStore.delete(key)
            }),
        }),
    },
}))

vi.mock(import('../plugins.svelte'), () => ({
    allowedDbKeys: [],
    customProviderStore: writable([] as string[]),
    getV2PluginAPIs: () => ({
        safeLocalStorage: {
            getItem: vi.fn(),
            setItem: vi.fn(),
            removeItem: vi.fn(),
            clear: vi.fn(),
            key: vi.fn(),
            keys: vi.fn(),
        },
        addRisuReplacer: (name: string, func: unknown) => {
            if (name === 'beforeRequest') replacers.beforeRequest.add(func)
        },
        removeRisuReplacer: (name: string, func: unknown) => {
            if (replacers.throwOnRemove) throw new Error('unload callback failure')
            if (name === 'beforeRequest') replacers.beforeRequest.delete(func)
        },
        addRisuChatListener: (_mode: string, func: unknown) => {
            chatListeners.add(func)
        },
        removeRisuChatListener: (_mode: string, func: unknown) => {
            chatListeners.delete(func)
        },
        // Same lookup and the same thrown string as the real producer.
        addRisuScriptHandler: (name: string, func: unknown) => {
            const handlers = scriptHandlers['edit' + name]
            if (handlers) {
                handlers.add(func)
            } else {
                throw (`script handler named ${name} not found`)
            }
        },
        removeRisuScriptHandler: (name: string, func: unknown) => {
            const handlers = scriptHandlers['edit' + name]
            if (handlers) {
                handlers.delete(func)
            } else {
                throw (`script handler named ${name} not found`)
            }
        },
    }),
    handlePluginInstallViaPlugin: vi.fn(),
    pluginV2: {
        providers: new Map(),
        providerOptions: new Map(),
        chatOutput: new Set(),
        ...scriptHandlers,
    },
}) as unknown as typeof import('../plugins.svelte'))

const hostTerminateMock = vi.hoisted(() => vi.fn())
const hostedApis = vi.hoisted(() => [] as unknown[])
const hostedGates = vi.hoisted(() => [] as unknown[])
/** The third and fourth constructor arguments of every host, as `executePluginV3` passed them. */
const hostedHealth = vi.hoisted(() => [] as unknown[][])
vi.mock(import('./factory'), () => ({
    SandboxHost: class {
        constructor(api: unknown, callGate?: unknown, ...health: unknown[]) {
            hostedApis.push(api)
            hostedGates.push(callGate)
            hostedHealth.push(health)
        }
        run() {}
        terminate() {
            hostTerminateMock()
        }
    },
}) as unknown as typeof import('./factory'))

vi.mock(import('../../storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({}) as unknown),
}) as unknown as typeof import('../../storage/database.svelte'))

vi.mock(import('../pluginSafeClass'), () => ({
    SafeLocalPluginStorage: class {},
    tagWhitelist: [],
}) as unknown as typeof import('../pluginSafeClass'))

vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    const chatPanelStore = $state([] as unknown[])
    return {
        DBState: state,
        selectedCharID: writable(0),
        additionalChatMenu: [],
        additionalFloatingActionButtons: [],
        additionalHamburgerMenu: [],
        additionalSettingsMenu: [],
        bodyIntercepterStore: [],
        chatPanelStore,
    } as unknown as typeof import('../../stores.svelte')
})

vi.mock(import('../../toast/toastHost.svelte'), () => ({
    postUndoToast: slowToastMock,
    dismissUndo: vi.fn(),
}) as unknown as typeof import('../../toast/toastHost.svelte'))

vi.mock(import('../../util'), () => ({
    sleep: vi.fn(async () => {}),
}) as unknown as typeof import('../../util'))

vi.mock(import('../../alert'), () => ({
    alertConfirm: alertConfirmMock,
    alertError: vi.fn(),
    alertNormal: vi.fn(),
    alertToast: vi.fn(),
}) as unknown as typeof import('../../alert'))

vi.mock(import('../../globalApi.svelte'), () => ({
    checkCharOrder: vi.fn(),
    forageStorage: {},
    getFetchLogs: vi.fn(() => []),
}) as unknown as typeof import('../../globalApi.svelte'))

vi.mock(import('../../gui/colorscheme'), () => ({
    changeColorScheme: vi.fn(),
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('../../gui/colorscheme'))

vi.mock(import('../../platform'), () => ({
    isNodeServer: false,
    isTauri: false,
}) as unknown as typeof import('../../platform'))

vi.mock(import('../../process/mcp/pluginmcp'), () => ({
    registeredCustomPluginMCPs: mcpClients,
    registerMCPModule: vi.fn(async (arg: { identifier: string }) => {
        mcpClients.set(arg.identifier, {})
    }),
    unregisterMCPModule: vi.fn(async (identifier: string) => {
        mcpClients.delete(identifier)
    }),
}) as unknown as typeof import('../../process/mcp/pluginmcp'))

vi.mock(import('../../process/coldstorage.svelte'), () => ({
    setColdStorageItem: vi.fn(),
    readColdStorageItem: vi.fn(),
}) as unknown as typeof import('../../process/coldstorage.svelte'))

vi.mock(import('../../process/files/inlays'), () => ({
    getInlayAsset: vi.fn(async () => 'asset-data'),
}) as unknown as typeof import('../../process/files/inlays'))

vi.mock(import('../../translator/translator'), () => ({
    getLLMCache: vi.fn(),
    searchLLMCache: vi.fn(),
}) as unknown as typeof import('../../translator/translator'))

vi.mock(import('../../parser/parser.svelte'), () => ({
    hasher: hasherMock,
    risuChatParser: vi.fn(),
}) as unknown as typeof import('../../parser/parser.svelte'))

vi.mock(import('../../model/types'), () => ({
    LLMFlags: {},
    LLMFormat: {},
    LLMProvider: {},
    LLMTokenizer: {},
}) as unknown as typeof import('../../model/types'))

vi.mock(import('../../process/index.svelte'), () => ({
    sendChat: vi.fn(async () => {}),
    doingChat: writable(false),
}) as unknown as typeof import('../../process/index.svelte'))

vi.mock(import('../../process/scripts'), () => ({
    processScriptFull: vi.fn(),
}) as unknown as typeof import('../../process/scripts'))

vi.mock(import('../../model/modellist'), () => ({
    getModelInfo: vi.fn(() => ({ id: 'test-model' }) as unknown),
}) as unknown as typeof import('../../model/modellist'))

vi.mock(import('../../process/request/request'), () => ({
    requestChatDataMain: vi.fn(),
}) as unknown as typeof import('../../process/request/request'))

vi.mock(import('../../process/modules'), () => ({
    getModuleLorebooks: vi.fn(),
}) as unknown as typeof import('../../process/modules'))

vi.mock(import('../../process/ttsHooks'), () => ({
    registerTTSPreprocessor: vi.fn(),
    unregisterTTSPreprocessor: vi.fn(),
    registerTTSPostprocessor: vi.fn(),
    unregisterTTSPostprocessor: vi.fn(),
}) as unknown as typeof import('../../process/ttsHooks'))

//#endregion

import { additionalFloatingActionButtons, bodyIntercepterStore, DBState } from '../../stores.svelte'
import { sleep } from '../../util'
import { unregisterTTSPreprocessor } from '../../process/ttsHooks'
import { customProviderStore, pluginV2 } from '../plugins.svelte'
import type { EditFunction, PluginV2ProviderArgument } from '../plugins.svelte'
import type { ScriptMode } from '../../process/scripts'
import type { LLMModel } from '../../model/types'
import { customV3ProviderMetaStore, executePluginV3, getV3PluginInstance, loadV3Plugins, makeRisuaiAPIV3 } from './v3.svelte'
import { onInterceptorsChanged } from './pluginRequestEdits.svelte'
import { get } from 'svelte/store'
import { resetPluginWriteTurnsForTest, setPluginWriteYieldForTest, withWriteTurn, type CallGate } from '../pluginWriteTurns'

//#region fixtures

let scenario = 0

function makePlugin(): RisuPlugin {
    scenario += 1
    return {
        name: `lifecycle-plugin-${scenario}`,
        script: `script-lifecycle-${scenario}`,
        arguments: {},
        realArg: {},
        customLink: [],
        argMeta: {},
    }
}

const makeApi = (plugin: RisuPlugin) => makeRisuaiAPIV3({} as HTMLIFrameElement, plugin)

// jsdom has no iframe `sandbox` token list; the real `SandboxHost.run` only
// adds tokens to it.
if (!('sandbox' in HTMLIFrameElement.prototype)) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'sandbox', {
        configurable: true,
        get() { return { add() {} } },
    })
}

beforeEach(() => {
    memStore.clear()
    hostTerminateMock.mockReset()
    replacers.beforeRequest.clear()
    replacers.throwOnRemove = false
    chatListeners.clear()
    mcpClients.clear()
    pluginV2.providers.clear()
    pluginV2.providerOptions.clear()
    customProviderStore.set([])
    customV3ProviderMetaStore.length = 0
    for (const handlers of Object.values(scriptHandlers)) handlers.clear()
    bodyIntercepterStore.length = 0
    additionalFloatingActionButtons.length = 0
    alertConfirmMock.mockReset()
    alertConfirmMock.mockImplementation(async () => true)
    vi.stubGlobal('ImageBitmap', class {})
})

afterEach(async () => {
    replacers.throwOnRemove = false
    await loadV3Plugins([])
    resetPluginWriteTurnsForTest()
    setPluginWriteYieldForTest(null)
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

//#endregion

describe('loadV3Plugins unload', () => {
    test('R1: every running instance is unloaded, not every other one', async () => {
        const a = makePlugin()
        const b = makePlugin()
        await executePluginV3(a)
        await executePluginV3(b)
        expect(getV3PluginInstance(a.name)).toBeDefined()
        expect(getV3PluginInstance(b.name)).toBeDefined()

        await loadV3Plugins([])

        expect(hostTerminateMock).toHaveBeenCalledTimes(2)
        expect(getV3PluginInstance(a.name)).toBeUndefined()
        expect(getV3PluginInstance(b.name)).toBeUndefined()
    })

    test('R1 companion: three instances are all unloaded and the new list starts afresh', async () => {
        const plugins = [makePlugin(), makePlugin(), makePlugin()]
        for (const plugin of plugins) await executePluginV3(plugin)

        const keep = makePlugin()
        await loadV3Plugins([keep])

        expect(hostTerminateMock).toHaveBeenCalledTimes(3)
        for (const plugin of plugins) expect(getV3PluginInstance(plugin.name)).toBeUndefined()
        expect(getV3PluginInstance(keep.name)).toBeDefined()
    })
})

describe('replacer unload', () => {
    test('R2: a replacer added by a plugin is removed when the plugin unloads', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const api = makeApi(plugin)
        const replacer = async (content: string) => content

        await api.addRisuReplacer('beforeRequest', replacer)
        expect(replacers.beforeRequest.has(replacer)).toBe(true)

        await loadV3Plugins([])

        expect(replacers.beforeRequest.size).toBe(0)
    })

    test('R2 guard: a replacer the plugin removed itself leaves unload without error', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const api = makeApi(plugin)
        const replacer = (async (content: string) => content) as unknown as Parameters<typeof api.removeRisuReplacer>[1]

        await api.addRisuReplacer('beforeRequest', replacer)
        api.removeRisuReplacer('beforeRequest', replacer)
        expect(replacers.beforeRequest.size).toBe(0)

        await expect(loadV3Plugins([])).resolves.toBeUndefined()
        expect(hostTerminateMock).toHaveBeenCalledTimes(1)
    })

    test('G-c: a throwing unload callback does not stop termination', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const api = makeApi(plugin)
        vi.spyOn(console, 'error').mockImplementation(() => {})

        await api.addRisuReplacer('beforeRequest', async (content: string) => content)
        replacers.throwOnRemove = true
        await loadV3Plugins([])

        expect(hostTerminateMock).toHaveBeenCalledTimes(1)
        expect(getV3PluginInstance(plugin.name)).toBeUndefined()
    })
})

//#region hooks requested while a permission prompt is open

/** Holds the next permission prompt open until `settle` is called. */
function holdPrompt() {
    let settle: (granted: boolean) => void = () => {}
    const answer = new Promise<boolean>((resolve) => { settle = resolve })
    alertConfirmMock.mockImplementation(() => answer)
    return {
        settle,
        shown: () => vi.waitFor(() => expect(alertConfirmMock).toHaveBeenCalled()),
    }
}

describe('registration after unload', () => {
    test('R9: a replacer granted after the plugin unloaded is not registered', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const api = makeApi(plugin)
        const replacer = async (content: string) => content
        const prompt = holdPrompt()

        const pending = api.addRisuReplacer('beforeRequest', replacer)
        await prompt.shown()
        await loadV3Plugins([])
        prompt.settle(true)
        await pending

        expect(replacers.beforeRequest.has(replacer)).toBe(false)
    })

    test('R9b: after a reload the old instance registers nothing while the new instance registers normally', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const api = makeApi(plugin)
        const stale = async (content: string) => content
        const fresh = async (content: string) => content
        const prompt = holdPrompt()

        const pending = api.addRisuReplacer('beforeRequest', stale)
        await prompt.shown()
        await loadV3Plugins([plugin])
        prompt.settle(true)
        await pending
        expect(replacers.beforeRequest.has(stale)).toBe(false)

        alertConfirmMock.mockImplementation(async () => true)
        await makeApi(plugin).addRisuReplacer('beforeRequest', fresh)
        expect(replacers.beforeRequest.has(fresh)).toBe(true)
    })

    test('R10: a chat listener granted after the plugin unloaded is not registered', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const api = makeApi(plugin)
        const listener = async (content: string) => content
        const prompt = holdPrompt()

        const pending = api.addRisuChatListener('output', listener)
        await prompt.shown()
        await loadV3Plugins([])
        prompt.settle(true)
        await pending

        expect(chatListeners.has(listener)).toBe(false)
    })

    test('R11: a body interceptor granted after the plugin unloaded is not registered', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const api = makeApi(plugin)
        const prompt = holdPrompt()

        const pending = api.registerBodyIntercepter(async (body) => body)
        await prompt.shown()
        await loadV3Plugins([])
        prompt.settle(true)
        await pending

        expect(bodyIntercepterStore).toHaveLength(0)
    })

    test('G-h: the API object handed to the host of a live instance registers a replacer, and unload removes it', async () => {
        const plugin = makePlugin()
        hostedApis.length = 0
        await executePluginV3(plugin)
        const api = hostedApis[0] as ReturnType<typeof makeApi>
        const replacer = async (content: string) => content

        await api.addRisuReplacer('beforeRequest', replacer)
        expect(replacers.beforeRequest.has(replacer)).toBe(true)

        await loadV3Plugins([])
        expect(replacers.beforeRequest.has(replacer)).toBe(false)
    })

    test('G-e: a grant that arrives while the plugin is live registers the hook, and unload removes it', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const api = makeApi(plugin)
        const replacer = async (content: string) => content
        const prompt = holdPrompt()

        const pending = api.addRisuReplacer('beforeRequest', replacer)
        await prompt.shown()
        prompt.settle(true)
        await pending
        expect(replacers.beforeRequest.has(replacer)).toBe(true)

        await loadV3Plugins([])
        expect(replacers.beforeRequest.has(replacer)).toBe(false)
    })

    test('unload removes a body interceptor and announces it', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const api = makeApi(plugin)
        const prompt = holdPrompt()
        const pending = api.registerBodyIntercepter(async (body) => body)
        await prompt.shown()
        prompt.settle(true)
        await pending
        expect(bodyIntercepterStore).toHaveLength(1)
        const left: number[] = []
        const stop = onInterceptorsChanged(() => { left.push(bodyIntercepterStore.length) })

        await loadV3Plugins([])

        stop()
        expect(left).toEqual([0])
    })
})

describe('MCP client unload', () => {
    const description = { name: 'n', version: '1', description: 'd' }
    const tools = async () => []
    const call = async () => []

    test('R12: an MCP client the plugin registered is unregistered when the plugin unloads', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const api = makeApi(plugin)

        await api.registerMCP({ identifier: 'plugin:r12', ...description }, tools, call)
        expect(mcpClients.has('plugin:r12')).toBe(true)

        await loadV3Plugins([])

        expect(mcpClients.has('plugin:r12')).toBe(false)
    })

    test('G-f: the MCP client of a live plugin stays registered', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const api = makeApi(plugin)

        await api.registerMCP({ identifier: 'plugin:gf', ...description }, tools, call)
        await Promise.resolve()

        expect(mcpClients.has('plugin:gf')).toBe(true)
    })

    test('G-g: an unload leaves a client that another registration replaced under the same identifier', async () => {
        const running = makePlugin()
        await executePluginV3(running)
        const other = makePlugin()
        await makeApi(running).registerMCP({ identifier: 'plugin:gg', ...description }, tools, call)
        await makeApi(other).registerMCP({ identifier: 'plugin:gg', ...description }, tools, call)
        const replacement = mcpClients.get('plugin:gg')

        await loadV3Plugins([])

        expect(mcpClients.get('plugin:gg')).toBe(replacement)
    })
})

//#endregion

//#region registrations made while an unload is in progress

/**
 * Opens the unload window of a running plugin: its pending `onUnload` callback
 * and the held `sleep` keep `unloadV3Plugin` waiting before it terminates the
 * host. `finish` releases the wait and settles the whole `loadV3Plugins` call.
 */
async function openUnloadWindow(plugin: RisuPlugin, next: RisuPlugin[]) {
    await executePluginV3(plugin)
    const api = makeApi(plugin)
    api.onUnload(() => new Promise<void>(() => {}))
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    vi.mocked(sleep).mockImplementationOnce(() => held)
    const unloading = loadV3Plugins(next)
    return {
        api,
        finish: async () => {
            release()
            await unloading
        },
    }
}

const hasButton = (id: string) => additionalFloatingActionButtons.some((item) => item.id === id)

describe('registration during unload', () => {
    test('T594-1: a button registered in the unload window is gone by termination', async () => {
        const plugin = makePlugin()
        const window = await openUnloadWindow(plugin, [])
        let presentAtTerminate: boolean | undefined
        hostTerminateMock.mockImplementation(() => { presentAtTerminate = hasButton('late-btn') })
        try {
            window.api.registerButton({ name: 'late', icon: '', iconType: 'none', id: 'late-btn' }, () => {})
        } finally {
            await window.finish()
        }

        expect(presentAtTerminate).toBe(false)
        expect(hasButton('late-btn')).toBe(false)
    })

    test('T594-1b: a TTS preprocessor registered in the unload window is unregistered by termination', async () => {
        const plugin = makePlugin()
        const window = await openUnloadWindow(plugin, [])
        const func = vi.fn()
        let unregisteredAtTerminate: boolean | undefined
        hostTerminateMock.mockImplementation(() => {
            unregisteredAtTerminate = vi.mocked(unregisterTTSPreprocessor).mock.calls.some(([fn]) => fn === func)
        })
        try {
            await window.api.addTTSPreprocessor(func)
        } finally {
            await window.finish()
        }

        expect(unregisteredAtTerminate).toBe(true)
    })

    test('T594-2: an onUnload registered in the window of a reload does not run when the reloaded instance unloads', async () => {
        const plugin = makePlugin()
        const window = await openUnloadWindow(plugin, [plugin])
        const late = vi.fn()
        try {
            window.api.onUnload(late)
        } finally {
            await window.finish()
        }
        const callsAfterReload = late.mock.calls.length

        await loadV3Plugins([])

        expect(late.mock.calls.length).toBe(callsAfterReload)
    })

    test('T594-3: a button of the reloaded instance with the same id stays while it is live and goes at its own unload', async () => {
        const plugin = makePlugin()
        const window = await openUnloadWindow(plugin, [plugin])
        try {
            window.api.registerButton({ name: 'old', icon: '', iconType: 'none', id: 'g3-btn' }, () => {})
        } finally {
            await window.finish()
        }
        const cb2 = () => {}
        makeApi(plugin).registerButton({ name: 'new', icon: '', iconType: 'none', id: 'g3-btn' }, cb2)

        const live = additionalFloatingActionButtons.find((item) => item.id === 'g3-btn')
        expect(live?.callback).toBe(cb2)

        await loadV3Plugins([])

        expect(hasButton('g3-btn')).toBe(false)
    })

    test('T594-4: a late onUnload that rejects is logged with the plugin name and termination still runs', async () => {
        const plugin = makePlugin()
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        const window = await openUnloadWindow(plugin, [])
        try {
            window.api.onUnload(() => Promise.reject(new Error('late')))
        } finally {
            await window.finish()
        }

        expect(errorSpy.mock.calls.some(([first]) => String(first).includes(plugin.name))).toBe(true)
        expect(hostTerminateMock).toHaveBeenCalledTimes(1)
    })
})

//#endregion

//#region provider and script handler unload

type ProviderApi = ReturnType<typeof makeApi>
type ProviderFn = Parameters<ProviderApi['addProvider']>[1]
type ProviderOptions = Parameters<ProviderApi['addProvider']>[2]

const okProvider: ProviderFn = async () => ({ success: true, content: 'ok' })
const modelOptions = (label: string): ProviderOptions => ({ model: { name: label } as LLMModel })
const providerNames = () => get(customProviderStore)

// The real producer looks up `'edit' + mode`, so the runtime mode is 'output'
// while the typed union says 'editoutput'.
const OUTPUT = 'output' as string as ScriptMode
const handlerFn: EditFunction = (content) => content

const providerArg: PluginV2ProviderArgument = {
    prompt_chat: [],
    frequency_penalty: 0,
    min_p: 0,
    presence_penalty: 0,
    repetition_penalty: 0,
    top_k: 0,
    top_p: 0,
    temperature: 0,
    mode: 'plugin-supplied',
    max_tokens: 0,
}

describe('provider unload', () => {
    test('R-P1: an unloaded plugin leaves no provider name, map entry, options or model meta', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        makeApi(plugin).addProvider('r-p1', okProvider, modelOptions('m'))
        let lastNames: string[] = []
        const unsubscribe = customProviderStore.subscribe((names) => { lastNames = [...names] })
        expect(lastNames).toEqual(['r-p1'])

        await loadV3Plugins([])
        unsubscribe()

        expect(lastNames).toEqual([])
        expect(pluginV2.providers.has('r-p1')).toBe(false)
        expect(pluginV2.providerOptions.has('r-p1')).toBe(false)
        expect(customV3ProviderMetaStore.length).toBe(0)
    })

    test('R-P2: a reload does not accumulate names or model meta', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        makeApi(plugin).addProvider('x', okProvider)
        await loadV3Plugins([plugin])
        makeApi(plugin).addProvider('x', okProvider)

        expect(providerNames()).toEqual(['x'])
        expect(customV3ProviderMetaStore.length).toBe(1)
    })

    test('R-P3: unloading the first registrant keeps the later registration of the same name', async () => {
        const running = makePlugin()
        await executePluginV3(running)
        const other = makePlugin()
        const otherOptions = modelOptions('other-model')
        makeApi(running).addProvider('r-p3', okProvider, modelOptions('running-model'))
        makeApi(other).addProvider('r-p3', okProvider, otherOptions)
        const otherWrapper = pluginV2.providers.get('r-p3')
        const otherMeta = customV3ProviderMetaStore[1]

        await loadV3Plugins([])

        expect(pluginV2.providers.get('r-p3')).toBe(otherWrapper)
        expect(pluginV2.providerOptions.get('r-p3')).toBe(otherOptions)
        expect(providerNames()).toEqual(['r-p3'])
        expect(customV3ProviderMetaStore.length).toBe(1)
        expect(customV3ProviderMetaStore[0]).toBe(otherMeta)
    })

    test('R-P4: unloading the overwriter removes the shared entries and keeps the other meta', async () => {
        const running = makePlugin()
        await executePluginV3(running)
        const other = makePlugin()
        makeApi(other).addProvider('r-p4', okProvider, modelOptions('other-model'))
        const otherMeta = customV3ProviderMetaStore[0]
        makeApi(running).addProvider('r-p4', okProvider, modelOptions('running-model'))

        await loadV3Plugins([])

        expect(pluginV2.providers.has('r-p4')).toBe(false)
        expect(pluginV2.providerOptions.has('r-p4')).toBe(false)
        expect(providerNames()).toEqual(['r-p4'])
        expect(customV3ProviderMetaStore.length).toBe(1)
        expect(customV3ProviderMetaStore[0]).toBe(otherMeta)
    })

    test('R-P5: one instance registering a name twice leaves nothing behind', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const api = makeApi(plugin)
        api.addProvider('r-p5', okProvider, modelOptions('first'))
        api.addProvider('r-p5', okProvider, modelOptions('second'))

        await loadV3Plugins([])

        expect(pluginV2.providers.has('r-p5')).toBe(false)
        expect(pluginV2.providerOptions.has('r-p5')).toBe(false)
        expect(providerNames()).toEqual([])
        expect(customV3ProviderMetaStore.length).toBe(0)
    })

    test('R-P6: a provider added in the unload window is not registered at termination', async () => {
        const plugin = makePlugin()
        const window = await openUnloadWindow(plugin, [])
        let namesAtTerminate: string[] | undefined
        hostTerminateMock.mockImplementation(() => { namesAtTerminate = [...providerNames()] })
        try {
            window.api.addProvider('late', okProvider, modelOptions('late-model'))
        } finally {
            await window.finish()
        }

        expect(namesAtTerminate).toEqual([])
        expect(providerNames()).toEqual([])
        expect(pluginV2.providers.has('late')).toBe(false)
        expect(customV3ProviderMetaStore.length).toBe(0)
    })

    test('R-P7: a stale API object of an unloaded instance never disturbs the reloaded registration', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const old = makeApi(plugin)
        await loadV3Plugins([plugin])
        const fresh = makeApi(plugin)
        const freshOptions = modelOptions('fresh-model')
        fresh.addProvider('r-p7', okProvider, freshOptions)
        const freshWrapper = pluginV2.providers.get('r-p7')
        const freshMeta = customV3ProviderMetaStore[0]

        old.addProvider('r-p7', okProvider, modelOptions('old-model'))

        expect(pluginV2.providers.get('r-p7')).toBe(freshWrapper)
        expect(pluginV2.providerOptions.get('r-p7')).toBe(freshOptions)
        expect(providerNames()).toEqual(['r-p7'])
        expect(customV3ProviderMetaStore.length).toBe(1)
        expect(customV3ProviderMetaStore[0]).toBe(freshMeta)
    })

    test('R-P8: unload after the loadV2Plugin-style clear of the map still clears options, names and meta', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        makeApi(plugin).addProvider('r-p8', okProvider, modelOptions('m'))
        pluginV2.providers.clear()

        await expect(loadV3Plugins([])).resolves.toBeUndefined()

        expect(pluginV2.providerOptions.has('r-p8')).toBe(false)
        expect(providerNames()).toEqual([])
        expect(customV3ProviderMetaStore.length).toBe(0)
    })

    test('G-P9: a live provider answers through its wrapper with the mode forced to v3', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const seen: string[] = []
        const func: ProviderFn = async (arg) => {
            seen.push(arg.mode)
            return { success: true, content: 'live' }
        }
        makeApi(plugin).addProvider('g-p9', func)

        const result = await pluginV2.providers.get('g-p9')?.({ ...providerArg })

        expect(result).toEqual({ success: true, content: 'live' })
        expect(seen).toEqual(['v3'])
    })
})

describe('script handler unload', () => {
    test('R-S1: a script handler added by a plugin is removed when the plugin unloads', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        makeApi(plugin).addRisuScriptHandler(OUTPUT, handlerFn)
        expect(scriptHandlers.editoutput.has(handlerFn)).toBe(true)

        await loadV3Plugins([])

        expect(scriptHandlers.editoutput.has(handlerFn)).toBe(false)
    })

    test('R-S2: a script handler added in the unload window is gone by termination', async () => {
        const plugin = makePlugin()
        const window = await openUnloadWindow(plugin, [])
        let presentAtTerminate: boolean | undefined
        hostTerminateMock.mockImplementation(() => { presentAtTerminate = scriptHandlers.editoutput.has(handlerFn) })
        try {
            window.api.addRisuScriptHandler(OUTPUT, handlerFn)
        } finally {
            await window.finish()
        }

        expect(presentAtTerminate).toBe(false)
        expect(scriptHandlers.editoutput.has(handlerFn)).toBe(false)
    })

    test('G-S3: an unknown mode throws, registers nothing and leaves unload quiet', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        let thrown: unknown
        try {
            makeApi(plugin).addRisuScriptHandler('nope' as ScriptMode, handlerFn)
        } catch (error) {
            thrown = error
        }

        await loadV3Plugins([])

        expect(thrown).toBe('script handler named nope not found')
        expect(errorSpy).not.toHaveBeenCalled()
        expect(hostTerminateMock).toHaveBeenCalledTimes(1)
    })

    test('G-S4: a handler the plugin removed itself leaves unload without error', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        const api = makeApi(plugin)
        api.addRisuScriptHandler(OUTPUT, handlerFn)
        api.removeRisuScriptHandler(OUTPUT, handlerFn)

        await expect(loadV3Plugins([])).resolves.toBeUndefined()

        expect(errorSpy).not.toHaveBeenCalled()
        expect(scriptHandlers.editoutput.size).toBe(0)
    })

    test('G-S5: unloading a plugin keeps the handler of another plugin', async () => {
        const running = makePlugin()
        await executePluginV3(running)
        const other = makePlugin()
        const otherHandler: EditFunction = (content) => content
        makeApi(other).addRisuScriptHandler(OUTPUT, otherHandler)
        makeApi(running).addRisuScriptHandler(OUTPUT, handlerFn)

        await loadV3Plugins([])

        expect(scriptHandlers.editoutput.has(otherHandler)).toBe(true)
    })

    test('R-S6: unloading a plugin removes its own handler and only that one', async () => {
        const running = makePlugin()
        await executePluginV3(running)
        const other = makePlugin()
        const otherHandler: EditFunction = (content) => content
        makeApi(other).addRisuScriptHandler(OUTPUT, otherHandler)
        makeApi(running).addRisuScriptHandler(OUTPUT, handlerFn)

        await loadV3Plugins([])

        expect(scriptHandlers.editoutput.has(handlerFn)).toBe(false)
        expect(scriptHandlers.editoutput.size).toBe(1)
    })
})

//#endregion

//#region real SandboxHost for the mutation observer

type Msg = Record<string, unknown>

async function makeRealHostRig(plugin: RisuPlugin) {
    const { SandboxHost } = await vi.importActual<typeof import('./factory')>('./factory')
    const host = new SandboxHost(makeApi(plugin))
    const container = document.createElement('div')
    document.body.appendChild(container)
    host.run(container, '')
    const win = (container.querySelector('iframe') as HTMLIFrameElement).contentWindow as Window
    const posted: Msg[] = []
    vi.spyOn(win, 'postMessage').mockImplementation(((message: Msg) => {
        posted.push(message)
    }) as unknown as typeof win.postMessage)
    let counter = 0
    const settle = async () => {
        for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0))
    }
    const request = async (data: Msg) => {
        const reqId = `r${++counter}`
        const event = new MessageEvent('message', { data: { ...data, reqId } })
        Object.defineProperty(event, 'source', { value: win })
        window.dispatchEvent(event)
        await settle()
        const response = posted.find((m) => m.type === 'RESPONSE' && m.reqId === reqId)
        if (!response) throw new Error('no RESPONSE for ' + reqId)
        if (response.error) throw new Error(String(response.error))
        return response.result as { id: string } & Record<string, unknown>
    }
    return { host, posted, request, settle }
}

describe('mutation observer records', () => {
    test('R6: the callback receives remote references and a record exposes the removed element nodes', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => {})
        const rig = await makeRealHostRig(makePlugin())
        let observerId = ''
        try {
            const root = await rig.request({ type: 'CALL_ROOT', method: 'getRootDocument', args: [] })
            const observer = await rig.request({
                type: 'CALL_ROOT',
                method: 'createMutationObserver',
                args: [{ __type: 'CALLBACK_REF', id: 'cb_mutation' }],
            })
            observerId = observer.id
            await rig.request({
                type: 'CALL_INSTANCE',
                id: observer.id,
                method: 'observe',
                args: [{ __type: 'REMOTE_REF', id: root.id }, { childList: true, subtree: true }],
            })

            const element = document.createElement('div')
            const text = document.createTextNode('text')
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
            document.body.append(element, text, svg)
            await rig.settle()
            element.remove()
            text.remove()
            svg.remove()
            await rig.settle()

            const invokes = rig.posted.filter((m) => m.type === 'INVOKE_CALLBACK') as { args: unknown[] }[]
            expect(invokes).toHaveLength(2)
            const removalArg = invokes[1].args[0] as { __type?: string, id: string }
            expect(removalArg.__type).toBe('REMOTE_REF')

            const record = await rig.request({ type: 'CALL_INSTANCE', id: removalArg.id, method: 'at', args: [0] })
            const removed = await rig.request({ type: 'CALL_INSTANCE', id: record.id, method: 'getRemovedNodes', args: [] })
            const added = await rig.request({ type: 'CALL_INSTANCE', id: record.id, method: 'getAddedNodes', args: [] })
            // Only the HTMLElement counts: the text node and the SVG element are excluded.
            expect(await rig.request({ type: 'CALL_INSTANCE', id: removed.id, method: 'length', args: [] })).toBe(1)
            expect(await rig.request({ type: 'CALL_INSTANCE', id: added.id, method: 'length', args: [] })).toBe(0)
        } finally {
            // A live observer would report the teardown's DOM removals after the
            // test's globals are gone.
            if (observerId) await rig.request({ type: 'CALL_INSTANCE', id: observerId, method: 'disconnect', args: [] })
            rig.host.terminate()
        }
    })
})

describe('same-plugin call gate wiring', () => {
    test('G2: the host is built with the plugin call gate, which waits for the plugin write and never gates the write methods', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const gate = hostedGates[hostedGates.length - 1] as CallGate
        expect(typeof gate).toBe('function')
        expect(gate('CALL_ROOT', 'getDatabase')).toBeNull()

        let release: () => void = () => {}
        const held = new Promise<void>((resolve) => { release = resolve })
        const write = withWriteTurn(plugin.name, () => held)

        expect(gate('CALL_ROOT', 'getDatabase')).toBeInstanceOf(Promise)
        expect(gate('CALL_INSTANCE', 'getItem')).toBeInstanceOf(Promise)
        expect(gate('CALL_ROOT', 'setDatabase')).toBeNull()
        expect(gate('CALL_ROOT', 'setDatabaseLite')).toBeNull()

        release()
        await write
        expect(gate('CALL_ROOT', 'getDatabase')).toBeNull()
    })
})

describe('overlapping loads', () => {
    test('S10b: a plugin switched off while an older load is still unloading is not running once both loads settle', async () => {
        const plugin = makePlugin()
        const window = await openUnloadWindow(plugin, [plugin])

        await loadV3Plugins([])
        await window.finish()

        expect(getV3PluginInstance(plugin.name)).toBeUndefined()
    })

    test('S10a: two overlapping loads of the same plugin leave one instance of it (compatibility guard, holds before and after)', async () => {
        const plugin = makePlugin()
        const hostCountBefore = hostedApis.length
        const window = await openUnloadWindow(plugin, [plugin])
        const hostCountAfterFirst = hostedApis.length

        await loadV3Plugins([plugin])
        await window.finish()

        expect(hostedApis.length - hostCountAfterFirst).toBe(1)
        expect(hostCountAfterFirst - hostCountBefore).toBe(1)
        expect(getV3PluginInstance(plugin.name)).toBeDefined()
    })
})

//#endregion

//#region slow-plugin warning switch

/**
 * A real `SandboxHost` built from the health arguments `executePluginV3` passed, so the wiring to the database
 * switch is the shipped one. The guest is never started: it says it is ready and then answers no ping. Clocks are
 * manual and the timers fake.
 */
describe('slow-plugin warning switch', () => {
    let clock = 0
    let host: import('./factory').SandboxHost | null = null

    beforeEach(() => {
        clock = 1000
        slowToastMock.mockReset()
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
        vi.spyOn(performance, 'now').mockImplementation(() => clock)
        vi.spyOn(Date, 'now').mockImplementation(() => clock)
        vi.spyOn(console, 'log').mockImplementation(() => {})
    })
    afterEach(() => {
        host?.terminate()
        host = null
        vi.useRealTimers()
        DBState.db = {} as unknown as Database
    })

    async function hungPlugin(db: Partial<Database>) {
        DBState.db = db as Database
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const [onHealth, isHealthOn] = hostedHealth[hostedHealth.length - 1] as [((event: HeartbeatEvent) => void) | undefined, (() => boolean) | undefined]
        const { SandboxHost } = await vi.importActual<typeof import('./factory')>('./factory')
        host = new SandboxHost({}, undefined, onHealth, isHealthOn)
        const container = document.createElement('div')
        document.body.appendChild(container)
        host.run(container, '')
        const win = (container.querySelector('iframe') as HTMLIFrameElement).contentWindow as Window
        const posted: Msg[] = []
        vi.spyOn(win, 'postMessage').mockImplementation(((message: Msg) => {
            posted.push(message)
        }) as unknown as typeof win.postMessage)
        const ready = new MessageEvent('message', { data: { type: 'HEARTBEAT_READY' } })
        Object.defineProperty(ready, 'source', { value: win })
        window.dispatchEvent(ready)
        const pings = () => posted.filter((m) => m.type === 'HEARTBEAT_PING').length
        return { plugin, pings }
    }

    async function elapse(ms: number) {
        for (let done = 0; done < ms; done += 100) {
            clock += 100
            await vi.advanceTimersByTimeAsync(100)
        }
    }

    // reproducer: red when the switch is not consulted
    test.each([{}, { pluginSlowNotice: false }])('a hung plugin gets no ping and no toast while the switch is off: %j', async (db) => {
        const rig = await hungPlugin(db)
        await elapse(90000)
        expect(rig.pings()).toBe(0)
        expect(slowToastMock).not.toHaveBeenCalled()
    })

    // compatibility guard: passes before and after
    test('with the switch on, a hung plugin is named in one toast', async () => {
        const rig = await hungPlugin({ pluginSlowNotice: true })
        await elapse(90000)
        expect(slowToastMock).toHaveBeenCalledTimes(1)
        expect(String(slowToastMock.mock.calls[0][0].text)).toContain(rig.plugin.name)
    })

    // reproducer: red when the switch is read once, or ignored
    test('a running plugin follows the switch: off, on, off and on again', async () => {
        await hungPlugin({})
        await elapse(20000)
        expect(slowToastMock).toHaveBeenCalledTimes(0)
        DBState.db.pluginSlowNotice = true
        await elapse(10000)
        expect(slowToastMock).toHaveBeenCalledTimes(1)
        DBState.db.pluginSlowNotice = false
        await elapse(70000)
        expect(slowToastMock).toHaveBeenCalledTimes(1)
        DBState.db.pluginSlowNotice = true
        await elapse(10000)
        expect(slowToastMock).toHaveBeenCalledTimes(2)
    })
})

//#endregion
