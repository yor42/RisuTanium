/**
 * The restore-timing recorder of a measurement build (#2111 E3 kit). It wraps the `.rtb` copy phase and writes, through the
 * one native command `measure_restore_log_write`, a JSON-lines timing log and a device profile under the app's document
 * directory, so a restore on a device with no debugger attached still leaves its numbers behind. In a normal build
 * `MEASURE` is a build-time constant: every export starts `if (!MEASURE) return`, there is no top-level side effect, and
 * the module with its names folds away.
 *
 * Invariants:
 * - The copy never depends on the recorder. Every export, the interval callback, every listener and every detached promise
 *   is total: a fault is swallowed and counted in `faults`, which every `tick` and `end` row reports. The call sites add no
 *   guard of their own.
 * - `copyRtbEntries` never waits for the recorder. `stopRestoreLog` is synchronous; its writes follow on the chain.
 * - Within a run, every native call goes through the run's one promise chain, one at a time, so two of its writes never
 *   share a `.tmp` file. Chains are per run: a run started within about 2 s of the previous run's stop can write the profile
 *   while that run's stop profile write is still pending, and the two then share `restore-profile.json.tmp`. That costs at
 *   most one failed or garbled profile write of a measurement build and is accepted. Three consecutive failed writes stop
 *   the run issuing any (a success resets the count); a failed native status read is not a write failure.
 * - The recorder reads the copy's timers only through their exports and never resets them. Until the copy has reset them
 *   for this run (the reset generation moved), rows carry `page: null`, no series and no native data, so a run never
 *   reports the numbers of an earlier one.
 * - Only counts, microseconds, sizes and fixed device facts are written: no setting, database field, asset or inlay name,
 *   file name or path, and no error message (an error is recorded as its `name` and the copy's `cause`).
 *
 * Log (`restore-timing.jsonl`, one JSON object per line, appended): a run starts at a `header` with a new `runId`; the
 * `end` row is not positionally last (the final native row follows it), so readers key on `type` and `runId`, and skip a
 * line that does not parse. A missing `end` row means the process died, the page reloaded before the chain drained, or the
 * three-failure cut-off dropped the buffer. `t` is `Date.now()` and `pt` is `performance.now()`, both rounded.
 */

import { MEASURE } from '../process/memory/measureFlag'
import type { CopyEnd } from './rtbRestoreCopy'
import type { RtbCopySeriesRow, RtbCopyTotals } from './rtbCopyTimers'

/** Period of the timer that drains the log and reads the native status. */
export const RESTORE_LOG_FLUSH_MS = 5000
/** Period of the `tick` row. */
export const RESTORE_LOG_ROW_MS = 30000
/** Rows kept while writes fail; the oldest are dropped. */
export const RESTORE_LOG_MAX_ROWS = 2000
/** Consecutive failed writes after which a run stops writing. */
export const RESTORE_LOG_MAX_FAILURES = 3
/** Longest wait for one source of the device profile. */
export const RESTORE_LOG_PROFILE_SOURCE_MS = 2000

const LOG_FILE = 'restore-timing.jsonl'
const PROFILE_FILE = 'restore-profile.json'
const COMMAND = 'measure_restore_log_write'
/** Characters of rows per append, well under the command's cap. */
const APPEND_CHARS = 256 * 1024
/** A timer that fires this much early still counts as reaching its row. */
const ROW_SLACK_MS = 50

export interface RestoreLogMeta {
    assets: number
    inlays: number
    bytesTotal: number
    sourceSize: number
}

export interface RestoreLogProgress {
    entries: number
    bytes: number
}

export type RestoreLogEnd = CopyEnd | 'threw'

/**
 * The copy's timers, handed in by the copy rather than imported: the recorder then adds no edge to the timers module, which
 * a normal build must be able to drop whole.
 */
export interface RestoreLogSources {
    page(): RtbCopyTotals | null
    series(): RtbCopySeriesRow[]
    native(): Promise<unknown>
    generation(): number
}

interface BatteryLike {
    level: number
    charging: boolean
    addEventListener(type: string, listener: () => void): void
    removeEventListener(type: string, listener: () => void): void
}

