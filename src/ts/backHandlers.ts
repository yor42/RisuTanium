import { flushSync } from 'svelte'
import { closeDialogForBack } from './alertBack'
import { pageCovered } from './alertPrompts'
import { recordCaughtError } from './caughtErrors'

declare global {
    interface Window {
        /**
         * Android Back hook, called by the host on every Back press: true when the page consumed
         * it. Installed by this module. Legacy in-window plugin code can reach it; sandboxed V3
         * plugins cannot.
         */
        __risuTaniumBack?: () => boolean
    }
}

/** A second unhandled Back within this long after the first quits instead of warning again. */
export const QUIT_WINDOW_MS = 2000

export type BackHandler = (() => boolean) & {
    /** Whether the handler's surface is open now; a handler without one counts as open while registered. */
    isOpen?: () => boolean
}

interface Entry {
    run: BackHandler
    isOpen: () => boolean
}

export interface BackGuardOptions {
    /** Tells the user that another Back quits. A throw means the warning could not be shown. */
    showToast: () => void
    /**
     * Takes the warning down. Called whenever an armed guard is disarmed (a handled press, a covered
     * press, the quitting press, the page going hidden), never on the arming press. A throw is
     * recorded and changes nothing else.
     */
    hideToast?: () => void
    /**
     * Requests a best-effort save of unsaved edits and of a streaming reply. Called on the press
     * that warns and on the press whose warning throws, never on the quitting press, in its own
     * task and try/catch, so a throw blocks neither the warning nor the quit and the save work
     * never delays the answer to the host.
     */
    flush?: () => void
}

const entries: Entry[] = []
let guard: BackGuardOptions | null = null
let armedAt: number | null = null
let stopVisibilityReset: (() => void) | null = null

/** Drops the arm and, when one was armed, takes the warning down; a failing hide never blocks the press. */
function disarm(): void {
    if (armedAt === null) {
        return
    }
    armedAt = null
    try {
        guard?.hideToast?.()
    } catch (error) {
        console.error('Back warning hide failed', error)
        recordCaughtError('back.hideWarning', error)
    }
}

/**
 * Handles one Back press for what is open, and returns whether anything took it. Handlers run newest
 * first and the first that returns true ends the press. While a dialog covers the page the press is
 * consumed by the page: the dialog is cancelled when it has a cancel, otherwise it stays, and no
 * handler runs. A press that is taken drops the quit guard's arm.
 */
export function dispatchLayers(): boolean {
    if (pageCovered()) {
        disarm()
        try {
            closeDialogForBack()
        } catch (error) {
            console.error('Back dialog close failed', error)
            recordCaughtError('back.dialogClose', error)
        }
        return true
    }
    // A copy, so a handler that unregisters itself or another one cannot make the loop skip any.
    for (const entry of entries.slice().reverse()) {
        try {
            if (entry.run()) {
                // A handled press ends the quit sequence: quitting always needs a fresh warning.
                disarm()
                return true
            }
        } catch (error) {
            console.error('Back handler failed', error)
            recordCaughtError('back.handler', error)
        }
    }
    return false
}

/**
 * The Android hook's answer to one Back press: the open layers first. When none takes it, the quit
 * guard warns on the first press and lets the second one through (false), which the host turns into
 * the default Back. A dialog that takes the press drops the arm, so the next press after it starts
 * the guard fresh. The host still runs the default Back if the page does not answer within its timeout.
 */
export function dispatchBack(): boolean {
    return dispatchLayers() || unhandledPress()
}

/** How many layers are open now: a covering dialog counts as one, and so does every open registration. */
export function openLayerCount(): number {
    let count = pageCovered() ? 1 : 0
    for (const entry of entries) {
        try {
            if (entry.isOpen()) {
                count++
            }
        } catch (error) {
            console.error('Back open check failed', error)
            recordCaughtError('back.openCheck', error)
        }
    }
    return count
}

function scheduleFlush(flush: (() => void) | undefined): void {
    if (flush === undefined) {
        return
    }
    setTimeout(() => {
        try {
            flush()
        } catch (error) {
            console.error('Back flush failed', error)
            recordCaughtError('back.flush', error)
        }
    }, 0)
}

