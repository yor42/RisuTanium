import type { JsonObject, JsonValue } from '../../../storage/blockFrame'
import { utf8Length } from '../../../storage/store2/codec/normalize'
import { canonicalJson } from '../../../storage/store2/format/canonicalJson'
import { IRIS_SCALAR_SETTING_KEYS } from '../../../iris/irisOwnedKind'
import type { Conversation, Turn } from './conversationModel'

/**
 * The suggestion cards of an assistant turn: the proposals a Hybrid run made with the `iris-propose-*` tools, stored as the
 * turn extra `irisCards: { v: 1, items: [...] }`.
 *
 * A pending item holds the tool, its target, the model's arguments (without `id`) and `fp`, the fingerprint of the facts the
 * suggestion was made against. A pending delete may also hold `stamp`, the stamp of the whole character it was suggested
 * for, and `left`, why a schedule did not apply the card. A decided item holds `parts` and `outcome` (labels and outcome),
 * never the arguments. An applied settings, persona or preset item may also hold `undo`, the values it replaced, which the
 * card's Undo writes back (read and checked by `readUndo`). Only the person's tap, their "auto-approve everything", or a
 * schedule they switched on to change app data decides a pending item, through `writeIrisCardOutcome`. The member holds
 * `full: true` when a limit refused a suggestion of that reply.
 *
 * Read rule: absent reads as no cards. A member that is not `v: 1`, whose items are not a list, or whose items carry a
 * missing, non-integer or repeated `n` reads as `newer`: shown read-only, never written, so no writer can address an
 * ambiguous item. An item with an unknown `tool` or target kind, or a malformed shape, reads as `unknown` and is carried
 * unchanged by every outcome write. A leaf: it imports only types and modules
 * without app state (`canonicalJson`, `utf8Length` and the setting keys).
 */

export const IRIS_CARDS_KEY = 'irisCards'
/** Bytes held back in the turn budget for each item, so an outcome write never forces a cut. */
export const IRIS_CARD_RESERVE_BYTES = 128

/** The advertised propose tools a card can hold. */
export const IRIS_CARD_TOOLS: readonly string[] = [
    'iris-propose-character-edit',
    'iris-propose-lorebook-edit',
    'iris-propose-regex-edit',
    'iris-propose-greeting-edit',
    'iris-propose-script-edit',
    'iris-propose-character-delete',
    'iris-propose-character-create',
    'iris-propose-settings-edit',
    'iris-propose-persona-edit',
    'iris-propose-module-edit',
    'iris-propose-module-lorebook-edit',
    'iris-propose-module-regex-edit',
    'iris-propose-preset-edit',
    'iris-propose-preset-regex-edit',
    'iris-propose-preset-template-edit',
]

export const IRIS_DELETE_TOOL = 'iris-propose-character-delete'
export const IRIS_CREATE_TOOL = 'iris-propose-character-create'
/** The tools whose card is about a character's life in the library, not a field of one; only the lifecycle sink path stores them. */
export const IRIS_LIFECYCLE_TOOLS: readonly string[] = [IRIS_DELETE_TOOL, IRIS_CREATE_TOOL]

export const IRIS_SETTINGS_TOOL = 'iris-propose-settings-edit'
export const IRIS_PERSONA_TOOL = 'iris-propose-persona-edit'
export const IRIS_MODULE_TOOL = 'iris-propose-module-edit'
export const IRIS_MODULE_LORE_TOOL = 'iris-propose-module-lorebook-edit'
export const IRIS_MODULE_REGEX_TOOL = 'iris-propose-module-regex-edit'
export const IRIS_PRESET_TOOL = 'iris-propose-preset-edit'
export const IRIS_PRESET_REGEX_TOOL = 'iris-propose-preset-regex-edit'
/** The tools whose card is about one module, and the tools whose card is about one preset. */
export const IRIS_MODULE_TOOLS: readonly string[] = [IRIS_MODULE_TOOL, IRIS_MODULE_LORE_TOOL, IRIS_MODULE_REGEX_TOOL]
export const IRIS_PRESET_TEMPLATE_TOOL = 'iris-propose-preset-template-edit'
export const IRIS_PRESET_TOOLS: readonly string[] = [IRIS_PRESET_TOOL, IRIS_PRESET_REGEX_TOOL, IRIS_PRESET_TEMPLATE_TOOL]
/** The tools whose card is about something other than a character (the app's settings, a persona, a module, a preset); only the owned sink path stores them. */
export const IRIS_OWNED_TOOLS: readonly string[] = [IRIS_SETTINGS_TOOL, IRIS_PERSONA_TOOL, ...IRIS_MODULE_TOOLS, ...IRIS_PRESET_TOOLS]

