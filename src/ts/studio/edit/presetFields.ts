// The adapter table of the preset session owner: for every path of the preset kind's set row, which `botPreset` slot
// property and which working (`db`) property hold it, where it sits inside a container, what an absent value reads as,
// and which values the form may offer. The table is pure data plus pure functions; the routing between the slot
// and the working copy lives in presetTarget.ts.

import type { PromptSettings } from '../../process/prompt'
import type { Database, DynamicOutput, FormatingOrderItem, botPreset } from '../../storage/database.svelte'
import { OOBA_ARG_MODE_ROW, OOBA_ARG_ROWS, OOBA_LEAF_ROWS, type OobaArgRow, type OobaLeafRow } from '../../setting/oobaBlocks'
import { AIN_ROWS, NAI_ROWS, type AinSliderRow, type NaiRow } from '../../setting/novelBlocks'
import { sepRow, type SepModelInfo, type SepPurpose, type SepRowKey } from '../../setting/separateParamBlocks'
import { LLMFlags } from '../../model/types'
import { valueMatchesKind } from '../history/fieldAccess'
import type { SESSION_OWNER_KINDS } from '../history/sessionKinds'

// Every path of the preset kind's set row. The table below holds every one of them except the separate-parameter mode pair
// (`PresetFieldPath`): that path spans two stored properties, so its two homes are named by `PRESET_SEP_MODES_HOMES` and the
// adapter reads and writes it by its own branch.
export type PresetPath = (typeof SESSION_OWNER_KINDS.preset.setPaths)[number]

// The path of the mode pair: the four tasks' modes (`taskModes` of `seperateParameters`) and the enable flag.
export const PRESET_SEP_MODES_PATH = 'presetSepParamsModes' as const satisfies PresetPath

// The paths the table holds; a missing or extra row fails `pnpm check`.
export type PresetFieldPath = Exclude<PresetPath, typeof PRESET_SEP_MODES_PATH>

// Where the pair's two stored members live, as slot property and working property: the enable flag, and the `taskModes`
// key of the `seperateParameters` container.
export const PRESET_SEP_MODES_HOMES = {
    flag: { slot: 'seperateParametersEnabled', db: 'seperateParametersEnabled' },
    modes: { slot: 'seperateParameters', db: 'seperateParameters', key: 'taskModes' },
} as const satisfies { readonly [member: string]: { readonly slot: keyof botPreset; readonly db: keyof Database; readonly key?: string } }

// What a missing, null or wrong-typed value reads as:
// - `{ default }`: the constant `setPreset` assigns, so the form shows what switching to the preset produces.
// - `keeps`: `setPreset` keeps the working value (`?? db.x`), so the slot has no own value; reads not set. A
//   `{ had: false }` write onto the active copy is refused, because the working copy never loses a required setting.
// - `notSet`: a plain copy or an optional container key; the absence is the value (off) and may be written back.
export type PresetAbsent = { readonly default: string | boolean | number | readonly string[] } | 'keeps' | 'notSet'

export type PresetContainerName = 'promptSettings' | 'dynamicOutput' | 'seperateModels' | 'fallbackModels' | 'openrouterProvider' | 'reverseProxyOobaArgs' | 'seperateParameters'

// The numbers a form control may write to a number path. `disableable` admits classic's "off" sentinel on top of the
// range; `integer` refuses a fraction. Undo, redo and restore never check any of it.
export interface PresetNumberRange {
    readonly min?: number
    readonly max?: number
    readonly integer?: true
    readonly disableable?: true
}

// Classic's slider stores this number for "off".
export const DISABLED_NUMBER = -1000

export interface PresetFieldSpec {
    readonly value: 'text' | 'bool' | 'number' | 'textList' | 'biasList' | 'numberList' | 'promptItemList'
    // The `botPreset` property of the slot (the container property for a container key).
    readonly slot: keyof botPreset
    // The working property of the active preset, or `slotOnly` for a value the working settings do not carry.
    readonly db: keyof Database | 'slotOnly'
    // The key inside the container named by `slot`; absent for a field of the preset itself.
    readonly key?: string
    // A container nested one level inside the container named by `slot` (`ooba.formating`): the key sits in it. It is
    // read and written in place and never created; a leaf whose sub-container is not a plain object reads not set and
    // refuses every write.
    readonly subContainer?: string
    // `empty`: an absent sub-container is writable (the first changing write creates it as an empty object) instead of
    // refusing the write. Only the separate-parameter rows carry it: their blocks start empty.
    readonly subSeed?: 'empty'
    // What an absent leaf of a `keeps` container reads as on the active preset: the working default the first edit
    // starts from, so the edit records a present `before` and its undo writes it back instead of a refused delete.
    readonly workingDefault?: number | boolean
    readonly absent: PresetAbsent
    // The values the form offers for an enum; the writer accepts any value of the field's kind so that an imported
    // unknown value can be put back by an undo.
    readonly options?: readonly (string | number)[]
    // The range of a number path, and of each bias value of a bias list.
    readonly range?: PresetNumberRange
    // The entries a text list may be given by the form (the format order's items). An entry already in the list is
    // always allowed, so an unknown stored item can be moved and put back.
    readonly items?: readonly string[]
    // What a `{ had: false }` write leaves in the property: the key is deleted unless the producer writes `null`
    // (`setPreset` and the save do for the thinking token budget).
    readonly unset?: 'null'
}

