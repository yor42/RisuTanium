import { DBState } from '../../../ts/stores.svelte'
import { findAssistant } from '../../../ts/process/utility/assistants/assistantModel'
import {
    MAX_NOTE_CODE_POINTS, MAX_NOTES, codePointLength, entryCarriesAssistant, readMemory,
    type LegacyChoiceValue, type MemoryNoteView, type MemorySuppressionView,
} from '../../../ts/process/utility/assistants/memoryModel'
import type { CapKind } from './memoryRefusalKey'

/**
 * A read-only view of the memory of one assistant, for the screens. Nothing here writes. The profile-wide figures (the
 * readable note count, the answer, the recall count) are shared by all assistants and come from the same container.
 */

export type ContainerState = 'absent' | 'inert' | 'usable'
export type AnswerState = 'absent' | 'readable' | 'unreadable'
export type NoteFilter = 'all' | 'active' | 'off'

/** Rows shown at first and added by each Show more. */
export const NOTES_PAGE = 50

export interface AssistantMemoryView {
    assistantId: string
    /** The assistant is a readable record and its flag is on. */
    on: boolean
    container: ContainerState
    answer: AnswerState
    /** The stored answer when it is readable, else null. */
    choice: LegacyChoiceValue | null
    /** The readable notes of this assistant, in stored order. */
    notes: MemoryNoteView[]
    /** The readable suppressions of this assistant. */
    suppressions: MemorySuppressionView[]
    /** Entries that carry this assistant's id at the top level but cannot be read by this build. */
    unreadableNotes: number
    unreadableSuppressions: number
    /** Readable notes of every assistant: the count the shared note cap is measured against. */
    profileNotes: number
}

function viewOf(assistantId: string): AssistantMemoryView {
    const found = findAssistant(assistantId)
    const state = readMemory(DBState.db.utilityMemory)
    const base = { assistantId, on: found !== undefined && found.memory, notes: [], suppressions: [], unreadableNotes: 0, unreadableSuppressions: 0, profileNotes: 0 }
    if (state.kind !== 'usable') {
        return { ...base, container: state.kind, answer: 'absent', choice: null }
    }
    return {
        ...base,
        container: 'usable',
        answer: state.choice.state,
        choice: state.choice.state === 'readable' ? state.choice.choice : null,
        notes: state.notes.filter((note) => note.readable && note.assistantId === assistantId),
        suppressions: state.suppressions.filter((entry) => entry.readable && entryCarriesAssistant(entry.record, assistantId)),
        unreadableNotes: state.notes.filter((note) => !note.readable && entryCarriesAssistant(note.raw, assistantId)).length,
        unreadableSuppressions: state.suppressions.filter((entry) => !entry.readable && entryCarriesAssistant(entry.raw, assistantId)).length,
        profileNotes: state.notes.filter((note) => note.readable).length,
    }
}

/** The view of `assistantId` from the live container. */
export function readView(assistantId: string): AssistantMemoryView {
    return viewOf(assistantId)
}

/**
 * Which limit a refused note write hit, in the writers' order: the text length, then the shared note count (an add only),
 * then the container size. `text` is the new text; without it the length is not checked.
 */
export function capHit(view: AssistantMemoryView, op: 'add' | 'edit', text?: string): CapKind {
    if (text !== undefined && codePointLength(text) > MAX_NOTE_CODE_POINTS) {
        return 'length'
    }
    if (op === 'add' && view.profileNotes >= MAX_NOTES) {
        return 'notes'
    }
    return 'size'
}

/** The notes whose text contains `query` (case-insensitive, trimmed) and that match the filter. */
export function filterNotes(view: AssistantMemoryView, query: string, filter: NoteFilter): MemoryNoteView[] {
    const needle = query.trim().toLowerCase()
    return view.notes.filter((note) => {
        if (filter === 'active' && note.disabled) {
            return false
        }
        if (filter === 'off' && !note.disabled) {
            return false
        }
        return needle === '' || (note.record?.text.toLowerCase().includes(needle) ?? false)
    })
}

/** The first `shown` rows. The caller resets `shown` to `NOTES_PAGE` when the query or the filter changes. */
export function pageOf<Row>(rows: readonly Row[], shown: number): Row[] {
    return rows.slice(0, Math.max(0, shown))
}

export function nextPageCount(shown: number): number {
    return shown + NOTES_PAGE
}
