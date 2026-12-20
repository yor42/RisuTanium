import {
    copyRecord, isMarked, isRecord, isReportable, ledgerOf, outcomeReport, ownMember, readRunEntry, setMember,
    type ScheduleOutcomeReport,
} from './scheduleLedger'
import { stateRefusals, type ScheduleStateRefusal } from './scheduleClaimPort'
import type { ReportShow } from './scheduleRunEvents'
import { updateScheduleState } from './scheduleState'

/**
 * The state file's side of the report pipeline: which outcomes were never shown, and the mark that says one was. A writer only
 * makes an outcome durable; this store lists what no listener has taken yet and, after a listener took a report, sets
 * `reported: true` on the entry (or its `prior`) that report describes. A report is marked only after it was shown, so a crash
 * between the two repeats a notice and never loses one.
 *
 * Each operation is one locked step of the state chain (`updateScheduleState`). Only the requested ids are read, so another
 * action's entry never crosses the store. The mark is written copy-on-write and only when slot, instant, state and time still
 * equal the report, so a mark never lands on a newer outcome; a seal at the start or after the read writes nothing.
 */

export type ScheduleReportRead = { ok: true, reports: ScheduleOutcomeReport[] } | { ok: false, reason: ScheduleStateRefusal }
export type ScheduleReportAck = { acked: boolean }

export interface ScheduleReportStore {
    /** For each requested id, its unshown `prior` and then its entry, when they are failed, skipped or missed and not marked. */
    unreported(ids: readonly string[]): Promise<ScheduleReportRead>
    /** Marks the entry or `prior` the report equals; `acked:false` when nothing equals it or the step was refused. */
    ackReport(report: ScheduleOutcomeReport): Promise<ScheduleReportAck>
}

function unshown(id: string, stored: unknown): ScheduleOutcomeReport | null {
    const read = readRunEntry(stored)
    return read.kind === 'run' && isReportable(read.entry.state) && !isMarked(stored) ? outcomeReport(id, read.entry) : null
}

function sameOutcome(report: ScheduleOutcomeReport, stored: unknown): boolean {
    const read = readRunEntry(stored)
    return read.kind === 'run' && isRecord(stored) && isReportable(report.state) && read.entry.slot === report.slot && read.entry.slotAt === report.slotAt
        && read.entry.state === report.state && read.entry.at === report.at
}

function marked(raw: Record<string, unknown>): Record<string, unknown> {
    const out = copyRecord(raw)
    setMember(out, 'reported', true)
    return out
}

export function createStateFileReportStore(): ScheduleReportStore {
    return {
        async unreported(ids) {
            return await updateScheduleState<ScheduleReportRead>((view) => {
                const ledger = ledgerOf(view)
                const reports: ScheduleOutcomeReport[] = []
                if (ledger !== undefined && ledger !== null) {
                    for (const id of new Set(ids)) {
                        const raw = ownMember(ledger, id)
                        if (!isRecord(raw)) {
                            continue
                        }
                        const prior = unshown(id, ownMember(raw, 'prior'))
                        if (prior !== null) {
                            reports.push(prior)
                        }
                        const entry = unshown(id, raw)
                        if (entry !== null) {
                            reports.push(entry)
                        }
                    }
                }
                return { next: null, result: { ok: true, reports } }
            }, stateRefusals((reason) => ({ ok: false, reason })))
        },

        async ackReport(report) {
            const none: { next: null, result: ScheduleReportAck } = { next: null, result: { acked: false } }
            return await updateScheduleState<ScheduleReportAck>((view, sealedNow) => {
                if (sealedNow) {
                    return none
                }
                const ledger = ledgerOf(view)
                if (ledger === undefined || ledger === null) {
                    return none
                }
                const raw = ownMember(ledger, report.id)
                if (!isRecord(raw)) {
                    return none
                }
                let entry: Record<string, unknown>
                if (sameOutcome(report, raw)) {
                    entry = marked(raw)
                } else if (sameOutcome(report, ownMember(raw, 'prior'))) {
                    entry = copyRecord(raw)
                    setMember(entry, 'prior', marked(ownMember(raw, 'prior') as Record<string, unknown>))
                } else {
                    return none
                }
                const next = copyRecord(ledger)
                setMember(next, report.id, entry)
                setMember(view, 'ledger', next)
                return { next: view, result: { acked: true } }
            }, stateRefusals(() => ({ acked: false })))
        },
    }
}

/**
 * Lists the unshown reports of `ids` and marks each one `show` answers `shown` or `already` (a listener took it in this page
 * life). Any other answer leaves the report pending. Never throws: a refused listing or a failed mark leaves the report for
 * the next drain.
 */
export async function drainStoredReports(store: ScheduleReportStore, ids: readonly string[], show: (report: ScheduleOutcomeReport) => ReportShow): Promise<void> {
    try {
        const read = await store.unreported(ids)
        if (!read.ok) {
            return
        }
        for (const report of read.reports) {
            const answer = show(report)
            if (answer === 'shown' || answer === 'already') {
                await store.ackReport(report)
            }
        }
    } catch (error) {
        console.error('Schedules: A stored report drain failed:', error)
    }
}