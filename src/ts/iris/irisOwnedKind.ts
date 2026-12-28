/**
 * The shared shapes and literal allow-lists of the owned suggestion cards: the app's settings, one persona, one module and one preset. A leaf: only
 * types are imported, so the sink, the fingerprint, the reader and the card can all use it without loading the proposal
 * graph. Every list below is a literal on purpose: a later widening of what a tool may read never widens what a card may write.
 */
import type { IrisCardTarget } from '../process/utility/conversations/irisCards'
import type { JsonValue } from '../storage/blockFrame'
import type { IrisListCardRow, IrisLoreProposal, IrisRegexProposal } from './irisListKind'

/** The chat themes the Display settings offer; the empty value is the standard theme. */
export const IRIS_THEME_OPTIONS: readonly string[] = ['', 'waifu', 'mobilechat', 'cardboard', 'customHTML']

/** What a setting accepts from a suggestion. A `model` value is an id the app's own model picker offers without a caution, never a plugin's. */
export type IrisSettingRule =
    | { kind: 'number', whole: boolean, min: number, max?: number, about: string }
    | { kind: 'option', options: readonly string[], about: string }
    | { kind: 'switch', about: string }
    | { kind: 'model', about: string }

const whole = (min: number, max: number | undefined, about: string): IrisSettingRule => ({ kind: 'number', whole: true, min, ...(max === undefined ? {} : { max }), about })
const decimal = (min: number, max: number, about: string): IrisSettingRule => ({ kind: 'number', whole: false, min, max, about })
const option = (options: readonly string[], about: string): IrisSettingRule => ({ kind: 'option', options, about })
const onOff = (about: string): IrisSettingRule => ({ kind: 'switch', about })
const model = (about: string): IrisSettingRule => ({ kind: 'model', about })

/**
 * Every plain setting a settings card writes, by database key (also its tool argument), in apply order, with what it accepts.
 * No key, server address, plugin, permission, experimental switch, custom CSS or HTML, or switch that asks before a deletion is
 * named here, and none may be added: a page or card the model read could have suggested the value.
 */
export const IRIS_SETTING_RULES = {
    temperature: whole(0, 200, 'The temperature times 100.'),
    maxResponse: whole(0, undefined, 'The maximum response length in tokens.'),
    theme: option(IRIS_THEME_OPTIONS, 'The chat theme.'),
    lineHeight: decimal(0.5, 3, 'The line height.'),
    zoomsize: whole(50, 200, 'The chat text size in percent.'),
    iconsize: whole(50, 200, 'The icon size in percent.'),
    textAreaSize: whole(-5, 5, 'The input area size, 0 is the default.'),
    textAreaTextSize: whole(0, 3, 'The input text size, 0 is the default.'),
    sideBarSize: whole(0, 3, 'The sidebar size, 0 is the default.'),
    assetWidth: whole(-1, 40, 'The widest an asset image is shown, in rem; -1 is unlimited, 0 hides them.'),
    animationSpeed: decimal(0, 1, 'The animation time in seconds; 0 is no animation.'),
    waifuWidth: whole(50, 200, 'The chat width of the waifu theme in percent.'),
    waifuWidth2: whole(20, 150, 'The character size of the waifu theme in percent.'),
    font: option(['default', 'timesnewroman'], 'The chat font.'),
    textTheme: option(['standard', 'highcontrast'], 'The text colors.'),
    roundIcons: onOff('Round icons.'),
    textBorder: onOff('Outlined text.'),
    textScreenRounded: onOff('A rounded text screen.'),
    sendWithEnter: onOff('The Enter key sends the message.'),
    swipe: onOff('Swiping regenerates a reply.'),
    fixedChatTextarea: onOff('The input area stays at the bottom of the chat.'),
    clickToEdit: onOff('Clicking a message edits it.'),
    autoScrollToNewMessage: onOff('Scroll to a new message.'),
    alwaysScrollToNewMessage: onOff('Scroll to a new message from any scroll position.'),
    newMessageButtonStyle: option(['bottom-center', 'bottom-right', 'bottom-left', 'floating-circle', 'right-center', 'top-bar'], 'The style of the new message button.'),
    showMemoryLimit: onOff('Show where the memory limit is.'),
    showFirstMessagePages: onOff('Show the page of the first message.'),
    hideAllImages: onOff('Hide all images.'),
    showFolderName: onOff('Show folder names in their icons.'),
    useChatCopy: onOff('Show a copy button on messages.'),
    playMessage: onOff('Play a sound when a reply arrives.'),
    maxContext: whole(0, undefined, 'The maximum context size in tokens.'),
    frequencyPenalty: whole(0, 200, 'The frequency penalty times 100.'),
    PresensePenalty: whole(0, 200, 'The presence penalty times 100.'),
    top_p: decimal(0, 1, 'Top P.'),
    top_k: whole(0, 100, 'Top K.'),
    min_p: decimal(0, 1, 'Min P.'),
    top_a: decimal(0, 1, 'Top A.'),
    repetition_penalty: decimal(0, 2, 'The repetition penalty.'),
    reasoningEffort: whole(-1, 4, 'The reasoning effort: -1 minimal or none, 0 low, 1 medium, 2 high, 3 extra high, 4 max. Not every model takes every level.'),
    verbosity: whole(0, 2, 'The verbosity: 0 low, 1 medium, 2 high.'),
    loreBookDepth: whole(0, undefined, 'How many messages the lorebook search reads.'),
    loreBookToken: whole(0, undefined, 'The most tokens lorebook entries take.'),
    aiModel: model('The id of the main model.'),
    subModel: model('The id of the auxiliary model.'),
} as const satisfies Record<string, IrisSettingRule>