interface PlainExtras {
    readonly options?: readonly (string | number)[]
    readonly range?: PresetNumberRange
    readonly items?: readonly string[]
    readonly unset?: 'null'
}

function plain<K extends keyof botPreset & keyof Database>(name: K, value: PresetFieldSpec['value'], absent: PresetAbsent, extras: PlainExtras = {}): PresetFieldSpec {
    return { value, slot: name, db: name, absent, ...extras }
}

function inPromptSettings(key: keyof PromptSettings & string, value: PresetFieldSpec['value'], absent: PresetAbsent, range?: PresetNumberRange): PresetFieldSpec {
    return { value, slot: 'promptSettings', db: 'promptSettings', key, absent, ...(range ? { range } : {}) }
}

function inDynamicOutput(key: keyof DynamicOutput & string): PresetFieldSpec {
    return { value: 'bool', slot: 'dynamicOutput', db: 'dynamicOutput', key, absent: 'notSet' }
}

function inFallbackModels(key: keyof Database['fallbackModels'] & string): PresetFieldSpec {
    return { value: 'textList', slot: 'fallbackModels', db: 'fallbackModels', key, absent: { default: [] } }
}

function inSeperateModels(key: keyof Database['seperateModels'] & string): PresetFieldSpec {
    return { value: 'text', slot: 'seperateModels', db: 'seperateModels', key, absent: { default: '' } }
}

function inOpenrouterProvider(key: keyof Database['openrouterProvider'] & string): PresetFieldSpec {
    return { value: 'textList', slot: 'openrouterProvider', db: 'openrouterProvider', key, absent: { default: [] } }
}

function oobaLeafRow(key: OobaLeafRow['key']): OobaLeafRow {
    const row = OOBA_LEAF_ROWS.find((each) => each.key === key)
    if (row === undefined) {
        throw new Error(`no Ooba parameter row for ${key}`)
    }
    return row
}

// An Ooba parameter: a leaf of `ooba` (`useName` of `ooba.formating`), whose kind, range and working default are the
// shared module row's. The working copy never loses one, so an absent leaf keeps.
function inOoba(key: OobaLeafRow['key']): PresetFieldSpec {
    const row = oobaLeafRow(key)
    if (row.kind === 'slider') {
        return { value: 'number', slot: 'ooba', db: 'ooba', key, absent: 'keeps', range: { min: row.min, max: row.max }, workingDefault: row.workingDefault }
    }
    if (row.kind === 'nestedCheck') {
        return { value: 'bool', slot: 'ooba', db: 'ooba', key, subContainer: row.subContainer, absent: 'keeps', workingDefault: row.workingDefault }
    }
    return { value: 'bool', slot: 'ooba', db: 'ooba', key, absent: 'keeps', workingDefault: row.workingDefault }
}

function naiRow(key: NaiRow['key']): NaiRow {
    const rows: readonly NaiRow[] = NAI_ROWS
    const row = rows.find((each) => each.key === key)
    if (row === undefined) {
        throw new Error(`no NovelAI parameter row for ${key}`)
    }
    return row
}

// A NovelAI parameter: a leaf of the slot's `NAISettings` (the working `NAIsettings`), whose kind, range and default come
// from the shared module row. A slider with a working default keeps; the three leaves load fills at the preset boundary
// read their fill when absent and are never deleted; a text leaf reads the empty text.
function inNai(key: NaiRow['key']): PresetFieldSpec {
    const row = naiRow(key)
    if (row.kind === 'text') {
        return { value: 'text', slot: 'NAISettings', db: 'NAIsettings', key, absent: { default: row.readDefault } }
    }
    if (row.workingDefault !== undefined) {
        return { value: 'number', slot: 'NAISettings', db: 'NAIsettings', key, absent: 'keeps', range: { min: row.min, max: row.max }, workingDefault: row.workingDefault }
    }
    return { value: 'number', slot: 'NAISettings', db: 'NAIsettings', key, absent: { default: row.readDefault }, range: { min: row.min, max: row.max } }
}

function ainRow(key: AinSliderRow['key']): AinSliderRow {
    const rows: readonly AinSliderRow[] = AIN_ROWS
    const row = rows.find((each) => each.key === key)
    if (row === undefined) {
        throw new Error(`no NovelList parameter row for ${key}`)
    }
    return row
}

// A NovelList parameter: a leaf of `ainconfig`, which the working copy never loses, so an absent leaf keeps.
function inAin(key: AinSliderRow['key']): PresetFieldSpec {
    const row = ainRow(key)
    return { value: 'number', slot: 'ainconfig', db: 'ainconfig', key, absent: 'keeps', range: { min: row.min, max: row.max }, workingDefault: row.workingDefault }
}

