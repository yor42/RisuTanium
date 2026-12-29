import { randomUuid } from '../../../util/randomUuid'
import {
    pauseAgain, pauseClaim, pauseContinue, pauseCreate, pauseFinish, pauseList, pauseRead, scheduleContinueCapable, schedulePauseCapable,
    type RunnerAnswer,
} from './nodeRunnerTransport'
import type { PauseCards, PauseCreateBody, PauseEntry } from './pausedCall'
import { chargeScheduleDay, type DayChargeResult } from './scheduleClaimPort'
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
    /**
     * Ends one waiting call with its landing record, and the reply when it has one. `cards` are the suggestions of the whole
     * run when they are more than the entry holds. Rejects on a transport failure.
     */
    finish: (key: string, claim: string | null, header: string, body64?: string, cards?: PauseCards) => Promise<RunnerAnswer>
    /** Whether the server lets a run go on after an answer; false means an answered call ends without a reply. */
    goesOn: boolean
    /** Says that the approved change is made and the run goes on. Rejects on a transport failure. */
    proceed: (key: string, claim: string) => Promise<RunnerAnswer>
    /** Stores the next question of a run that went on. Rejects on a transport failure. */
    again: (key: string, claim: string, hours: number, pause: PauseEntry) => Promise<RunnerAnswer>
    /** Adds a continuation's tokens to the day (`chargeScheduleDay`). Never rejects. */
    chargeDay: (ticket: { id: string, slot: string, slotAt: number }, tokens: number, last: boolean, now: () => number) => Promise<DayChargeResult>
    /** Registers a resume as going on; `abort` is what stops it. */
    hold: (ticket: { id: string, slot: string, slotAt: number }, abort: (cause: ScheduleAbortCause) => void) => void
    /** Ends a hold. It starts no pass and settles nothing. */
    release: (ticket: { id: string, slot: string, slotAt: number }) => void
}

/** Stores a call. One the server refuses with its cards is asked again without them: the question matters more. */
async function orWithoutCards(pause: PauseEntry, send: (pause: PauseEntry) => Promise<RunnerAnswer>): Promise<RunnerAnswer> {
    const answer = await send(pause)
    if (pause.cards === undefined || (answer.status !== 400 && answer.status !== 413)) {
        return answer
    }
    const { cards, ...bare } = pause
    return await send(bare)
}

/** The hold of a resume, over the claim registry and the page's ticket map. Every host that holds a call uses it. */
export function createPauseHold(tickets: Map<string, ScheduleClaimTicket>, owner: ScheduleOwner): Pick<NodePauseSeams, 'hold' | 'release'> {
    return {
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

/**
 * The calls over the server's routes, or null when the server holds no waiting calls (or could not say). `tickets` is the map
 * the page's ticket probe reads, so a hold keeps the page's reload back.
 */
export async function createNodePauseSeams(tickets: Map<string, ScheduleClaimTicket>): Promise<NodePauseSeams | null> {
    if (!await schedulePauseCapable()) {
        return null
    }
    const goesOn = await scheduleContinueCapable()
    const owner: ScheduleOwner = { host: 'node-runner', incarnation: randomUuid(), instance: randomUuid() }
    return {
        create: (body) => orWithoutCards(body.pause, (pause) => pauseCreate({ ...body, pause })),
        list: pauseList,
        read: pauseRead,
        claim: pauseClaim,
        finish: pauseFinish,
        goesOn,
        proceed: pauseContinue,
        again: (key, claim, hours, pause) => orWithoutCards(pause, (sent) => pauseAgain(key, claim, hours, sent)),
        chargeDay: chargeScheduleDay,
        ...createPauseHold(tickets, owner),
    }
}
