// Which provider rows the preset form shows for the preset's OWN settings: the model, sub model, instruct switch and chat
// template the preset holds (the working copy for the active preset, the slot for another), never the working values of
// a different preset. The placement rules are classic's: `providerPlacement.ts` for the models, and the Jinja item of the
// chat format data for the Jinja text, so the form and the classic page cannot drift apart. Pure reads: nothing writes.

import { language } from '../../../lang'
import { chatFormatSettingsItems } from '../../setting/chatFormatSettingsData'
import { OOBA_ARG_MODE_ROW, OOBA_LEAF_ROWS, oobaArgRowsFor, oobaArgsInstructionMode, showsOobaArgs, showsOobaParams, type OobaArgMode, type OobaArgRow, type OobaLeafRow } from '../../setting/oobaBlocks'
import { AIN_ROWS, NAI_FLAG_ROWS, NAI_ROWS, showsAinParams, showsNaiFlags, showsNaiParams, type AinSliderRow, type NaiFlagRow, type NaiRow } from '../../setting/novelBlocks'
import { customFlagRowsFor, type CustomFlagRow } from '../../setting/customFlagBlocks'
import { LLMProvider } from '../../model/types'
import { isReverseProxyModel, openrouterRowsFor, showsChatFormat, type OPENROUTER_ROWS } from '../../setting/providerPlacement'
import type { SelectOption } from '../../setting/types'
import { DBState } from '../../stores.svelte'
import { PRESET_FIELDS, type PresetPath } from './presetFields'
import { presetParamContext } from './presetParams'
import { presetStateOf, readPresetField } from './presetTarget'

export interface PresetProviderView {
    // The chat template choice shows.
    readonly chatFormat: boolean
    // The custom (Jinja) template text shows: the chat format shows and the preset's template is the custom one.
    readonly jinja: boolean
    // The proxy request model and the API format show.
    readonly reverseProxy: boolean
    // The OpenRouter rows the preset's own model pair shows, in classic's order.
    readonly openrouterRows: readonly (typeof OPENROUTER_ROWS)[number][]
    // The Ooba parameter rows the preset's own model shows, in classic's order.
    readonly oobaParamRows: readonly OobaLeafRow[]
    // The preset is not the active one and its slot holds no `ooba` object: its rows read the working values.
    readonly oobaInherited: boolean
    // The Ooba argument block shows for the preset's own model and the app-wide Ooba switch.
    readonly oobaArgs: boolean
    // The argument mode choice shows: the block is not in instruction mode.
    readonly oobaArgsModeChoice: boolean
    // The argument rows for the preset's own model and its own mode, in classic's order.
    readonly oobaArgRows: readonly OobaArgRow[]
    // The two NovelAI flag checks show: the preset's own main or sub model has the NovelAI provider.
    readonly naiFlagRows: readonly NaiFlagRow[]
    // The NovelAI parameter rows the preset's own main model shows, in classic's order.
    readonly naiParamRows: readonly NaiRow[]
    // The preset is not the active one and its slot holds no `NAISettings` object: its rows read the working values.
    readonly naiInherited: boolean
    // The NovelList parameter rows the preset's own main model shows, in classic's order.
    readonly ainParamRows: readonly AinSliderRow[]
    // The preset is not the active one and its slot holds no `ainconfig` object: its rows read the working values.
    readonly ainInherited: boolean
    // The preset's OWN custom flags switch is on (never the working switch of another preset).
    readonly customFlagsOn: boolean
    // The custom flag buttons the preset's own switch shows, in classic's order.
    readonly customFlagRows: readonly CustomFlagRow[]
}

const HIDDEN: PresetProviderView = { chatFormat: false, jinja: false, reverseProxy: false, openrouterRows: [], oobaParamRows: [], oobaInherited: false, oobaArgs: false, oobaArgsModeChoice: false, oobaArgRows: [], naiFlagRows: [], naiParamRows: [], naiInherited: false, ainParamRows: [], ainInherited: false, customFlagsOn: false, customFlagRows: [] }

function isOobaArgMode(value: unknown): value is OobaArgMode {
    return OOBA_ARG_MODE_ROW.options.some((option) => option.value === value)
}

// The mode the preset's own argument block holds; a block without a known mode reads as the module's fallback.
function oobaModeOf(id: string): OobaArgMode {
    const read = readPresetField(id, 'presetOobaArgsMode')
    return read.had === true && isOobaArgMode(read.value) ? read.value : OOBA_ARG_MODE_ROW.fallback
}

// Whether an inactive preset holds no object of its own under the container slot key.
function inheritedBy(id: string, container: 'ooba' | 'NAISettings' | 'ainconfig'): boolean {
    if (presetStateOf(id)?.active !== false) {
        return false
    }
    const slot = DBState.db.botPresets?.find((preset) => preset?.id === id)
    const own: unknown = slot?.[container]
    return typeof own !== 'object' || own === null || Array.isArray(own)
}

function jinjaItem() {
    return chatFormatSettingsItems.find((item) => item.id === 'chatFormat.jinjaTemplate')
}

