import { DBState } from '../../../stores.svelte'
import type { RemindCanNotify } from '../schedules/remindDue'
import { readSchedules, type ScheduleView } from '../schedules/scheduleList'
import { getSavedConversation } from './conversationStore'
import { readReminderCards, type ReminderCard } from './reminderCards'
import { reminderNoteLines } from './reminderCardView'

/**
 * The outcome note of reminder cards (request only): what the model is told about the cards it proposed. It is derived at
 * each request from the stored turn and the reminder list, never stored, never shown and never part of a summary request.
 */

/** The most lines one turn's note holds, and the most the note of compacted turns adds after the summary. */
export const COMPACTED_NOTE_MAX_LINES = 3

export interface ReminderNoteSources {
    conversationId: string
    /** The ids of the turns before this send, in order. */
    priorIds: readonly string[]
    /** In-memory cards of a turn whose settle was refused, by turn id. */
    memoryCards: ReadonlyMap<string, readonly ReminderCard[]>
    /** The id of the last turn the summary covers, or null. */
    through: string | null
    /** What this page can notify now; injected so this module never reaches the platform probes at load. */
    canNotify: () => RemindCanNotify
    now?: number
    zone?: string
    views?: readonly ScheduleView[]
}

export interface ReminderNotes {
    /** The note of each turn after the compaction point, by turn id; a turn without a note has no entry. */
    byTurn: Map<string, string>
    /** At most three lines for cards on turns the summary covers; empty when there are none. */
    afterSummary: string
}

function liveViews(): readonly ScheduleView[] {
    const state = readSchedules(DBState.db.utilitySchedules)
    return state.kind === 'list' ? state.items : []
}

/**
 * The notes of one request. Cards are read from the stored turn found by id; shown copies carry none. A turn that was never
 * stored (its settle was refused) uses the in-memory cards. A member this build cannot read gives no note.
 */
export function reminderNotes(sources: ReminderNoteSources): ReminderNotes {
    const notes: ReminderNotes = { byTurn: new Map(), afterSummary: '' }
    const stored = getSavedConversation(sources.conversationId)?.turns
    const coveredTo = sources.through === null ? -1 : sources.priorIds.indexOf(sources.through)
    const withCards: Array<{ id: string, index: number, cards: readonly ReminderCard[] }> = []
    sources.priorIds.forEach((id, index) => {
        const turn = stored?.find((candidate) => candidate.id === id && candidate.role === 'assistant')
        let cards: readonly ReminderCard[] = []
        if (turn !== undefined) {
            const read = readReminderCards(turn)
            cards = read.kind === 'cards' ? read.cards : []
        }
        else if (stored === undefined || !stored.some((candidate) => candidate.id === id)) {
            cards = sources.memoryCards.get(id) ?? []
        }
        if (cards.length > 0) {
            withCards.push({ id, index, cards })
        }
    })
    if (withCards.length === 0) {
        return notes
    }
    const views = sources.views ?? liveViews()
    const now = sources.now ?? Date.now()
    const zone = sources.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
    const can = sources.canNotify()
    const compacted: string[] = []
    for (const { id, index, cards } of withCards) {
        const lines = reminderNoteLines(cards.slice(0, COMPACTED_NOTE_MAX_LINES), views, now, zone, can)
        if (index <= coveredTo) {
            compacted.push(...lines)
        }
        else {
            notes.byTurn.set(id, lines.join('\n'))
        }
    }
    notes.afterSummary = compacted.slice(-COMPACTED_NOTE_MAX_LINES).join('\n')
    return notes
}
