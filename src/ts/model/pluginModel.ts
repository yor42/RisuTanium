import { getModelInfo, LLMFormat } from './modellist'

/**
 * Whether a model id is answered by a plugin provider: a registered or unregistered `pluginmodel:::` id, the catalog's
 * Plugin Legacy model, or a stored custom model whose format is Plugin. The prefix is tested first so an unregistered
 * plugin id is a plugin model even though its placeholder info is only a fallback.
 */
export function isPluginModel(id: string): boolean {
    return id.startsWith('pluginmodel:::') || getModelInfo(id).format === LLMFormat.Plugin
}
