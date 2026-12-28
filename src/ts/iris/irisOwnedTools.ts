/**
 * The tools of the owned suggestions: one proposes changes to the app's settings, one to a persona, three to a module and three to a preset. A
 * handler writes nothing: it parses, hands one draft to the run's sink, which stores it as a card. Only applying the card
 * writes: the person's Apply tap, their auto-approve choice, or a schedule they
 * switched on. A leaf: only types, the card constants and the fingerprint are imported; the parse modules load by dynamic
 * import so the proposal graph stays out of the static Iris and MCP graph.
 */
import type { MCPTool, RPCToolCallContent } from '../process/mcp/mcplib'
import type { ToolLoopState } from '../process/request/toolLoop'
import {
    IRIS_MODULE_LORE_TOOL, IRIS_MODULE_REGEX_TOOL, IRIS_MODULE_TOOL, IRIS_PERSONA_TOOL, IRIS_PRESET_REGEX_TOOL, IRIS_PRESET_TEMPLATE_TOOL, IRIS_PRESET_TOOL, IRIS_SETTINGS_TOOL,
} from '../process/utility/conversations/irisCards'
import { ownedFpOf } from './irisCardFacts'
import { irisListToolDefs } from './irisListTools'
import { IRIS_MODULE_IDS_MAX, IRIS_PERSONA_NAME_MAX, IRIS_SETTING_RULES, type IrisSettingRule } from './irisOwnedKind'
import type { IrisOwnedStored, IrisProposalSink } from './irisProposalSink'
import { irisSinkRefusalText } from './irisProposalSink'

export const IRIS_PROPOSE_SETTINGS_TOOL = IRIS_SETTINGS_TOOL
export const IRIS_PROPOSE_PERSONA_TOOL = IRIS_PERSONA_TOOL
export const IRIS_PROPOSE_MODULE_TOOL = IRIS_MODULE_TOOL
export const IRIS_PROPOSE_MODULE_LORE_TOOL = IRIS_MODULE_LORE_TOOL
export const IRIS_PROPOSE_MODULE_REGEX_TOOL = IRIS_MODULE_REGEX_TOOL
export const IRIS_PROPOSE_PRESET_TOOL = IRIS_PRESET_TOOL
export const IRIS_PROPOSE_PRESET_REGEX_TOOL = IRIS_PRESET_REGEX_TOOL
export const IRIS_PROPOSE_PRESET_TEMPLATE_TOOL = IRIS_PRESET_TEMPLATE_TOOL

/** The types an added template item may have, as the tool description lists them (the Studio add picker's, without `cot`). */
const TEMPLATE_ADD_KINDS_TEXT = 'plain, jailbreak, chat, persona, description, authornote, lorebook, memory, postEverything, chatML, cache'

const SUGGEST_COMMON = 'Nothing changes until the user taps Apply on the suggestion card; you then see the outcome as a [Note] line.'

/** The choices are named in the description, not in an `enum`: a function declaration may not carry an empty enum value, and the empty string is a valid theme. */
function settingSchema(rule: IrisSettingRule): Record<string, unknown> {
    switch (rule.kind) {
        case 'number': return { type: rule.whole ? 'integer' : 'number', description: `${rule.about} ${rule.max === undefined ? `${rule.min} or more` : `${rule.min} to ${rule.max}`}.` }
        case 'option': return { type: 'string', description: `${rule.about} One of: ${rule.options.filter((option) => option !== '').map((option) => `"${option}"`).join(', ')}${rule.options.includes('') ? ', or an empty string for the default' : ''}.` }
        case 'switch': return { type: 'boolean', description: rule.about }
        case 'model': return { type: 'string', description: `${rule.about} Only a model the app lists; an unknown id is answered with the matching ones.` }
    }
}

