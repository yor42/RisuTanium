// A leaf module: the in-memory state of the automatic captures, so the capture code and the restore and delete flows
// can reach it without importing each other. Nothing here is persisted; a kill or reload drops the pending timers.

/** How long a preset's edits stay quiet before a quiet point is captured. */
export const QUIET_MS = 600_000

const timers = new Map<string, ReturnType<typeof setTimeout>>()
const studioTaken = new Set<string>()

/** Starts (or restarts) the one quiet timer of preset `pid`. The entry is gone before `fire` runs, so a fire never re-arms. */
export function armQuiet(pid: string, fire: () => void): void {
    const pending = timers.get(pid)
    if (pending !== undefined) {
        clearTimeout(pending)
    }
    timers.set(pid, setTimeout(() => {
        timers.delete(pid)
        fire()
    }, QUIET_MS))
}

export function cancelQuiet(pid: string): void {
    const pending = timers.get(pid)
    if (pending !== undefined) {
        clearTimeout(pending)
        timers.delete(pid)
    }
}

/** Whether preset `pid` has already had its first Studio write of this visit captured. */
export function studioFlagTaken(pid: string): boolean {
    return studioTaken.has(pid)
}

export function takeStudio(pid: string): void {
    studioTaken.add(pid)
}

export function clearStudio(pid: string): void {
    studioTaken.delete(pid)
}

export function resetAutoStateForTests(): void {
    for (const pending of timers.values()) {
        clearTimeout(pending)
    }
    timers.clear()
    studioTaken.clear()
}