interface UaDataLike {
    getHighEntropyValues?(hints: string[]): Promise<Record<string, unknown>>
}

type ProfileNavigator = Navigator & {
    deviceMemory?: number
    userAgentData?: UaDataLike
    getBattery?: () => Promise<BatteryLike>
}

export interface RestoreProfile {
    v: 2
    runId: string
    appVer: string | null
    mode: string
    measure: true
    userAgent: string | null
    uaData: { model: string | null, platformVersion: string | null, uaFullVersion: string | null } | null
    hardwareConcurrency: number | null
    deviceMemory: number | null
    storage: { usage: number | null, quota: number | null } | null
    screen: { width: number | null, height: number | null, dpr: number | null }
    battery: { level: number, charging: boolean } | null
    startedAt: number
    finishedAt: number | null
}

interface RunState {
    runId: string
    startPt: number
    resetGeneration: number
    progress: () => RestoreLogProgress
    sources: RestoreLogSources
    stopped: boolean
    dead: boolean
    failures: number
    writeFailures: number
    faults: number
    skippedTicks: number
    rowsEmitted: number
    seriesCursor: number
    lastWindow: number
    totalsDue: boolean
    stepPending: boolean
    buffer: string[]
    errorClass: string | null
    timer: ReturnType<typeof setInterval> | null
    cleanups: Array<() => void>
    chain: Promise<void>
    profileReady: Promise<RestoreProfile | null> | null
}

let current: RunState | null = null

function stamp(): { t: number, pt: number } {
    return { t: Math.round(Date.now()), pt: Math.round(performance.now()) }
}

function push(run: RunState, row: Record<string, unknown>): void {
    run.buffer.push(JSON.stringify(row))
    if (run.buffer.length > RESTORE_LOG_MAX_ROWS) {
        run.buffer.splice(0, run.buffer.length - RESTORE_LOG_MAX_ROWS)
    }
}

function enqueue(run: RunState, step: () => Promise<void>): void {
    run.chain = run.chain.then(step)
}

function reached(run: RunState): boolean {
    return run.sources.generation() > run.resetGeneration
}

/** Counts one failed write; the third in a row ends the run's writing and drops what it holds. */
function countFailure(run: RunState): void {
    run.writeFailures++
    run.failures++
    if (run.failures >= RESTORE_LOG_MAX_FAILURES) {
        run.dead = true
        run.buffer.length = 0
    }
}

async function writeFile(run: RunState, file: string, text: string, append: boolean): Promise<boolean> {
    try {
        const { invoke } = await import('@tauri-apps/api/core')
        await invoke(COMMAND, { file, text, append })
        run.failures = 0
        return true
    } catch {
        countFailure(run)
        return false
    }
}

/** Appends what the buffer holds (one append, or every chunk when `all`); a failed append puts its rows back at the front. */
async function flush(run: RunState, all: boolean): Promise<void> {
    while (!run.dead && run.buffer.length > 0) {
        let count = 0
        let chars = 0
        while (count < run.buffer.length && (count === 0 || chars + run.buffer[count].length < APPEND_CHARS)) {
            chars += run.buffer[count].length + 1
            count++
        }
        const rows = run.buffer.splice(0, count)
        if (!await writeFile(run, LOG_FILE, `${rows.join('\n')}\n`, true)) {
            if (!run.dead) {
                run.buffer.unshift(...rows)
                if (run.buffer.length > RESTORE_LOG_MAX_ROWS) {
                    run.buffer.splice(0, run.buffer.length - RESTORE_LOG_MAX_ROWS)
                }
            }
            return
        }
        if (!all) {
            return
        }
    }
}

