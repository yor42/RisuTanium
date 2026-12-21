/**
 * Request bodies for the newest provider models (#2076). Each test builds the real request through a
 * preview (no request is sent) for a catalog id or an id added through the provider list, and asserts the
 * body the provider receives: no sampling for Claude 5.5 / Fable 5.2, no effort none for GPT-6, a thinking
 * level and no budget or sampling for Gemini 4, DeepSeek effort at the top level.
 * Sources read 2026-12-14: platform.claude.com Fable 5.2, Opus 5.5, Sonnet 5.5 and Haiku 5.5 migration guides;
 * developers.openai.com reasoning guide; ai.google.dev thinking, deprecations and Gemini 4 Neon pages;
 * api-docs.deepseek.com thinking mode. Mocked: transports, database, stores, plugins.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { absorbLegacyForTest } from '../../connections/tests/legacyFixture'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
}))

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
    saveInlayedSignature: vi.fn(),
    setInlayAsset: vi.fn(),
    writeInlayImage: vi.fn(),
    supportsInlayImage: vi.fn(() => false),
}))
vi.mock('../mcp/mcp', () => ({ callTool: vi.fn(), decodeToolCall: vi.fn(), encodeToolCall: vi.fn() }))
vi.mock('../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../plugins/plugins.svelte', () => ({
    customProviderStore: writable([]),
    pluginV2: { providerOptions: new Map(), providers: new Map() },
}))
vi.mock('../../plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: [] }))

import { getModelInfo } from '../../model/modellist'
import { buildAddedModel } from '../../model/modelData/addedModelsData'
import { applyParameters } from './shared'
import { requestClaude } from './anthropic'
import { requestGoogleCloudVertex } from './google'
import { requestOpenAI } from './openAI/requests'
import { LLMFlags, LLMFormat, LLMProvider, LLMTokenizer, type LLMModel } from '../../model/types'
import { modelIdStatus } from '../../model/modelStatus'

type Preview = { body: Record<string, any> }

async function preview<T>(fn: (arg: never) => Promise<{ type: string, result: unknown }>, arg: Record<string, unknown>): Promise<Preview> {
    const response = await fn(arg as never)
    expect(response.type).toBe('success')
    return JSON.parse(String(response.result)) as Preview
}

const chat = [{ role: 'user', content: 'hello' }]
const claudeBody = (model: LLMModel) => preview(requestClaude, { formated: chat, modelInfo: model, aiModel: model.id, maxTokens: 100, previewBody: true, useStreaming: false, mode: 'model' })
const geminiBody = (model: LLMModel) => preview(requestGoogleCloudVertex, { formated: chat, modelInfo: model, maxTokens: 100, previewBody: true, useStreaming: false, mode: 'model' })

beforeEach(() => {
    for (const key of Object.keys(h.db)) { delete h.db[key] }
    Object.assign(h.db, {
        claudeAPIKey: 'plain-key', openAIKey: 'k', google: { accessToken: 'plain-key', projectId: 'proj' }, vertexRegion: 'us-central1',
        gptVisionQuality: 'low', additionalParams: [], customModels: [], modelTools: [], OaiCompAPIKeys: {},
        temperature: 70, top_p: 0.9, top_k: 40, reasoningEffort: -1, thinkingType: 'off', adaptiveThinkingEffort: 'high',
        thinkingTokens: 4000, seperateParametersEnabled: false, requestRetrys: 0, verbosity: 0,
        deepseekThinkingType: 'enabled', deepseekReasoningEffort: 'max',
    })
})

const CLAUDE_IDS = ['claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']

describe.each(CLAUDE_IDS)('Claude %s', (id) => {
    const variants: Array<[string, () => LLMModel]> = [
        ['catalog entry', () => getModelInfo(id) as LLMModel],
        ['provider-list entry', () => buildAddedModel('anthropic', id)],
    ]
    test.each(variants)('%s sends no sampling and omits thinking when off', async (_label, make) => {
        const { body } = await claudeBody(make())
        for (const key of ['temperature', 'top_p', 'top_k']) { expect(body).not.toHaveProperty(key) }
        expect(body).not.toHaveProperty('thinking')
    })
    test.each(variants)('%s sends adaptive thinking with output_config effort, never a budget', async (_label, make) => {
        h.db.thinkingType = 'adaptive'
        h.db.adaptiveThinkingEffort = 'max'
        const { body } = await claudeBody(make())
        expect(body.thinking).toEqual({ type: 'adaptive', display: 'summarized' })
        expect(body.output_config).toEqual({ effort: 'max' })
        expect(JSON.stringify(body)).not.toContain('budget_tokens')
    })
    test.each(variants)('%s keeps xhigh only where documented', async (_label, make) => {
        h.db.thinkingType = 'adaptive'
        h.db.adaptiveThinkingEffort = 'xhigh'
        const { body } = await claudeBody(make())
        expect(body.output_config).toEqual({ effort: id === 'claude-haiku-5-5' ? 'high' : 'xhigh' })
    })
})

describe('Claude added ids outside the documented pattern', () => {
    test('guard: claude-sonnet-4-6 keeps the generic entry with sampling and budget thinking', () => {
        const model = buildAddedModel('anthropic', 'claude-sonnet-4-6')
        expect(model.parameters).toEqual(['temperature', 'top_k', 'top_p', 'thinking_tokens'])
    })
    test('claude-opus-5 (accepts disabled) still disables thinking when off', async () => {
        const { body } = await claudeBody(buildAddedModel('anthropic', 'claude-opus-5'))
        expect(body.thinking).toEqual({ type: 'disabled' })
        expect(body).not.toHaveProperty('temperature')
    })
    test('a dated 5.5 id follows the 5.5 rules', () => {
        const model = buildAddedModel('anthropic', 'claude-sonnet-5-5-20261201')
        expect(model.parameters).toEqual([])
        expect(model.flags).toContain(LLMFlags.claudeThinkingAlwaysOn)
    })
})

describe('GPT-6 effort', () => {
    const ids = ['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6-astra', 'gpt-6-luna']
    const variants: Array<[string, (id: string) => LLMModel]> = [
        ['catalog', (id) => getModelInfo(id) as LLMModel],
        ['provider list', (id) => buildAddedModel('openai', id)],
    ]
    for (const [label, make] of variants) {
        test.each(ids)(`${label} %s never sends none or minimal`, (id) => {
            const model = make(id)
            for (const stored of [-1, 0, 1, 2]) {
                h.db.reasoningEffort = stored
                const body = applyParameters({}, model.parameters, {}, 'model', { modelId: id })
                expect(['medium', 'high']).toContain(body.reasoning_effort)
            }
        })
    }
    test('6.3 reaches max, earlier GPT-6 stops at high', () => {
        h.db.reasoningEffort = 4
        expect(applyParameters({}, getModelInfo('gpt-6.3-astra')!.parameters, {}, 'model', { modelId: 'x' }).reasoning_effort).toBe('max')
        expect(applyParameters({}, getModelInfo('gpt-6.1-sol')!.parameters, {}, 'model', { modelId: 'x' }).reasoning_effort).toBe('high')
        expect(applyParameters({}, buildAddedModel('openai', 'gpt-6.4-astra').parameters, {}, 'model', { modelId: 'x' }).reasoning_effort).toBe('max')
    })
    test('guard: gpt-5.5 keeps effort none', () => {
        h.db.reasoningEffort = -1
        expect(applyParameters({}, getModelInfo('gpt-5.5')!.parameters, {}, 'model', { modelId: 'gpt-5.5' }).reasoning_effort).toBe('none')
        expect(buildAddedModel('openai', 'gpt-5.5-x').parameters).toContain('reasoning_effort_none')
    })
})

describe('Gemini 4', () => {
    const ids = ['gemini-4-carbon', 'gemini-4-neon', 'gemini-4-hydrogen', 'gemini-4-argon']
    const variants: Array<[string, (id: string) => LLMModel]> = [
        ['catalog', (id) => getModelInfo(id) as LLMModel],
        ['provider list', (id) => buildAddedModel('google', id)],
    ]
    for (const [label, make] of variants) {
        test.each(ids)(`${label} %s sends thinkingLevel, no budget and no sampling`, async (id) => {
            h.db.reasoningEffort = 1
            const { body } = await geminiBody(make(id))
            const config = body.generation_config ?? {}
            expect(config.thinkingConfig?.thinkingLevel).toBe('medium')
            expect(JSON.stringify(body)).not.toContain('thinkingBudget')
            for (const key of ['temperature', 'topP', 'topK']) { expect(config).not.toHaveProperty(key) }
        })
    }
    test('an added Gemini 4 id sends its leading system prompt as systemInstruction', async () => {
        const model = buildAddedModel('google', 'gemini-4-neon')
        const { body } = await preview(requestGoogleCloudVertex, { formated: [{ role: 'system', content: 'be brief' }, ...chat], modelInfo: model, maxTokens: 100, previewBody: true, useStreaming: false, mode: 'model' })
        expect(JSON.stringify(body.system_instruction ?? body.systemInstruction)).toContain('be brief')
    })
    test('guard: an added gemini-2.5-flash id keeps the budget and sampling set', () => {
        expect(buildAddedModel('google', 'gemini-2.5-flash').parameters).toContain('thinking_tokens')
    })
})

describe('gemini-2.5-pro status', () => {
    test('is redirected to gemini-3.8-flash from 2026-12-01', () => {
        const status = modelIdStatus("gemini-2.5-pro", { now: new Date(2026, 11, 14, 12) })
        expect(status).toMatchObject({ kind: 'redirected', target: 'gemini-3.8-flash' })
    })
})

describe('DeepSeek effort placement', () => {
    test('effort is a top-level reasoning_effort; thinking only carries the type', async () => {
        const model: LLMModel = {
            id: 'deepseek-x', name: 'x', provider: LLMProvider.DeepSeek, format: LLMFormat.OpenAICompatible,
            flags: [LLMFlags.deepSeekThinkingToggle, LLMFlags.hasStreaming], parameters: ['temperature'], tokenizer: LLMTokenizer.tiktokenO200Base,
        }
        const { body } = await preview(requestOpenAI, { formated: chat, modelInfo: model, aiModel: 'deepseek-x', biasString: [], bias: {}, maxTokens: 100, previewBody: true, useStreaming: false, mode: 'model' })
        expect(body.thinking).toEqual({ type: 'enabled' })
        expect(body.reasoning_effort).toBe('max')
    })
    test('a Low effort is sent as the top-level reasoning_effort', async () => {
        h.db.deepseekReasoningEffort = 'low'
        const model: LLMModel = {
            id: 'deepseek-x', name: 'x', provider: LLMProvider.DeepSeek, format: LLMFormat.OpenAICompatible,
            flags: [LLMFlags.deepSeekThinkingToggle, LLMFlags.hasStreaming], parameters: ['temperature'], tokenizer: LLMTokenizer.tiktokenO200Base,
        }
        const { body } = await preview(requestOpenAI, { formated: chat, modelInfo: model, aiModel: 'deepseek-x', biasString: [], bias: {}, maxTokens: 100, previewBody: true, useStreaming: false, mode: 'model' })
        expect(body.thinking).toEqual({ type: 'enabled' })
        expect(body.reasoning_effort).toBe('low')
    })
})