export const SETTINGS_TOOL: MCPTool = {
    name: IRIS_PROPOSE_SETTINGS_TOOL,
    description: `Suggest changes to settings of the app (its look, how chats behave, reply values, the models), or turning modules on or off for all chats. Read the current values with app_read_settings first. Name only what to change. ${SUGGEST_COMMON}`,
    inputSchema: {
        type: 'object',
        properties: {
            ...Object.fromEntries(Object.entries(IRIS_SETTING_RULES).map(([key, rule]) => [key, settingSchema(rule)])),
            enableModules: { type: 'array', items: { type: 'string' }, description: `Ids of modules (from app_list) to turn on for all chats, at most ${IRIS_MODULE_IDS_MAX}.` },
            disableModules: { type: 'array', items: { type: 'string' }, description: `Ids of modules (from app_list) to turn off for all chats, at most ${IRIS_MODULE_IDS_MAX}.` },
        },
        additionalProperties: false,
    },
}

export const PERSONA_TOOL: MCPTool = {
    name: IRIS_PROPOSE_PERSONA_TOOL,
    description: `Suggest changes to the name, description or note of one of the user's personas. Read it with app_read (kind persona) first. Name only the fields to change, each with its complete new text. ${SUGGEST_COMMON}`,
    inputSchema: {
        type: 'object',
        properties: {
            persona: { type: 'string', description: 'The id or name of the persona, as app_list (kind persona) returns it.' },
            name: { type: 'string', description: `The new name, on one line of at most ${IRIS_PERSONA_NAME_MAX} characters.` },
            description: { type: 'string', description: 'The new description.' },
            note: { type: 'string', description: 'The new note.' },
        },
        required: ['persona'],
        additionalProperties: false,
    },
}

const MODULE_ID_DESCRIPTION = 'The id or name of a module the open character uses, as app_list (kind module) returns it.'
const PRESET_ID_DESCRIPTION = 'The id or name of the preset, as app_list (kind preset) returns it.'
const LIST_COMMON = 'Nothing changes until the user taps Apply on the suggestion card; you then see the outcome as a [Note] line. A suggestion holds one list and at most 10 changes, applied from the first to the last as one all-or-nothing step per change; a larger one is refused, so split it. Every index is the index the read returned, in the list as you read it, whatever earlier changes of the same suggestion do to the order. Each entry may be the target of one change only. Texts are at most 100000 characters.'

export const MODULE_TOOL: MCPTool = {
    name: IRIS_PROPOSE_MODULE_TOOL,
    description: `Suggest changes to the name, description, background embedding or custom toggle of a module the open character uses. Read it with app_read (kind module) first. Name only the fields to change, each with its complete new text. The module is applied only while a character that uses it is open. ${SUGGEST_COMMON}`,
    inputSchema: {
        type: 'object',
        properties: {
            module: { type: 'string', description: MODULE_ID_DESCRIPTION },
            name: { type: 'string', description: `The new name, on one line of at most ${IRIS_PERSONA_NAME_MAX} characters.` },
            description: { type: 'string', description: 'The new description.' },
            backgroundEmbedding: { type: 'string', description: 'The new background embedding (HTML), complete. The user reads it in full and confirms it before it applies.' },
            customModuleToggle: { type: 'string', description: 'The new custom toggle definition, complete.' },
        },
        required: ['module'],
        additionalProperties: false,
    },
}

/** A module or preset list tool built from the character list tool of the same list: the same changes schema, named by owner instead of id. */
function listTool(name: string, source: string, description: string, owner: 'module' | 'preset', ownerDescription: string): MCPTool {
    const def = irisListToolDefs().find((tool) => tool.name === source)
    const schema = JSON.parse(JSON.stringify(def?.inputSchema ?? {})) as { properties?: Record<string, unknown>, required?: string[] }
    const { id: _id, ...rest } = schema.properties ?? {}
    return { name, description, inputSchema: { type: 'object', properties: { [owner]: { type: 'string', description: ownerDescription }, ...rest }, required: [owner, 'changes'], additionalProperties: false } }
}

