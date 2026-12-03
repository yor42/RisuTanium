import { MCPClientLike } from './internalmcp'
import type { MCPTool, RPCToolCallContent } from './mcplib'
import type { RunSubject } from '../chatOrigin'
import type { ToolLoopState } from '../request/toolLoop'
import { readIrisSkill } from '../../iris/irisSkills'
import { irisProposalSinkOf } from '../../iris/irisProposalSink'
import { callIrisListTool, irisListToolDefs, isIrisListTool } from '../../iris/irisListTools'
import { IRIS_PROPOSE_SCRIPT_TOOL, IRIS_READ_TRIGGERS_TOOL, PROPOSE_SCRIPT_TOOL, READ_TRIGGERS_TOOL, proposeScript, readTriggers } from '../../iris/irisScriptTools'
import { languageName, notesLanguages } from '../../studio/edit/creatorNotesLanguages'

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

function refusal(text: string): RPCToolCallContent[] {
    return [{ type: 'text', text: `Error: ${text}` }]
}

/**
 * The client of the Iris assistant. A call reaches `internal:risuai` only through the run's own subject: the model's
 * `id` can name the open character and nothing else, so no argument chooses what is read. The client lists no tools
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
    private readCreatorNotes(args: unknown, ctx?: { subject?: RunSubject }): RPCToolCallContent[] {
        const subject = ctx?.subject
        if (!subject) {
            return refusal('No character is open for this conversation, so there is nothing to read.')
        }
        const owner = subject.resolve()?.owner
        if (!owner || owner.type === 'group') {
            return refusal('The open chat is not a character that can be read now.')
        }
        const id = isRecord(args) ? args.id : undefined
        if (id !== undefined && id !== null && id !== '' && (typeof id !== 'string' || (id !== owner.chaId && id !== owner.name))) {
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
        const subject = ctx?.subject
        if (!subject) {
            return refusal('No character is open for this conversation, so there is nothing to suggest.')
        }
        const sink = irisProposalSinkOf(ctx?.toolLoop)
        if (!sink) {
            return refusal('suggestions are not available in this run')
        }
        const { parseProposalArgs, snapshotProposal } = await import('../../iris/irisProposal')
        const owner = subject.resolve()?.owner
        if (!owner || owner.type === 'group') {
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
        if (!sink(proposal)) {
            return refusal('the suggestion was not shown to the user, so nothing is pending. Do not assume it was shown.')
        }
        const labels = proposal.changes.map((change) => change.label).join(', ')
        return [{ type: 'text', text: `Shown to the user as a suggestion card for "${proposal.characterName}": ${labels}. Nothing has changed; the user applies or discards it and you will see the outcome as a [Note] line.` }]
    }

    async callTool(toolName: string, args: unknown, ctx?: { subject?: RunSubject, toolLoop?: ToolLoopState }): Promise<RPCToolCallContent[]> {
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
        const subject = ctx?.subject
        if (!subject) {
            return refusal('No character is open for this conversation, so there is nothing to read.')
        }
        const owner = subject.resolve()?.owner
        if (!owner || owner.type === 'group') {
            return refusal('The open chat is not a character that can be read now.')
        }
        const given = isRecord(args) ? args : {}
        const id = given.id
        if (id !== undefined && id !== null && id !== '' && (typeof id !== 'string' || (id !== owner.chaId && id !== owner.name))) {
            return refusal(`Iris reads only the open character, ${owner.name}.`)
        }
        const { RisuAccessClient } = await import('./risuaccess')
        return await new RisuAccessClient().callTool(toolName, { ...given, id: '' }, { subject })
    }
}
