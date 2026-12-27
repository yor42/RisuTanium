/** Which models a workspace-free run offers the pure built-in tools to. Real catalog; only the database is a stub. */
import { describe, expect, test, vi } from 'vitest'

vi.mock('../../../stores.svelte', () => ({ DBState: { db: { customModels: [{ id: 'xcustom:::m1', name: 'M1', internalId: 'm1', format: 0, flags: [], tokenizer: 0 }] } }, selIdState: { selId: -1 } }))

import { LLMFormat, LLMModels } from '../../../model/modellist'
import { PURE_TOOL_FORMATS, pureToolsAllowed, runsWithoutTools } from '../pureToolsGate'
import { UTILITY_FORMATS } from '../utilityConversation.svelte'

const firstOf = (format: number) => LLMModels.find((model) => model.format === format)!.id

describe('pureToolsAllowed', () => {
    test.each([
        ['an OpenAI-compatible catalog model', 'gpt4o'],
        ['an Anthropic catalog model', firstOf(LLMFormat.Anthropic)],
        ['a Google catalog model', firstOf(LLMFormat.GoogleCloud)],
        ['a Vertex Gemini catalog model', firstOf(LLMFormat.VertexAIGemini)],
        ['the NanoGPT model', 'nanogpt'],
        ['an OpenAI Responses catalog model', 'gpt4o-response-api'],
    ])('%s is allowed', (_title, id) => {
        expect(pureToolsAllowed(id, true)).toBe(true)
    })

    test.each([
        ['the Custom API endpoint', 'reverse_proxy'],
        ['a custom xcustom model', 'xcustom:::m1'],
        ['an xcustom id nobody defined', 'xcustom:::none'],
        ['an id no model resolves', 'no-such-model-id'],
        ['a blank id', ''],
        ['a Mistral catalog model', firstOf(LLMFormat.Mistral)],
        ['a plugin model id', 'pluginmodel:::p'],
        ['a Bedrock catalog model', firstOf(LLMFormat.AWSBedrockClaude)],
        ['a Cohere catalog model', firstOf(LLMFormat.Cohere)],
    ])('%s is refused', (_title, id) => {
        expect(pureToolsAllowed(id, true)).toBe(false)
    })

    test('the user\'s switch for own servers admits the Custom API in a format that carries tools, and a custom model', () => {
        const own = (proxyFormat: number | undefined) => ({ proxyFormat })
        expect(pureToolsAllowed('reverse_proxy', true, own(LLMFormat.OpenAICompatible))).toBe(true)
        expect(pureToolsAllowed('reverse_proxy', true, own(LLMFormat.Anthropic))).toBe(true)
        expect(pureToolsAllowed('reverse_proxy', true, own(LLMFormat.Ollama))).toBe(false)
        expect(pureToolsAllowed('reverse_proxy', true, own(undefined))).toBe(false)
        expect(pureToolsAllowed('xcustom:::m1', true, own(undefined))).toBe(true)
        expect(pureToolsAllowed('xcustom:::none', true, own(undefined))).toBe(false)
        expect(pureToolsAllowed('pluginmodel:::p', true, own(LLMFormat.OpenAICompatible))).toBe(false)
        expect(pureToolsAllowed('reverse_proxy', false, own(LLMFormat.OpenAICompatible))).toBe(false)
    })

    test('the switch off refuses an otherwise allowed model', () => {
        expect(pureToolsAllowed('gpt4o', false)).toBe(false)
    })

    test('the allowlist is a subset of the formats Utility accepts', () => {
        for (const format of PURE_TOOL_FORMATS) {
            expect(UTILITY_FORMATS).toContain(format)
        }
        expect([...PURE_TOOL_FORMATS].sort()).toEqual([LLMFormat.OpenAICompatible, LLMFormat.Anthropic, LLMFormat.GoogleCloud, LLMFormat.VertexAIGemini, LLMFormat.NanoGPT, LLMFormat.OpenAIResponseAPI].sort())
    })
})

describe('runsWithoutTools', () => {
    test.each([
        ['a plugin model', 'pluginmodel:::p', undefined],
        ['an Ollama catalog model', 'ollama-hosted', undefined],
        ['Ollama Cloud', 'ollama-cloud', undefined],
        ['a Mistral catalog model', 'mistral-small-latest', undefined],
        ['the Custom API in Mistral format', 'reverse_proxy', LLMFormat.Mistral],
        ['the Custom API in Ollama format', 'reverse_proxy', LLMFormat.Ollama],
        ['a Bedrock catalog model', firstOf(LLMFormat.AWSBedrockClaude), undefined],
        ['a Cohere catalog model', 'cohere-command-r-08-2024', undefined],
        ['the Custom API in Bedrock format', 'reverse_proxy', LLMFormat.AWSBedrockClaude],
        ['the Custom API in Cohere format', 'reverse_proxy', LLMFormat.Cohere],
        ['a Kobold model', 'kobold', undefined],
        ['an Ooba model', 'ooba', undefined],
    ])('%s takes no tools', (_title, id, proxyFormat) => {
        expect(runsWithoutTools(id, proxyFormat, false)).toBe(true)
    })

    test('OpenRouter takes no tools with the instruct prompt on, and only OpenRouter', () => {
        expect(runsWithoutTools('openrouter', undefined, true)).toBe(true)
        expect(runsWithoutTools('openrouter', undefined, false)).toBe(false)
        expect(runsWithoutTools('gpt4o', undefined, true)).toBe(false)
    })

    test.each([
        ['an OpenAI-compatible model', 'gpt4o', undefined],
        ['NanoGPT', 'nanogpt', undefined],
        ['an OpenAI Responses model', 'gpt4o-response-api', undefined],
        ['the Custom API in Responses format', 'reverse_proxy', LLMFormat.OpenAIResponseAPI],
        ['the Custom API in OpenAI format', 'reverse_proxy', LLMFormat.OpenAICompatible],
        ['the Custom API with no format', 'reverse_proxy', undefined],
    ])('%s takes tools', (_title, id, proxyFormat) => {
        expect(runsWithoutTools(id, proxyFormat, false)).toBe(false)
    })
})
