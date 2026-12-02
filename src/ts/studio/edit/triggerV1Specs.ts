// What the V1 trigger editor shows and writes, as data and pure helpers: the field specs of the four condition types and
// the fifteen V1 effect types in classic's order, the warning rules, the select helper for stored values the options do
// not list, and the array helpers each action turns into one `buildV1Array` step. Pure: no DBState, no I/O, and the
// process and language modules are imported as types only. Every array helper returns a fresh array and never touches
// its input; none of them reads or writes `indent`.
import type { languageEnglish } from '../../../lang/en'
import type { triggerCondition, triggerEffect, triggerEffectV1, triggerscript } from '../../process/triggers'
import { V1_EFFECT_TYPES } from '../assets/referenceTargets'
import type { StringKeyOf } from '../history/fieldRegistry'
import { isSeamHoldable, liveSpanOf } from '../scriptMode'
import { v1ConditionTemplate, v1ConditionTypeTemplate, v1EffectTemplate, v1EffectTypeTemplate } from './triggerTemplates'

/** A label of the language table that is one string; a missing key fails the type check. */
export type V1LabelKey = StringKeyOf<typeof languageEnglish>

export type V1FieldKind = 'text' | 'varName' | 'longText' | 'enum' | 'number'

export interface V1Option {
    readonly value: string
    readonly labelKey: V1LabelKey
}

export interface V1Field {
    readonly key: string
    readonly kind: V1FieldKind
    readonly labelKey: V1LabelKey
    readonly options?: readonly V1Option[]
    /** The field is hidden only while the element's `key` is a string equal to one of `values`. */
    readonly hiddenWhen?: { readonly key: string; readonly values: readonly string[] }
    /** A key of `language.help` said under the field. */
    readonly help?: string
}

export interface V1Spec {
    readonly labelKey: V1LabelKey
    readonly fields: readonly V1Field[]
}

export type V1ConditionType = triggerCondition['type']
export type V1EffectType = triggerEffectV1['type']
export type V1List = 'conditions' | 'effect'

// ---------------------------------------------------------------- rows

export const V1_ROW_TYPE_OPTIONS: readonly V1Option[] = [
    { value: 'start', labelKey: 'triggerStart' },
    { value: 'output', labelKey: 'triggerOutput' },
    { value: 'input', labelKey: 'triggerInput' },
    { value: 'manual', labelKey: 'triggerManual' },
]

export const V1_ROW_COMMENT_FIELD: V1Field = { key: 'comment', kind: 'text', labelKey: 'name' }
export const V1_ROW_TYPE_FIELD: V1Field = { key: 'type', kind: 'enum', labelKey: 'type', options: V1_ROW_TYPE_OPTIONS }

// ---------------------------------------------------------------- conditions

export const V1_CONDITION_TYPES: readonly V1ConditionType[] = ['value', 'exists', 'var', 'chatindex']

export const V1_CONDITION_TYPE_FIELD: V1Field = {
    key: 'type',
    kind: 'enum',
    labelKey: 'type',
    options: [
        { value: 'value', labelKey: 'ifValue' },
        { value: 'exists', labelKey: 'triggerCondExists' },
        { value: 'var', labelKey: 'triggerCondVar' },
        { value: 'chatindex', labelKey: 'ifChatIndex' },
    ],
}

const OPERATOR_OPTIONS: readonly V1Option[] = [
    { value: 'true', labelKey: 'truthy' },
    { value: '=', labelKey: 'equal' },
    { value: '!=', labelKey: 'notEqual' },
    { value: '>', labelKey: 'greater' },
    { value: '<', labelKey: 'less' },
    { value: '>=', labelKey: 'greaterEqual' },
    { value: '<=', labelKey: 'lessEqual' },
    { value: 'null', labelKey: 'isNull' },
]

