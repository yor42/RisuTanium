/**
 * Request bodies for rows 7-9 of the provider API survey (#2078). Each test builds the real body through a preview
 * (nothing is sent): Ollama's `options`, OpenRouter's `reasoning` object and Anthropic cache_control parts, OpenAI's
 * `prompt_cache_key`. Docs read 2026-12-14: docs.ollama.com/api/chat, openrouter.ai reasoning-tokens and prompt-caching
 * guides, developers.openai.com prompt-caching guide and Chat Completions / Responses references.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { absorbLegacyForTest } from '../../connections/tests/legacyFixture'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))

vi.mock('../../globalApi.svelte', () => ({
    fetchNative: vi.fn(), globalFetch: vi.fn(),
    addFetchLog: vi.fn(), textifyReadableStream: vi.fn(async () => ''),
    readImage: vi.fn(), aiWatermarkingLawApplies: vi.fn(() => false), getFileSrc: vi.fn(async () => ''),
    forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
    AppendableBuffer: class {}, LocalWriter: class {}, VirtualWriter: class {}, downloadFile: vi.fn(), saveAsset: vi.fn(async () => ''),
}))
vi.mock('../../tokenizer', () => ({
    ChatTokenizer: class { constructor(_a: number, _b: string) {} async tokenizeChat() { return 1 } },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)), tokenizeNum: vi.fn(async () => [] as number[]),
}))
vi.mock('../../characters', () => ({ createBlankChar: vi.fn(() => ({ name: '', chaId: '' })), getCharImage: vi.fn() }))
vi.mock('../command', () => ({ processMultiCommand: vi.fn(async () => {}) }))
vi.mock('../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../tts', () => ({ sayTTS: vi.fn() }))
vi.mock('../../storage/database.svelte', () => ({ getDatabase: () => absorbLegacyForTest(h.db), setDatabase: vi.fn() }))
vi.mock('../../stores.svelte', () => ({
    get DBState() { return { db: absorbLegacyForTest(h.db) } },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    bodyIntercepterStore: writable(null),
}))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../alert', () => ({ alertError: vi.fn() }))
vi.mock('../files/inlays', () => ({
    saveInlayedSignature: vi.fn(), setInlayAsset: vi.fn(), writeInlayImage: vi.fn(), supportsInlayImage: vi.fn(() => false),
}))
vi.mock('../mcp/mcp', () => ({ callTool: vi.fn(), decodeToolCall: vi.fn(), encodeToolCall: vi.fn() }))
vi.mock('../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../plugins/plugins.svelte', () => ({
    customProviderStore: writable([]),
    pluginV2: { providerOptions: new Map(), providers: new Map() },
}))
vi.mock('../../plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: [] }))

import { getModelInfo } from '../../model/modellist'
import { requestOpenAI } from './openAI/requests'
import { requestOpenAIResponseAPI } from './openAI/responses'
import { openRouterModelReasons } from './providerOptions'
import { requestOllama } from './request'
import type { LLMModel } from '../../model/types'

type Preview = { body: Record<string, any>, url?: string }

async function preview(fn: (arg: never) => Promise<{ type: string, result: unknown }>, arg: Record<string, unknown>): Promise<Preview> {
    const response = await fn(arg as never)
    expect(response.type).toBe('success')
    return JSON.parse(String(response.result)) as Preview
}

const origin = { chaId: 'cha-1', chatId: 'chat-1' }
const subject = { origin } as never
const chat = [{ role: 'system', content: 'sys' }, { role: 'user', content: 'hello', cachePoint: true }, { role: 'assistant', content: 'hi' }]
const oai = (aiModel: string, extra: Record<string, unknown> = {}) => {
    const modelInfo = getModelInfo(aiModel) as LLMModel
    return preview(requestOpenAI, { formated: structuredClone(chat), modelInfo, aiModel, bias: {}, biasString: [], maxTokens: 100, previewBody: true, useStreaming: false, mode: 'model', subject, ...extra })
}

beforeEach(() => {
    for (const key of Object.keys(h.db)) { delete h.db[key] }
    Object.assign(h.db, {
        openAIKey: 'k', openrouterKey: 'k', gptVisionQuality: 'low', additionalParams: [], customModels: [], modelTools: [], OaiCompAPIKeys: {},
        temperature: 70, top_p: 0.9, top_k: 40, min_p: 0.05, repetition_penalty: 1.1, frequencyPenalty: 20, PresensePenalty: -1000,
        reasoningEffort: 2, seperateParametersEnabled: false, requestRetrys: 0, verbosity: 0, generationSeed: 0,
        openrouterRequestModel: 'anthropic/claude-sonnet-5-5', openrouterProvider: {}, ollamaURL: 'http://localhost:11434', ollamaModel: 'llama3.2',
        ollamaModelSource: 'local', ollamaThinkingMode: 'default', ollamaRequestFormat: 'ollama', jsonSchemaEnabled: false,
    })
})

describe('Ollama native chat options', () => {
    async function body(extra: Record<string, unknown> = {}) {
        return (await preview(requestOllama as never, {
            formated: structuredClone(chat), modelInfo: getModelInfo('ollama-hosted'), aiModel: 'ollama-hosted', bias: {}, maxTokens: 321,
            previewBody: true, useStreaming: false, mode: 'model', ...extra,
        })).body
    }
    test('sends the sliders and max response as the documented options object', async () => {
        const b = await body()
        expect(b.options).toEqual({
            temperature: 0.7, top_p: 0.9, top_k: 40, min_p: 0.05, repeat_penalty: 1.1, frequency_penalty: 0.2, num_predict: 321,
        })
        expect(b.options).not.toHaveProperty('presence_penalty')
    })
    test('top_k 0 and seed 0 are left out; a seed is sent when set', async () => {
        h.db.top_k = 0
        expect((await body()).options).not.toHaveProperty('top_k')
        h.db.generationSeed = 7
        expect((await body()).options.seed).toBe(7)
    })
})

describe('OpenAI chat cache points', () => {
    const proxied = (model: string) => { h.db.customProxyRequestModel = model; h.db.forceReplaceUrl = 'http://proxy.invalid/v1'; return oai('reverse_proxy', { modelInfo: { ...(getModelInfo('reverse_proxy') as LLMModel), internalID: '' } }) }
    test('a GPT-5.6 request model turns the cache point into an explicit breakpoint and drops the flag', async () => {
        const { body } = await proxied('gpt-5.6')
        expect(body.messages[1].content).toEqual([{ type: 'text', text: 'hello', prompt_cache_breakpoint: { mode: 'explicit' } }])
        expect(body.messages[0].content).toBe('sys')
        expect(JSON.stringify(body)).not.toContain('cachePoint')
    })
    test('any other OpenAI model sends plain text and no cache point', async () => {
        const { body } = await proxied('gpt-5.5')
        expect(body.messages[1].content).toBe('hello')
        expect(JSON.stringify(body)).not.toContain('prompt_cache_breakpoint')
        expect(JSON.stringify(body)).not.toContain('cachePoint')
    })
})

describe('OpenRouter', () => {
    test('known families get reasoning:{effort} from the slider and no flat reasoning_effort', async () => {
        const { body } = await oai('openrouter')
        expect(body.reasoning).toEqual({ effort: 'high' })
        expect(body).not.toHaveProperty('reasoning_effort')
    })
    test('an unknown family gets no reasoning field at all', async () => {
        h.db.openrouterRequestModel = 'meta-llama/llama-3.3-70b-instruct'
        const { body } = await oai('openrouter')
        expect(body).not.toHaveProperty('reasoning')
        expect(body).not.toHaveProperty('reasoning_effort')
    })
    test('family matcher', () => {
        for (const id of ['openai/o4-mini', 'openai/gpt-5.5', 'anthropic/claude-opus-5-5', '~anthropic/claude-sonnet-latest', 'x-ai/grok-4', 'google/gemini-2.5-pro', 'google/gemini-3.8-flash']) {
            expect(openRouterModelReasons(id)).toBe(true)
        }
        for (const id of ['openai/gpt-4o', 'google/gemini-2.0-flash', 'deepseek/deepseek-chat', 'meta-llama/llama-3', '', undefined]) {
            expect(openRouterModelReasons(id as string)).toBe(false)
        }
    })
    test('an Anthropic model keeps its cache point as a cache_control content part', async () => {
        const { body } = await oai('openrouter')
        expect(body.messages[1].content).toEqual([{ type: 'text', text: 'hello', cache_control: { type: 'ephemeral' } }])
        expect(body.messages[0].content).toBe('sys')
        expect(JSON.stringify(body)).not.toContain('cachePoint')
    })
    test('another model gets plain text and the cache point is dropped', async () => {
        h.db.openrouterRequestModel = 'openai/gpt-5.5'
        const { body } = await oai('openrouter')
        expect(body.messages[1].content).toBe('hello')
        expect(JSON.stringify(body)).not.toContain('cache_control')
    })
    test('stream_options.include_usage is not sent (deprecated by OpenRouter, usage is always returned)', async () => {
        const { body } = await oai('openrouter', { useStreaming: true })
        expect(body).not.toHaveProperty('stream_options')
    })
})

describe('OpenAI prompt_cache_key', () => {
    test('Chat Completions on the official host carries a stable per-chat key', async () => {
        const first = (await oai('gpt4o')).body
        const second = (await oai('gpt4o')).body
        expect(first.prompt_cache_key).toBe('risu-cha-1-chat-1')
        expect(second.prompt_cache_key).toBe(first.prompt_cache_key)
    })
    test('a key past 64 characters is hashed to a stable short key that differs per chat', async () => {
        const long = { chaId: 'c'.repeat(36), chatId: 'a'.repeat(36) }
        const a = (await oai('gpt4o', { subject: { origin: long } })).body.prompt_cache_key
        const again = (await oai('gpt4o', { subject: { origin: { ...long } } })).body.prompt_cache_key
        const other = (await oai('gpt4o', { subject: { origin: { ...long, chatId: 'b'.repeat(36) } } })).body.prompt_cache_key
        expect(a.length).toBeLessThanOrEqual(64)
        expect(a).toMatch(/^risu-[0-9a-f]+$/)
        expect(again).toBe(a)
        expect(other).not.toBe(a)
        expect(other.length).toBeLessThanOrEqual(64)
    })
    test('no chat, no key; a compatible host gets none', async () => {
        expect(await oai('gpt4o', { subject: undefined }).then((p) => p.body)).not.toHaveProperty('prompt_cache_key')
        const { body } = await oai('gpt4o', { customURL: 'https://proxy.example.invalid/v1/chat/completions' })
        expect(body).not.toHaveProperty('prompt_cache_key')
    })
    test('OpenRouter never gets it', async () => {
        expect((await oai('openrouter')).body).not.toHaveProperty('prompt_cache_key')
    })
    test('the Responses API on the official host carries the same key', async () => {
        const modelInfo = getModelInfo('gpt4o') as LLMModel
        const { body } = await preview(requestOpenAIResponseAPI, { formated: structuredClone(chat), modelInfo, aiModel: 'gpt4o', bias: {}, biasString: [], maxTokens: 100, previewBody: true, useStreaming: false, mode: 'model', subject })
        expect(body.prompt_cache_key).toBe('risu-cha-1-chat-1')
    })
})
