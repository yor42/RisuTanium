import { v4 as uuidv4 } from 'uuid'
import { DBState } from '../../../stores.svelte'
import { findAssistantIn, isAssistantDeleting, MAX_ASSISTANTS, type UtilityAssistantRecord } from './assistantModel'

/**
 * The writer of the Hybrid assistants: every change to `DBState.db.utilityAssistants` and
 * `DBState.db.defaultUtilityAssistantId` goes through here.
 *
 * Each write builds a new list from the live one and assigns it whole, with no `await` between reading and assigning, so
 * the page's change tracking sees one replacement. An edit spreads the live record, so a key this build does not know
 * survives it. A container that is not an array is never overwritten, and an unreadable entry is never edited or dropped, except by the delete of its exact id (`removeAssistantRecord`).
 * An id whose deletion has begun refuses every edit.
 */

export type AssistantRefusal = 'container' | 'absent' | 'unreadable' | 'preset-gone' | 'limit' | 'deleting'
export type AssistantWrite = { ok: true, id: string } | { ok: false, reason: AssistantRefusal }

function presetExists(presetId: string): boolean {
    return DBState.db.taskPresets?.some((preset) => preset.id === presetId) === true
}

/** The live list as an array, or null when the stored container is not one (it is then left alone). */
function liveList(): unknown[] | null {
    const stored: unknown = DBState.db.utilityAssistants
    if (stored === undefined) {
        return []
    }
    return Array.isArray(stored) ? stored : null
}

function assign(list: unknown[]): void {
    DBState.db.utilityAssistants = list as UtilityAssistantRecord[]
}

/** Why `id` cannot be edited, or the live record and its place. */
function target(list: unknown[], id: string): { refusal: AssistantRefusal } | { record: Record<string, unknown>, at: number } {
    if (isAssistantDeleting(id)) {
        return { refusal: 'deleting' }
    }
    const view = findAssistantIn(list, id)
    if (view === undefined) {
        const stored = list.some((entry) => typeof entry === 'object' && entry !== null && (entry as { id?: unknown }).id === id)
        return { refusal: stored ? 'unreadable' : 'absent' }
    }
    return { record: view.raw as Record<string, unknown>, at: view.index }
}

function replaceAt(list: unknown[], at: number, next: unknown): unknown[] {
    return [...list.slice(0, at), next, ...list.slice(at + 1)]
}

/** Creates an assistant on an existing preset. The name is optional; the id is new and final. */
export function createAssistant(input: { presetId: string, name?: string }): AssistantWrite {
    const list = liveList()
    if (list === null) {
        return { ok: false, reason: 'container' }
    }
    if (list.length >= MAX_ASSISTANTS) {
        return { ok: false, reason: 'limit' }
    }
    if (!presetExists(input.presetId)) {
        return { ok: false, reason: 'preset-gone' }
    }
    const record: UtilityAssistantRecord = { v: 1, id: uuidv4(), presetId: input.presetId }
    const name = input.name?.trim() ?? ''
    if (name !== '') {
        record.name = name
    }
    assign([...list, record])
    return { ok: true, id: record.id }
}

/** Renames; an empty name removes the key. The identity and every other key stay. */
export function renameAssistant(id: string, name: string): AssistantWrite {
    const list = liveList()
    if (list === null) {
        return { ok: false, reason: 'container' }
    }
    const found = target(list, id)
    if ('refusal' in found) {
        return { ok: false, reason: found.refusal }
    }
    const next: Record<string, unknown> = { ...found.record }
    const trimmed = name.trim()
    if (trimmed === '') {
        delete next.name
    }
    else {
        next.name = trimmed
    }
    assign(replaceAt(list, found.at, next))
    return { ok: true, id }
}

/** Points the assistant at another existing preset (a repair or a model change); the identity stays. */
export function setAssistantPreset(id: string, presetId: string): AssistantWrite {
    const list = liveList()
    if (list === null) {
        return { ok: false, reason: 'container' }
    }
    const found = target(list, id)
    if ('refusal' in found) {
        return { ok: false, reason: found.refusal }
    }
    if (!presetExists(presetId)) {
        return { ok: false, reason: 'preset-gone' }
    }
    assign(replaceAt(list, found.at, { ...found.record, presetId }))
    return { ok: true, id }
}

