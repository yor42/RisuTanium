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
