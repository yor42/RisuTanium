// The data behind Studio's V2 effect sheet: the picker categories in classic's order, the field list of each effect
// type that has a form, the Else state of an If row, and the one step a sheet Save builds. Pure: it imports the block
// rules and the default effects only, never the engine, so the support predicate is injected.
import type { languageEnglish } from '../../../lang/en'
import type { triggerEffect, triggerEffectV2 } from '../../process/triggers'
import { appendEffect, insertEffectBefore, replaceEffect } from './triggerV2Blocks'
import type { V2DefaultType } from './triggerV2Defaults'

/** A key of `triggerInputLabels`, so a label that does not exist fails the type check. */
export type TriggerLabelKey = keyof typeof languageEnglish.triggerInputLabels

/** Labels classic takes from elsewhere in the language table; reusing them adds no key. */
const EXTRA_LABELS = {
    depth: (table: typeof languageEnglish) => table.depth,
    conditionLoose: (table: typeof languageEnglish) => table.sidebarUi.conditionLoose,
    conditionStrict: (table: typeof languageEnglish) => table.sidebarUi.conditionStrict,
    conditionRegex: (table: typeof languageEnglish) => table.sidebarUi.conditionRegex,
    streaming: (table: typeof languageEnglish) => table.streaming,
} as const

export type FieldLabelKey = TriggerLabelKey | keyof typeof EXTRA_LABELS

/** The text of a field or option label in `table`: a trigger label, else the classic label the key names. */
export function fieldLabelText(table: typeof languageEnglish, key: FieldLabelKey): string {
    return key in EXTRA_LABELS ? EXTRA_LABELS[key as keyof typeof EXTRA_LABELS](table) : table.triggerInputLabels[key as TriggerLabelKey]
}

export type FieldKind = 'text' | 'longText' | 'varName' | 'operand' | 'enum' | 'bool' | 'eventName' | 'number' | 'ifTarget'

export interface FieldOption {
    readonly value: string
    readonly labelKey: FieldLabelKey
}

export interface EffectField {
    readonly key: string
    readonly kind: FieldKind
    readonly labelKey: FieldLabelKey
    /** An operand's `value` / `var` select writes this key. */
    readonly typeKey?: string
    /** The choices of an operand's type select; `OPERAND_TYPE_OPTIONS` when absent. */
    readonly typeOptions?: readonly FieldOption[]
    readonly multiline?: boolean
    readonly options?: readonly FieldOption[]
    /** Choosing an enum value also sets these keys (the If `≡` rule), keyed by the chosen value. */
    readonly also?: Readonly<Record<string, Readonly<Record<string, string>>>>
    /** A classic `Help` key shown beside the label. */
    readonly help?: string
}

export interface EffectSpec {
    readonly category: string
    readonly fields: readonly EffectField[]
}

export interface EffectCategory {
    readonly key: string
    readonly types: readonly V2DefaultType[]
}

/** The two choices of an operand's type select. */
export const OPERAND_TYPE_OPTIONS: readonly FieldOption[] = [
    { value: 'value', labelKey: 'value' },
    { value: 'var', labelKey: 'var' },
]

/** The condition whose target is a true / false / null choice instead of an operand. */
export const TRUTHY_CONDITION = '≡'

/** The target choices while the condition is `TRUTHY_CONDITION`. */
export const TRUTHY_TARGET_OPTIONS: readonly FieldOption[] = [
    { value: 'true', labelKey: 'boolTrue' },
    { value: 'false', labelKey: 'boolFalse' },
    { value: 'null', labelKey: 'boolNull' },
]

