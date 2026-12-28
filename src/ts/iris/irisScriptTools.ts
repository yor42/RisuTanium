/**
 * The two tools of an Iris run that concern the open character's trigger scripts and Lua code: a read, and a
 * suggestion that only hands a card to the user. Neither writes. Everything beyond the schemas loads by dynamic
 * import, so the static Iris and MCP graph holds no Studio history code.
 */
import type { MCPTool, RPCToolCallContent } from '../process/mcp/mcplib'
import type { RunSubject } from '../process/chatOrigin'
import type { character } from '../storage/database.svelte'
import type { ToolLoopState } from '../process/request/toolLoop'
import { irisProposalSinkOf, irisSinkRefusalText } from './irisProposalSink'
import { irisIdNamesTarget, irisTargetOf, resolveIrisTargetCharacter, type IrisTarget } from './irisTarget'

export const IRIS_READ_TRIGGERS_TOOL = 'iris-read-triggers'
export const IRIS_PROPOSE_SCRIPT_TOOL = 'iris-propose-script-edit'

const ID_DESCRIPTION = 'Leave empty: Iris reads only the character open in the chat.'

export const READ_TRIGGERS_TOOL: MCPTool = {
    name: IRIS_READ_TRIGGERS_TOOL,
    description: 'Read the trigger scripts of the open character: the mode (v1, v2 or lua), the number of rows, a summary of each row and, for Lua, the code. With an index, read that one row exactly as it is stored. Read it before suggesting a change.',
    inputSchema: {
        type: 'object',
        properties: {
            id: { type: 'string', description: ID_DESCRIPTION },
            index: { type: 'integer', description: 'The row to read in full. Row 0 of a V2 or Lua list is not readable this way.' },
        },
        additionalProperties: false,
    },
}

const ROW_SCHEMA = {
    type: 'object',
    description: 'A whole trigger row exactly as read from iris-read-triggers: comment, type, conditions and effect.',
    properties: {
        comment: { type: 'string', description: 'The row name, on one line.' },
        type: { type: 'string', description: 'When the row runs, as stored.' },
        conditions: { type: 'array', items: { type: 'object' } },
        effect: { type: 'array', items: { type: 'object' } },
    },
    required: ['comment', 'type', 'conditions', 'effect'],
    additionalProperties: false,
}

export const PROPOSE_SCRIPT_TOOL: MCPTool = {
    name: IRIS_PROPOSE_SCRIPT_TOOL,
    description: 'Suggest changes to the trigger scripts or Lua code of the open character. Nothing changes until the user reads the code, ticks the confirmation and taps Apply on the suggestion card; you then see the outcome as a [Note] line. At most 5 changes. Send the complete new Lua code, or whole rows.',
    inputSchema: {
        type: 'object',
        properties: {
            id: { type: 'string', description: ID_DESCRIPTION },
            lua: { type: 'string', description: 'The complete new Lua code. Only for a character whose scripts are Lua.' },
            edit: {
                type: 'array',
                description: 'Rows to replace: the row index and its complete new row.',
                items: {
                    type: 'object',
                    properties: {
                        index: { type: 'integer', description: 'The row index, as returned by iris-read-triggers.' },
                        trigger: ROW_SCHEMA,
                    },
                    required: ['index', 'trigger'],
                    additionalProperties: false,
                },
            },
            add: { type: 'array', description: 'Rows to append at the end of a V1 or V2 list. Never for a Lua list.', items: ROW_SCHEMA },
            delete: { type: 'array', description: 'Row indexes to delete.', items: { type: 'integer' } },
        },
        additionalProperties: false,
    },
}

