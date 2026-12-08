import { DAILY_WINDOW_MONTHS, withoutOldDailyUsage } from './usageDaily'
import { localMonth, retentionCutoff, retentionMonthsOf, withoutClearedUsage } from './usageLedger'

/**
 * Usage retention: months of the ledger older than the chosen period are deleted, once per local month per page.
 * Invariants:
 *  - `u1` months go only through `withoutClearedUsage`, and only when a period is set. The daily family always keeps
 *    its own 14 months through `withoutOldDailyUsage`, which leaves `u1` alone, so Off still prunes days. Overflow keys,
 *    unknown-version keys, `messages` and `imports` stay.
 *  - The month is recorded only after a loaded `statics` was seen, so an early call on an unloaded profile does not use it up.
 *  - `db.statics` is assigned once, through the caller's (reactive) object, and only when a key was removed (of either
 *    family), so a call that removes nothing marks nothing dirty.
 *  - In an unchanged month and without `force` a call is one string compare and scans no keys.
 */

let checkedMonth: string | null = null

function isStaticsObject(value: unknown): value is object {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Returns the number of `u1` keys removed (daily keys are not counted). `force` skips the once-per-month gate: boot and a changed setting use it. */
export function applyUsageRetention(
    db: { statics?: unknown, usageRetentionMonths?: unknown } | null | undefined,
    now: Date,
    options?: { force?: boolean },
): number {
    if (!db || !isStaticsObject(db.statics)) {
        return 0
    }
    const month = localMonth(now)
    if (!options?.force && month === checkedMonth) {
        return 0
    }
    checkedMonth = month
    const months = retentionMonthsOf(db.usageRetentionMonths)
    let result = db.statics
    let removed = 0
    if (months !== null) {
        const cleared = withoutClearedUsage(result, { kind: 'before', month: retentionCutoff(now, months) })
        result = cleared.statics
        removed = cleared.removed
    }
    // The daily family keeps its own window whatever the setting, so the later of the two cutoffs applies to it.
    result = withoutOldDailyUsage(result, retentionCutoff(now, DAILY_WINDOW_MONTHS)).statics
    if (result !== db.statics) {
        db.statics = result
    }
    return removed
}

/** Forgets the checked month; for tests, which share the module. */
export function resetUsageRetentionGate(): void {
    checkedMonth = null
}
