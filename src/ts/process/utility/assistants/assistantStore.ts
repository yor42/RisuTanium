import { v4 as uuidv4 } from 'uuid'
import { DBState } from '../../../stores.svelte'
import {
    findAssistantIn,
    isAssistantDeleting,
    isAssistantImageKey,
    isAssistantStateName,
    MAX_ASSISTANT_STATE_IMAGES,
    MAX_ASSISTANTS,
    type AssistantEmotionMethod,
    type UtilityAssistantRecord,
} from './assistantModel'
import { clearAssistantConversationGrants } from '../../mcp/appdata/appDataSessionGrants'
import { forgetAssistantReadGrants } from '../../mcp/appdata/appDataReadGrants'
import { BUILTIN_IRIS_ID, BUILTIN_IRIS_NAME, BUILTIN_IRIS_PERSONA, BUILTIN_IRIS_PRESET_ID, isBuiltinIris } from './builtinIris'
import { mintReadsEpoch, withReadsSwitch } from './readsEpoch'
import { readEmotionMethod } from './assistantRead'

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
/** The image setters add three refusals; `AssistantRefusal` itself stays as it is, because other code switches over it exhaustively. */
export type AssistantImageRefusal = AssistantRefusal | 'bad-key' | 'bad-name' | 'state-limit'
export type AssistantImageWrite = { ok: true, id: string } | { ok: false, reason: AssistantImageRefusal }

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
 * Copies an assistant under a new id. Only `v`, `presetId`, `name`, `memory`, a string `persona`, a non-empty key-form `icon`,
 * a known `emotionMethod` and the key-form entries of `states` are copied: an unknown key may carry data scoped to the old identity, and the app-data
 * switch is not copied, so a copy starts with no access to the user's app data. The copy shares the
 * image keys, which name content-addressed assets, so no asset is duplicated. A copy of the built-in Iris that has no own
 * non-blank persona stores the shipped Iris persona as its own, so it keeps the voice once it is an ordinary assistant.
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
    if (isBuiltinIris(id) && !(typeof copy.persona === 'string' && copy.persona.trim() !== '')) {
        copy.persona = BUILTIN_IRIS_PERSONA
    }
    if (isAssistantImageKey(found.record.icon)) {
        copy.icon = found.record.icon
    }
    const method = readEmotionMethod(found.record.emotionMethod)
    if (method !== 'off') {
        copy.emotionMethod = method
    }
    const storedStates = found.record.states
    if (typeof storedStates === 'object' && storedStates !== null && !Array.isArray(storedStates)) {
        const kept: Record<string, string> = {}
        for (const [stateName, key] of Object.entries(storedStates)) {
            if (isAssistantStateName(stateName) && isAssistantImageKey(key)) {
                kept[stateName] = key
            }
        }
        if (Object.keys(kept).length > 0) {
            copy.states = kept
        }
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

/** A key-form placeholder the pre-checks use where the real key is not known yet. */
const PROBE_KEY = 'assets/probe.png'

type ImagePlan = { refusal: AssistantImageRefusal } | { next: unknown[] | null }

function planIcon(id: string, key: string | null): ImagePlan {
    const list = liveList()
    if (list === null) {
        return { refusal: 'container' }
    }
    const found = target(list, id)
    if ('refusal' in found) {
        return { refusal: found.refusal }
    }
    if (key !== null && !isAssistantImageKey(key)) {
        return { refusal: 'bad-key' }
    }
    const stored = found.record.icon
    if (stored !== undefined && stored !== '' && !isAssistantImageKey(stored)) {
        return { refusal: 'unreadable' }
    }
    if (key === null && stored === undefined) {
        return { next: null }
    }
    const next: Record<string, unknown> = { ...found.record }
    if (key === null) {
        delete next.icon
    }
    else {
        next.icon = key
    }
    return { next: replaceAt(list, found.at, next) }
}

function planStateImage(id: string, name: string, key: string | null): ImagePlan {
    const list = liveList()
    if (list === null) {
        return { refusal: 'container' }
    }
    const found = target(list, id)
    if ('refusal' in found) {
        return { refusal: found.refusal }
    }
    if (key !== null && !isAssistantImageKey(key)) {
        return { refusal: 'bad-key' }
    }
    if (!isAssistantStateName(name)) {
        return { refusal: 'bad-name' }
    }
    const stored = found.record.states
    if (stored !== undefined && (typeof stored !== 'object' || stored === null || Array.isArray(stored))) {
        return { refusal: 'unreadable' }
    }
    const states: Record<string, unknown> = stored === undefined ? {} : { ...(stored as Record<string, unknown>) }
    const present = Object.hasOwn(states, name)
    if (present && !isAssistantImageKey(states[name])) {
        return { refusal: 'unreadable' }
    }
    if (key === null && !present) {
        return { next: null }
    }
    if (key !== null && !present && Object.keys(states).length >= MAX_ASSISTANT_STATE_IMAGES) {
        return { refusal: 'state-limit' }
    }
    if (key === null) {
        delete states[name]
    }
    else {
        states[name] = key
    }
    const next: Record<string, unknown> = { ...found.record }
    if (Object.keys(states).length === 0) {
        delete next.states
    }
    else {
        next.states = states
    }
    return { next: replaceAt(list, found.at, next) }
}

function applyImagePlan(id: string, plan: ImagePlan): AssistantImageWrite {
    if ('refusal' in plan) {
        return { ok: false, reason: plan.refusal }
    }
    if (plan.next !== null) {
        assign(plan.next)
    }
    return { ok: true, id }
}

/**
 * Sets or clears (`null`) the assistant's icon key. Only a key-form string is stored. A stored `icon` that is neither absent,
 * `''` nor a key is kept as stored and the edit is refused as `'unreadable'`. Clearing an absent icon writes nothing. The
 * identity and every other key stay.
 */
export function setAssistantIcon(id: string, key: string | null): AssistantImageWrite {
    return applyImagePlan(id, planIcon(id, key))
}

/**
 * Sets or clears (`null`) the image of one named state. Only a key-form string under a valid name is stored, and a new name
 * is refused at `MAX_ASSISTANT_STATE_IMAGES` names (replacing or clearing one is always allowed). A stored `states` that is not
 * a plain object, or a stored entry under `name` that is not a key, is kept as stored and the edit is refused as
 * `'unreadable'`. An emptied `states` is removed; clearing an absent entry writes nothing. The identity and every other key stay.
 */
export function setAssistantStateImage(id: string, name: string, key: string | null): AssistantImageWrite {
    return applyImagePlan(id, planStateImage(id, name, key))
}

/** The refusal `setAssistantIcon` would give for some valid key now, or null. Writes nothing. */
export function precheckAssistantIcon(id: string): AssistantImageRefusal | null {
    const plan = planIcon(id, PROBE_KEY)
    return 'refusal' in plan ? plan.refusal : null
}

/** The refusal `setAssistantStateImage` would give for some valid key now, or null. Writes nothing. */
export function precheckAssistantStateImage(id: string, name: string): AssistantImageRefusal | null {
    const plan = planStateImage(id, name, PROBE_KEY)
    return 'refusal' in plan ? plan.refusal : null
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

/**
 * Chooses how the novel view picks an emotion image. `'off'` removes the key and writes nothing when it is absent; a known
 * method replaces whatever is stored. The identity and every other key stay.
 */
export function setAssistantEmotionMethod(id: string, method: AssistantEmotionMethod): AssistantWrite {
    const list = liveList()
    if (list === null) {
        return { ok: false, reason: 'container' }
    }
    const found = target(list, id)
    if ('refusal' in found) {
        return { ok: false, reason: found.refusal }
    }
    const next: Record<string, unknown> = { ...found.record }
    if (method === 'off') {
        if (!Object.hasOwn(next, 'emotionMethod')) {
            return { ok: true, id }
        }
        delete next.emotionMethod
    }
    else {
        next.emotionMethod = method
    }
    assign(replaceAt(list, found.at, next))
    return { ok: true, id }
}

/** Turns the assistant's app-data reading on or off, storing a fresh `readsEpoch` either way. The identity and every other key stay. */
export function setAssistantReadsAppData(id: string, on: boolean): AssistantWrite {
    // Turning the switch off ends the assistant's conversation-long grants whether or not the write lands: no refusal leaves a readable assistant that could run.
    if (!on) {
        clearAssistantConversationGrants(id)
    }
    // The remembered permissions go in both directions, whether or not the write lands: a landed write mints a new epoch, which
    // spends them anyway, and after a refused one the assistant asks again.
    void forgetAssistantReadGrants(id)
    const list = liveList()
    if (list === null) {
        return { ok: false, reason: 'container' }
    }
    const found = target(list, id)
    if ('refusal' in found) {
        return { ok: false, reason: found.refusal }
    }
    assign(replaceAt(list, found.at, withReadsSwitch(found.record, on)))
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

/** Makes a readable assistant the one side chats use. */
export function setSideChatAssistant(id: string): AssistantWrite {
    if (isAssistantDeleting(id)) {
        return { ok: false, reason: 'deleting' }
    }
    if (!Array.isArray(DBState.db.utilityAssistants) && DBState.db.utilityAssistants !== undefined) {
        return { ok: false, reason: 'container' }
    }
    if (findAssistantIn(DBState.db.utilityAssistants, id) === undefined) {
        return { ok: false, reason: 'absent' }
    }
    DBState.db.sideChatAssistantId = id
    return { ok: true, id }
}

/** Removes the side-chat assistant key (never sets it to undefined). */
export function clearSideChatAssistant(): void {
    delete DBState.db.sideChatAssistantId
}

/**
 * Removes the record of `id` from the live list and, when it is the default or the side-chat assistant, those keys. Used by the delete step 7 only: it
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
    if (DBState.db.sideChatAssistantId === id) {
        delete DBState.db.sideChatAssistantId
    }
    clearAssistantConversationGrants(id)
    void forgetAssistantReadGrants(id)
}

function carriesId(entry: unknown, id: string): boolean {
    return typeof entry === 'object' && entry !== null && (entry as { id?: unknown }).id === id
}

export interface AssistantDraft {
    presetId: string
    name?: string
    persona?: string
    icon?: string
    states?: Readonly<Record<string, string>>
}

type CreateGate = { refusal: 'container' | 'limit' | 'preset-gone' } | { list: unknown[] }

/** The checks every creation shares: a usable container, room in the list (unreadable entries count) and an existing preset. */
function createGate(presetId: string): CreateGate {
    const list = liveList()
    if (list === null) {
        return { refusal: 'container' }
    }
    if (list.length >= MAX_ASSISTANTS) {
        return { refusal: 'limit' }
    }
    if (!presetExists(presetId)) {
        return { refusal: 'preset-gone' }
    }
    return { list }
}

/** The refusal `createAssistantRecord` would give for the container, the limit or the preset now, or null. Writes nothing. */
export function precheckCreateAssistant(presetId: string): 'container' | 'limit' | 'preset-gone' | null {
    const gate = createGate(presetId)
    return 'refusal' in gate ? gate.refusal : null
}

/**
 * Creates an assistant from a draft in one write. The record is built from named fields only (`v`, `id`, `presetId` and the
 * optional `name`, `persona`, `icon`, `states`), never `memory` and never anything else the draft carries. The live list and
 * preset are read here, with no `await` before the assignment, so a creation or deletion made while the caller waited is honoured.
 */
export function createAssistantRecord(draft: AssistantDraft): AssistantImageWrite {
    const gate = createGate(draft.presetId)
    if ('refusal' in gate) {
        return { ok: false, reason: gate.refusal }
    }
    if (draft.icon !== undefined && !isAssistantImageKey(draft.icon)) {
        return { ok: false, reason: 'bad-key' }
    }
    const entries = Object.entries(draft.states ?? {})
    for (const [stateName, key] of entries) {
        if (!isAssistantStateName(stateName)) {
            return { ok: false, reason: 'bad-name' }
        }
        if (!isAssistantImageKey(key)) {
            return { ok: false, reason: 'bad-key' }
        }
    }
    if (entries.length > MAX_ASSISTANT_STATE_IMAGES) {
        return { ok: false, reason: 'state-limit' }
    }
    const record = buildRecord(draft, uuidv4())
    assign([...gate.list, record])
    return { ok: true, id: record.id }
}

/** The record of a validated draft under `id`: named fields only (`v`, `id`, `presetId` and the optional `name`, `persona`, `icon`, `states`), never `memory`. */
function buildRecord(draft: AssistantDraft, id: string): UtilityAssistantRecord {
    const record: UtilityAssistantRecord = { v: 1, id, presetId: draft.presetId }
    const name = draft.name?.trim() ?? ''
    if (name !== '') {
        record.name = name
    }
    if (typeof draft.persona === 'string' && draft.persona.trim() !== '') {
        record.persona = draft.persona
    }
    if (draft.icon !== undefined) {
        record.icon = draft.icon
    }
    const entries = Object.entries(draft.states ?? {})
    if (entries.length > 0) {
        const states: Record<string, string> = {}
        for (const [stateName, key] of entries) {
            states[stateName] = key
        }
        record.states = states
    }
    return record
}

/**
 * Writes the built-in Iris record (`BUILTIN_IRIS_ID`, named 'Iris', on the bundled preset) in one assign, with `readsAppData`
 * set explicitly, and a fresh `readsEpoch` only when reading is on (a seed with reading off carries no epoch, so two pages
 * that seed at once still merge). It never sets the default and never writes `memory`. Refused as `'present'` when any
 * stored entry, readable or not, already carries the id: an unreadable entry is kept as stored and the id is never written
 * twice.
 */
export function seedBuiltinIris(options: { readsAppData: boolean }): { ok: true, id: string } | { ok: false, reason: 'container' | 'limit' | 'preset-gone' | 'present' } {
    const gate = createGate(BUILTIN_IRIS_PRESET_ID)
    if ('refusal' in gate) {
        return { ok: false, reason: gate.refusal }
    }
    if (gate.list.some((entry) => carriesId(entry, BUILTIN_IRIS_ID))) {
        return { ok: false, reason: 'present' }
    }
    const record = buildRecord({ presetId: BUILTIN_IRIS_PRESET_ID, name: BUILTIN_IRIS_NAME }, BUILTIN_IRIS_ID)
    record.readsAppData = options.readsAppData
    if (options.readsAppData) {
        record.readsEpoch = mintReadsEpoch()
    }
    assign([...gate.list, record])
    return { ok: true, id: BUILTIN_IRIS_ID }
}