function refusal(text: string): RPCToolCallContent[] {
    return [{ type: 'text', text: `Error: ${text}` }]
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The target character of the run, or the refusal text for a run that has none or whose `id` names another. */
function boundOwner(args: unknown, target: IrisTarget | null, none: string, ctx?: { toolLoop?: ToolLoopState }): { owner: character } | { error: string } {
    if (!target) {
        return { error: none }
    }
    const owner = resolveIrisTargetCharacter(target, ctx)
    if (!owner) {
        return { error: 'The open chat is not a character that can be read now.' }
    }
    const id = isRecord(args) ? args.id : undefined
    if (!irisIdNamesTarget(id, owner)) {
        return { error: `Iris reads only the open character, ${owner.name}.` }
    }
    return { owner }
}

/** The scripts of the bound character: the mode, the count and row summaries, or one exact row. */
export async function readTriggers(args: unknown, ctx?: { subject?: RunSubject, toolLoop?: ToolLoopState }): Promise<RPCToolCallContent[]> {
    const bound = boundOwner(args, irisTargetOf(ctx), 'No character is open for this conversation, so there is nothing to read.', ctx)
    if ('error' in bound) {
        return refusal(bound.error)
    }
    const { owner } = bound
    const [{ createLiveReader, isRestrictedCharacter }, { isEditorReadable, modeOfRows }, { canonicalJson }, { toPlainJson }, caps] = await Promise.all([
        import('../studio/edit/studioSetters'),
        import('../studio/scriptMode'),
        import('../studio/history/objectListOps'),
        import('../storage/store2/codec/normalize'),
        import('./irisScriptCaps'),
    ])
    if (isRestrictedCharacter(owner)) {
        return refusal('This character cannot be read from Iris.')
    }
    const rows = createLiveReader({ character: owner, chat: null }).objList?.('trigger') ?? null
    if (rows === null) {
        return refusal('The scripts of this character are stored in a form Iris cannot read.')
    }
    const mode = modeOfRows(rows)
    const first = mode === 'v1' || mode === 'empty' ? 0 : 1
    const index = isRecord(args) ? args.index : undefined
    if (index !== undefined && index !== null) {
        if (typeof index !== 'number' || !Number.isInteger(index)) {
            return refusal('"index" must be a whole number.')
        }
        if (index < first || index >= rows.length) {
            return refusal(`There is no row ${index} to read in this list. Rows ${first} to ${rows.length - 1} can be read.`)
        }
        const row: unknown = rows[index]
        const text = isEditorReadable(row) ? canonicalJson(row) : null
        if (text === null) {
            return refusal(`Row ${index} is stored in a form Iris cannot read.`)
        }
        if (text.length > caps.IRIS_MAX_CHARS) {
            return refusal(`Row ${index} is too long to read in one step.`)
        }
        return [{ type: 'text', text: JSON.stringify({ character: owner.name, mode, index, row: toPlainJson(row) }) }]
    }
    const summaries = []
    for (let at = first; at < rows.length && summaries.length < caps.READ_ROWS_MAX; at++) {
        const row: unknown = rows[at]
        if (!isEditorReadable(row) || !isRecord(row) || !Array.isArray(row.effect) || !Array.isArray(row.conditions)) {
            summaries.push({ index: at, readable: false })
            continue
        }
        summaries.push({
            index: at,
            comment: typeof row.comment === 'string' ? row.comment : '',
            type: typeof row.type === 'string' ? row.type : '',
            conditions: row.conditions.length,
            effects: row.effect.map((effect) => (isRecord(effect) && typeof effect.type === 'string' ? effect.type : '?')),
        })
    }
    const result: Record<string, unknown> = { character: owner.name, mode, count: rows.length, rows: summaries }
    if (first + summaries.length < rows.length) {
        result.note = `Only the first ${summaries.length} rows are summarized; read one row with index.`
    }
    if (mode === 'lua') {
        const row0: unknown = rows[0]
        const head: unknown = isEditorReadable(row0) && isRecord(row0) && Array.isArray(row0.effect) ? row0.effect[0] : undefined
        if (!isRecord(head) || head.type !== 'triggerlua') {
            result.codeNote = 'The Lua code is stored in a form Iris cannot read.'
        } else if (typeof head.code !== 'string') {
            result.codeNote = 'The Lua code is not text, so it cannot be read.'
        } else if (head.code.length > caps.IRIS_MAX_CHARS) {
            result.codeNote = 'The Lua code is too long to read in one step.'
        } else {
            result.code = head.code
        }
    }
    return [{ type: 'text', text: JSON.stringify(result) }]
}

/**
 * Hands one script suggestion to the run's sink, which shows it as a card. Nothing is written here and neither the
 * apply module nor the review state is loaded. Only applying the card writes, after the user's confirmation and tap, by
 * their auto-approve choice, or by a schedule they switched on.
 */
export async function proposeScript(args: unknown, ctx?: { subject?: RunSubject, toolLoop?: ToolLoopState }): Promise<RPCToolCallContent[]> {
    const target = irisTargetOf(ctx)
    if (!target) {
        return refusal('No character is open for this conversation, so there is nothing to suggest.')
    }
    const sink = irisProposalSinkOf(ctx?.toolLoop)
    if (!sink) {
        return refusal('suggestions are not available in this run')
    }
    const { parseScriptArgs, snapshotScriptProposal } = await import('./irisScriptProposal')
    const owner = resolveIrisTargetCharacter(target, ctx)
    if (!owner) {
        return refusal('The open chat is not a character that can be changed now.')
    }
    const parsed = parseScriptArgs(args, owner)
    if (parsed.ok === false) {
        return refusal(parsed.error)
    }
    const snapshot = snapshotScriptProposal(owner, parsed.parsed)
    if (snapshot.ok === false) {
        return refusal(snapshot.error)
    }
    const proposal = snapshot.proposal
    const shown = sink(proposal, { tool: IRIS_PROPOSE_SCRIPT_TOOL, args })
    if (!shown) {
        return refusal(irisSinkRefusalText(sink.sizeRefused?.() === true))
    }
    const labels = proposal.changes.map((change) => change.label).join(', ')
    return [{ type: 'text', text: `Shown to the user as a suggestion card for "${proposal.characterName}": ${labels}. Nothing has changed; the user must read and confirm the code, then apply or discard it, and you will see the outcome as a [Note] line.` }]
}