/** The classic categories in classic's order. Every type listed is also a key of the default effects. */
export const EFFECT_CATEGORIES: readonly EffectCategory[] = [
    { key: 'Special', types: ['v2GetDisplayState', 'v2SetDisplayState', 'v2GetRequestState', 'v2SetRequestState', 'v2GetRequestStateRole', 'v2SetRequestStateRole', 'v2GetRequestStateLength'] },
    { key: 'Control', types: ['v2SetVar', 'v2DeclareLocalVar', 'v2Calculate', 'v2IfAdvanced', 'v2LoopNTimes', 'v2Loop', 'v2BreakLoop', 'v2Command', 'v2ConsoleLog', 'v2RunTrigger', 'v2StopTrigger', 'v2Comment'] },
    { key: 'Chat', types: ['v2CutChat', 'v2ModifyChat', 'v2Impersonate', 'v2GetLastMessage', 'v2GetLastUserMessage', 'v2GetLastCharMessage', 'v2GetMessageAtIndex', 'v2GetMessageCount', 'v2GetFirstMessage', 'v2QuickSearchChat'] },
    { key: 'Low Level', types: ['v2SendAIprompt', 'v2ImgGen', 'v2CheckSimilarity', 'v2RunLLM'] },
    { key: 'Alert', types: ['v2ShowAlert', 'v2GetAlertInput', 'v2GetAlertSelect'] },
    { key: 'Lorebook V2', types: ['v2GetAllLorebooks', 'v2GetLorebookByName', 'v2GetLorebookByIndex', 'v2CreateLorebook', 'v2ModifyLorebookByIndex', 'v2DeleteLorebookByIndex', 'v2GetLorebookCountNew', 'v2SetLorebookAlwaysActive'] },
    { key: 'String', types: ['v2RegexTest', 'v2ExtractRegex', 'v2GetCharAt', 'v2GetCharCount', 'v2ToLowerCase', 'v2ToUpperCase', 'v2SetCharAt', 'v2SplitString', 'v2ConcatString', 'v2ReplaceString'] },
    { key: 'Data', types: ['v2GetCharacterDesc', 'v2SetCharacterDesc', 'v2GetPersonaDesc', 'v2SetPersonaDesc', 'v2GetReplaceGlobalNote', 'v2SetReplaceGlobalNote', 'v2GetAuthorNote', 'v2SetAuthorNote'] },
    { key: 'Array', types: ['v2MakeArrayVar', 'v2GetArrayVarLength', 'v2GetArrayVar', 'v2SetArrayVar', 'v2PushArrayVar', 'v2PopArrayVar', 'v2ShiftArrayVar', 'v2UnshiftArrayVar', 'v2SpliceArrayVar', 'v2SliceArrayVar', 'v2GetIndexOfValueInArrayVar', 'v2RemoveIndexFromArrayVar', 'v2JoinArrayVar'] },
    { key: 'Dictionary', types: ['v2MakeDictVar', 'v2GetDictVar', 'v2SetDictVar', 'v2DeleteDictKey', 'v2HasDictKey', 'v2ClearDict', 'v2GetDictSize', 'v2GetDictKeys', 'v2GetDictValues'] },
    { key: 'Others', types: ['v2Random', 'v2UpdateGUI', 'v2SystemPrompt', 'v2UpdateChatAt', 'v2Wait', 'v2StopPromptSending', 'v2Tokenize'] },
    { key: 'Deprecated', types: ['v2If', 'v2ModifyLorebook', 'v2GetLorebook', 'v2GetLorebookCount', 'v2GetLorebookEntry', 'v2SetLorebookActivation', 'v2GetLorebookIndexViaName'] },
]

const operand = (key: string, typeKey: string, labelKey: FieldLabelKey, extra: Partial<EffectField> = {}): EffectField =>
    ({ key, kind: 'operand', labelKey, typeKey, ...extra })

/** The operand type choices of a delimiter that may also be a regex. */
const OPERAND_OR_REGEX_OPTIONS: readonly FieldOption[] = [...OPERAND_TYPE_OPTIONS, { value: 'regex', labelKey: 'regex' }]

const OUTPUT_VAR: EffectField = { key: 'outputVar', kind: 'varName', labelKey: 'outputVar' }