const CONDITION_OPERATOR: V1Field = { key: 'operator', kind: 'enum', labelKey: 'operator', options: OPERATOR_OPTIONS }
const CONDITION_VALUE: V1Field = { key: 'value', kind: 'longText', labelKey: 'value', hiddenWhen: { key: 'operator', values: ['null', 'true'] } }

export const V1_CONDITION_SPECS: Readonly<Record<V1ConditionType, V1Spec>> = {
    value: {
        labelKey: 'ifValue',
        fields: [{ key: 'var', kind: 'longText', labelKey: 'ifValue' }, CONDITION_OPERATOR, CONDITION_VALUE],
    },
    exists: {
        labelKey: 'triggerCondExists',
        fields: [
            {
                key: 'type2',
                kind: 'enum',
                labelKey: 'triggerMatchMode',
                options: [
                    { value: 'loose', labelKey: 'triggerMatchLoose' },
                    { value: 'strict', labelKey: 'triggerMatchStrict' },
                    { value: 'regex', labelKey: 'triggerMatchRegex' },
                ],
            },
            { key: 'value', kind: 'longText', labelKey: 'value' },
            { key: 'depth', kind: 'number', labelKey: 'searchDepth' },
        ],
    },
    var: {
        labelKey: 'triggerCondVar',
        fields: [{ key: 'var', kind: 'varName', labelKey: 'varableName' }, CONDITION_OPERATOR, CONDITION_VALUE],
    },
    chatindex: {
        labelKey: 'ifChatIndex',
        fields: [CONDITION_OPERATOR, CONDITION_VALUE],
    },
}

/** The spec of a condition type, or null for any other value. */
export function v1ConditionSpec(type: unknown): V1Spec | null {
    const known = V1_CONDITION_TYPES.find((candidate) => candidate === type)
    return known === undefined ? null : V1_CONDITION_SPECS[known]
}

/** Whether a field shows for an element: an unknown, missing or non-string controlling value never hides it. */
export function v1FieldShown(field: V1Field, element: Readonly<Record<string, unknown>>): boolean {
    const rule = field.hiddenWhen
    if (rule === undefined) return true
    const controlling = element[rule.key]
    return !(typeof controlling === 'string' && rule.values.includes(controlling))
}

export type V1ConditionView =
    | { kind: 'spec'; type: V1ConditionType; element: Record<string, unknown> }
    | { kind: 'other'; typeText: string }
    | { kind: 'json' }

function jsonTextOf(value: unknown): string {
    try {
        return JSON.stringify(value) ?? ''
    } catch {
        return ''
    }
}

/** How a condition element is shown: a known type with fields, another type as text, or a non-object as JSON. */
export function v1ConditionView(element: unknown): V1ConditionView {
    if (!isSeamHoldable(element)) return { kind: 'json' }
    const type = element.type
    const known = typeof type === 'string' ? V1_CONDITION_TYPES.find((candidate) => candidate === type) : undefined
    if (known !== undefined) return { kind: 'spec', type: known, element }
    return { kind: 'other', typeText: typeof type === 'string' ? type : type === undefined ? '' : jsonTextOf(type) }
}

// ---------------------------------------------------------------- effects

const PROMPT_HELP = 'triggerLLMPrompt'

export const V1_EFFECT_TYPES_ORDERED: readonly V1EffectType[] = [
    'setvar', 'impersonate', 'command', 'systemprompt', 'stop', 'runtrigger', 'runLLM', 'checkSimilarity', 'showAlert',
    'sendAIprompt', 'extractRegex', 'runImgGen', 'cutchat', 'modifychat', 'runAxLLM',
]