/** The tool arguments of a field suggestion that name a field, in apply order. */
const FIELD_ARGS: readonly string[] = ['name', 'description', 'greeting', 'replaceGlobalNote', 'backgroundEmbedding', 'creatorNotes']

/** The tool arguments of a settings suggestion that name a setting, in apply order, and of a persona suggestion that name a field. */
const SETTINGS_ARGS: readonly string[] = IRIS_SCALAR_SETTING_KEYS
const PERSONA_ARGS: readonly string[] = ['name', 'description', 'note']
/** The tool arguments of a module suggestion and of a preset suggestion that name a field, in apply order. */
const MODULE_ARGS: readonly string[] = ['name', 'description', 'backgroundEmbedding', 'customModuleToggle']
const PRESET_ARGS: readonly string[] = [
    'name', 'temperature', 'maxContext', 'maxResponse', 'frequencyPenalty', 'PresensePenalty', 'top_p', 'top_k', 'repetition_penalty',
    'min_p', 'top_a', 'mainPrompt', 'jailbreak', 'globalNote',
]

/**
 * Whom a card is about. A module card names the module by its id and `cha`, the chaId of a character that held the module when
 * the suggestion was made (the one the Open chip opens); a preset card names the preset by its id.
 */
export type IrisCardTarget =
    | { k: 'character', id: string } | { k: 'new-character' } | { k: 'settings' } | { k: 'persona', id: string }
    | { k: 'module', id: string, cha: string } | { k: 'preset', id: string }

/** A copy of `target` built by kind, so a target never carries a member its kind does not have (canonical JSON refuses `undefined`). */
function copyTarget(target: IrisCardTarget): IrisCardTarget {
    switch (target.k) {
        case 'character': return { k: 'character', id: target.id }
        case 'persona': return { k: 'persona', id: target.id }
        case 'module': return { k: 'module', id: target.id, cha: target.cha }
        case 'preset': return { k: 'preset', id: target.id }
        case 'settings': return { k: 'settings' }
        case 'new-character': return { k: 'new-character' }
    }
}

/** Why a schedule left a card pending; a closed set, so an unknown code reads as no reason. */
export const IRIS_LEFT_REASONS = ['changed', 'editor', 'busy', 'private', 'permission', 'undo', 'failed', 'overtaken'] as const
export type IrisLeftReason = (typeof IRIS_LEFT_REASONS)[number]

/** What a run stores for one suggestion. */
export interface IrisCardDraft {
    tool: string
    target: IrisCardTarget
    args: JsonObject
    fp: string
    /** The stamp of the character an unattended delete was suggested for (`characterStamp`). */
    stamp?: string
}

export interface PendingIrisItem extends IrisCardDraft {
    n: number
    state: 'pending'
    left?: IrisLeftReason
}

export type IrisDecidedState = 'applied' | 'partial' | 'refused' | 'stale' | 'discarded'
export type IrisItemOutcome = 'applied' | 'partial' | 'stale' | 'failed' | 'discarded' | 'not-open' | 'unusable'

const DECIDED_STATES: readonly string[] = ['applied', 'partial', 'refused', 'stale', 'discarded']
const ITEM_OUTCOMES: readonly string[] = ['applied', 'partial', 'stale', 'failed', 'discarded', 'not-open', 'unusable']

/**
 * The (state, outcome) pair each decision is stored as. An import throw or a refused apply is `refused/failed`; the
 * Apply-entry settle and the Discard of an unusable card are `refused/unusable`; the Discard of a changed card is `stale`.
 */
export const IRIS_DECISIONS = {
    applied: { state: 'applied', outcome: 'applied' },
    partial: { state: 'partial', outcome: 'partial' },
    stale: { state: 'stale', outcome: 'stale' },
    failed: { state: 'refused', outcome: 'failed' },
    unusable: { state: 'refused', outcome: 'unusable' },
    discarded: { state: 'discarded', outcome: 'discarded' },
} as const satisfies Record<string, { state: IrisDecidedState, outcome: IrisItemOutcome }>