function oobaArgRow(key: OobaArgRow['key']): OobaArgRow {
    const rows: readonly OobaArgRow[] = OOBA_ARG_ROWS
    const row = rows.find((each) => each.key === key)
    if (row === undefined) {
        throw new Error(`no Ooba argument row for ${key}`)
    }
    return row
}

// An optional Ooba argument: a leaf of `reverseProxyOobaArgs` whose absence (or classic's `null`) is off.
function inOobaArgs(key: OobaArgRow['key']): PresetFieldSpec {
    return { value: oobaArgRow(key).kind, slot: 'reverseProxyOobaArgs', db: 'reverseProxyOobaArgs', key, absent: 'notSet' }
}

function oobaArgsMode(): PresetFieldSpec {
    return {
        value: 'text',
        slot: 'reverseProxyOobaArgs',
        db: 'reverseProxyOobaArgs',
        key: OOBA_ARG_MODE_ROW.key,
        absent: { default: OOBA_ARG_MODE_ROW.fallback },
        options: OOBA_ARG_MODE_ROW.options.map((option) => option.value),
    }
}

// A separate-parameter value row: a key of one purpose's block inside `seperateParameters`. The kind, range and offered
// options come from the shared module row, judged against the widest model so that every value any model offers is allowed.
const WIDEST_MODEL: SepModelInfo = { parameters: ['reasoning_effort_xhigh', 'reasoning_effort_max'], flags: [LLMFlags.claudeXHighEffort] }

function inSepParam(purpose: SepPurpose, key: SepRowKey): PresetFieldSpec {
    const row = sepRow(key)
    const home = { slot: 'seperateParameters', db: 'seperateParameters', subContainer: purpose, key, absent: 'notSet', subSeed: 'empty' } as const
    if (row.kind === 'slider') {
        return { ...home, value: 'number', range: { min: row.min, max: row.max, disableable: true } }
    }
    const options = row.options(WIDEST_MODEL).map((option) => option.value)
    return { ...home, value: row.kind === 'select' ? 'text' : 'number', options }
}

const REASON_EFFORTS = [-1, 0, 1, 2, 3, 4] as const
const FORMATING_ORDER_ITEMS = ['main', 'jailbreak', 'chats', 'lorebook', 'globalNote', 'authorNote', 'lastChat', 'description', 'postEverything', 'personaPrompt'] as const satisfies readonly FormatingOrderItem[]
const ADAPTIVE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const

