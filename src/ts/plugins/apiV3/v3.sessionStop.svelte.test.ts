// @vitest-environment jsdom

/**
 * "Stop for this session" in `v3.svelte.ts`, through the real `SandboxHost`: the guest is never run, its API calls are
 * dispatched by hand from its own window and the messages sent to it are recorded.
 *
 * Labels: R = regression reproducer (stopping does not exist on the base), G = guard. The module-mock set is that of
 * `v3.lifecycle.svelte.test.ts`; each scenario uses its own plugin names and scripts, because the session permission
 * cache is keyed by the script hash.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable, get } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'
import type { RisuPlugin, PluginV2ProviderArgument } from '../plugins.svelte'

//#region module mocks

const replacers = vi.hoisted(() => new Set<unknown>())
const mcp = vi.hoisted(() => new Map<string, { getToolList: () => Promise<unknown>, callTool: (name: string, args: unknown) => Promise<unknown> }>())
const recorded = vi.hoisted(() => [] as string[][])
const memStore = new Map<string, unknown>()

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async (key: string) => memStore.get(key) ?? null),
            setItem: vi.fn(async (key: string, value: unknown) => { memStore.set(key, value) }),
            removeItem: vi.fn(async (key: string) => { memStore.delete(key) }),
        }),
    },
}))

vi.mock(import('../pluginBootGuard'), () => ({
    recordPluginsStarting: vi.fn(async (names: string[]) => { recorded.push(names) }),
    watchPluginFrame: vi.fn(),
}) as unknown as typeof import('../pluginBootGuard'))

vi.mock(import('../plugins.svelte'), () => ({
    allowedDbKeys: [],
    customProviderStore: writable([] as string[]),
    getV2PluginAPIs: () => ({
        safeLocalStorage: {},
        addRisuReplacer: (_name: string, func: unknown) => { replacers.add(func) },
        removeRisuReplacer: (_name: string, func: unknown) => { replacers.delete(func) },
    }),
    handlePluginInstallViaPlugin: vi.fn(),
    pluginV2: {
        providers: new Map(),
        providerOptions: new Map(),
        chatOutput: new Set(),
        editinput: new Set(),
        editoutput: new Set(),
        editprocess: new Set(),
        editdisplay: new Set(),
    },
}) as unknown as typeof import('../plugins.svelte'))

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

vi.mock(import('../../util'), () => ({
    sleep: vi.fn(async () => {}),
}) as unknown as typeof import('../../util'))

vi.mock(import('../../alert'), () => ({
    alertConfirm: vi.fn(async () => true),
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
    registeredCustomPluginMCPs: mcp,
    registerMCPModule: vi.fn(async (arg: { identifier: string }, getToolList: () => Promise<unknown>, callTool: (name: string, args: unknown) => Promise<unknown>) => {
        mcp.set(arg.identifier, { getToolList, callTool })
    }),
    unregisterMCPModule: vi.fn(async (identifier: string) => { mcp.delete(identifier) }),
}) as unknown as typeof import('../../process/mcp/pluginmcp'))

vi.mock(import('../../process/coldstorage.svelte'), () => ({
    setColdStorageItem: vi.fn(),
    readColdStorageItem: vi.fn(),
}) as unknown as typeof import('../../process/coldstorage.svelte'))

vi.mock(import('../../process/files/inlays'), () => ({
    getInlayAsset: vi.fn(),
}) as unknown as typeof import('../../process/files/inlays'))

vi.mock(import('../../translator/translator'), () => ({
    getLLMCache: vi.fn(),
    searchLLMCache: vi.fn(),
}) as unknown as typeof import('../../translator/translator'))

vi.mock(import('../../parser/parser.svelte'), () => ({
    hasher: vi.fn(async (data: Uint8Array) => `hash:${new TextDecoder().decode(data)}`),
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

import { language } from 'src/lang'
import { resetToastHostForTests, toastHost } from '../../toast/toastHost.svelte'
import { DBState } from '../../stores.svelte'
import { awaitPluginHook, notePluginReload, PluginsReloadedError, sendBlockedByReload, sendEndedByReload, stampSendStart, watchPluginReload } from '../pluginReload'
import { sleep } from '../../util'
import { customProviderStore, pluginV2 } from '../plugins.svelte'
import { isPluginStopped, resetStoppedPluginsForTest } from '../pluginSessionStop'
import { pluginHealthNotifier } from './pluginHealthNotice'
import { getV3PluginInstance, loadV3Plugins, stopV3PluginForSession } from './v3.svelte'

// jsdom has no iframe `sandbox` token list; `SandboxHost.run` only adds tokens to it.
if (!('sandbox' in HTMLIFrameElement.prototype)) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'sandbox', {
        configurable: true,
        get() { return { add() {} } },
    })
}

type Msg = Record<string, unknown>

let scenario = 0

function makePlugin(): RisuPlugin {
    scenario += 1
    return {
        name: `stop-plugin-${scenario}`,
        script: `script-stop-${scenario}`,
        arguments: {},
        realArg: {},
        customLink: [],
        argMeta: {},
    }
}

const ref = (id: string) => ({ __type: 'CALLBACK_REF', id })

const settle = async () => {
    for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

/** Loads the plugins and returns one handle per plugin on its page: calls made from it, and what it was sent. */
async function start(...plugins: RisuPlugin[]) {
    const before = new Set(document.querySelectorAll('iframe'))
    await loadV3Plugins(plugins)
    const frames = [...document.querySelectorAll('iframe')].filter((frame) => !before.has(frame))
    expect(frames).toHaveLength(plugins.length)
    return frames.map((frame) => {
        const win = frame.contentWindow as Window
        const posted: Msg[] = []
        vi.spyOn(win, 'postMessage').mockImplementation(((message: Msg) => {
            posted.push(message)
        }) as unknown as typeof win.postMessage)
        let counter = 0
        const request = async (data: Msg) => {
            const reqId = `r${++counter}`
            const event = new MessageEvent('message', { data: { ...data, reqId } })
            Object.defineProperty(event, 'source', { value: win })
            window.dispatchEvent(event)
            await settle()
            const response = posted.find((m) => m.type === 'RESPONSE' && m.reqId === reqId)
            if (!response) throw new Error('no RESPONSE for ' + reqId)
            if (response.error) throw new Error(String(response.error))
            return response.result as { id: string }
        }
        const call = (method: string, ...args: unknown[]) => request({ type: 'CALL_ROOT', method, args })
        const invoked = () => posted.filter((m) => m.type === 'INVOKE_CALLBACK').length
        return { request, call, invoked }
    })
}

