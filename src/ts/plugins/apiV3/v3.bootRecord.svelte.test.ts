// @vitest-environment jsdom

/**
 * The record of the plugins that are still loading, written by the real `loadV3Plugins` through the page's byte
 * store before any plugin iframe exists (#1588). The module-mock set comes from `v3.lifecycle.svelte.test.ts`; the
 * store is an in-memory byte store (kind `tauri`, page mode `store2`) whose writes a test can hold.
 * Regression reproducers: the record is on disk at the moment a plugin's iframe is appended (R1), and a later load
 * appends only after its own record is on disk (R1b). The key is written as a literal.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'
import type { RisuPlugin } from '../plugins.svelte'

//#region module mocks

const alertConfirmMock = vi.hoisted(() => vi.fn(async (_message: string) => true))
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
vi.mock(import('./factory'), () => ({
    SandboxHost: class {
        constructor(api: unknown, callGate?: unknown) {
            hostedApis.push(api)
            hostedGates.push(callGate)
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

vi.mock(import('../../util'), () => ({
    sleep: vi.fn(async () => {}),
}) as unknown as typeof import('../../util'))

vi.mock(import('../../alert'), () => ({
    alertConfirm: alertConfirmMock,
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

import { loadV3Plugins } from './v3.svelte'
import { injectAppStore } from '../../storage/store/appStore'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../storage/pageStorageMode'
import type { ByteStore } from '../../storage/store/contract'

const RECORD_KEY = 'derived/plugin-boot/loading.json'

let scenario = 0

function makePlugin(name?: string): RisuPlugin {
    scenario += 1
    return {
        name: name ?? `bootrecord-plugin-${scenario}`,
        script: `script-bootrecord-${scenario}`,
        arguments: {},
        realArg: {},
        customLink: [],
        argMeta: {},
        version: '3.0',
        enabled: true,
    }
}

type HeldWrite = { bytes: Uint8Array, release: () => void }

/** An in-memory byte store of the Tauri kind. `hold` makes each write wait for its `release`; `failWrites` rejects them. */
function makeStore(options: { hold?: boolean, failWrites?: boolean } = {}) {
    const items = new Map<string, Uint8Array>()
    const writes: HeldWrite[] = []
    const store = {
        capabilities: { conditionalWrites: false },
        async read(key: string) {
            return { bytes: items.get(key) ?? null, version: null }
        },
        async write(key: string, bytes: Uint8Array) {
            let release: () => void = () => {}
            const gate = options.hold === true ? new Promise<void>((resolve) => { release = resolve }) : Promise.resolve()
            writes.push({ bytes, release })
            await gate
            if (options.failWrites === true) {
                throw new Error('write failed')
            }
            items.set(key, bytes)
            return { version: null }
        },
    } as unknown as ByteStore
    const recorded = (): string[] | null => {
        const bytes = items.get(RECORD_KEY)
        return bytes === undefined ? null : (JSON.parse(new TextDecoder().decode(bytes)) as { loading: string[] }).loading
    }
    return { store, writes, recorded }
}

/** The record on disk each time a plugin iframe is appended to the page. */
function watchAppends(recorded: () => string[] | null) {
    const atAppend: (string[] | null)[] = []
    const original = document.body.appendChild.bind(document.body)
    vi.spyOn(document.body, 'appendChild').mockImplementation(((node: Node) => {
        if (node instanceof HTMLIFrameElement) {
            atAppend.push(recorded())
        }
        return original(node)
    }) as typeof document.body.appendChild)
    return atAppend
}

beforeEach(() => {
    memStore.clear()
    hostTerminateMock.mockReset()
    setPageStorageMode({ kind: 'store2' })
    vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(async () => {
    vi.restoreAllMocks()
    await loadV3Plugins([])
    resetPageStorageModeForTests()
    injectAppStore(null)
})

describe('the loading record', () => {
    test('R1: the record names the plugin when its iframe is appended', async () => {
        const mem = makeStore()
        injectAppStore(mem.store, 'tauri')
        const atAppend = watchAppends(mem.recorded)
        const plugin = makePlugin()

        await loadV3Plugins([plugin])

        expect(atAppend).toEqual([[plugin.name]])
    })

    test('R1b: a load that starts while the record of an earlier one is still being written appends only after its own record is on disk', async () => {
        const mem = makeStore({ hold: true })
        injectAppStore(mem.store, 'tauri')
        const atAppend = watchAppends(mem.recorded)
        const a = makePlugin()
        const c = makePlugin()

        const first = loadV3Plugins([a])
        await vi.waitFor(() => expect(mem.writes).toHaveLength(1))
        const second = loadV3Plugins([a, c])
        mem.writes[0].release()
        await vi.waitFor(() => expect(mem.writes).toHaveLength(2))
        expect(atAppend).toEqual([])

        mem.writes[1].release()
        await Promise.all([first, second])

        expect(atAppend).toEqual([[a.name, c.name], [a.name, c.name]])
    })

    test('G-record3: a write that fails never stops the plugins from loading', async () => {
        const mem = makeStore({ failWrites: true })
        injectAppStore(mem.store, 'tauri')
        const atAppend = watchAppends(mem.recorded)
        vi.spyOn(console, 'error').mockImplementation(() => {})

        await expect(loadV3Plugins([makePlugin(), makePlugin()])).resolves.toBeUndefined()

        expect(atAppend).toHaveLength(2)
    })
})