export const PRESET_FIELDS: { readonly [P in PresetFieldPath]: PresetFieldSpec } = {
    customModuleToggle: plain('customPromptTemplateToggle', 'text', { default: '' }),
    presetName: { value: 'text', slot: 'name', db: 'slotOnly', absent: { default: '' } },
    presetMainPrompt: plain('mainPrompt', 'text', 'keeps'),
    presetJailbreak: plain('jailbreak', 'text', 'keeps'),
    presetGlobalNote: plain('globalNote', 'text', 'keeps'),
    presetPromptPreprocess: plain('promptPreprocess', 'bool', 'keeps'),
    presetPostEndInnerFormat: inPromptSettings('postEndInnerFormat', 'text', { default: '' }),
    presetSendChatAsSystem: inPromptSettings('sendChatAsSystem', 'bool', { default: false }),
    presetSendName: inPromptSettings('sendName', 'bool', { default: false }),
    presetTrimStartNewChat: inPromptSettings('trimStartNewChat', 'bool', 'notSet'),
    presetUtilOverride: inPromptSettings('utilOverride', 'bool', { default: false }),
    presetCustomChainOfThought: inPromptSettings('customChainOfThought', 'bool', 'notSet'),
    presetJsonSchemaEnabled: plain('jsonSchemaEnabled', 'bool', { default: false }),
    presetOutputImageModal: plain('outputImageModal', 'bool', { default: false }),
    presetStrictJsonSchema: plain('strictJsonSchema', 'bool', { default: true }),
    presetJsonSchema: plain('jsonSchema', 'text', { default: '' }),
    presetExtractJson: plain('extractJson', 'text', { default: '' }),
    presetGroupOtherBotRole: plain('groupOtherBotRole', 'text', { default: 'user' }, { options: ['user', 'system', 'assistant'] }),
    presetTemplateDefaultVariables: plain('templateDefaultVariables', 'text', { default: '' }),
    presetAutoSuggestPrompt: plain('autoSuggestPrompt', 'text', 'keeps'),
    presetGroupTemplate: plain('groupTemplate', 'text', { default: '' }),
    presetSystemContentReplacement: plain('systemContentReplacement', 'text', { default: '' }),
    presetSystemRoleReplacement: plain('systemRoleReplacement', 'text', { default: 'user' }, { options: ['user', 'assistant'] }),
    presetFallbackWhenBlank: plain('fallbackWhenBlankResponse', 'bool', { default: false }),
    presetModuleIntegration: plain('moduleIntergration', 'text', { default: '' }),
    presetUseInstructPrompt: plain('useInstructPrompt', 'bool', { default: false }),
    presetAutoSuggestPrefix: plain('autoSuggestPrefix', 'text', 'keeps'),
    presetAutoSuggestClean: plain('autoSuggestClean', 'bool', 'keeps'),
    presetDynamicAutoAdjustSchema: inDynamicOutput('autoAdjustSchema'),
    presetDynamicMessages: inDynamicOutput('dynamicMessages'),
    presetDynamicMemory: inDynamicOutput('dynamicMemory'),
    presetDynamicResponseTiming: inDynamicOutput('dynamicResponseTiming'),
    presetDynamicOutputPrompt: inDynamicOutput('dynamicOutputPrompt'),
    presetDynamicShowTypingEffect: inDynamicOutput('showTypingEffect'),
    presetDynamicRequest: inDynamicOutput('dynamicRequest'),
    presetAiModel: plain('aiModel', 'text', 'keeps'),
    presetSubModel: plain('subModel', 'text', 'keeps'),
    presetAuxMemory: inSeperateModels('memory'),
    presetAuxTranslate: inSeperateModels('translate'),
    presetAuxEmotion: inSeperateModels('emotion'),
    presetAuxOtherAx: inSeperateModels('otherAx'),
    presetMaxContext: plain('maxContext', 'number', 'keeps', { range: { min: 0 } }),
    presetMaxResponse: plain('maxResponse', 'number', 'keeps', { range: { min: 0, max: 2048 } }),
    presetThinkingType: plain('thinkingType', 'text', { default: 'budget' }, { options: ['off', 'budget', 'adaptive'] }),
    presetDeepseekThinkingType: plain('deepseekThinkingType', 'text', { default: 'off' }, { options: ['off', 'enabled'] }),
    presetThinkingTokens: plain('thinkingTokens', 'number', 'notSet', { range: { min: -1, max: 64000, disableable: true }, unset: 'null' }),
    presetAdaptiveThinkingEffort: plain('adaptiveThinkingEffort', 'text', { default: 'high' }, { options: ADAPTIVE_EFFORTS }),
    presetDeepseekReasoningEffort: plain('deepseekReasoningEffort', 'text', { default: 'high' }, { options: ['low', 'high', 'max'] }),
    presetTemperature: plain('temperature', 'number', 'keeps', { range: { min: 0, max: 200, disableable: true } }),
    presetTopK: plain('top_k', 'number', 'keeps', { range: { min: 0, max: 100, disableable: true } }),
    presetMinP: plain('min_p', 'number', 'notSet', { range: { min: 0, max: 1, disableable: true } }),
    presetTopA: plain('top_a', 'number', 'notSet', { range: { min: 0, max: 1, disableable: true } }),
    presetRepetitionPenalty: plain('repetition_penalty', 'number', 'notSet', { range: { min: 0, max: 2, disableable: true } }),
    // The slot's `reasonEffort` is the working `reasoningEffort`.
    presetReasonEffort: { value: 'number', slot: 'reasonEffort', db: 'reasoningEffort', absent: { default: 0 }, options: REASON_EFFORTS },
    presetVerbosity: plain('verbosity', 'number', { default: 1 }, { options: [0, 1, 2] }),
    presetTopP: plain('top_p', 'number', { default: 1 }, { range: { min: 0, max: 1, disableable: true } }),
    presetFrequencyPenalty: plain('frequencyPenalty', 'number', 'keeps', { range: { min: 0, max: 200, disableable: true } }),
    presetPresencePenalty: plain('PresensePenalty', 'number', 'keeps', { range: { min: 0, max: 200, disableable: true } }),
    presetMaxThoughtTagDepth: inPromptSettings('maxThoughtTagDepth', 'number', { default: -1 }, { integer: true }),
    presetModelTools: plain('modelTools', 'textList', { default: [] }),
    // `null` and absent both mean off; an empty list is on with no entries.
    presetLocalStopStrings: plain('localStopStrings', 'textList', 'notSet', { unset: 'null' }),
    presetBias: plain('bias', 'biasList', 'keeps', { range: { min: -101, max: 100 } }),
    presetFormatingOrder: plain('formatingOrder', 'textList', 'keeps', { items: FORMATING_ORDER_ITEMS }),
    presetFallbackModel: inFallbackModels('model'),
    presetFallbackMemory: inFallbackModels('memory'),
    presetFallbackTranslate: inFallbackModels('translate'),
    presetFallbackEmotion: inFallbackModels('emotion'),
    presetFallbackOtherAx: inFallbackModels('otherAx'),
    // The icon is a data URL on the slot only; no working setting carries it, and the next save writes '' for none.
    presetImage: { value: 'text', slot: 'image', db: 'slotOnly', absent: 'notSet' },
    presetInstructChatTemplate: plain('instructChatTemplate', 'text', 'keeps', { options: ['chatml', 'llama3', 'gpt2', 'gemma', 'mistral', 'llama2', 'vicuna', 'alpaca', 'jinja'] }),
    presetJinjaTemplate: plain('JinjaTemplate', 'text', 'keeps'),
    presetCustomProxyRequestModel: plain('customProxyRequestModel', 'text', { default: '' }),
    // The six formats of the classic reverse-proxy select, as LLMFormat numbers.
    presetCustomApiFormat: plain('customAPIFormat', 'number', { default: 0 }, { options: [0, 18, 2, 4, 5, 8] }),
    presetApiType: plain('apiType', 'text', 'keeps'),
    presetOpenrouterRequestModel: plain('openrouterRequestModel', 'text', 'keeps'),
    presetOpenrouterOrder: inOpenrouterProvider('order'),
    presetOpenrouterOnly: inOpenrouterProvider('only'),
    presetOpenrouterIgnore: inOpenrouterProvider('ignore'),
    // Studio #706 stage c: the Ooba parameters and arguments; kind, range, options and defaults come from the shared module.
    presetOobaRepetitionPenalty: inOoba('repetition_penalty'),
    presetOobaLengthPenalty: inOoba('length_penalty'),
    presetOobaTopK: inOoba('top_k'),
    presetOobaTopP: inOoba('top_p'),
    presetOobaTypicalP: inOoba('typical_p'),
    presetOobaTopA: inOoba('top_a'),
    presetOobaNoRepeatNgramSize: inOoba('no_repeat_ngram_size'),
    presetOobaDoSample: inOoba('do_sample'),
    presetOobaAddBosToken: inOoba('add_bos_token'),
    presetOobaBanEosToken: inOoba('ban_eos_token'),
    presetOobaSkipSpecialTokens: inOoba('skip_special_tokens'),
    presetOobaUseName: inOoba('useName'),
    presetOobaArgsMode: oobaArgsMode(),
    presetOobaArgName1Instruct: inOobaArgs('name1_instruct'),
    presetOobaArgName2Instruct: inOobaArgs('name2_instruct'),
    presetOobaArgContextInstruct: inOobaArgs('context_instruct'),
    presetOobaArgSystemMessage: inOobaArgs('system_message'),
    presetOobaArgName1: inOobaArgs('name1'),
    presetOobaArgName2: inOobaArgs('name2'),
    presetOobaArgContext: inOobaArgs('context'),
    presetOobaArgGreeting: inOobaArgs('greeting'),
    presetOobaArgChatInstructCommand: inOobaArgs('chat_instruct_command'),
    presetOobaArgTokenizer: inOobaArgs('tokenizer'),
    presetOobaArgMinP: inOobaArgs('min_p'),
    presetOobaArgTopK: inOobaArgs('top_k'),
    presetOobaArgRepetitionPenalty: inOobaArgs('repetition_penalty'),
    presetOobaArgRepetitionPenaltyRange: inOobaArgs('repetition_penalty_range'),
    presetOobaArgTypicalP: inOobaArgs('typical_p'),
    presetOobaArgTfs: inOobaArgs('tfs'),
    presetOobaArgTopA: inOobaArgs('top_a'),
    presetOobaArgEpsilonCutoff: inOobaArgs('epsilon_cutoff'),
    presetOobaArgEtaCutoff: inOobaArgs('eta_cutoff'),
    presetOobaArgGuidanceScale: inOobaArgs('guidance_scale'),
    presetOobaArgPenaltyAlpha: inOobaArgs('penalty_alpha'),
    presetOobaArgMirostatMode: inOobaArgs('mirostat_mode'),
    presetOobaArgMirostatTau: inOobaArgs('mirostat_tau'),
    presetOobaArgMirostatEta: inOobaArgs('mirostat_eta'),
    presetOobaArgEncoderRepetitionPenalty: inOobaArgs('encoder_repetition_penalty'),
    presetOobaArgNoRepeatNgramSize: inOobaArgs('no_repeat_ngram_size'),
    presetOobaArgMinLength: inOobaArgs('min_length'),
    presetOobaArgNumBeams: inOobaArgs('num_beams'),
    presetOobaArgLengthPenalty: inOobaArgs('length_penalty'),
    presetOobaArgTruncationLength: inOobaArgs('truncation_length'),
    presetOobaArgMaxTokensSecond: inOobaArgs('max_tokens_second'),
    presetOobaArgNegativePrompt: inOobaArgs('negative_prompt'),
    presetOobaArgCustomTokenBans: inOobaArgs('custom_token_bans'),
    presetOobaArgGrammarString: inOobaArgs('grammar_string'),
    presetOobaArgTemperatureLast: inOobaArgs('temperature_last'),
    presetOobaArgDoSample: inOobaArgs('do_sample'),
    presetOobaArgEarlyStopping: inOobaArgs('early_stopping'),
    presetOobaArgAutoMaxNewTokens: inOobaArgs('auto_max_new_tokens'),
    presetOobaArgBanEosToken: inOobaArgs('ban_eos_token'),
    presetOobaArgAddBosToken: inOobaArgs('add_bos_token'),
    presetOobaArgSkipSpecialTokens: inOobaArgs('skip_special_tokens'),
    // Studio #706 stage d: the NovelAI and NovelList parameters and the two NovelAI flags; kind, range and defaults come
    // from the shared module.
    presetNaiStarter: inNai('starter'),
    presetNaiSeperator: inNai('seperator'),
    presetNaiTopP: inNai('topP'),
    presetNaiTopK: inNai('topK'),
    presetNaiTopA: inNai('topA'),
    presetNaiTailFreeSampling: inNai('tailFreeSampling'),
    presetNaiTypicalP: inNai('typicalp'),
    presetNaiRepetitionPenalty: inNai('repetitionPenalty'),
    presetNaiRepetitionPenaltyRange: inNai('repetitionPenaltyRange'),
    presetNaiRepetitionPenaltySlope: inNai('repetitionPenaltySlope'),
    presetNaiFrequencyPenalty: inNai('frequencyPenalty'),
    presetNaiPresencePenalty: inNai('presencePenalty'),
    presetNaiMirostatLr: inNai('mirostat_lr'),
    presetNaiMirostatTau: inNai('mirostat_tau'),
    presetNaiCfgScale: inNai('cfg_scale'),
    presetAinTopP: inAin('top_p'),
    presetAinRepPen: inAin('rep_pen'),
    presetAinRepPenRange: inAin('rep_pen_range'),
    presetAinRepPenSlope: inAin('rep_pen_slope'),
    presetAinTopK: inAin('top_k'),
    presetAinTopA: inAin('top_a'),
    presetAinTypicalP: inAin('typical_p'),
    presetNaiAdventure: plain('NAIadventure', 'bool', 'notSet'),
    presetNaiAppendName: plain('NAIappendName', 'bool', 'notSet'),
    presetEnableCustomFlags: plain('enableCustomFlags', 'bool', { default: false }),
    // The only number-list default is the empty list, which is also a valid `readonly string[]` default.
    presetCustomFlags: plain('customFlags', 'numberList', { default: [] }),
    presetSepParamMemoryTemperature: inSepParam('memory', 'temperature'),
    presetSepParamMemoryTopK: inSepParam('memory', 'top_k'),
    presetSepParamMemoryRepetitionPenalty: inSepParam('memory', 'repetition_penalty'),
    presetSepParamMemoryMinP: inSepParam('memory', 'min_p'),
    presetSepParamMemoryTopA: inSepParam('memory', 'top_a'),
    presetSepParamMemoryTopP: inSepParam('memory', 'top_p'),
    presetSepParamMemoryFrequencyPenalty: inSepParam('memory', 'frequency_penalty'),
    presetSepParamMemoryPresencePenalty: inSepParam('memory', 'presence_penalty'),
    presetSepParamMemoryThinkingType: inSepParam('memory', 'thinking_type'),
    presetSepParamMemoryThinkingTokens: inSepParam('memory', 'thinking_tokens'),
    presetSepParamMemoryAdaptiveThinkingEffort: inSepParam('memory', 'adaptive_thinking_effort'),
    presetSepParamMemoryDeepseekThinkingType: inSepParam('memory', 'deepseek_thinking_type'),
    presetSepParamMemoryDeepseekReasoningEffort: inSepParam('memory', 'deepseek_reasoning_effort'),
    presetSepParamMemoryReasoningEffort: inSepParam('memory', 'reasoning_effort'),
    presetSepParamMemoryVerbosity: inSepParam('memory', 'verbosity'),
    presetSepParamEmotionTemperature: inSepParam('emotion', 'temperature'),
    presetSepParamEmotionTopK: inSepParam('emotion', 'top_k'),
    presetSepParamEmotionRepetitionPenalty: inSepParam('emotion', 'repetition_penalty'),
    presetSepParamEmotionMinP: inSepParam('emotion', 'min_p'),
    presetSepParamEmotionTopA: inSepParam('emotion', 'top_a'),
    presetSepParamEmotionTopP: inSepParam('emotion', 'top_p'),
    presetSepParamEmotionFrequencyPenalty: inSepParam('emotion', 'frequency_penalty'),
    presetSepParamEmotionPresencePenalty: inSepParam('emotion', 'presence_penalty'),
    presetSepParamEmotionThinkingType: inSepParam('emotion', 'thinking_type'),
    presetSepParamEmotionThinkingTokens: inSepParam('emotion', 'thinking_tokens'),
    presetSepParamEmotionAdaptiveThinkingEffort: inSepParam('emotion', 'adaptive_thinking_effort'),
    presetSepParamEmotionDeepseekThinkingType: inSepParam('emotion', 'deepseek_thinking_type'),
    presetSepParamEmotionDeepseekReasoningEffort: inSepParam('emotion', 'deepseek_reasoning_effort'),
    presetSepParamEmotionReasoningEffort: inSepParam('emotion', 'reasoning_effort'),
    presetSepParamEmotionVerbosity: inSepParam('emotion', 'verbosity'),
    presetSepParamTranslateTemperature: inSepParam('translate', 'temperature'),
    presetSepParamTranslateTopK: inSepParam('translate', 'top_k'),
    presetSepParamTranslateRepetitionPenalty: inSepParam('translate', 'repetition_penalty'),
    presetSepParamTranslateMinP: inSepParam('translate', 'min_p'),
    presetSepParamTranslateTopA: inSepParam('translate', 'top_a'),
    presetSepParamTranslateTopP: inSepParam('translate', 'top_p'),
    presetSepParamTranslateFrequencyPenalty: inSepParam('translate', 'frequency_penalty'),
    presetSepParamTranslatePresencePenalty: inSepParam('translate', 'presence_penalty'),
    presetSepParamTranslateThinkingType: inSepParam('translate', 'thinking_type'),
    presetSepParamTranslateThinkingTokens: inSepParam('translate', 'thinking_tokens'),
    presetSepParamTranslateAdaptiveThinkingEffort: inSepParam('translate', 'adaptive_thinking_effort'),
    presetSepParamTranslateDeepseekThinkingType: inSepParam('translate', 'deepseek_thinking_type'),
    presetSepParamTranslateDeepseekReasoningEffort: inSepParam('translate', 'deepseek_reasoning_effort'),
    presetSepParamTranslateReasoningEffort: inSepParam('translate', 'reasoning_effort'),
    presetSepParamTranslateVerbosity: inSepParam('translate', 'verbosity'),
    presetSepParamOtherAxTemperature: inSepParam('otherAx', 'temperature'),
    presetSepParamOtherAxTopK: inSepParam('otherAx', 'top_k'),
    presetSepParamOtherAxRepetitionPenalty: inSepParam('otherAx', 'repetition_penalty'),
    presetSepParamOtherAxMinP: inSepParam('otherAx', 'min_p'),
    presetSepParamOtherAxTopA: inSepParam('otherAx', 'top_a'),
    presetSepParamOtherAxTopP: inSepParam('otherAx', 'top_p'),
    presetSepParamOtherAxFrequencyPenalty: inSepParam('otherAx', 'frequency_penalty'),
    presetSepParamOtherAxPresencePenalty: inSepParam('otherAx', 'presence_penalty'),
    presetSepParamOtherAxThinkingType: inSepParam('otherAx', 'thinking_type'),
    presetSepParamOtherAxThinkingTokens: inSepParam('otherAx', 'thinking_tokens'),
    presetSepParamOtherAxAdaptiveThinkingEffort: inSepParam('otherAx', 'adaptive_thinking_effort'),
    presetSepParamOtherAxDeepseekThinkingType: inSepParam('otherAx', 'deepseek_thinking_type'),
    presetSepParamOtherAxDeepseekReasoningEffort: inSepParam('otherAx', 'deepseek_reasoning_effort'),
    presetSepParamOtherAxReasoningEffort: inSepParam('otherAx', 'reasoning_effort'),
    presetSepParamOtherAxVerbosity: inSepParam('otherAx', 'verbosity'),
    presetSepParamOverridesTemperature: inSepParam('overrides', 'temperature'),
    presetSepParamOverridesTopK: inSepParam('overrides', 'top_k'),
    presetSepParamOverridesRepetitionPenalty: inSepParam('overrides', 'repetition_penalty'),
    presetSepParamOverridesMinP: inSepParam('overrides', 'min_p'),
    presetSepParamOverridesTopA: inSepParam('overrides', 'top_a'),
    presetSepParamOverridesTopP: inSepParam('overrides', 'top_p'),
    presetSepParamOverridesFrequencyPenalty: inSepParam('overrides', 'frequency_penalty'),
    presetSepParamOverridesPresencePenalty: inSepParam('overrides', 'presence_penalty'),
    presetSepParamOverridesThinkingType: inSepParam('overrides', 'thinking_type'),
    presetSepParamOverridesThinkingTokens: inSepParam('overrides', 'thinking_tokens'),
    presetSepParamOverridesAdaptiveThinkingEffort: inSepParam('overrides', 'adaptive_thinking_effort'),
    presetSepParamOverridesDeepseekThinkingType: inSepParam('overrides', 'deepseek_thinking_type'),
    presetSepParamOverridesDeepseekReasoningEffort: inSepParam('overrides', 'deepseek_reasoning_effort'),
    presetSepParamOverridesReasoningEffort: inSepParam('overrides', 'reasoning_effort'),
    presetSepParamOverridesVerbosity: inSepParam('overrides', 'verbosity'),
    // `null` and absent both mean no template; a stored non-list reads as no template too. Only the enabling switch creates
    // the list, and its undo writes `null`. The writer does not normalize: a carried unknown role stays as stored.
    presetPromptTemplate: plain('promptTemplate', 'promptItemList', 'notSet', { unset: 'null' }),
    // The display name of the grid-picked OpenRouter model. `setPreset` never takes an absent slot name as a value of its own.
    presetOpenrouterRequestModelName: plain('openrouterRequestModelName', 'text', 'keeps'),
}

