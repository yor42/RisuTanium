// @vitest-environment jsdom

/**
 * Per-plugin host cap on `readImage` (6) and `saveAsset` (4) in `makeRisuaiAPIV3`:
 *
 *  - at most 6 reads and 4 saves run at once per plugin instance, the two limits
 *    are independent and extra calls start in arrival order (T1 to T3);
 *  - when the instance starts unloading, every queued call runs at once and
 *    later calls are not counted (T4);
 *  - a failing call, synchronous or not, frees its slot (T5);
 *  - a call held by the write gate takes a slot only after the gate (T6);
 *  - the API surface and the settled outcomes are those of the V2 functions (T7);
 *  - a slot held for 60 s is handed to the next waiter without stopping the
 *    holder, and the holder's later release neither over-admits nor goes
 *    negative (T11, T12).
 *
 * Labels: R = regression reproducer (fails without the cap), G = compatibility
 * guard (passes before and after; its evidence is the mutant kills). T4, T6 and
 * T7 go through the real `SandboxHost.handleCall`; the store-facing V2 functions
 * are stubs whose calls block until the test finishes them.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'
import type { RisuPlugin } from '../plugins.svelte'

//#region module mocks

// The V2 functions the V3 wrappers call; replaced per test.
const v2 = vi.hoisted(() => ({
    readImage: (_path: unknown): unknown => undefined,
    saveAsset: (_data: unknown): unknown => undefined,
}))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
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
        readImage: (path: unknown) => v2.readImage(path),
        saveAsset: (data: unknown) => v2.saveAsset(data),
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
    registeredCustomPluginMCPs: new Map(),
    registerMCPModule: vi.fn(),
    unregisterMCPModule: vi.fn(),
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
    hasher: vi.fn(async () => 'hash'),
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

import { executePluginV3, loadV3Plugins, makeRisuaiAPIV3 } from './v3.svelte'
import { chokePointInFlight } from '../../process/memory/busyActions'
import { resetPluginWriteTurnsForTest, setPluginWriteYieldForTest, withWriteTurn } from '../pluginWriteTurns'

//#region fixtures

let scenario = 0

function makePlugin(): RisuPlugin {
    scenario += 1
    return {
        name: `hostcap-plugin-${scenario}`,
        script: `script-hostcap-${scenario}`,
        arguments: {},
        realArg: {},
        customLink: [],
        argMeta: {},
    }
}

const makeApi = (plugin: RisuPlugin) => makeRisuaiAPIV3({} as HTMLIFrameElement, plugin)

type CapApi = {
    readImage: (path?: unknown) => Promise<unknown>
    saveAsset: (data?: unknown) => Promise<unknown>
}

const capApi = (plugin: RisuPlugin) => makeApi(plugin) as unknown as CapApi

// jsdom has no iframe `sandbox` token list; the real `SandboxHost.run` only adds tokens to it.
if (!('sandbox' in HTMLIFrameElement.prototype)) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'sandbox', {
        configurable: true,
        get() { return { add() {} } },
    })
}

const flush = async () => {
    for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

/** Lets promise continuations run without a timer, for tests under fake timers. */
const microFlush = async () => {
    for (let i = 0; i < 30; i++) await Promise.resolve()
}

/** A stub V2 function whose calls start at once and stay running until the test finishes them. */
type Held = { arg: unknown, finish: () => void, fail: (error: Error) => void }

function makeHoldingStub() {
    const started: Held[] = []
    let running = 0
    let maxRunning = 0
    return {
        started,
        get running() { return running },
        get maxRunning() { return maxRunning },
        call: (arg: unknown): Promise<unknown> => new Promise((resolve, reject) => {
            running += 1
            maxRunning = Math.max(maxRunning, running)
            let done = false
            const end = () => { if (!done) { done = true; running -= 1 } }
            started.push({
                arg,
                finish: () => { end(); resolve(`bytes:${String(arg)}`) },
                fail: (error) => { end(); reject(error) },
            })
        }),
        args: () => started.map((held) => held.arg),
    }
}

