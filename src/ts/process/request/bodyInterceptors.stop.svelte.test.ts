// @vitest-environment jsdom

/**
 * What goes out when a plugin stops, or the plugins reload, while a request waits on a plugin hook. Drives the real
 * `requestChatData`, `globalFetch`, the body-interceptor loop, the OpenAI provider and `callMCPTool`, with hooks that
 * are callbacks of real `SandboxHost`s whose pages never answer. Mocked: the page's `fetch` (a fake that records what
 * it is sent), the platform packages, the stores, the plugin registrations and the tool authorization.
 *
 * A reload is what `loadV3Plugins` does to a running plugin: it raises the counter, removes the registrations and
 * terminates the host. A Stop does the last two only.
 *
 * R = regression reproducer, G = guard.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'
import type { requestDataResponse } from './request'
import '../../polyfill'
//#region module mocks

const h = vi.hoisted(() => ({
    interceptors: [] as Array<{ id: string, callback: (body: unknown, type: string) => Promise<unknown> }>,
    sent: [] as string[],
    replies: [] as unknown[],
    mcpEntries: [] as Array<{ url: string, moduleId: string, moduleName: string }>,
    plugin: {
        editdisplay: new Set(), editoutput: new Set(), editprocess: new Set(), editinput: new Set(), chatOutput: new Set(),
        replacerbeforeRequest: new Set<(...args: unknown[]) => Promise<unknown>>(),
        replacerafterRequest: new Set<(...args: unknown[]) => Promise<unknown>>(),
        providers: new Map<string, (...args: unknown[]) => Promise<unknown>>(),
        providerOptions: new Map(),
    },
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}), keys: vi.fn(async () => []) }) } }))
vi.mock('@tauri-apps/api/core', () => ({ convertFileSrc: vi.fn((p: string) => p), invoke: vi.fn() }))
vi.mock('@tauri-apps/api/path', () => ({ appDataDir: vi.fn(async () => '/appdata'), join: vi.fn(async (...p: string[]) => p.join('/')), basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/plugin-shell', () => ({ open: vi.fn(async () => {}), Command: { create: () => { throw new Error('no program may start here') } } }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: vi.fn() }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: vi.fn(async () => null), open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => vi.fn()) }))
vi.mock('src/ts/vendor/streamSaver', () => ({ default: { useBlobFallback: false, createWriteStream: () => ({}) } }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
vi.mock('../../storage/characterSaveMarks', () => ({ markCharacterForSave: vi.fn(), installCharacterSaveMarks: vi.fn(), appendIfAbsent: vi.fn() }))

vi.mock('../../stores.svelte', () => ({
    DBState: { db: {} },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    botMakerMode: writable(false), LoadingStatusState: { text: '' }, savingStoppedReason: writable(null),
    frozenSaveKeysStore: writable([]), peerWaitingStatus: writable(null), MobileGUI: writable(false), loadedStore: writable(false),
    bodyIntercepterStore: h.interceptors,
}))

vi.mock('../../alert', () => ({
    alertError: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(),
    alertMd: vi.fn(), waitAlert: vi.fn(async () => {}), alertNormalWait: vi.fn(), alertAddCharacter: vi.fn(),
}))

vi.mock('../../storage/nodeStorage', () => ({ getNodeServerProxyAuth: vi.fn(async () => null) }))
vi.mock('../../update', () => ({ checkRisuUpdate: vi.fn(async () => {}) }))
vi.mock('../../plugins/plugins.svelte', () => ({ loadPlugins: vi.fn(async () => {}), pluginV2: h.plugin, pluginProcess: vi.fn(), customProviderStore: writable([]) }))
vi.mock('../../characterCards', () => ({ characterURLImport: vi.fn(), hubURL: 'https://example.invalid' }))
vi.mock('../../storage/dbChangeEffects.svelte', () => ({ registerDbChangeEffects: vi.fn() }))
vi.mock('../../storage/autoStorage', () => ({ AutoStorage: class { async getItem() { return null } async setItem() {} async keys() { return [] as string[] } async removeItem() {} } }))
vi.mock('../../gui/animation', () => ({ updateAnimationSpeed: vi.fn() }))
vi.mock('../../gui/colorscheme', () => ({ updateColorScheme: vi.fn(), updateTextThemeAndCSS: vi.fn() }))
vi.mock('../../observer.svelte', () => ({ startObserveDom: vi.fn() }))
vi.mock('../../gui/guisize', () => ({ updateGuisize: vi.fn() }))
vi.mock('../../hotkey', () => ({ initMobileGesture: vi.fn() }))
vi.mock('../modules', () => ({ moduleUpdate: vi.fn(async () => {}), getModuleMcps: () => [], getModuleMcpEntries: () => h.mcpEntries }))
vi.mock('../coldstorage.svelte', () => ({ getColdStorageItem: vi.fn() }))

vi.mock('../../tokenizer', () => ({
    ChatTokenizer: class { constructor(_a: number, _b: string) {} async tokenizeChat() { return 1 } },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)), tokenizeNum: vi.fn(async () => [] as number[]),
}))

vi.mock('../../characters', () => ({ createBlankChar: vi.fn(() => ({ name: '', chaId: '' })), getCharImage: vi.fn(), updateLorebooks: vi.fn((v: unknown) => v) }))
vi.mock('../command', () => ({ processMultiCommand: vi.fn(async () => {}) }))
vi.mock('../files/inlays', () => ({
    getInlayAsset: vi.fn(), getInlayAssetBlob: vi.fn(async () => undefined), writeInlayImage: vi.fn(async () => 'x'), supportsInlayImage: vi.fn(() => false),
    saveInlayedSignature: vi.fn(), setInlayAsset: vi.fn(),
}))
vi.mock('../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../tts', () => ({ sayTTS: vi.fn() }))
vi.mock('../triggers', () => ({ runTrigger: vi.fn(async () => null) }))
// The tool call is allowed without asking; everything from there to the plugin's client is real.
vi.mock('../mcp/toolAuthorize', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../mcp/toolAuthorize')>()),
    authorizeToolCall: vi.fn(async () => undefined),
}))
vi.mock('../utility/workspace/workspaceModel.svelte', () => ({ hasWorkspace: vi.fn(() => false) }))
vi.mock('../utility/workspace/instructionSources', () => ({ buildWorkspaceInstructions: vi.fn(async () => ({ text: '' })) }))

vi.mock('../../util', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../util')>()),
    sleep: async () => {},
}))

vi.mock('../../storage/database.svelte', async () => {
    const stores = await import('../../stores.svelte')
    const state = stores.DBState as unknown as { db: object }
    return {
        appVer: '0.0.0', appSubVer: '', presetTemplate: {}, defaultSdDataFunc: vi.fn(() => ({})), changeToPreset: vi.fn(), setCurrentChat: vi.fn(), setDatabase: vi.fn(),
        getDatabase: vi.fn(() => state.db), getCurrentCharacter: vi.fn(() => ({ type: 'group' })), getCurrentChat: vi.fn(() => undefined),
    }
})
//#endregion

import { language } from 'src/lang'
import { SandboxHost } from '../../plugins/apiV3/factory'
import { answerWhenStopped } from '../../plugins/apiV3/callbackStopAnswers'
import { PluginsReloadedError, endSendForReload, notePluginReload, stampSendStart } from '../../plugins/pluginReload'
import { createRunSubject } from '../chatOrigin'
import { notifyBodyInterceptors, runBodyInterceptors } from './bodyInterceptors'
import { suppressInterceptorsFor } from './interceptorSuppression'
import { registerMCPModule, unregisterMCPModule } from '../mcp/pluginmcp'

type Callback = (...args: unknown[]) => Promise<unknown>

// jsdom has no iframe `sandbox` token list; `SandboxHost.run` only adds tokens to it.
if (!('sandbox' in HTMLIFrameElement.prototype)) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'sandbox', {
        configurable: true,
        get() { return { add() {} } },
    })
}

let requestChatData: typeof import('./request').requestChatData
let globalApi: typeof import('../../globalApi.svelte')
let DBState: { db: Database }
const realFetch = globalThis.fetch

beforeAll(async () => {
    DBState = (await import('../../stores.svelte')).DBState as unknown as { db: Database }
    requestChatData = (await import('./request')).requestChatData
    globalApi = await import('../../globalApi.svelte')
}, 60000)

const reply = (content: string) => ({ choices: [{ message: { content } }] })
const toolReply = { choices: [{ message: { content: '', tool_calls: [{ id: 't1', type: 'function', function: { name: 'plug_tool', arguments: '{}' } }] }, finish_reason: 'tool_calls' }] }

beforeEach(() => {
    h.sent.length = 0
    h.replies.length = 0
    h.mcpEntries.length = 0
    h.interceptors.length = 0
    h.plugin.replacerbeforeRequest.clear()
    h.plugin.replacerafterRequest.clear()
    h.plugin.providers.clear()
    DBState.db = {
        aiModel: 'gpt4o', subModel: 'gpt4o', characters: [], enabledModules: [], modules: [],
        fallbackModels: { model: ['gpt4o'] }, requestRetrys: 2, temperature: 80, maxResponse: 100, maxContext: 4000,
        genTime: 1, useStreaming: false, openAIKey: 'sk-test', banCharacterset: [], customModels: [],
        personas: [], selectedPersona: 0, username: 'u',
    } as unknown as Database
    globalThis.safeStructuredClone = structuredClone
    // jsdom lacks it, and the host tests each posted value against it.
    vi.stubGlobal('ImageBitmap', class {})
    globalThis.fetch = vi.fn(async (_url: string, init: { body?: unknown }) => {
        h.sent.push(typeof init.body === 'string' ? init.body : init.body instanceof Uint8Array ? new TextDecoder().decode(init.body) : '')
        return new Response(JSON.stringify(h.replies.shift() ?? reply('sent')), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }) as unknown as typeof fetch
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(async () => {
    globalThis.fetch = realFetch
    await unregisterMCPModule('plugin:t')
    await unregisterMCPModule('plugin:list')
    await unregisterMCPModule('plugin:t2')
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

/** A plugin page that never answers, with the callbacks it handed over. */
async function plugin(ids: string[]) {
    const kept: Callback[] = []
    const host = new SandboxHost({ keep: (callback: Callback) => { kept.push(callback) } })
    const container = document.createElement('div')
    document.body.appendChild(container)
    host.run(container, '')
    const win = (container.querySelector('iframe') as HTMLIFrameElement).contentWindow as Window
    const posted: { type?: string }[] = []
    vi.spyOn(win, 'postMessage').mockImplementation(((message: { type?: string }) => {
        posted.push(message)
    }) as unknown as typeof win.postMessage)
    for (const id of ids) {
        const event = new MessageEvent('message', { data: { type: 'CALL_ROOT', method: 'keep', reqId: `r-${id}`, args: [{ __type: 'CALLBACK_REF', id }] } })
        Object.defineProperty(event, 'source', { value: win })
        window.dispatchEvent(event)
    }
    await vi.waitFor(() => expect(kept).toHaveLength(ids.length))
    const waiting = async (count = 1) => vi.waitFor(() => expect(posted.filter((message) => message.type === 'INVOKE_CALLBACK')).toHaveLength(count))
    return { host, kept, waiting }
}

