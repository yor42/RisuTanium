import { v4 as uuidv4 } from 'uuid'
import { DBState } from '../../../stores.svelte'
import { findAssistant, isAssistantDeleting } from './assistantModel'
import {
    MAX_CONTAINER_BYTES, MAX_NOTE_CODE_POINTS, MAX_NOTES, MAX_RECALL_COUNT, MAX_SUPPRESSIONS, MIN_RECALL_COUNT, codePointLength, containerBytes, entryCarriesAssistant,
    isRecallSize, readMemory, type LegacyChoiceValue, type MemoryAuthor, type MemoryLeftOutRecord, type MemoryNoteRecord, type MemoryNoteView,
    type MemorySuppressionRecord, type MemoryState, type RecallSize, type UtilityMemoryContainer,
} from './memoryModel'

/**
 * The writer of the assistant memory: every change to `DBState.db.utilityMemory` goes through here.
 *
 * Each write builds a new container from the live one and assigns it whole, with no `await` between reading and assigning,
 * so the page's change tracking sees one replacement. A write spreads the live container and the live entry, so a key this
 * build does not know survives it, and every entry it does not touch (an unreadable one included) is copied through as
 * stored. An `inert` container (a newer `v`, a value that is not a plain object, a non-array `notes` or `suppressed`) is
 * never rewritten. `setRecallCount` is the only writer of `recallCount` and never replaces a stored value this build cannot read.
 *
 * A write that adds or grows data checks the caps and is refused with `limit` when it would pass one; nothing is evicted.
 * Two writes can grow the container without a cap check. `changeLegacyChoice`: its growth is bounded by the width of the
 * stored `at` field, and withdrawing consent must never fail on a cap. `copyForgetMarks`: it adds at most the marks the
 * original already holds, and a copy without them would let a forgotten message come back.
 * A write that shrinks data (a delete, a disable, a clear, an unsuppress, the removal of an assistant's memory) never checks
 * a cap, so a container that is already over a cap (a later build's data, a restore) can always shrink. A refused write
 * changes nothing. A writer that names an assistant refuses an id whose deletion has begun or that is not a readable
 * assistant; `removeAssistantMemory`, called only by the delete step while the id is marked deleting, and `setLegacyChoice`,
 * which has no assistant, are exempt. The writers of the chat-keyed data (`setCasualMemory`, `leaveOutChatMessage`,
 * `restoreChatMessage`) name no assistant: a left-out entry belongs to its chat, not to an owner, and is never removed with an
 * assistant.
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
 * Turns the memory shared by chats without an assistant on or off. An inert container and a stored `casualChats` this build
 * cannot read are refused (`container`, `unreadable`) and kept; an equal value, and off over an absent value, change nothing;
 * the record is replaced with its unknown keys kept. Only the first write of the member checks the container cap: turning the
 * switch off must never fail on a cap.
 */
export function setCasualMemory(on: boolean, now: number = Date.now()): MemoryWrite {
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind === 'inert') {
        return { ok: false, reason: 'container' }
    }
    const usable = state.kind === 'usable' ? state : null
    if (usable?.casual.state === 'unreadable') {
        return { ok: false, reason: 'unreadable' }
    }
    const previous = usable?.casual.state === 'readable' ? usable.casual : null
    if (previous === null ? !on : previous.on === on) {
        return { ok: true }
    }
    const next: Record<string, unknown> = { ...(usable?.raw ?? { v: 1 }), casualChats: { ...previous?.record, v: 1, on, at: now } }
    if (previous === null && containerBytes(next) > MAX_CONTAINER_BYTES) {
        return { ok: false, reason: 'limit' }
    }
    assign(next)
    return { ok: true }
}

function matchesLeftOut(record: MemoryLeftOutRecord, conversationId: string, rawHash: string): boolean {
    return record.conversationId === conversationId && record.rawHash === rawHash
}

/**
 * Tells every memory to forget one message of one chat; matched on the conversation and the raw hash, so the entry follows the
 * chat when it is bound later. The refusals are those of `suppressSource` without an assistant: a repeat changes nothing, the
 * readable list is capped at `MAX_SUPPRESSIONS` on its own, and the container cap is shared.
 */
export function leaveOutChatMessage(
    source: { conversationId: string, rawHash: string, turnId?: string }, now: number = Date.now(),
): MemoryWrite {
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind === 'inert') {
        return { ok: false, reason: 'container' }
    }
    const usable = state.kind === 'usable' ? state : null
    const held = usable?.leftOut.filter((view) => view.readable) ?? []
    if (held.some((view) => matchesLeftOut(view.record as MemoryLeftOutRecord, source.conversationId, source.rawHash))) {
        return { ok: true }
    }
    if (held.length >= MAX_SUPPRESSIONS) {
        return { ok: false, reason: 'limit' }
    }
    const record: MemoryLeftOutRecord = { v: 1, conversationId: source.conversationId, rawHash: source.rawHash, at: now }
    if (source.turnId !== undefined) {
        record.turnId = source.turnId
    }
    const next: Record<string, unknown> = { ...(usable?.raw ?? { v: 1 }), chatLeftOut: [...(usable?.rawLeftOut ?? []), record] }
    if (containerBytes(next) > MAX_CONTAINER_BYTES) {
        return { ok: false, reason: 'limit' }
    }
    assign(next)
    return { ok: true }
}

/** Lifts a left-out entry of a chat. Never checks a cap. */
export function restoreChatMessage(conversationId: string, rawHash: string): MemoryWrite {
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind === 'inert') {
        return { ok: false, reason: 'container' }
    }
    if (state.kind === 'absent') {
        return { ok: true }
    }
    const drop = new Set(
        state.leftOut
            .filter((view) => view.readable && matchesLeftOut(view.record as MemoryLeftOutRecord, conversationId, rawHash))
            .map((view) => view.index),
    )
    if (drop.size > 0) {
        assign({ ...state.raw, chatLeftOut: state.rawLeftOut.filter((_, index) => !drop.has(index)) })
    }
    return { ok: true }
}

