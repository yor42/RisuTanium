/**
 * The reasoning settings ticked for the user's own servers, driven through the real `getModelInfo`: nothing is added until it
 * is ticked, only names from the closed list are added, and only for a format that has a place for them.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { LLMFormat, LLMTokenizer } from '../../types'

const h = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))

vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => h.db }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { get DBState() { return { db: h.db } }, selectedCharID: writable(-1) }
})
vi.mock('src/ts/globalApi.svelte', () => ({ fetchNative: vi.fn(), globalFetch: vi.fn() }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/plugins/plugins.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { customProviderStore: writable([]), pluginV2: { providerOptions: new Map(), providers: new Map() } }
})
vi.mock('src/ts/plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: [] }))

import { getModelInfo } from 'src/ts/model/modellist'

const ID = 'xcustom:::mine'
const REASONING = ['reasoning_effort', 'reasoning_effort_none', 'reasoning_effort_xhigh', 'reasoning_effort_max', 'verbosity']

function own(id: string, format: LLMFormat, ticked: unknown): string[] {
    h.db.customModels = [{ id: ID, internalId: 'm', format, tokenizer: LLMTokenizer.Unknown, name: 'Mine', params: '', flags: [], reasoning: ticked }]
    h.db.customAPIFormat = format
    h.db.customApiReasoning = ticked
    return getModelInfo(id).parameters.filter((parameter) => REASONING.includes(parameter))
}

beforeEach(() => {
    vi.stubGlobal('safeStructuredClone', <T>(value: T): T => structuredClone(value))
    h.db = { enableCustomFlags: false, customFlags: [] }
})

describe.each([['the Custom API', 'reverse_proxy'], ['a custom model', ID]])('%s', (_name, id) => {
    test.each([LLMFormat.OpenAICompatible, LLMFormat.OpenAIResponseAPI])('format %i: ticked settings are added, others are not', (format) => {
        expect(own(id, format, undefined)).toEqual([])
        expect(own(id, format, ['verbosity', 'reasoning_effort'])).toEqual(['reasoning_effort', 'verbosity'])
        expect(own(id, format, REASONING)).toEqual(REASONING)
    })

    test('a level without the effort, an unknown name and a value of another shape add nothing', () => {
        expect(own(id, LLMFormat.OpenAICompatible, ['reasoning_effort_max', 'nope'])).toEqual([])
        expect(own(id, LLMFormat.OpenAICompatible, 'reasoning_effort')).toEqual([])
    })

    test.each([LLMFormat.Anthropic, LLMFormat.GoogleCloud, LLMFormat.Mistral])('format %i has no place for them', (format) => {
        expect(own(id, format, REASONING)).toEqual([])
    })
})