const CONTROL_SPECS: ReadonlyArray<readonly [string, readonly EffectField[]]> = [
    ['v2SetVar', [
        { key: 'var', kind: 'varName', labelKey: 'varName' },
        {
            key: 'operator', kind: 'enum', labelKey: 'operator',
            options: [
                { value: '=', labelKey: 'operatorSet' },
                { value: '+=', labelKey: 'operatorAdd' },
                { value: '-=', labelKey: 'operatorSubtract' },
                { value: '*=', labelKey: 'operatorMultiply' },
                { value: '/=', labelKey: 'operatorDivide' },
                { value: '%=', labelKey: 'operatorModulo' },
            ],
        },
        operand('value', 'valueType', 'value', { multiline: true }),
    ]],
    ['v2DeclareLocalVar', [
        { key: 'var', kind: 'varName', labelKey: 'varName' },
        operand('value', 'valueType', 'value'),
    ]],
    ['v2Calculate', [
        operand('expression', 'expressionType', 'expression', { multiline: true, help: 'v2Calculate' }),
        { key: 'outputVar', kind: 'varName', labelKey: 'outputVar' },
    ]],
    ['v2IfAdvanced', [
        operand('source', 'sourceType', 'operandA'),
        {
            key: 'condition', kind: 'enum', labelKey: 'condition',
            options: [
                { value: '=', labelKey: 'conditionEqual' },
                { value: '!=', labelKey: 'conditionNotEqual' },
                { value: '>', labelKey: 'conditionGreater' },
                { value: '<', labelKey: 'conditionLess' },
                { value: '>=', labelKey: 'conditionGreaterEqual' },
                { value: '<=', labelKey: 'conditionLessEqual' },
                { value: '≒', labelKey: 'conditionSimilar' },
                { value: '∋', labelKey: 'conditionContains' },
                { value: '∈', labelKey: 'conditionIn' },
                { value: '∌', labelKey: 'conditionNotContains' },
                { value: '∉', labelKey: 'conditionNotIn' },
                { value: TRUTHY_CONDITION, labelKey: 'conditionTruthy' },
            ],
            also: { [TRUTHY_CONDITION]: { target: 'true', targetType: 'value' } },
        },
        { key: 'target', kind: 'ifTarget', labelKey: 'operandB', typeKey: 'targetType' },
    ]],
    ['v2LoopNTimes', [operand('value', 'valueType', 'value')]],
    ['v2Loop', []],
    ['v2BreakLoop', []],
    ['v2Command', [operand('value', 'valueType', 'cmd')]],
    ['v2ConsoleLog', [operand('source', 'sourceType', 'value')]],
    ['v2RunTrigger', [{ key: 'target', kind: 'eventName', labelKey: 'trigger' }]],
    ['v2StopTrigger', []],
    ['v2Comment', [{ key: 'value', kind: 'text', labelKey: 'value' }]],
]

const CHAT_ALERT_SPECS: ReadonlyArray<readonly [string, string, readonly EffectField[]]> = [
    ['Chat', 'v2CutChat', [operand('start', 'startType', 'start'), operand('end', 'endType', 'end')]],
    ['Chat', 'v2ModifyChat', [operand('index', 'indexType', 'index'), operand('value', 'valueType', 'value', { multiline: true })]],
    ['Chat', 'v2Impersonate', [
        {
            key: 'role', kind: 'enum', labelKey: 'role',
            options: [{ value: 'user', labelKey: 'roleUser' }, { value: 'char', labelKey: 'roleChar' }],
        },
        operand('value', 'valueType', 'value', { multiline: true }),
    ]],
    ['Chat', 'v2GetLastMessage', [OUTPUT_VAR]],
    ['Chat', 'v2GetLastUserMessage', [OUTPUT_VAR]],
    ['Chat', 'v2GetLastCharMessage', [OUTPUT_VAR]],
    ['Chat', 'v2GetMessageAtIndex', [operand('index', 'indexType', 'index'), OUTPUT_VAR]],
    ['Chat', 'v2GetMessageCount', [OUTPUT_VAR]],
    ['Chat', 'v2GetFirstMessage', [OUTPUT_VAR]],
    ['Chat', 'v2QuickSearchChat', [
        operand('value', 'valueType', 'value'),
        {
            key: 'condition', kind: 'enum', labelKey: 'condition',
            options: [
                { value: 'loose', labelKey: 'conditionLoose' },
                { value: 'strict', labelKey: 'conditionStrict' },
                { value: 'regex', labelKey: 'conditionRegex' },
            ],
        },
        operand('depth', 'depthType', 'depth'),
        OUTPUT_VAR,
    ]],
    ['Alert', 'v2ShowAlert', [operand('value', 'valueType', 'alertContent')]],
    ['Alert', 'v2GetAlertInput', [operand('display', 'displayType', 'alertContent'), OUTPUT_VAR]],
    ['Alert', 'v2GetAlertSelect', [
        operand('display', 'displayType', 'alertContent'),
        operand('value', 'valueType', 'options', { help: 'v2GetAlertSelect' }),
        OUTPUT_VAR,
    ]],
]

