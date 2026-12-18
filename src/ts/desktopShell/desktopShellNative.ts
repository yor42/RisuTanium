/**
 * Typed wrappers over the desktop shell commands and the page's boot registration for the Quit handshake. The
 * bridge is injectable (the `shortcutNative.ts` seam).
 */
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

export type NativeCall = (command: string, args?: Record<string, unknown>) => Promise<unknown>

/** The unit event Rust sends when Quit needs the page's save finished first; Rust's `QUIT_REQUESTED_EVENT` spells the same name. */
export const DESKTOP_QUIT_EVENT = 'desktop-quit-requested'

export interface DesktopShellPrefs {
    closeToTray: boolean
    trayPresent: boolean
}

export const defaultCall: NativeCall = (command, args) => invoke(command, args)

function prefsOf(value: unknown): DesktopShellPrefs {
    if (typeof value === 'object' && value !== null) {
        const { closeToTray, trayPresent } = value as { closeToTray?: unknown, trayPresent?: unknown }
        if (typeof closeToTray === 'boolean' && typeof trayPresent === 'boolean') {
            return { closeToTray, trayPresent }
        }
    }
    throw new Error('the native side returned an unexpected desktop shell answer')
}

export async function getShellPrefs(call: NativeCall = defaultCall): Promise<DesktopShellPrefs> {
    return prefsOf(await call('desktop_shell_get_prefs'))
}

export async function setShellPrefs(closeToTray: boolean, call: NativeCall = defaultCall): Promise<DesktopShellPrefs> {
    return prefsOf(await call('desktop_shell_set_prefs', { closeToTray }))
}

export async function confirmQuit(call: NativeCall = defaultCall): Promise<void> {
    await call('desktop_quit_confirm')
}

export interface DesktopQuitDeps {
    listen: (event: string, handler: () => void) => Promise<unknown>
    call: NativeCall
    /** Runs the handshake; it ends in `confirmQuit`. */
    onQuitRequested: () => void
}

/**
 * Registers the quit listener, then reports the page ready. `listen` registers through an async call: reporting
 * ready before it resolves would let Rust send a quit request to a page with no listener yet.
 */
export async function registerDesktopQuit(deps: DesktopQuitDeps): Promise<void> {
    await deps.listen(DESKTOP_QUIT_EVENT, () => deps.onQuitRequested())
    await deps.call('desktop_shell_page_ready')
}

/** The production bridge for `registerDesktopQuit`. */
export function pageDesktopQuitDeps(onQuitRequested: () => void): DesktopQuitDeps {
    return {
        listen: (event, handler) => listen(event, handler),
        call: defaultCall,
        onQuitRequested,
    }
}
