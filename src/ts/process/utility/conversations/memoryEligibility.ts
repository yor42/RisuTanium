import { isPlaceholder, readAssistantBinding, readFileContextMark, readOnlyReason, type Conversation, type SavedConversation, type Turn } from './conversationModel'

/**
 * Which stored turns may become automatic-memory sources. File text never becomes a retrieval source: an assistant turn
 * at or after the boundary, any turn with an unknown mark, and any turn of a non-eligible conversation are never sources;
 * user-authored turns of an eligible conversation are; and a source's `text` is the turn's `content` alone: no other field
 * (error, steps, compaction summary, extras) contributes to it.
 *
 * Pure: no database, no cache and no import from `process/memory`. Every call classifies the turns it is given.
 */

export type TurnClass = 'excluded' | 'unknown-mark' | 'user' | 'pre-assistant' | 'interrupted' | 'post-assistant'

export interface SourceTurn {
    conversationId: string
    index: number
    turnId: string
    role: 'user' | 'assistant'
    text: string
}

/** The index of the first turn, of either role, whose file-context key is present (any value), or null. No lookback. */
export function fileContextBoundary(turns: readonly Turn[]): number | null {
    const found = turns.findIndex(turn => readFileContextMark(turn) !== 'absent')
    return found < 0 ? null : found
}

/**
 * Only a workspace-free conversation this build can read is eligible, and only when it is Hybrid or bound to an assistant
 * (a Utility conversation needs the binding, which memory reads by id); everything else is excluded whole. An unreadable
 * binding is not a binding.
 */
function isEligibleConversation(item: Conversation): boolean {
    return readOnlyReason(item) === null
        && item.record.workspaceId === null
        && (item.record.mode === 'hybrid' || readAssistantBinding(item.record).kind === 'bound')
}

/** One class per stored turn, in order. */
export function classifyTurns(item: SavedConversation): TurnClass[] {
    if (isPlaceholder(item)) {
        return []
    }
    if (!isEligibleConversation(item)) {
        return item.turns.map((): TurnClass => 'excluded')
    }
    const boundary = fileContextBoundary(item.turns)
    return item.turns.map((turn, index): TurnClass => {
        if (readFileContextMark(turn) === 'unknown') {
            return 'unknown-mark'
        }
        if (turn.role === 'user') {
            return 'user'
        }
        if (boundary !== null && index >= boundary) {
            return 'post-assistant'
        }
        return turn.state === 'stopped' || turn.state === 'failed' ? 'interrupted' : 'pre-assistant'
    })
}

/** The `user` and `pre-assistant` turns of an eligible conversation, in order, with `text` set to the turn's `content` alone. */
export function retrievalSources(item: SavedConversation): SourceTurn[] {
    if (isPlaceholder(item)) {
        return []
    }
    const classes = classifyTurns(item)
    const sources: SourceTurn[] = []
    item.turns.forEach((turn, index) => {
        if (classes[index] === 'user' || classes[index] === 'pre-assistant') {
            sources.push({ conversationId: item.id, index, turnId: turn.id, role: turn.role as 'user' | 'assistant', text: turn.content })
        }
    })
    return sources
}
