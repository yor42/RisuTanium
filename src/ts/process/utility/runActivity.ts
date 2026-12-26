/**
 * The display-only activity of one Utility or Hybrid run: how many user waits and tool calls are open right now. A status
 * display reads the counts; nothing here changes what a run does.
 *
 * Invariants:
 * - Runtime only. The activity lives in a holder (the open conversation's state) and is never persisted.
 * - One owner. Only the owner that began the activity changes its counts or clears it, so a late end from an old run cannot
 *   touch a newer run's activity. Every end is idempotent and a count never goes below 0.
 * - Every count change reads and writes through `holder.activity` at that moment and keeps no reference to the assigned
 *   object: a holder that is a deep `$state` proxy serves reads from its own sources once it has been read, so a mutation of
 *   the raw object would be invisible.
 * - The handle's methods are closures with no `this`: they are passed unbound as hooks.
 * - A hook never changes the behaviour it observes. Counting failures are swallowed where they would reach the run.
 */
import type { RunKeepAlive } from './runKeepAlive'

export interface RunActivity {
    readonly owner: string
    /** Open user waits (an approval card, a cap question) of the run. */
    waiting: number
    /** Open tool calls of the run. */
    tools: number
    /** A tool round of the streamed reply is running and its next text has not come yet. */
    round?: boolean
}

export interface ActivityHolder {
    activity: RunActivity | null
}

export interface ActivityHandle {
    /** Opens a counted user wait; the returned function ends it and is idempotent. */
    wait(): () => void
    /** Opens a counted tool call; the returned function ends it and is idempotent. */
    toolCall(): () => void
    /** Sets the tool round flag of the streamed reply, only while this handle's owner still holds the activity. */
    round(on: boolean): void
    /** Clears the holder's activity, only while this handle's owner still holds it. */
    end(): void
}

type CountName = 'waiting' | 'tools'

/** Starts a fresh activity for `owner` in `holder`, replacing any earlier owner's. */
export function beginRunActivity(holder: ActivityHolder, owner: string): ActivityHandle {
    holder.activity = { owner, waiting: 0, tools: 0 }

    const open = (name: CountName): (() => void) => {
        const at = holder.activity
        if (at === null || at.owner !== owner) {
            return () => { }
        }
        at[name] += 1
        let ended = false
        return () => {
            if (ended) {
                return
            }
            ended = true
            const now = holder.activity
            if (now !== null && now.owner === owner && now[name] > 0) {
                now[name] -= 1
            }
        }
    }

    return {
        wait: () => open('waiting'),
        toolCall: () => open('tools'),
        round: (on) => {
            const now = holder.activity
            if (now !== null && now.owner === owner && (now.round === true) !== on) {
                now.round = on
            }
        },
        end: () => {
            if (holder.activity?.owner === owner) {
                holder.activity = null
            }
        },
    }
}

/** The line below a streaming reply: the model is waited for, or a tool is in use. */
export type ReplyLineKind = 'waiting' | 'tools'

/**
 * The line a reply shows, or null. Only a streaming turn has one. A reply without text waits, whatever the run does. Below
 * text the line needs the run's live activity, and there is none while a question waits for the person.
 */
export function replyLineOf(turn: { state?: string, content: string }, activity: RunActivity | null): ReplyLineKind | null {
    if (turn.state !== 'streaming') {
        return null
    }
    if (turn.content === '') {
        return 'waiting'
    }
    if (activity === null || activity.waiting > 0) {
        return null
    }
    if (activity.tools > 0) {
        return 'tools'
    }
    return activity.round === true ? 'waiting' : null
}

/**
 * The run's keep-alive with every `wait` also counted as a user wait of `handle`. `start`, `settled` and `finish` are
 * delegated unchanged. The keep-alive's own `wait` runs first and its own throws pass through; only the counting is
 * swallowed, so a failing display can never change a wait. The combined end is idempotent, ends the count first and always
 * ends the keep-alive's wait.
 */
export function countWaits(keepAlive: RunKeepAlive, handle: ActivityHandle): RunKeepAlive {
    return {
        start: () => keepAlive.start(),
        settled: () => keepAlive.settled(),
        finish: (outcome) => keepAlive.finish(outcome),
        wait: () => {
            const endKeepAlive = keepAlive.wait()
            let endCount: () => void = () => { }
            try {
                endCount = handle.wait()
            }
            catch {
                // Uncounted: the wait itself is unaffected.
            }
            let ended = false
            return () => {
                if (ended) {
                    return
                }
                ended = true
                try {
                    endCount()
                }
                catch {
                    // The count is display only.
                }
                finally {
                    endKeepAlive()
                }
            }
        },
    }
}
