/**
 * The root embedding API (`similaritySearchScored`, `createEmbeddingIndex`) over the REAL `makeRisuaiAPIV3`.
 *
 *  - Both calls and every index method ask for the `embedding` permission with `embeddingConsent`, store the grant
 *    under `${scriptHash}_embedding`, and ask again once 3 days and 1 ms have passed.
 *  - A denied call resolves `[]` or `null` and constructs no processor.
 *  - The processor is constructed with no arguments, whatever options the plugin passes.
 *  - A malformed argument throws before any prompt.
 *
 * All rows are guards of a new contract; the wiring mutants (another permission, no re-ask, another consent text)
 * give them force. Each scenario uses a script no other scenario uses: the session permission cache is keyed by the
 * script hash.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import { language } from 'src/lang'
import type { Database } from '../../../storage/database.svelte'
import type { RisuPlugin } from '../../plugins.svelte'
//#region module mocks -- the set of v3PluginPermissions.svelte.test.ts, plus a recording HypaProcesser.

const alertConfirmMock = vi.hoisted(() => vi.fn(async () => true))
// Deterministic, script-content-derived stand-in for the real SHA-256
// `hasher` (`src/ts/parser/parser.svelte.ts`): distinct script content
// always produces a distinct hash, which is what the identity test below
// needs to tell two script versions of "the same" plugin name apart.
const hasherMock = vi.hoisted(() => vi.fn(async (data: Uint8Array) => `hash:${new TextDecoder().decode(data)}`))

const memStore = new Map<string, unknown>()
/** Every key the permission store was asked to read, in order. */
const readKeys: string[] = []
const addRisuReplacerMock = vi.hoisted(() => vi.fn())

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async (key: string) => {
                readKeys.push(key)
                return memStore.get(key) ?? null
            }),
            setItem: vi.fn(async (key: string, value: unknown) => {
                memStore.set(key, value)
            }),
            removeItem: vi.fn(async (key: string) => {
                memStore.delete(key)
            }),
        }),
    },
}))

vi.mock(import('../../plugins.svelte'), () => ({
    allowedDbKeys: [],
    customProviderStore: writable([] as string[]),
    getV2PluginAPIs: () => ({
        addRisuReplacer: addRisuReplacerMock,
        safeLocalStorage: {
            getItem: vi.fn(),
            setItem: vi.fn(),
            removeItem: vi.fn(),
            clear: vi.fn(),
            key: vi.fn(),
            keys: vi.fn(),
        },
    }),
    handlePluginInstallViaPlugin: vi.fn(),
    pluginV2: {
        providers: new Map(),
        providerOptions: new Map(),
        chatOutput: new Set(),
    },
}) as unknown as typeof import('../../plugins.svelte'))

vi.mock(import('../factory'), () => ({
    SandboxHost: class {},
}) as unknown as typeof import('../factory'))

vi.mock(import('../../../storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({}) as unknown),
}) as unknown as typeof import('../../../storage/database.svelte'))

vi.mock(import('../../pluginSafeClass'), () => ({
    SafeLocalPluginStorage: class {},
    tagWhitelist: [],
}) as unknown as typeof import('../../pluginSafeClass'))

vi.mock('dompurify', () => ({
    default: { sanitize: (v: string) => v },
}))

vi.mock(import('../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        additionalChatMenu: [],
        additionalFloatingActionButtons: [],
        additionalHamburgerMenu: [],
        additionalSettingsMenu: [],
        bodyIntercepterStore: [],
        chatPanelStore: [],
    } as unknown as typeof import('../../../stores.svelte')
})

vi.mock(import('../../../util'), () => ({
    sleep: vi.fn(async () => {}),
}) as unknown as typeof import('../../../util'))

vi.mock(import('../../../alert'), () => ({
    alertConfirm: alertConfirmMock,
    alertError: vi.fn(),
    alertNormal: vi.fn(),
}) as unknown as typeof import('../../../alert'))

vi.mock(import('../../../globalApi.svelte'), () => ({
    checkCharOrder: vi.fn(),
    forageStorage: {},
    // Resolvable so a granted `getFetchLogs()` call can be told apart from
    // a denied one (null) by its return value, not only by whether
    // `alertConfirm` fired.
    getFetchLogs: vi.fn(() => []),
}) as unknown as typeof import('../../../globalApi.svelte'))

