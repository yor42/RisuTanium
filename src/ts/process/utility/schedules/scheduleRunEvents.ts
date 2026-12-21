import { isReportable, type ScheduleOutcomeReport } from './scheduleLedger'

/**
 * What the scheduled-run engine tells whoever listens: a typed event, never a string. Nothing here renders anything; a later
 * screen subscribes with `onScheduleRunEvent`. With no listener an event is dropped (`emitScheduleRunEvent` answers false).
 *
 * Outcome reports follow a pull model. A writer only makes an outcome durable; `showReport` is the one door a report passes
 * through to a listener, and it emits each report at most once per page life, keyed by its slot, state and time. The key is kept
 * when a listener took the report, not when it was acknowledged, so a failed acknowledgement never shows the report twice. A
 * report no listener took is not remembered and stays pending in its store.
 *
 * The drain is how pending reports reach a listener: whoever owns a store registers `setReportDrain`, and `requestReportDrain`
 * asks it to list, show and acknowledge the reports of some ids (`null` is every id). A request is never lost: it runs, becomes
 * the rerun of the drain already running, or stays pending until a drain is registered (after a drain that failed, until the next request). Attaching a listener requests a full
 * drain, so a report that found no listener is shown when one appears.
 */

/** What a person can read of the runner: a host that has not answered, a boot that ended with a port, a boot that gave up, or no host at all. */
export type ScheduleRunnerStatus = 'no-host' | 'waiting-for-host' | 'running' | 'gave-up'

export type ScheduleRunEvent =
    | { kind: 'outcome', report: ScheduleOutcomeReport }
    | { kind: 'clock-changed', id: string, slotAt: number }
    | { kind: 'outcomes-not-kept', id: string, count: number }
    | { kind: 'intake-held', id?: string, slot: string, slotAt: number, reason: string }
    | { kind: 'probe-unknown', attempt: number, cause: string }
    | { kind: 'probe-gave-up' }
    | { kind: 'runner-status', status: ScheduleRunnerStatus }
    | { kind: 'prepare-refused', id: string, reason: string }
    | { kind: 'sync-refused', code: string, id?: string, channel: 'revoke' | 'content' }
    | { kind: 'sync-owed-at-hide', cause: 'owed' | 'changed' }
    | { kind: 'sync-owed-cleared' }

/** The answer of `showReport`: shown now, shown earlier this page life, offered to no taker, or an outcome nobody is told about. */
export type ReportShow = 'shown' | 'already' | 'not-taken' | 'not-reportable'

type Listener = (event: ScheduleRunEvent) => void
type ReportDrain = (ids: readonly string[] | null) => Promise<void>
/** The ids waiting for a drain: a set, every id (`null`), or nothing. */
type PendingIds = Set<string> | null | 'none'

const listeners = new Set<Listener>()
const shown = new Set<string>()
let drain: ReportDrain | null = null
let pending: PendingIds = 'none'
let draining: Promise<void> | null = null

/** Calls every listener; true when at least one took the event without throwing. */
export function emitScheduleRunEvent(event: ScheduleRunEvent): boolean {
    let taken = false
    for (const listener of [...listeners]) {
        try {
            listener(event)
            taken = true
        } catch (error) {
            console.error('Schedules: A scheduled-run listener failed:', error)
        }
    }
    return taken
}

export function onScheduleRunEvent(listener: Listener): () => void {
    listeners.add(listener)
    queueMicrotask(() => {
        void requestReportDrain(null)
    })
    return () => {
        listeners.delete(listener)
    }
}

function reportKey(report: ScheduleOutcomeReport): string {
    return JSON.stringify([report.id, report.slot, report.slotAt, report.state, report.at])
}

/**
 * Emits `report` through `notify` unless it is not an outcome to tell (`done`, a claim) or this page life already showed the same
 * one. The key is remembered only when `notify` answered true.
 */
export function showReport(report: ScheduleOutcomeReport, notify: (event: ScheduleRunEvent) => boolean = emitScheduleRunEvent): ReportShow {
    if (!isReportable(report.state)) {
        return 'not-reportable'
    }
    const key = reportKey(report)
    if (shown.has(key)) {
        return 'already'
    }
    if (!notify({ kind: 'outcome', report })) {
        return 'not-taken'
    }
    shown.add(key)
    return 'shown'
}

function mergePending(ids: readonly string[] | null): void {
    if (ids === null || pending === null) {
        pending = null
    } else if (pending === 'none') {
        pending = new Set(ids)
    } else {
        for (const id of ids) {
            pending.add(id)
        }
    }
}

/** Runs the registered drain over what is pending, then again over whatever arrived meanwhile; never rejects. */
function runDrainLoop(): Promise<void> {
    let finished = false
    const loop = (async (): Promise<void> => {
        try {
            while (drain !== null && pending !== 'none') {
                const ids = pending === null ? null : [...pending]
                pending = 'none'
                await drain(ids)
            }
        } catch (error) {
            console.error('Schedules: A report drain failed:', error)
        } finally {
            finished = true
            draining = null
        }
    })()
    // A drain that throws before its first await has already finished; nothing is left to join.
    if (!finished) {
        draining = loop
    }
    return loop
}

/**
 * Asks the drain to list, show and acknowledge the reports of `ids` (`null`: every id). Ids requested while no drain is
 * registered or while one runs are merged (a union, `null` absorbing any set) into the next run. Resolves when the drain has
 * nothing left pending, or has failed; never rejects.
 */
export function requestReportDrain(ids: readonly string[] | null): Promise<void> {
    mergePending(ids)
    if (drain === null) {
        return Promise.resolve()
    }
    return draining ?? runDrainLoop()
}

/** Registers the drain (null removes it). A request that arrived earlier runs now, without being awaited. */
export function setReportDrain(next: ReportDrain | null): void {
    drain = next
    if (next !== null && pending !== 'none' && draining === null) {
        void runDrainLoop()
    }
}

/**
 * The runner's door for an order's outcome: shows the reports a write displaced from the stored slots (they have no listing
 * left), then waits for the drain of the order's ids to show and acknowledge what is stored. Never rejects.
 */
export async function reportOutcomes(ids: readonly string[] | null, displaced: readonly ScheduleOutcomeReport[]): Promise<void> {
    for (const report of displaced) {
        showReport(report)
    }
    await requestReportDrain(ids)
}

/** Forgets the listeners, the shown set and the drain between tests. */
export function resetScheduleRunEventsForTests(): void {
    listeners.clear()
    shown.clear()
    drain = null
    pending = 'none'
    draining = null
}