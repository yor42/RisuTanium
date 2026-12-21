import { isPlaceholder, readFileContextMark, readOnlyReason, type Conversation, type ConversationRecord, type SavedConversation, type Turn } from './conversationModel'

/**
 * Which stored turns may become automatic-memory sources. An assistant turn at or after a stored file-context mark (the
 * boundary), any turn with an unknown mark, and any turn of a non-eligible conversation are never sources; user-authored
 * turns of an eligible conversation are (MC-12701 Ask B1). Workspace replies carry no mark today, so an unmarked workspace
 * reply is a source: the maintainer ruled workspace replies in (MC-14498 item 7), and the chats-out confirm names that file
 * text may travel. A source's `text` is the turn's `content` alone: no other field (error, steps, compaction summary,
 * extras) contributes to it.
 *
 * Whose memory a conversation may feed (its assistant, its place) is decided by the source rules in `memorySources`, not
 * here. Pure: no database, no cache and no import from `process/memory`. Every call classifies the turns it is given.
 */

/** Where a conversation lives: outside every workspace, in one workspace, or in a place this build cannot read. */
export type ConversationPlace = { kind: 'none' } | { kind: 'workspace', id: string } | { kind: 'unreadable' }

/** The place of a record, read leniently; it never writes and never throws. Only null and a non-empty string are readable. */
export function placeOf(record: ConversationRecord): ConversationPlace {
    const stored: unknown = record.workspaceId
    if (stored === null) {
        return { kind: 'none' }
    }
    return typeof stored === 'string' && stored !== '' ? { kind: 'workspace', id: stored } : { kind: 'unreadable' }
}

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
 * Only a conversation this build can read, in a place it can read, is eligible; everything else is excluded whole. Which
 * reader may use it (the owner match and the place rules) is decided by the caller.
 */
function isEligibleConversation(item: Conversation): boolean {
    return readOnlyReason(item) === null && placeOf(item.record).kind !== 'unreadable'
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