export const MODULE_LORE_TOOL: MCPTool = listTool(
    IRIS_PROPOSE_MODULE_LORE_TOOL, 'iris-propose-lorebook-edit',
    `Suggest adding, changing, deleting or moving entries and folders of the lorebook of a module the open character uses. Read the entries with app_read (kind module, part lorebook) first; each index is the one that read returned. A folder is deleted only when it is empty after the earlier changes of the suggestion. The module is applied only while a character that uses it is open. ${LIST_COMMON}`,
    'module', MODULE_ID_DESCRIPTION,
)

export const MODULE_REGEX_TOOL: MCPTool = listTool(
    IRIS_PROPOSE_MODULE_REGEX_TOOL, 'iris-propose-regex-edit',
    `Suggest adding, changing, deleting or moving regex scripts of a module the open character uses. Read them with app_read (kind module, part regex) first. The module is applied only while a character that uses it is open. ${LIST_COMMON} The find text, replacement and flags of an added or changed script are shown on the card in full, so together they may total at most 100000 characters per suggestion.`,
    'module', MODULE_ID_DESCRIPTION,
)

export const PRESET_TOOL: MCPTool = {
    name: IRIS_PROPOSE_PRESET_TOOL,
    description: `Suggest changes to the name, sampling numbers or the main prompt, jailbreak or global note of a preset. Read it with app_read (kind preset) first. Name only the fields to change. Numbers are shown as app_read shows them. ${SUGGEST_COMMON}`,
    inputSchema: {
        type: 'object',
        properties: {
            preset: { type: 'string', description: PRESET_ID_DESCRIPTION },
            name: { type: 'string', description: `The new name, on one line of at most ${IRIS_PERSONA_NAME_MAX} characters.` },
            temperature: { type: 'number', description: 'The temperature times 100, 0 to 200.' },
            maxContext: { type: 'number', description: 'The maximum context size in tokens, at least 0.' },
            maxResponse: { type: 'number', description: 'The maximum response length in tokens, 0 or more.' },
            frequencyPenalty: { type: 'number', description: 'The frequency penalty, 0 to 200.' },
            PresensePenalty: { type: 'number', description: 'The presence penalty, 0 to 200.' },
            top_p: { type: 'number', description: 'Top P, 0 to 1.' },
            top_k: { type: 'number', description: 'Top K, 0 to 100.' },
            repetition_penalty: { type: 'number', description: 'The repetition penalty, 0 to 2.' },
            min_p: { type: 'number', description: 'Min P, 0 to 1.' },
            top_a: { type: 'number', description: 'Top A, 0 to 1.' },
            mainPrompt: { type: 'string', description: 'The new main prompt, complete.' },
            jailbreak: { type: 'string', description: 'The new jailbreak prompt, complete.' },
            globalNote: { type: 'string', description: 'The new global note, complete.' },
        },
        required: ['preset'],
        additionalProperties: false,
    },
}

export const PRESET_REGEX_TOOL: MCPTool = listTool(
    IRIS_PROPOSE_PRESET_REGEX_TOOL, 'iris-propose-regex-edit',
    `Suggest adding, changing, deleting or moving regex scripts of a preset. Read them with app_read (kind preset, part regex) first. ${LIST_COMMON} The find text, replacement and flags of an added or changed script are shown on the card in full, so together they may total at most 100000 characters per suggestion.`,
    'preset', PRESET_ID_DESCRIPTION,
)