function unhandledPress(): boolean {
    if (guard === null) {
        return false
    }
    const now = Date.now()
    if (armedAt !== null && now >= armedAt && now - armedAt < QUIT_WINDOW_MS) {
        disarm()
        return false
    }
    // Scheduled before the warning: a press whose warning fails quits at once and must still have
    // requested the save. The host waits for this answer with a 1 s limit, so the save work runs
    // in a later task, after the answer.
    scheduleFlush(guard.flush)
    try {
        guard.showToast()
    } catch (error) {
        console.error('Back warning failed', error)
        recordCaughtError('back.warning', error)
        armedAt = null
        return false
    }
    armedAt = now
    return true
}

/** Installs the hook on `window` unless it is already there; safe to call any number of times. */
export function ensureBackHook(): void {
    if (window.__risuTaniumBack === dispatchBack) {
        return
    }
    Object.defineProperty(window, '__risuTaniumBack', {
        configurable: true,
        writable: false,
        value: dispatchBack,
    })
}

/**
 * Adds a Back handler and returns its unregister. Unregistering is idempotent and removes only
 * this registration, whatever else was registered since. `isOpen` defaults to the handler's own, and
 * a handler without one counts as open while registered.
 */
export function registerBackHandler(handler: BackHandler, isOpen?: () => boolean): () => void {
    ensureBackHook()
    const entry: Entry = { run: handler, isOpen: isOpen ?? handler.isOpen ?? (() => true) }
    entries.push(entry)
    return () => {
        const at = entries.indexOf(entry)
        if (at !== -1) {
            entries.splice(at, 1)
        }
    }
}

export interface BackCloseOptions {
    /** Whether the surface is open now. When false the press is not handled and nothing is touched. */
    isOpen: () => boolean
    /** Every piece of state the close can change, as a primitive (a flag, an index or a joined key). */
    snapshot: () => string | number | boolean
    /** The surface's own close control function. */
    close: () => void
}

/**
 * Builds a handler that does what the surface's close control does. It answers true only when the
 * snapshot changed, so a surface that is open in name but whose close did nothing falls through to
 * the quit guard and Back is never trapped.
 *
 * The focused field is blurred and the effects are flushed before the close runs, as an X tap
 * does: a change-on-blur write must reach the dirty-tracking effects under the selection that is
 * about to close, or the edit is not marked for saving. A prompt raised by that blur covers the
 * page and takes the press without closing. A throwing close is logged and judged by the snapshot,
 * so an older handler never closes a second surface on the same press.
 */
export function backCloseHandler(options: BackCloseOptions): BackHandler {
    const handler: BackHandler = () => {
        if (!options.isOpen()) {
            return false
        }
        const before = options.snapshot()
        const active = document.activeElement
        if (active instanceof HTMLElement && active !== document.body) {
            active.blur()
        }
        flushSync()
        if (pageCovered()) {
            return true
        }
        try {
            options.close()
        } catch (error) {
            console.error('Back close failed', error)
            recordCaughtError('back.close', error)
        }
        return options.snapshot() !== before
    }
    handler.isOpen = options.isOpen
    return handler
}

/**
 * Turns on the quit guard. Without it an unhandled press returns false. The arm is dropped when
 * the page goes hidden, so a press after returning to the app warns again.
 */
export function installBackGuard(options: BackGuardOptions): void {
    stopVisibilityReset?.()
    guard = options
    armedAt = null
    const onVisibility = () => {
        if (document.visibilityState === 'hidden') {
            disarm()
        }
    }
    document.addEventListener('visibilitychange', onVisibility)
    stopVisibilityReset = () => document.removeEventListener('visibilitychange', onVisibility)
    ensureBackHook()
}

/** Clears all registrations, the guard and the arm between tests. */
export function resetBackHandlersForTests(): void {
    entries.length = 0
    guard = null
    armedAt = null
    stopVisibilityReset?.()
    stopVisibilityReset = null
}
