import { MCPClientLike } from './internalmcp'
import type { MCPTool, RPCToolCallContent } from './mcplib'
import type { RunSubject } from '../chatOrigin'
import type { ToolLoopState } from '../request/toolLoop'
import { irisIdNamesTarget, irisTargetOf, registerIrisCharacterLookup, resolveIrisTargetCharacter } from '../../iris/irisTarget'
import { irisSkillIndex, readIrisSkill } from '../../iris/irisSkills'
import { irisProposalSinkOf, irisSinkRefusalText } from '../../iris/irisProposalSink'
import { callLifecycleTool, CREATE_TOOL, DELETE_TOOL, IRIS_PROPOSE_CREATE_TOOL, IRIS_PROPOSE_DELETE_TOOL, isIrisLifecycleTool } from '../../iris/irisLifecycleTools'
import {
    callOwnedTool, IRIS_PROPOSE_MODULE_LORE_TOOL, IRIS_PROPOSE_MODULE_REGEX_TOOL, IRIS_PROPOSE_MODULE_TOOL, IRIS_PROPOSE_PERSONA_TOOL, IRIS_PROPOSE_PRESET_REGEX_TOOL,
    IRIS_PROPOSE_PRESET_TEMPLATE_TOOL, IRIS_PROPOSE_PRESET_TOOL, IRIS_PROPOSE_SETTINGS_TOOL, isIrisOwnedTool, ownedStudioToolDefs, PERSONA_TOOL, SETTINGS_TOOL,
} from '../../iris/irisOwnedTools'
import { callIrisListTool, IRIS_LIST_PROPOSE_TOOLS, IRIS_READ_LORE_TOOL, irisListToolDefs, isIrisListTool } from '../../iris/irisListTools'
import { IRIS_PROPOSE_SCRIPT_TOOL, IRIS_READ_TRIGGERS_TOOL, PROPOSE_SCRIPT_TOOL, READ_TRIGGERS_TOOL, proposeScript, readTriggers } from '../../iris/irisScriptTools'
import { languageName, notesLanguages } from '../../studio/edit/creatorNotesLanguages'
import { interceptorsSuppressed } from '../request/interceptorSuppression'
import { currentTargetOf, isAppDataRun, stillAllowed } from './appdata/appDataRun'

export const IRIS_URL = 'internal:iris'

/** The tools of the character and chat the Iris run is bound to. Nothing else of `internal:risuai` is reachable. */
export const IRIS_READ_TOOLS: readonly string[] = [
    'risu-get-character-info',
    'risu-list-character-lorebooks',
    'risu-get-character-lorebook',
    'risu-get-character-regex-scripts',
    'risu-get-character-additional-assets',
    'risu-get-character-lua-script',
    'risu-get-chat-history',
]

export const IRIS_SKILL_TOOL = 'iris-read-skill'
export const IRIS_PROPOSE_TOOL = 'iris-propose-character-edit'
export const IRIS_CREATOR_NOTES_TOOL = 'iris-read-creator-notes'

const ID_DESCRIPTION = 'Leave empty: Iris reads only the character open in the chat.'

const SKILL_TOOL: MCPTool = {
    name: IRIS_SKILL_TOOL,
    description: 'Load one skill from the skill index in your instructions.',
    inputSchema: {
        type: 'object',
        properties: {
            name: { type: 'string', description: 'The skill name, as listed in the skill index.' },
        },
        required: ['name'],
    },
}

const CREATOR_NOTES_TOOL: MCPTool = {
    name: IRIS_CREATOR_NOTES_TOOL,
    description: 'Read the creator notes of the open character, one entry per language section. Read them before suggesting a change to one.',
    inputSchema: {
        type: 'object',
        properties: {
            id: { type: 'string', description: ID_DESCRIPTION },
        },
        additionalProperties: false,
    },
}

