/**
 * The tools of an Iris list suggestion: three propose tools (lorebook, regex scripts, alternate greetings) that hand one
 * card to the run's sink, and one read tool for the lorebook entries. A propose handler writes nothing and never loads the
 * apply module; it loads the proposal module by dynamic import only, so the Studio list-op graph stays out of the static
 * Iris and MCP graph. Every read is bound to the run's target. A card is written only when it is applied: by the person's tap,
 * their auto-approve choice, or a schedule they switched on.
 */
import type { MCPTool, RPCToolCallContent } from '../process/mcp/mcplib'
import type { RunSubject } from '../process/chatOrigin'
import type { ToolLoopState } from '../process/request/toolLoop'
import { irisProposalSinkOf, irisSinkRefusalText } from './irisProposalSink'
import type { IrisListName } from './irisListKind'
import { irisIdNamesTarget, irisTargetOf, resolveIrisTargetCharacter } from './irisTarget'

export const IRIS_PROPOSE_LORE_TOOL = 'iris-propose-lorebook-edit'
export const IRIS_PROPOSE_REGEX_TOOL = 'iris-propose-regex-edit'
export const IRIS_PROPOSE_GREETING_TOOL = 'iris-propose-greeting-edit'
export const IRIS_READ_LORE_TOOL = 'iris-read-lorebook-entries'

export const IRIS_LIST_PROPOSE_TOOLS: readonly string[] = [IRIS_PROPOSE_LORE_TOOL, IRIS_PROPOSE_REGEX_TOOL, IRIS_PROPOSE_GREETING_TOOL]
export const IRIS_LIST_TOOL_NAMES: readonly string[] = [...IRIS_LIST_PROPOSE_TOOLS, IRIS_READ_LORE_TOOL]

const ID_DESCRIPTION = 'Leave empty: Iris reads only the character open in the chat.'

const COMMON = 'Nothing changes until the user taps Apply on the suggestion card; you then see the outcome as a [Note] line. A suggestion holds one list and at most 10 changes, applied from the first to the last as one all-or-nothing step per change; a larger one is refused, so split it. Every index is the index the read tool returned, in the list as you read it, whatever earlier changes of the same suggestion do to the order. Each entry may be the target of one change only. Texts are at most 100000 characters.'

const OP_DESCRIPTION = 'add appends a new entry at the end; change sets only the settings you name; delete removes the entry; move places it directly before the entry at "before" (null or absent: last), within its own folder or the top level.'

const LORE_OP_DESCRIPTION = 'add appends a new entry at the end of its folder (or the top level); addFolder creates a folder (give it a ref to put entries into it later in the same suggestion); change sets only the settings you name (on a folder only comment, which renames it); delete removes the entry, or a folder that is empty at that point; move places the entry or folder (with everything in it) directly before the row at "before" (null or absent: last), in the folder named by "folder" (absent: where it is now).'

const LORE_TOOL: MCPTool = {
    name: IRIS_PROPOSE_LORE_TOOL,
    description: `Suggest adding, changing, deleting or moving entries and folders of the open character's lorebook, and creating, renaming, moving and deleting empty folders. Read the entries with ${IRIS_READ_LORE_TOOL} first; a folder row there lists what it holds. A folder is deleted only when it is empty after the earlier changes of the suggestion, so delete each entry in it in its own change, or move it out, before deleting the folder; a folder with another folder inside is not empty. Change entries inside a folder before moving the folder, because an entry without an id cannot be found again after its folder moved. A folder you create is named only by its ref, in "folder" of later changes; it cannot be a target or a "before". ${COMMON}`,
    inputSchema: {
        type: 'object',
        properties: {
            id: { type: 'string', description: ID_DESCRIPTION },
            changes: {
                type: 'array',
                description: 'The changes, in apply order (1 to 10).',
                items: {
                    type: 'object',
                    properties: {
                        op: { type: 'string', enum: ['add', 'addFolder', 'change', 'delete', 'move'], description: LORE_OP_DESCRIPTION },
                        index: { type: 'integer', description: 'The entry or folder index as read. Not for add or addFolder.' },
                        name: { type: 'string', description: 'The entry or folder name exactly as the read tool returned it; checked against the stored row. Not for add or addFolder.' },
                        before: { type: ['integer', 'null'], description: 'For move: the index of the entry or folder to place it before, as read; null or absent for last. It cannot be the moved row or a row this suggestion deletes, and it must be shown in the destination at that point.' },
                        ref: { type: 'string', description: 'For addFolder only: a short name (letters, digits, _ or -, at most 40, not used twice) that later changes give as "folder" to use the created folder.' },
                        folder: { type: ['integer', 'string', 'null'], description: 'For add, addFolder and move: the destination folder, as the index of an existing folder as read, or the ref of an earlier addFolder; null for the top level. Absent: the top level for add and addFolder, and where it is now for move. A folder cannot be moved into itself or a folder inside it.' },
                        comment: { type: 'string', description: 'The entry or folder name, on one line of at most 200 characters.' },
                        keys: { type: 'array', items: { type: 'string' }, description: 'The activation keys. A key holds no comma unless useRegex is true; a regex key is written /pattern/flags and must compile.' },
                        secondaryKeys: { type: 'array', items: { type: 'string' }, description: 'The secondary keys.' },
                        content: { type: 'string', description: 'The entry text.' },
                        alwaysActive: { type: 'boolean', description: 'Always active. Not together with useRegex.' },
                        selective: { type: 'boolean', description: 'Selective (uses the secondary keys). Not together with useRegex.' },
                        insertOrder: { type: 'integer', description: 'The insert order, 0 to 1000.' },
                        useRegex: { type: 'boolean', description: 'Whether the keys are regular expressions. Not together with selective or alwaysActive.' },
                    },
                    required: ['op'],
                    additionalProperties: false,
                },
            },
        },
        required: ['changes'],
        additionalProperties: false,
    },
}

