/**
 * What an Iris suggestion may write into a trigger list: row and element checks against the editors' own types, the
 * carry rule for stored elements Iris may keep but never create, the rename caller check, and the planned lists a card
 * produces. Pure; loaded only by dynamic import.
 */
import { toPlainJson } from '../storage/store2/codec/normalize'
import { KNOWN_V2_TYPES, V1_EFFECT_TYPES } from '../studio/assets/referenceTargets'
import { v1ConditionTypeTemplate, v1EffectTypeTemplate } from '../studio/edit/triggerTemplates'
import { V1_CONDITION_TYPES, V1_EFFECT_TYPES_ORDERED, V1_ROW_TYPE_OPTIONS } from '../studio/edit/triggerV1Specs'
import { V2_DEFAULT_TYPES, v2DefaultEffect } from '../studio/edit/triggerV2Defaults'
import type { LiveReader } from '../studio/history/historyModel'
import { canonicalJson, fieldValueFits, readObjField } from '../studio/history/objectListOps'
import { isSeamHoldable, type ScriptMode } from '../studio/scriptMode'
import type { IrisScriptFields, IrisScriptMode } from './irisScriptKind'
import { COMMENT_MAX, ELEMENTS_MAX } from './irisScriptCaps'

type Row = Record<string, unknown>
type Flavour = 'v1' | 'v2'
export type RowCheck = { ok: true, fields: IrisScriptFields } | { ok: false, error: string }

const ROW_KEYS = ['comment', 'type', 'conditions', 'effect'] as const
const V1_ROW_TYPES: readonly string[] = V1_ROW_TYPE_OPTIONS.map((option) => option.value)
const V2_ROW_TYPES: readonly string[] = ['start', 'manual', 'output', 'input', 'display', 'request']
const V2_TYPES: ReadonlySet<string> = new Set(KNOWN_V2_TYPES)
/** First effects that make a row run code or rules by themselves; they are only ever kept where they already stood. */
const HEAD_TYPES: readonly string[] = ['triggerlua', 'triggercode', 'v2Header']

/**
 * Whether the character's Low Level Access reads as on, by the engine's truthiness and Studio's switch: any stored
 * truthy value, a foreign-typed one included.
 */
export function lowLevelOn(reader: LiveReader): boolean {
    const reading = reader.field('lowLevelAccessFix')
    return reading.had === false ? false : Boolean(reading.value)
}

function isFlat(element: Row): boolean {
    return Object.values(element).every((value) => typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)))
}

function typeOf(element: unknown): string | null {
    return isSeamHoldable(element) && typeof element.type === 'string' ? element.type : null
}

/** Names the keys of `template` that `element` lacks or holds with another kind of value; null when none. */
function templateProblem(element: Row, template: object): string | null {
    const wrong = Object.entries(template).filter(([key, value]) => !Object.hasOwn(element, key) || typeof element[key] !== typeof value).map(([key]) => key)
    return wrong.length === 0 ? null : `needs ${wrong.map((key) => `"${key}"`).join(', ')} with the right kind of value`
}

/** Why `element` is not an element Iris may create in a list of `flavour`; null when it is. */
function newEffectProblem(element: unknown, flavour: Flavour): string | null {
    if (!isSeamHoldable(element) || !isFlat(element)) {
        return 'must be an object of text, number and true/false values only'
    }
    const type = typeOf(element)
    if (type === null) {
        return 'has no "type"'
    }
    if (flavour === 'v1') {
        const known = V1_EFFECT_TYPES_ORDERED.find((candidate) => candidate === type)
        return known === undefined ? `has the type "${type}", which Iris cannot add to a V1 trigger` : templateProblem(element, v1EffectTypeTemplate(known))
    }
    if (type === 'v2EndIndent') {
        if (templateProblem(element, { indent: 0 }) !== null) {
            return 'needs "indent" with a number'
        }
        if (Object.hasOwn(element, 'endOfLoop') && typeof element.endOfLoop !== 'boolean') {
            return '"endOfLoop" must be true or false'
        }
    } else {
        const known = V2_DEFAULT_TYPES.find((candidate) => candidate === type)
        if (known === undefined) {
            return `has the type "${type}", which Iris cannot add to a V2 trigger`
        }
        const problem = templateProblem(element, v2DefaultEffect(known))
        if (problem !== null) {
            return problem
        }
    }
    const indent = element.indent
    return typeof indent === 'number' && Number.isInteger(indent) && indent >= 0 ? null : '"indent" must be a whole number from 0'
}

