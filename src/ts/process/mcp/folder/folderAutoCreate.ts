import type { ToolLoopGrantEntry } from '../../request/toolLoop'

/**
 * The page's mirror of the native per-handle allowance of automatic creates, one per run entry. A leaf module for the gate, the
 * folder client and the card: it loads nothing else. The native count is the authority; the mirror lets the gate decide
 * synchronously whether a new file may skip its card, and it only ever goes down within a run: a limit is never raised and a
 * taken slot is never given back. An entry that was not armed at `run_open` has a limit of 0 and never skips.
 */

type Mirror = { used: number, limit: number, halted: boolean }

const mirrors = new WeakMap<ToolLoopGrantEntry, Mirror>()

function mirrorOf(entry: ToolLoopGrantEntry): Mirror {
    let mirror = mirrors.get(entry)
    if (mirror === undefined) {
        const armed = typeof entry.auto === 'number' && Number.isInteger(entry.auto) && entry.auto > 0 ? entry.auto : 0
        mirror = { used: 0, limit: armed, halted: false }
        mirrors.set(entry, mirror)
    }
    return mirror
}

/** The automatic creates the entry may still skip a card for: 0 once halted, spent or unarmed. */
export function autoCreateRemaining(entry: ToolLoopGrantEntry): number {
    const mirror = mirrorOf(entry)
    return mirror.halted ? 0 : Math.max(0, mirror.limit - mirror.used)
}

/**
 * Lowers the mirror's limit to what the native list shows now (`null` is off, which reads as 0), matching the native
 * `min(remaining, limit - used)` of a lowered handle. It never raises the limit.
 */
export function noteAutoCreateLimit(entry: ToolLoopGrantEntry, rowAuto: number | null): void {
    const mirror = mirrorOf(entry)
    mirror.limit = Math.min(mirror.limit, rowAuto ?? 0)
}

/**
 * Takes one slot when the mirror has room. The check and the increment are one synchronous step, so calls that run at the same
 * time cannot pass the limit together. A taken slot is never given back, even when the write then fails.
 */
export function takeAutoCreate(entry: ToolLoopGrantEntry): boolean {
    const mirror = mirrorOf(entry)
    if (mirror.halted || mirror.used >= mirror.limit) {
        return false
    }
    mirror.used += 1
    return true
}

/** Ends the entry's skipping for the rest of the run: the native side refused an automatic create. */
export function haltAutoCreate(entry: ToolLoopGrantEntry): void {
    mirrorOf(entry).halted = true
}

/** Whether the entry is still armed (not halted, limit above 0) and the limit the card names when its allowance is used up. */
export function autoReasonState(entry: ToolLoopGrantEntry): { armed: boolean, limit: number } {
    const mirror = mirrorOf(entry)
    return { armed: !mirror.halted && mirror.limit > 0, limit: mirror.limit }
}