// The value a container is created with by the first write into an absent or null one: what `setPreset` gives a slot
// without it (`dynamicOutput` is assigned as is there, so its created seed holds every key off).
const PRESET_CONTAINER_SEEDS = {
    promptSettings: { assistantPrefill: '', postEndInnerFormat: '', sendChatAsSystem: false, sendName: false, utilOverride: false, maxThoughtTagDepth: -1 },
    dynamicOutput: {
        autoAdjustSchema: false,
        dynamicMessages: false,
        dynamicMemory: false,
        dynamicResponseTiming: false,
        dynamicOutputPrompt: false,
        showTypingEffect: false,
        dynamicRequest: false,
    },
    seperateModels: { memory: '', emotion: '', translate: '', otherAx: '' },
    fallbackModels: { memory: [], emotion: [], translate: [], otherAx: [], model: [] },
    openrouterProvider: { order: [], only: [], ignore: [] },
    reverseProxyOobaArgs: { mode: 'instruct' },
    // The five blocks start empty, as `setPreset` and `setTaskMode` create them; `taskModes` is never part of the seed.
    seperateParameters: { memory: {}, emotion: {}, translate: {}, otherAx: {}, overrides: {} },
} as const satisfies {
    promptSettings: PromptSettings
    dynamicOutput: DynamicOutput
    seperateModels: Database['seperateModels']
    fallbackModels: { readonly [K in keyof Database['fallbackModels']]: readonly string[] }
    openrouterProvider: { readonly [K in keyof Database['openrouterProvider']]: readonly string[] }
    reverseProxyOobaArgs: Database['reverseProxyOobaArgs']
    seperateParameters: Database['seperateParameters']
}