const providerArg: PluginV2ProviderArgument = {
    prompt_chat: [], frequency_penalty: 0, min_p: 0, presence_penalty: 0, repetition_penalty: 0,
    top_k: 0, top_p: 0, temperature: 0, mode: 'v3', max_tokens: 0,
}

beforeEach(() => {
    memStore.clear()
    replacers.clear()
    mcp.clear()
    recorded.length = 0
    pluginV2.providers.clear()
    pluginV2.providerOptions.clear()
    customProviderStore.set([])
    resetStoppedPluginsForTest()
    resetToastHostForTests()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('ImageBitmap', class {})
})

afterEach(async () => {
    await loadV3Plugins([])
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('requests waiting on a stopped plugin', () => {
    test('R3: a pending replacer gives the request back unchanged', async () => {
        const plugin = makePlugin()
        const [page] = await start(plugin)
        await page.call('addRisuReplacer', 'beforeRequest', ref('replacer'))
        const [replacer] = [...replacers] as ((content: unknown, mode: string) => Promise<unknown>)[]
        const messages = [{ role: 'user', content: 'hello' }]

        const pending = replacer(messages, 'model')
        expect(page.invoked()).toBe(1)
        await stopV3PluginForSession(plugin.name)

        await expect(pending).resolves.toBe(messages)
    })

    test('R3: a pending provider fails without retry, and so does one asked after the stop', async () => {
        const plugin = makePlugin()
        const [page] = await start(plugin)
        await page.call('addProvider', 'stop-model', ref('provider'))
        const provider = pluginV2.providers.get('stop-model')!
        const failure = { success: false, content: language.pluginsPage.stoppedReply, noRetry: true }

        const pending = provider({ ...providerArg })
        await vi.waitFor(() => expect(page.invoked()).toBe(1))
        await stopV3PluginForSession(plugin.name)

        await expect(pending).resolves.toEqual(failure)
        await expect(provider({ ...providerArg })).resolves.toEqual(failure)
    })

    test('R3: a stopped MCP client lists no tools and tells the model the result is unknown', async () => {
        const plugin = makePlugin()
        const [page] = await start(plugin)
        await page.call('registerMCP', { identifier: 'plugin:stop', name: 'n', version: '1', description: 'd' }, ref('list'), ref('call'))
        const client = mcp.get('plugin:stop')!

        const list = client.getToolList()
        const call = client.callTool('tool', {})
        expect(page.invoked()).toBe(2)
        await stopV3PluginForSession(plugin.name)

        await expect(list).resolves.toEqual([])
        await expect(call).resolves.toEqual([{ type: 'text', text: 'The plugin that provides this tool was stopped before it returned a result. The tool may or may not have run.' }])
    })
})

describe('the stop', () => {
    test('R5: unloads that plugin only, with its provider and its DOM listeners', async () => {
        const stopped = makePlugin()
        const other = makePlugin()
        const [a, b] = await start(stopped, other)
        const added = vi.spyOn(document, 'addEventListener')
        for (const [page, name] of [[a, 'a'], [b, 'b']] as const) {
            await page.call('addProvider', `model-${name}`, ref(`provider-${name}`))
            const root = await page.call('getRootDocument')
            await page.request({ type: 'CALL_INSTANCE', id: root.id, method: 'addEventListener', args: ['click', ref(`click-${name}`)] })
        }
        const [mine, theirs] = added.mock.calls.filter(([type]) => type === 'click').map(([, listener]) => listener)
        const removed = vi.spyOn(document, 'removeEventListener')

        await stopV3PluginForSession(stopped.name)

        expect(getV3PluginInstance(stopped.name)).toBeUndefined()
        expect(getV3PluginInstance(other.name)).toBeDefined()
        expect(get(customProviderStore)).toEqual(['model-b'])
        const gone = removed.mock.calls.filter(([type]) => type === 'click').map(([, listener]) => listener)
        expect(gone).toContain(mine)
        expect(gone).not.toContain(theirs)
        document.body.click()
        expect(b.invoked()).toBe(1)
    })

    test('R5: a reload neither starts it nor records it as starting', async () => {
        const stopped = makePlugin()
        const other = makePlugin()
        await start(stopped, other)
        await stopV3PluginForSession(stopped.name)
        recorded.length = 0

        await loadV3Plugins([{ ...stopped }, { ...other }])

        expect(getV3PluginInstance(stopped.name)).toBeUndefined()
        expect(getV3PluginInstance(other.name)).toBeDefined()
        expect(recorded).toEqual([[other.name]])
        expect(isPluginStopped(stopped)).toBe(true)
    })

    test('R5: a reload that starts while the stop is still unloading leaves it out', async () => {
        const plugin = makePlugin()
        const [page] = await start(plugin)
        await page.call('onUnload', ref('unload'))
        let release: () => void = () => {}
        vi.mocked(sleep).mockImplementationOnce(() => new Promise<void>((resolve) => { release = resolve }))

        const stopping = stopV3PluginForSession(plugin.name)
        await loadV3Plugins([plugin])
        release()
        await stopping

        expect(getV3PluginInstance(plugin.name)).toBeUndefined()
    })

    test('R5: dropping it from the list and loading it again starts it', async () => {
        const plugin = makePlugin()
        await start(plugin)
        await stopV3PluginForSession(plugin.name)

        await loadV3Plugins([])
        await loadV3Plugins([plugin])

        expect(getV3PluginInstance(plugin.name)).toBeDefined()
        expect(isPluginStopped(plugin)).toBe(false)
    })

    test('R5: a new script starts it', async () => {
        const plugin = makePlugin()
        await start(plugin)
        await stopV3PluginForSession(plugin.name)

        await loadV3Plugins([{ ...plugin, script: plugin.script + ' edited' }])

        expect(getV3PluginInstance(plugin.name)).toBeDefined()
    })

    test('G: stopping a plugin that is not running does nothing', async () => {
        const plugin = makePlugin()

        await expect(stopV3PluginForSession(plugin.name)).resolves.toBeUndefined()
        await loadV3Plugins([plugin])

        expect(getV3PluginInstance(plugin.name)).toBeDefined()
    })

    test('R9: the action of the slow notice stops the plugin that is slow', async () => {
        const plugin = makePlugin()
        DBState.db = { pluginSlowNotice: true } as unknown as Database
        let clock = 1000
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
        vi.spyOn(performance, 'now').mockImplementation(() => clock)
        vi.spyOn(Date, 'now').mockImplementation(() => clock)
        try {
            await start(plugin)
            const win = getV3PluginInstance(plugin.name)!.host
            expect(win).toBeDefined()
            const frame = [...document.querySelectorAll('iframe')].at(-1)!
            const ready = new MessageEvent('message', { data: { type: 'HEARTBEAT_READY' } })
            Object.defineProperty(ready, 'source', { value: frame.contentWindow })
            window.dispatchEvent(ready)
            for (let done = 0; done < 90000 && toastHost.visible.length === 0; done += 100) {
                clock += 100
                await vi.advanceTimersByTimeAsync(100)
            }
            expect(toastHost.visible).toHaveLength(1)

            const pressed = toastHost.activate(toastHost.visible[0].id)
            await vi.advanceTimersByTimeAsync(2000)
            await pressed

            expect(getV3PluginInstance(plugin.name)).toBeUndefined()
        } finally {
            vi.useRealTimers()
            DBState.db = {} as unknown as Database
        }
    })

    test('R10: a reload ends a wait on a hook, from the moment it begins', async () => {
        const plugin = makePlugin()
        const [page] = await start(plugin)
        await page.call('addRisuReplacer', 'beforeRequest', ref('replacer'))
        const [replacer] = [...replacers] as ((content: unknown, mode: string) => Promise<unknown>)[]
        const waiting = awaitPluginHook(undefined, () => replacer([], 'model'))
        const failed = expect(waiting).rejects.toBeInstanceOf(PluginsReloadedError)
        const reloaded = watchPluginReload()

        const loading = loadV3Plugins([plugin])

        expect(reloaded()).toBe(true)
        await loading
        await failed
    })

    test('G: a stop, and a first load with nothing running, are not reloads', async () => {
        const plugin = makePlugin()
        const atBoot = watchPluginReload()
        const [page] = await start(plugin)
        expect(atBoot()).toBe(false)
        await page.call('addRisuReplacer', 'beforeRequest', ref('replacer'))
        const [replacer] = [...replacers] as ((content: unknown, mode: string) => Promise<unknown>)[]
        const messages: unknown[] = []
        const waiting = awaitPluginHook(undefined, () => replacer(messages, 'model'))

        await stopV3PluginForSession(plugin.name)

        await expect(waiting).resolves.toBe(messages)
        expect(atBoot()).toBe(false)
    })

    test('R23: a send that had started is blocked by a reload of a running plugin, and not cut off', async () => {
        const plugin = makePlugin()
        await start(plugin)
        const signal = new AbortController().signal
        stampSendStart(signal)
        expect(sendBlockedByReload(signal)).toBe(false)

        await loadV3Plugins([plugin])

        expect(sendBlockedByReload(signal)).toBe(true)
        expect(sendEndedByReload(signal)).toBe(false)
    })

    test('R25: the origin object of a send that had started is blocked too, and an unstamped origin is not', async () => {
        const plugin = makePlugin()
        await start(plugin)
        const origin = { chaId: 'c', chatId: 'chat' }
        stampSendStart(origin)
        expect(sendBlockedByReload(undefined, origin)).toBe(false)

        await loadV3Plugins([plugin])

        expect(sendBlockedByReload(undefined, origin)).toBe(true)
        expect(sendBlockedByReload(undefined, { ...origin })).toBe(false)
    })

    test('G: a load with nothing running and a stop block no send', async () => {
        const plugin = makePlugin()
        const signal = new AbortController().signal
        stampSendStart(signal)

        await start(plugin)
        await stopV3PluginForSession(plugin.name)

        expect(sendBlockedByReload(signal)).toBe(false)
    })

    test('G: a second stamp keeps the first, and a stamp inherits the start of its caller', () => {
        const caller = new AbortController().signal
        const own = new AbortController().signal
        const inherited = new AbortController().signal
        const fresh = new AbortController().signal
        stampSendStart(caller)
        stampSendStart(own)
        notePluginReload()

        stampSendStart(own)
        stampSendStart(inherited, caller)
        stampSendStart(fresh, new AbortController().signal)

        expect(sendBlockedByReload(own)).toBe(true)
        expect(sendBlockedByReload(inherited)).toBe(true)
        expect(sendBlockedByReload(fresh)).toBe(false)
    })

    test('R6: a reload dismisses the slow notice of each plugin it unloads', async () => {
        const plugin = makePlugin()
        await start(plugin)
        pluginHealthNotifier(plugin.name, async () => {})({ state: 'slow', rttMs: null })
        expect(toastHost.visible).toHaveLength(1)

        await loadV3Plugins([plugin])

        expect(toastHost.visible).toHaveLength(0)
    })
})
