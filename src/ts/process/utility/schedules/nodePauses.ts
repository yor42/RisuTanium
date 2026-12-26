import { randomUuid } from '../../../util/randomUuid'
import { pauseClaim, pauseCreate, pauseFinish, pauseList, pauseRead, schedulePauseCapable, type RunnerAnswer } from './nodeRunnerTransport'
import type { PauseCreateBody } from './pausedCall'
import { dropGranted, leaveInFlight, recordGrant, ticketKey, type ScheduleClaimTicket } from './scheduleClaimRegistry'
import type { ScheduleAbortCause, ScheduleOwner } from './scheduleLedger'

/**
 * The server side of a paused run, as the Node runner page reaches it, and the hold of a resume. It is the `pauses` member of
 * the runner's seams: a runner without it runs an entry that says `pause` as `deny`.
 *
 * A held resume is a ticket like a run's: the page keeps its reloads back and the 2 s poll can stop it. It has no ledger entry,
 * so it is registered and released here and never settled.
 */

export interface NodePauseSeams {
    /** Stores one waiting call. Rejects on a transport failure. */
    create: (body: PauseCreateBody) => Promise<RunnerAnswer>
    /** Lists the waiting calls. Rejects on a transport failure. */
    list: () => Promise<RunnerAnswer>
    /** Reads one waiting call in full. Rejects on a transport failure. */
    read: (key: string) => Promise<RunnerAnswer>
    /** Claims one answered waiting call. Rejects on a transport failure. */
    claim: (key: string, claim: string) => Promise<RunnerAnswer>
    /** Ends one waiting call with its landing record. Rejects on a transport failure. */
    finish: (key: string, claim: string | null, header: string) => Promise<RunnerAnswer>
    /** Registers a resume as going on; `abort` is what stops it. */
    hold: (ticket: { id: string, slot: string, slotAt: number }, abort: (cause: ScheduleAbortCause) => void) => void
    /** Ends a hold. It starts no pass and settles nothing. */
    release: (ticket: { id: string, slot: string, slotAt: number }) => void
}

/**
 * The calls over the server's routes, or null when the server holds no waiting calls (or could not say). `tickets` is the map
 * the page's ticket probe reads, so a hold keeps the page's reload back.
 */
export async function createNodePauseSeams(tickets: Map<string, ScheduleClaimTicket>): Promise<NodePauseSeams | null> {
    if (!await schedulePauseCapable()) {
        return null
    }
    const owner: ScheduleOwner = { host: 'node-runner', incarnation: randomUuid(), instance: randomUuid() }
    return {
        create: pauseCreate,
        list: pauseList,
        read: pauseRead,
        claim: pauseClaim,
        finish: pauseFinish,
        hold(ticket, abort) {
            const held: ScheduleClaimTicket = { id: ticket.id, slot: ticket.slot, slotAt: ticket.slotAt, owner }
            recordGrant(held, true, (cause) => abort(cause))
            tickets.set(ticketKey(held), held)
        },
        release(ticket) {
            const key = ticketKey(ticket)
            dropGranted(key)
            leaveInFlight(key)
            tickets.delete(key)
        },
    }
}
