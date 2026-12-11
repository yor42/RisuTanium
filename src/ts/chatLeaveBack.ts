import { get } from 'svelte/store'
import { backCloseHandler, registerBackHandler } from './backHandlers'
import { selectedCharID } from './stores.svelte'

/**
 * Back from an open chat leaves it for Home, as the Home menu item does (DD-040). Registered once at app
 * start, so it sits beneath every surface that registers later (sheets, menus, panels, Studio): those close
 * first and this runs only when nothing above it took the press. Home itself stays toast-then-quit.
 */
export function registerChatLeaveBack(): () => void {
    return registerBackHandler(backCloseHandler({
        isOpen: () => get(selectedCharID) >= 0,
        snapshot: () => get(selectedCharID),
        close: () => selectedCharID.set(-1),
    }))
}
