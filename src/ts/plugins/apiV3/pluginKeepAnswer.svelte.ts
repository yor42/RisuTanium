// Which plugins keep the access the user allowed, without the periodic question. The list is one plain localStorage value
// on this device, never part of the saved database, a .bin or an .rtb. It holds script hashes, so a plugin whose script
// changes is no longer on it and asks again. Only the checkbox in the plugin list writes it.

export const PLUGIN_KEEP_ANSWER_KEY = 'risutanium.pluginKeepAnswer'

function readStored(): string[] {
    try {
        const stored: unknown = JSON.parse(localStorage.getItem(PLUGIN_KEEP_ANSWER_KEY) ?? '[]')
        return Array.isArray(stored) ? stored.filter((hash): hash is string => typeof hash === 'string') : []
    } catch {
        return []
    }
}

const state = $state({ hashes: readStored() })

/** Whether access allowed to the plugin with this script hash stays allowed. Reactive. */
export function keepsPluginAnswer(scriptHash: string): boolean {
    return state.hashes.includes(scriptHash)
}

export function setKeepsPluginAnswer(scriptHash: string, keep: boolean): void {
    // Read again before the write, so a choice made in another tab is not lost.
    const others = readStored().filter((hash) => hash !== scriptHash)
    state.hashes = keep ? [...others, scriptHash] : others
    try {
        localStorage.setItem(PLUGIN_KEEP_ANSWER_KEY, JSON.stringify(state.hashes))
    } catch {
        // The choice holds for this session only.
    }
}

/** Re-reads the stored list; tests call it after changing storage behind the module's back. */
export function reloadPluginKeepAnswer(): void {
    state.hashes = readStored()
}
