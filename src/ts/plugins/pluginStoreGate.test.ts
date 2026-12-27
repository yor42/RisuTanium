/**
 * The plugin store gate (#410 S7, T1-PLUGIN): every write of both plugin storage APIs waits while it is closed and no
 * read does, closing waits for a write that already started, opening runs the waiting writes in order, and `clear` is one
 * write. Drives the real `SafeLocalPluginStorage` over an in-memory localforage, and the real `makeRisuaiAPIV3` bindings
 * over the real `SafeLocalStorage` and `localStorage`. Guard.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../storage/database.svelte'
import type { RisuPlugin } from './plugins.svelte'

//#region module mocks

/** The plugins' localforage store. `hold` makes the next write wait; `fail` makes the next one reject. */
const forage = vi.hoisted(() => {
    const data = new Map<string, unknown>()
    const gate: { hold: Promise<void> | null, fail: boolean, holdIterate: Promise<void> | null } = { hold: null, fail: false, holdIterate: null }
    const log: string[] = []
    async function step(): Promise<void> {
        const hold = gate.hold
        gate.hold = null
        const fail = gate.fail
        gate.fail = false
        if (hold) {
            await hold
        }
        if (fail) {
            throw new Error('the write failed')
        }
    }
    const instance = {
        getItem: async (key: string) => data.get(key) ?? null,
        setItem: async (key: string, value: unknown) => { log.push(`set ${key} ${String(value)}`); await step(); data.set(key, value) },
        removeItem: async (key: string) => { log.push(`remove ${key}`); await step(); data.delete(key) },
        iterate: async (visit: (value: unknown, key: string) => void) => {
            const hold = gate.holdIterate
            gate.holdIterate = null
            if (hold) {
                await hold
            }
            for (const [key, value] of [...data]) {
                visit(value, key)
            }
        },
    }
    return { data, gate, log, instance }
})

vi.mock('localforage', () => ({ default: { createInstance: () => forage.instance } }))

const alertConfirmMock = vi.hoisted(() => vi.fn(async () => true))
const hasherMock = vi.hoisted(() => vi.fn(async (data: Uint8Array) => `hash:${new TextDecoder().decode(data)}`))
const readColdStorageItemMock = vi.hoisted(() => vi.fn())
/** Every text shown to the user, except progress notices. */
const notices = vi.hoisted(() => ({ texts: [] as string[] }))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(),
    readFile: vi.fn(),
    BaseDirectory: { AppData: 0 },
}))

vi.mock('dompurify', () => ({
    default: { sanitize: (v: string) => v },
}))

vi.mock(import('./apiV3/factory'), () => ({
    SandboxHost: class {},
}) as unknown as typeof import('./apiV3/factory'))

vi.mock(import('../storage/database.svelte'), async () => {
    const { DBState: liveDBState } = await import('../stores.svelte')
    return {
        getCurrentCharacter: vi.fn(),
        getDatabase: vi.fn(() => liveDBState.db),
        setDatabase: vi.fn((db: Database) => { liveDBState.db = db }),
        setDatabaseLite: vi.fn(),
        presetTemplate: { name: 'test-preset' },
    } as unknown as typeof import('../storage/database.svelte')
})


vi.mock(import('./apiV3/transpiler'), () => ({
    pluginCodeTranspiler: vi.fn((code: string) => code),
}) as unknown as typeof import('./apiV3/transpiler'))

vi.mock(import('../stores.svelte'), () => {
    const state = { db: {} as unknown as Database }
    return {
        DBState: state,
        selectedCharID: writable(-1),
        hotReloading: writable(false),
        additionalChatMenu: [],
        additionalFloatingActionButtons: [],
        additionalHamburgerMenu: [],
        additionalSettingsMenu: [],
        bodyIntercepterStore: [],
        chatPanelStore: [],
    } as unknown as typeof import('../stores.svelte')
})

vi.mock(import('../util'), () => ({
    selectSingleFile: vi.fn(),
    sleep: vi.fn(async () => {}),
}) as unknown as typeof import('../util'))