function appendSeries(run: RunState): void {
    if (!reached(run)) {
        return
    }
    const series = run.sources.series()
    for (; run.seriesCursor < series.length; run.seriesCursor++) {
        const row = series[run.seriesCursor]
        push(run, { type: 'series', runId: run.runId, entries: row.entries, at: row.at, totals: row.totals })
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null
}

/** Appends the native status as one row carrying only the windows not yet seen; `null` (no native side) is its own row. */
function appendNative(run: RunState, status: unknown, final: boolean): void {
    const row: Record<string, unknown> = { type: 'native', runId: run.runId, ...stamp() }
    if (isRecord(status)) {
        const rows = Array.isArray(status.windows) ? status.windows : []
        const fresh = rows.filter((item): item is Record<string, unknown> & { w: number } => isRecord(item) && typeof item.w === 'number' && item.w > run.lastWindow)
        fresh.sort((a, b) => a.w - b.w)
        row.files = typeof status.files === 'number' ? status.files : null
        row.windowsClosed = typeof status.windowsClosed === 'number' ? status.windowsClosed : null
        row.windows = fresh
        row.windowsMissed = fresh.length > 0 ? Math.max(0, fresh[0].w - (run.lastWindow + 1)) : 0
        if (fresh.length > 0) {
            run.lastWindow = fresh[fresh.length - 1].w
        }
        if (run.totalsDue || final) {
            row.totals = status.totals ?? null
            row.elapsedMs = typeof status.elapsedMs === 'number' ? status.elapsedMs : null
            run.totalsDue = false
        }
    } else {
        row.native = null
    }
    if (final) {
        row.final = true
    }
    push(run, row)
}

async function tickStep(run: RunState): Promise<void> {
    try {
        if (!run.dead) {
            if (!run.stopped && reached(run)) {
                appendNative(run, await run.sources.native(), false)
            }
            await flush(run, false)
        }
    } catch {
        run.faults++
    } finally {
        run.stepPending = false
    }
}

function appendTickRows(run: RunState): void {
    appendSeries(run)
    const { t, pt } = stamp()
    const due = Math.floor((pt - run.startPt + ROW_SLACK_MS) / RESTORE_LOG_ROW_MS)
    if (due > run.rowsEmitted) {
        run.rowsEmitted = due
        run.totalsDue = true
        push(run, {
            type: 'tick',
            runId: run.runId,
            t,
            pt,
            dueAt: run.startPt + due * RESTORE_LOG_ROW_MS,
            page: reached(run) ? run.sources.page() : null,
            done: run.progress(),
            faults: run.faults,
            skippedTicks: run.skippedTicks,
            writeFailures: run.writeFailures,
        })
    }
}

function onTick(run: RunState): void {
    try {
        if (run.stepPending) {
            run.skippedTicks++
            return
        }
        try {
            appendTickRows(run)
        } finally {
            run.stepPending = true
            enqueue(run, () => tickStep(run))
        }
    } catch {
        run.faults++
    }
}

/** Resolves `null` when the source fails or has not answered in `RESTORE_LOG_PROFILE_SOURCE_MS`, so one source cannot hold the profile back. */
function bounded<T>(run: RunState, read: () => Promise<T | null>): Promise<T | null> {
    return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), RESTORE_LOG_PROFILE_SOURCE_MS)
        const settle = (value: T | null, failed: boolean): void => {
            clearTimeout(timer)
            if (failed) {
                run.faults++
            }
            resolve(value)
        }
        try {
            read().then((value) => settle(value, false), () => settle(null, true))
        } catch {
            settle(null, true)
        }
    })
}

async function readAppVer(): Promise<string | null> {
    const { appVer } = await import('../storage/database.svelte')
    return typeof appVer === 'string' ? appVer : null
}

async function readUaData(nav: ProfileNavigator): Promise<RestoreProfile['uaData']> {
    const read = nav.userAgentData?.getHighEntropyValues
    if (typeof read !== 'function') {
        return null
    }
    const values = await read.call(nav.userAgentData, ['model', 'platformVersion', 'uaFullVersion'])
    const text = (value: unknown): string | null => typeof value === 'string' ? value : null
    return { model: text(values.model), platformVersion: text(values.platformVersion), uaFullVersion: text(values.uaFullVersion) }
}

async function readStorage(nav: ProfileNavigator): Promise<RestoreProfile['storage']> {
    const estimate = nav.storage?.estimate
    if (typeof estimate !== 'function') {
        return null
    }
    const value = await estimate.call(nav.storage)
    return {
        usage: typeof value.usage === 'number' ? value.usage : null,
        quota: typeof value.quota === 'number' ? value.quota : null,
    }
}

