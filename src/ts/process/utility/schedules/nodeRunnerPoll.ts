import type { ScheduleAbortCause } from './scheduleLedger'
import type { NodeDocRead } from './scheduleStateNode'

/**
 * The runner page's two watchers.
 *
 * `startRunnerPoll` reads the server's doc every 2 s while a ticket is held, and only then: no request leaves an idle runner. It
 * stops the held runs the way the person's commands ask: Switch off (`runs.on` not true) and a Stop mark (`cancels[id]` naming
 * the held slot) end the run `cancelled`; a `restoreGen` that differs from the first one read while the ticket was held ends
 * every run `restore`. An unreadable, absent or unanswered doc changes nothing, since a run's own append and settle refuse a stale
 * generation on the server.
 *
 * `startSaveObserver` maps the page's save loop to the runner's state: a parked loop (a peer's commit, or a replaced tree) is
 * `parked` and asks for the idle reload; a stopped loop (a body the server refuses) is `blocked` with `saving-stopped` and asks
 * for the retry reload. Each is reported once per change.
 */

export const RUNNER_POLL_MS = 2000
export const SAVE_OBSERVER_MS = 2000

export interface HeldTicket { readonly id: string, readonly slot: string, readonly slotAt: number }

export interface RunnerPollDeps {
    /** The tickets whose run is going on now. */
    held: () => readonly HeldTicket[]
    read: () => Promise<NodeDocRead>
    abort: (cause: ScheduleAbortCause, ids?: readonly string[]) => void
    /** Called on every tick that finds no ticket held: a reload that waited for a release may go ahead (a no-op when none waits). */
    onReleased?: () => void
    intervalMs?: number
}

function restoreGenOf(doc: Record<string, unknown>): number | null {
    const gen = doc.restoreGen
    return typeof gen === 'number' && Number.isSafeInteger(gen) && gen >= 0 ? gen : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function switchIsOn(doc: Record<string, unknown>): boolean {
    return isRecord(doc.runs) && doc.runs.on === true
}

function markedStop(doc: Record<string, unknown>, ticket: HeldTicket): boolean {
    if (!isRecord(doc.cancels) || !Object.prototype.hasOwnProperty.call(doc.cancels, ticket.id)) {
        return false
    }
    const mark = doc.cancels[ticket.id]
    return isRecord(mark) && mark.slot === ticket.slot && mark.slotAt === ticket.slotAt
}

/** Starts the poll; the returned function stops it. */
export function startRunnerPoll(deps: RunnerPollDeps): () => void {
    let baseline: number | null = null
    let busy = false
    let stopped = false
    const tick = async (): Promise<void> => {
        if (busy || stopped) {
            return
        }
        const tickets = deps.held()
        if (tickets.length === 0) {
            baseline = null
            // Every idle tick, not only the first after a held one: a hold shorter than one interval is never seen held, and
            // the release is a no-op when no reload waits.
            deps.onReleased?.()
            return
        }
        busy = true
        try {
            const read = await deps.read()
            if (stopped || read.kind !== 'doc') {
                return
            }
            const gen = restoreGenOf(read.doc)
            if (gen !== null) {
                if (baseline === null) {
                    baseline = gen
                } else if (gen !== baseline) {
                    baseline = gen
                    deps.abort('restore')
                    return
                }
            }
            if (!switchIsOn(read.doc)) {
                deps.abort('cancelled')
                return
            }
            const marked = deps.held().filter((ticket) => markedStop(read.doc, ticket)).map((ticket) => ticket.id)
            if (marked.length > 0) {
                deps.abort('cancelled', marked)
            }
        } catch (error) {
            console.error('Schedules: The runner poll failed:', error)
        } finally {
            busy = false
        }
    }
    const timer = setInterval(() => { void tick() }, deps.intervalMs ?? RUNNER_POLL_MS)
    return () => {
        stopped = true
        clearInterval(timer)
    }
}

export interface SaveObserverDeps {
    isParked: () => boolean
    isTreeReplaced: () => boolean
    isStopped: () => boolean
    setState: (state: 'parked' | 'blocked', reason: string) => void
    requestReload: (cause: 'idle' | 'retry') => void
    intervalMs?: number
}

/** Starts the save-loop observer; the returned function stops it. */
export function startSaveObserver(deps: SaveObserverDeps): () => void {
    let seen: 'ok' | 'parked' | 'tree-replaced' | 'stopped' = 'ok'
    const check = (): void => {
        const now = deps.isStopped() ? 'stopped' : deps.isTreeReplaced() ? 'tree-replaced' : deps.isParked() ? 'parked' : 'ok'
        if (now === seen) {
            return
        }
        seen = now
        if (now === 'stopped') {
            deps.setState('blocked', 'saving-stopped')
            deps.requestReload('retry')
        } else if (now === 'parked' || now === 'tree-replaced') {
            deps.setState('parked', now)
            deps.requestReload('idle')
        }
    }
    const timer = setInterval(check, deps.intervalMs ?? SAVE_OBSERVER_MS)
    return () => clearInterval(timer)
}
