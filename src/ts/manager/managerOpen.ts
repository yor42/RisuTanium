import { get, writable } from 'svelte/store'
import { utilityVisible } from '../../lib/Utility/utilityGate'
import { pageStorageModeStore } from '../storage/pageStorageMode'

/**
 * Whether the presets and assistants manager covers the screen. The manager is a surface of Utility and Hybrid, so it is
 * only ever shown while `utilityVisible` holds; `openManager` and `watchManagerVisibility` enforce that.
 */
export const managerOpen = writable(false)

export type ManagerTab = 'presets' | 'assistants'

/** What an entry asks the manager to show on mount. Every field is optional; an absent one asks for nothing. */
export interface ManagerRequest {
    tab?: ManagerTab
    /** The mode the entry came from; its Start chat button leads. */
    mode?: 'utility' | 'hybrid'
    /** Adds one empty preset and selects it. */
    newPreset?: boolean
    /** Selects this preset when it exists. */
    focusPresetId?: string
    /** Selects this assistant's detail when it is readable; asks for the assistants tab. */
    focusAssistantId?: string
    /** Opens the create-from-a-character preview for this library character (live or archived); asks for the assistants tab. */
    fromCharacterId?: string
    /** With `focusAssistantId`: focuses the Voice section's heading of that assistant once. */
    focusVoice?: boolean
    /** With `focusAssistantId`: focuses the folder access section's heading of that assistant once. */
    focusFolders?: boolean
}

let pending: ManagerRequest | null = null

/** Takes the request the last entry made; one-shot, so a remount asks for nothing in particular. */
export function takeManagerRequest(): ManagerRequest {
    const request = pending ?? {}
    pending = null
    return request
}

/** Opens the manager. False, with nothing opened, where this page offers no Utility. */
export function openManager(request: ManagerRequest = {}): boolean {
    if (!utilityVisible(get(pageStorageModeStore))) {
        return false
    }
    pending = request
    managerOpen.set(true)
    return true
}

export function closeManager(): void {
    pending = null
    managerOpen.set(false)
}

/**
 * Closes the manager, silently, whenever the page stops offering Utility (a page mode change after mount). Returns the
 * stop function.
 */
export function watchManagerVisibility(): () => void {
    return pageStorageModeStore.subscribe((mode) => {
        if (!utilityVisible(mode) && get(managerOpen)) {
            closeManager()
        }
    })
}
