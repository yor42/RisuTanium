/**
 * Request fields the provider docs define and the request builders fill in from settings that already exist.
 * Pure helpers: no database reads other than through the callers' arguments.
 * Docs read 2026-12-14:
 *  - Ollama /api/chat `options`: docs.ollama.com/api/chat and the Modelfile parameter list (temperature, top_p, top_k,
 *    min_p, num_predict, seed, repeat_penalty, presence_penalty, frequency_penalty).
 *  - OpenRouter `reasoning: {effort}` and Anthropic `cache_control` content parts: openrouter.ai/docs/guides/best-practices/
 *    reasoning-tokens and .../prompt-caching. `stream_options.include_usage` is deprecated there and has no effect, so it is not sent.
 *  - OpenAI `prompt_cache_key`: developers.openai.com/api/docs/guides/prompt-caching and the Chat Completions and Responses references.
 */
import { applyParameters, type LLMParameter, type ModelModeExtended } from './shared'

type OllamaOptionSource = {
    maxTokens?: number
    mode: ModelModeExtended
    temperatureOverride?: number
    parameterOverrides?: Partial<Record<LLMParameter, number>>
    modelId: string
}

/** The documented `options` object for Ollama's native chat endpoint; every value comes from an existing setting. */
export function buildOllamaOptions(arg: OllamaOptionSource, seed: number): Record<string, number> {
    const shaped = applyParameters(
        {},
        ['temperature', 'top_p', 'top_k', 'min_p', 'frequency_penalty', 'presence_penalty', 'repetition_penalty'],
        { repetition_penalty: 'repeat_penalty' },
        arg.mode,
        { modelId: arg.modelId, ignoreTopKIfZero: true, temperature: arg.temperatureOverride, parameterOverrides: arg.parameterOverrides },
    ) as Record<string, number>
    const options: Record<string, number> = { ...shaped }
    if (typeof arg.maxTokens === 'number' && arg.maxTokens > 0) {
        options.num_predict = arg.maxTokens
    }
    if (seed > 0) {
        options.seed = seed
    }
    return options
}

const OPENROUTER_REASONING_IDS = [
    /^openai\/(o\d|gpt-5|gpt-6)/,
    /^anthropic\/claude/,
    /^x-ai\/grok/,
    /^google\/gemini-(2\.5|[3-9])/,
]

/** True for an OpenRouter model id of a family the docs list as taking `reasoning.effort` or `reasoning.max_tokens`. */
export function openRouterModelReasons(modelId: string | undefined): boolean {
    const id = (modelId ?? '').trim().toLowerCase().replace(/^~/, '')
    return OPENROUTER_REASONING_IDS.some((re) => re.test(id))
}

/** The `reasoning` object from the slider's effort word, or null for a model that is not known to reason. */
export function openRouterReasoning(modelId: string | undefined, effort: string | undefined): { effort: string } | null {
    if (!effort || !openRouterModelReasons(modelId)) {
        return null
    }
    return { effort }
}

/** Anthropic models behind OpenRouter honor `cache_control` on a content part; every other model gets plain text. */
export function openRouterTakesCacheControl(modelId: string | undefined): boolean {
    return /^~?anthropic\//i.test((modelId ?? '').trim())
}

/** Turns a text message that carries a cache point into one content part with `cache_control: {type: 'ephemeral'}`. */
export function withCacheControl<T extends { content: unknown }>(message: T): T {
    if (typeof message.content !== 'string' || message.content === '') {
        return message
    }
    return {
        ...message,
        content: [{ type: 'text', text: message.content, cache_control: { type: 'ephemeral' } }],
    } as unknown as T
}

/**
 * `prompt_cache_key` groups the requests of one chat on the same cache. It is sent only to the official OpenAI host,
 * because an OpenAI-compatible server may reject a field it does not know, and only when the run belongs to a chat.
 */
export function openAIPromptCacheKey(url: string, origin: { chaId: string, chatId: string } | undefined): string | undefined {
    if (!origin?.chatId) {
        return undefined
    }
    try {
        if (new URL(url).hostname !== 'api.openai.com') {
            return undefined
        }
    } catch {
        return undefined
    }
    const key = `risu-${origin.chaId}-${origin.chatId}`
    return key.length <= promptCacheKeyMaxLength ? key : `risu-${stableHash(`${origin.chaId}
${origin.chatId}`)}`
}

/** Upstream caps this key at 64 characters; OpenAI's docs state no limit, so a longer key is shortened rather than risk a rejected request. */
const promptCacheKeyMaxLength = 64

/** Two cyrb53 passes with different seeds: 28 hex characters, deterministic, so one chat always maps to one key. */
function stableHash(text: string): string {
    const pass = (seed: number): string => {
        let h1 = 0xdeadbeef ^ seed
        let h2 = 0x41c6ce57 ^ seed
        for (let i = 0; i < text.length; i++) {
            const ch = text.charCodeAt(i)
            h1 = Math.imul(h1 ^ ch, 2654435761)
            h2 = Math.imul(h2 ^ ch, 1597334677)
        }
        h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
        h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
        return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0')
    }
    return pass(0) + pass(1)
}