function newConditionProblem(element: unknown): string | null {
    if (!isSeamHoldable(element) || !isFlat(element)) {
        return 'must be an object of text, number and true/false values only'
    }
    const type = typeOf(element)
    const known = type === null ? undefined : V1_CONDITION_TYPES.find((candidate) => candidate === type)
    return known === undefined ? `has the type "${String(type)}", which Iris cannot add to a condition` : templateProblem(element, v1ConditionTypeTemplate(known))
}

/**
 * Whether the elements of `next` that `needsCarry` marks each match a distinct element of `stored`, in the stored
 * order. Returns the index of the first element that does not, or -1.
 */
function firstUncarried(next: readonly unknown[], stored: readonly unknown[], needsCarry: (index: number) => boolean): number {
    const storedText = stored.map((element) => canonicalJson(element))
    let from = 0
    for (let i = 0; i < next.length; i++) {
        if (!needsCarry(i)) {
            continue
        }
        const text = canonicalJson(next[i])
        let at = -1
        if (text !== null) {
            for (let j = from; j < storedText.length; j++) {
                if (storedText[j] === text) {
                    at = j
                    break
                }
            }
        }
        if (at < 0) {
            return i
        }
        from = at + 1
    }
    return -1
}

/** The flavour a row of a Lua list takes from its content, or null for a row that mixes V1 and V2 effects. */
export function luaRowFlavour(effect: readonly unknown[], type: unknown): Flavour | null {
    const types = effect.map(typeOf)
    const hasV2 = types.some((name) => name !== null && V2_TYPES.has(name))
    const hasV1 = types.some((name) => name !== null && V1_EFFECT_TYPES.has(name))
    if (hasV1 && hasV2) {
        return null
    }
    if (hasV2 || (effect.length === 0 && (type === 'display' || type === 'request'))) {
        return 'v2'
    }
    return 'v1'
}

/** Whether `row` holds exactly the four keys of a proposed row. */
export function rowKeysProblem(row: unknown): string | null {
    if (!isSeamHoldable(row)) {
        return 'A trigger must be an object.'
    }
    const keys = Object.keys(row)
    const extra = keys.filter((key) => !(ROW_KEYS as readonly string[]).includes(key))
    if (extra.length > 0) {
        return `A trigger may hold only comment, type, conditions and effect; "${extra[0]}" is not allowed.`
    }
    const missing = ROW_KEYS.filter((key) => !Object.hasOwn(row, key))
    return missing.length > 0 ? `A trigger needs "${missing[0]}".` : null
}

/**
 * Checks one proposed row against the stored row it replaces (`stored`, null for an add) in a list of `list`. Elements
 * Iris creates must be known types holding every key of the editor's own default for the type; an element it may not
 * create is accepted only when it is carried over from the stored row, once and in order.
 */