const STRING_DATA_SPECS: ReadonlyArray<readonly [string, string, readonly EffectField[]]> = [
    ['String', 'v2RegexTest', [
        operand('value', 'valueType', 'source'),
        operand('regex', 'regexType', 'regex'),
        operand('flags', 'flagsType', 'flags'),
        { ...OUTPUT_VAR, help: 'v2RegexTest' },
    ]],
    ['String', 'v2ExtractRegex', [
        operand('value', 'valueType', 'source'),
        operand('regex', 'regexType', 'regex'),
        operand('result', 'resultType', 'resultFormat'),
        operand('flags', 'flagsType', 'flags'),
        OUTPUT_VAR,
    ]],
    ['String', 'v2GetCharAt', [operand('source', 'sourceType', 'source'), operand('index', 'indexType', 'index'), OUTPUT_VAR]],
    ['String', 'v2GetCharCount', [operand('source', 'sourceType', 'source'), OUTPUT_VAR]],
    ['String', 'v2ToLowerCase', [operand('source', 'sourceType', 'source'), OUTPUT_VAR]],
    ['String', 'v2ToUpperCase', [operand('source', 'sourceType', 'source'), OUTPUT_VAR]],
    ['String', 'v2SetCharAt', [
        operand('source', 'sourceType', 'source'),
        operand('index', 'indexType', 'index'),
        operand('value', 'valueType', 'value'),
        OUTPUT_VAR,
    ]],
    ['String', 'v2SplitString', [
        operand('source', 'sourceType', 'source'),
        operand('delimiter', 'delimiterType', 'delimiter', { typeOptions: OPERAND_OR_REGEX_OPTIONS }),
        OUTPUT_VAR,
    ]],
    ['String', 'v2ConcatString', [operand('source1', 'source1Type', 'operandA'), operand('source2', 'source2Type', 'operandB'), OUTPUT_VAR]],
    ['String', 'v2ReplaceString', [
        operand('source', 'sourceType', 'source'),
        operand('regex', 'regexType', 'regex'),
        operand('result', 'resultType', 'resultFormat'),
        operand('replacement', 'replacementType', 'replacement'),
        operand('flags', 'flagsType', 'flags'),
        OUTPUT_VAR,
    ]],
    ['Data', 'v2GetCharacterDesc', [OUTPUT_VAR]],
    ['Data', 'v2SetCharacterDesc', [operand('value', 'valueType', 'value', { multiline: true })]],
    ['Data', 'v2GetPersonaDesc', [OUTPUT_VAR]],
    ['Data', 'v2SetPersonaDesc', [operand('value', 'valueType', 'value', { multiline: true })]],
    ['Data', 'v2GetReplaceGlobalNote', [OUTPUT_VAR]],
    ['Data', 'v2SetReplaceGlobalNote', [operand('value', 'valueType', 'value', { multiline: true })]],
    ['Data', 'v2GetAuthorNote', [OUTPUT_VAR]],
    ['Data', 'v2SetAuthorNote', [operand('value', 'valueType', 'value', { multiline: true })]],
]

/** The variable name of an array effect, and of the dictionary effects whose form shows a plain name. */
const ARRAY_VAR: EffectField = { key: 'var', kind: 'varName', labelKey: 'var' }
/** A dictionary effect's variable, with the value / var choice classic shows. */
const DICT_VAR: EffectField = operand('var', 'varType', 'var')

