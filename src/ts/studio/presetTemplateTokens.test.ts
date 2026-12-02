// @vitest-environment jsdom
/**
 * The preset template totals against the real `tokenizePreset`, `tokenizeAccurate` and `encode` on mocked tokenizer
 * libraries (one token per character), through the real route resolver and model list. Every request that would leave
 * the process is a spy that fails the call, so an online-only route that reached the network is seen.
 * MOCKED: the page store, platform and plugin modules, the tokenizer libraries, the parser's macro step and the network.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ remoteCalls: 0, fetchCalls: 0 }))

vi.mock('src/ts/globalApi.svelte', () => ({
    getSaveMarkCount: () => 0,
    getFileSrc: async (path: string, use: string) => `blob:${use}:${path}`,
    readImage: () => Promise.resolve(undefined),
    saveAsset: vi.fn(),
    downloadFile: vi.fn(),
    fetchNative: vi.fn(async () => { h.remoteCalls++; throw new Error('fetchNative must not be reached') }),
    globalFetch: vi.fn(async () => { h.remoteCalls++; throw new Error('globalFetch must not be reached') }),
    aiWatermarkingLawApplies: () => false,
}))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const state = { db: {} as unknown }
    return {
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        ReloadGUIPointer: writable(0),
        CharConfigSubMenu: writable(0),
        SettingsMenuIndex: writable(-1),
        botMakerMode: writable(false),
        sideBarStore: writable(false),
        frozenSaveKeysStore: writable([]),
        selectedCharID: writable(0),
        clearCharEmotionCache: vi.fn(),
        DBState: state,
        selIdState: { selId: 0 },
        QuickSettings: { open: true },
    }
})
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/plugins/plugins.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { customProviderStore: writable([]), pluginV2: { providerOptions: new Map(), providers: new Map() } }
})
vi.mock('src/ts/plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: [] }))
vi.mock('src/ts/model/modelData/modelDataStore', () => ({ startModelData: vi.fn(), refreshModelDataNow: vi.fn(), refreshAllNow: vi.fn(async () => {}) }))
vi.mock('src/ts/horde/getModels', () => ({ getHordeModels: vi.fn(async () => []) }))
vi.mock('src/ts/chatShell/shellSwitch.svelte', () => ({ shellEligible: () => false }))
// The macro step depends on `consistantChar`, so the fixed and the exact totals differ.
vi.mock('src/ts/parser/parser.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/parser/parser.svelte')>()),
    risuChatParser: (text: string, args?: { tokenizeAccurate?: boolean, consistantChar?: boolean }) =>
        text.replace(/\{\{char\}\}/g, args?.consistantChar ? 'Al' : 'Alexander'),
}))
vi.mock('@dqbd/tiktoken', () => ({
    Tiktoken: class {
        free() { }
        encode(text: string) { return Array.from({ length: text.length }, () => 1) }
    },
}))
vi.mock('@dqbd/tiktoken/encoders/cl100k_base.json', () => ({ bpe_ranks: 'cl100k_base', special_tokens: {}, pat_str: '' }))
vi.mock('src/etc/o200k_base.json', () => ({ bpe_ranks: 'o200k_base', special_tokens: {}, pat_str: '' }))

import { DBState } from 'src/ts/stores.svelte'
import { tokenizePreset, type PromptItem } from '../process/prompt'
import { tokenizeAccurate } from '../tokenizer'
import { countedTexts, countPresetTemplate, requestPresetTotals, setPresetTotalsDepsForTests, type TotalsDeps } from './presetTemplateTokens'

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>

beforeAll(() => {
    vi.stubGlobal('fetch', () => {
        h.fetchCalls++
        return Promise.reject(new Error('fetch must not be reached'))
    })
})
afterAll(() => { vi.unstubAllGlobals() })
beforeEach(() => {
    h.remoteCalls = 0
    h.fetchCalls = 0
    Object.assign(dbBag(), {
        aiModel: 'gpt4o',
        customTokenizer: 'tik',
        currentPluginProvider: '',
        googleClaudeTokenizing: false,
        useTokenizerCaching: false,
        dynamicModelRegistry: false,
        google: { accessToken: 'synthetic' },
    })
})

// The app's own wiring of the counter's dependencies, which `requestPresetTotals` builds the same way on first use.
async function appDeps(): Promise<TotalsDeps> {
    const { encode } = await import('../tokenizer')
    const { resolveTokenRoute } = await import('./longText/tokenCountApp')
    const { getModelInfo } = await import('../model/modellist')
    const { risuChatParser } = await import('../parser/parser.svelte')
    return {
        encode: (text) => encode(text),
        modelName: () => getModelInfo(String(dbBag().aiModel)).name,
        route: () => resolveTokenRoute({
            aiModel: String(dbBag().aiModel),
            customTokenizer: String(dbBag().customTokenizer),
            pluginTokenizer: undefined,
            hasPluginTokenizerFunc: false,
            modelTokenizer: getModelInfo(String(dbBag().aiModel)).tokenizer,
            googleClaudeTokenizing: dbBag().googleClaudeTokenizing === true,
        }),
        parse: (text, consistantChar) => risuChatParser(text, { tokenizeAccurate: true, consistantChar }),
    }
}

const template: PromptItem[] = [
    { type: 'plain', type2: 'main', text: 'You are {{char}}. {{slot}} and {{slot}} again', role: 'system' },
    { type: 'jailbreak', type2: 'normal', text: 'Stay as {{char}}', role: 'user' },
    { type: 'persona', innerFormat: '<persona>{{slot}}</persona> {{char}}' },
    { type: 'description', innerFormat: '' },
    { type: 'authornote', defaultText: 'not counted at all', innerFormat: 'Note: {{slot}}' },
    { type: 'memory' },
    { type: 'cot', type2: 'normal', text: 'cot is not counted', role: 'system' },
    { type: 'chatML', text: 'chatML is not counted' },
    { type: 'lorebook' },
    { type: 'chat', rangeStart: 0, rangeEnd: 'end' },
]

describe('countedTexts', () => {
    test('counts plain and jailbreak text and a non-empty innerFormat of the four typed kinds only', () => {
        expect(countedTexts(template)).toEqual([
            'You are {{char}}. {{slot}} and {{slot}} again',
            'Stay as {{char}}',
            '<persona>{{slot}}</persona> {{char}}',
            'Note: {{slot}}',
        ])
    })

    test('skips non-string counted values and entries that are not objects', () => {
        expect(countedTexts([null, 4, 'x', { type: 'plain', text: 7 }, { type: 'persona', innerFormat: 9 }, { type: 'jailbreak', text: 'kept' }])).toEqual(['kept'])
    })
})

describe('T-c1 local route', () => {
    test('totals equal tokenizePreset for the fixed and the exact count, with a text holding two {{slot}}', async () => {
        const totals = await countPresetTemplate(template, await appDeps())
        expect(totals.estimate).toBeNull()
        expect(totals.fixed).toBe(await tokenizePreset(template, true))
        expect(totals.exact).toBe(await tokenizePreset(template, false))
        expect(totals.fixed).not.toBe(totals.exact)
        // Only the first `{{slot}}` of a text is removed, as `tokenizeAccurate` does.
        const twoSlots = [{ type: 'plain', type2: 'normal', text: 'a{{slot}}b{{slot}}c', role: 'system' }]
        const counted = await countPresetTemplate(twoSlots, await appDeps())
        expect(counted.exact).toBe(await tokenizeAccurate('a{{slot}}b{{slot}}c', false))
        expect(counted.exact).toBe('ab{{slot}}c'.length)
    })

    test('a non-string text is skipped by Studio, which classic would throw on', async () => {
        const broken = [...template, { type: 'plain', type2: 'normal', text: 12, role: 'system' }] as unknown as PromptItem[]
        const totals = await countPresetTemplate(broken, await appDeps())
        expect(totals.fixed).toBe(await tokenizePreset(template, true))
        await expect(tokenizePreset(broken, true)).rejects.toThrow()
    })

    test('the model name is the active model of the deps', async () => {
        const totals = await countPresetTemplate(template, await appDeps())
        expect(totals.model.length).toBeGreaterThan(0)
        expect(totals.model).toBe((await appDeps()).modelName())
    })
})

describe('T-c1 online-only route', () => {
    test('no request is made, the totals are estimates and the reason is online-only', async () => {
        Object.assign(dbBag(), { aiModel: 'gemini-flash-latest', googleClaudeTokenizing: true })
        const totals = await countPresetTemplate(template, await appDeps())
        expect(totals.estimate).toBe('online-only')
        expect(totals.fixed).toBeGreaterThan(0)
        expect(h.remoteCalls).toBe(0)
        expect(h.fetchCalls).toBe(0)
    })

    test('an online-only route with nothing to count still reports the estimate', async () => {
        Object.assign(dbBag(), { aiModel: 'gemini-flash-latest', googleClaudeTokenizing: true })
        const totals = await countPresetTemplate([], await appDeps())
        expect(totals).toMatchObject({ fixed: 0, exact: 0, estimate: 'online-only' })
    })
})

describe('requestPresetTotals', () => {
    test('without a seam it loads the app wiring and counts like countPresetTemplate', async () => {
        expect(await requestPresetTotals(template)).toEqual(await countPresetTemplate(template, await appDeps()))
    })

    test('counts through the injected deps and never rejects', async () => {
        const deps: TotalsDeps = {
            encode: async (text) => Array.from({ length: text.length }, () => 1),
            modelName: () => 'Seam',
            route: () => ({ kind: 'local', tokenizer: 'cl100k_base' }),
            parse: (text) => text,
        }
        setPresetTotalsDepsForTests(deps)
        try {
            expect(await requestPresetTotals([{ type: 'plain', text: 'abc' }])).toEqual({ fixed: 3, exact: 3, model: 'Seam', estimate: null })
            setPresetTotalsDepsForTests({ ...deps, encode: async () => { throw new Error('encode failed') } })
            expect(await requestPresetTotals([{ type: 'plain', text: 'abc' }])).toMatchObject({ estimate: 'error' })
        } finally {
            setPresetTotalsDepsForTests(null)
        }
    })
})
