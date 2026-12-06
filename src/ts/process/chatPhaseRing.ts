/**
 * The console-free timing ring of chat select, script passes, edit confirm and CBS parses in a measurement build. Every `note*`
 * function returns at once unless `MEASURE` is true, and each caller wraps its call in `if (MEASURE)` as well, so a
 * normal build folds the calls away and drops this module and the `__risuChatPhases` global name with it. The build
 * strips `console.*` from application source in every vite build, measurement builds included, so on a device this
 * ring is the only in-page output.
 *
 * Use: in the console of the page, `__risuChatPhases.snapshot()` and `.reset()`.
 *
 * CBS parses are not ring entries: a send makes hundreds of them and would evict the select and script records. They are
 * summed per caller tag outside the ring; `snapshot()` appends one `cbs` record per tag with at least one parse and
 * `reset()` clears the sums with the ring.
 *
 * Times are `performance.now()` values and deltas; no `performance.mark` is used. The ring holds the newest
 * `CHAT_PHASE_RING_LIMIT` entries. A note never throws into the caller: a failure inside the ring is swallowed.
 */
import { MEASURE } from './memory/measureFlag'

/** How a `processScriptFull` call met the script cache. `aborted`: the call threw before it decided. */
export type ScriptCacheOutcome = 'hit' | 'miss' | 'uncached' | 'empty' | 'aborted'

export type ChatSelectPoint = 'start' | 'flushed' | 'bumped'

/** Which call site family issued a `risuChatParser` parse, derived from the options it passed. */
export type CbsCaller = 'display' | 'chatvar' | 'script' | 'role-prompt' | 'prompt' | 'other'

export type ChatPhaseRecord =
    | {
        kind: 'select'
        point: ChatSelectPoint
        /** `performance.now()` at the point. */
        t: number
        /** Milliseconds since the `start` point of the same select. */
        sinceStartMs: number
    }
    | {
        kind: 'script'
        mode: string
        /** `performance.now()` when the call finished. */
        t: number
        ms: number
        cache: ScriptCacheOutcome
        /** Linear message scans the call's script loop made. */
        scans: number
        /** Regex runs the early rejection skipped in the call's script loop. */
        earlyRejects: number
    }
    | {
        kind: 'edit'
        /** `performance.now()` when the confirm finished. */
        t: number
        /**
         * Milliseconds from edit mode turning off to the edited text being written: only the synchronous write. The
         * reparse and render that follow run after the note; they show in the `script` records and timestamps after `t`.
         */
        ms: number
    }
    | {
        kind: 'cbs'
        caller: CbsCaller
        /** Outermost parses since the last reset. */
        count: number
        /** Milliseconds spent in those parses, nested parses included once. */
        ms: number
        /** UTF-16 code units of the parsed text: the input size proxy. */
        chars: number
        /** Parses the macro-free early return answered. */
        earlyReturns: number
        /** Parses that ran the full scan. */
        fullScans: number
    }

export interface ChatPhaseRingHandle {
    snapshot(): ChatPhaseRecord[]
    reset(): void
}

export const CHAT_PHASE_RING_LIMIT = 2000

type CbsTotals = { count: number, ms: number, chars: number, earlyReturns: number, fullScans: number }

const records: ChatPhaseRecord[] = []
const cbsTotals = new Map<CbsCaller, CbsTotals>()
let selectStartT = 0

const handle: ChatPhaseRingHandle = {
    snapshot: () => [
        ...records.map(record => ({ ...record })),
        ...[...cbsTotals].map(([caller, totals]): ChatPhaseRecord => ({ kind: 'cbs', caller, ...totals })),
    ],
    reset: () => {
        records.length = 0
        cbsTotals.clear()
    },
}

function push(record: ChatPhaseRecord, target: object): void {
    ;(target as { __risuChatPhases?: ChatPhaseRingHandle }).__risuChatPhases = handle
    records.push(record)
    if (records.length > CHAT_PHASE_RING_LIMIT) {
        records.splice(0, records.length - CHAT_PHASE_RING_LIMIT)
    }
}

/** Notes a point of `changeChatTo`. `start` begins the delta the later points report. */
export function noteChatSelect(point: ChatSelectPoint, target: object = globalThis): void {
    if (!MEASURE) {
        return
    }
    try {
        const t = performance.now()
        if (point === 'start') {
            selectStartT = t
        }
        push({ kind: 'select', point, t, sinceStartMs: t - selectStartT }, target)
    } catch {
        // A measurement failure never reaches the select.
    }
}

/** Notes one finished `processScriptFull` call that began at `startT`. */
export function noteScriptPass(mode: string, startT: number, cache: ScriptCacheOutcome, scans: number, earlyRejects: number, target: object = globalThis): void {
    if (!MEASURE) {
        return
    }
    try {
        const t = performance.now()
        push({ kind: 'script', mode, t, ms: t - startT, cache, scans, earlyRejects }, target)
    } catch {
        // A measurement failure never reaches the script pass.
    }
}

/** Notes an edit confirm that began at `startT`. */
export function noteEditConfirm(startT: number, target: object = globalThis): void {
    if (!MEASURE) {
        return
    }
    try {
        const t = performance.now()
        push({ kind: 'edit', t, ms: t - startT }, target)
    } catch {
        // A measurement failure never reaches the edit.
    }
}

/** The option fields `cbsCallerOf` reads; structural so this module never imports the parser. */
export type CbsCallerArg = {
    visualize?: boolean
    runVar?: boolean
    cbsConditions?: object
    role?: string
    promptView?: object
}

/** Tags a parse by its options; the first match wins. */
export function cbsCallerOf(arg: CbsCallerArg): CbsCaller {
    if (arg.visualize) {
        return 'display'
    }
    if (arg.runVar) {
        return 'chatvar'
    }
    if (arg.cbsConditions !== undefined) {
        return 'script'
    }
    if (arg.role !== undefined && arg.promptView) {
        return 'role-prompt'
    }
    if (arg.promptView) {
        return 'prompt'
    }
    return 'other'
}

/** Notes one finished outermost `risuChatParser` parse of `chars` code units that took `ms`. */
export function noteCbsParse(caller: CbsCaller, ms: number, chars: number, earlyReturn: boolean, target: object = globalThis): void {
    if (!MEASURE) {
        return
    }
    try {
        ;(target as { __risuChatPhases?: ChatPhaseRingHandle }).__risuChatPhases = handle
        let totals = cbsTotals.get(caller)
        if (!totals) {
            totals = { count: 0, ms: 0, chars: 0, earlyReturns: 0, fullScans: 0 }
            cbsTotals.set(caller, totals)
        }
        totals.count++
        totals.ms += ms
        totals.chars += chars
        if (earlyReturn) {
            totals.earlyReturns++
        } else {
            totals.fullScans++
        }
    } catch {
        // A measurement failure never reaches the parse.
    }
}