const ARRAY_DICT_SPECS: ReadonlyArray<readonly [string, string, readonly EffectField[]]> = [
    ['Array', 'v2MakeArrayVar', [ARRAY_VAR]],
    ['Array', 'v2GetArrayVarLength', [ARRAY_VAR, OUTPUT_VAR]],
    ['Array', 'v2GetArrayVar', [ARRAY_VAR, operand('index', 'indexType', 'index'), OUTPUT_VAR]],
    ['Array', 'v2SetArrayVar', [ARRAY_VAR, operand('index', 'indexType', 'index'), operand('value', 'valueType', 'value')]],
    ['Array', 'v2PushArrayVar', [ARRAY_VAR, operand('value', 'valueType', 'value')]],
    ['Array', 'v2PopArrayVar', [ARRAY_VAR, OUTPUT_VAR]],
    ['Array', 'v2ShiftArrayVar', [ARRAY_VAR, OUTPUT_VAR]],
    ['Array', 'v2UnshiftArrayVar', [ARRAY_VAR, operand('value', 'valueType', 'value')]],
    ['Array', 'v2SpliceArrayVar', [ARRAY_VAR, operand('start', 'startType', 'start'), operand('item', 'itemType', 'value')]],
    ['Array', 'v2SliceArrayVar', [ARRAY_VAR, operand('start', 'startType', 'start'), operand('end', 'endType', 'end'), OUTPUT_VAR]],
    ['Array', 'v2GetIndexOfValueInArrayVar', [ARRAY_VAR, operand('value', 'valueType', 'value'), OUTPUT_VAR]],
    ['Array', 'v2RemoveIndexFromArrayVar', [ARRAY_VAR, operand('index', 'indexType', 'index')]],
    ['Array', 'v2JoinArrayVar', [operand('var', 'varType', 'var'), operand('delimiter', 'delimiterType', 'delimiter'), OUTPUT_VAR]],
    ['Dictionary', 'v2MakeDictVar', [ARRAY_VAR]],
    ['Dictionary', 'v2GetDictVar', [DICT_VAR, operand('key', 'keyType', 'key'), OUTPUT_VAR]],
    ['Dictionary', 'v2SetDictVar', [DICT_VAR, operand('key', 'keyType', 'key'), operand('value', 'valueType', 'value')]],
    ['Dictionary', 'v2DeleteDictKey', [DICT_VAR, operand('key', 'keyType', 'key')]],
    ['Dictionary', 'v2HasDictKey', [DICT_VAR, operand('key', 'keyType', 'key'), OUTPUT_VAR]],
    ['Dictionary', 'v2ClearDict', [ARRAY_VAR]],
    ['Dictionary', 'v2GetDictSize', [DICT_VAR, OUTPUT_VAR]],
    ['Dictionary', 'v2GetDictKeys', [DICT_VAR, OUTPUT_VAR]],
    ['Dictionary', 'v2GetDictValues', [DICT_VAR, OUTPUT_VAR]],
]

const LOREBOOK_OTHERS_SPECS: ReadonlyArray<readonly [string, string, readonly EffectField[]]> = [
    ['Lorebook V2', 'v2GetAllLorebooks', [OUTPUT_VAR]],
    ['Lorebook V2', 'v2GetLorebookByName', [operand('name', 'nameType', 'name'), OUTPUT_VAR]],
    ['Lorebook V2', 'v2GetLorebookByIndex', [operand('index', 'indexType', 'index'), OUTPUT_VAR]],
    ['Lorebook V2', 'v2CreateLorebook', [
        operand('name', 'nameType', 'name'),
        operand('key', 'keyType', 'activationKeys'),
        operand('content', 'contentType', 'prompt', { multiline: true }),
        operand('insertOrder', 'insertOrderType', 'insertOrder'),
    ]],
    ['Lorebook V2', 'v2ModifyLorebookByIndex', [
        operand('index', 'indexType', 'index'),
        operand('name', 'nameType', 'name'),
        operand('key', 'keyType', 'activationKeys'),
        operand('content', 'contentType', 'prompt', { multiline: true }),
        operand('insertOrder', 'insertOrderType', 'insertOrder'),
    ]],
    ['Lorebook V2', 'v2DeleteLorebookByIndex', [operand('index', 'indexType', 'index')]],
    ['Lorebook V2', 'v2GetLorebookCountNew', [OUTPUT_VAR]],
    ['Lorebook V2', 'v2SetLorebookAlwaysActive', [operand('index', 'indexType', 'index'), { key: 'value', kind: 'bool', labelKey: 'alwaysActive' }]],
    ['Others', 'v2Random', [operand('min', 'minType', 'min'), operand('max', 'maxType', 'max'), OUTPUT_VAR]],
    ['Others', 'v2UpdateGUI', []],
    ['Others', 'v2SystemPrompt', [
        {
            key: 'location', kind: 'enum', labelKey: 'location',
            options: [
                { value: 'start', labelKey: 'sysStart' },
                { value: 'historyend', labelKey: 'sysHistoryEnd' },
                { value: 'promptend', labelKey: 'sysPromptEnd' },
            ],
        },
        operand('value', 'valueType', 'value', { multiline: true }),
    ]],
    ['Others', 'v2UpdateChatAt', [{ key: 'index', kind: 'text', labelKey: 'index' }]],
    ['Others', 'v2Wait', [operand('value', 'valueType', 'value')]],
    ['Others', 'v2StopPromptSending', []],
    ['Others', 'v2Tokenize', [operand('value', 'valueType', 'value'), OUTPUT_VAR]],
]

