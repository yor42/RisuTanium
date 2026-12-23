/**
 * The shared shapes and literal allow-lists of the owned suggestion cards: the app's settings, one persona, one module and one preset. A leaf: only
 * types are imported, so the sink, the fingerprint, the reader and the card can all use it without loading the proposal
 * graph. Every list below is a literal on purpose: a later widening of what a tool may read never widens what a card may write.
 */
import type { IrisCardTarget } from '../process/utility/conversations/irisCards'
import type { JsonValue } from '../storage/blockFrame'
import type { IrisListCardRow, IrisLoreProposal, IrisRegexProposal } from './irisListKind'

/** The only keys of the database a settings card writes. `moduleIntergration` is not among them: it decides which modules are referenced. */
export const IRIS_SETTINGS_WRITE_KEYS = ['temperature', 'maxResponse', 'theme', 'lineHeight', 'enabledModules'] as const
export type IrisSettingsWriteKey = (typeof IRIS_SETTINGS_WRITE_KEYS)[number]
export type IrisScalarSettingKey = Exclude<IrisSettingsWriteKey, 'enabledModules'>

/** The chat themes the Display settings offer; the empty value is the standard theme. */
export const IRIS_THEME_OPTIONS: readonly string[] = ['', 'waifu', 'mobilechat', 'cardboard', 'customHTML']

/** The tool argument of each scalar setting and the database key it writes. */
export const IRIS_SETTINGS_ARGS = {
    temperature: 'temperature',
    maxResponse: 'maxResponse',
    theme: 'theme',
    lineHeight: 'lineHeight',
} as const satisfies Record<string, IrisScalarSettingKey>

export const IRIS_MODULE_IDS_MAX = 20

/** The tool argument of each persona field and the persona field `editPersona` writes. */
export const IRIS_PERSONA_ARGS = {
    name: 'name',
    description: 'personaPrompt',
    note: 'note',
} as const
export type IrisPersonaArg = keyof typeof IRIS_PERSONA_ARGS
export type IrisPersonaPath = (typeof IRIS_PERSONA_ARGS)[IrisPersonaArg]

export const IRIS_PERSONA_NAME_MAX = 200

/**
 * The one model-facing text for every refusal of a module toggle that names the module (an id no row lists, an id more than one
 * row answers to, a module with an MCP server). It names no cause, so the refusal does not make the MCP state readable.
 */
export const MODULE_TOGGLE_REFUSED = 'that module cannot be turned on or off by a suggestion. The person can change it in Settings.'

/**
 * The only fields a module card writes, by tool argument, as the Studio field paths they are written through. lowLevelAccess,
 * namespace, hideIcon and mcp are not among them: a module card never changes which rows answer to a reference or what
 * runs on a module.
 */
export const IRIS_MODULE_FIELDS = {
    name: 'moduleName',
    description: 'moduleDescription',
    backgroundEmbedding: 'backgroundEmbedding',
    customModuleToggle: 'customModuleToggle',
} as const
export type IrisModuleArg = keyof typeof IRIS_MODULE_FIELDS
export type IrisModulePath = (typeof IRIS_MODULE_FIELDS)[IrisModuleArg]

/**
 * The only fields a preset card writes, by tool argument (the key the preset read shows), as the Studio field paths they are
 * written through. Written out here on purpose: a later widening of what the preset read shows never widens what a card writes.
 * No key, URL, model, provider, proxy, sub-model or module-integration path is named, and presetModuleIntegration is left out
 * because choosing a preset copies it into the setting that decides which modules are referenced.
 */
export const IRIS_PRESET_FIELDS = {
    name: 'presetName',
    temperature: 'presetTemperature',
    maxContext: 'presetMaxContext',
    maxResponse: 'presetMaxResponse',
    frequencyPenalty: 'presetFrequencyPenalty',
    PresensePenalty: 'presetPresencePenalty',
    top_p: 'presetTopP',
    top_k: 'presetTopK',
    repetition_penalty: 'presetRepetitionPenalty',
    min_p: 'presetMinP',
    top_a: 'presetTopA',
    mainPrompt: 'presetMainPrompt',
    jailbreak: 'presetJailbreak',
    globalNote: 'presetGlobalNote',
} as const
export type IrisPresetArg = keyof typeof IRIS_PRESET_FIELDS
export type IrisPresetPath = (typeof IRIS_PRESET_FIELDS)[IrisPresetArg]

/** Whom a stored owned card is about. */
export type IrisOwnedOwner = Extract<IrisCardTarget, { k: 'settings' | 'persona' | 'module' | 'preset' }>

/** What one setting held before: a scalar the database has or lacks. */
export type IrisBeforeScalar = { had: true, value: string | number } | { had: false }

export type IrisOwnedChange =
    | { kind: 'scalar', path: IrisScalarSettingKey, before: IrisBeforeScalar, after: string | number }
    | { kind: 'module', path: 'enabledModules', id: string, before: boolean, after: boolean }
    | { kind: 'persona', arg: IrisPersonaArg, path: IrisPersonaPath, before: string, after: string }
    /** A text or number field of a module or a preset, written through its Studio field path. */
    | { kind: 'field', arg: string, path: IrisModulePath | IrisPresetPath, before: IrisBeforeScalar, after: string | number }
    /** The lorebook or the regex scripts of a module, or the regex scripts of a preset, as the list proposal the card shows and Apply writes. */
    | { kind: 'list', proposal: IrisLoreProposal | IrisRegexProposal }
    /**
     * The prompt template of a preset: the whole list as read and as it reads after every change, written as one Studio History step
     * of the template path. `rows` is what the card shows, one per change, in the order given.
     */
    | { kind: 'template', before: readonly JsonValue[], after: readonly JsonValue[], rows: readonly IrisListCardRow[] }

/** The frozen suggestion an owned card shows and Apply writes; nothing in it is writable. */
export type IrisOwnedProposal = {
    id: string
    tool: string
    owner: IrisOwnedOwner
    /** The name of the owner when the suggestion was read: "Settings" is a label the card supplies, a persona's is its shown name. */
    ownerName: string
    changes: readonly IrisOwnedChange[]
}

/** What an owned card shows besides its changes, read live at each read: the toggled module's name and Low Level Access flag, in change order. */
export type IrisOwnedFact = { id: string, name: string, lowLevel: boolean }
