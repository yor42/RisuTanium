export interface PluginScriptList {
    /** Whether the script with this hash is on the list. Reactive. */
    has(scriptHash: string): boolean
    set(scriptHash: string, on: boolean): void
    /** Re-reads the stored list; tests call it after changing storage behind the module's back. */
    reload(): void
}

/**
 * A list of plugin script hashes in one plain localStorage value on this device, never part of the saved database, a .bin or
 * an .rtb. A plugin whose script changes has another hash, so it is no longer on the list.
 */
export function createPluginScriptList(storageKey: string): PluginScriptList {
    function readStored(): string[] {
        try {
            const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
            return Array.isArray(stored) ? stored.filter((hash): hash is string => typeof hash === 'string') : []
        } catch {
            return []
        }
    }

    // Read at first use, not when the module loads. `changes` is what makes the plain list reactive.
    let hashes: string[] | null = null
    const state = $state({ changes: 0 })

    return {
        has(scriptHash) {
            void state.changes
            hashes ??= readStored()
            return hashes.includes(scriptHash)
        },
        set(scriptHash, on) {
            // Read again before the write, so a choice made in another tab is not lost.
            const others = readStored().filter((hash) => hash !== scriptHash)
            hashes = on ? [...others, scriptHash] : others
            state.changes++
            try {
                localStorage.setItem(storageKey, JSON.stringify(hashes))
            } catch {
                // The choice holds for this session only.
            }
        },
        reload() {
            hashes = null
            state.changes++
        },
    }
}