const REGEX_TOOL: MCPTool = {
    name: IRIS_PROPOSE_REGEX_TOOL,
    description: `Suggest adding, changing, deleting or moving regex scripts of the open character. Read them with risu-get-character-regex-scripts first. ${COMMON} The find text, replacement and flags of an added or changed script are shown on the card in full, with no way to collapse them, so together they may total at most 100000 characters per suggestion; a larger one is refused, so split it or explain the change instead.`,
    inputSchema: {
        type: 'object',
        properties: {
            id: { type: 'string', description: ID_DESCRIPTION },
            changes: {
                type: 'array',
                description: 'The changes, in apply order (1 to 10).',
                items: {
                    type: 'object',
                    properties: {
                        op: { type: 'string', enum: ['add', 'change', 'delete', 'move'], description: OP_DESCRIPTION },
                        index: { type: 'integer', description: 'The script index as read. Not for add.' },
                        name: { type: 'string', description: 'The script name exactly as the read tool returned it; checked against the stored script. Not for add.' },
                        before: { type: ['integer', 'null'], description: 'For move: the index of the script to place it before, as read; null or absent for last.' },
                        comment: { type: 'string', description: 'The script name, on one line of at most 200 characters.' },
                        in: { type: 'string', description: 'The find pattern. It must compile with the flags in effect and cannot be empty.' },
                        out: { type: 'string', description: 'The replacement text.' },
                        type: { type: 'string', enum: ['editinput', 'editoutput', 'editprocess', 'editdisplay', 'edittrans', 'disabled'], description: 'When the script runs. An added script defaults to editinput.' },
                        flags: { type: ['string', 'null'], description: 'A flag text turns custom flags on with that text; null turns custom flags off and keeps the stored text.' },
                    },
                    required: ['op'],
                    additionalProperties: false,
                },
            },
        },
        required: ['changes'],
        additionalProperties: false,
    },
}

const GREETING_TOOL: MCPTool = {
    name: IRIS_PROPOSE_GREETING_TOOL,
    description: `Suggest adding, changing, deleting or moving alternate greetings (alternative first messages) of the open character. Read them with risu-get-character-info first. ${COMMON}`,
    inputSchema: {
        type: 'object',
        properties: {
            id: { type: 'string', description: ID_DESCRIPTION },
            changes: {
                type: 'array',
                description: 'The changes, in apply order (1 to 10).',
                items: {
                    type: 'object',
                    properties: {
                        op: { type: 'string', enum: ['add', 'change', 'delete', 'move'], description: OP_DESCRIPTION },
                        index: { type: 'integer', description: 'The greeting index as read. Not for add.' },
                        before: { type: ['integer', 'null'], description: 'For move: the index of the greeting to place it before, as read; null or absent for last.' },
                        text: { type: 'string', description: 'The complete greeting text, not empty. For add and change.' },
                    },
                    required: ['op'],
                    additionalProperties: false,
                },
            },
        },
        required: ['changes'],
        additionalProperties: false,
    },
}

