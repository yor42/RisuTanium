import {
    countersOf, DAILY_KEY_VERSION, dailyMemberDay, isDailyMemberKey, USAGE_COUNTERS,
    type UsageCounter,
} from './usageLedger'
import type { UsageEntry, UsagePurpose } from './usageTypes'

/**
 * The daily usage family kept in `db.statics`: `u2|<YYYY-MM-DD local>|<purpose>|<counter>`, plus `u2|ovf|<purpose>|<counter>`
 * for what does not fit under the cap. It holds the same counters as `u1` (requests, reported and estimated tokens) per local day and
 * purpose, with no model. The mode (roleplay, hybrid, utility, other) is worked out when the data is read, from the purpose.
 *
 * Writer invariants:
 *  - Every value written is a finite non-negative whole number, so the fast-forward merge never parks on it.
 *  - A key holding anything else is never overwritten: its increment goes to overflow, and one for an overflow key
 *    holding a non-number is dropped.
 *  - A purpose outside the closed set `DAILY_PURPOSE_MODE` is written as the reserved `unknown`.
 *  - A new day key is created only while the object holds fewer than `DAILY_KEY_CAP` day-family members. The cap is a
 *    constant of this build and not part of the format: a later build with more counters raises its own, and this build,
 *    running on that data, sends its new keys to overflow instead of losing them.
 *  - The day is the local calendar day of the record, from the same instant as the `u1` month, so a day key's month equals
 *    the `u1` month. A day of 23 or 25 hours is one key set, and days carry no zone, so they are never re-bucketed.
 *  - Day members are deleted only by a clear, the retention setting or `withoutOldDailyUsage`, which keeps 14 local months.
 *    Overflow keys are deleted only by a clear of everything.
 *  - Keys of other shapes (`u3|...`, `u2|` keys that are neither day members nor overflow) are never read, deleted or rewritten.
 *  - This module imports only from `usageLedger.ts` and type-only from `usageTypes.ts`; `usageLedger.ts` never imports it.
 *
 * Extension rules, binding on later builds:
 *  - E1. The four-segment purposes are a disjoint partition: a settled attempt increments exactly one of them. A view that
 *    overlaps another has five or more segments.
 *  - E2. A total is never derived from breakdowns. The four-segment key is the canonical total. A reader treats the total
 *    minus the sum of breakdowns as unattributed, not as an error to repair.
 *  - E3. Counter meanings are frozen for `u2`: tokens = i + o + cr + cw + ei + eo. A new counter is independent of the
 *    existing ones or a subset of one, and never takes tokens out of an existing counter. A change of meaning needs `u3`.
 *  - E4. Extra dimensions are segments after the counter, of the form `<name>=<value>`, where the name matches
 *    `[a-z][a-z0-9]*` and no segment contains `|`. Breakdown overflow uses the `u2|ovf|` prefix. This build never reads
 *    keys with five or more segments.
 *  - E5. A later non-day quantity must not use a day-shaped second segment. A later build that needs a longer day window,
 *    or keys that survive this build's prune and clear, uses a new version prefix (`u3|`).
 *
 * Known limitations:
 *  - A boot under a clock skewed into the future, with retention off, deletes day keys older than 14 months relative to
 *    that clock, and a fast-forward then propagates the deletion. `u1` has the same exposure only when retention is set.
 *  - When pages of different builds share a store, this build's prune and clear also remove a later build's
 *    five-segment day keys. A later build that needs to avoid this uses E5.
 *  - Days are local and carry no zone, so they can never be re-bucketed.
 *  - The container is `db.statics`. A move out of it later is a forward migration.
 *  - Mode and purpose figures are approximate for nested calls: a call made inside another is counted under its own purpose.
 */

export const DAILY_KEY_CAP = 30000

/** Local months of day keys kept when no shorter retention is set. Fewer would hold under 53 weeks on the 1st of a month. */
export const DAILY_WINDOW_MONTHS = 14

export type DailyMode = 'rp' | 'hybrid' | 'utility' | 'other'

