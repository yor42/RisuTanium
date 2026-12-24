import { writable } from 'svelte/store'
import type { PageStorageMode } from '../../ts/storage/pageStorageMode'
import { utilityAllowedIn } from '../../ts/process/utility/utilityAvailable'

/** Whether the Utility screen replaces the home menu. It is only shown while `utilityVisible` also holds. */
export const utilityOpen = writable(false)

/**
 * Whether this page offers Utility: the desktop or Android app, or a Node server page whose server has a paired runner, on a page
 * whose profile is a writable store2 tree. Callers pass the value of the reactive page-mode store, so the answer follows the
 * mode after mount.
 */
export function utilityVisible(mode: PageStorageMode): boolean {
    return utilityAllowedIn(mode)
}

/**
 * Whether the chat surface mounts the Utility screen: no character selected, Playground closed, the screen opened and
 * Utility available. A holder of the Utility questions exists only while this holds (or Home is shown instead, or a layer
 * over the screens, the Quick Chat compact view or the side chat, is shown).
 */
export function utilityScreenMounts(state: { selectedCharID: number, playground: number, utilityOpen: boolean, pageMode: PageStorageMode }): boolean {
    return state.selectedCharID < 0 && state.playground === 0 && state.utilityOpen && utilityVisible(state.pageMode)
}
