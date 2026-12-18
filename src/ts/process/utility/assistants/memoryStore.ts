import { v4 as uuidv4 } from 'uuid'
import { DBState } from '../../../stores.svelte'
import { findAssistant, isAssistantDeleting } from './assistantModel'
import {
    MAX_CONTAINER_BYTES, MAX_NOTE_CODE_POINTS, MAX_NOTES, MAX_SUPPRESSIONS, codePointLength, containerBytes, entryCarriesAssistant,
    readMemory, type LegacyChoiceValue, type MemoryAuthor, type MemoryNoteRecord, type MemoryNoteView, type MemorySuppressionRecord,
    type MemoryState, type UtilityMemoryContainer,
} from './memoryModel'

/**
 * The writer of the assistant memory: every change to `DBState.db.utilityMemory` goes through here.
 *
 * Each write builds a new container from the live one and assigns it whole, with no `await` between reading and assigning,
 * so the page's change tracking sees one replacement. A write spreads the live container and the live entry, so a key this
 * build does not know survives it, and every entry it does not touch (an unreadable one included) is copied through as
 * stored. An `inert` container (a newer `v`, a value that is not a plain object, a non-array `notes` or `suppressed`) is
 * never rewritten. `recallCount` is never written.
 *
 * A write that adds or grows data checks the caps and is refused with `limit` when it would pass one; nothing is evicted.
 * A write that shrinks data (a delete, a disable, a clear, an unsuppress, the removal of an assistant's memory) never checks
 * a cap, so a container that is already over a cap (a later build's data, a restore) can always shrink. A refused write
 * changes nothing. A writer that names an assistant refuses an id whose deletion has begun or that is not a readable
 * assistant; `removeAssistantMemory`, called only by the delete step while the id is marked deleting, and `setLegacyChoice`,
 * which has no assistant, are exempt.
 */

export type MemoryRefusal = 'container' | 'absent' | 'limit' | 'deleting' | 'unreadable'
export type MemoryWrite = { ok: true } | { ok: false, reason: MemoryRefusal }
export type MemoryNoteWrite = { ok: true, id: string } | { ok: false, reason: MemoryRefusal }

type UsableState = Extract<MemoryState, { kind: 'usable' }>

function assign(next: Record<string, unknown>): void {
    DBState.db.utilityMemory = next as UtilityMemoryContainer
}

/** Why work under `assistantId` is refused right now, or null. */
export function assistantRefusal(assistantId: string): MemoryRefusal | null {
    if (isAssistantDeleting(assistantId)) {
        return 'deleting'
    }
    return findAssistant(assistantId) === undefined ? 'absent' : null
}

/** The live container to edit entries of: refused when it is inert or absent. */
function editable(): UsableState | MemoryRefusal {
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind === 'inert') {
        return 'container'
    }
    return state.kind === 'absent' ? 'absent' : state
}

/** The note `noteId` of `assistantId`, or why there is none (an entry that carries the id but cannot be read is `unreadable`). */
function findNote(state: UsableState, assistantId: string, noteId: string): MemoryNoteView | MemoryRefusal {
    const view = state.notes.find((candidate) => candidate.readable && candidate.id === noteId)
    if (view !== undefined) {
        return view.assistantId === assistantId ? view : 'absent'
    }
    const carries = state.rawNotes.some((entry) => typeof entry === 'object' && entry !== null && (entry as { id?: unknown }).id === noteId)
    return carries ? 'unreadable' : 'absent'
}

function replaceAt(list: readonly unknown[], at: number, next: unknown): unknown[] {
    return [...list.slice(0, at), next, ...list.slice(at + 1)]
}

/** Adds a private note of `assistantId`. The author defaults to the user; the id is new and final. */
export function createNote(assistantId: string, text: string, author: MemoryAuthor = { kind: 'user' }, now: number = Date.now()): MemoryNoteWrite {
    const refusal = assistantRefusal(assistantId)
    if (refusal !== null) {
        return { ok: false, reason: refusal }
    }
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind === 'inert') {
        return { ok: false, reason: 'container' }
    }
    const usable = state.kind === 'usable' ? state : null
    if (codePointLength(text) > MAX_NOTE_CODE_POINTS || (usable?.notes.filter((note) => note.readable).length ?? 0) >= MAX_NOTES) {
        return { ok: false, reason: 'limit' }
    }
    const record: MemoryNoteRecord = {
        v: 1, id: uuidv4(), assistantId, audience: 'private', author, text, createdAt: now, updatedAt: now,
    }
    const next: Record<string, unknown> = { ...(usable?.raw ?? { v: 1 }), notes: [...(usable?.rawNotes ?? []), record] }
    if (containerBytes(next) > MAX_CONTAINER_BYTES) {
        return { ok: false, reason: 'limit' }
    }
    assign(next)
    return { ok: true, id: record.id }
}