export const PRESET_TEMPLATE_TOOL: MCPTool = {
    name: IRIS_PROPOSE_PRESET_TEMPLATE_TOOL,
    description: `Suggest adding, changing, deleting or moving the items of the prompt template of a preset. Read the items with app_read (kind preset, part prompt_template) first; each index and type is the one that read returned. A preset with no prompt template cannot take a suggestion. A suggestion holds at most 10 changes, applied from the first to the last as one step; every index is the index the read returned, whatever earlier changes of the same suggestion do to the order, and each item may be the target of one change only. Texts are at most 100000 characters. ${SUGGEST_COMMON}`,
    inputSchema: {
        type: 'object',
        properties: {
            preset: { type: 'string', description: PRESET_ID_DESCRIPTION },
            changes: {
                type: 'array',
                description: 'The changes, in apply order (1 to 10).',
                items: {
                    type: 'object',
                    properties: {
                        op: { type: 'string', enum: ['add', 'change', 'delete', 'move'], description: 'add appends a new item at the end; change sets settings of one item; delete removes one; move places one before another.' },
                        index: { type: 'integer', description: 'The item index as read. Not for add.' },
                        type: { type: 'string', description: `For change, delete and move: the item type exactly as the read returned it, checked against the stored item. For add: the type of the new item, one of ${TEMPLATE_ADD_KINDS_TEXT}.` },
                        before: { type: ['integer', 'null'], description: 'For move: the index of the item to place it before, as read; null or absent for last.' },
                        name: { type: 'string', description: 'The item name, on one line of at most 200 characters.' },
                        text: { type: 'string', description: 'The item text (plain, jailbreak, chatML and cot items).' },
                        type2: { type: 'string', description: 'normal, main or globalNote (plain, jailbreak and cot items).' },
                        role: { type: 'string', description: 'user, bot or system (plain, jailbreak and cot items); all, user, assistant or system (cache items).' },
                        role2: { type: 'string', description: 'user, bot or system (persona, description, memory and author note items).' },
                        innerFormat: { type: ['string', 'null'], description: 'The inner format (persona, description, memory and author note items); null for none.' },
                        defaultText: { type: 'string', description: 'The default text (author note items).' },
                        rangeStart: { type: 'integer', description: 'The first chat message of the range (chat items).' },
                        rangeEnd: { type: ['integer', 'string'], description: 'The last chat message of the range, or "end" (chat items).' },
                        depth: { type: 'integer', description: 'The depth (cache items).' },
                    },
                    required: ['op', 'type'],
                    additionalProperties: false,
                },
            },
        },
        required: ['preset', 'changes'],
        additionalProperties: false,
    },
}

/** Fresh copies of the six module and preset tool definitions, so a caller never shares or changes the module's own. */
export function ownedStudioToolDefs(): MCPTool[] {
    return [MODULE_TOOL, MODULE_LORE_TOOL, MODULE_REGEX_TOOL, PRESET_TOOL, PRESET_REGEX_TOOL, PRESET_TEMPLATE_TOOL].map((tool): MCPTool => JSON.parse(JSON.stringify(tool)))
}

/** Whether `name` is one of the owned propose tools. */
export function isIrisOwnedTool(name: string): boolean {
    return name === IRIS_PROPOSE_SETTINGS_TOOL || name === IRIS_PROPOSE_PERSONA_TOOL
        || name === IRIS_PROPOSE_MODULE_TOOL || name === IRIS_PROPOSE_MODULE_LORE_TOOL || name === IRIS_PROPOSE_MODULE_REGEX_TOOL
        || name === IRIS_PROPOSE_PRESET_TOOL || name === IRIS_PROPOSE_PRESET_REGEX_TOOL || name === IRIS_PROPOSE_PRESET_TEMPLATE_TOOL
}

export interface OwnedEnv {
    sink: IrisProposalSink | undefined
    /** The run's tool loop; a module card needs it to find the characters the run is about. */
    loop?: ToolLoopState
}

