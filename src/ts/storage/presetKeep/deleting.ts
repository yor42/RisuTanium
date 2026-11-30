// A leaf module: it imports nothing, so the save path and the delete flows can both reach it.
// A delete switches the active preset (a working-copy save) before it splices the target out. The
// ids registered here tell a first-change capture to skip that save, because the preset is going away.

const deleting = new Set<string>()

/** Runs `run` with `pid` marked as being deleted; the mark is removed even when `run` throws. */
export function withDeleteSkip<T>(pid: string, run: () => T): T {
    deleting.add(pid)
    try {
        return run()
    } finally {
        deleting.delete(pid)
    }
}

export function isBeingDeleted(pid: string): boolean {
    return deleting.has(pid)
}

export function resetDeletingForTests(): void {
    deleting.clear()
}
