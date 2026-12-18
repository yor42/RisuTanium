/**
 * Per-stage timers of the `.rtb` restore copy phase, for the measurement build only (#2111 stage T1). Every function is
 * inert in a normal build: `MEASURE` is a build-time constant and each call site is written `if (MEASURE) ...`, so the
 * calls, this module and the global name fold away together. Nothing here changes what the copy reads or writes.
 *
 * Stages (milliseconds, summed over the copy; `n` counts the timed spans and `maxMs` is the longest one):
 * - `sourceRead`: the `source.read` calls of `readEntry` (local header, name, body blocks).
 * - `crc`: the running CRC-32 of the delivered bytes inside `readEntry`.
 * - `entry`: one whole `readEntry` of a small entry, which includes the two above, the inflate and the sink.
 * - `sink`: the sink callback of a small entry (the copy into the entry buffer).
 * - `addWait`: the hand-off of a small entry to the batch pipeline (or the direct write without one).
 * - `yield`: the yield budget's `maybeYield`.
 * - `flightWait`: the pipeline waiting for a free flight before it sends a batch.
 * - `batchCall`: one `writeBatch` call of the pipeline, encode and bridge and native write together.
 * - `invoke`: the bridge call of one put command alone.
 *
 * Read it in the page console or over CDP: `await __risuRtbCopyTimers.snapshot()` answers `{ page, native, series }`;
 * `native` is the Rust `measure_asset_status` (create, write, sync, rename, dirSync, batch wall) of a measurement app, or
 * `null` where that command is absent. `__risuRtbCopyTimers.reset()` clears both; `copyAssets` also resets at its start.
 * With `localStorage` `risu-measure-import` = `on`, the totals are also noted into the `__risuImportPhases` ring every
 * `RTB_COPY_SERIES_EVERY` entries.
 */

import { MEASURE } from '../process/memory/measureFlag'
import { noteMeasurePhase } from './importPhaseRing'

export const RTB_COPY_STAGES = ['sourceRead', 'crc', 'entry', 'sink', 'addWait', 'yield', 'flightWait', 'batchCall', 'invoke'] as const

export type RtbCopyStage = typeof RTB_COPY_STAGES[number]

export interface RtbStageTotal {
    n: number
    ms: number
    maxMs: number
}

export type RtbCopyTotals = Record<RtbCopyStage, RtbStageTotal>

/** The copy loop notes the series once per this many entries. */
export const RTB_COPY_SERIES_EVERY = 5000

export interface RtbCopySeriesRow {
    entries: number
    at: number
    totals: RtbCopyTotals
}

export interface RtbCopyTimersHandle {
    snapshot(): Promise<{ page: RtbCopyTotals, native: unknown, series: RtbCopySeriesRow[] }>
    reset(): Promise<void>
}

function emptyTotals(): RtbCopyTotals {
    const totals = {} as RtbCopyTotals
    for (const stage of RTB_COPY_STAGES) {
        totals[stage] = { n: 0, ms: 0, maxMs: 0 }
    }
    return totals
}

// No top-level call: a normal build must be able to drop this module, and a call kept for its possible side effect would keep it.
let liveTotals: RtbCopyTotals | undefined
const series: RtbCopySeriesRow[] = []
let resetGeneration = 0

function totalsNow(): RtbCopyTotals {
    liveTotals ??= emptyTotals()
    return liveTotals
}

/** Adds one timed span of `ms` milliseconds to `stage`. */
export function noteRtbCopyStage(stage: RtbCopyStage, ms: number): void {
    if (!MEASURE) {
        return
    }
    const total = totalsNow()[stage]
    total.n++
    total.ms += ms
    total.maxMs = Math.max(total.maxMs, ms)
}

/** The series rows noted so far, copied. */
export function rtbCopySeriesSnapshot(): RtbCopySeriesRow[] {
    if (!MEASURE) {
        return []
    }
    return series.map((row) => ({ ...row, totals: { ...row.totals } }))
}

/** How many times the copy cleared the totals; a recorder compares it with its start to know the numbers are its run's. */
export function rtbCopyResetGeneration(): number {
    if (!MEASURE) {
        return 0
    }
    return resetGeneration
}

/** The page totals for the restore recorder: `null` in a normal build, where this module has to fold away. */
export function rtbCopyLogPage(): RtbCopyTotals | null {
    if (!MEASURE) {
        return null
    }
    return rtbCopyPageSnapshot()
}

export function rtbCopyPageSnapshot(): RtbCopyTotals {
    const copy = emptyTotals()
    for (const stage of RTB_COPY_STAGES) {
        copy[stage] = { ...totalsNow()[stage] }
    }
    return copy
}

/** Clears the page totals and the series. The native counters are cleared by the global's `reset`. */
export function resetRtbCopyTimers(): void {
    if (!MEASURE) {
        return
    }
    liveTotals = emptyTotals()
    series.length = 0
    resetGeneration++
}

/** Called once per entry visited; at every `RTB_COPY_SERIES_EVERY`th it stores the totals and notes them into the phase ring. */
export function noteRtbCopyEntries(entries: number): void {
    if (!MEASURE || entries % RTB_COPY_SERIES_EVERY !== 0) {
        return
    }
    const row: RtbCopySeriesRow = { entries, at: Math.round(performance.now()), totals: rtbCopyPageSnapshot() }
    series.push(row)
    const cells = RTB_COPY_STAGES.map((stage) => `${stage}=${Math.round(row.totals[stage].ms)}ms/${row.totals[stage].n}`)
    noteMeasurePhase(`rtb-copy entries=${entries} ${cells.join(' ')}`)
}

async function readNative(command: 'measure_asset_status' | 'measure_asset_reset'): Promise<unknown> {
    try {
        const { invoke } = await import('@tauri-apps/api/core')
        return await invoke<unknown>(command)
    } catch {
        // Absent in a page without the app or in an app without the measure feature.
        return null
    }
}

/** The native `measure_asset_status`, or `null` where the command is absent. */
export function readRtbCopyNativeStatus(): Promise<unknown> {
    if (!MEASURE) {
        return Promise.resolve(null)
    }
    return readNative('measure_asset_status')
}

/** Resets the native counters too; the copy calls this at its start so the numbers cover the copy phase alone. */
export function resetRtbCopyTimersAndNative(): void {
    if (!MEASURE) {
        return
    }
    resetRtbCopyTimers()
    void readNative('measure_asset_reset')
}

const handle: RtbCopyTimersHandle = {
    snapshot: async () => ({
        page: rtbCopyPageSnapshot(),
        native: await readNative('measure_asset_status'),
        series: series.map((row) => ({ ...row, totals: { ...row.totals } })),
    }),
    reset: async () => {
        resetRtbCopyTimers()
        await readNative('measure_asset_reset')
    },
}

if (MEASURE) {
    ;(globalThis as { __risuRtbCopyTimers?: RtbCopyTimersHandle }).__risuRtbCopyTimers = handle
}