/**
 * Copies an assistant under a new id. Only `v`, `presetId`, `name`, `memory` and a string `persona` are copied: an unknown
 * key may carry data scoped to the old identity.
 */
export function duplicateAssistant(id: string, name?: string): AssistantWrite {
    const list = liveList()
    if (list === null) {
        return { ok: false, reason: 'container' }
    }
    const found = target(list, id)
    if ('refusal' in found) {
        return { ok: false, reason: found.refusal }
    }
    if (list.length >= MAX_ASSISTANTS) {
        return { ok: false, reason: 'limit' }
    }
    const copy: UtilityAssistantRecord = { v: 1, id: uuidv4(), presetId: String(found.record.presetId) }
    const nextName = name === undefined ? found.record.name : name.trim()
    if (typeof nextName === 'string' && nextName !== '') {
        copy.name = nextName
    }
    if (typeof found.record.memory === 'boolean') {
        copy.memory = found.record.memory
    }
    if (typeof found.record.persona === 'string') {
        copy.persona = found.record.persona
    }
    assign([...list, copy])
    return { ok: true, id: copy.id }
}

/**
 * Sets the assistant's own persona text. Blank text removes the key; any other text is stored as typed. A stored `persona`
 * that is not a string is kept as stored and the edit is refused as `'unreadable'`. The identity and every other key stay.
 */
export function setAssistantPersona(id: string, text: string): AssistantWrite {
    const list = liveList()
    if (list === null) {
        return { ok: false, reason: 'container' }
    }
    const found = target(list, id)
    if ('refusal' in found) {
        return { ok: false, reason: found.refusal }
    }
    const stored = found.record.persona
    if (stored !== undefined && typeof stored !== 'string') {
        return { ok: false, reason: 'unreadable' }
    }
    const next: Record<string, unknown> = { ...found.record }
    if (text.trim() === '') {
        delete next.persona
    }
    else {
        next.persona = text
    }
    assign(replaceAt(list, found.at, next))
    return { ok: true, id }
}

/** Turns the assistant's memory on or off; the flag only, never a note. The identity and every other key stay. */
export function setAssistantMemory(id: string, on: boolean): AssistantWrite {
    const list = liveList()
    if (list === null) {
        return { ok: false, reason: 'container' }
    }
    const found = target(list, id)
    if ('refusal' in found) {
        return { ok: false, reason: found.refusal }
    }
    assign(replaceAt(list, found.at, { ...found.record, memory: on }))
    return { ok: true, id }
}

/** Makes a readable assistant the default. */
export function setDefaultAssistant(id: string): AssistantWrite {
    if (isAssistantDeleting(id)) {
        return { ok: false, reason: 'deleting' }
    }
    if (!Array.isArray(DBState.db.utilityAssistants) && DBState.db.utilityAssistants !== undefined) {
        return { ok: false, reason: 'container' }
    }
    if (findAssistantIn(DBState.db.utilityAssistants, id) === undefined) {
        return { ok: false, reason: 'absent' }
    }
    DBState.db.defaultUtilityAssistantId = id
    return { ok: true, id }
}

/** Removes the default key (never sets it to undefined). */
export function clearDefaultAssistant(): void {
    delete DBState.db.defaultUtilityAssistantId
}

/**
 * Removes the record of `id` from the live list and, when it is the default, the default key. Used by the delete step 7 only: it
 * re-reads the live list at assign time and filters by id, so an edit or creation made while the delete waited survives.
 * Every entry that carries this exact id goes, the unreadable repeats of a corrupt list included: a repeat left behind would
 * read as the readable record of the id and take over the identity (the conversations and the grants bound to it).
 */
export function removeAssistantRecord(id: string): void {
    const list = liveList()
    if (list !== null && list.some((entry) => carriesId(entry, id))) {
        assign(list.filter((entry) => !carriesId(entry, id)))
    }
    if (DBState.db.defaultUtilityAssistantId === id) {
        delete DBState.db.defaultUtilityAssistantId
    }
}

function carriesId(entry: unknown, id: string): boolean {
    return typeof entry === 'object' && entry !== null && (entry as { id?: unknown }).id === id
}
