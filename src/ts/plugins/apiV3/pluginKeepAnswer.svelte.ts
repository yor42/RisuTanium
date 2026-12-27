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

// Read at first use, not when the module loads. `changes` is what makes the plain list reactive.
let hashes: string[] | null = null
const state = $state({ changes: 0 })

/** Whether access allowed to the plugin with this script hash stays allowed. Reactive. */
export function keepsPluginAnswer(scriptHash: string): boolean {
    void state.changes
    hashes ??= readStored()
    return hashes.includes(scriptHash)
}

export function setKeepsPluginAnswer(scriptHash: string, keep: boolean): void {
    // Read again before the write, so a choice made in another tab is not lost.
    const others = readStored().filter((hash) => hash !== scriptHash)
    hashes = keep ? [...others, scriptHash] : others
    state.changes++
    try {
        localStorage.setItem(PLUGIN_KEEP_ANSWER_KEY, JSON.stringify(hashes))
    } catch {
        // The choice holds for this session only.
    }
}

/** Re-reads the stored list; tests call it after changing storage behind the module's back. */
export function reloadPluginKeepAnswer(): void {
    hashes = null
    state.changes++
}
