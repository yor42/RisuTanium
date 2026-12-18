/**
 * The keep-alive handle of one Utility or Hybrid run (a send or Compact now). It holds a `utility` in-flight token
 * from the run's start to its settled write, so the Android service stays up while the page is hidden.
 *
 * Invariants:
 * - A token is begun only while the page is visible and the run wants one: the system refuses a foreground service
 *   started from the background, and a refused start would leave the page believing it runs.
 * - At most one token is held per handle.
 * - A user wait (an approval card, a cap question) that begins or continues while the page is hidden releases the
 *   token at once and posts a needs-you notice; the service then ends after the native linger. No page timer is
 *   involved, so a throttled hidden page cannot delay the release. The wait itself is never answered by the handle.
 * - Becoming visible removes the notice and takes the token again.
 * - When the page is hidden and the token is held, the settled write's save hold begins before the token ends, so
 *   the service never lets go between the end of the run and the commit.
 */
import type { InFlightOutcome } from '../inFlightWork'

export interface RunKeepAliveDeps {
    /** Begins the run's in-flight token and returns the function that ends it. */
    begin: () => (outcome?: InFlightOutcome) => void
    isHidden: () => boolean
    /** Calls `callback` at every visibility change; the returned function unsubscribes. */
    onVisibility: (callback: () => void) => () => void
    /** Holds the keep-alive until the page's save covers the writes made so far; returns at once when nothing is pending. */
    holdSave: () => void
    notifyNeedsYou: () => void
    cancelNeedsYou: () => void
}

export interface RunKeepAlive {
    /** Starts wanting a token; begins it now when the page is visible. */
    start(): void
    /** Opens a user wait; the returned function ends it and is idempotent. Valid before `start`. */
    wait(): () => void
    /** The run's settled write was made: takes the save hold while the page is hidden and the token is held. */
    settled(): void
    /** Ends the token with the run's outcome, removes the notice and stops listening. Idempotent. */
    finish(outcome?: InFlightOutcome): void
}

export function createRunKeepAlive(deps: RunKeepAliveDeps): RunKeepAlive {
    let wants = false
    let finished = false
    let depth = 0
    let noticeUp = false
    let token: ((outcome?: InFlightOutcome) => void) | null = null

    const acquire = (): void => {
        if (finished || !wants || token !== null || deps.isHidden()) {
            return
        }
        token = deps.begin()
    }
    const release = (): void => {
        const ending = token
        token = null
        ending?.()
    }
    const postNotice = (): void => {
        if (!noticeUp) {
            noticeUp = true
            deps.notifyNeedsYou()
        }
    }
    const clearNotice = (): void => {
        if (noticeUp) {
            noticeUp = false
            deps.cancelNeedsYou()
        }
    }

    const unsubscribe = deps.onVisibility(() => {
        if (finished) {
            return
        }
        if (deps.isHidden()) {
            if (depth > 0) {
                release()
                postNotice()
            }
            return
        }
        clearNotice()
        acquire()
    })

    return {
        start() {
            if (finished) {
                return
            }
            wants = true
            acquire()
        },
        wait() {
            if (finished) {
                return () => { }
            }
            depth += 1
            if (deps.isHidden()) {
                release()
                postNotice()
            }
            let ended = false
            return () => {
                if (ended) {
                    return
                }
                ended = true
                depth -= 1
                if (depth === 0 && !finished) {
                    clearNotice()
                    acquire()
                }
            }
        },
        settled() {
            if (token !== null && deps.isHidden()) {
                deps.holdSave()
            }
        },
        finish(outcome) {
            if (finished) {
                return
            }
            finished = true
            wants = false
            const ending = token
            token = null
            ending?.(outcome)
            clearNotice()
            unsubscribe()
        },
    }
}

