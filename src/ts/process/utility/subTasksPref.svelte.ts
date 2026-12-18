// Device-local switch for sub-tasks (`delegate_task`). It is one plain localStorage value, never part of the saved database,
// a .bin or an .rtb: losing it costs one toggle. Unlike the built-in tools switch it is OFF by default, and a storage
// access that throws also means "off"; a toggle still takes effect for the session.

export const SUB_TASKS_KEY = 'risutanium.chatSubTasks'

const ON = '1'

function readEnabled(): boolean {
    try {
        return localStorage.getItem(SUB_TASKS_KEY) === ON
    } catch {
        return false
    }
}

const state = $state({ enabled: readEnabled() })

/** Whether workspace-free Utility and Hybrid chats may offer `delegate_task`. Reactive. Absent key means off. */
export function subTasksEnabled(): boolean {
    return state.enabled
}

export function setSubTasksEnabled(enabled: boolean): void {
    state.enabled = enabled
    try {
        if (enabled) localStorage.setItem(SUB_TASKS_KEY, ON)
        else localStorage.removeItem(SUB_TASKS_KEY)
    } catch {
        // The choice holds for this session only.
    }
}

/** Re-reads the stored switch; tests call it after changing storage behind the module's back. */
export function reloadSubTasksPref(): void {
    state.enabled = readEnabled()
}