vi.mock(import('../alert'), () => {
    const show = (msg: string | Error) => { notices.texts.push(msg instanceof Error ? msg.message : String(msg)) }
    return {
        alertConfirm: alertConfirmMock,
        alertPluginConfirm: alertConfirmMock,
        alertError: vi.fn(show),
        alertErrorWait: vi.fn(async (msg: string) => { show(msg) }),
        alertNormal: vi.fn(show),
        alertNormalWait: vi.fn(async (msg: string) => { show(msg) }),
        alertMd: vi.fn(show),
        alertToast: vi.fn(show),
        alertWait: vi.fn(() => ({})),
        alertClear: vi.fn(),
        waitAlert: vi.fn(async () => {}),
    } as unknown as typeof import('../alert')
})

vi.mock(import('../globalApi.svelte'), () => ({
    checkCharOrder: vi.fn(),
    fetchNative: vi.fn(),
    globalFetch: vi.fn(),
    getFetchLogs: vi.fn(),
    readImage: vi.fn(),
    saveAsset: vi.fn(),
    toGetter: vi.fn((obj: unknown) => obj),
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
}) as unknown as typeof import('../globalApi.svelte'))

vi.mock(import('../gui/colorscheme'), () => ({
    changeColorScheme: vi.fn(),
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('../gui/colorscheme'))

vi.mock(import('../platform'), () => ({
    isNodeServer: false,
    isTauri: false,
}) as unknown as typeof import('../platform'))

vi.mock(import('../process/mcp/pluginmcp'), () => ({
    registerMCPModule: vi.fn(),
    unregisterMCPModule: vi.fn(),
}) as unknown as typeof import('../process/mcp/pluginmcp'))

vi.mock(import('../process/coldstorage.svelte'), () => ({
    setColdStorageItem: vi.fn(),
    readColdStorageItem: readColdStorageItemMock,
}) as unknown as typeof import('../process/coldstorage.svelte'))

vi.mock(import('../process/files/inlays'), () => ({
    getInlayAsset: vi.fn(),
}) as unknown as typeof import('../process/files/inlays'))

vi.mock(import('../translator/translator'), () => ({
    getLLMCache: vi.fn(),
    searchLLMCache: vi.fn(),
}) as unknown as typeof import('../translator/translator'))

vi.mock(import('../parser/parser.svelte'), () => ({
    hasher: hasherMock,
    risuChatParser: vi.fn(),
}) as unknown as typeof import('../parser/parser.svelte'))

vi.mock(import('../model/types'), () => ({
    LLMFlags: {},
    LLMFormat: {},
    LLMProvider: {},
    LLMTokenizer: {},
}) as unknown as typeof import('../model/types'))

vi.mock(import('../process/index.svelte'), () => ({
    sendChat: vi.fn(async () => {}),
    doingChat: writable(false),
}) as unknown as typeof import('../process/index.svelte'))

vi.mock(import('../process/scripts'), () => ({
    processScriptFull: vi.fn(),
}) as unknown as typeof import('../process/scripts'))

vi.mock(import('../model/modellist'), () => ({
    getModelInfo: vi.fn(() => ({ id: 'test-model' }) as unknown),
}) as unknown as typeof import('../model/modellist'))

vi.mock(import('../process/request/request'), () => ({
    requestChatDataMain: vi.fn(),
}) as unknown as typeof import('../process/request/request'))

vi.mock(import('../process/modules'), () => ({
    getModuleLorebooks: vi.fn(),
}) as unknown as typeof import('../process/modules'))

vi.mock(import('../process/ttsHooks'), () => ({
    registerTTSPreprocessor: vi.fn(),
    unregisterTTSPreprocessor: vi.fn(),
    registerTTSPostprocessor: vi.fn(),
    unregisterTTSPostprocessor: vi.fn(),
}) as unknown as typeof import('../process/ttsHooks'))

//#endregion

import { makeRisuaiAPIV3 } from './apiV3/v3.svelte'
import { DBState } from '../stores.svelte'
import { SafeLocalPluginStorage } from './pluginSafeClass'
import { closePluginStore, openPluginStore, resetPluginStoreGateForTest, writePluginStore } from './pluginStoreGate'

function makePlugin(): RisuPlugin {
    return { name: 'store-gate-test-plugin', script: 'store-gate-script', arguments: {}, realArg: {}, customLink: [], argMeta: {} }
}

type SafeStorageApi = {
    _getSafeLocalStorage: (key: string) => string | null
    _setSafeLocalStorage: (key: string, value: string) => Promise<void>
    _removeSafeLocalStorage: (key: string) => Promise<void>
    _clearSafeLocalStorage: () => Promise<void>
    _keysSafeLocalStorage: () => string[]
}

function safeStorageApi(): SafeStorageApi {
    DBState.db = {} as unknown as Database
    return makeRisuaiAPIV3({} as HTMLIFrameElement, makePlugin()) as unknown as SafeStorageApi
}

function deferred(): { promise: Promise<void>, resolve: () => void } {
    let resolve: () => void = () => { }
    const promise = new Promise<void>((done) => { resolve = done })
    return { promise, resolve }
}

/** Whether `promise` has settled once every queued task has run. */
async function settled(promise: Promise<unknown>): Promise<boolean> {
    let done = false
    void promise.then(() => { done = true }, () => { done = true })
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    return done
}

const storage = new SafeLocalPluginStorage()

beforeEach(() => {
    localStorage.clear()
    forage.data.clear()
    forage.log.length = 0
    forage.gate.hold = null
    forage.gate.holdIterate = null
    forage.gate.fail = false
    resetPluginStoreGateForTest()
})

afterEach(() => {
    resetPluginStoreGateForTest()
})

describe('every write of the plugin storage waits while the gate is closed', () => {
    test.each([
        ['setItem', () => storage.setItem('a', 'new'), 'new'],
        ['removeItem', () => storage.removeItem('a'), null],
        ['clear', () => storage.clear(), null],
    ] as const)('getLocalPluginStorage %s waits and then runs; reads do not wait', async (_name, write, after) => {
        forage.data.set('safe_plugin_a', 'old')
        await closePluginStore()
        const call = write()
        expect(await settled(call)).toBe(false)
        expect(await storage.getItem('a')).toBe('old')
        expect(await storage.keys()).toEqual(['a'])
        expect(forage.log).toEqual([])
        openPluginStore()
        await call
        expect(await storage.getItem('a')).toBe(after)
    })

    test.each([
        ['_setSafeLocalStorage', (api: SafeStorageApi) => api._setSafeLocalStorage('a', 'new'), 'new'],
        ['_removeSafeLocalStorage', (api: SafeStorageApi) => api._removeSafeLocalStorage('a'), null],
        ['_clearSafeLocalStorage', (api: SafeStorageApi) => api._clearSafeLocalStorage(), null],
    ] as const)('safeLocalStorage %s waits and then runs; reads do not wait', async (_name, write, after) => {
        const api = safeStorageApi()
        await api._setSafeLocalStorage('a', 'old')
        await closePluginStore()
        const call = write(api)
        expect(await settled(call)).toBe(false)
        expect(api._getSafeLocalStorage('a')).toBe('old')
        expect(api._keysSafeLocalStorage()).toEqual(['a'])
        openPluginStore()
        await call
        expect(api._getSafeLocalStorage('a')).toBe(after)
    })

    test('an open gate writes in the caller task', () => {
        const api = safeStorageApi()
        void api._setSafeLocalStorage('a', '1')
        expect(api._getSafeLocalStorage('a')).toBe('1')
        void storage.setItem('b', '2')
        expect(forage.log).toEqual(['set safe_plugin_b 2'])
    })
})

describe('closing and opening the gate', () => {
    test('closing waits for a write that already started, and a second close changes nothing', async () => {
        const hold = deferred()
        forage.gate.hold = hold.promise
        const write = storage.setItem('a', '1')
        const first = closePluginStore()
        const second = closePluginStore()
        expect(await settled(first)).toBe(false)
        expect(await settled(second)).toBe(false)
        const late = storage.setItem('b', '2')
        hold.resolve()
        await Promise.all([write, first, second])
        expect(await settled(late)).toBe(false)
        openPluginStore()
        await late
        expect(forage.data.get('safe_plugin_b')).toBe('2')
    })

    test('waiting writes run one after another in their order, and a failed one does not stop the rest', async () => {
        await closePluginStore()
        const failing = deferred()
        forage.gate.hold = failing.promise
        forage.gate.fail = true
        const calls = [storage.setItem('a', '1'), storage.setItem('a', '2'), storage.removeItem('a'), storage.setItem('a', '3')]
        const first = calls[0].then(() => 'ok', () => 'failed')
        openPluginStore()
        const late = storage.setItem('a', '4')
        expect(await settled(late)).toBe(false)
        expect(forage.log).toEqual(['set safe_plugin_a 1'])
        failing.resolve()
        await Promise.all([...calls.slice(1), late])
        expect(await first).toBe('failed')
        expect(forage.log).toEqual(['set safe_plugin_a 1', 'set safe_plugin_a 2', 'remove safe_plugin_a', 'set safe_plugin_a 3', 'set safe_plugin_a 4'])
        expect(forage.data.get('safe_plugin_a')).toBe('4')
    })

    test('a close while the waiting writes run stops after the one that runs', async () => {
        await closePluginStore()
        const hold = deferred()
        forage.gate.hold = hold.promise
        const a = storage.setItem('a', '1')
        const b = storage.setItem('b', '2')
        openPluginStore()
        const closing = closePluginStore()
        expect(await settled(closing)).toBe(false)
        hold.resolve()
        await Promise.all([a, closing])
        expect(await settled(b)).toBe(false)
        expect(forage.log).toEqual(['set safe_plugin_a 1'])
        openPluginStore()
        await b
    })

    test('a synchronous throw of a write rejects its call', async () => {
        await expect(writePluginStore(() => { throw new Error('quota') })).rejects.toThrow('quota')
    })
})

describe('clear is one write', () => {
    test('a write made after a waiting clear is not removed by it', async () => {
        forage.data.set('safe_plugin_a', 'old')
        await closePluginStore()
        const cleared = storage.clear()
        const set = storage.setItem('b', 'new')
        openPluginStore()
        await Promise.all([cleared, set])
        expect([...forage.data]).toEqual([['safe_plugin_b', 'new']])
    })

    test('a clear that already started finishes while the gate closes', async () => {
        forage.data.set('safe_plugin_a', '1')
        forage.data.set('safe_plugin_b', '2')
        const hold = deferred()
        forage.gate.holdIterate = hold.promise
        const cleared = storage.clear()
        const closing = closePluginStore()
        hold.resolve()
        expect(await settled(closing)).toBe(true)
        expect(await settled(cleared)).toBe(true)
        expect(forage.data.size).toBe(0)
    })
})

describe('who reaches the gate', () => {
    const root = join(process.cwd(), 'src')
    const sources = (readdirSync(root, { recursive: true, encoding: 'utf8' }) as string[])
        .filter((path) => /\.(ts|svelte)$/.test(path) && !path.endsWith('.d.ts') && !/\.test\.ts$/.test(path))
        .map((path) => ({ path: relative(root, join(root, path)).replaceAll('\\', '/'), text: readFileSync(join(root, path), 'utf8') }))
    const using = (pattern: RegExp): string[] => sources.filter((source) => pattern.test(source.text)).map((source) => source.path).sort()

    // Each of these call sites is reached only through the plugin bridge, which counts the call. A new one must too.
    test('only the plugin storage APIs call the gate, and only the gate pauses a count', () => {
        expect(using(/\bwritePluginStore\b/)).toEqual(['ts/plugins/apiV3/v3.svelte.ts', 'ts/plugins/pluginSafeClass.ts', 'ts/plugins/pluginStoreGate.ts'])
        expect(using(/\bpauseChokePoint\b/)).toEqual(['ts/plugins/pluginStoreGate.ts', 'ts/process/memory/busyActions.ts'])
        expect(using(/new SafeLocalPluginStorage\b/)).toEqual(['ts/plugins/apiV3/v3.svelte.ts'])
    })
})