/** The six comparisons the deprecated `v2If` offers; `v2IfAdvanced` adds the set, string and truthy ones. */
const IF_BASIC_CONDITIONS: readonly FieldOption[] = [
    { value: '=', labelKey: 'conditionEqual' },
    { value: '!=', labelKey: 'conditionNotEqual' },
    { value: '>', labelKey: 'conditionGreater' },
    { value: '<', labelKey: 'conditionLess' },
    { value: '>=', labelKey: 'conditionGreaterEqual' },
    { value: '<=', labelKey: 'conditionLessEqual' },
]

const SPECIAL_LOWLEVEL_DEPRECATED_SPECS: ReadonlyArray<readonly [string, string, readonly EffectField[]]> = [
    ['Special', 'v2GetDisplayState', [OUTPUT_VAR]],
    ['Special', 'v2SetDisplayState', [operand('value', 'valueType', 'value')]],
    ['Special', 'v2GetRequestState', [operand('index', 'indexType', 'index'), OUTPUT_VAR]],
    ['Special', 'v2SetRequestState', [operand('index', 'indexType', 'index'), operand('value', 'valueType', 'value')]],
    ['Special', 'v2GetRequestStateRole', [operand('index', 'indexType', 'index'), OUTPUT_VAR]],
    ['Special', 'v2SetRequestStateRole', [operand('index', 'indexType', 'index'), operand('value', 'valueType', 'value')]],
    ['Special', 'v2GetRequestStateLength', [OUTPUT_VAR]],
    ['Low Level', 'v2SendAIprompt', []],
    ['Low Level', 'v2ImgGen', [
        operand('value', 'valueType', 'prompt', { multiline: true }),
        operand('negValue', 'negValueType', 'negPrompt', { multiline: true }),
        OUTPUT_VAR,
    ]],
    ['Low Level', 'v2CheckSimilarity', [operand('source', 'sourceType', 'source'), operand('value', 'valueType', 'value'), OUTPUT_VAR]],
    ['Low Level', 'v2RunLLM', [
        operand('value', 'valueType', 'prompt', { multiline: true }),
        {
            key: 'model', kind: 'enum', labelKey: 'model',
            options: [{ value: 'model', labelKey: 'modelMain' }, { value: 'submodel', labelKey: 'modelSub' }],
        },
        { key: 'streaming', kind: 'bool', labelKey: 'streaming' },
        OUTPUT_VAR,
    ]],
    ['Deprecated', 'v2If', [
        { key: 'source', kind: 'varName', labelKey: 'varName' },
        { key: 'condition', kind: 'enum', labelKey: 'condition', options: IF_BASIC_CONDITIONS },
        operand('target', 'targetType', 'value'),
    ]],
    ['Deprecated', 'v2ModifyLorebook', [operand('target', 'targetType', 'target'), operand('value', 'valueType', 'value')]],
    ['Deprecated', 'v2GetLorebook', [operand('target', 'targetType', 'target'), OUTPUT_VAR]],
    // Classic has no form for it: its `outputVar` is kept, never shown (spec 3.5, TS33 d).
    ['Deprecated', 'v2GetLorebookCount', []],
    ['Deprecated', 'v2GetLorebookEntry', [operand('index', 'indexType', 'index'), OUTPUT_VAR]],
    ['Deprecated', 'v2SetLorebookActivation', [operand('index', 'indexType', 'index'), { key: 'value', kind: 'bool', labelKey: 'alwaysActive' }]],
    ['Deprecated', 'v2GetLorebookIndexViaName', [operand('name', 'nameType', 'name'), OUTPUT_VAR]],
]

