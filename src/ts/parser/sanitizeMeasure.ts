/**
 * Measurement-only counter for `trimMarkdown` (the chat-body sanitize): how many sanitizes run, how long they take and
 * how many repeat an input already sanitized, per caller. `noteSanitize` returns at once unless `MEASURE` is true, and
 * each caller wraps its call in `if (MEASURE)`, so a normal build folds all of it away. It never changes what
 * `trimMarkdown` returns and never throws. Read it from the console with `__risuSanitize.snapshot()`; clear it with
 * `__risuSanitize.reset()`.
 *
 * Repeat detection holds the input strings themselves, bounded by two caps: at most SEEN_CAP entries and at most
 * SEEN_CHAR_CAP UTF-16 code units in total, evicting the oldest first; an input longer than SEEN_CHAR_CAP is counted
 * but never stored. Consequence: a repeat of an input older than that window is not detected, so `repeatCount` is a
 * lower bound.
 */
import { MEASURE } from '../process/memory/measureFlag'

export type SanitizeSource = 'row-run' | 'row-pending' | 'row-spinner' | 'row-empty' | 'stream' | 'parse' | 'other'

export type SanitizeTotals = {
    source: SanitizeSource
    count: number
    ms: number
    chars: number
    risuStyleCount: number
    risuStyleMs: number
    deferredCount: number
    /** Calls whose input string equals one seen earlier (by any source) since the last reset. */
    repeatCount: number
    /** Calls whose input was the empty string. */
    emptyCount: number
    /** Final sanitizes skipped because the caller's run was superseded; they are not counted in `count`. */
    supersededCount: number
    /** Calls answered from the sanitize memo; they are also counted in `count`, and their time is in `ms`. */
    memoHitCount: number
    /** Time spent in memo hits; `ms - memoHitMs` is the time of the sanitizes that actually ran. */
    memoHitMs: number
    /** Memo hits whose stored output differed from a fresh sanitize (counted only while `verifyMemo` is on). */
    memoMismatchCount: number
}

export type SanitizeHandle = {
    snapshot: () => SanitizeTotals[]
    reset: () => void
    /** Switches the memo shadow check on or off; `reset` leaves it as it is. */
    verifyMemo: (on: boolean) => void
}

/** Distinct inputs remembered for repeat detection; the oldest is evicted first. */
const SEEN_CAP = 2000
/** Total UTF-16 code units the remembered inputs may hold; the oldest are evicted first, and one longer input is never remembered. */
const SEEN_CHAR_CAP = 4_000_000

const totalsBySource = new Map<SanitizeSource, SanitizeTotals>()
const seenInputs = new Set<string>()
let seenChars = 0
let verifyMemoOn = false

const handle: SanitizeHandle = {
    snapshot: () => [...totalsBySource.values()].filter((totals) => totals.count > 0 || totals.supersededCount > 0).map((totals) => ({ ...totals })),
    reset: () => {
        totalsBySource.clear()
        seenInputs.clear()
        seenChars = 0
    },
    verifyMemo: (on) => {
        verifyMemoOn = on
    },
}

function totalsFor(source: SanitizeSource): SanitizeTotals {
    let totals = totalsBySource.get(source)
    if (!totals) {
        totals = { source, count: 0, ms: 0, chars: 0, risuStyleCount: 0, risuStyleMs: 0, deferredCount: 0, repeatCount: 0, emptyCount: 0, supersededCount: 0, memoHitCount: 0, memoHitMs: 0, memoMismatchCount: 0 }
        totalsBySource.set(source, totals)
    }
    return totals
}

/** True only in a measurement build with the shadow check switched on through `__risuSanitize.verifyMemo(true)`. */
export function memoVerifyEnabled(): boolean {
    return MEASURE && verifyMemoOn
}

/** Notes one memo hit of `source` whose stored output differed from a fresh sanitize. */
export function noteMemoMismatch(source: SanitizeSource, target: object = globalThis): void {
    if (!MEASURE) {
        return
    }
    try {
        ;(target as { __risuSanitize?: SanitizeHandle }).__risuSanitize = handle
        totalsFor(source).memoMismatchCount++
    } catch {
        // A measurement failure never reaches the sanitize.
    }
}

/** Notes one final sanitize of `source` that was skipped because its run was superseded. */
export function noteSanitizeSuperseded(source: SanitizeSource, target: object = globalThis): void {
    if (!MEASURE) {
        return
    }
    try {
        ;(target as { __risuSanitize?: SanitizeHandle }).__risuSanitize = handle
        totalsFor(source).supersededCount++
    } catch {
        // A measurement failure never reaches the sanitize.
    }
}

/** Notes one finished `trimMarkdown` call of `input` that took `ms`; `hit` marks a call answered from the sanitize memo. */
export function noteSanitize(source: SanitizeSource, input: string, ms: number, risuStyle: boolean, deferred: boolean, target: object = globalThis, hit = false): void {
    if (!MEASURE) {
        return
    }
    try {
        ;(target as { __risuSanitize?: SanitizeHandle }).__risuSanitize = handle
        const totals = totalsFor(source)
        totals.count++
        totals.ms += ms
        if (hit) {
            totals.memoHitCount++
            totals.memoHitMs += ms
        }
        totals.chars += input.length
        if (risuStyle) {
            totals.risuStyleCount++
            totals.risuStyleMs += ms
        }
        if (deferred) {
            totals.deferredCount++
        }
        if (input === '') {
            totals.emptyCount++
        }
        if (seenInputs.has(input)) {
            totals.repeatCount++
        } else if (input.length <= SEEN_CHAR_CAP) {
            seenInputs.add(input)
            seenChars += input.length
            while (seenInputs.size > SEEN_CAP || seenChars > SEEN_CHAR_CAP) {
                const oldest = seenInputs.values().next().value as string
                seenInputs.delete(oldest)
                seenChars -= oldest.length
            }
        }
    } catch {
        // A measurement failure never reaches the sanitize.
    }
}
