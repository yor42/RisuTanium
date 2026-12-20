import type { ScheduleOutcomeReport } from './scheduleLedger'

/**
 * What the scheduled-run engine tells whoever listens: a typed event, never a string. Nothing here renders anything; a later
 * screen subscribes with `onScheduleRunEvent`. With no listener an event is dropped (`emitScheduleRunEvent` answers false).
 *
 * `deliver` is the one door every outcome report passes through, from the boot pass, the stranded-claim conversion and the
 * runner alike: a report is emitted at most once per page life, keyed by its slot, state and time. A report whose listener
 * did not take it is not remembered, so a later offer of the same report is still delivered; nothing is retried or persisted.
 */

export type ScheduleRunEvent =
    | { kind: 'outcome', report: ScheduleOutcomeReport }
    | { kind: 'clock-changed', id: string, slotAt: number }
    | { kind: 'intake-held', id?: string, slot: string, slotAt: number, reason: string }
    | { kind: 'probe-unknown', attempt: number, cause: string }
    | { kind: 'probe-gave-up' }
    | { kind: 'prepare-refused', id: string, reason: string }
    | { kind: 'sync-refused', code: string, id?: string, channel: 'revoke' | 'content' }
    | { kind: 'sync-owed-at-hide', cause: 'owed' | 'changed' }
    | { kind: 'sync-owed-cleared' }

type Listener = (event: ScheduleRunEvent) => void

const listeners = new Set<Listener>()
const delivered = new Set<string>()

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
    return () => {
        listeners.delete(listener)
    }
}

function reportKey(report: ScheduleOutcomeReport): string {
    return JSON.stringify([report.id, report.slot, report.slotAt, report.state, report.at])
}

/**
 * Emits `report` through `notify` unless this page life already delivered the same one. The key is remembered only when
 * `notify` answered true. Returns whether it was delivered by this call.
 */
export function deliver(report: ScheduleOutcomeReport, notify: (event: ScheduleRunEvent) => boolean = emitScheduleRunEvent): boolean {
    const key = reportKey(report)
    if (delivered.has(key)) {
        return false
    }
    const taken = notify({ kind: 'outcome', report })
    if (taken) {
        delivered.add(key)
    }
    return taken
}

/** Forgets the listeners and the delivered set between tests. */
export function resetScheduleRunEventsForTests(): void {
    listeners.clear()
    delivered.clear()
}
