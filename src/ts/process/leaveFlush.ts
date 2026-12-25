/**
 * The functions the page's leave rule runs (`saveOnHide.ts`). This module imports nothing, so a module that only
 * needs to register one does not load the persistence code.
 */

const leaveFlushes = new Set<() => void>()

/**
 * Adds a function that the page's leave rule runs on every hide, `pagehide` and Back flush. It must mark
 * nothing and never dirty the page, with one exception: a flush that moves an unsaved edit held outside the
 * database into it (the vault's pending keys) requests the save itself, because the change effects run after
 * the flush returns. A page with no unsaved edit is still never dirtied by a hide. Returns the remover.
 */
export function registerLeaveFlush(fn: () => void): () => void {
    leaveFlushes.add(fn)
    return () => {
        leaveFlushes.delete(fn)
    }
}

// Each registered function runs in its own try/catch, so one that throws never stops the next.
export function runLeaveFlushes(): void {
    for (const fn of [...leaveFlushes]) {
        try {
            fn()
        } catch (error) {
            console.error(error)
        }
    }
}