export function presetProviderView(id: string): PresetProviderView {
    const ctx = presetParamContext(id)
    if (ctx === null) {
        return HIDDEN
    }
    const instruct = readPresetField(id, 'presetUseInstructPrompt')
    const chatFormat = showsChatFormat(ctx.db.aiModel, instruct.had && instruct.value === true)
    // A template the slot does not hold is the working one: switching to the preset keeps it.
    const template = readPresetField(id, 'presetInstructChatTemplate')
    const instructChatTemplate = template.had && typeof template.value === 'string' ? template.value : DBState.db.instructChatTemplate
    const jinja = chatFormat && (jinjaItem()?.condition?.({ ...ctx, db: { ...ctx.db, instructChatTemplate } }) ?? false)
    const aiModel = ctx.db.aiModel
    const params = showsOobaParams(aiModel)
    const switchOn = DBState.db.reverseProxyOobaMode === true
    const naiParams = showsNaiParams(aiModel, ctx.modelInfo.format)
    const ainParams = showsAinParams(aiModel, ctx.modelInfo.format)
    const flagSwitch = readPresetField(id, 'presetEnableCustomFlags')
    const customFlagsOn = flagSwitch.had === true && flagSwitch.value === true
    return {
        chatFormat,
        jinja,
        reverseProxy: isReverseProxyModel(aiModel, ctx.db.subModel),
        openrouterRows: openrouterRowsFor(aiModel, ctx.db.subModel),
        oobaParamRows: params ? OOBA_LEAF_ROWS : [],
        oobaInherited: params && inheritedBy(id, 'ooba'),
        oobaArgs: showsOobaArgs(aiModel, switchOn),
        oobaArgsModeChoice: showsOobaArgs(aiModel, switchOn) && !oobaArgsInstructionMode(aiModel),
        oobaArgRows: oobaArgRowsFor(aiModel, switchOn, oobaModeOf(id)),
        naiFlagRows: showsNaiFlags(ctx.modelInfo.provider === LLMProvider.NovelAI, ctx.subModelInfo.provider === LLMProvider.NovelAI) ? NAI_FLAG_ROWS : [],
        naiParamRows: naiParams ? NAI_ROWS : [],
        naiInherited: naiParams && inheritedBy(id, 'NAISettings'),
        ainParamRows: ainParams ? AIN_ROWS : [],
        ainInherited: ainParams && inheritedBy(id, 'ainconfig'),
        customFlagsOn,
        customFlagRows: customFlagRowsFor(customFlagsOn),
    }
}

// The preset path a NovelAI parameter row edits, looked up from the adapter table by container and key.
export function naiPathOf(row: NaiRow): PresetPath {
    for (const [path, spec] of Object.entries(PRESET_FIELDS) as [PresetPath, (typeof PRESET_FIELDS)[PresetPath]][]) {
        if (spec.slot === 'NAISettings' && spec.key === row.key) {
            return path
        }
    }
    throw new Error(`No preset path for the NovelAI parameter ${row.key}`)
}

// The preset path a NovelList parameter row edits.
export function ainPathOf(row: AinSliderRow): PresetPath {
    for (const [path, spec] of Object.entries(PRESET_FIELDS) as [PresetPath, (typeof PRESET_FIELDS)[PresetPath]][]) {
        if (spec.slot === 'ainconfig' && spec.key === row.key) {
            return path
        }
    }
    throw new Error(`No preset path for the NovelList parameter ${row.key}`)
}

// The preset path a NovelAI flag row edits: a flag is a top-level slot field with no key.
export function naiFlagPathOf(row: NaiFlagRow): PresetPath {
    for (const [path, spec] of Object.entries(PRESET_FIELDS) as [PresetPath, (typeof PRESET_FIELDS)[PresetPath]][]) {
        if (spec.slot === row.key && spec.key === undefined) {
            return path
        }
    }
    throw new Error(`No preset path for the NovelAI flag ${row.key}`)
}

// The preset path an Ooba parameter row edits, looked up from the adapter table by container, key and sub-container.
export function oobaParamPathOf(row: OobaLeafRow): PresetPath {
    const subContainer = row.kind === 'nestedCheck' ? row.subContainer : undefined
    for (const [path, spec] of Object.entries(PRESET_FIELDS) as [PresetPath, (typeof PRESET_FIELDS)[PresetPath]][]) {
        if (spec.slot === 'ooba' && spec.key === row.key && spec.subContainer === subContainer) {
            return path
        }
    }
    throw new Error(`No preset path for the Ooba parameter ${row.key}`)
}

// The preset path an Ooba argument row edits.
export function oobaArgPathOf(row: OobaArgRow): PresetPath {
    for (const [path, spec] of Object.entries(PRESET_FIELDS) as [PresetPath, (typeof PRESET_FIELDS)[PresetPath]][]) {
        if (spec.slot === 'reverseProxyOobaArgs' && spec.key === row.key) {
            return path
        }
    }
    throw new Error(`No preset path for the Ooba argument ${row.key}`)
}

// The preset path an OpenRouter row edits, looked up from the adapter table: the request model is the slot's own key, a
// list is a key of the openrouterProvider container.
export function openrouterPathOf(row: (typeof OPENROUTER_ROWS)[number]): PresetPath {
    for (const [path, spec] of Object.entries(PRESET_FIELDS) as [PresetPath, (typeof PRESET_FIELDS)[PresetPath]][]) {
        if (row.container === null ? spec.slot === row.field && spec.key === undefined : spec.slot === row.container && spec.key === row.field) {
            return path
        }
    }
    throw new Error(`No preset path for the OpenRouter row ${row.id}`)
}

// The chat templates classic offers, with the labels it shows, from the one list the classic page renders.
export function chatTemplateOptions(): readonly { readonly value: string; readonly label: string }[] {
    const item = chatFormatSettingsItems.find((candidate) => candidate.id === 'chatFormat.template')
    const table: Readonly<Record<string, unknown>> = language
    return (item?.options?.selectOptions ?? []).map((option: SelectOption) => {
        const translated = option.labelKey === undefined ? undefined : table[option.labelKey]
        return { value: option.value, label: typeof translated === 'string' ? translated : (option.label ?? option.value) }
    })
}