export function checkRow(row: unknown, list: IrisScriptMode, stored: Row | null): RowCheck {
    const keys = rowKeysProblem(row)
    if (keys !== null) {
        return { ok: false, error: keys }
    }
    if (!isSeamHoldable(row)) {
        return { ok: false, error: 'A trigger must be an object.' }
    }
    const { comment, type, conditions, effect } = row
    if (typeof comment !== 'string' || typeof type !== 'string' || !Array.isArray(conditions) || !Array.isArray(effect)) {
        return { ok: false, error: 'A trigger needs a comment and a type as text, and conditions and effect as lists.' }
    }
    if (conditions.length > ELEMENTS_MAX || effect.length > ELEMENTS_MAX) {
        return { ok: false, error: `A trigger holds at most ${ELEMENTS_MAX} conditions and ${ELEMENTS_MAX} effects.` }
    }
    const same = (field: (typeof ROW_KEYS)[number]): boolean =>
        stored !== null && Object.hasOwn(stored, field) && canonicalJson(stored[field]) === canonicalJson(row[field])
    if (stored !== null) {
        for (const field of ROW_KEYS) {
            if (same(field)) {
                continue
            }
            const reading = readObjField(stored, field, 'trigger')
            if (reading === null || !fieldValueFits('trigger', field, reading)) {
                return { ok: false, error: `The stored "${field}" of this trigger is not in a form Iris can replace.` }
            }
        }
    }
    if (!same('comment') && (comment.length > COMMENT_MAX || /[\r\n]/.test(comment))) {
        return { ok: false, error: `A comment must be one line of at most ${COMMENT_MAX} characters.` }
    }
    let flavour: Flavour | null
    if (list === 'lua') {
        flavour = luaRowFlavour(effect, type)
        if (flavour === null) {
            return { ok: false, error: 'A trigger cannot mix V1 and V2 effects.' }
        }
    } else {
        flavour = list
    }
    if (!same('type') && !(flavour === 'v1' ? V1_ROW_TYPES : V2_ROW_TYPES).includes(type)) {
        return { ok: false, error: `"${type}" is not a trigger type of this list.` }
    }
    const storedConditions: readonly unknown[] = stored !== null && Array.isArray(stored.conditions) ? stored.conditions : []
    const storedEffects: readonly unknown[] = stored !== null && Array.isArray(stored.effect) ? stored.effect : []
    if (flavour === 'v2') {
        if (canonicalJson(conditions) !== canonicalJson(stored === null ? [] : storedConditions)) {
            return { ok: false, error: 'The conditions of a V2 trigger cannot be changed from Iris.' }
        }
    } else {
        const kept = conditions.map((element) => newConditionProblem(element) === null)
        const bad = firstUncarried(conditions, storedConditions, (i) => !kept[i])
        if (bad >= 0) {
            return { ok: false, error: `Condition ${bad + 1} ${newConditionProblem(conditions[bad]) ?? 'is not carried over from the stored trigger'}.` }
        }
    }
    const created = effect.map((element) => newEffectProblem(element, flavour) === null)
    const head = typeOf(effect[0])
    if (head !== null && HEAD_TYPES.includes(head) && canonicalJson(effect[0]) !== canonicalJson(storedEffects[0])) {
        return { ok: false, error: `A "${head}" effect cannot be the first effect of a trigger unless it already was.` }
    }
    const bad = firstUncarried(effect, storedEffects, (i) => !created[i])
    if (bad >= 0) {
        const why = newEffectProblem(effect[bad], flavour)
        return { ok: false, error: `Effect ${bad + 1} ${why ?? 'is not carried over from the stored trigger'}; Iris keeps stored effects it cannot create only in their stored place.` }
    }
    const plainConditions = toPlainJson(conditions)
    const plainEffect = toPlainJson(effect)
    if (!Array.isArray(plainConditions) || !Array.isArray(plainEffect)) {
        return { ok: false, error: 'This trigger cannot be stored.' }
    }
    return { ok: true, fields: { comment, type, conditions: plainConditions, effect: plainEffect } }
}

/** What `renameCallerProblems` and `planLists` read of a change. */
export type PlannedChange = { op: 'lua' | 'edit' | 'add' | 'delete', index: number, fields: IrisScriptFields | null, code: string | null }

const CLASS_ORDER = { lua: 0, edit: 1, delete: 2, add: 3 } as const

