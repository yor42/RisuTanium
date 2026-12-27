import { getModelInfo, isResolvedModelId, LLMFormat } from '../../model/modellist'
import { isPluginModel } from '../../model/pluginModel'

/**
 * The formats whose requests carry tools and run a tool call. It is its own list, so a format later added to Utility is
 * not given tools by accident.
 */
export const PURE_TOOL_FORMATS: readonly number[] = [
    LLMFormat.OpenAICompatible,
    LLMFormat.Anthropic,
    LLMFormat.GoogleCloud,
    LLMFormat.VertexAIGemini,
    LLMFormat.NanoGPT,
    LLMFormat.OpenAIResponseAPI,
]

/** The formats Utility accepts as text only: nothing is offered, resolved or registered for their runs. */
export const TEXT_ONLY_FORMATS: readonly number[] = [
    LLMFormat.Ollama,
    LLMFormat.Mistral,
    LLMFormat.AWSBedrockClaude,
    LLMFormat.Cohere,
    LLMFormat.Kobold,
    LLMFormat.Ooba,
]

/** OpenRouter with the instruct prompt on sends one prompt string, which carries no tools. */
export function isOpenRouterInstruct(model: string, instructPrompt: boolean): boolean {
    return model === 'openrouter' && instructPrompt
}

/**
 * Whether a run of `model` takes no tools: a plugin model, OpenRouter with the instruct prompt, or a text-only format. The
 * Custom API is judged by the format it sends in (`proxyFormat`), every other model by its catalog or custom entry.
 */
export function runsWithoutTools(model: string, proxyFormat: number | undefined, instructPrompt: boolean): boolean {
    if (isPluginModel(model) || isOpenRouterInstruct(model, instructPrompt)) {
        return true
    }
    const format = model === 'reverse_proxy' ? proxyFormat : getModelInfo(model).format
    return format !== undefined && TEXT_ONLY_FORMATS.includes(format)
}

/**
 * Whether a workspace-free run of `model` offers the pure built-in tools. It is false when the device switch is off, for an
 * id no catalog or added model resolves, and for a format outside `PURE_TOOL_FORMATS`. The Custom API and a custom model are
 * servers the user set up, which may reject tools: they get them only with `ownServers`, the user's own switch for them, which
 * carries the format the Custom API sends in.
 */
export function pureToolsAllowed(model: string, enabled: boolean, ownServers?: { proxyFormat: number | undefined }): boolean {
    if (!enabled || !isResolvedModelId(model)) {
        return false
    }
    const proxy = model === 'reverse_proxy'
    if (ownServers === undefined && (proxy || model.startsWith('xcustom:::'))) {
        return false
    }
    const format = proxy ? ownServers?.proxyFormat : getModelInfo(model).format
    return format !== undefined && PURE_TOOL_FORMATS.includes(format)
}
