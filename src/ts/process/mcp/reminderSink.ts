import type { ToolLoopState } from '../request/toolLoop'
import { REMINDER_CARDS_PER_RUN, type ReminderCard } from '../utility/conversations/reminderCards'

/**
 * Where a run's reminder tool hands its proposals. The run owner registers one sink per tool loop, for the run's own saved
 * conversation, so a call can never name a conversation; a loop without a sink cannot propose.
 *
 * The sink only allocates a fresh `reminderId` and collects the run's pending proposals. It has no outcome, confirm or
 * dismiss function: only the person's tap on a card moves it out of pending, through a path that does not pass here.
 */
export interface ReminderProposal {
    text: string
    date: string
    h: number
    m: number
    zone: string
}

export type ReminderProposeResult = { ok: true, reminderId: string, n: number } | { ok: false, reason: 'limit' }

export interface ReminderSink {
    propose(proposal: ReminderProposal): ReminderProposeResult
    /** The run's proposals so far, every one `pending`. */
    cards(): ReminderCard[]
}

/** A sink that allocates ids with `allocateId` and holds at most `REMINDER_CARDS_PER_RUN` proposals. */
export function createReminderSink(allocateId: () => string): ReminderSink {
    const held: ReminderCard[] = []
    return {
        propose(proposal) {
            if (held.length >= REMINDER_CARDS_PER_RUN) {
                return { ok: false, reason: 'limit' }
            }
            const reminderId = allocateId()
            const n = held.length + 1
            held.push({ n, reminderId, text: proposal.text, date: proposal.date, h: proposal.h, m: proposal.m, zone: proposal.zone, state: 'pending' })
            return { ok: true, reminderId, n }
        },
        cards() {
            return held.map((card) => ({ ...card }))
        },
    }
}

const sinks = new WeakMap<ToolLoopState, ReminderSink>()

export function registerReminderSink(loop: ToolLoopState, sink: ReminderSink): void {
    sinks.set(loop, sink)
}

export function reminderSinkOf(loop: ToolLoopState | undefined): ReminderSink | undefined {
    return loop === undefined ? undefined : sinks.get(loop)
}
