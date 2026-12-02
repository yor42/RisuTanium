// The pure builders of the preset prompt template list (#707). The list is one history value (kind `promptItemList`), so
// every operation builds the whole next list from the live list and the item it expects at a position; the history
// service records it as one `set` step. Nothing here reads or writes a store: callers pass the live reading in.
//
// Every builder that addresses an item refuses (`precondition`) unless the list is an array, the position exists and the live
// item there deep-equals the item the caller expected. Items have no identity, so a write held through a reorder (an IME
// composition) would otherwise land on the item now at the old position. A builder judges only the keys it writes: every
// other entry and every other key of the addressed item is carried as read (unknown types, unknown roles, a string
// `rangeEnd`, a stale key, a non-object entry), and nothing is normalized.

import type { JsonObject } from '../../storage/blockFrame'
import { sameJsonValue, toPlainJson } from '../../storage/store2/codec/normalize'
import { cloneValue, type PromptTemplateEntry } from '../history/fieldAccess'
import type { SetPath } from '../history/fieldRegistry'
import { fieldValueEquals, type FieldValue, type LiveReader, type Op, type WriteOp } from '../history/historyModel'
import type { EditBuildResult } from './studioSetters'

// The path of the template list: a registered set path of the preset owner.
export const TEMPLATE_PATH = 'presetPromptTemplate' as const satisfies SetPath

export type TemplateItemType =
    | 'plain'
    | 'jailbreak'
    | 'cot'
    | 'chatML'
    | 'persona'
    | 'description'
    | 'lorebook'
    | 'postEverything'
    | 'memory'
    | 'authornote'
    | 'chat'
    | 'cache'

// The types the add picker offers, in classic's select order; `cot` only while the preset's own switch is on.
export const TEMPLATE_ADD_TYPES: readonly TemplateItemType[] = [
    'plain',
    'jailbreak',
    'chat',
    'persona',
    'description',
    'authornote',
    'lorebook',
    'memory',
    'postEverything',
    'chatML',
    'cache',
    'cot',
]

const PLAIN_LIKE: readonly string[] = ['plain', 'jailbreak', 'cot']
const ROLE_OPTIONS: readonly string[] = ['user', 'bot', 'system']
const TYPE2_OPTIONS: readonly string[] = ['normal', 'main', 'globalNote']
const CACHE_ROLE_OPTIONS: readonly string[] = ['all', 'user', 'assistant', 'system']

// The keys each known type owns besides `name`, which every type has.
const TYPE_KEYS: Readonly<Record<TemplateItemType, readonly string[]>> = {
    plain: ['type2', 'role', 'text'],
    jailbreak: ['type2', 'role', 'text'],
    cot: ['type2', 'role', 'text'],
    chatML: ['text'],
    cache: ['depth', 'role'],
    chat: ['rangeStart', 'rangeEnd', 'chatAsOriginalOnSystem'],
    authornote: ['defaultText', 'innerFormat', 'role2'],
    persona: ['innerFormat', 'role2'],
    description: ['innerFormat', 'role2'],
    memory: ['innerFormat', 'role2'],
    lorebook: [],
    postEverything: [],
}

const KNOWN_TYPES = new Set<string>(Object.keys(TYPE_KEYS))

export type TemplateResult = { ok: true; list: PromptTemplateEntry[] } | { ok: false; reason: 'precondition' | 'unchanged' }

const REFUSED = { ok: false, reason: 'precondition' } as const
const UNCHANGED = { ok: false, reason: 'unchanged' } as const

export function isObjectEntry(entry: PromptTemplateEntry | undefined): entry is JsonObject {
    return typeof entry === 'object' && entry !== null && !Array.isArray(entry)
}

// The known type of an entry, or null for an unknown type and for an entry that is not an object.
export function templateItemType(entry: PromptTemplateEntry | undefined): TemplateItemType | null {
    if (!isObjectEntry(entry)) {
        return null
    }
    const type = entry.type
    return typeof type === 'string' && KNOWN_TYPES.has(type) ? (type as TemplateItemType) : null
}

function isInteger(value: PromptTemplateEntry | undefined): value is number {
    return typeof value === 'number' && Number.isInteger(value)
}

