// Device-local switch for the built-in chat tools. It is one plain localStorage value, never part of the saved database,
// a .bin or an .rtb: losing it costs one toggle. Every storage access can throw (private mode, quota, disabled
// storage); failure means "on", and a toggle still takes effect for the session.

export const BUILTIN_TOOLS_KEY = 'risutanium.chatBuiltinTools'

const OFF = '0'

function readEnabled(): boolean {
    try {
        return localStorage.getItem(BUILTIN_TOOLS_KEY) !== OFF
    } catch {
        return true
    }
}

const state = $state({ enabled: readEnabled() })

/** Whether Utility and Hybrid chats without a workspace may offer the built-in tools. Reactive. Absent key means on. */
export function builtinToolsEnabled(): boolean {
    return state.enabled
}

export function setBuiltinToolsEnabled(enabled: boolean): void {
    state.enabled = enabled
    try {
        if (enabled) localStorage.removeItem(BUILTIN_TOOLS_KEY)
        else localStorage.setItem(BUILTIN_TOOLS_KEY, OFF)
    } catch {
        // The choice holds for this session only.
    }
}

/** Re-reads the stored switch; tests call it after changing storage behind the module's back. */
export function reloadBuiltinToolsPref(): void {
    state.enabled = readEnabled()
}