const PROPOSE_TOOL: MCPTool = {
    name: IRIS_PROPOSE_TOOL,
    description: 'Suggest changes to the open character. Nothing changes until the user taps Apply on the suggestion card; you then see the outcome as a [Note] line. Name only the fields to change, each with its complete new text.',
    inputSchema: {
        type: 'object',
        properties: {
            id: { type: 'string', description: ID_DESCRIPTION },
            name: { type: 'string', description: 'The new name, on one line.' },
            description: { type: 'string', description: 'The new description.' },
            greeting: { type: 'string', description: 'The new first message.' },
            replaceGlobalNote: { type: 'string', description: 'The new global note replacement.' },
            backgroundEmbedding: { type: 'string', description: 'The new background embedding.' },
            creatorNotes: {
                type: 'object',
                description: 'The new text of one language section of the creator notes; the other sections stay as they are.',
                properties: {
                    language: { type: 'string', description: 'An existing section, as returned by iris-read-creator-notes. Defaults to en.' },
                    text: { type: 'string', description: 'The complete new text of that section.' },
                },
                required: ['text'],
                additionalProperties: false,
            },
        },
        additionalProperties: false,
    },
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A copy of a risuaccess tool whose `id` is optional and described as "leave empty"; the source tool is never changed. */
function boundCopy(tool: MCPTool): MCPTool {
    const schema: unknown = JSON.parse(JSON.stringify(tool.inputSchema))
    if (isRecord(schema)) {
        if (isRecord(schema.properties) && isRecord(schema.properties.id)) {
            schema.properties.id.description = ID_DESCRIPTION
        }
        if (Array.isArray(schema.required)) {
            schema.required = schema.required.filter((key) => key !== 'id')
        }
    }
    return { ...tool, inputSchema: schema }
}

/**
 * The tools an Iris run offers. With a bound character, the 7 reads, the creator-notes, trigger and lorebook-entry reads, the propose tools for fields, scripts and the three lists, and the skill tool; with a group or no
 * character, the skill tool alone (it reads built-in text, never user data).
 */
export async function irisToolList(withCharacter: boolean): Promise<MCPTool[]> {
    const skill: MCPTool = JSON.parse(JSON.stringify(SKILL_TOOL))
    const notes: MCPTool = JSON.parse(JSON.stringify(CREATOR_NOTES_TOOL))
    const propose: MCPTool = JSON.parse(JSON.stringify(PROPOSE_TOOL))
    const readTriggersTool: MCPTool = JSON.parse(JSON.stringify(READ_TRIGGERS_TOOL))
    const proposeScriptTool: MCPTool = JSON.parse(JSON.stringify(PROPOSE_SCRIPT_TOOL))
    if (!withCharacter) {
        return [skill]
    }
    const { RisuAccessClient } = await import('./risuaccess')
    const listed = await new RisuAccessClient().getToolList()
    return [...IRIS_READ_TOOLS.flatMap((name) => listed.filter((tool) => tool.name === name).map(boundCopy)), notes, readTriggersTool, propose, ...irisListToolDefs(), proposeScriptTool, skill]
}

/** The tools a Hybrid app-data run offers beside the app-data reads: the skill tool, the five propose tools, the delete and create propose tools, the settings and persona propose tools and the two fallback reads. */
const HYBRID_TOOL_NAMES: readonly string[] = [
    IRIS_SKILL_TOOL, IRIS_PROPOSE_TOOL, ...IRIS_LIST_PROPOSE_TOOLS, IRIS_PROPOSE_SCRIPT_TOOL, IRIS_READ_LORE_TOOL, IRIS_READ_TRIGGERS_TOOL,
    IRIS_PROPOSE_DELETE_TOOL, IRIS_PROPOSE_CREATE_TOOL, IRIS_PROPOSE_SETTINGS_TOOL, IRIS_PROPOSE_PERSONA_TOOL,
    IRIS_PROPOSE_MODULE_TOOL, IRIS_PROPOSE_MODULE_LORE_TOOL, IRIS_PROPOSE_MODULE_REGEX_TOOL, IRIS_PROPOSE_PRESET_TOOL, IRIS_PROPOSE_PRESET_REGEX_TOOL, IRIS_PROPOSE_PRESET_TEMPLATE_TOOL,
]

/** Where a Hybrid description sends the model to read what the Iris sheet's risuaccess reads give: the app-data read tool. */
const HYBRID_READ_WORDING: readonly (readonly [string, string])[] = [
    ['risu-get-character-regex-scripts', 'app_read (part regex)'],
    ['risu-get-character-info', 'app_read (part greetings)'],
    ['risu-list-character-lorebooks', 'app_read (part lorebook)'],
    [IRIS_CREATOR_NOTES_TOOL, 'app_read (part creator_notes)'],
]

function hybridWording(value: unknown): unknown {
    if (typeof value === 'string') {
        return HYBRID_READ_WORDING.reduce((text, [from, to]) => text.split(from).join(to), value)
    }
    if (Array.isArray(value)) {
        return value.map(hybridWording)
    }
    if (isRecord(value)) {
        return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, hybridWording(inner)]))
    }
    return value
}

/**
 * Fresh copies of the tools a Hybrid app-data run offers (synchronous; never loads the risuaccess client, so no
 * `internal:risuai` tool is reachable). Every "read X first" sentence names only `app_read` parts or the two fallback reads
 * that are offered with them; the skill tool's description carries the skill index.
 */
