import type { UtilityConversationState } from '../utilityConversation.svelte'
import type { ASSISTANT_STATUS_NAMES } from './assistantModel'

export type AssistantStatusName = (typeof ASSISTANT_STATUS_NAMES)[number]

/**
 * The status a Hybrid face shows for the open conversation, from runtime state only. First match wins:
 * a counted wait, a counted tool call, any live run or preparation (a send, Compact now or an automatic compaction),
 * then the last turn's outcome. The counts only apply while a run or a preparation is live, so a count left over after the
 * run read as stale never shows. `done` stays until the next send or New.
 */
export function assistantRunStatus(s: Pick<UtilityConversationState, 'runId' | 'preparing' | 'turns' | 'activity'>): AssistantStatusName {
    const live = s.runId !== null || s.preparing
    const activity = s.activity
    if (live && activity !== null && activity.waiting > 0) {
        return 'waiting-approval'
    }
    if (live && activity !== null && activity.tools > 0) {
        return 'working'
    }
    if (live) {
        return 'thinking'
    }
    const last = s.turns[s.turns.length - 1]
    if (last !== undefined && last.role === 'assistant') {
        if (last.state === 'failed') {
            return 'error'
        }
        if (last.state === 'done') {
            return 'done'
        }
    }
    return 'idle'
}