const READ_LORE_TOOL: MCPTool = {
    name: IRIS_READ_LORE_TOOL,
    description: 'Read entries of the open character\'s lorebook by index (up to 20): name, kind, keys, secondary keys, activation settings, insert order, regex keys, content and the folder an entry sits in. A folder row returns its name, the folder it sits in, contents (how many entries and folders it holds at any depth) and members (its direct members with index, name and kind, up to 50, and moreMembers for the rest). Read an entry or folder before suggesting a change to it.',
    inputSchema: {
        type: 'object',
        properties: {
            id: { type: 'string', description: ID_DESCRIPTION },
            indexes: { type: 'array', items: { type: 'integer' }, description: 'The entry indexes, as risu-list-character-lorebooks returns them (1 to 20).' },
        },
        required: ['indexes'],
        additionalProperties: false,
    },
}

/** Fresh copies of the 4 tool definitions, so a caller never shares or changes the module's own. */
export function irisListToolDefs(): MCPTool[] {
    return [LORE_TOOL, REGEX_TOOL, GREETING_TOOL, READ_LORE_TOOL].map((tool): MCPTool => JSON.parse(JSON.stringify(tool)))
}

export function isIrisListTool(name: string): boolean {
    return IRIS_LIST_TOOL_NAMES.includes(name)
}

type Context = { subject?: RunSubject, toolLoop?: ToolLoopState }

function refusal(text: string): RPCToolCallContent[] {
    return [{ type: 'text', text: `Error: ${text}` }]
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const LISTS: Record<string, IrisListName> = {
    [IRIS_PROPOSE_LORE_TOOL]: 'globalLore',
    [IRIS_PROPOSE_REGEX_TOOL]: 'customscript',
    [IRIS_PROPOSE_GREETING_TOOL]: 'alternateGreetings',
}

async function propose(list: IrisListName, tool: string, args: unknown, ctx?: Context): Promise<RPCToolCallContent[]> {
    const target = irisTargetOf(ctx)
    if (!target) {
        return refusal('No character is open for this conversation, so there is nothing to suggest.')
    }
    const sink = irisProposalSinkOf(ctx?.toolLoop)
    if (!sink) {
        return refusal('suggestions are not available in this run')
    }
    const { parseListArgs, snapshotListProposal } = await import('./irisListProposal')
    const owner = resolveIrisTargetCharacter(target, ctx)
    if (!owner) {
        return refusal('The open chat is not a character that can be changed now.')
    }
    const parsed = parseListArgs(list, args, owner)
    if ('error' in parsed) {
        return refusal(parsed.error)
    }
    const snapshot = snapshotListProposal(owner, parsed.parsed)
    if ('error' in snapshot) {
        return refusal(snapshot.error)
    }
    const proposal = snapshot.proposal
    const shown = sink(proposal, { tool, args })
    if (!shown) {
        return refusal(irisSinkRefusalText(sink.sizeRefused?.() === true))
    }
    const labels = proposal.changes.map((change) => change.label).join(', ')
    return [{ type: 'text', text: `Shown to the user as a suggestion card for "${proposal.characterName}": ${labels}. Nothing has changed; the user applies or discards it and you will see the outcome as a [Note] line.` }]
}

/** The lorebook entries of the bound character's own `globalLore`, and nothing of any chat or module lorebook. */
async function readLore(args: unknown, ctx?: Context): Promise<RPCToolCallContent[]> {
    const target = irisTargetOf(ctx)
    if (!target) {
        return refusal('No character is open for this conversation, so there is nothing to read.')
    }
    const owner = resolveIrisTargetCharacter(target, ctx)
    if (!owner) {
        return refusal('The open chat is not a character that can be read now.')
    }
    const given = isRecord(args) ? args : {}
    const id = given.id
    if (!irisIdNamesTarget(id, owner)) {
        return refusal(`Iris reads only the open character, ${owner.name}.`)
    }
    const indexes = given.indexes
    if (!Array.isArray(indexes) || indexes.length === 0 || indexes.length > 20 || !indexes.every((entry) => typeof entry === 'number' && Number.isInteger(entry))) {
        return refusal('"indexes" must be a list of 1 to 20 whole numbers.')
    }
    const { readLoreEntries } = await import('./irisListProposal')
    const read = readLoreEntries(owner, indexes)
    if ('error' in read) {
        return refusal(read.error)
    }
    return [{ type: 'text', text: JSON.stringify({ character: owner.name, entries: read.entries }) }]
}

/** Runs one of the 4 list tools; an unknown name is refused. */
export async function callIrisListTool(toolName: string, args: unknown, ctx?: Context): Promise<RPCToolCallContent[]> {
    if (toolName === IRIS_READ_LORE_TOOL) {
        return await readLore(args, ctx)
    }
    const list = Object.hasOwn(LISTS, toolName) ? LISTS[toolName] : undefined
    if (list === undefined) {
        return refusal(`Iris cannot use ${toolName}.`)
    }
    return await propose(list, toolName, args, ctx)
}
