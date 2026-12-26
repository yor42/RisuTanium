/**
 * Hybrid assistants: stored as data in `DBState.db.utilityAssistants`, never as code.
 *
 * Format v1. The field is an array of open-JSON records `{v: 1, id, presetId, name?, memory?, readsAppData?, readsEpoch?, persona?, icon?, states?, emotionMethod?}` and the default is the
 * separate string `DBState.db.defaultUtilityAssistantId`:
 * - `id`: a UUID v4 made once at creation and never reissued. Every lookup is by this exact id; a name, a preset or a
 *   position never stands in for it.
 * - `presetId`: the task preset that supplies the persona and model. Several assistants may share one preset. A preset
 *   that no longer exists is repaired by pointing the assistant at another one; the identity does not change.
 * - `name`: optional, read only when it is a string.
 * - `memory`: reserved for the assistant memory; read as false unless it is a boolean.
 * - `readsAppData`: whether the assistant's runs may read the user's app data; off unless it is the boolean `true`.
 * - `readsEpoch`: optional random token (a UUID) stored on every write of the `readsAppData` switch, off and on, and on a built-in Iris
 *   seed made with reading on. A conversation grant or a run counts only under the token it was made under, so turning the switch
 *   off and on again ends them even when no peer saw the off. Absent reads as the initial epoch `''` and is never rewritten; a
 *   value that is not a string reads as null: the assistant reads no app data until the switch is written again. An older build
 *   ignores the key and keeps it.
 * - `persona`: optional text a Hybrid chat of this assistant sends in place of its preset's persona. Absent reads as an
 *   empty string; a value that is not a string reads as null (unreadable), is never sent and is never rewritten.
 * - `icon`: optional asset key (`assets/<hash>.<ext>`) of the assistant's picture. Absent or `''` reads as `''`; any other
 *   value that is not a key reads as null (unreadable) and is never rewritten.
 * - `states`: optional object from a state name to an asset key. Absent reads as an empty map and a value that is not a plain
 *   object reads as null (unreadable, never rewritten); inside a plain object an entry with an invalid name or a value that
 *   is not a key is skipped on read and kept as stored by every writer.
 * - `emotionMethod`: optional, how the novel view picks an emotion image after a reply: `'device'`, `'model'` or `'decision'`.
 *   Absent or any other value reads as off, and an unknown value is kept until the user chooses a method. The emotion images
 *   are the `states` entries other than `default` and the status names.
 *
 * Nothing here throws on stored data of any shape, and nothing here writes while reading. A record this version cannot
 * read, a record's unknown keys, a container that is not an array and a default id that is not a known id are kept as
 * stored: lookups skip them and the writers (`assistantStore.ts`) copy every other entry through untouched. There is no
 * migration and no `req` token: a later build's records are simply unreadable here.
 *
 * `deleting` is the in-memory set of assistants whose deletion has begun. An id in it accepts no new work and no edit; the
 * set lives here so that the conversation engine and the store can both read it without an import cycle.
 */
import { DBState } from '../../../stores.svelte'
import { BUILTIN_IRIS_ID } from './builtinIris'
import {
    ASSISTANT_DEFAULT_STATE,
    ASSISTANT_STATUS_NAMES,
    isAssistantImageKey,
    isAssistantStateName,
    readAssistants,
    type AssistantEmotionMethod,
    type AssistantView,
} from './assistantRead'

// The reader lives in a leaf that imports no page store (the storage library reads the format in node); the old exports stay here.
export { ASSISTANT_DEFAULT_STATE, ASSISTANT_STATUS_NAMES, isAssistantImageKey, isAssistantStateName, readAssistants, type AssistantEmotionMethod, type AssistantView }

export interface UtilityAssistantRecord {
    v: 1
    id: string
    presetId: string
    name?: string
    memory?: boolean
    readsAppData?: boolean
    readsEpoch?: string
    persona?: string
    icon?: string
    states?: Record<string, string>
    emotionMethod?: string
    [extra: string]: unknown
}

export const MAX_ASSISTANTS = 100

/** How many distinct state names one assistant may carry. */
export const MAX_ASSISTANT_STATE_IMAGES = 16

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nonEmptyString(value: unknown): value is string {
    return typeof value === 'string' && value !== ''
}