async function readBattery(nav: ProfileNavigator): Promise<RestoreProfile['battery']> {
    if (typeof nav.getBattery !== 'function') {
        return null
    }
    const manager = await nav.getBattery()
    return { level: manager.level, charging: manager.charging }
}

function numberOrNull(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** The device profile; the key set is closed. Never rejects: a fault gives `null` and is counted. */
async function buildProfile(run: RunState, startedAt: number): Promise<RestoreProfile | null> {
    try {
        const nav = (typeof navigator === 'undefined' ? null : navigator) as ProfileNavigator | null
        const [appVer, uaData, storage, battery] = await Promise.all([
            bounded(run, readAppVer),
            bounded(run, () => nav === null ? Promise.resolve(null) : readUaData(nav)),
            bounded(run, () => nav === null ? Promise.resolve(null) : readStorage(nav)),
            bounded(run, () => nav === null ? Promise.resolve(null) : readBattery(nav)),
        ])
        const display = typeof screen === 'undefined' ? null : screen
        return {
            v: 2,
            runId: run.runId,
            appVer,
            mode: import.meta.env.MODE,
            measure: true,
            userAgent: nav === null ? null : nav.userAgent,
            uaData,
            hardwareConcurrency: nav === null ? null : numberOrNull(nav.hardwareConcurrency),
            deviceMemory: nav === null ? null : numberOrNull(nav.deviceMemory),
            storage,
            screen: {
                width: display === null ? null : numberOrNull(display.width),
                height: display === null ? null : numberOrNull(display.height),
                dpr: numberOrNull(globalThis.devicePixelRatio),
            },
            battery,
            startedAt,
            finishedAt: null,
        }
    } catch {
        run.faults++
        return null
    }
}

function writeProfile(run: RunState, profile: RestoreProfile): Promise<boolean> {
    return writeFile(run, PROFILE_FILE, JSON.stringify(profile), false)
}

/** Writes the profile as built, unless the run already stopped (its stop write carries `finishedAt`). */
function onProfileBuilt(run: RunState, profile: RestoreProfile | null): void {
    try {
        if (profile === null || run.stopped || run.dead) {
            return
        }
        enqueue(run, async () => {
            try {
                if (!run.dead && !run.stopped) {
                    await writeProfile(run, profile)
                }
            } catch {
                run.faults++
            }
        })
    } catch {
        run.faults++
    }
}

function watchBattery(run: RunState): void {
    try {
        const nav = (typeof navigator === 'undefined' ? null : navigator) as ProfileNavigator | null
        if (nav === null || typeof nav.getBattery !== 'function') {
            return
        }
        nav.getBattery().then((manager) => {
            try {
                if (run.stopped) {
                    return
                }
                const note = (): void => {
                    try {
                        push(run, { type: 'event', runId: run.runId, ...stamp(), ev: 'battery', level: manager.level, charging: manager.charging })
                    } catch {
                        run.faults++
                    }
                }
                manager.addEventListener('levelchange', note)
                manager.addEventListener('chargingchange', note)
                run.cleanups.push(() => {
                    manager.removeEventListener('levelchange', note)
                    manager.removeEventListener('chargingchange', note)
                })
            } catch {
                run.faults++
            }
        }).catch(() => {
            run.faults++
        })
    } catch {
        run.faults++
    }
}

function newRunId(): string {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function detach(run: RunState): void {
    if (run.timer !== null) {
        clearInterval(run.timer)
        run.timer = null
    }
    for (const cleanup of run.cleanups.splice(0)) {
        try {
            cleanup()
        } catch {
            run.faults++
        }
    }
}

/**
 * Starts the log of one copy. `meta` is read here, inside the guard, and `progress` only in the timer and at the end. A run
 * that was never stopped is detached first; every cursor and counter starts from zero.
 */
export function startRestoreLog(meta: () => RestoreLogMeta, progress: () => RestoreLogProgress, sources: RestoreLogSources): void {
    if (!MEASURE) {
        return
    }
    const previous = current
    current = null
    try {
        if (previous !== null) {
            previous.stopped = true
            detach(previous)
        }
        const { t, pt } = stamp()
        const run: RunState = {
            runId: newRunId(),
            startPt: pt,
            resetGeneration: sources.generation(),
            progress,
            sources,
            stopped: false,
            dead: false,
            failures: 0,
            writeFailures: 0,
            faults: 0,
            skippedTicks: 0,
            rowsEmitted: 0,
            seriesCursor: 0,
            lastWindow: -1,
            totalsDue: false,
            stepPending: false,
            buffer: [],
            errorClass: null,
            timer: null,
            cleanups: [],
            chain: Promise.resolve(),
            profileReady: null,
        }
        current = run
        const { assets, inlays, bytesTotal, sourceSize } = meta()
        push(run, { type: 'header', v: 2, runId: run.runId, t, pt, profile: PROFILE_FILE, sourceSize, assets, inlays, bytesTotal })
        run.timer = setInterval(() => onTick(run), RESTORE_LOG_FLUSH_MS)
        const ready = buildProfile(run, t)
        run.profileReady = ready
        ready.then((profile) => onProfileBuilt(run, profile))
        watchBattery(run)
        const onVisibility = (): void => {
            try {
                push(run, { type: 'event', runId: run.runId, ...stamp(), ev: 'visibility', state: document.visibilityState })
            } catch {
                run.faults++
            }
        }
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', onVisibility)
            run.cleanups.push(() => document.removeEventListener('visibilitychange', onVisibility))
        }
    } catch {
        if (current !== null) {
            current.faults++
        }
    }
}

/** Records the class of the error the copy's own catch-all handled: its `name` only, never its message or stack. */
export function noteRestoreLogError(error: unknown): void {
    if (!MEASURE) {
        return
    }
    const run = current
    try {
        if (run === null) {
            return
        }
        const name = isRecord(error) ? error.name : undefined
        run.errorClass = typeof name === 'string' ? name.slice(0, 64) : typeof error
    } catch {
        if (run !== null) {
            run.faults++
        }
    }
}

/**
 * Ends the log: clears the timer and listeners and appends the outstanding series rows and the `end` row, all
 * synchronously. The writes follow on the chain, in this order: the final append, the final native read as its own row,
 * the profile with `finishedAt`. Nothing here is awaited by the copy.
 */
export function stopRestoreLog(end: RestoreLogEnd): void {
    if (!MEASURE) {
        return
    }
    const run = current
    current = null
    try {
        if (run === null) {
            return
        }
        run.stopped = true
        detach(run)
        appendSeries(run)
        let page: RtbCopyTotals | null = null
        try {
            page = reached(run) ? run.sources.page() : null
        } catch {
            run.faults++
        }
        let done: RestoreLogProgress | null = null
        try {
            done = run.progress()
        } catch {
            run.faults++
        }
        push(run, {
            type: 'end',
            runId: run.runId,
            ...stamp(),
            outcome: end === 'threw' ? 'threw' : end.kind === 'copied' ? 'copied' : end.outcome,
            cause: end === 'threw' || end.kind === 'copied' ? null : end.cause,
            errorClass: run.errorClass,
            page,
            done,
            faults: run.faults,
            skippedTicks: run.skippedTicks,
        })
        enqueue(run, async () => {
            try {
                await flush(run, true)
            } catch {
                run.faults++
            }
        })
        enqueue(run, async () => {
            try {
                if (!run.dead) {
                    appendNative(run, reached(run) ? await run.sources.native() : null, true)
                    await flush(run, true)
                }
            } catch {
                run.faults++
            }
        })
        enqueue(run, async () => {
            try {
                const profile = await run.profileReady
                if (profile !== null && !run.dead) {
                    await writeProfile(run, { ...profile, finishedAt: Math.round(Date.now()) })
                }
            } catch {
                run.faults++
            }
        })
    } catch {
        if (run !== null) {
            run.faults++
        }
    }
}