function refusal(text: string): RPCToolCallContent[] {
    return [{ type: 'text', text: `Error: ${text}` }]
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const WAITING_TEXT = 'too many suggestions are already waiting for the user, so nothing is pending. Wait for the user to decide on them.'

function stored(result: IrisOwnedStored, shown: string): RPCToolCallContent[] {
    if (result === 'stored') {
        return [{ type: 'text', text: `Shown to the user as a suggestion card ${shown}. Nothing has changed; the user applies or discards it and you will see the outcome as a [Note] line.` }]
    }
    return refusal(result === 'limit' ? WAITING_TEXT : irisSinkRefusalText(result === 'size'))
}

/** Runs one owned propose tool: parses, hands one draft to the sink and answers; nothing is written. */
export async function callOwnedTool(name: string, args: unknown, env: OwnedEnv): Promise<RPCToolCallContent[]> {
    const sink = env.sink
    if (sink === undefined || sink.storeOwned === undefined) {
        return refusal('suggestions are not available in this run')
    }
    if (name === IRIS_PROPOSE_SETTINGS_TOOL) {
        const { parseSettingsArgs, snapshotSettings } = await import('./irisSettingsProposal')
        const parsed = parseSettingsArgs(args)
        if (parsed.ok === false) {
            return refusal(parsed.error)
        }
        const snapshot = snapshotSettings(parsed.parsed)
        if (snapshot.ok === false) {
            return refusal(snapshot.error)
        }
        const result = sink.storeOwned({ tool: name, target: { k: 'settings' }, args, fp: ownedFpOf(snapshot.proposal) })
        return stored(result, 'to change settings')
    }
    if (name === IRIS_PROPOSE_MODULE_TOOL || name === IRIS_PROPOSE_MODULE_LORE_TOOL || name === IRIS_PROPOSE_MODULE_REGEX_TOOL) {
        if (env.loop === undefined) {
            return refusal('suggestions are not available in this run')
        }
        const { draftModuleCard } = await import('./irisModuleProposal')
        const drafted = await draftModuleCard(name, args, env.loop)
        if (drafted.ok === false) {
            return refusal(drafted.error)
        }
        return stored(sink.storeOwned({ tool: name, target: drafted.target, args: drafted.args, fp: drafted.fp }), 'to change a module')
    }
    if (name === IRIS_PROPOSE_PRESET_TOOL || name === IRIS_PROPOSE_PRESET_REGEX_TOOL || name === IRIS_PROPOSE_PRESET_TEMPLATE_TOOL) {
        const { draftPresetCard } = await import('./irisPresetProposal')
        const drafted = draftPresetCard(name, args)
        if (drafted.ok === false) {
            return refusal(drafted.error)
        }
        return stored(sink.storeOwned({ tool: name, target: drafted.target, args: drafted.args, fp: drafted.fp }), 'to change a preset')
    }
    if (name !== IRIS_PROPOSE_PERSONA_TOOL) {
        return refusal(`Iris cannot use ${name}.`)
    }
    if (!isRecord(args) || typeof args.persona !== 'string' || args.persona === '') {
        return refusal('"persona" is required: the id or name of a persona from app_list.')
    }
    const { resolvePersona } = await import('../process/mcp/appdata/appDataResolve')
    const { DBState } = await import('../stores.svelte')
    const resolved = resolvePersona(args.persona, DBState.db)
    if (resolved.status === 'none') {
        return refusal('There is no such persona.')
    }
    if (resolved.status === 'ambiguous') {
        return refusal(`Several personas match that name; use the id of one of: ${resolved.ids.slice(0, 20).join(', ')}`)
    }
    const { persona: _owner, ...fields } = args
    const { parsePersonaArgs, snapshotPersona } = await import('./irisPersonaProposal')
    const parsed = parsePersonaArgs(fields)
    if (parsed.ok === false) {
        return refusal(parsed.error)
    }
    const snapshot = snapshotPersona(resolved.item.id, parsed.parsed)
    if (snapshot.ok === false) {
        return refusal(snapshot.error)
    }
    const result = sink.storeOwned({ tool: name, target: { k: 'persona', id: resolved.item.id }, args: fields, fp: ownedFpOf(snapshot.proposal) })
    return stored(result, 'to change a persona')
}
