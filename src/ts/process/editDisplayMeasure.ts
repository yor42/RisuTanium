/**
 * Measurement-only counter for the per-row `editDisplay` Lua listener (the pass `runLuaEditTrigger` makes for each
 * mounted message row): passes per open, Lua trigger calls per pass, ms per call, calls whose script never listened for
 * `editDisplay` (the short-circuit that makes no wasm call) against calls that ran the listener, and the `display`-type
 * trigger time that follows the pass. Every `note*` returns at once unless `MEASURE` is true and each caller wraps its
 * call in `if (MEASURE)`, so a normal build folds all of it away. It never changes what a pass returns and never throws.
 * Read it from the console with `__risuEditDisplay.snapshot()`; clear it with `__risuEditDisplay.reset()` before an open.
 *
 * `calls` is bounded (CALL_CAP, oldest dropped); the totals are not, so the totals stay exact when `calls` has rolled.
 */
import { MEASURE } from './memory/measureFlag'

export type EditDisplayOutcome = 'skip' | 'listen'

/** One awaited `runScripted` of an `editDisplay` pass, in completion order. */
export type EditDisplayCall = {
    /** Message index the row passed as `meta.index`, or -1 when the caller gave none. */
    row: number
    /** Start time (performance.now) of the call, before the mode mutex wait. */
    startMs: number
    /** Whole call: mutex wait, engine creation on a first call, the Lua call. */
    ms: number
    /** `skip` when the script never listened for `editDisplay` (no wasm call), `listen` when the listener ran. */
    outcome: EditDisplayOutcome
    /** The wasm listener call alone (0 for `skip`). */
    listenMs: number
}

export type EditDisplayTotals = {
    passes: number
    passMs: number
    /** Trigger entries scanned by all passes, and the ones whose first effect is `triggerlua`. */
    triggers: number
    luaTriggers: number
    calls: number
    callMs: number
    skipCalls: number
    listenCalls: number
    listenMs: number
    /** Passes with no `triggerlua` trigger at all. */
    passesWithoutLua: number
    /** Passes that ran the listener at least once / passes whose every Lua call short-circuited. */
    passesWithListen: number
    passesAllSkip: number
    displayTriggerRuns: number
    displayTriggerMs: number
    distinctRows: number
}

export type EditDisplayHandle = {
    snapshot: () => { totals: EditDisplayTotals; calls: EditDisplayCall[] }
    reset: () => void
}

const CALL_CAP = 4000

const calls: EditDisplayCall[] = []
const rows = new Set<number>()
let totals = emptyTotals()

function emptyTotals(): EditDisplayTotals {
    return {
        passes: 0, passMs: 0, triggers: 0, luaTriggers: 0, calls: 0, callMs: 0, skipCalls: 0, listenCalls: 0, listenMs: 0,
        passesWithoutLua: 0, passesWithListen: 0, passesAllSkip: 0, displayTriggerRuns: 0, displayTriggerMs: 0, distinctRows: 0,
    }
}

const handle: EditDisplayHandle = {
    snapshot: () => ({ totals: { ...totals, distinctRows: rows.size }, calls: calls.map((call) => ({ ...call })) }),
    reset: () => {
        calls.length = 0
        rows.clear()
        totals = emptyTotals()
    },
}

function publish(target: object): void {
    ;(target as { __risuEditDisplay?: EditDisplayHandle }).__risuEditDisplay = handle
}

/** Filled by `runScripted` for one call and read by the caller once the call resolves; it exists only in a measurement build. */
export type EditDisplaySink = { outcome?: EditDisplayOutcome; listenMs: number }

/** Notes one finished awaited `runScripted` of a pass for `row`; `sink` says whether the listener ran. */
export function noteEditDisplayCall(row: number, startMs: number, ms: number, sink: EditDisplaySink, target: object = globalThis): void {
    if (!MEASURE) {
        return
    }
    try {
        publish(target)
        const outcome: EditDisplayOutcome = sink.outcome ?? 'skip'
        calls.push({ row, startMs, ms, outcome, listenMs: sink.listenMs })
        if (calls.length > CALL_CAP) {
            calls.shift()
        }
        rows.add(row)
        totals.calls++
        totals.callMs += ms
        if (outcome === 'skip') {
            totals.skipCalls++
        } else {
            totals.listenCalls++
            totals.listenMs += sink.listenMs
        }
    } catch {
        // A measurement failure never reaches the Lua call.
    }
}

/** Notes one finished `editDisplay` pass of `ms` that scanned `triggerCount` triggers, `luaCount` of them Lua. */
export function noteEditDisplayPass(ms: number, triggerCount: number, luaCount: number, listenCalls: number, target: object = globalThis): void {
    if (!MEASURE) {
        return
    }
    try {
        publish(target)
        totals.passes++
        totals.passMs += ms
        totals.triggers += triggerCount
        totals.luaTriggers += luaCount
        if (luaCount === 0) {
            totals.passesWithoutLua++
        } else if (listenCalls > 0) {
            totals.passesWithListen++
        } else {
            totals.passesAllSkip++
        }
    } catch {
        // A measurement failure never reaches the pass.
    }
}

/** Notes one `display`-type trigger run (the part of the pass after the Lua edit) that took `ms`. */
export function noteEditDisplayTrigger(ms: number, target: object = globalThis): void {
    if (!MEASURE) {
        return
    }
    try {
        publish(target)
        totals.displayTriggerRuns++
        totals.displayTriggerMs += ms
    } catch {
        // A measurement failure never reaches the pass.
    }
}