export function isPresetContainerName(name: string): name is PresetContainerName {
    return Object.hasOwn(PRESET_CONTAINER_SEEDS, name)
}

// A new copy on every call, so no two presets share a container.
export function freshPresetContainerSeed(name: PresetContainerName): Record<string, unknown> {
    return structuredClone(PRESET_CONTAINER_SEEDS[name]) as Record<string, unknown>
}

// The containers a slot and the working settings may still hold as one object (hand-built state, a plugin write, a test
// seed): setPreset and presetFromWorkingSettings give each holder its own copy, but nothing forbids sharing. A write into
// one never mutates the live container: it replaces it with a copy, which also keeps this layer correct without the producers.
export const PRESET_SHARED_CONTAINERS: readonly PresetContainerName[] = ['openrouterProvider']

// The containers whose absent slot value is the working object (`setPreset` copies `newPres.ooba ?? db.ooba` whole), so a
// first write into an absent slot container starts from a plain copy of the whole effective object: a one-key object
// would drop every other key on the next switch. The names are slot names (`botPreset` properties): the working property
// of `NAISettings` is spelled `NAIsettings`, so the adapter classifies by `spec.slot`.
export const PRESET_EFFECTIVE_CONTAINERS: readonly string[] = ['ooba', 'NAISettings', 'ainconfig']