/** Replaces the text of a note; the author stays and `edited` records who changed it and when. Only a longer text checks the caps. */
export function editNote(assistantId: string, noteId: string, text: string, by: MemoryAuthor = { kind: 'user' }, now: number = Date.now()): MemoryWrite {
    const refusal = assistantRefusal(assistantId)
    if (refusal !== null) {
        return { ok: false, reason: refusal }
    }
    const state = editable()
    if (typeof state === 'string') {
        return { ok: false, reason: state }
    }
    const found = findNote(state, assistantId, noteId)
    if (typeof found === 'string') {
        return { ok: false, reason: found }
    }
    const record = found.record as MemoryNoteRecord
    const grows = codePointLength(text) > codePointLength(record.text)
    if (grows && codePointLength(text) > MAX_NOTE_CODE_POINTS) {
        return { ok: false, reason: 'limit' }
    }
    const nextRecord: MemoryNoteRecord = { ...record, text, updatedAt: now, edited: { by, at: now } }
    const next: Record<string, unknown> = { ...state.raw, notes: replaceAt(state.rawNotes, found.index, nextRecord) }
    if (grows && containerBytes(next) > MAX_CONTAINER_BYTES) {
        return { ok: false, reason: 'limit' }
    }
    assign(next)
    return { ok: true }
}

/** Removes one note. Never checks a cap. */
export function deleteNote(assistantId: string, noteId: string): MemoryWrite {
    const refusal = assistantRefusal(assistantId)
    if (refusal !== null) {
        return { ok: false, reason: refusal }
    }
    const state = editable()
    if (typeof state === 'string') {
        return { ok: false, reason: state }
    }
    const found = findNote(state, assistantId, noteId)
    if (typeof found === 'string') {
        return { ok: false, reason: found }
    }
    assign({ ...state.raw, notes: state.rawNotes.filter((_, index) => index !== found.index) })
    return { ok: true }
}

/** Turns a note off for recall or back on; the key is removed, not set to false. Never checks a cap. */
export function setNoteDisabled(assistantId: string, noteId: string, disabled: boolean): MemoryWrite {
    const refusal = assistantRefusal(assistantId)
    if (refusal !== null) {
        return { ok: false, reason: refusal }
    }
    const state = editable()
    if (typeof state === 'string') {
        return { ok: false, reason: state }
    }
    const found = findNote(state, assistantId, noteId)
    if (typeof found === 'string') {
        return { ok: false, reason: found }
    }
    if (found.disabled === disabled) {
        return { ok: true }
    }
    const nextRecord: Record<string, unknown> = { ...(found.record as MemoryNoteRecord) }
    if (disabled) {
        nextRecord.disabled = true
    }
    else {
        delete nextRecord.disabled
    }
    assign({ ...state.raw, notes: replaceAt(state.rawNotes, found.index, nextRecord) })
    return { ok: true }
}

/** Removes every readable note of the assistant; unreadable entries stay. Never checks a cap. */
export function clearAssistantNotes(assistantId: string): MemoryWrite {
    const refusal = assistantRefusal(assistantId)
    if (refusal !== null) {
        return { ok: false, reason: refusal }
    }
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind === 'inert') {
        return { ok: false, reason: 'container' }
    }
    if (state.kind === 'absent' || !state.notes.some((note) => note.readable && note.assistantId === assistantId)) {
        return { ok: true }
    }
    const drop = new Set(state.notes.filter((note) => note.readable && note.assistantId === assistantId).map((note) => note.index))
    assign({ ...state.raw, notes: state.rawNotes.filter((_, index) => !drop.has(index)) })
    return { ok: true }
}

