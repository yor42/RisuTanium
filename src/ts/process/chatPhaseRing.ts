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
 * `reset()` clears the sums with the ring. Lua boundary calls are summed the same way per entry name, as `lua` records.
 *
 * `timeline()` is a separate, time-ordered list for aligning page long tasks with Lua boundary calls: every finished Lua call
 * with its start on the `performance.now()` clock, and every `longtask` entry the page's observer reports on the same clock
 * (the observer starts at the first Lua note, and only where the browser supports `longtask`). It holds the newest
 * `CHAT_TIMELINE_LIMIT` entries and `reset()` clears it.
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
    | {
        kind: 'lua'
        /**
         * What was timed. `getFullChatMain`, `getRecentChatsMain`, `getChatMain`: the JS side of the JSON API, building
         * and `JSON.stringify`; the readers call it only when the rows path cannot reproduce the result, and cards may
         * call it directly. `getFullChatRows`, `getRecentChatsRows`, `getChatRows`: the JS rows call of the reader's
         * fast path. `getFullChat`, `getRecentChats`, `getChat`: the whole Lua reader, whichever path it takes; the
         * Lua-side build is the wrapper entry minus the `...Main` and `...Rows` entries.
         * `listen:stringify`, `listen:lua:<mode>`, `listen:parse`: the three steps of an edit-mode call through
         * `callListenMain`. `mode:<mode>`: wall time of the Lua handler call of a run, awaits included, only for calls
         * where a Lua function was found and called. `engine:create`: Lua engine creation plus loading the wrapped code.
         */
        entry: string
        /** Calls since the last reset. */
        count: number
        /** Milliseconds summed over those calls. */
        ms: number
        /** The longest single call since the last reset, in milliseconds. */
        maxMs: number
        /** UTF-16 code units of the JSON string that crossed the boundary; 0 where none does. */
        chars: number
    }

    | {
        kind: 'sweepSize'
        /** Calls of `sizeAssets` since the last reset (one per manual clean-up plan). */
        count: number
        /** Names handed to those calls. */
        names: number
        /** Wall milliseconds of those calls, awaits included. */
        ms: number
    }

/** One timeline entry: a finished Lua boundary call or a page long task, both starting at `t` (`performance.now()` clock). */
export type ChatTimelineEntry =
    | { kind: 'lua', entry: string, t: number, ms: number }
    | { kind: 'longtask', t: number, ms: number }

export interface ChatPhaseRingHandle {
    snapshot(): ChatPhaseRecord[]
    /** The timeline sorted by start time. */
    timeline(): ChatTimelineEntry[]
    reset(): void
}

export const CHAT_PHASE_RING_LIMIT = 2000

export const CHAT_TIMELINE_LIMIT = 4000

type CbsTotals = { count: number, ms: number, chars: number, earlyReturns: number, fullScans: number }

type LuaTotals = { count: number, ms: number, maxMs: number, chars: number }

const sweepSizeTotals = { count: 0, names: 0, ms: 0 }

const records: ChatPhaseRecord[] = []
const cbsTotals = new Map<CbsCaller, CbsTotals>()
const luaTotals = new Map<string, LuaTotals>()
const timelineEntries: ChatTimelineEntry[] = []
let longTaskObserverStarted = false
let selectStartT = 0

const handle: ChatPhaseRingHandle = {
    snapshot: () => [
        ...records.map(record => ({ ...record })),
        ...[...cbsTotals].map(([caller, totals]): ChatPhaseRecord => ({ kind: 'cbs', caller, ...totals })),
        ...[...luaTotals].map(([entry, totals]): ChatPhaseRecord => ({ kind: 'lua', entry, ...totals })),
        ...(sweepSizeTotals.count > 0 ? [{ kind: 'sweepSize', ...sweepSizeTotals } as ChatPhaseRecord] : []),
    ],
    timeline: () => timelineEntries.map(entry => ({ ...entry })).sort((a, b) => a.t - b.t),
    reset: () => {
        records.length = 0
        timelineEntries.length = 0
        cbsTotals.clear()
        luaTotals.clear()
        sweepSizeTotals.count = 0
        sweepSizeTotals.names = 0
        sweepSizeTotals.ms = 0
    },
}

function pushTimeline(entry: ChatTimelineEntry): void {
    timelineEntries.push(entry)
    if (timelineEntries.length > CHAT_TIMELINE_LIMIT) {
        timelineEntries.splice(0, timelineEntries.length - CHAT_TIMELINE_LIMIT)
    }
}

/** Starts the page `longtask` observer once; a browser without the entry type leaves the timeline Lua-only. */
function startLongTaskObserver(): void {
    if (longTaskObserverStarted) {
        return
    }
    longTaskObserverStarted = true
    try {
        if (typeof PerformanceObserver === 'undefined') {
            return
        }
        const observer = new PerformanceObserver(list => {
            for (const item of list.getEntries()) {
                pushTimeline({ kind: 'longtask', t: item.startTime, ms: item.duration })
            }
        })
        observer.observe({ type: 'longtask', buffered: true })
    } catch {
        // No longtask support: the timeline keeps only the Lua calls.
    }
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

/** Notes one finished Lua boundary call of `entry` that took `ms` and moved `chars` code units of JSON. */
export function noteLuaCall(entry: string, ms: number, chars: number, target: object = globalThis): void {
    if (!MEASURE) {
        return
    }
    try {
        ;(target as { __risuChatPhases?: ChatPhaseRingHandle }).__risuChatPhases = handle
        let totals = luaTotals.get(entry)
        if (!totals) {
            totals = { count: 0, ms: 0, maxMs: 0, chars: 0 }
            luaTotals.set(entry, totals)
        }
        totals.count++
        totals.ms += ms
        totals.maxMs = Math.max(totals.maxMs, ms)
        totals.chars += chars
        pushTimeline({ kind: 'lua', entry, t: performance.now() - ms, ms })
        startLongTaskObserver()
    } catch {
        // A measurement failure never reaches the Lua call.
    }
}

/** Notes one finished `sizeAssets` call over `names` names that took `ms`. */
export function noteSweepSize(names: number, ms: number, target: object = globalThis): void {
    if (!MEASURE) {
        return
    }
    try {
        ;(target as { __risuChatPhases?: ChatPhaseRingHandle }).__risuChatPhases = handle
        sweepSizeTotals.count++
        sweepSizeTotals.names += names
        sweepSizeTotals.ms += ms
    } catch {
        // A measurement failure never reaches the sizing.
    }
}