export function isEffectivePresetContainer(name: string): boolean {
    return PRESET_EFFECTIVE_CONTAINERS.includes(name)
}

export function isSharedPresetContainer(name: string): name is PresetContainerName {
    return isPresetContainerName(name) && PRESET_SHARED_CONTAINERS.includes(name)
}

// The mode pair is a path of the preset kind but not a row of the table (it spans two stored properties), so it is named first.
export function isPresetPath(path: string): path is PresetPath {
    return path === PRESET_SEP_MODES_PATH || Object.hasOwn(PRESET_FIELDS, path)
}

function numberAllowed(range: PresetNumberRange | undefined, value: number): boolean {
    if (range === undefined) {
        return true
    }
    if (range.disableable === true && value === DISABLED_NUMBER) {
        return true
    }
    if (range.integer === true && !Number.isInteger(value)) {
        return false
    }
    return (range.min === undefined || value >= range.min) && (range.max === undefined || value <= range.max)
}

// Whether the form may write `value` to `path`: the field's kind, one of the offered options for an enum, a number
// inside the field's range, every bias value inside the range and every entry of a restricted text list one of the
// offered items or already in `current` (the list the form read). Undo, redo and restore never ask: a value that was
// read from a slot is put back exactly.
export function presetValueAllowed(path: PresetPath, value: unknown, current: readonly string[] = []): boolean {
    if (path === PRESET_SEP_MODES_PATH || !valueMatchesKind(path, value)) {
        return false
    }
    const spec = PRESET_FIELDS[path]
    if (Array.isArray(value)) {
        if (spec.value === 'biasList') {
            return (value as readonly (readonly [string, number])[]).every((row) => numberAllowed(spec.range, row[1]))
        }
        const items = spec.items
        return items === undefined || (value as readonly string[]).every((entry) => items.includes(entry) || current.includes(entry))
    }
    if (spec.options !== undefined && (typeof value === 'string' || typeof value === 'number') && !spec.options.includes(value)) {
        return false
    }
    return typeof value !== 'number' || numberAllowed(spec.range, value)
}