type Holding = ReturnType<typeof makeHoldingStub>

let reads: Holding
let saves: Holding

beforeEach(() => {
    reads = makeHoldingStub()
    saves = makeHoldingStub()
    v2.readImage = reads.call
    v2.saveAsset = saves.call
    vi.stubGlobal('ImageBitmap', class {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(async () => {
    vi.useRealTimers()
    // Free every held call so no gate or choke point outlives a test.
    for (const held of [...reads.started, ...saves.started]) held.finish()
    await loadV3Plugins([])
    await flush()
    resetPluginWriteTurnsForTest()
    setPluginWriteYieldForTest(null)
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

type Msg = Record<string, unknown>

let reqCounter = 0

/** Drives the host of the most recently started plugin with synthetic guest messages, as the bridge test does. */
function rigOfLatestPlugin() {
    const frames = document.querySelectorAll('iframe')
    const iframe = frames[frames.length - 1] as HTMLIFrameElement
    const win = iframe.contentWindow as Window
    const posted: Msg[] = []
    vi.spyOn(win, 'postMessage').mockImplementation(((message: Msg) => {
        posted.push(message)
    }) as unknown as typeof win.postMessage)
    const send = async (data: Msg) => {
        const event = new MessageEvent('message', { data })
        Object.defineProperty(event, 'source', { value: win })
        window.dispatchEvent(event)
        await flush()
    }
    /** Sends the call and waits for its RESPONSE; the response is undefined while the call is held. */
    const call = async (method: string, args: unknown[]) => {
        const reqId = `hostcap_${++reqCounter}`
        await send({ type: 'CALL_ROOT', method, args, reqId })
        return posted.find((m) => m.type === 'RESPONSE' && m.reqId === reqId)
    }
    return { call }
}

//#endregion

const labels = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}${i}`)
const bytesOf = (args: string[]) => args.map((arg) => `bytes:${arg}`)

describe('host cap of one plugin instance', () => {
    test('T1 R: 20 concurrent readImage calls run at most 6 at once and all return their own bytes', async () => {
        const api = capApi(makePlugin())
        const args = labels('r', 20)
        const results = args.map((arg) => api.readImage(arg))
        await flush()
        expect(reads.started.length).toBe(6)

        for (let i = 0; i < 20; i++) {
            while (reads.started.length <= i) await flush()
            reads.started[i].finish()
            await flush()
        }
        expect(reads.maxRunning).toBe(6)
        expect(await Promise.all(results)).toEqual(bytesOf(args))
    })

    test('T2 R: call 7 waits while 6 run, and later calls start in arrival order as slots free', async () => {
        const api = capApi(makePlugin())
        const args = labels('r', 20)
        const results = args.map((arg) => api.readImage(arg))
        await flush()
        expect(reads.args()).toEqual(args.slice(0, 6))

        // Freeing the third running call starts exactly the oldest waiter.
        reads.started[2].finish()
        await flush()
        expect(reads.args()).toEqual(args.slice(0, 7))

        // Freeing two more starts the next two waiters, still in arrival order.
        reads.started[0].finish()
        reads.started[1].finish()
        await flush()
        expect(reads.args()).toEqual(args.slice(0, 9))

        for (let i = 3; i < 20; i++) {
            while (reads.started.length <= i) await flush()
            reads.started[i].finish()
            await flush()
        }
        expect(reads.args()).toEqual(args)
        expect(await Promise.all(results)).toEqual(bytesOf(args))
    })

    test('T3 R: 10 concurrent saveAsset calls run at most 4 at once; reads and saves do not block each other', async () => {
        const api = capApi(makePlugin())
        const saveArgs = labels('s', 10)
        const saveResults = saveArgs.map((arg) => api.saveAsset(arg))
        await flush()
        expect(saves.started.length).toBe(4)

        // Four saves are held and a read still starts.
        const readArgs = labels('r', 8)
        const readResults = readArgs.map((arg) => api.readImage(arg))
        await flush()
        expect(reads.started.length).toBe(6)
        expect(saves.started.length).toBe(4)

        // Six reads are held and freeing one save starts the next save.
        saves.started[0].finish()
        await flush()
        expect(saves.started.length).toBe(5)
        expect(reads.started.length).toBe(6)

        for (let i = 1; i < 10; i++) {
            while (saves.started.length <= i) await flush()
            saves.started[i].finish()
            await flush()
        }
        for (let i = 0; i < 8; i++) {
            while (reads.started.length <= i) await flush()
            reads.started[i].finish()
            await flush()
        }
        expect(saves.maxRunning).toBe(4)
        expect(reads.maxRunning).toBe(6)
        expect(await Promise.all(saveResults)).toEqual(bytesOf(saveArgs))
        expect(await Promise.all(readResults)).toEqual(bytesOf(readArgs))
    })

    test('T3 R: two live instances have their own limiters', async () => {
        const a = capApi(makePlugin())
        const b = capApi(makePlugin())
        for (const arg of labels('a', 8)) void a.readImage(arg)
        await flush()
        expect(reads.started.length).toBe(6)
        for (const arg of labels('b', 8)) void b.readImage(arg)
        await flush()
        expect(reads.started.length).toBe(12)
        for (const arg of labels('a', 6)) void a.saveAsset(arg)
        for (const arg of labels('b', 6)) void b.saveAsset(arg)
        await flush()
        expect(saves.started.length).toBe(8)
    })
})

describe('unload lifts the cap', () => {
    async function runningPlugin() {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        return { plugin, api: capApi(plugin) }
    }

    test('T4 G (a, b): on unload every queued call starts and settles with its own result, later calls start at once', async () => {
        const { api } = await runningPlugin()
        const readArgs = labels('r', 16)
        const saveArgs = labels('s', 7)
        const readResults = readArgs.map((arg) => api.readImage(arg))
        const saveResults = saveArgs.map((arg) => api.saveAsset(arg))
        await flush()
        expect(reads.started.length).toBe(6)
        expect(saves.started.length).toBe(4)

        await loadV3Plugins([])
        await flush()
        // (a) the read and save waiters run although the 6 and 4 holders are still blocked.
        expect(reads.args()).toEqual(readArgs)
        expect(saves.args()).toEqual(saveArgs)

        // (b) calls that arrive after the unload began start at once.
        const lateRead = api.readImage('late-r')
        const lateSave = api.saveAsset('late-s')
        await flush()
        expect(reads.args()).toEqual([...readArgs, 'late-r'])
        expect(saves.args()).toEqual([...saveArgs, 'late-s'])

        for (const held of [...reads.started, ...saves.started]) held.finish()
        expect(await Promise.all(readResults)).toEqual(bytesOf(readArgs))
        expect(await Promise.all(saveResults)).toEqual(bytesOf(saveArgs))
        expect(await lateRead).toBe('bytes:late-r')
        expect(await lateSave).toBe('bytes:late-s')
    })

    test('T4 G: releases of holders after the lift leave later calls uncounted', async () => {
        const { api } = await runningPlugin()
        for (const arg of labels('r', 8)) void api.readImage(arg)
        await flush()
        await loadV3Plugins([])
        await flush()
        for (const held of reads.started) held.finish()
        await flush()
        for (const arg of labels('after', 10)) void api.readImage(arg)
        await flush()
        expect(reads.started.length).toBe(18)
    })

    test('T4 G (c, d): a call held at the write gate when unload runs starts after the write lands without a slot, and the choke point drains', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const rig = rigOfLatestPlugin()
        const base = chokePointInFlight('pluginBridge')

        for (const arg of labels('hold-s', 4)) void rig.call('saveAsset', [arg])
        for (const arg of labels('hold-r', 6)) void rig.call('readImage', [arg])
        await flush()
        expect(saves.started.length).toBe(4)
        expect(reads.started.length).toBe(6)

        let openWrite: () => void = () => {}
        const write = withWriteTurn(plugin.name, () => new Promise<void>((resolve) => { openWrite = resolve }))
        await flush()
        void rig.call('saveAsset', ['gated-s'])
        void rig.call('readImage', ['gated-r'])
        await flush()
        expect(saves.started.length).toBe(4)
        expect(reads.started.length).toBe(6)

        await loadV3Plugins([])
        expect(saves.started.length).toBe(4)

        openWrite()
        await write
        await flush()
        // (c) both gated calls run although the holders are still blocked.
        expect(saves.args()).toContain('gated-s')
        expect(reads.args()).toContain('gated-r')

        for (const held of [...reads.started, ...saves.started]) held.finish()
        await flush()
        // (d)
        expect(chokePointInFlight('pluginBridge')).toBe(base)
    })

    test('T4 G (e): a new instance of the same plugin has its own free slots while old holders are blocked', async () => {
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const first = capApi(plugin)
        for (const arg of labels('old-r', 6)) void first.readImage(arg)
        for (const arg of labels('old-s', 4)) void first.saveAsset(arg)
        await flush()
        await loadV3Plugins([])

        await executePluginV3(plugin)
        const second = capApi(plugin)
        for (const arg of labels('new-r', 7)) void second.readImage(arg)
        for (const arg of labels('new-s', 5)) void second.saveAsset(arg)
        await flush()
        expect(reads.args().filter((arg) => String(arg).startsWith('new-r'))).toHaveLength(6)
        expect(saves.args().filter((arg) => String(arg).startsWith('new-s'))).toHaveLength(4)
    })
})

describe('failing calls free their slot', () => {
    test('T5 G: 20 failing readImage calls, then 6 good ones all run at once', async () => {
        const api = capApi(makePlugin())
        v2.readImage = (path: unknown) => {
            if (path === 'reject') return Promise.reject(new Error('store read failed'))
            if (path === 'throw') throw new Error('refused path')
            if (typeof path !== 'string') throw new TypeError('path must be a string')
            return reads.call(path)
        }
        const bad: unknown[] = []
        for (let i = 0; i < 5; i++) bad.push('reject', 'throw', undefined, 42)
        const outcomes = await Promise.allSettled(bad.map((path) => api.readImage(path)))
        expect(outcomes.map((outcome) => outcome.status)).toEqual(bad.map(() => 'rejected'))

        const good = labels('good', 8)
        const results = good.map((path) => api.readImage(path))
        await flush()
        expect(reads.started.length).toBe(6)
        expect(reads.running).toBe(6)
        for (let i = 0; i < 8; i++) {
            while (reads.started.length <= i) await flush()
            reads.started[i].finish()
            await flush()
        }
        expect(await Promise.all(results)).toEqual(bytesOf(good))
    })

    test('T5 G: a failing saveAsset frees its slot for the next', async () => {
        const api = capApi(makePlugin())
        const results = labels('s', 6).map((arg) => api.saveAsset(arg).catch((error: Error) => error.message))
        await flush()
        expect(saves.started.length).toBe(4)
        for (let i = 0; i < 6; i++) {
            while (saves.started.length <= i) await flush()
            saves.started[i].fail(new Error(`failed ${i}`))
            await flush()
        }
        expect(await Promise.all(results)).toEqual(labels('failed ', 6).map((_, i) => `failed ${i}`))
    })
})

describe('write gate', () => {
    test('T6 G: six calls held behind the plugin write run after it lands; another plugin is unaffected', async () => {
        const plugin = makePlugin()
        const other = makePlugin()
        await executePluginV3(plugin)
        const rig = rigOfLatestPlugin()
        await executePluginV3(other)
        const otherRig = rigOfLatestPlugin()

        let openWrite: () => void = () => {}
        const write = withWriteTurn(plugin.name, () => new Promise<void>((resolve) => { openWrite = resolve }))
        await flush()
        for (const arg of labels('gated', 6)) void rig.call('readImage', [arg])
        await flush()
        expect(reads.started.length).toBe(0)

        for (const arg of labels('other', 6)) void otherRig.call('readImage', [arg])
        await flush()
        expect(reads.args()).toEqual(labels('other', 6))

        openWrite()
        await write
        await flush()
        expect(reads.args()).toEqual([...labels('other', 6), ...labels('gated', 6)])
    })
})

describe('surface and outcomes', () => {
    // The V3 API object's own keys as they are without the cap.
    const API_KEYS_WITHOUT_CAP = [
        '_clearPluginStorage', '_clearSafeLocalStorage', '_getAliases', '_getOldKeys', '_getPluginStorage',
        '_getPropertiesForInitialization', '_getSafeLocalStorage', '_keyPluginStorage', '_keySafeLocalStorage',
        '_keysPluginStorage', '_keysSafeLocalStorage', '_lengthPluginStorage', '_lengthSafeLocalStorage',
        '_removePluginStorage', '_removeSafeLocalStorage', '_setPluginStorage', '_setSafeLocalStorage',
        'addPluginChannelListener', 'addProvider', 'addRisuChatListener', 'addRisuReplacer', 'addRisuScriptHandler',
        'addTTSPostprocessor', 'addTTSPreprocessor', 'alert', 'alertConfirm', 'alertError', 'changeColorScheme',
        'changeTextTheme', 'checkCharOrder', 'createEmbeddingIndex', 'createInlay', 'createMutationObserver', 'getArg', 'getArgument',
        'getChar', 'getCharacter', 'getCharacterFromIndex', 'getChatFromIndex', 'getColorScheme',
        'getCurrentCharacterIndex', 'getCurrentChatIndex', 'getCurrentLorebookEntries', 'getDatabase',
        'getFetchLogs', 'getLightCharacters', 'getLocalPluginStorage', 'getRootDocument', 'getRuntimeInfo',
        'getTextTheme', 'getTranslationCache', 'hideContainer', 'installPlugin', 'loadPlugins', 'log',
        'nativeFetch', 'onUnload', 'parseRisuChat', 'patchDatabase', 'postPluginChannelMessage', 'readImage', 'readInlay',
        'registerBodyIntercepter', 'registerButton', 'registerMCP', 'registerSetting', 'removeRisuChatListener',
        'removeRisuReplacer', 'removeRisuScriptHandler', 'requestPluginPermission', 'risuFetch', 'runLLMModel',
        'saveAsset', 'saveSecretHeader', 'searchTranslationCache', 'sendChat', 'setArg', 'setArgument', 'setChar',
        'setCharacter', 'setCharacterToIndex', 'setChatPanel', 'setChatToIndex', 'setColorScheme',
        'setCustomTextTheme', 'setDatabase', 'setDatabaseLite', 'showContainer', 'similaritySearchScored', 'unregisterBodyIntercepter',
        'unregisterMCP', 'unregisterUIPart',
    ]

    test('T7 G: the API object gains and loses no name', () => {
        const keys = Object.keys(makeApi(makePlugin()))
        expect(keys).toContain('readImage')
        expect(keys).toContain('saveAsset')
        expect([...keys].sort()).toEqual([...API_KEYS_WITHOUT_CAP].sort())
    })

    const behave = (arg: unknown): unknown => {
        if (arg === 'ok') return Promise.resolve({ bytes: [1, 2, 3], name: 'ok' })
        if (arg === 'missing') return Promise.reject(new Error('asset missing'))
        if (arg === 'refused') throw new Error('refused path')
        throw new TypeError('invalid path')
    }

    const outcomeOfV2 = async (arg: unknown): Promise<{ result?: unknown, error?: string }> => {
        try {
            return { result: await behave(arg) }
        } catch (error) {
            return { error: (error as Error).message }
        }
    }

    test('T7 G: through the bridge, readImage and saveAsset settle as the V2 function does', async () => {
        await executePluginV3(makePlugin())
        const rig = rigOfLatestPlugin()
        v2.readImage = behave
        v2.saveAsset = behave
        for (const method of ['readImage', 'saveAsset']) {
            for (const arg of ['ok', 'missing', 'refused', undefined]) {
                const expected = await outcomeOfV2(arg)
                const response = await rig.call(method, [arg])
                expect(response, `${method}(${String(arg)})`).toBeDefined()
                expect(response?.error).toEqual(expected.error)
                expect(response?.result).toEqual(expected.result)
            }
        }
    })
})

describe('slot hand-off after 60 s', () => {
    const HANDOFF_MS = 60_000

    test('T11 R: a read stuck for 60 s lets the oldest waiter start; the stuck call settling later does not over-admit', async () => {
        vi.useFakeTimers()
        const api = capApi(makePlugin())
        const args = labels('r', 9)
        const results: Promise<unknown>[] = []
        results.push(api.readImage(args[0]))
        await microFlush()
        vi.advanceTimersByTime(30_000)
        for (const arg of args.slice(1)) results.push(api.readImage(arg))
        await microFlush()
        expect(reads.args()).toEqual(args.slice(0, 6))

        // The first call's 60 s are over: its slot goes to call 7, and call 8 and 9 keep waiting.
        vi.advanceTimersByTime(HANDOFF_MS - 30_000)
        await microFlush()
        expect(reads.args()).toEqual(args.slice(0, 7))

        // Its own settle frees nothing a second time.
        reads.started[0].finish()
        await microFlush()
        expect(reads.args()).toEqual(args.slice(0, 7))

        // A genuine release starts exactly the next waiter.
        reads.started[1].finish()
        await microFlush()
        expect(reads.args()).toEqual(args.slice(0, 8))
        reads.started[2].finish()
        await microFlush()
        expect(reads.args()).toEqual(args)
        // Calls 4, 5, 6, 7, 8 and 9 hold the six counted slots; 1 and 2 are done and call 0 is settled.
        expect(reads.running).toBe(6)

        for (const held of reads.started) held.finish()
        expect(await Promise.all(results)).toEqual(bytesOf(args))
    })

    test('T11 R: a handed-on slot is freed when nobody waits, and the count stays right', async () => {
        vi.useFakeTimers()
        const api = capApi(makePlugin())
        for (const arg of labels('s', 4)) void api.saveAsset(arg)
        await microFlush()
        vi.advanceTimersByTime(HANDOFF_MS)
        await microFlush()
        // All four slots were handed on with nobody waiting: four more calls start at once, a fifth waits.
        for (const arg of labels('t', 5)) void api.saveAsset(arg)
        await microFlush()
        expect(saves.args()).toEqual([...labels('s', 4), ...labels('t', 4)])
        // The first four settling now must not free slots of the new holders.
        for (const held of saves.started.slice(0, 4)) held.finish()
        await microFlush()
        expect(saves.args()).toHaveLength(8)
    })

    test('T12 G: a normal release clears the hand-off timer', async () => {
        vi.useFakeTimers()
        const api = capApi(makePlugin())
        const result = api.readImage('a')
        await microFlush()
        expect(vi.getTimerCount()).toBe(1)
        reads.started[0].finish()
        await result
        await microFlush()
        expect(vi.getTimerCount()).toBe(0)
    })

    test('T12 G: unload clears every hand-off timer', async () => {
        vi.useFakeTimers()
        const plugin = makePlugin()
        await executePluginV3(plugin)
        const api = capApi(plugin)
        for (const arg of labels('r', 6)) void api.readImage(arg)
        for (const arg of labels('s', 4)) void api.saveAsset(arg)
        await microFlush()
        const timers = vi.getTimerCount()
        await loadV3Plugins([])
        await microFlush()
        // The timers of the 10 held calls are gone; only timers the host owns remain.
        expect(vi.getTimerCount()).toBeLessThanOrEqual(timers - 10)
    })
})
