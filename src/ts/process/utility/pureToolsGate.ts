import { getModelInfo, isResolvedModelId, LLMFormat } from '../../model/modellist'

/**
 * The formats whose requests carry tools and run a tool call. It is its own list, so a format later added to Utility is
 * not given tools by accident.
 */
export const PURE_TOOL_FORMATS: readonly number[] = [
    LLMFormat.OpenAICompatible,
    LLMFormat.Anthropic,
    LLMFormat.GoogleCloud,
    LLMFormat.VertexAIGemini,
]

/**
 * Whether a workspace-free run of `model` offers the pure built-in tools. It is false when the device switch is off,
 * for the Custom API endpoint (whatever format it is set to, since it may be a local server that rejects tools), for a
 * custom model whose endpoint the user typed, for an id no catalog or added model resolves, and for a format outside
 * `PURE_TOOL_FORMATS`.
 */
export function pureToolsAllowed(model: string, enabled: boolean): boolean {
    if (!enabled || model === 'reverse_proxy' || model.startsWith('xcustom:::') || !isResolvedModelId(model)) {
        return false
    }
    return PURE_TOOL_FORMATS.includes(getModelInfo(model).format)
}
