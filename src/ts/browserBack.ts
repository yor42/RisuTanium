/**
 * The page's Back in a phone browser. A plain page gets no Back hook, so it keeps history entries for the layers that
 * are open and reads a Back as one close. The browser skips entries that a page adds without a user's touch, so
 * entries are added only after one, and spare ones are removed as soon as nothing is open. The URL never changes.
 */
import { dispatchLayers, openLayerCount } from './backHandlers'
import { recordCaughtError } from './caughtErrors'

/** Entries kept above the open layers, for layers that take several presses. */
export const SPARE_ENTRIES = 2
/** How long the module waits for the `popstate` of its own move before it moves again. */
export const MOVE_TIMEOUT_MS = 1000
/** How often the page is checked for layers that opened or finished closing without a touch. */
export const POLL_MS = 400
const TOUCH_EVENTS = ['click', 'pointerup', 'touchend', 'keydown'] as const

export interface BrowserBackClock {
    setTimeout: (fn: () => void, ms: number) => number
    clearTimeout: (id: number) => void
    setInterval: (fn: () => void, ms: number) => number
    clearInterval: (id: number) => void
}

export interface BrowserBackWindow {
    addEventListener: (type: string, listener: (event: Event) => void, options?: boolean) => void
    removeEventListener: (type: string, listener: (event: Event) => void, options?: boolean) => void
    document: { visibilityState: string }
}

export interface BrowserBackDeps {
    history: Pick<History, 'state' | 'pushState' | 'replaceState' | 'go'>
    window: BrowserBackWindow
    clock: BrowserBackClock
    dispatchLayers: () => boolean
    openLayerCount: () => number
    /** Only a user's own event counts as a touch. */
    isTrusted: (event: Event) => boolean
}

export interface BrowserBackPage {
    isNodeServer: boolean
    isTauri: boolean
    isMobile: boolean
    isIOS: boolean
    isRunner: boolean
}

/** Only a phone browser on the server build takes over Back; the apps have their own hook. */
export function shouldInstallBrowserBack(page: BrowserBackPage): boolean {
    return page.isNodeServer && !page.isTauri && (page.isMobile || page.isIOS) && !page.isRunner
}

const realClock: BrowserBackClock = {
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (id) => window.clearTimeout(id),
    setInterval: (fn, ms) => window.setInterval(fn, ms),
    clearInterval: (id) => window.clearInterval(id),
}

function markOf(state: unknown): number | null {
    if (typeof state !== 'object' || state === null || !('risuBack' in state)) {
        return null
    }
    const mark = state.risuBack
    return typeof mark === 'number' && Number.isInteger(mark) && mark >= 0 ? mark : null
}

function marked(state: unknown, depth: number): object {
    return { ...(typeof state === 'object' && state !== null ? state : {}), risuBack: depth }
}

/** Takes over Back for the page's life; returns the uninstall. */
export function installBrowserBack(overrides: Partial<BrowserBackDeps> = {}): () => void {
    const deps: BrowserBackDeps = {
        history: overrides.history ?? window.history,
        window: overrides.window ?? window,
        clock: overrides.clock ?? realClock,
        dispatchLayers: overrides.dispatchLayers ?? dispatchLayers,
        openLayerCount: overrides.openLayerCount ?? openLayerCount,
        isTrusted: overrides.isTrusted ?? ((event) => event.isTrusted),
    }
    const { history, clock } = deps

    /** The mark of the current entry: how many entries lie between it and the page's own first one. */
    let depth = 0
    /** A touch that no Back or Forward of the user has followed. Entries are added only while it is set. */
    let touched = false
    /** A move of the module's own is pending, so nothing is added and no other move starts. */
    let moving = false
    let moveTimer: number | null = null
    let touchTimer: number | null = null

    function attempt(call: () => void): boolean {
        try {
            call()
            return true
        } catch (error) {
            console.error('Browser Back history call failed', error)
            recordCaughtError('back.browserHistory', error)
            return false
        }
    }

    function stopMoving(): void {
        moving = false
        if (moveTimer !== null) {
            clock.clearTimeout(moveTimer)
            moveTimer = null
        }
    }

    function clearEntries(): void {
        if (moving || depth <= 0) {
            return
        }
        moving = true
        moveTimer = clock.setTimeout(() => {
            moveTimer = null
            moving = false
        }, MOVE_TIMEOUT_MS)
        if (!attempt(() => history.go(-depth))) {
            stopMoving()
        }
    }

    /** The one rule: entries for the open layers after a touch, and none when nothing is open. */
    function check(): void {
        if (moving) {
            return
        }
        const open = deps.openLayerCount()
        if (open <= 0) {
            clearEntries()
            return
        }
        while (touched && depth < open + SPARE_ENTRIES) {
            const next = depth + 1
            if (!attempt(() => history.pushState(marked(history.state, next), ''))) {
                return
            }
            depth = next
        }
    }

    function onTouch(event: Event): void {
        if (!deps.isTrusted(event)) {
            return
        }
        // Escape grants no activation, so entries added for it would be skipped.
        if (event.type === 'keydown' && 'key' in event && event.key === 'Escape') {
            return
        }
        touched = true
        if (touchTimer !== null) {
            return
        }
        // The next task: the touch's own handlers run first.
        touchTimer = clock.setTimeout(() => {
            touchTimer = null
            check()
        }, 0)
    }

    function onPopState(event: Event): void {
        const seen = markOf('state' in event ? event.state : history.state)
        // The module's own move always lands on mark 0; another mark is the user's Back or Forward, and the move
        // stays pending.
        if (moving && (seen ?? 0) === 0) {
            stopMoving()
            depth = seen ?? 0
        } else if (seen === null) {
            // An entry the page did not add, on top of the others: the next Back must read as Back.
            depth += 1
            attempt(() => history.replaceState(marked(history.state, depth), ''))
        } else {
            const back = seen < depth
            depth = seen
            touched = false
            // Nothing took the press although a layer counts as open: the entries go, so the page can be left.
            if (back && !deps.dispatchLayers() && deps.openLayerCount() > 0) {
                clearEntries()
            }
        }
        check()
    }

    depth = markOf(history.state) ?? 0
    attempt(() => history.replaceState(marked(history.state, depth), ''))
    for (const type of TOUCH_EVENTS) {
        deps.window.addEventListener(type, onTouch, true)
    }
    deps.window.addEventListener('popstate', onPopState)
    // A layer can open, or finish closing, after the touch that started it, or with no touch at all.
    const poll = clock.setInterval(() => {
        if (deps.window.document.visibilityState !== 'hidden') {
            check()
        }
    }, POLL_MS)

    return () => {
        for (const type of TOUCH_EVENTS) {
            deps.window.removeEventListener(type, onTouch, true)
        }
        deps.window.removeEventListener('popstate', onPopState)
        clock.clearInterval(poll)
        if (touchTimer !== null) {
            clock.clearTimeout(touchTimer)
            touchTimer = null
        }
        stopMoving()
    }
}