export const V1_EFFECT_TYPE_FIELD: V1Field = {
    key: 'type',
    kind: 'enum',
    labelKey: 'type',
    options: [
        { value: 'setvar', labelKey: 'triggerEffSetVar' },
        { value: 'impersonate', labelKey: 'triggerEffImperson' },
        { value: 'command', labelKey: 'triggerEffCommand' },
        { value: 'systemprompt', labelKey: 'triggerEffSysPrompt' },
        { value: 'stop', labelKey: 'triggerEffStop' },
        { value: 'runtrigger', labelKey: 'triggerEffRunTrigger' },
        { value: 'runLLM', labelKey: 'triggerEffRunLLM' },
        { value: 'checkSimilarity', labelKey: 'triggerEffCheckSim' },
        { value: 'showAlert', labelKey: 'triggerEffShowAlert' },
        { value: 'sendAIprompt', labelKey: 'triggerEffectSendAI' },
        { value: 'extractRegex', labelKey: 'extractRegex' },
        { value: 'runImgGen', labelKey: 'runImgGen' },
        { value: 'cutchat', labelKey: 'cutChat' },
        { value: 'modifychat', labelKey: 'modifyChat' },
        { value: 'runAxLLM', labelKey: 'triggerEffRunAxLLM' },
    ],
}

const RESULT_VAR: V1Field = { key: 'inputVar', kind: 'varName', labelKey: 'resultStoredVar' }
const VALUE_LONG: V1Field = { key: 'value', kind: 'longText', labelKey: 'value' }

export const V1_EFFECT_SPECS: Readonly<Record<V1EffectType, V1Spec>> = {
    systemprompt: {
        labelKey: 'triggerEffSysPrompt',
        fields: [
            {
                key: 'location',
                kind: 'enum',
                labelKey: 'location',
                options: [
                    { value: 'start', labelKey: 'promptstart' },
                    { value: 'historyend', labelKey: 'historyend' },
                    { value: 'promptend', labelKey: 'promptend' },
                ],
            },
            VALUE_LONG,
        ],
    },
    setvar: {
        labelKey: 'triggerEffSetVar',
        fields: [
            { key: 'var', kind: 'varName', labelKey: 'varableName' },
            {
                key: 'operator',
                kind: 'enum',
                labelKey: 'operator',
                options: [
                    { value: '=', labelKey: 'TriggerSetToVar' },
                    { value: '+=', labelKey: 'TriggerAddToVar' },
                    { value: '-=', labelKey: 'TriggerSubToVar' },
                    { value: '*=', labelKey: 'TriggerMulToVar' },
                    { value: '/=', labelKey: 'TriggerDivToVar' },
                ],
            },
            VALUE_LONG,
        ],
    },
    impersonate: {
        labelKey: 'triggerEffImperson',
        fields: [
            {
                key: 'role',
                kind: 'enum',
                labelKey: 'role',
                options: [
                    { value: 'user', labelKey: 'user' },
                    { value: 'char', labelKey: 'character' },
                ],
            },
            VALUE_LONG,
        ],
    },
    command: { labelKey: 'triggerEffCommand', fields: [VALUE_LONG] },
    stop: { labelKey: 'triggerEffStop', fields: [] },
    runtrigger: { labelKey: 'triggerEffRunTrigger', fields: [{ key: 'value', kind: 'text', labelKey: 'name' }] },
    runLLM: {
        labelKey: 'triggerEffRunLLM',
        fields: [{ key: 'value', kind: 'longText', labelKey: 'prompt', help: PROMPT_HELP }, RESULT_VAR],
    },
    runAxLLM: {
        labelKey: 'triggerEffRunAxLLM',
        fields: [{ key: 'value', kind: 'longText', labelKey: 'prompt', help: PROMPT_HELP }, RESULT_VAR],
    },
    checkSimilarity: {
        labelKey: 'triggerEffCheckSim',
        fields: [{ key: 'source', kind: 'longText', labelKey: 'prompt' }, VALUE_LONG, RESULT_VAR],
    },
    showAlert: {
        labelKey: 'triggerEffShowAlert',
        fields: [
            {
                key: 'alertType',
                kind: 'enum',
                labelKey: 'type',
                options: [
                    { value: 'normal', labelKey: 'normal' },
                    { value: 'error', labelKey: 'error' },
                    { value: 'input', labelKey: 'input' },
                    { value: 'select', labelKey: 'select' },
                ],
            },
            VALUE_LONG,
            RESULT_VAR,
        ],
    },
    sendAIprompt: { labelKey: 'triggerEffectSendAI', fields: [] },
    extractRegex: {
        labelKey: 'extractRegex',
        fields: [
            VALUE_LONG,
            { key: 'regex', kind: 'text', labelKey: 'regex' },
            { key: 'flags', kind: 'text', labelKey: 'flags' },
            { key: 'result', kind: 'text', labelKey: 'resultFormat' },
            RESULT_VAR,
        ],
    },
    runImgGen: {
        labelKey: 'runImgGen',
        fields: [{ key: 'value', kind: 'longText', labelKey: 'prompt' }, { key: 'negValue', kind: 'longText', labelKey: 'negPrompt' }, RESULT_VAR],
    },
    cutchat: {
        labelKey: 'cutChat',
        fields: [{ key: 'start', kind: 'text', labelKey: 'start' }, { key: 'end', kind: 'text', labelKey: 'end' }],
    },
    modifychat: {
        labelKey: 'modifyChat',
        fields: [{ key: 'index', kind: 'text', labelKey: 'index' }, VALUE_LONG],
    },
}