/** The closed set of purposes written verbatim, each with its mode. The `Record` type makes it exhaustive for `UsagePurpose`. */
export const DAILY_PURPOSE_MODE: Record<UsagePurpose, DailyMode> = {
    chat: 'rp',
    memory: 'rp',
    emotion: 'rp',
    submodel: 'rp',
    hybrid: 'hybrid',
    utility: 'utility',
    plugin: 'other',
    model: 'other',
    otherAx: 'other',
    translate: 'other',
}

const UNKNOWN_PURPOSE = 'unknown'
const OVERFLOW_PREFIX = `${DAILY_KEY_VERSION}|ovf|`
const DAY_PATTERN = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/
const DAY_KEY = /^u2\|(\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))\|([A-Za-z][A-Za-z0-9]*)\|([a-z]+)$/
const OVERFLOW_KEY = /^u2\|ovf\|([A-Za-z][A-Za-z0-9]*)\|([a-z]+)$/

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCount(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function isCounter(value: string): value is UsageCounter {
    return (USAGE_COUNTERS as readonly string[]).includes(value)
}

/** The local calendar day of `date`, as `YYYY-MM-DD`, on the same basis as `localMonth`. */
export function localDay(date: Date): string {
    return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/** The mode a purpose reads as; any code this build does not know, and any inherited object name, is `other`. */
export function dailyModeOf(purpose: string): DailyMode {
    return Object.hasOwn(DAILY_PURPOSE_MODE, purpose) ? DAILY_PURPOSE_MODE[purpose as UsagePurpose] : 'other'
}

function clampPurpose(purpose: string): string {
    return Object.hasOwn(DAILY_PURPOSE_MODE, purpose) ? purpose : UNKNOWN_PURPOSE
}

/**
 * Adds one settled attempt to the day of `now`. A no-op when `statics` is not a plain object. An existing finite number is
 * incremented; a key holding anything else is left alone and its increment goes to overflow; a new key goes to overflow
 * once the object holds `DAILY_KEY_CAP` day-family members. An overflow key holding a non-number drops the increment.
 */
export function recordDailyUsage(statics: unknown, entry: UsageEntry, now: Date): void {
    if (!isPlainObject(statics)) {
        return
    }
    const ledger = statics
    const day = localDay(now)
    const purpose = clampPurpose(entry.purpose)
    let members = -1
    const bumpOverflow = (counter: UsageCounter, amount: number): void => {
        const key = `${OVERFLOW_PREFIX}${purpose}|${counter}`
        const current = ledger[key]
        if (!(key in ledger)) {
            ledger[key] = amount
        } else if (isCount(current)) {
            ledger[key] = current + amount
        }
    }
    for (const [counter, amount] of countersOf(entry)) {
        const key = `${DAILY_KEY_VERSION}|${day}|${purpose}|${counter}`
        if (key in ledger) {
            const current = ledger[key]
            if (isCount(current)) {
                ledger[key] = current + amount
            } else {
                bumpOverflow(counter, amount)
            }
            continue
        }
        if (members < 0) {
            members = Object.keys(ledger).filter(isDailyMemberKey).length
        }
        if (members >= DAILY_KEY_CAP) {
            bumpOverflow(counter, amount)
        } else {
            ledger[key] = amount
            members++
        }
    }
}

/**
 * A new object without the day members of the months before `month` (`YYYY-MM`), whatever follows the day slot; the
 * argument is never changed and, with nothing to remove, is returned as the same reference. Overflow keys and every
 * other key stay. `removed` counts the keys taken.
 */
export function withoutOldDailyUsage<T extends object>(statics: T, month: string): { statics: T, removed: number } {
    if (!isPlainObject(statics)) {
        return { statics, removed: 0 }
    }
    const kept: [string, unknown][] = []
    let removed = 0
    for (const entry of Object.entries(statics)) {
        const day = dailyMemberDay(entry[0])
        if (day !== null && day.slice(0, 7) < month) {
            removed++
        } else {
            kept.push(entry)
        }
    }
    if (removed === 0) {
        return { statics, removed: 0 }
    }
    // The kept keys are a subset of T's own keys, so the copy has T's shape for every field the caller reads.
    return { statics: Object.fromEntries(kept) as T, removed }
}

export interface DailyTotals {
    requests: number
    input: number
    output: number
    cacheRead: number
    cacheWrite: number
    estimatedInput: number
    estimatedOutput: number
    /** i + o + cr + cw + ei + eo; requests are not tokens. */
    tokens: number
}

export interface DailyBucket {
    total: DailyTotals
    byMode: Record<DailyMode, DailyTotals>
    byPurpose: Record<string, DailyTotals>
}

export interface DailyUsage extends DailyBucket {
    day: string
}

export interface DailyTokensReadout {
    /** Sparse and ascending: only days holding at least one readable value. */
    days: DailyUsage[]
    overflow: DailyBucket
}

function emptyTotals(): DailyTotals {
    return { requests: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, estimatedInput: 0, estimatedOutput: 0, tokens: 0 }
}

function emptyBucket(): DailyBucket {
    return {
        total: emptyTotals(),
        byMode: { rp: emptyTotals(), hybrid: emptyTotals(), utility: emptyTotals(), other: emptyTotals() },
        // No prototype, so a purpose named like an object member is an ordinary key.
        byPurpose: Object.create(null) as Record<string, DailyTotals>,
    }
}

function addToTotals(totals: DailyTotals, counter: UsageCounter, value: number): void {
    switch (counter) {
        case 'n': totals.requests += value; return
        case 'i': totals.input += value; break
        case 'o': totals.output += value; break
        case 'cr': totals.cacheRead += value; break
        case 'cw': totals.cacheWrite += value; break
        case 'ei': totals.estimatedInput += value; break
        case 'eo': totals.estimatedOutput += value; break
    }
    totals.tokens += value
}

function addToBucket(bucket: DailyBucket, purpose: string, counter: UsageCounter, value: number): void {
    addToTotals(bucket.total, counter, value)
    addToTotals(bucket.byMode[dailyModeOf(purpose)], counter, value)
    bucket.byPurpose[purpose] ??= emptyTotals()
    addToTotals(bucket.byPurpose[purpose], counter, value)
}

/**
 * The day totals of the days from `range.from` to `range.to`, both ends included (local `YYYY-MM-DD`), plus the overflow
 * totals. Only four-segment keys with a known counter and a finite non-negative value are read, so each total equals the
 * sum of its modes and of its purposes. An invalid day or a reversed range gives no days and still returns the overflow.
 * Nothing is changed.
 */
export function readDailyTokens(statics: unknown, range: { from: string, to: string }): DailyTokensReadout {
    const overflow = emptyBucket()
    const days = new Map<string, DailyBucket>()
    if (!isPlainObject(statics)) {
        return { days: [], overflow }
    }
    const rangeValid = DAY_PATTERN.test(range.from) && DAY_PATTERN.test(range.to) && range.from <= range.to
    for (const key of Object.keys(statics)) {
        if (!key.startsWith(`${DAILY_KEY_VERSION}|`)) {
            continue
        }
        const overflowMatch = OVERFLOW_KEY.exec(key)
        const dayMatch = overflowMatch === null ? DAY_KEY.exec(key) : null
        const counterName = overflowMatch !== null ? overflowMatch[2] : dayMatch?.[3]
        if (counterName === undefined || !isCounter(counterName)) {
            continue
        }
        if (dayMatch !== null && (!rangeValid || dayMatch[1] < range.from || dayMatch[1] > range.to)) {
            continue
        }
        const value = statics[key]
        if (!isCount(value)) {
            continue
        }
        if (overflowMatch !== null) {
            addToBucket(overflow, overflowMatch[1], counterName, value)
        } else if (dayMatch !== null) {
            let bucket = days.get(dayMatch[1])
            if (bucket === undefined) {
                bucket = emptyBucket()
                days.set(dayMatch[1], bucket)
            }
            addToBucket(bucket, dayMatch[2], counterName, value)
        }
    }
    const ordered = [...days.keys()].sort().map((day): DailyUsage => ({ day, ...days.get(day) as DailyBucket }))
    return { days: ordered, overflow }
}
