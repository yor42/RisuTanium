import type { PendingDisplay } from './chatBodyRenderCache'

/**
 * The lowest interval between two sanitized releases of a streaming tail. It equals the 'balanced' flush interval in
 * `src/ts/process/index.svelte.ts`, which is a local constant there: keep the two in step by hand.
 */
export const STREAMING_SANITIZE_INTERVAL_MS = 125

/** Only an html display of a streaming-tail run waits for the cadence; spinner, indicator and blank never do. */
export function throttlesDisplay(streamingTail: boolean, kind: PendingDisplay['kind']): boolean {
    return streamingTail && kind === 'html'
}

export interface SanitizeCadence {
    /** True when the input may be released now. False holds it: the caller keeps its previous release. */
    admit: (throttled: boolean) => boolean
    /** Forgets the last release: the next throttled input releases at once, and nothing stays scheduled. */
    reset: () => void
    /** The input equals the released string, so nothing is held: the timer goes, the last release stays. */
    settle: () => void
    dispose: () => void
}

/**
 * Timing rules for the streaming sanitize, with an injectable clock and timer.
 *
 * Hold invariant: every hold leaves exactly one pending timer until a release, `settle`, `reset` or `dispose`. When that
 * timer fires, `due` stands in for it until the next `admit`, which releases. Outside a hold no timer exists, and there is
 * never more than one.
 *
 * Rate invariant: two throttled releases are at least `interval` apart, unless a reset came between them (an unthrottled
 * `admit` resets). A due release sets `last` like any other release.
 */
export function createSanitizeCadence(options: {
    onDue: () => void
    interval?: number
    now?: () => number
}): SanitizeCadence {
    const interval = options.interval ?? STREAMING_SANITIZE_INTERVAL_MS
    const now = options.now ?? (() => performance.now())
    let last: number | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    let due = false
    let disposed = false

    const clearTimer = () => {
        if(timer !== null){
            clearTimeout(timer)
            timer = null
        }
    }
    const reset = () => {
        clearTimer()
        due = false
        last = null
    }
    const release = () => {
        last = now()
        clearTimer()
        due = false
        return true
    }

    return {
        admit(throttled){
            if(!throttled){
                reset()
                return true
            }
            if(disposed){
                return false
            }
            if(due || last === null || now() - last >= interval){
                return release()
            }
            if(timer === null){
                const delay = Math.min(Math.max(last + interval - now(), 0), interval)
                timer = setTimeout(() => {
                    timer = null
                    if(disposed){
                        return
                    }
                    due = true
                    options.onDue()
                }, delay)
            }
            return false
        },
        reset,
        settle(){
            clearTimer()
            due = false
        },
        dispose(){
            disposed = true
            clearTimer()
        },
    }
}