/** The spec of a V1 effect type, or null for any other value. */
export function v1EffectSpec(type: unknown): V1Spec | null {
    if (typeof type !== 'string' || !V1_EFFECT_TYPES.has(type)) return null
    const known = V1_EFFECT_TYPES_ORDERED.find((candidate) => candidate === type)
    return known === undefined ? null : V1_EFFECT_SPECS[known]
}

// ---------------------------------------------------------------- warnings

/** The effects the engine skips while Low Level Access is off. */
export const V1_LOW_LEVEL_EFFECTS: ReadonlySet<string> = new Set([
    'runLLM', 'checkSimilarity', 'showAlert', 'sendAIprompt', 'extractRegex', 'runImgGen', 'runAxLLM',
])

/**
 * The warnings of one effect, in classic's order. `lowLevel` is the owner's Low Level Access reading: a row's own
 * `lowLevelAccess` key is never read, because the engine overwrites it with the owner's flag.
 */
export function v1EffectWarnings(rowType: unknown, effectType: unknown, lowLevel: boolean): ('invalid' | 'lowLevel')[] {
    const out: ('invalid' | 'lowLevel')[] = []
    if ((rowType !== 'start' && (effectType === 'systemprompt' || effectType === 'stop')) || (rowType !== 'output' && effectType === 'sendAIprompt')) {
        out.push('invalid')
    }
    if (!lowLevel && typeof effectType === 'string' && V1_LOW_LEVEL_EFFECTS.has(effectType)) out.push('lowLevel')
    return out
}

// ---------------------------------------------------------------- selects

/** The stored value when it is one of the listed strings, else null: the select then shows its extra entry. */
export function v1SelectValue(stored: unknown, values: readonly string[]): string | null {
    return typeof stored === 'string' && values.includes(stored) ? stored : null
}

// ---------------------------------------------------------------- array helpers

const rowTypeOf = (rowType: unknown): triggerscript['type'] => (rowType === 'start' ? 'start' : 'manual')

/** The list with a new condition appended. */
export function v1AddCondition(list: readonly unknown[]): unknown[] {
    return [...list, v1ConditionTemplate()]
}

/** The list with a new effect appended: a system prompt on a start row, a variable set on any other. */
export function v1AddEffect(list: readonly unknown[], rowType: unknown): unknown[] {
    return [...list, v1EffectTemplate(rowTypeOf(rowType))]
}

/** The list with element `index` replaced by the template of `type`; null for an unknown type or an index out of range. */
export function v1ChangeType(list: readonly unknown[], index: number, kind: 'condition' | 'effect', type: string): unknown[] | null {
    if (!Number.isInteger(index) || index < 0 || index >= list.length) return null
    let template: triggerCondition | triggerEffectV1
    if (kind === 'condition') {
        const known = V1_CONDITION_TYPES.find((candidate) => candidate === type)
        if (known === undefined) return null
        template = v1ConditionTypeTemplate(known)
    } else {
        const known = V1_EFFECT_TYPES_ORDERED.find((candidate) => candidate === type)
        if (known === undefined) return null
        template = v1EffectTypeTemplate(known)
    }
    const next = list.slice()
    next[index] = template
    return next
}