/** What a plugin change does: the counter rises, the registrations go, the page is torn down. */
function reload(host: SandboxHost) {
    notePluginReload()
    h.interceptors.length = 0
    h.plugin.replacerbeforeRequest.clear()
    h.plugin.replacerafterRequest.clear()
    h.plugin.providers.clear()
    for (const id of ['plugin:t', 'plugin:t2', 'plugin:list']) void unregisterMCPModule(id)
    host.terminate()
}

const interceptor = (id: string, callback: Callback) => h.interceptors.push({ id, callback })

const ended: requestDataResponse = { type: 'fail', result: language.pluginsPage.reloadEndedSend, endsTurn: true }

const send = (signal: AbortSignal, extra: Partial<Parameters<typeof requestChatData>[0]> = {}) =>
    requestChatData({ formated: [{ role: 'user', content: 'hello' }], bias: {}, tools: [], ...extra }, 'model', signal)

describe('a body interceptor that is being awaited', () => {
    test('R8: stopping it still runs the next one', async () => {
        const first = await plugin(['a'])
        const second = vi.fn(async (body: unknown) => `${body}-second`)
        const removeFirst = () => { h.interceptors.splice(0, 1); first.host.terminate() }
        interceptor('a', first.kept[0])
        interceptor('b', second)

        const running = runBodyInterceptors('body', 'k', new AbortController().signal)
        await first.waiting()
        removeFirst()

        await expect(running).resolves.toEqual({ settled: true, value: 'body-second' })
        expect(second).toHaveBeenCalledTimes(1)
    })

    test('G: an interceptor that throws is logged and skipped, and ends nothing', async () => {
        interceptor('broken', async () => { throw new Error('broken') })
        interceptor('ok', async () => 'changed')

        await expect(runBodyInterceptors('body', 'k', new AbortController().signal)).resolves.toEqual({ settled: true, value: 'changed' })
    })

    test('R11: a send a reload ended calls no further request, also with nothing registered', async () => {
        const first = await plugin(['a'])
        interceptor('a', first.kept[0])
        const signal = new AbortController().signal

        const running = runBodyInterceptors('body', 'k', signal)
        await first.waiting()
        reload(first.host)

        await expect(running).rejects.toBeInstanceOf(PluginsReloadedError)
        await expect(runBodyInterceptors('body', 'k', signal)).rejects.toBeInstanceOf(PluginsReloadedError)
    })

    test('R12: a reload during a reply notification keeps the reply and blocks later requests', async () => {
        const first = await plugin(['a'])
        interceptor('a', first.kept[0])
        const signal = new AbortController().signal

        const running = notifyBodyInterceptors(() => ({}), 'meta', signal)
        await first.waiting()
        reload(first.host)

        await expect(running).resolves.toEqual({ settled: true, value: undefined })
        await expect(runBodyInterceptors('body', 'k', signal)).rejects.toBeInstanceOf(PluginsReloadedError)
    })
})

