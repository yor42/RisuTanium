/**
 * Iris model gate for plugin models: `irisModelUnsupported` stays true for every plugin model and `irisModelIsPlugin` tells the
 * panels which notice to show.
 *
 * Drives the real `modellist` registry and the real `irisSession` module. MOCKED: the database holder, the plugin registry
 * module (a plain array that the test fills like `addProvider` does), the request, module, prompt and storage modules that
 * `irisSession` imports. Nothing here says anything about a native backend. Synthetic ids only.
 *
 * Labels: R = regression reproducer (fails while `irisModelIsPlugin` is absent), G = compatibility guard.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { LLMFlags, LLMFormat, LLMProvider, LLMTokenizer } from 'src/ts/model/types'

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
    plugins: [] as Array<Record<string, unknown>>,
}))

vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) },
}))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => h.db }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        get DBState() { return { db: h.db } },
        irisStore: { open: false, view: 'sheet' },
        selIdState: { selId: -1 },
        selectedCharID: writable(-1),
    }
})
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/globalApi.svelte', () => ({ fetchNative: vi.fn(), globalFetch: vi.fn() }))
vi.mock('src/ts/model/modelData/modelDataStore', () => ({
    startModelData: vi.fn(), refreshModelDataNow: vi.fn(), loadProviderLists: vi.fn(), saveProviderLists: vi.fn(),
}))
vi.mock('src/ts/plugins/plugins.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { customProviderStore: writable([]), pluginV2: { providerOptions: new Map(), providers: new Map() } }
})
vi.mock('src/ts/plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: h.plugins }))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: vi.fn() }))
vi.mock('src/ts/process/moduleRefList', () => ({ hasModuleStubs: vi.fn(() => false) }))
vi.mock('src/ts/process/moduleEnsure', () => ({ ensureCurrentModulesOrAlert: vi.fn(async () => true) }))
vi.mock('src/ts/process/mcp/irisclient', () => ({ irisToolList: vi.fn(async () => []), IRIS_URL: 'iris://test' }))
vi.mock('src/ts/iris', () => ({ getIrisSystemPrompt: vi.fn(async () => 'system') }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertConfirm: vi.fn(async () => true) }))

import { irisModelIsPlugin, irisModelUnsupported } from '../irisSession.svelte'

function useModel(subModel: string): void {
    h.db = { subModel, seperateModels: {}, customModels: [] }
}

beforeEach(() => {
    h.plugins.length = 0
})

describe('Iris model gate for plugin models', () => {
    test('R: a registered plugin model is unsupported and a plugin model', () => {
        h.plugins.push({
            id: 'pluginmodel:::probe', name: 'Probe', shortName: 'Probe', fullName: 'Probe', internalID: 'pluginmodel:::probe',
            provider: LLMProvider.AsIs, format: LLMFormat.Plugin, flags: [LLMFlags.hasFullSystemPrompt], parameters: [], tokenizer: LLMTokenizer.Unknown,
        })
        useModel('pluginmodel:::probe')
        expect(irisModelUnsupported()).toBe(true)
        expect(irisModelIsPlugin()).toBe(true)
    })

    test('R: an unregistered plugin model id is unsupported and a plugin model', () => {
        useModel('pluginmodel:::gone')
        expect(irisModelUnsupported()).toBe(true)
        expect(irisModelIsPlugin()).toBe(true)
    })

    test('R: a stored custom model whose format is Plugin is a plugin model', () => {
        h.db = {
            subModel: 'xcustom:::mine', seperateModels: {},
            customModels: [{ id: 'xcustom:::mine', name: 'Mine', internalId: 'mine', format: LLMFormat.Plugin, flags: [], tokenizer: LLMTokenizer.Unknown }],
        }
        expect(irisModelUnsupported()).toBe(true)
        expect(irisModelIsPlugin()).toBe(true)
    })

    test('G: an unsupported non-plugin format is unsupported but not a plugin model', () => {
        h.db = {
            subModel: 'xcustom:::horde', seperateModels: {},
            customModels: [{ id: 'xcustom:::horde', name: 'Horde', internalId: 'horde', format: LLMFormat.Horde, flags: [], tokenizer: LLMTokenizer.Unknown }],
        }
        expect(irisModelUnsupported()).toBe(true)
        expect(irisModelIsPlugin()).toBe(false)
    })

    test('G: a supported model is neither unsupported nor a plugin model', () => {
        h.db = {
            subModel: 'xcustom:::oai', seperateModels: {},
            customModels: [{ id: 'xcustom:::oai', name: 'Oai', internalId: 'oai', format: LLMFormat.OpenAICompatible, flags: [], tokenizer: LLMTokenizer.Unknown }],
        }
        expect(irisModelUnsupported()).toBe(false)
        expect(irisModelIsPlugin()).toBe(false)
    })
})