/** The list with `key` of element `index` set; other keys keep their order. Null for a non-object element or a bad index. */
export function v1SetField(list: readonly unknown[], index: number, key: string, value: string | number): unknown[] | null {
    if (!Number.isInteger(index) || index < 0 || index >= list.length) return null
    const element = list[index]
    if (!isSeamHoldable(element)) return null
    const next = list.slice()
    next[index] = { ...element, [key]: value }
    return next
}

/** The list without element `index`; null for a bad index. */
export function v1RemoveAt(list: readonly unknown[], index: number): unknown[] | null {
    if (!Number.isInteger(index) || index < 0 || index >= list.length) return null
    const next = list.slice()
    next.splice(index, 1)
    return next
}

/** Removes the element at `from`, then inserts it at `to`, which is an index of the list without it. Null when nothing moves. */
export function v1MoveElement(list: readonly unknown[], from: number, to: number): unknown[] | null {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from === to) return null
    if (from < 0 || from >= list.length || to < 0 || to >= list.length) return null
    const next = list.slice()
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    return next
}

/** The post-removal index a Move up or Move down of row `index` lands on; null at an end. */
export function v1RowMoveTo(index: number, count: number, action: 'up' | 'down'): number | null {
    const to = action === 'up' ? index - 1 : index + 1
    return Number.isInteger(index) && index >= 0 && index < count && to >= 0 && to < count ? to : null
}

/** The post-removal index a row dropped on slot `to` lands on; null unless it is another index of the list. */
export function v1RowDropTo(index: number, count: number, to: number): number | null {
    return Number.isInteger(to) && to >= 0 && to < count && to !== index ? to : null
}

/**
 * The post-removal index of an effect dropped on the zone before item `at` (`0..count`); null for the two zones that
 * touch the dragged item and for a zone outside the list.
 */
export function v1EffectDropTo(from: number, at: number, count: number): number | null {
    if (!Number.isInteger(at) || at < 0 || at > count) return null
    if (at === from || at === from + 1) return null
    return at > from ? at - 1 : at
}

export type V1OpenChange = { kind: 'add'; index: number } | { kind: 'delete'; index: number } | { kind: 'move'; from: number; to: number }

/** The open-row set after a list change, so every open row stays the same row. */
export function reindexOpen(open: ReadonlySet<number>, change: V1OpenChange): Set<number> {
    const next = new Set<number>()
    for (const row of open) {
        if (change.kind === 'add') {
            next.add(row >= change.index ? row + 1 : row)
        } else if (change.kind === 'delete') {
            if (row === change.index) continue
            next.add(row > change.index ? row - 1 : row)
        } else if (row === change.from) {
            next.add(change.to)
        } else {
            const removed = row > change.from ? row - 1 : row
            next.add(removed >= change.to ? removed + 1 : removed)
        }
    }
    return next
}

/** Whether a Restore of a just-deleted V1 row would be accepted: an item was recorded and the live list is still V1 or empty. */
export function v1DeleteRestorable(deletedId: string | null, liveAfter: readonly unknown[]): boolean {
    return deletedId !== null && liveSpanOf(liveAfter) === 'v1'
}

// ---------------------------------------------------------------- builder input

// The builders keep a list as plain JSON and never validate its element shapes again, so a list of stored elements is
// handed to them under the element types of the template that wrote it.
export function v1AsConditions(list: readonly unknown[]): triggerCondition[] {
    return list as triggerCondition[]
}

export function v1AsEffects(list: readonly unknown[]): triggerEffect[] {
    return list as triggerEffect[]
}
