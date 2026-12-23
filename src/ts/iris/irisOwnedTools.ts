/**
 * The tools of the two owned suggestions: one proposes changes to the app's settings, one proposes changes to a persona. A
 * handler writes nothing: it parses, hands one draft to the run's sink, which stores it as a card, and the person's Apply tap
 * is the only write. A leaf: only types, the card constants and the fingerprint are imported; the parse modules load by dynamic
 * import so the proposal graph stays out of the static Iris and MCP graph.
 */
import type { MCPTool, RPCToolCallContent } from '../process/mcp/mcplib'
import { IRIS_PERSONA_TOOL, IRIS_SETTINGS_TOOL } from '../process/utility/conversations/irisCards'
import { ownedFpOf } from './irisCardFacts'
import { IRIS_MODULE_IDS_MAX, IRIS_PERSONA_NAME_MAX, IRIS_THEME_OPTIONS } from './irisOwnedKind'
import type { IrisOwnedStored, IrisProposalSink } from './irisProposalSink'
import { irisSinkRefusalText } from './irisProposalSink'

export const IRIS_PROPOSE_SETTINGS_TOOL = IRIS_SETTINGS_TOOL
export const IRIS_PROPOSE_PERSONA_TOOL = IRIS_PERSONA_TOOL

const SUGGEST_COMMON = 'Nothing changes until the user taps Apply on the suggestion card; you then see the outcome as a [Note] line.'

/** The theme values are named here, not in an `enum`: a function declaration may not carry an empty enum value, and the empty string is a valid theme. */
const THEME_DESCRIPTION = `The chat theme. One of: ${IRIS_THEME_OPTIONS.filter((option) => option !== '').map((option) => `"${option}"`).join(', ')}, or an empty string for the default theme.`

export const SETTINGS_TOOL: MCPTool = {
    name: IRIS_PROPOSE_SETTINGS_TOOL,
    description: `Suggest changes to a few general settings of the app, or turning modules on or off for all chats. Read the current values with app_read_settings first. Name only what to change. ${SUGGEST_COMMON}`,
    inputSchema: {
        type: 'object',
        properties: {
            temperature: { type: 'integer', description: 'The temperature times 100, 0 to 200.' },
            maxResponse: { type: 'integer', description: 'The maximum response length in tokens, 0 to 2048.' },
            theme: { type: 'string', description: THEME_DESCRIPTION },
            lineHeight: { type: 'number', description: 'The line height, 0.5 to 3.' },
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

/** Whether `name` is one of the two owned propose tools. */
export function isIrisOwnedTool(name: string): boolean {
    return name === IRIS_PROPOSE_SETTINGS_TOOL || name === IRIS_PROPOSE_PERSONA_TOOL
}

export interface OwnedEnv {
    sink: IrisProposalSink | undefined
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