/** The form of each effect type that has one, in classic's field order. Look types up with `get` only. */
export const V2_EFFECT_SPECS: ReadonlyMap<string, EffectSpec> = new Map([
    ...CONTROL_SPECS.map(([type, fields]) => [type, { category: 'Control', fields }] as const),
    ...CHAT_ALERT_SPECS.map(([category, type, fields]) => [type, { category, fields }] as const),
    ...STRING_DATA_SPECS.map(([category, type, fields]) => [type, { category, fields }] as const),
    ...ARRAY_DICT_SPECS.map(([category, type, fields]) => [type, { category, fields }] as const),
    ...LOREBOOK_OTHERS_SPECS.map(([category, type, fields]) => [type, { category, fields }] as const),
    ...SPECIAL_LOWLEVEL_DEPRECATED_SPECS.map(([category, type, fields]) => [type, { category, fields }] as const),
])

/** Whether the sheet can edit this type. It never asks the engine: an effect the engine rejects stays editable. */
export function hasEffectSpec(type: string): boolean {
    return V2_EFFECT_SPECS.has(type)
}

export interface PickerType {
    readonly type: V2DefaultType
    /** False for a type with no form yet: it is listed, disabled. */
    readonly editable: boolean
}

export interface PickerCategory {
    readonly key: string
    readonly deprecated: boolean
    readonly types: readonly PickerType[]
}

/**
 * The categories the picker offers, in classic's order, each with the types `isSupported` accepts. A category with
 * no supported type is left out. Deprecated is last and flagged; the classic show-deprecated setting is not read.
 */
export function pickerCategoriesOf(isSupported: (type: string) => boolean): PickerCategory[] {
    const out: PickerCategory[] = []
    for (const category of EFFECT_CATEGORIES) {
        const types = category.types
            .filter((type) => isSupported(type))
            .map((type) => ({ type, editable: hasEffectSpec(type) }))
        if (types.length === 0) continue
        out.push({ key: category.key, deprecated: category.key === 'Deprecated', types })
    }
    return out
}

const isIfType = (type: unknown): boolean => type === 'v2If' || type === 'v2IfAdvanced'

const typeOfRow = (row: unknown): unknown =>
    typeof row === 'object' && row !== null ? (row as { type?: unknown }).type : undefined

export type ElseBranch = 'else' | 'none' | 'noEnd'

/**
 * Whether the If row at `index` has an Else branch, asked of `replaceEffect` so the toggle and a Save judge the
 * list identically, stored indents included. `noEnd` means the toggle could not add an Else (no matching End).
 */
export function elseBranchOf(effects: readonly triggerEffect[], index: number): ElseBranch {
    if (!isIfType(typeOfRow(effects[index]))) return 'none'
    const probe = replaceEffect(effects, index, effects[index] as triggerEffectV2, { addElse: true })
    if (probe === null) return 'noEnd'
    return probe.length === effects.length ? 'else' : 'none'
}

export type SheetRequest =
    | { readonly kind: 'add' }
    | { readonly kind: 'insert', readonly index: number }
    | { readonly kind: 'edit', readonly index: number }

/**
 * The effect list one sheet Save writes: append, insert above or replace on the open-time copy `effects`. The
 * Else option applies to an If type only; `null` means the block rules refuse the plan.
 */
export function planSheetSave(request: SheetRequest, effects: readonly triggerEffect[], draft: triggerEffectV2, elseOn: boolean): triggerEffect[] | null {
    const option = { addElse: elseOn && isIfType(draft.type) }
    switch (request.kind) {
        case 'add': return appendEffect(effects, draft, option)
        case 'insert': return insertEffectBefore(effects, request.index, draft, option)
        case 'edit': return replaceEffect(effects, request.index, draft, option)
    }
}

/** The cut the rows use for JSON shown in place of a value. */
const DISPLAY_JSON_LIMIT = 2000

/**
 * The text a text-like field shows for a stored value. Display only: nothing is written until the user types.
 * Objects and arrays show their JSON, cut like a row's, without ending on half of a surrogate pair.
 */
export function displayText(value: unknown): string {
    if (typeof value === 'string') return value
    if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value)
    if (value === null || value === undefined) return ''
    let text: string | undefined
    try {
        text = JSON.stringify(value)
    } catch {
        text = undefined
    }
    if (text === undefined) return ''
    if (text.length <= DISPLAY_JSON_LIMIT) return text
    let end = DISPLAY_JSON_LIMIT
    const last = text.charCodeAt(end - 1)
    if (last >= 0xd800 && last <= 0xdbff) end -= 1
    return text.slice(0, end)
}