export type IrisDecision = keyof typeof IRIS_DECISIONS

export interface DecidedIrisItem {
    n: number
    state: IrisDecidedState
    at: number
    tool: string
    target: IrisCardTarget
    parts: JsonObject
    outcome: IrisItemOutcome
    /** The values this applied card replaced, as stored; unchecked until `readUndo`. */
    undo?: JsonValue
}

export type IrisCardShape =
    | { kind: 'pending', n: number, item: PendingIrisItem }
    | { kind: 'decided', n: number, item: DecidedIrisItem }
    | { kind: 'unknown', n: number }

export type IrisCardsRead = { kind: 'none' } | { kind: 'newer' } | { kind: 'items', items: IrisCardShape[], full?: true }

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * The target of `tool`'s item: a create names a new character, the settings tool the settings, the persona tool one persona by
 * id, a module tool one module by id and `cha`, a preset tool one preset by id, every other tool an existing character; a
 * mismatched kind, or an `id` or `cha` that is not a non-empty string, reads as null.
 */
function readTarget(value: unknown, tool: string): IrisCardTarget | null {
    if (!isObject(value)) {
        return null
    }
    if (tool === IRIS_CREATE_TOOL) {
        return value.k === 'new-character' ? { k: 'new-character' } : null
    }
    if (tool === IRIS_SETTINGS_TOOL) {
        return value.k === 'settings' ? { k: 'settings' } : null
    }
    if (IRIS_MODULE_TOOLS.includes(tool)) {
        return value.k === 'module' && typeof value.id === 'string' && value.id !== '' && typeof value.cha === 'string' && value.cha !== '' ? { k: 'module', id: value.id, cha: value.cha } : null
    }
    const kind = tool === IRIS_PERSONA_TOOL ? 'persona' : IRIS_PRESET_TOOLS.includes(tool) ? 'preset' : 'character'
    return value.k === kind && typeof value.id === 'string' && value.id !== '' ? { k: kind, id: value.id } : null
}

function readShape(value: Record<string, unknown>, n: number): IrisCardShape {
    const target = typeof value.tool === 'string' ? readTarget(value.target, value.tool) : null
    if (typeof value.tool !== 'string' || !IRIS_CARD_TOOLS.includes(value.tool) || target === null) {
        return { kind: 'unknown', n }
    }
    if (value.state === 'pending') {
        if (!isObject(value.args) || typeof value.fp !== 'string' || value.fp === '') {
            return { kind: 'unknown', n }
        }
        const left = IRIS_LEFT_REASONS.find((reason) => reason === value.left)
        return {
            kind: 'pending',
            n,
            item: {
                n, state: 'pending', tool: value.tool, target, args: value.args as JsonObject, fp: value.fp,
                ...(typeof value.stamp === 'string' && value.stamp !== '' ? { stamp: value.stamp } : {}),
                ...(left === undefined ? {} : { left }),
            },
        }
    }
    if (typeof value.state === 'string' && DECIDED_STATES.includes(value.state)) {
        if (typeof value.at !== 'number' || !Number.isFinite(value.at) || !isObject(value.parts) || typeof value.outcome !== 'string' || !ITEM_OUTCOMES.includes(value.outcome)) {
            return { kind: 'unknown', n }
        }
        return {
            kind: 'decided',
            n,
            item: {
                n, state: value.state as IrisDecidedState, at: value.at, tool: value.tool, target, parts: value.parts as JsonObject, outcome: value.outcome as IrisItemOutcome,
                ...(value.undo === undefined ? {} : { undo: value.undo as JsonValue }),
            },
        }
    }
    return { kind: 'unknown', n }
}

/** The items of a stored turn. Never throws. */
export function readIrisCardShapes(turn: Turn): IrisCardsRead {
    try {
        if (!Object.hasOwn(turn, IRIS_CARDS_KEY)) {
            return { kind: 'none' }
        }
        const member = turn[IRIS_CARDS_KEY]
        if (!isObject(member) || member.v !== 1 || !Array.isArray(member.items)) {
            return { kind: 'newer' }
        }
        const items: IrisCardShape[] = []
        const seen = new Set<number>()
        for (const raw of member.items as unknown[]) {
            if (!isObject(raw)) {
                return { kind: 'newer' }
            }
            const n = raw.n
            if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || seen.has(n)) {
                return { kind: 'newer' }
            }
            seen.add(n)
            items.push(readShape(raw, n))
        }
        return { kind: 'items', items, ...(member.full === true ? { full: true as const } : {}) }
    } catch {
        return { kind: 'newer' }
    }
}

