import type { SendResult } from '../utilityConversation.svelte'
import type { RunListEntry } from './runCommands'
import { isDoneByYou, isRunNowOutcome } from './scheduleLedger'

/**
 * What Run now is offered for, and the typed answers of the command. The eligibility is pure: it reads one listed run and answers
 * whether its newest ledger entry is a slot an ordinary send can honour (`missed`, or `skipped` with a reason of
 * `RUN_NOW_SKIP_REASONS`). Only the newest entry is looked at, so an earlier unshown outcome (`prior`) is never offered, and a
 * `failed` run is not offered because its user turn already exists. The only value import is the ledger rules, so this module
 * stays out of the runner's graph; the types it names are erased.
 */

/** The run, the slot and the outcome a Run now acts on; the command guards that all of it still holds before it sends. */
export type RunNowTarget = {
    id: string
    conversationId: string
    text: string
    slot: string
    slotAt: number
    state: 'missed' | 'skipped'
    reason: string | null
}

/** Why a listed run is not offered Run now, in the order the checks run. */
export type RunNowIneligible = 'unreadable' | 'conversation-gone' | 'no-entry' | 'already-done' | 'not-offered'
export type RunNowEligibility = { ok: true, target: RunNowTarget } | { ok: false, reason: RunNowIneligible }

/** Why the command stopped before it sent anything. */
export type RunNowRefusal =
    | 'absent' | 'not-ready' | 'pending' | 'state-unreadable' | 'sealed' | 'store-refused' | 'unsupported' | 'resolved' | 'already-done' | 'changed'

/**
 * The command's answer. `not-sent`: the send did not store the message (`send` is its refusal, a `sent` result with `saved: false`
 * that stored no turn, or null when the conversation did not open or the send threw); nothing was recorded and the run is still
 * offered. `not-recorded`: the message was stored but the slot could not be marked done; `code` is the port's refusal, and
 * `resolved` means the slot was settled elsewhere while the reply ran, so it is not offered either.
 */
export type RunNowResult =
    | { ok: true, already: boolean }
    | { ok: false, sent: false, reason: RunNowRefusal }
    | { ok: false, sent: false, reason: 'not-sent', send: SendResult | null }
    | { ok: false, sent: true, reason: 'not-recorded', code: string }

export function runNowEligibility(entry: RunListEntry): RunNowEligibility {
    const { fields, last } = entry
    if (fields === null || entry.view.status === 'inert') {
        return { ok: false, reason: 'unreadable' }
    }
    if (entry.conversationGone) {
        return { ok: false, reason: 'conversation-gone' }
    }
    if (last === null) {
        return { ok: false, reason: 'no-entry' }
    }
    if (isDoneByYou(last)) {
        return { ok: false, reason: 'already-done' }
    }
    if ((last.state !== 'missed' && last.state !== 'skipped') || !isRunNowOutcome(last.state, last.reason)) {
        return { ok: false, reason: 'not-offered' }
    }
    return {
        ok: true,
        target: {
            id: fields.id, conversationId: fields.conversationId, text: fields.text, slot: last.slot, slotAt: last.slotAt,
            state: last.state, reason: last.reason ?? null,
        },
    }
}