/**
 * Gives the conversation `to`, a copy of `from`, every readable suppression and left-out entry of `from`, each spread whole
 * with `conversationId: to`, in one assignment. An inert container feeds no recall and is left as it is. No cap is checked.
 */
export function copyForgetMarks(from: string, to: string): MemoryWrite {
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind === 'inert') {
        return { ok: false, reason: 'container' }
    }
    if (state.kind === 'absent') {
        return { ok: true }
    }
    const suppressed = state.suppressions
        .filter((view) => view.readable && (view.record as MemorySuppressionRecord).conversationId === from)
        .map((view) => ({ ...(view.record as MemorySuppressionRecord), conversationId: to }))
    const leftOut = state.leftOut
        .filter((view) => view.readable && (view.record as MemoryLeftOutRecord).conversationId === from)
        .map((view) => ({ ...(view.record as MemoryLeftOutRecord), conversationId: to }))
    if (suppressed.length === 0 && leftOut.length === 0) {
        return { ok: true }
    }
    const next: Record<string, unknown> = { ...state.raw }
    if (suppressed.length > 0) {
        next.suppressed = [...state.rawSuppressed, ...suppressed]
    }
    if (leftOut.length > 0) {
        next.chatLeftOut = [...state.rawLeftOut, ...leftOut]
    }
    assign(next)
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
 * Sets the profile-wide recall count, or removes the key with `null`. The rows apply in order and the first match wins: an inert
 * container is refused (`container`); a stored value that is present but not an integer in 1..32, whatever `value` is (`null`
 * included), is refused (`unreadable`) and kept; a non-null `value` outside 1..32 is refused (`limit`); an equal value, and
 * `null` over an absent key, change nothing; `null` over a readable key deletes it. A write that grows the canonical container
 * checks the cap. The comparison reads the stored member itself, never the effective value of the reader.
 */
export function setRecallCount(value: number | null): MemoryWrite {
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind === 'inert') {
        return { ok: false, reason: 'container' }
    }
    const usable = state.kind === 'usable' ? state : null
    const stored: unknown = usable?.raw.recallCount
    if (stored !== undefined && !(typeof stored === 'number' && Number.isInteger(stored) && stored >= MIN_RECALL_COUNT && stored <= MAX_RECALL_COUNT)) {
        return { ok: false, reason: 'unreadable' }
    }
    if (value !== null && !(Number.isInteger(value) && value >= MIN_RECALL_COUNT && value <= MAX_RECALL_COUNT)) {
        return { ok: false, reason: 'limit' }
    }
    if (value === stored) {
        return { ok: true }
    }
    if (value === null) {
        if (usable === null || stored === undefined) {
            return { ok: true }
        }
        const rest: Record<string, unknown> = { ...usable.raw }
        delete rest.recallCount
        assign(rest)
        return { ok: true }
    }
    const next: Record<string, unknown> = { ...(usable?.raw ?? { v: 1 }), recallCount: value }
    if (containerBytes(next) > (usable === null ? 0 : containerBytes(usable.raw)) && containerBytes(next) > MAX_CONTAINER_BYTES) {
        return { ok: false, reason: 'limit' }
    }
    assign(next)
    return { ok: true }
}

/**
 * Sets one recall size in tokens, or removes its key with `null`. The rules are those of `setRecallCount`, with a minimum and
 * no maximum: an inert container is refused (`container`), a stored value this build cannot read is refused (`unreadable`) and
 * kept, and a value below the minimum is refused (`limit`).
 */
export function setRecallSize(name: RecallSize, value: number | null): MemoryWrite {
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind === 'inert') {
        return { ok: false, reason: 'container' }
    }
    const raw = state.kind === 'usable' ? state.raw : null
    const stored: unknown = raw?.[name]
    if (stored !== undefined && !isRecallSize(name, stored)) {
        return { ok: false, reason: 'unreadable' }
    }
    if (value !== null && !isRecallSize(name, value)) {
        return { ok: false, reason: 'limit' }
    }
    if (value === (stored ?? null)) {
        return { ok: true }
    }
    const next: Record<string, unknown> = { ...(raw ?? { v: 1 }) }
    if (value === null) {
        delete next[name]
    }
    else {
        next[name] = value
        const bytes = containerBytes(next)
        if (bytes > (raw === null ? 0 : containerBytes(raw)) && bytes > MAX_CONTAINER_BYTES) {
            return { ok: false, reason: 'limit' }
        }
    }
    assign(next)
    return { ok: true }
}

/**
 * Changes the stored profile-wide answer about older chats. Only `enableAssistantMemory` stores the first answer, so an absent
 * container or answer is refused (`absent`); an inert container (`container`) and an unreadable answer (`unreadable`) are
 * refused first and never overwritten; the same answer changes nothing. A different answer replaces the record with its unknown
 * keys kept. No cap is checked: the record grows only by the digit width of `at`, and withdrawing consent must not fail.
 */
export function changeLegacyChoice(choice: LegacyChoiceValue, now: number = Date.now()): MemoryWrite {
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind === 'inert') {
        return { ok: false, reason: 'container' }
    }
    if (state.kind === 'absent' || state.choice.state === 'absent') {
        return { ok: false, reason: 'absent' }
    }
    if (state.choice.state === 'unreadable') {
        return { ok: false, reason: 'unreadable' }
    }
    if (state.choice.choice === choice) {
        return { ok: true }
    }
    assign({ ...state.raw, legacyChats: { ...state.choice.record, v: 1, choice, at: now } })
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
