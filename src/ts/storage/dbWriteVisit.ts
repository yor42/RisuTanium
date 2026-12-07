import type { DbWriteMark } from './characterSaveMarks'

/**
 * A visit collector over the write hook's marks. The page's Settings and Studio visits start one when the chat
 * surface is hidden and read it when the surface is released: which top-level settings keys were written, and
 * whether something happened that no key describes (a replaced db, a hook error). Character marks are ignored;
 * the settings-level change count never counted them either.
 *
 * The tap is fed by `installDbWriteHook`'s sink wrapper, after the quiet filters, so it sees exactly the marks
 * the save sink sees. It writes no reactive state and never throws into the hook.
 */
export interface DbWriteVisit {
    /** Top-level `DBState.db` keys written since the visit started. */
    readonly keys: ReadonlySet<string>
    /** A write the keys do not describe happened (db replaced, hook error): the visit cannot be classified. */
    readonly unclassified: boolean
    /** Stops collecting; idempotent. Clears the slot only while this visit is still the active one. */
    end(): void
}

let activeKeys: Set<string> | null = null
let activeUnclassified = false
let active: DbWriteVisit | null = null
let live = false

/** Called by the hook install with the self-check result; a hook that is not live starts no visits. */
export function setDbWriteTapLive(value: boolean): void {
    live = value
}

/** The hook's sink wrapper calls this with every mark before the real sink. Returns at once outside a visit. */
export function tapDbWriteMark(mark: DbWriteMark): void {
    if (activeKeys === null) {
        return
    }
    try {
        switch (mark.kind) {
            case 'setting':
                activeKeys.add(mark.key)
                break
            case 'root':
                activeUnclassified = true
                break
            case 'fallback':
                if (mark.cause === 'error') {
                    activeUnclassified = true
                }
                break
            default:
                break
        }
    }
    catch {
        activeUnclassified = true
    }
}

/** Starts collecting, replacing any earlier visit. Null when the hook is not live: the caller then falls back. */
export function startDbWriteVisit(): DbWriteVisit | null {
    if (!live) {
        return null
    }
    const keys = new Set<string>()
    activeKeys = keys
    activeUnclassified = false
    // What the visit saw when it ended, so a decision read after `end()` still sees it.
    let unclassifiedAtEnd = false
    const visit: DbWriteVisit = {
        keys,
        get unclassified() {
            return visit === active ? activeUnclassified : unclassifiedAtEnd
        },
        end() {
            if (active === visit) {
                unclassifiedAtEnd = activeUnclassified
                active = null
                activeKeys = null
                activeUnclassified = false
            }
        },
    }
    active = visit
    return visit
}
