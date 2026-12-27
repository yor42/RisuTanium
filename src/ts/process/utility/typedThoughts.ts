/**
 * Whether a streamed reply of a request keeps its thoughts inside a marked block, so that the text before the first marker
 * can be read aloud while the reply is still arriving. Only the routes named here answer true; the reply text is never read.
 */
import { LLMFormat, LLMProvider } from '../../model/types'

export interface TypedThoughtsRoute {
    /** The preset's connection pin; null when it has none. */
    pin: object | null
    /** The model entry the request resolves to. */
    model: { provider?: LLMProvider, format?: LLMFormat, endpoint?: string }
    /** The "Stream Gemini thoughts" setting: with it on, a thought is shown as plain text while it is being written. */
    streamGeminiThoughts?: boolean
}

/** DeepSeek's own service: the DeepSeek provider in OpenAI format with its endpoint on DeepSeek's host. */
export function isDeepSeekOwnService(model: TypedThoughtsRoute['model']): boolean {
    return model.provider === LLMProvider.DeepSeek && model.format === LLMFormat.OpenAICompatible
        && model.endpoint !== undefined && new URL(model.endpoint).host === 'api.deepseek.com'
}

export function typedThoughts({ pin, model, streamGeminiThoughts }: TypedThoughtsRoute): boolean {
    if (pin !== null) return false
    if (isDeepSeekOwnService(model)) return true
    // A pin or an own endpoint means another server, whose way of showing thoughts is unknown.
    if (model.endpoint !== undefined) return false
    switch (model.provider) {
        case LLMProvider.OpenAI: return model.format === LLMFormat.OpenAICompatible
        case LLMProvider.Anthropic: return model.format === LLMFormat.Anthropic
        case LLMProvider.GoogleCloud: return model.format === LLMFormat.GoogleCloud && streamGeminiThoughts !== true
        case LLMProvider.VertexAI: return model.format === LLMFormat.VertexAIGemini && streamGeminiThoughts !== true
        default: return false
    }
}