/**
 * The image to show for `state`: that state's own image, else the `default` state's, else the icon, else null. A part that
 * is unreadable or empty is skipped. Never throws.
 */
export function resolveAssistantImage(view: Pick<AssistantView, 'icon' | 'states'>, state: string): string | null {
    const own = view.states?.get(state)
    if (own !== undefined) {
        return own
    }
    const fallback = view.states?.get(ASSISTANT_DEFAULT_STATE)
    if (fallback !== undefined) {
        return fallback
    }
    return view.icon !== null && view.icon !== '' ? view.icon : null
}

/** The readable view whose id is exactly `id`, or undefined. */
export function findAssistantIn(stored: unknown, id: string): AssistantView | undefined {
    return readAssistants(stored).find((view) => view.readable && view.id === id)
}

/** The readable views of the page's list. */
export function liveAssistants(): AssistantView[] {
    return readAssistants(DBState.db.utilityAssistants).filter((view) => view.readable)
}

/** The page's assistant with exactly this id, or undefined. */
export function findAssistant(id: string): AssistantView | undefined {
    return findAssistantIn(DBState.db.utilityAssistants, id)
}

/** The default assistant: a stored id that is not a string or names no readable assistant reads as none and is never rewritten. */
export function defaultAssistant(): AssistantView | undefined {
    const stored: unknown = DBState.db.defaultUtilityAssistantId
    return typeof stored === 'string' ? findAssistant(stored) : undefined
}

/**
 * The assistant side chats use: the stored `sideChatAssistantId` when it names a readable assistant, else the built-in.
 * An absent, non-string or stale id reads as the built-in (undefined when that is not readable either) and is never rewritten.
 */
export function sideChatAssistant(): AssistantView | undefined {
    const stored: unknown = DBState.db.sideChatAssistantId
    const chosen = typeof stored === 'string' ? findAssistant(stored) : undefined
    return chosen ?? findAssistant(BUILTIN_IRIS_ID)
}

/**
 * The name an assistant is shown by: its own, else its preset's, else its position. It lives here, with no conversation
 * engine behind it, so the Home screens can label a chip without loading the engine.
 */
export function assistantLabel(view: AssistantView): string {
    if (view.name !== null && view.name.trim() !== '') {
        return view.name
    }
    const preset = DBState.db.taskPresets?.find((candidate) => candidate.id === view.presetId)
    return preset !== undefined && preset.name.trim() !== '' ? preset.name : `#${view.index + 1}`
}

const deleting = new Set<string>()

export function isAssistantDeleting(id: string): boolean {
    return deleting.has(id)
}

export function markAssistantDeleting(id: string): void {
    deleting.add(id)
}

export function clearAssistantDeleting(id: string): void {
    deleting.delete(id)
}

/** Whether work may be started or written under `id` right now: it is a readable assistant and its deletion has not begun. */
export function assistantAcceptsWork(id: string): boolean {
    return !deleting.has(id) && findAssistant(id) !== undefined
}

/**
 * What a `.bin` leaves out of the assistants: one label per stored entry (its name, else the name of the preset it points
 * at, else its position), the position label of a container that is not an array, and how many entries this version cannot
 * read (a container that is not an array counts as one). An absent field or an empty array names nothing. The default id
 * is a pointer into the list and is never named.
 */
export function assistantsLeftOut(stored: unknown, presetName: (presetId: string) => string | undefined): { names: string[], unreadable: number } {
    if (stored === undefined) {
        return { names: [], unreadable: 0 }
    }
    if (!Array.isArray(stored)) {
        return { names: ['#1'], unreadable: 1 }
    }
    const names = stored.map((raw: unknown, index) => {
        const record = isObject(raw) ? raw : null
        if (record !== null && typeof record.name === 'string' && record.name.trim() !== '') {
            return record.name
        }
        const preset = record !== null && nonEmptyString(record.presetId) ? presetName(record.presetId) : undefined
        return preset !== undefined && preset.trim() !== '' ? preset : `#${index + 1}`
    })
    return { names, unreadable: readAssistants(stored).filter((view) => !view.readable).length }
}