/** The apply order of a card: the Lua code, edits by ascending index, deletes by descending index, then adds as given. */
export function orderChanges<T extends { op: PlannedChange['op'], index: number }>(changes: readonly T[]): T[] {
    return changes
        .map((change, at) => ({ change, at }))
        .sort((a, b) => {
            const byClass = CLASS_ORDER[a.change.op] - CLASS_ORDER[b.change.op]
            if (byClass !== 0) {
                return byClass
            }
            if (a.change.op === 'edit') {
                return a.change.index - b.change.index
            }
            if (a.change.op === 'delete') {
                return b.change.index - a.change.index
            }
            return a.at - b.at
        })
        .map((entry) => entry.change)
}

/**
 * The list before the card (`P0`) and after each change in apply order. An edit keeps the stored row's other keys and
 * their order; an add is the four keys in the row's own order.
 */
export function planLists(rows: readonly unknown[], changes: readonly PlannedChange[]): unknown[][] {
    const lists: unknown[][] = [rows.slice()]
    for (const change of orderChanges(changes)) {
        const next = lists[lists.length - 1].slice()
        if (change.op === 'lua') {
            const row = next[0]
            const effect = isSeamHoldable(row) && Array.isArray(row.effect) ? row.effect : []
            const head: unknown = effect[0]
            if (isSeamHoldable(row) && isSeamHoldable(head)) {
                next[0] = { ...row, effect: [{ ...head, code: change.code }, ...effect.slice(1)] }
            }
        } else if (change.op === 'edit' && change.fields !== null) {
            const row = next[change.index]
            if (isSeamHoldable(row)) {
                next[change.index] = { ...row, ...change.fields }
            }
        } else if (change.op === 'delete') {
            next.splice(change.index, 1)
        } else if (change.op === 'add' && change.fields !== null) {
            next.push({ comment: change.fields.comment, type: change.fields.type, conditions: change.fields.conditions, effect: change.fields.effect })
        }
        lists.push(next)
    }
    return lists
}

function callsTrigger(row: unknown, name: string): boolean {
    return isSeamHoldable(row) && Array.isArray(row.effect) && row.effect.some((element: unknown) => isSeamHoldable(element) && element.type === 'v2RunTrigger' && element.target === name)
}

/**
 * The rows that call a renamed V2-flavour trigger by its old name and are neither deleted nor edited away from it on the
 * same card, so a rename never changes a row the card does not show. An unnamed trigger has no name to call.
 */
export function renameCallerProblems(rows: readonly unknown[], mode: ScriptMode, changes: readonly PlannedChange[]): string[] {
    if (mode !== 'v2' && mode !== 'lua') {
        return []
    }
    const deleted = new Set(changes.filter((change) => change.op === 'delete').map((change) => change.index))
    const edited = new Map(changes.filter((change) => change.op === 'edit' && change.fields !== null).map((change) => [change.index, change.fields] as const))
    const problems: string[] = []
    for (const change of changes) {
        if (change.op !== 'edit' || change.fields === null) {
            continue
        }
        const stored = rows[change.index]
        if (!isSeamHoldable(stored) || typeof stored.comment !== 'string' || stored.comment === '' || stored.comment === change.fields.comment) {
            continue
        }
        if (mode === 'lua' && luaRowFlavour(Array.isArray(stored.effect) ? stored.effect : [], stored.type) !== 'v2') {
            continue
        }
        const old = stored.comment
        for (let j = 1; j < rows.length; j++) {
            if (!callsTrigger(rows[j], old) || deleted.has(j)) {
                continue
            }
            const fields = edited.get(j)
            if (fields !== undefined && fields !== null && !callsTrigger(fields, old)) {
                continue
            }
            problems.push(`Trigger ${j} still runs "${old}", which this card renames. Edit or delete that trigger on the same card.`)
        }
    }
    return problems
}
