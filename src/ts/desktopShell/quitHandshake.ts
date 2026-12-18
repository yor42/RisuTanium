/**
 * The page's half of the desktop Quit and close save handshake. Rust hides the window and asks; the page finishes
 * its store2 save and then confirms, and only the confirm (or Rust's own watchdog) lets the process exit.
 *
 * Everything the handshake reads or calls is injected, so the order is testable without the save loop.
 */

export interface QuitHandshakeDeps {
    /** The page's leave flush: marks unsaved work and requests a save. */
    flushPage: () => void
    /** Applies effect-driven marks the flush queued. */
    settle: () => void
    getMarkCount: () => number
    getCommittedMarkCount: () => number
    isStopped: () => boolean
    hasLiveLoop: () => boolean
    requestSaveNow: () => void
    /** Calls back whenever saving is stopped (at once if it already is); returns the unsubscribe. */
    onStopped: (callback: () => void) => () => void
    /** Calls the callback once at the next commit; it cannot be removed. */
    afterNextCommit: (callback: () => void) => void
    confirm: () => void
}

/**
 * Flushes, settles and takes the target mark count, then confirms at once when it is already committed, saving has
 * stopped or no loop is live. Otherwise it asks the loop for one save and confirms at the first commit that covers
 * the target, or at a stop. A pass that began before the flush commits without covering the target, so the check
 * registers itself again until it does.
 *
 * Taking the target and registering the commit check happen in one synchronous turn: a covering commit fires its
 * callbacks only once, so an await in between could let it pass before the check exists.
 */
export function runQuitHandshake(deps: QuitHandshakeDeps): void {
    try {
        deps.flushPage()
        deps.settle()
    } catch (error) {
        console.error(error)
    }
    const target = deps.getMarkCount()
    if (deps.getCommittedMarkCount() >= target || deps.isStopped() || !deps.hasLiveLoop()) {
        deps.confirm()
        return
    }
    let done = false
    let stopOff: (() => void) | null = null
    const finish = (): void => {
        if (done) {
            return
        }
        done = true
        stopOff?.()
        stopOff = null
        deps.confirm()
    }
    // A mark after the flush's own request restarts the debounce, and a hidden page may throttle that timer.
    deps.requestSaveNow()
    const off = deps.onStopped(finish)
    if (done) {
        off()
    } else {
        stopOff = off
    }
    // One stable function: the commit registry cannot remove it, so a later firing after a stop returns on `done`.
    const check = (): void => {
        if (done) {
            return
        }
        if (deps.getCommittedMarkCount() >= target) {
            finish()
        } else {
            deps.afterNextCommit(check)
        }
    }
    deps.afterNextCommit(check)
}
