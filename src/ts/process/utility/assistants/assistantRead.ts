/**
 * The lenient reader of the stored Hybrid assistant list (format v1; see `assistantModel.ts` for the record's keys).
 *
 * A leaf: it imports no page store, so the storage library (the `.bin` import) can read the format in node. The readability
 * rule (`v`, a non-empty string `id` and `presetId`, the first of a repeated id) exists once, here. Nothing here throws on
 * stored data of any shape, and nothing here writes.
 */
import { CHAR_META_ASSET_PATH } from '../../../characterMetaRefs'

const STATE_NAME_MAX_UNITS = 64
const RESERVED_STATE_NAMES: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype'])

/** A state name: 1 to 64 UTF-16 units, no surrounding whitespace, no control characters, not an object-prototype name. */
export function isAssistantStateName(name: unknown): name is string {
    return typeof name === 'string' &&
        name.length >= 1 && name.length <= STATE_NAME_MAX_UNITS &&
        name === name.trim() &&
        !/[\u0000-\u001f\u007f]/.test(name) &&
        !RESERVED_STATE_NAMES.has(name)
}

/** An asset key as the store keeps one: `assets/<hash>.<ext>`, whatever the extension. */
export function isAssistantImageKey(value: unknown): value is string {
    return typeof value === 'string' && CHAR_META_ASSET_PATH.test(value)
}

/** The state names a status display uses; `states` is open-keyed, so a later name needs no format change. */
export const ASSISTANT_STATUS_NAMES = ['idle', 'thinking', 'working', 'waiting-approval', 'error', 'done'] as const

/** The state whose image stands in for a state that has none of its own. */
export const ASSISTANT_DEFAULT_STATE = 'default'

export const ASSISTANT_EMOTION_METHODS = ['device', 'model', 'decision'] as const
export type AssistantEmotionMethod = 'off' | (typeof ASSISTANT_EMOTION_METHODS)[number]

/** The stored method only when it is exactly a known one; anything else reads as off and stays as stored. */
export function readEmotionMethod(stored: unknown): AssistantEmotionMethod {
    return ASSISTANT_EMOTION_METHODS.find((method) => method === stored) ?? 'off'
}

export interface AssistantView {
    /** The stored entry itself, whatever it is; a writer finds its record by object identity in the live list. */
    raw: unknown
    index: number
    /** `v === 1` with a non-empty string `id` and `presetId`, and not a repeat of an earlier readable id. */
    readable: boolean
    id: string | null
    presetId: string | null
    name: string | null
    memory: boolean
    /** Whether the assistant may read the user's app data in its runs: true only for a stored `true`, so a missing or non-boolean value is off. */
    readsAppData: boolean
    /** The token of the last write of the app-data switch: `''` when the key is absent (the initial epoch), null when the stored value is not a string. A conversation grant or a run counts only under the epoch it was made under. */
    readsEpoch: string | null
    /** The assistant's own persona text as stored, `''` when the key is absent, null when the stored value is not a string. */
    persona: string | null
    /** The assistant's icon key, `''` when the key is absent or `''`, null when the stored value is not an asset key. */
    icon: string | null
    /** State name to image key: empty when absent, null when the stored value is not a plain object; invalid entries are left out. */
    states: ReadonlyMap<string, string> | null
    /** How the novel view picks an emotion image after a reply; `'off'` when the key is absent or unknown. */
    emotionMethod: AssistantEmotionMethod
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nonEmptyString(value: unknown): value is string {
    return typeof value === 'string' && value !== ''
}

function readIcon(stored: unknown): string | null {
    if (stored === undefined || stored === '') {
        return ''
    }
    return isAssistantImageKey(stored) ? stored : null
}

function readStates(stored: unknown): ReadonlyMap<string, string> | null {
    if (stored === undefined) {
        return new Map()
    }
    if (!isObject(stored)) {
        return null
    }
    const states = new Map<string, string>()
    for (const [name, key] of Object.entries(stored)) {
        if (isAssistantStateName(name) && isAssistantImageKey(key)) {
            states.set(name, key)
        }
    }
    return states
}

/** The stored list read leniently: one view per entry, in stored order. A container that is not an array gives no views. */
export function readAssistants(stored: unknown): AssistantView[] {
    if (!Array.isArray(stored)) {
        return []
    }
    const seen = new Set<string>()
    return stored.map((raw: unknown, index): AssistantView => {
        const record = isObject(raw) ? raw : null
        const unreadable: AssistantView = { raw, index, readable: false, id: null, presetId: null, name: null, memory: false, readsAppData: false, readsEpoch: null, persona: null, icon: null, states: null, emotionMethod: 'off' }
        if (record === null || record.v !== 1 || !nonEmptyString(record.id) || !nonEmptyString(record.presetId) || seen.has(record.id)) {
            return unreadable
        }
        seen.add(record.id)
        return {
            raw,
            index,
            readable: true,
            id: record.id,
            presetId: record.presetId,
            name: typeof record.name === 'string' ? record.name : null,
            memory: record.memory === true,
            readsAppData: record.readsAppData === true,
            readsEpoch: record.readsEpoch === undefined ? '' : typeof record.readsEpoch === 'string' ? record.readsEpoch : null,
            persona: record.persona === undefined ? '' : typeof record.persona === 'string' ? record.persona : null,
            icon: readIcon(record.icon),
            states: readStates(record.states),
            emotionMethod: readEmotionMethod(record.emotionMethod),
        }
    })
}
