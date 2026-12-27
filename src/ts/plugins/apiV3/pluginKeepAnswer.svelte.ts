import { createPluginScriptList } from './pluginScriptList.svelte'

// Which plugins keep the access the user allowed, without the periodic question. A changed script asks again. Only the
// checkbox in the plugin list writes it.

export const PLUGIN_KEEP_ANSWER_KEY = 'risutanium.pluginKeepAnswer'

const list = createPluginScriptList(PLUGIN_KEEP_ANSWER_KEY)

/** Whether access allowed to the plugin with this script hash stays allowed. Reactive. */
export const keepsPluginAnswer = (scriptHash: string): boolean => list.has(scriptHash)
export const setKeepsPluginAnswer = (scriptHash: string, keep: boolean): void => list.set(scriptHash, keep)
export const reloadPluginKeepAnswer = (): void => list.reload()
