import { get } from 'svelte/store'
import { DynamicGUI, sideBarStore } from './stores.svelte'

/**
 * Whether the sidebar lies over the chat. Back handlers of layers under it decline while it does, so Back closes the
 * sidebar first. A docked sidebar on a wide screen covers nothing.
 */
export function sidebarCoversChat(): boolean {
    return get(DynamicGUI) && get(sideBarStore)
}