vi.mock(import('../../../gui/colorscheme'), () => ({
    changeColorScheme: vi.fn(),
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('../../../gui/colorscheme'))

vi.mock(import('../../../platform'), () => ({
    isNodeServer: false,
    isTauri: false,
}) as unknown as typeof import('../../../platform'))

vi.mock(import('../../../process/mcp/pluginmcp'), () => ({
    registerMCPModule: vi.fn(),
    unregisterMCPModule: vi.fn(),
}) as unknown as typeof import('../../../process/mcp/pluginmcp'))

vi.mock(import('../../../process/coldstorage.svelte'), () => ({
    setColdStorageItem: vi.fn(),
    readColdStorageItem: vi.fn(),
}) as unknown as typeof import('../../../process/coldstorage.svelte'))

vi.mock(import('../../../process/files/inlays'), () => ({
    // Resolvable so a granted `readInlay()` call can be told apart from a
    // denied one (null) by its return value.
    getInlayAsset: vi.fn(async () => 'asset-data'),
    getInlayAssetCapped: vi.fn(async () => ({ status: 'read', asset: 'asset-data' })),
}) as unknown as typeof import('../../../process/files/inlays'))

vi.mock(import('../../../translator/translator'), () => ({
    getLLMCache: vi.fn(),
    searchLLMCache: vi.fn(),
}) as unknown as typeof import('../../../translator/translator'))

vi.mock(import('../../../parser/parser.svelte'), () => ({
    hasher: hasherMock,
    risuChatParser: vi.fn(),
}) as unknown as typeof import('../../../parser/parser.svelte'))

vi.mock(import('../../../model/types'), () => ({
    LLMFlags: {},
    LLMFormat: {},
    LLMProvider: {},
    LLMTokenizer: {},
}) as unknown as typeof import('../../../model/types'))

vi.mock(import('../../../process/index.svelte'), () => ({
    sendChat: vi.fn(async () => {}),
    doingChat: writable(false),
}) as unknown as typeof import('../../../process/index.svelte'))

vi.mock(import('../../../process/scripts'), () => ({
    processScriptFull: vi.fn(),
}) as unknown as typeof import('../../../process/scripts'))

vi.mock(import('../../../model/modellist'), () => ({
    getModelInfo: vi.fn(() => ({ id: 'test-model' }) as unknown),
}) as unknown as typeof import('../../../model/modellist'))

vi.mock(import('../../../process/request/request'), () => ({
    requestChatDataMain: vi.fn(),
}) as unknown as typeof import('../../../process/request/request'))

vi.mock(import('../../../process/modules'), () => ({
    getModuleLorebooks: vi.fn(),
}) as unknown as typeof import('../../../process/modules'))

vi.mock(import('../../../process/ttsHooks'), () => ({
    registerTTSPreprocessor: vi.fn(),
    unregisterTTSPreprocessor: vi.fn(),
    registerTTSPostprocessor: vi.fn(),
    unregisterTTSPostprocessor: vi.fn(),
}) as unknown as typeof import('../../../process/ttsHooks'))

/** Every processor the API constructed, with the arguments it was constructed with. */
const processers = vi.hoisted(() => [] as { args: unknown[], addCalls: string[][], searchCalls: string[], vectors: { content: string }[] }[])

vi.mock(import('../../../process/memory/hypamemory'), () => ({
    HypaProcesser: class {
        vectors: { content: string }[] = []
        record: { args: unknown[], addCalls: string[][], searchCalls: string[], vectors: { content: string }[] }
        constructor(...args: unknown[]) {
            this.record = { args, addCalls: [], searchCalls: [], vectors: this.vectors }
            processers.push(this.record)
        }
        async addText(texts: string[]) {
            this.record.addCalls.push([...texts])
            for (const content of texts) {
                this.vectors.push({ content })
            }
        }
        async similaritySearchScored(query: string) {
            this.record.searchCalls.push(query)
            return [['hit', 0.5]] as [string, number][]
        }
    },
}) as unknown as typeof import('../../../process/memory/hypamemory'))
//#endregion

import { makeRisuaiAPIV3 } from '../v3.svelte'
import { DBState } from '../../../stores.svelte'

//#region fixtures

const DAY_MS = 24 * 60 * 60 * 1000
const START = Date.parse('2030-01-01T00:00:00Z')

type EmbeddingApi = {
    similaritySearchScored: (query: unknown, documents: unknown, options?: unknown) => Promise<[string, number][]>
    createEmbeddingIndex: (options?: unknown) => Promise<{ addText: (texts: unknown) => Promise<void>, similaritySearchScored: (query: unknown) => Promise<[string, number][]> } | null>
    requestPluginPermission: (permission: string) => Promise<boolean>
}

let scriptCounter = 0

function makeApi(): { api: EmbeddingApi, script: string, name: string } {
    scriptCounter += 1
    const script = `embedding-script-${scriptCounter}`
    const name = `embedding-plugin-${scriptCounter}`
    DBState.db = { plugins: [{ name, script }] } as unknown as Database
    const plugin: RisuPlugin = { name, script, arguments: {}, realArg: {}, customLink: [], argMeta: {} }
    return { api: makeRisuaiAPIV3({} as HTMLIFrameElement, plugin) as unknown as EmbeddingApi, script, name }
}

const consentText = (name: string) => language.embeddingConsent.replace('{}', name)

beforeEach(() => {
    memStore.clear()
    readKeys.length = 0
    processers.length = 0
    alertConfirmMock.mockReset()
    alertConfirmMock.mockImplementation(async () => true)
    hasherMock.mockClear()
})

//#endregion

describe('the embedding permission', () => {
    test('E1: a grant asks with embeddingConsent and the plugin name, stores the grant under the script hash, and returns the processor result', async () => {
        const { api, script, name } = makeApi()

        const result = await api.similaritySearchScored('q', ['a', 'b'])

        expect(result).toEqual([['hit', 0.5]])
        expect(alertConfirmMock).toHaveBeenCalledTimes(1)
        expect(alertConfirmMock).toHaveBeenCalledWith(consentText(name))
        expect(language.embeddingConsent.split('{}')).toHaveLength(2)
        expect(memStore.get(`hash:${script}_embedding`)).toBe(true)
        expect(typeof memStore.get(`${name}_embedding_lastGrantTime`)).toBe('number')
        expect(memStore.has(`hash:${script}_db`)).toBe(false)
        expect(processers).toHaveLength(1)
        expect(processers[0].addCalls).toEqual([['a', 'b']])
    })

    test('E2: a no resolves [] from the root search and constructs no processor', async () => {
        const { api } = makeApi()
        alertConfirmMock.mockResolvedValue(false)

        expect(await api.similaritySearchScored('q', ['a'])).toEqual([])
        expect(processers).toHaveLength(0)
    })

    test('E3: a no resolves null from createEmbeddingIndex and constructs no processor', async () => {
        const { api } = makeApi()
        alertConfirmMock.mockResolvedValue(false)

        expect(await api.createEmbeddingIndex()).toBeNull()
        expect(processers).toHaveLength(0)
    })

    test('E6: requestPluginPermission("embedding") asks with embeddingConsent and resolves true', async () => {
        const { api, name } = makeApi()

        expect(await api.requestPluginPermission('embedding')).toBe(true)

        expect(alertConfirmMock).toHaveBeenCalledWith(consentText(name))
    })

    test('E7: options passed by the plugin never reach the processor constructor', async () => {
        const { api } = makeApi()
        const options = { model: 'openai3large', customEmbeddingUrl: 'https://x.invalid' }

        await api.similaritySearchScored('q', ['a'], options)
        const index = await api.createEmbeddingIndex(options)

        expect(index).not.toBeNull()
        expect(processers.map((record) => record.args)).toEqual([[], []])
    })

    test('A7: a malformed argument throws before any prompt, grant read or processor', async () => {
        const { api } = makeApi()

        await expect(api.similaritySearchScored(1, ['a'])).rejects.toThrow(/query must be/)
        await expect(api.similaritySearchScored('q', 'a')).rejects.toThrow(/documents must be/)

        expect(alertConfirmMock).not.toHaveBeenCalled()
        expect(readKeys).toEqual([])
        expect(processers).toHaveLength(0)
    })

    test('A7: the index methods throw on malformed input before any prompt', async () => {
        const { api } = makeApi()
        const index = await api.createEmbeddingIndex()
        alertConfirmMock.mockClear()
        readKeys.length = 0

        await expect(index!.addText('a')).rejects.toThrow(/texts must be/)
        await expect(index!.similaritySearchScored(1)).rejects.toThrow(/query must be/)

        expect(alertConfirmMock).not.toHaveBeenCalled()
        expect(readKeys).toEqual([])
    })
})

describe('the 3-day re-ask', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(START)
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    test('E5: a fresh embedding grant is asked again once 3 days and 1 ms have passed', async () => {
        const { api } = makeApi()

        expect(await api.requestPluginPermission('embedding')).toBe(true)
        vi.setSystemTime(START + 3 * DAY_MS)
        expect(await api.requestPluginPermission('embedding')).toBe(true)
        expect(alertConfirmMock).toHaveBeenCalledTimes(1)

        vi.setSystemTime(START + 3 * DAY_MS + 1)
        expect(await api.requestPluginPermission('embedding')).toBe(true)
        expect(alertConfirmMock).toHaveBeenCalledTimes(2)
    })

    test('E4: an index made under a grant asks again with embeddingConsent after the window, and a no stops both methods', async () => {
        const { api, name } = makeApi()
        const index = await api.createEmbeddingIndex()
        await index!.addText(['kept'])
        expect(alertConfirmMock).toHaveBeenCalledTimes(1)
        const addCallsBefore = processers[0].addCalls.length
        const searchCallsBefore = processers[0].searchCalls.length

        vi.setSystemTime(START + 3 * DAY_MS + 1)
        alertConfirmMock.mockResolvedValue(false)
        await index!.addText(['new'])
        const result = await index!.similaritySearchScored('q')

        expect(alertConfirmMock).toHaveBeenCalledTimes(2)
        expect(alertConfirmMock).toHaveBeenLastCalledWith(consentText(name))
        expect(result).toEqual([])
        expect(processers[0].addCalls).toHaveLength(addCallsBefore)
        expect(processers[0].searchCalls).toHaveLength(searchCallsBefore)
    })
})