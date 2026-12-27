/**
 * The thought-boundary allow-list, `../typedThoughts`, over the real model list, and what the real stream readers put in
 * front of the segmenter on the routes it allows and on two it refuses. Synthetic wire bytes; no request is made.
 */
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({ db: {} as { customModels?: unknown[] } }))

vi.mock('../../../storage/database.svelte', () => ({ getDatabase: () => h.db }))
vi.mock('../../../stores.svelte', () => ({
    get DBState() { return { db: {} } },
    selectedCharID: writable(-1),
}))
vi.mock('../../../model/modelData/modelDataStore', () => ({ startModelData: vi.fn(), refreshModelDataNow: vi.fn() }))
vi.mock('../../../globalApi.svelte', () => ({ fetchNative: vi.fn(), globalFetch: vi.fn() }))
vi.mock('../../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../../plugins/plugins.svelte', () => ({ customProviderStore: writable([]), pluginV2: { providerOptions: new Map(), providers: new Map() } }))
vi.mock('../../../plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: [{ id: 'pluginmodel:::probe', name: 'Probe', provider: 4, format: 12, flags: [] }] }))
vi.mock('../../templates/jsonSchema', () => ({ extractJSON: (data: string) => data }))

import { LLMFormat, LLMProvider } from '../../../model/types'
import { createAnthropicStreamReader } from '../../request/anthropicStreamRead'
import { geminiDisplayText, geminiReadRuleOf, geminiStreamTransform } from '../../request/geminiStreamTransform'
import { openAIChatStreamTransform } from '../../request/openAI/chatStreamTransform'
import { createSpeechSegmenter } from '../speech/segmenter'

describe('the allow-list (T12)', () => {
    let typedThoughts: typeof import('../typedThoughts').typedThoughts
    let models: typeof import('../../../model/modellist')

    beforeAll(async () => {
        typedThoughts = (await import('../typedThoughts')).typedThoughts
        models = await import('../../../model/modellist')
    })

    const allows = (id: string, streamGeminiThoughts = false) => typedThoughts({ pin: null, model: models.getModelInfo(id), streamGeminiThoughts })
    const route = (provider: LLMProvider, format: LLMFormat) => ({ provider, format })
    const PAIRS: Array<[LLMProvider, LLMFormat]> = [
        [LLMProvider.OpenAI, LLMFormat.OpenAICompatible],
        [LLMProvider.Anthropic, LLMFormat.Anthropic],
        [LLMProvider.GoogleCloud, LLMFormat.GoogleCloud],
        [LLMProvider.VertexAI, LLMFormat.VertexAIGemini],
    ]

    test('over the real model list the allowed set is the four pairs and DeepSeek\'s own service, the only one with an own endpoint', () => {
        const allowed = models.LLMModels.filter((model) => typedThoughts({ pin: null, model, streamGeminiThoughts: false }))
        expect([...new Set(allowed.map((model) => `${model.provider}/${model.format}`))].sort())
            .toEqual([...PAIRS, [LLMProvider.DeepSeek, LLMFormat.OpenAICompatible]].map(([provider, format]) => `${provider}/${format}`).sort())
        expect(allowed.filter((model) => model.endpoint !== undefined)).toEqual(models.LLMModels.filter((model) => model.provider === LLMProvider.DeepSeek))
    })

    test('DeepSeek on another endpoint or with a pin is refused', () => {
        const deepSeek = models.LLMModels.find((model) => model.provider === LLMProvider.DeepSeek)!
        expect(typedThoughts({ pin: null, model: deepSeek })).toBe(true)
        expect(typedThoughts({ pin: null, model: { ...deepSeek, endpoint: 'https://server.example.invalid/chat/completions' } })).toBe(false)
        expect(typedThoughts({ pin: {}, model: deepSeek })).toBe(false)
    })

    test('no provider and format outside the four pairs is allowed', () => {
        const allowed: string[] = []
        for (const provider of Object.values(LLMProvider)) {
            for (const format of Object.values(LLMFormat)) {
                if (typedThoughts({ pin: null, model: route(provider, format) })) allowed.push(`${provider}/${format}`)
            }
        }
        expect(allowed.sort()).toEqual(PAIRS.map(([provider, format]) => `${provider}/${format}`).sort())
    })

    test('an allowed pair with a pin or with an own endpoint is refused', () => {
        for (const [provider, format] of PAIRS) {
            expect(typedThoughts({ pin: null, model: route(provider, format) })).toBe(true)
            expect(typedThoughts({ pin: { url: 'https://server.example.invalid' }, model: route(provider, format) })).toBe(false)
            expect(typedThoughts({ pin: null, model: { ...route(provider, format), endpoint: 'https://server.example.invalid' } })).toBe(false)
        }
    })

    test('a missing provider or format is refused', () => {
        expect(typedThoughts({ pin: null, model: { format: LLMFormat.OpenAICompatible } })).toBe(false)
        expect(typedThoughts({ pin: null, model: { provider: LLMProvider.OpenAI } })).toBe(false)
    })

    test('guard: the Custom API, custom, plugin, OpenRouter and unresolved models are refused', () => {
        h.db = { customModels: [{ id: 'xcustom:::a', internalId: 'a', name: 'a', format: LLMFormat.Anthropic, flags: [], tokenizer: 0 }] }
        expect(models.getModelInfo('reverse_proxy').id).toBe('reverse_proxy')
        expect(models.getModelInfo('xcustom:::a').format).toBe(LLMFormat.Anthropic)
        for (const id of ['reverse_proxy', 'xcustom:::a', 'pluginmodel:::probe', 'pluginmodel:::gone', 'openrouter', 'an-unresolved-id']) {
            expect(allows(id), id).toBe(false)
        }
    })

    test('the Gemini thought setting refuses only the Google and Vertex pairs', () => {
        for (const [provider, format] of PAIRS) {
            const google = provider === LLMProvider.GoogleCloud || provider === LLMProvider.VertexAI
            expect(typedThoughts({ pin: null, model: route(provider, format), streamGeminiThoughts: true })).toBe(!google)
        }
    })
})

const encoder = new TextEncoder()
const sse = (data: object) => `data: ${JSON.stringify(data)}\n\n`

/** The snapshots a transform emits for `body`, fed in pieces of `size` characters. */
async function snapshotsOf(transform: TransformStream<Uint8Array, Record<string, string>>, body: string, size: number): Promise<Array<Record<string, string>>> {
    const bytes = encoder.encode(body)
    const source = new ReadableStream<Uint8Array>({
        start(controller) {
            for (let at = 0; at < bytes.length; at += size) controller.enqueue(bytes.slice(at, at + size))
            controller.close()
        },
    })
    const out: Array<Record<string, string>> = []
    const reader = source.pipeThrough(transform).getReader()
    for (;;) {
        const { done, value } = await reader.read()
        if (done) return out
        out.push(value)
    }
}

/** The sentences the segmenter emits while the snapshots arrive, before any final text. */
function spokenEarly(texts: string[]): string {
    const segmenter = createSpeechSegmenter()
    return texts.flatMap((text) => segmenter.push(text)).flatMap((event) => event.kind === 'segment' ? [event.segment.text] : []).join(' ')
}

const SIZES = [7, 61, 100_000]
const THOUGHT = 'The SECRET plan is this. Then more SECRET. '
const ANSWER = 'Here is the answer. It has two sentences. End'

function anthropicTexts(events: object[], size: number): string[] {
    const reader = createAnthropicStreamReader({})
    const bytes = encoder.encode(events.map(sse).join(''))
    const texts: string[] = []
    for (let at = 0; at < bytes.length; at += size) {
        reader.feed(bytes.slice(at, at + size))
        texts.push(reader.text())
    }
    return texts
}

const delta = (value: object) => ({ type: 'content_block_delta', delta: value })

const openAIBody = (deltas: object[]) => deltas.map((value) => sse({ choices: [{ index: 0, delta: value }] })).join('')

async function openAITexts(deltas: object[], size: number, deepSeekThinkingOutput = false): Promise<string[]> {
    const transform = openAIChatStreamTransform({ deepSeekThinkingOutput, extractJson: null, jsonSchema: false, multiGen: false }, {})
    return (await snapshotsOf(transform, openAIBody(deltas), size)).map((snapshot) => snapshot['0'] ?? '')
}

async function geminiTexts(parts: object[], size: number, streamGeminiThoughts: boolean): Promise<string[]> {
    const rule = geminiReadRuleOf({ modelInfo: { id: 'gemini', format: LLMFormat.GoogleCloud } }, { streamGeminiThoughts })
    const body = parts.map((part) => sse({ candidates: [{ content: { parts: [part] } }] })).join('')
    return (await snapshotsOf(geminiStreamTransform(rule, {}), body, size)).map((snapshot) => geminiDisplayText(snapshot, rule, undefined, ''))
}

/** Splits into small pieces, so a sentence arrives over several snapshots. */
const pieces = (text: string) => text.match(/.{1,6}/gs) ?? []

describe('allowed routes speak no thought early (T13, compatibility guard: the readers are not changed)', () => {
    test('Anthropic: typed thinking deltas and a redacted block, early and late', () => {
        const thought = [...pieces(THOUGHT).map((thinking) => delta({ type: 'thinking_delta', thinking })), delta({ type: 'redacted_thinking' })]
        const content = pieces(ANSWER).map((text) => delta({ type: 'text_delta', text }))
        for (const size of SIZES) {
            expect(spokenEarly(anthropicTexts([...thought, ...content], size))).not.toContain('SECRET')
            expect(spokenEarly(anthropicTexts([...content, ...thought], size))).not.toContain('SECRET')
        }
        // The control: the same harness does speak a thoughtless answer early.
        expect(spokenEarly(anthropicTexts(content, 7))).toContain('Here is the answer.')
    })

    test('the overload placeholder is never committed', () => {
        expect(spokenEarly(['Overload detected, retrying...', '', 'A new answer. And'])).toBe('A new answer.')
    })

    test('OpenAI: a typed reasoning field, early and late', async () => {
        const reasoning = pieces(THOUGHT).map((reasoning_content) => ({ reasoning_content }))
        const content = pieces(ANSWER).map((value) => ({ content: value }))
        for (const size of SIZES) {
            expect(spokenEarly(await openAITexts([...reasoning, ...content], size))).not.toContain('SECRET')
            expect(spokenEarly(await openAITexts([...content, ...reasoning], size))).not.toContain('SECRET')
        }
        expect(spokenEarly(await openAITexts(content, 7))).toContain('Here is the answer.')
    })

    test('guard: DeepSeek: reasoning_content and a <think> mark in the text, early and late', async () => {
        const reasoning = pieces(THOUGHT).map((reasoning_content) => ({ reasoning_content }))
        const marked = pieces(`<think>${THOUGHT}</think>`).map((value) => ({ content: value }))
        const content = pieces(ANSWER).map((value) => ({ content: value }))
        for (const thought of [reasoning, marked]) {
            for (const size of SIZES) {
                expect(spokenEarly(await openAITexts([...thought, ...content], size, true))).not.toContain('SECRET')
                expect(spokenEarly(await openAITexts([...content, ...thought], size, true))).not.toContain('SECRET')
            }
        }
        expect(spokenEarly(await openAITexts([...content, ...marked], 7, true))).toContain('Here is the answer.')
    })

    test('Gemini and Vertex with thoughts not streamed: typed thought parts, early and late', async () => {
        const thought = pieces(THOUGHT).map((text) => ({ text, thought: true }))
        const content = pieces(ANSWER).map((text) => ({ text }))
        for (const size of SIZES) {
            expect(spokenEarly(await geminiTexts([...thought, ...content], size, false))).not.toContain('SECRET')
            expect(spokenEarly(await geminiTexts([...content, ...thought], size, false))).not.toContain('SECRET')
        }
        expect(spokenEarly(await geminiTexts(content, 7, false))).toContain('Here is the answer.')
    })
})

describe('why the final-only rows exist (T14, diagnostic)', () => {
    test('streamed Gemini thoughts show the latest thought as plain text, and it is spoken', async () => {
        const parts = [{ text: THOUGHT, thought: true }, ...pieces(ANSWER).map((text) => ({ text }))]
        expect(spokenEarly(await geminiTexts(parts.slice(0, 1), 7, true))).toContain('SECRET')
    })

    test('a template-supplied opener leaves reasoning as plain text until the closer, and it is spoken', async () => {
        const content = pieces(`${THOUGHT}</think>${ANSWER}`).map((value) => ({ content: value }))
        expect(spokenEarly(await openAITexts(content, 7, true))).toContain('SECRET')
    })
})