// Whether a form control may write `value` to `key` of an item of `type`: the key belongs to the type (or is `name`) and the
// value is of the offered shape. Undo, redo and restore never ask.
export function templateFieldAllowed(type: TemplateItemType, key: string, value: PromptTemplateEntry | undefined): boolean {
    if (key === 'name') {
        return typeof value === 'string'
    }
    if (!TYPE_KEYS[type].includes(key)) {
        return false
    }
    switch (key) {
        case 'text':
        case 'defaultText':
            return typeof value === 'string'
        case 'innerFormat':
            return typeof value === 'string' || value === null
        case 'type2':
            return typeof value === 'string' && TYPE2_OPTIONS.includes(value)
        case 'role':
            return typeof value === 'string' && (type === 'cache' ? CACHE_ROLE_OPTIONS : ROLE_OPTIONS).includes(value)
        case 'role2':
            return typeof value === 'string' && ROLE_OPTIONS.includes(value)
        case 'rangeEnd':
            return value === 'end' || isInteger(value)
        case 'rangeStart':
        case 'depth':
            return isInteger(value)
        case 'chatAsOriginalOnSystem':
            return typeof value === 'boolean'
        default:
            return false
    }
}

// A new item of `type` with its defaults: the stored shape complete.
export function templateDefaultItem(type: TemplateItemType): JsonObject {
    if (PLAIN_LIKE.includes(type)) {
        return { type, type2: 'normal', text: '', role: 'system' }
    }
    switch (type) {
        case 'chatML':
            return { type, text: '' }
        case 'cache':
            return { type, name: '', depth: 1, role: 'all' }
        case 'chat':
            return { type, rangeStart: -1000, rangeEnd: 'end' }
        case 'persona':
        case 'description':
        case 'memory':
        case 'authornote':
            return { type, role2: 'system' }
        default:
            return { type }
    }
}

// The item at `index` when the list is an array, the position exists and the live item deep-equals `expected`.
function addressed(list: readonly PromptTemplateEntry[], index: number, expected: PromptTemplateEntry): { item: PromptTemplateEntry } | null {
    if (!Array.isArray(list) || !Number.isInteger(index) || index < 0 || index >= list.length) {
        return null
    }
    const item = list[index]
    return sameJsonValue(item, expected) ? { item } : null
}

// The enabling switch: `[]`, only while the path reads not set. The switch is the only creator of a template.
export function templateEnable(reading: FieldValue): TemplateResult {
    return reading.had === true ? REFUSED : { ok: true, list: [] }
}

export interface TemplateAddOptions {
    // The preset's own `promptSettings.customChainOfThought`: `cot` is offered only while it is on.
    readonly customChainOfThought?: boolean
}

export function templateAdd(list: readonly PromptTemplateEntry[], type: TemplateItemType, options: TemplateAddOptions = {}): TemplateResult {
    if (!Array.isArray(list) || !TEMPLATE_ADD_TYPES.includes(type) || (type === 'cot' && options.customChainOfThought !== true)) {
        return REFUSED
    }
    return { ok: true, list: [...list, templateDefaultItem(type)] }
}

export function templateRemove(list: readonly PromptTemplateEntry[], index: number, expected: PromptTemplateEntry): TemplateResult {
    if (addressed(list, index, expected) === null) {
        return REFUSED
    }
    return { ok: true, list: list.filter((_, at) => at !== index) }
}

// Moves the item at `from` to `to`, a position in the list without the moved item (post-removal coordinates). The item at
// `from` must deep-equal `expected`.
export function templateMove(list: readonly PromptTemplateEntry[], from: number, to: number, expected: PromptTemplateEntry): TemplateResult {
    if (addressed(list, from, expected) === null || !Number.isInteger(to) || to < 0 || to >= list.length) {
        return REFUSED
    }
    if (from === to) {
        return UNCHANGED
    }
    const next = [...list]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    return { ok: true, list: next }
}

// One replacement object built from the new type's defaults, keeping `name` as stored; stale keys of the old type are
// dropped. A cache item without a name gets the default `''`.
export function templateRetype(list: readonly PromptTemplateEntry[], index: number, expected: PromptTemplateEntry, type: TemplateItemType): TemplateResult {
    const found = addressed(list, index, expected)
    if (found === null || !isObjectEntry(found.item) || !TEMPLATE_ADD_TYPES.includes(type)) {
        return REFUSED
    }
    if (found.item.type === type) {
        return UNCHANGED
    }
    const replacement = templateDefaultItem(type)
    if (Object.hasOwn(found.item, 'name')) {
        replacement.name = found.item.name
    }
    const next = [...list]
    next[index] = replacement
    return { ok: true, list: next }
}

