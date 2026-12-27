// Device-local switch that lets the built-in chat tools go to a server the user set up (the Custom API or a custom model). It
// is one plain localStorage value, never part of the saved database, a .bin or an .rtb: losing it costs one toggle. It is OFF
// by default, since such a server may reject a request with tools, and a storage access that throws also means "off"; a
// toggle still takes effect for the session.

export const OWN_SERVER_TOOLS_KEY = 'risutanium.chatOwnServerTools'

const ON = '1'

function readEnabled(): boolean {
    try {
        return localStorage.getItem(OWN_SERVER_TOOLS_KEY) === ON
    } catch {
        return false
    }
}

const state = $state({ enabled: readEnabled() })

/** Whether chats without a workspace may offer the built-in tools to the user's own servers. Reactive. Absent key means off. */
export function ownServerToolsEnabled(): boolean {
    return state.enabled
}

export function setOwnServerToolsEnabled(enabled: boolean): void {
    state.enabled = enabled
    try {
        if (enabled) localStorage.setItem(OWN_SERVER_TOOLS_KEY, ON)
        else localStorage.removeItem(OWN_SERVER_TOOLS_KEY)
    } catch {
        // The choice holds for this session only.
    }
}

/** Re-reads the stored switch; tests call it after changing storage behind the module's back. */
export function reloadOwnServerToolsPref(): void {
    state.enabled = readEnabled()
}