export function hybridIrisTools(): MCPTool[] {
    const skill: MCPTool = JSON.parse(JSON.stringify(SKILL_TOOL))
    const listing = irisSkillIndex().map((entry) => `${entry.name}: ${entry.description}`).join('; ')
    skill.description = `${skill.description} Skills: ${listing}.`
    return [skill, ...[PROPOSE_TOOL, ...irisListToolDefs(), PROPOSE_SCRIPT_TOOL, READ_TRIGGERS_TOOL].map((tool): MCPTool => {
        const copy: MCPTool = JSON.parse(JSON.stringify(tool))
        return { ...copy, description: String(hybridWording(copy.description)), inputSchema: hybridWording(copy.inputSchema) }
    }), ...[DELETE_TOOL, CREATE_TOOL, SETTINGS_TOOL, PERSONA_TOOL].map((tool): MCPTool => JSON.parse(JSON.stringify(tool))), ...ownedStudioToolDefs()]
}

function refusal(text: string): RPCToolCallContent[] {
    return [{ type: 'text', text: `Error: ${text}` }]
}

/** The loops whose character lookup is registered; one registration per loop. */
const lookupsRegistered = new WeakSet<ToolLoopState>()

/**
 * The client of the Iris assistant. A call reaches `internal:risuai` only through the run's target: the model's
 * `id` can name the target character and nothing else, so no argument chooses what is read. The client lists no tools
 * itself; the run advertises `irisToolList`, so a module that names this URL gains none.
 */
export class IrisClient extends MCPClientLike {
    constructor() {
        super(IRIS_URL)
        this.serverInfo.serverInfo.name = 'Iris'
        this.serverInfo.serverInfo.version = '1.0.0'
        this.serverInfo.instructions = 'Read the character open in the chat and its current chat, and load Iris skills.'
    }

    async getToolList(): Promise<MCPTool[]> {
        return []
    }

    /** The creator-notes sections of the bound character, and nothing of any other. */
    private readCreatorNotes(args: unknown, ctx?: { subject?: RunSubject, toolLoop?: ToolLoopState }): RPCToolCallContent[] {
        const target = irisTargetOf(ctx)
        if (!target) {
            return refusal('No character is open for this conversation, so there is nothing to read.')
        }
        const owner = resolveIrisTargetCharacter(target, ctx)
        if (!owner) {
            return refusal('The open chat is not a character that can be read now.')
        }
        const id = isRecord(args) ? args.id : undefined
        if (!irisIdNamesTarget(id, owner)) {
            return refusal(`Iris reads only the open character, ${owner.name}.`)
        }
        const sections = notesLanguages(typeof owner.creatorNotes === 'string' ? owner.creatorNotes : '')
        const listed = Object.keys(sections).map((code) => ({ language: code, name: languageName(code), text: sections[code] }))
        return [{ type: 'text', text: JSON.stringify({ character: owner.name, sections: listed }) }]
    }

    /**
     * Hands one suggestion to the run's sink, which shows it as a card. Nothing is written here: this method never
     * assigns to the character and never loads the apply module, so the user's Apply tap is the only write.
     */
    private async propose(args: unknown, ctx?: { subject?: RunSubject, toolLoop?: ToolLoopState }): Promise<RPCToolCallContent[]> {
        const target = irisTargetOf(ctx)
        if (!target) {
            return refusal('No character is open for this conversation, so there is nothing to suggest.')
        }
        const sink = irisProposalSinkOf(ctx?.toolLoop)
        if (!sink) {
            return refusal('suggestions are not available in this run')
        }
        const { parseProposalArgs, snapshotProposal } = await import('../../iris/irisProposal')
        const owner = resolveIrisTargetCharacter(target, ctx)
        if (!owner) {
            return refusal('The open chat is not a character that can be changed now.')
        }
        const parsed = parseProposalArgs(args, owner)
        if ('error' in parsed) {
            return refusal(parsed.error)
        }
        const snapshot = snapshotProposal(owner, parsed.parsed)
        if ('error' in snapshot) {
            return refusal(snapshot.error)
        }
        const proposal = snapshot.proposal
        const shown = sink(proposal, { tool: IRIS_PROPOSE_TOOL, args })
        if (!shown) {
            return refusal(irisSinkRefusalText(sink.sizeRefused?.() === true))
        }
        const labels = proposal.changes.map((change) => change.label).join(', ')
        return [{ type: 'text', text: `Shown to the user as a suggestion card for "${proposal.characterName}": ${labels}. Nothing has changed; the user applies or discards it and you will see the outcome as a [Note] line.` }]
    }