// Writes `patch` into the item at `index`. Refused unless the item is an object of a known type and every patched key is one
// the type owns (or `name`) with a value the controls offer. Unchanged when every patched key already holds its value.
export function templateSetFields(list: readonly PromptTemplateEntry[], index: number, expected: PromptTemplateEntry, patch: Readonly<Record<string, PromptTemplateEntry>>): TemplateResult {
    const found = addressed(list, index, expected)
    if (found === null || !isObjectEntry(found.item)) {
        return REFUSED
    }
    const item = found.item
    const type = templateItemType(item)
    if (type === null) {
        return REFUSED
    }
    const keys = Object.keys(patch)
    if (!keys.every((key) => templateFieldAllowed(type, key, patch[key]))) {
        return REFUSED
    }
    if (keys.every((key) => Object.hasOwn(item, key) && sameJsonValue(item[key], patch[key]))) {
        return UNCHANGED
    }
    const next = [...list]
    next[index] = { ...item, ...patch }
    return { ok: true, list: next }
}

// The live list of a reading, or null when the reading is not a list (the path reads not set).
export function templateListOf(reading: FieldValue): PromptTemplateEntry[] | null {
    return reading.had === true && Array.isArray(reading.value) ? reading.value : null
}

// The step of one list operation: before and after are the whole list as plain copies, one `set` op, a step of its own.
function stepOf(before: FieldValue, result: TemplateResult): EditBuildResult {
    if (result.ok === false) {
        return result
    }
    const after: FieldValue = { had: true, value: cloneValue(result.list) }
    if (fieldValueEquals(before, after)) {
        return UNCHANGED
    }
    const ops: Op[] = [{ op: 'set', path: TEMPLATE_PATH, before, after }]
    const writes: WriteOp[] = [{ op: 'set', path: TEMPLATE_PATH, value: after }]
    return { ok: true, label: { kind: 'field', field: TEMPLATE_PATH }, ops, writes, coalesceKey: null, pageFm: null }
}

// The builder `sessionEdit` runs on the live reader: `compute` gets the live list and returns the next one.
export function templateEdit(compute: (list: PromptTemplateEntry[]) => TemplateResult): (live: LiveReader) => EditBuildResult {
    return (live) => {
        const before = live.field(TEMPLATE_PATH)
        const list = templateListOf(before)
        return list === null ? REFUSED : stepOf(before, compute(list))
    }
}

// The enabling switch's builder: `[]` while the path reads not set.
export function templateEnableEdit(): (live: LiveReader) => EditBuildResult {
    return (live) => {
        const before = live.field(TEMPLATE_PATH)
        return stepOf(before, templateEnable(before))
    }
}

// Holds the item a held write is meant for, for one field of one card. The anchor exists exactly while the field's browser
// composition is live: `begin` sets it (with `replace` false it keeps an existing one), `landed` replaces an existing one
// with the item as written, `expected` gives the anchor or, with none, the item the card displays, and `clear` drops it.
export interface ItemAnchor {
    begin(item: PromptTemplateEntry, replace: boolean): void
    expected(displayed: PromptTemplateEntry): PromptTemplateEntry
    landed(item: PromptTemplateEntry): void
    clear(): void
    readonly active: boolean
}

function plainEntry(item: PromptTemplateEntry): PromptTemplateEntry {
    return toPlainJson(item) ?? null
}

export function createItemAnchor(): ItemAnchor {
    let anchor: { item: PromptTemplateEntry } | null = null
    return {
        begin(item, replace) {
            if (replace || anchor === null) {
                anchor = { item: plainEntry(item) }
            }
        },
        expected(displayed) {
            return anchor === null ? displayed : anchor.item
        },
        landed(item) {
            if (anchor !== null) {
                anchor = { item: plainEntry(item) }
            }
        },
        clear() {
            anchor = null
        },
        get active() {
            return anchor !== null
        },
    }
}

const TEXT_ENTRY_INPUT_TYPES: readonly string[] = ['text', 'search', 'url', 'email', 'tel', 'password', 'number']

// A control that can hold a pending text write: a text-like input, a textarea or a contenteditable element. A select, a
// checkbox or a button holds no pending write, so a structural operation leaves its focus alone.
export function isTextEntry(element: Element | null): boolean {
    if (element instanceof HTMLInputElement) {
        return TEXT_ENTRY_INPUT_TYPES.includes(element.type)
    }
    return element instanceof HTMLTextAreaElement || (element instanceof HTMLElement && element.isContentEditable)
}