/**
 * The member a run stores: every draft numbered 1..k and written `pending`, whatever the run's own copy says. `full` marks
 * a reply in which a limit refused a suggestion.
 */
export function irisCardsMember(drafts: readonly IrisCardDraft[], full = false): JsonObject {
    return {
        v: 1,
        items: drafts.map((draft, index): JsonObject => ({
            n: index + 1, state: 'pending', tool: draft.tool, target: copyTarget(draft.target), args: draft.args, fp: draft.fp,
            ...(draft.stamp === undefined ? {} : { stamp: draft.stamp }),
        })),
        ...(full ? { full: true } : {}),
    }
}

/** The canonical text of one draft as a turn stores it; two suggestions are the same one when their texts are equal. */
export function irisCardText(draft: IrisCardDraft): string {
    return canonicalJson({ n: 1, state: 'pending', tool: draft.tool, target: draft.target, args: draft.args, fp: draft.fp, ...(draft.stamp === undefined ? {} : { stamp: draft.stamp }) })
}

/** The canonical bytes one draft takes in a turn. */
export function irisCardBytes(draft: IrisCardDraft): number {
    return utf8Length(irisCardText(draft))
}

/** The drafts of a stored member whose items are all pending (`irisCardsMember` of a run), and its `full` mark. */
export function draftsOfMember(member: JsonObject): { drafts: IrisCardDraft[], full: boolean } {
    const read = readIrisCardShapes({ id: '', role: 'assistant', content: '', at: 0, [IRIS_CARDS_KEY]: member })
    if (read.kind !== 'items') {
        return { drafts: [], full: false }
    }
    const drafts = read.items.flatMap((shape): IrisCardDraft[] => shape.kind !== 'pending' ? [] : [{
        tool: shape.item.tool, target: shape.item.target, args: shape.item.args, fp: shape.item.fp,
        ...(shape.item.stamp === undefined ? {} : { stamp: shape.item.stamp }),
    }])
    return { drafts, full: read.full === true }
}

/** The reserve a turn's items hold back from its budget; zero for a turn without readable items. */
export function irisCardReserve(turn: Turn): number {
    const read = readIrisCardShapes(turn)
    return read.kind === 'items' ? read.items.length * IRIS_CARD_RESERVE_BYTES : 0
}

/** The pending items of every assistant turn of `conversation`. */
export function pendingCount(conversation: Conversation): number {
    return pendingCountOf(conversation)
}

/** The pending items of `conversation`; only those of `tool` when it is given. */
export function pendingCountOf(conversation: Conversation, tool?: string): number {
    let count = 0
    for (const turn of conversation.turns) {
        if (turn.role !== 'assistant') {
            continue
        }
        const read = readIrisCardShapes(turn)
        if (read.kind === 'items') {
            count += read.items.filter((item) => item.kind === 'pending' && (tool === undefined || item.item.tool === tool)).length
        }
    }
    return count
}

