/**
 * Typed wrappers over the desktop shell commands, the page's boot registration for the Quit handshake and the follower
 * of the tray state. The bridge is injectable (the `shortcutNative.ts` seam).
 */
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { setInTray, setWindowMinimized } from './trayState.svelte'

export type NativeCall = (command: string, args?: Record<string, unknown>) => Promise<unknown>

/** The unit event Rust sends when Quit needs the page's save finished first; Rust's `QUIT_REQUESTED_EVENT` spells the same name. */
export const DESKTOP_QUIT_EVENT = 'desktop-quit-requested'

/** The event Rust sends after revealing the window for a navigating tray item; the payload is the item id. */
export const DESKTOP_TRAY_NAVIGATE_EVENT = 'desktop-tray-navigate'

/** The event Rust sends after hiding (`true`) or showing (`false`) the main window; Rust's `WINDOW_HIDDEN_EVENT` spells the same name. */
export const DESKTOP_WINDOW_HIDDEN_EVENT = 'desktop-window-hidden'

export interface TrayMenuSpec {
    open: string
    settings: string
    home: string
    quit: string
    modes: { id: string, label: string }[]
    /** The Quick chat item's label, or null when the page offers no such item. */
    quickChat: string | null
}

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

export interface LoginLaunchState {
    supported: boolean
    enabled: boolean
}

function loginOf(value: unknown): LoginLaunchState {
    if (typeof value === 'object' && value !== null) {
        const { supported, enabled } = value as { supported?: unknown, enabled?: unknown }
        if (typeof supported === 'boolean' && typeof enabled === 'boolean') {
            return { supported, enabled }
        }
    }
    throw new Error('the native side returned an unexpected launch-at-login answer')
}

export async function getLoginLaunch(call: NativeCall = defaultCall): Promise<LoginLaunchState> {
    return loginOf(await call('desktop_login_get'))
}

/** Resolves with the state Rust read back after the change, which can differ from the request. */
export async function setLoginLaunch(enabled: boolean, call: NativeCall = defaultCall): Promise<LoginLaunchState> {
    return loginOf(await call('desktop_login_set', { enabled }))
}

/** Hands Rust the localized tray labels and the Home modes on offer; Rust ignores it before the page is ready. */
export async function setTrayMenu(spec: TrayMenuSpec, call: NativeCall = defaultCall): Promise<void> {
    await call('desktop_shell_set_menu', { spec })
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

/** Registers the tray navigation listener; the handler gets the event's payload. */
export async function registerTrayNavigation(
    onNavigate: (target: unknown) => void,
    listenTo: (event: string, handler: (event: { payload: unknown }) => void) => Promise<unknown> = (event, handler) => listen(event, handler),
): Promise<void> {
    await listenTo(DESKTOP_TRAY_NAVIGATE_EVENT, (event) => onNavigate(event.payload))
}

/** The production bridge for `registerDesktopQuit`. */
export function pageDesktopQuitDeps(onQuitRequested: () => void): DesktopQuitDeps {
    return {
        listen: (event, handler) => listen(event, handler),
        call: defaultCall,
        onQuitRequested,
    }
}

export interface TrayBridge {
    listen: (event: string, handler: (event: { payload: unknown }) => void) => Promise<unknown>
    isVisible: () => Promise<boolean>
    isMinimized: () => Promise<boolean>
    /** Calls `handler` when the window is resized or gains or loses focus, which covers minimizing and restoring. */
    onWindowChange: (handler: () => void) => Promise<unknown>
}

function pageTrayBridge(): TrayBridge {
    return {
        listen: (event, handler) => listen(event, handler),
        isVisible: () => getCurrentWebviewWindow().isVisible(),
        isMinimized: () => getCurrentWebviewWindow().isMinimized(),
        onWindowChange: async (handler) => {
            const appWindow = getCurrentWebviewWindow()
            await appWindow.onResized(() => handler())
            await appWindow.onFocusChanged(() => handler())
        },
    }
}

/**
 * Keeps the page's tray and minimized facts. The listener comes first and the window is asked once it is registered, so
 * a hide before the listener exists is caught by the answer and a later one by the event; an event that has arrived wins
 * over the answer. In the tray means neither visible nor minimized (macOS reports a minimized window as not visible).
 * Minimized is asked again at each window change, and only the latest question's answer counts. A failure is logged and
 * the window counts as visible. Never rejects.
 */
export async function followTray(bridge: TrayBridge = pageTrayBridge()): Promise<void> {
    let heard = false
    let asked = 0
    const askMinimized = async (): Promise<void> => {
        const mine = ++asked
        try {
            const minimized = await bridge.isMinimized()
            if (mine === asked) setWindowMinimized(minimized)
        } catch (error) {
            console.error(error)
        }
    }
    try {
        await bridge.onWindowChange(() => { void askMinimized() })
    } catch (error) {
        console.error(error)
    }
    try {
        await bridge.listen(DESKTOP_WINDOW_HIDDEN_EVENT, (event) => {
            if (typeof event.payload !== 'boolean') return
            heard = true
            setInTray(event.payload)
        })
        const mine = ++asked
        const [visible, minimized] = await Promise.all([bridge.isVisible(), bridge.isMinimized()])
        if (mine === asked) setWindowMinimized(minimized)
        if (!heard) setInTray(!visible && !minimized)
    } catch (error) {
        console.error(error)
    }
}
