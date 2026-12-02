import { MCPClientLike } from './internalmcp'
import type { MCPTool, RPCToolCallContent } from './mcplib'
import type { RunSubject } from '../chatOrigin'
import type { ToolLoopState } from '../request/toolLoop'
import { readIrisSkill } from '../../iris/irisSkills'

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
 * The tools an Iris run offers. With a bound character, the 7 reads plus the skill tool; with a group or no
 * character, the skill tool alone (it reads built-in text, never user data).
 */
export async function irisToolList(withCharacter: boolean): Promise<MCPTool[]> {
    const skill: MCPTool = JSON.parse(JSON.stringify(SKILL_TOOL))
    if (!withCharacter) {
        return [skill]
    }
    const { RisuAccessClient } = await import('./risuaccess')
    const listed = await new RisuAccessClient().getToolList()
    return [...IRIS_READ_TOOLS.flatMap((name) => listed.filter((tool) => tool.name === name).map(boundCopy)), skill]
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

    async callTool(toolName: string, args: unknown, ctx?: { subject?: RunSubject, toolLoop?: ToolLoopState }): Promise<RPCToolCallContent[]> {
        if (toolName === IRIS_SKILL_TOOL) {
            return [{ type: 'text', text: readIrisSkill(args, ctx?.toolLoop) }]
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
