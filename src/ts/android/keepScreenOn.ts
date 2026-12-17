/**
 * Keeps the Android screen on while work that needs the page awake runs. Holds are counted: the host flag is set when
 * the first hold is taken and cleared when the last one is released, so overlapping holds send one `true` and one
 * `false`. A release is idempotent. A page that ends releases everything, so a reload never leaves the flag set; the
 * host also clears it when a new page starts. Off Android no host object exists and every call is a no-op.
 */
import { keepScreenOnHost } from './hostBridge'

let holds = 0
let applied = false
let lifecycleBound = false

function apply(on: boolean): void {
    if (applied === on) {
        return
    }
    applied = on
    try {
        keepScreenOnHost()?.set?.(on)
    } catch (error) {
        // A failed host call only means the screen may turn off; the work itself goes on.
        console.warn('Keep-screen-on request failed', error)
    }
}

function releaseAll(): void {
    holds = 0
    apply(false)
}

/** Takes one hold; the returned function gives it back, and only its first call counts. */
export function holdKeepScreenOn(): () => void {
    if (!lifecycleBound && typeof window !== 'undefined') {
        lifecycleBound = true
        window.addEventListener('pagehide', releaseAll)
    }
    holds += 1
    apply(true)
    let released = false
    return () => {
        if (released) {
            return
        }
        released = true
        // A page-end release already zeroed the count; a late release must not take it below zero.
        holds = Math.max(0, holds - 1)
        if (holds === 0) {
            apply(false)
        }
    }
}

/** Test seam: forgets all holds without sending anything. */
export function resetKeepScreenOnForTest(): void {
    holds = 0
    applied = false
}