    /**
     * A call on an app-data run: one admission for every Iris tool. The run must skip plugin interceptors and still be
     * allowed, and the tool must be one a Hybrid run is offered (so `risu-get-*` and the creator-notes read are refused).
     * The run's target is read through its latch once, and the run's character lookup is registered, before the tool runs.
     * The text of the reads and the propose results passes through the run's redactor; a private character is not read.
     */
    private async callOnAppData(loop: ToolLoopState, toolName: string, args: unknown, ctx?: { subject?: RunSubject, toolLoop?: ToolLoopState }): Promise<RPCToolCallContent[]> {
        const owners = await import('./appdata/appDataOwner')
        if (!interceptorsSuppressed(loop.signal) || !stillAllowed(loop) || !HYBRID_TOOL_NAMES.includes(toolName)) {
            return refusal(`Iris cannot use ${toolName}.`)
        }
        const target = currentTargetOf(loop)
        if (!lookupsRegistered.has(loop)) {
            lookupsRegistered.add(loop)
            registerIrisCharacterLookup(loop, owners.characterIdLookup(loop))
        }
        const owner = target === null ? null : resolveIrisTargetCharacter(target, ctx)
        if (toolName === IRIS_SKILL_TOOL) {
            return await this.dispatch(toolName, args, ctx)
        }
        if (isIrisLifecycleTool(toolName)) {
            // A delete may name a private character (the card says what it moves), so the private refusal of the reads does not apply.
            const made = await callLifecycleTool(toolName, args, { loop, sink: irisProposalSinkOf(loop), runOwner: owner, deletable: owners.deletableLookup(loop) })
            const hide = owners.appDataRedactorFor(owner)
            return made.map((part) => (part.type === 'text' ? { ...part, text: hide(part.text) } : part))
        }
        if (isIrisOwnedTool(toolName)) {
            // The settings, the personas and the presets belong to no character, and a module is found through the run's
            // targets with their own private rule, so the character's private refusal does not apply.
            const made = await callOwnedTool(toolName, args, { sink: irisProposalSinkOf(loop), loop })
            const hide = owners.appDataRedactorFor(owner)
            return made.map((part) => (part.type === 'text' ? { ...part, text: hide(part.text) } : part))
        }
        if ((toolName === IRIS_READ_LORE_TOOL || toolName === IRIS_READ_TRIGGERS_TOOL) && owner?.license === 'private') {
            return refusal('This character cannot be read from Iris.')
        }
        const result = await this.dispatch(toolName, args, ctx)
        const redact = owners.appDataRedactorFor(owner)
        return result.map((part) => (part.type === 'text' ? { ...part, text: redact(part.text) } : part))
    }

    async callTool(toolName: string, args: unknown, ctx?: { subject?: RunSubject, toolLoop?: ToolLoopState }): Promise<RPCToolCallContent[]> {
        const loop = ctx?.toolLoop
        if (isAppDataRun(loop)) {
            return await this.callOnAppData(loop, toolName, args, ctx)
        }
        return await this.dispatch(toolName, args, ctx)
    }

    private async dispatch(toolName: string, args: unknown, ctx?: { subject?: RunSubject, toolLoop?: ToolLoopState }): Promise<RPCToolCallContent[]> {
        if (toolName === IRIS_SKILL_TOOL) {
            return [{ type: 'text', text: readIrisSkill(args, ctx?.toolLoop) }]
        }
        if (toolName === IRIS_PROPOSE_TOOL) {
            return await this.propose(args, ctx)
        }
        if (toolName === IRIS_CREATOR_NOTES_TOOL) {
            return this.readCreatorNotes(args, ctx)
        }
        if (toolName === IRIS_READ_TRIGGERS_TOOL) {
            return await readTriggers(args, ctx)
        }
        if (toolName === IRIS_PROPOSE_SCRIPT_TOOL) {
            return await proposeScript(args, ctx)
        }
        if (isIrisListTool(toolName)) {
            return await callIrisListTool(toolName, args, ctx)
        }
        if (!IRIS_READ_TOOLS.includes(toolName)) {
            return refusal(`Iris cannot use ${toolName}.`)
        }
        const target = irisTargetOf(ctx)
        if (!target) {
            return refusal('No character is open for this conversation, so there is nothing to read.')
        }
        const owner = resolveIrisTargetCharacter(target, ctx)
        if (!owner || target.kind !== 'character') {
            return refusal('The open chat is not a character that can be read now.')
        }
        const given = isRecord(args) ? args : {}
        const id = given.id
        if (!irisIdNamesTarget(id, owner)) {
            return refusal(`Iris reads only the open character, ${owner.name}.`)
        }
        const { RisuAccessClient } = await import('./risuaccess')
        return await new RisuAccessClient().callTool(toolName, { ...given, id: '' }, { subject: target.subject })
    }
}
