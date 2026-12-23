/**
 * The shared shapes and literal allow-lists of the owned suggestion cards: the app's settings and one persona. A leaf: only
 * types are imported, so the sink, the fingerprint, the reader and the card can all use it without loading the proposal
 * graph. Every list below is a literal on purpose: a later widening of what a tool may read never widens what a card may write.
 */
import type { IrisCardTarget } from '../process/utility/conversations/irisCards'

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

/** Whom a stored owned card is about. */
export type IrisOwnedOwner = Extract<IrisCardTarget, { k: 'settings' | 'persona' }>

/** What one setting held before: a scalar the database has or lacks. */
export type IrisBeforeScalar = { had: true, value: string | number } | { had: false }

export type IrisOwnedChange =
    | { kind: 'scalar', path: IrisScalarSettingKey, before: IrisBeforeScalar, after: string | number }
    | { kind: 'module', path: 'enabledModules', id: string, before: boolean, after: boolean }
    | { kind: 'persona', arg: IrisPersonaArg, path: IrisPersonaPath, before: string, after: string }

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
