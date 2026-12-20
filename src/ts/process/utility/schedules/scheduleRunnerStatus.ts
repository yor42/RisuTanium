import { emitScheduleRunEvent, type ScheduleRunnerStatus } from './scheduleRunEvents'

/**
 * What the runner is doing now, held apart from the boot so a screen can read and follow it without loading the boot or the
 * runner. Not persisted. A page that never boots (the read-only page) stays `waiting-for-host`.
 *
 * `onRunnerStatus` is a plain subscription: it neither requests a report drain nor counts as a taker of outcome events, which
 * is why it is not built on `onScheduleRunEvent`.
 */

let status: ScheduleRunnerStatus = 'waiting-for-host'
const subscribers = new Set<(next: ScheduleRunnerStatus) => void>()

export function currentRunnerStatus(): ScheduleRunnerStatus {
    return status
}

/** Calls `fn` on every change of the status; returns the remover. */
export function onRunnerStatus(fn: (next: ScheduleRunnerStatus) => void): () => void {
    subscribers.add(fn)
    return () => {
        subscribers.delete(fn)
    }
}

/** On a change: sets the status, tells the subscribers (a throwing one never blocks the others), then emits `runner-status`. */
export function setRunnerStatus(next: ScheduleRunnerStatus): void {
    if (status === next) {
        return
    }
    status = next
    for (const fn of [...subscribers]) {
        try {
            fn(next)
        } catch (error) {
            console.error('Schedules: A runner status subscriber failed:', error)
        }
    }
    emitScheduleRunEvent({ kind: 'runner-status', status })
}

export function resetRunnerStatusForTests(): void {
    status = 'waiting-for-host'
    subscribers.clear()
}