export type IrisScalarSettingKey = keyof typeof IRIS_SETTING_RULES
export const IRIS_SCALAR_SETTING_KEYS = Object.keys(IRIS_SETTING_RULES) as IrisScalarSettingKey[]

/** The only keys of the database a settings card writes. `moduleIntergration` is not among them: it decides which modules are referenced. */
export const IRIS_SETTINGS_WRITE_KEYS: readonly string[] = [...IRIS_SCALAR_SETTING_KEYS, 'enabledModules']

export type IrisSettingValue = string | number | boolean

/** What `db` holds now for a scalar setting; a value of the wrong type reads as absent. */
export function settingReading(db: object, key: IrisScalarSettingKey): IrisBeforeSetting {
    const value: unknown = (db as Record<string, unknown>)[key]
    return settingValueFits(key, value) ? { had: true, value } : { had: false }
}

/** Whether a stored value is of the type the setting's rule takes. Ranges, option lists and the model list are not asked. */
export function settingValueFits(key: IrisScalarSettingKey, value: unknown): value is IrisSettingValue {
    switch ((IRIS_SETTING_RULES[key] as IrisSettingRule).kind) {
        case 'number': return typeof value === 'number' && Number.isFinite(value)
        case 'switch': return typeof value === 'boolean'
        case 'option':
        case 'model': return typeof value === 'string'
    }
}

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

/** The preset card arguments whose field holds a number; the others hold text. Agrees with `PRESET_FIELDS`, named here so a settings Apply does not load the Studio graph. */
export const IRIS_PRESET_NUMBER_ARGS: readonly IrisPresetArg[] = [
    'temperature', 'maxContext', 'maxResponse', 'frequencyPenalty', 'PresensePenalty', 'top_p', 'top_k', 'repetition_penalty', 'min_p', 'top_a',
]

/** Whom a stored owned card is about. */
export type IrisOwnedOwner = Extract<IrisCardTarget, { k: 'settings' | 'persona' | 'module' | 'preset' }>

/** What one setting held before: a scalar the database has or lacks. */
export type IrisBeforeScalar = { had: true, value: string | number } | { had: false }
export type IrisBeforeSetting = { had: true, value: IrisSettingValue } | { had: false }

export type IrisOwnedChange =
    | { kind: 'scalar', path: IrisScalarSettingKey, before: IrisBeforeSetting, after: IrisSettingValue }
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

/**
 * What an owned card shows besides its changes, read live at each read: the toggled module's name and Low Level Access flag, in
 * change order, then the name of each model a changed model setting held or gets.
 */
export type IrisOwnedFact = { id: string, name: string, lowLevel: boolean }