/** Tells the memory of `assistantId` to forget a source (a turn of a conversation); matched on the conversation and the raw hash. */
export function suppressSource(
    assistantId: string, source: { conversationId: string, rawHash: string, turnId?: string }, now: number = Date.now(),
): MemoryWrite {
    const refusal = assistantRefusal(assistantId)
    if (refusal !== null) {
        return { ok: false, reason: refusal }
    }
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind === 'inert') {
        return { ok: false, reason: 'container' }
    }
    const usable = state.kind === 'usable' ? state : null
    const held = usable?.suppressions.filter((view) => view.readable) ?? []
    if (held.some((view) => matchesSource(view.record as MemorySuppressionRecord, assistantId, source.conversationId, source.rawHash))) {
        return { ok: true }
    }
    if (held.length >= MAX_SUPPRESSIONS) {
        return { ok: false, reason: 'limit' }
    }
    const record: MemorySuppressionRecord = { v: 1, assistantId, conversationId: source.conversationId, rawHash: source.rawHash, at: now }
    if (source.turnId !== undefined) {
        record.turnId = source.turnId
    }
    const next: Record<string, unknown> = { ...(usable?.raw ?? { v: 1 }), suppressed: [...(usable?.rawSuppressed ?? []), record] }
    if (containerBytes(next) > MAX_CONTAINER_BYTES) {
        return { ok: false, reason: 'limit' }
    }
    assign(next)
    return { ok: true }
}

function matchesSource(record: MemorySuppressionRecord, assistantId: string, conversationId: string, rawHash: string): boolean {
    return record.assistantId === assistantId && record.conversationId === conversationId && record.rawHash === rawHash
}

/** Lifts a suppression. Never checks a cap. */
export function unsuppressSource(assistantId: string, conversationId: string, rawHash: string): MemoryWrite {
    const refusal = assistantRefusal(assistantId)
    if (refusal !== null) {
        return { ok: false, reason: refusal }
    }
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind === 'inert') {
        return { ok: false, reason: 'container' }
    }
    if (state.kind === 'absent') {
        return { ok: true }
    }
    const drop = new Set(
        state.suppressions
            .filter((view) => view.readable && matchesSource(view.record as MemorySuppressionRecord, assistantId, conversationId, rawHash))
            .map((view) => view.index),
    )
    if (drop.size > 0) {
        assign({ ...state.raw, suppressed: state.rawSuppressed.filter((_, index) => !drop.has(index)) })
    }
    return { ok: true }
}

/**
 * Stores the profile-wide answer about chats without the marker-era key. An unreadable stored choice and an inert container
 * are never overwritten; a readable choice is replaced (its unknown keys stay). Only a first choice checks the cap.
 */
export function setLegacyChoice(choice: LegacyChoiceValue, now: number = Date.now()): MemoryWrite {
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind === 'inert') {
        return { ok: false, reason: 'container' }
    }
    const usable = state.kind === 'usable' ? state : null
    if (usable?.choice.state === 'unreadable') {
        return { ok: false, reason: 'unreadable' }
    }
    const previous = usable?.choice.state === 'readable' ? usable.choice.record : null
    const next: Record<string, unknown> = { ...(usable?.raw ?? { v: 1 }), legacyChats: { ...previous, v: 1, choice, at: now } }
    if (previous === null && containerBytes(next) > MAX_CONTAINER_BYTES) {
        return { ok: false, reason: 'limit' }
    }
    assign(next)
    return { ok: true }
}

/**
 * Drops the readable notes and suppressions of exactly this assistant and the unreadable ones whose top-level `assistantId` is
 * exactly this id; every other entry and the profile-wide choice stay. Used by the delete step only, while the id is marked
 * deleting, so it does not ask whether the assistant accepts work. An inert container is refused with `container` and left
 * untouched. Never checks a cap.
 */
export function removeAssistantMemory(assistantId: string): MemoryWrite {
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind === 'inert') {
        return { ok: false, reason: 'container' }
    }
    if (state.kind === 'absent') {
        return { ok: true }
    }
    const notes = state.rawNotes.filter((entry) => !entryCarriesAssistant(entry, assistantId))
    const suppressed = state.rawSuppressed.filter((entry) => !entryCarriesAssistant(entry, assistantId))
    if (notes.length !== state.rawNotes.length || suppressed.length !== state.rawSuppressed.length) {
        const next: Record<string, unknown> = { ...state.raw }
        if (state.raw.notes !== undefined) {
            next.notes = notes
        }
        if (state.raw.suppressed !== undefined) {
            next.suppressed = suppressed
        }
        assign(next)
    }
    return { ok: true }
}