describe('a reload while a request waits on a plugin hook', () => {
    test('R11: before-request replacer: nothing is sent, no retry, no fallback', async () => {
        const page = await plugin(['r'])
        answerWhenStopped(page.kept[0], (args) => args[0])
        h.plugin.replacerbeforeRequest.add(page.kept[0])

        const result = send(new AbortController().signal)
        await page.waiting()
        reload(page.host)

        await expect(result).resolves.toEqual(ended)
        expect(h.sent).toHaveLength(0)
    })

    test('R11: body interceptor: nothing is sent, no retry, no fallback', async () => {
        const page = await plugin(['i'])
        interceptor('i', page.kept[0])

        const result = send(new AbortController().signal)
        await page.waiting()
        reload(page.host)

        await expect(result).resolves.toEqual(ended)
        expect(h.sent).toHaveLength(0)
    })

    test('R11: body interceptor with no signal: nothing is sent', async () => {
        const page = await plugin(['i'])
        interceptor('i', page.kept[0])

        const result = requestChatData({ formated: [{ role: 'user', content: 'hello' }], bias: {}, tools: [] }, 'model')
        await page.waiting()
        reload(page.host)

        await expect(result).resolves.toEqual(ended)
        expect(h.sent).toHaveLength(0)
    })

    test('R11: plugin provider: no fallback model is called', async () => {
        const page = await plugin(['p'])
        answerWhenStopped(page.kept[0], () => ({ success: false, content: 'stopped', noRetry: true }))
        h.plugin.providers.set('M', page.kept[0])
        DBState.db.aiModel = 'pluginmodel:::M'

        const result = send(new AbortController().signal)
        await page.waiting()
        reload(page.host)

        await expect(result).resolves.toEqual(ended)
        expect(h.sent).toHaveLength(0)
    })

    test('R11: plugin tool: the turn with the tool result is not sent', async () => {
        const page = await plugin(['call'])
        answerWhenStopped(page.kept[0], () => [{ type: 'text', text: 'stopped' }])
        await registerMCPModule({ identifier: 'plugin:t', name: 't', version: '1', description: '' }, async () => [], page.kept[0] as never)
        h.replies.push(toolReply)

        const result = send(new AbortController().signal, {
            tools: [{ name: 'plug_tool', description: '', inputSchema: {}, mcpURL: 'plugin:t' }],
        })
        await page.waiting()
        expect(h.sent).toHaveLength(1)
        reload(page.host)

        await expect(result).resolves.toEqual(ended)
        expect(h.sent).toHaveLength(1)
    })

    test('R14: a plugin tool list: nothing is sent', async () => {
        const page = await plugin(['list'])
        answerWhenStopped(page.kept[0], () => [])
        await registerMCPModule({ identifier: 'plugin:list', name: 'l', version: '1', description: '' }, page.kept[0] as never, async () => [])
        h.mcpEntries.push({ url: 'plugin:list', moduleId: 'm', moduleName: 'm' })

        const result = requestChatData({ formated: [{ role: 'user', content: 'hello' }], bias: {}, chatTools: true }, 'model', new AbortController().signal)
        await page.waiting()
        reload(page.host)

        await expect(result).resolves.toEqual(ended)
        expect(h.sent).toHaveLength(0)
    })

    test('R15: a tool-loop follow-up of a run whose interceptors are suppressed is not sent', async () => {
        const page = await plugin(['call'])
        answerWhenStopped(page.kept[0], () => [{ type: 'text', text: 'stopped' }])
        await registerMCPModule({ identifier: 'plugin:t2', name: 't', version: '1', description: '' }, async () => [], page.kept[0] as never)
        h.replies.push(toolReply)
        const controller = new AbortController()
        suppressInterceptorsFor(controller.signal)

        const result = send(controller.signal, {
            tools: [{ name: 'plug_tool', description: '', inputSchema: {}, mcpURL: 'plugin:t2' }],
        })
        await page.waiting()
        expect(h.sent).toHaveLength(1)
        reload(page.host)

        await expect(result).resolves.toEqual(ended)
        expect(h.sent).toHaveLength(1)
    })

    test('R15: fetchNative refuses an ended send of a suppressed run, with a text or a binary body', async () => {
        const page = await plugin(['i'])
        interceptor('i', page.kept[0])
        const controller = new AbortController()
        const running = runBodyInterceptors('body', 'k', controller.signal)
        await page.waiting()
        reload(page.host)
        await expect(running).rejects.toBeInstanceOf(PluginsReloadedError)
        suppressInterceptorsFor(controller.signal)

        for (const body of ['text', new Uint8Array([1]), new Uint8Array([1]).buffer]) {
            await expect(globalApi.fetchNative('https://example.invalid/', { body, interceptor: 'k', signal: controller.signal }))
                .rejects.toBeInstanceOf(PluginsReloadedError)
        }
        expect(h.sent).toHaveLength(0)
    })

    test('R12: after-request replacer: the reply is kept', async () => {
        const page = await plugin(['after'])
        answerWhenStopped(page.kept[0], (args) => args[0])
        h.plugin.replacerafterRequest.add(page.kept[0])

        const result = send(new AbortController().signal)
        await page.waiting()
        reload(page.host)

        await expect(result).resolves.toMatchObject({ type: 'success', result: 'sent' })
    })

    /** Lets a send get its reply, then reloads while the after-request replacer of that reply is waited on. */
    async function reloadAfterReply(signal: AbortSignal | null, content: string) {
        const page = await plugin(['after'])
        answerWhenStopped(page.kept[0], (args) => args[0])
        h.plugin.replacerafterRequest.add(page.kept[0])
        h.replies.push(reply(content))

        const result = send(signal as AbortSignal)
        await page.waiting()
        reload(page.host)
        return result
    }

    test('R16: a blank reply is not sent to the fallback model, and a later send works', async () => {
        DBState.db.fallbackWhenBlankResponse = true
        const signal = new AbortController().signal

        await expect(reloadAfterReply(signal, '')).resolves.toEqual(ended)
        expect(h.sent).toHaveLength(1)
        await expect(send(signal)).resolves.toEqual(ended)
        expect(h.sent).toHaveLength(1)
        await expect(send(new AbortController().signal)).resolves.toMatchObject({ type: 'success' })
        expect(h.sent).toHaveLength(2)
    })

    test('R16: a blank reply of a call without a signal is not sent to the fallback model', async () => {
        DBState.db.fallbackWhenBlankResponse = true

        await expect(reloadAfterReply(null, '')).resolves.toEqual(ended)
        expect(h.sent).toHaveLength(1)
    })

    test('R16: a banned-character reply is not asked for again', async () => {
        DBState.db.banCharacterset = ['Han']

        await expect(reloadAfterReply(new AbortController().signal, '\u4e2d')).resolves.toEqual(ended)
        expect(h.sent).toHaveLength(1)
    })

    test('R16: a kept reply is followed by no further request of its send', async () => {
        const signal = new AbortController().signal

        await expect(reloadAfterReply(signal, 'kept')).resolves.toMatchObject({ type: 'success', result: 'kept' })
        await expect(send(signal)).resolves.toEqual(ended)
        expect(h.sent).toHaveLength(1)
    })

    test('R19: a request that throws after the send was ended is reported as ended and not retried', async () => {
        const page = await plugin(['i'])
        interceptor('i', page.kept[0])
        DBState.db.aiModel = 'gemini-1.5-pro-latest'
        DBState.db.google = { accessToken: 'test-key', projectId: '' } as Database['google']

        const result = send(new AbortController().signal)
        await page.waiting()
        reload(page.host)

        await expect(result).resolves.toEqual(ended)
        expect(h.sent).toHaveLength(0)
    })

    test('R20: a call without a signal cut by the reload, then the request of the send that made it: nothing is sent', async () => {
        const page = await plugin(['r'])
        answerWhenStopped(page.kept[0], (args) => args[0])
        h.plugin.replacerbeforeRequest.add(page.kept[0])
        const signal = new AbortController().signal
        stampSendStart(signal)

        const inner = requestChatData({ formated: [{ role: 'user', content: 'inner' }], bias: {}, tools: [] }, 'submodel')
        await page.waiting()
        reload(page.host)

        await expect(inner).resolves.toEqual(ended)
        await expect(send(signal)).resolves.toEqual(ended)
        expect(h.sent).toHaveLength(0)
    })

    test('R25: a call without a signal is known by the origin object of its subject', async () => {
        const stamped = { chaId: 'c', chatId: 'chat' }
        stampSendStart(stamped)
        notePluginReload()
        const call = (origin: { chaId: string, chatId: string }) => requestChatData({
            formated: [{ role: 'user', content: 'inner' }], bias: {}, tools: [], subject: createRunSubject(origin),
        }, 'submodel')

        await expect(call(stamped)).resolves.toEqual(ended)
        expect(h.sent).toHaveLength(0)
        await expect(call({ chaId: 'c', chatId: 'chat' })).resolves.toMatchObject({ type: 'success' })
        expect(h.sent).toHaveLength(1)
    })

    test('R29: a reload during the request trigger: the attempt does not go out', async () => {
        const { runTrigger } = await import('../triggers')
        const { getCurrentCharacter } = await import('../../storage/database.svelte')
        vi.mocked(getCurrentCharacter).mockReturnValueOnce({ type: 'character' } as never)
        // A provider that passes no interceptor, so nothing after the trigger would refuse the request.
        Object.assign(DBState.db, { aiModel: 'kobold', fallbackModels: { model: [] }, koboldURL: 'https://kobold.invalid/api/v1' })
        const controller = new AbortController()
        stampSendStart(controller.signal)
        vi.mocked(runTrigger).mockImplementationOnce(async () => {
            notePluginReload()
            return null
        })

        await expect(requestChatData({ formated: [{ role: 'user', content: 'x' }], bias: {}, tools: [] }, 'model', controller.signal)).resolves.toEqual(ended)

        expect(runTrigger).toHaveBeenCalled()
        expect(h.sent).toHaveLength(0)
    })

    test('G: a reply that arrives for a send no hook of which was cut stays a success, and nothing follows it', async () => {
        const signal = new AbortController().signal
        stampSendStart(signal)
        const answer = globalThis.fetch
        globalThis.fetch = vi.fn(async (...args: Parameters<typeof fetch>) => {
            notePluginReload()
            return answer(...args)
        }) as unknown as typeof fetch

        await expect(send(signal)).resolves.toMatchObject({ type: 'success', result: 'sent' })
        await expect(send(signal)).resolves.toEqual(ended)
        expect(h.sent).toHaveLength(1)
    })

    test('R19: a request that fails with its own error after the send was ended is reported as ended', async () => {
        DBState.db.aiModel = 'gemini-1.5-pro-latest'
        DBState.db.google = { accessToken: 'test-key', projectId: '' } as Database['google']
        const controller = new AbortController()
        const unreadable = vi.fn(async () => {
            // Stands for a hook of this attempt that a reload cut, followed by a failure of the provider's own.
            endSendForReload(controller.signal)
            return new Response('not json', { status: 200 })
        })
        globalThis.fetch = unreadable as unknown as typeof fetch

        await expect(send(controller.signal)).resolves.toEqual(ended)
        expect(unreadable).toHaveBeenCalledTimes(1)
    })

    test('G: a signal that was never stamped, as a utility or scheduled run has, is not ended by a reload', async () => {
        const signal = new AbortController().signal
        notePluginReload()

        await expect(send(signal)).resolves.toMatchObject({ type: 'success', result: 'sent' })
        expect(h.sent).toHaveLength(1)
    })

    test('G: a Stop of the awaited plugin ends no send', async () => {
        const page = await plugin(['i'])
        interceptor('i', page.kept[0])

        const result = send(new AbortController().signal)
        await page.waiting()
        h.interceptors.length = 0
        page.host.terminate()

        await expect(result).resolves.toMatchObject({ type: 'success', result: 'sent' })
        expect(h.sent).toHaveLength(1)
    })
})