/** The language-neutral parts of a suggestion, computed from its arguments. */
export function partsOf(tool: string, args: JsonObject): JsonObject {
    if (tool === 'iris-propose-character-edit') {
        const fields: JsonValue[] = []
        for (const arg of FIELD_ARGS) {
            if (args[arg] === undefined) {
                continue
            }
            const given = args[arg]
            const language = arg === 'creatorNotes' && isObject(given) && typeof given.language === 'string' && given.language !== '' ? given.language : 'en'
            fields.push(arg === 'creatorNotes' ? { arg, language } : { arg })
        }
        return { fields }
    }
    if (tool === 'iris-propose-script-edit') {
        const count = (key: string): number => (Array.isArray(args[key]) ? (args[key] as unknown[]).length : 0)
        return { lua: typeof args.lua === 'string', count: count('edit') + count('add') + count('delete') }
    }
    if (tool === IRIS_SETTINGS_TOOL) {
        const keys: JsonValue[] = SETTINGS_ARGS.filter((arg) => args[arg] !== undefined)
        const count = (key: string): number => (Array.isArray(args[key]) ? (args[key] as unknown[]).length : 0)
        return { keys, on: count('enableModules'), off: count('disableModules') }
    }
    if (tool === IRIS_PERSONA_TOOL) {
        return { persona: PERSONA_ARGS.filter((arg) => args[arg] !== undefined) }
    }
    if (tool === IRIS_MODULE_TOOL) {
        return { module: MODULE_ARGS.filter((arg) => args[arg] !== undefined) }
    }
    if (tool === IRIS_PRESET_TOOL) {
        return { preset: PRESET_ARGS.filter((arg) => args[arg] !== undefined) }
    }
    if (tool === IRIS_PRESET_TEMPLATE_TOOL) {
        return { list: 'promptTemplate', count: Array.isArray(args.changes) ? args.changes.length : 0 }
    }
    if (tool === IRIS_MODULE_LORE_TOOL || tool === IRIS_MODULE_REGEX_TOOL || tool === IRIS_PRESET_REGEX_TOOL) {
        return { list: tool === IRIS_MODULE_LORE_TOOL ? 'globalLore' : 'customscript', count: Array.isArray(args.changes) ? args.changes.length : 0 }
    }
    if (tool === IRIS_DELETE_TOOL) {
        return {}
    }
    if (tool === IRIS_CREATE_TOOL) {
        return { lore: Array.isArray(args.lorebook) ? args.lorebook.length : 0 }
    }
    const list = tool === 'iris-propose-lorebook-edit' ? 'globalLore' : tool === 'iris-propose-regex-edit' ? 'customscript' : 'alternateGreetings'
    return { list, count: Array.isArray(args.changes) ? args.changes.length : 0 }
}

/**
 * The single values a card sets, each prefixed with what owns it; null for a tool that edits a list or a script, creates or
 * deletes. Two cards that share one of them set the same value.
 */
export function singleParts(item: Pick<IrisCardDraft, 'tool' | 'target' | 'args'>): string[] | null {
    const { tool, target, args } = item
    const parts = partsOf(tool, args)
    const owned = (owner: string, names: JsonValue | undefined): string[] => (Array.isArray(names) ? names.map((name) => `${owner}:${String(name)}`) : [])
    if (tool === 'iris-propose-character-edit' && target.k === 'character') {
        const fields = Array.isArray(parts.fields) ? parts.fields : []
        return fields.flatMap((field) => isObject(field)
            ? [`character:${target.id}:${String(field.arg)}${field.arg === 'creatorNotes' ? `:${String(field.language)}` : ''}`]
            : [])
    }
    if (tool === IRIS_PERSONA_TOOL && target.k === 'persona') {
        return owned(`persona:${target.id}`, parts.persona)
    }
    if (tool === IRIS_SETTINGS_TOOL) {
        const ids = (value: JsonValue | undefined): JsonValue[] => (Array.isArray(value) ? value : [])
        return [...owned('settings', parts.keys), ...owned('settings:module', [...ids(args.enableModules), ...ids(args.disableModules)])]
    }
    if (tool === IRIS_MODULE_TOOL && target.k === 'module') {
        return owned(`module:${target.id}`, parts.module)
    }
    if (tool === IRIS_PRESET_TOOL && target.k === 'preset') {
        return owned(`preset:${target.id}`, parts.preset)
    }
    return null
}

/**
 * The decided form of a pending item: the tool, target, `parts` and the pair for `decision`, with no `args`, no `fp` and
 * none of the item's extra members. `undo` is kept only on `applied`.
 */
export function decidedItem(pending: PendingIrisItem, decision: IrisDecision, at: number, extra?: { created?: string, undo?: JsonValue }): DecidedIrisItem {
    const pair = IRIS_DECISIONS[decision]
    const parts = partsOf(pending.tool, pending.args)
    if (pending.tool === IRIS_CREATE_TOOL && pair.outcome === 'applied' && extra?.created !== undefined) {
        parts.created = extra.created
    }
    return {
        n: pending.n,
        state: pair.state,
        at,
        tool: pending.tool,
        target: copyTarget(pending.target),
        parts,
        outcome: pair.outcome,
        ...(pair.outcome === 'applied' && extra?.undo !== undefined ? { undo: extra.undo } : {}),
    }
}
