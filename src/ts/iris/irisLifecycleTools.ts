/**
 * The tools of the two character lifecycle suggestions: one proposes moving a character to the trash, one proposes a new
 * character. A handler writes nothing and never loads `characters.ts`: it hands one draft to the run's sink, which stores it
 * as a card, and the card is applied later: by the person's Apply tap, or by a run nobody watches. A delete of such a run
 * names whom it is about from a copy of that character and keeps a stamp of it. A leaf: only types and the proposal sink are
 * imported; the parse, the safe-line helper and the stamp load by dynamic import so the Studio graph stays out of the static
 * Iris and MCP graph.
 */
import type { MCPTool, RPCToolCallContent } from '../process/mcp/mcplib'
import type { ToolLoopState } from '../process/request/toolLoop'
import type { character } from '../storage/database.svelte'
import { IRIS_CREATE_TOOL, IRIS_DELETE_TOOL } from '../process/utility/conversations/irisCards'
import type { IrisProposalSink } from './irisProposalSink'
import { irisSinkRefusalText } from './irisProposalSink'
import { irisIdNamesTarget } from './irisTarget'

export const IRIS_PROPOSE_DELETE_TOOL = IRIS_DELETE_TOOL
export const IRIS_PROPOSE_CREATE_TOOL = IRIS_CREATE_TOOL

const SUGGEST_COMMON = 'Nothing changes until the user taps Apply on the suggestion card; you then see the outcome as a [Note] line.'

export const DELETE_TOOL: MCPTool = {
    name: IRIS_PROPOSE_DELETE_TOOL,
    description: `Suggest moving a character to the trash, from where the user can restore it. Name the open character by leaving id empty, or give a character id from app_list that this conversation may read. ${SUGGEST_COMMON} The card can be applied only while that character is open.`,
    inputSchema: {
        type: 'object',
        properties: {
            id: { type: 'string', description: 'The open character, or an id from app_list that this conversation may read. Leave empty for the open character.' },
        },
        additionalProperties: false,
    },
}

export const CREATE_TOOL: MCPTool = {
    name: IRIS_PROPOSE_CREATE_TOOL,
    description: `Suggest a new character with a name, an optional description and greeting and an optional starting lorebook of at most 10 entries. The new character is added to the library when the user applies the card; it has no assets or scripts and is not opened. ${SUGGEST_COMMON}`,
    inputSchema: {
        type: 'object',
        properties: {
            name: { type: 'string', description: 'The name, on one line of at most 200 characters.' },
            description: { type: 'string', description: 'The description.' },
            greeting: { type: 'string', description: 'The first message.' },
            lorebook: {
                type: 'array',
                description: 'Starting lorebook entries (at most 10). Each is added as a new entry.',
                items: {
                    type: 'object',
                    properties: {
                        comment: { type: 'string', description: 'The entry name, on one line of at most 200 characters.' },
                        keys: { type: 'array', items: { type: 'string' }, description: 'The activation keys. A key holds no comma unless useRegex is true; a regex key is written /pattern/flags and must compile.' },
                        secondaryKeys: { type: 'array', items: { type: 'string' }, description: 'The secondary keys.' },
                        content: { type: 'string', description: 'The entry text.' },
                        alwaysActive: { type: 'boolean', description: 'Always active. Not together with useRegex.' },
                        selective: { type: 'boolean', description: 'Selective (uses the secondary keys). Not together with useRegex.' },
                        insertOrder: { type: 'integer', description: 'The insert order, 0 to 1000.' },
                        useRegex: { type: 'boolean', description: 'Whether the keys are regular expressions. Not together with selective or alwaysActive.' },
                    },
                    additionalProperties: false,
                },
            },
        },
        required: ['name'],
        additionalProperties: false,
    },
}

/** Whether `name` is one of the two lifecycle propose tools. */
export function isIrisLifecycleTool(name: string): boolean {
    return name === IRIS_PROPOSE_DELETE_TOOL || name === IRIS_PROPOSE_CREATE_TOOL
}

/** Which characters a delete may name: `byId` finds one this conversation may read, `owner` says whether the run's own character may be named. */
export interface DeletableLookup {
    byId: (id: string) => character | null
    owner: (slot: character) => boolean
}

/** A character read for a delete of a run nobody watches, as plain JSON: a placeholder as a copy, a loaded one as it is. */
export type NamedCharacter = { status: 'ok', character: character } | { status: 'private' | 'not-loaded' }

/** What a delete of a run nobody watches needs beyond the run's own character. */
export interface UnattendedDelete {
    /** The chaId of the run's current target, or null; the target may be a private placeholder that resolves to no character. */
    targetChaId: string | null
    named: (chaId: string) => Promise<NamedCharacter>
    /** Told that a private character was refused. */
    refusedPrivate: (chaId: string) => void
}

export interface LifecycleEnv {
    loop: ToolLoopState
    sink: IrisProposalSink | undefined
    /** The character the run is bound to, or null. */
    runOwner: character | null
    deletable: DeletableLookup
    /** Set for a run nobody watches. */
    unattended?: UnattendedDelete
}

function refusal(text: string): RPCToolCallContent[] {
    return [{ type: 'text', text: `Error: ${text}` }]
}

const WAITING_TEXT: Record<'limit' | 'tool-limit', (tool: string) => string> = {
    'limit': () => 'too many suggestions are already waiting for the user, so nothing is pending. Wait for the user to decide on them.',
    'tool-limit': (tool) => `${tool === IRIS_PROPOSE_DELETE_TOOL ? 'a delete' : 'a new character'} is already waiting for the user's decision, so nothing more is pending. Wait for the user to decide on it.`,
}

/**
 * The stamp of the character a delete of a run nobody watches names, from the one copy the private check reads too. A
 * private, unreadable or unstampable character refuses the suggestion: without a stamp it would never be applied.
 */
async function stampNamed(unwatched: UnattendedDelete, chaId: string): Promise<{ stamp: string } | { error: string }> {
    try {
        const named = await unwatched.named(chaId)
        if (named.status === 'private') {
            unwatched.refusedPrivate(chaId)
            return { error: 'That character is private, so a scheduled run cannot move it to the trash.' }
        }
        if (named.status !== 'ok') {
            return { error: 'That character could not be loaded, so it cannot be moved to the trash.' }
        }
        const { characterStamp } = await import('./irisDeleteStamp')
        return { stamp: characterStamp(named.character) }
    } catch (error) {
        console.error('Iris: A delete suggestion could not be stamped:', error)
        return { error: 'That character could not be read completely, so a scheduled run cannot move it to the trash.' }
    }
}

/** Runs one lifecycle propose tool: parses, hands one draft to the sink and answers; nothing is written. */
export async function callLifecycleTool(name: string, args: unknown, env: LifecycleEnv): Promise<RPCToolCallContent[]> {
    const sink = env.sink
    if (sink === undefined || sink.storeLifecycle === undefined) {
        return refusal('suggestions are not available in this run')
    }
    const { parseCreateArgs, parseDeleteArgs } = await import('./irisLifecycleProposal')
    const { noteName } = await import('./irisListProposal')
    let draft: { target: { k: 'character', id: string } | { k: 'new-character' }, args: unknown }
    let shownName: string
    let stamp: string | undefined
    if (name === IRIS_PROPOSE_CREATE_TOOL) {
        const parsed = parseCreateArgs(args)
        if ('error' in parsed) {
            return refusal(parsed.error)
        }
        draft ={ target: { k: 'new-character' }, args }
        shownName = noteName(parsed.parsed.name, 'a character without a name')
    } else {
        const parsed = parseDeleteArgs(args)
        if ('error' in parsed) {
            return refusal(parsed.error)
        }
        const runOwner = env.runOwner
        const unwatched = env.unattended
        let slot: character | null
        if (parsed.id === '' || (runOwner !== null && irisIdNamesTarget(parsed.id, runOwner))) {
            if (runOwner !== null) {
                slot = env.deletable.owner(runOwner) ? runOwner : null
            } else {
                slot = unwatched !== undefined && unwatched.targetChaId !== null ? env.deletable.byId(unwatched.targetChaId) : null
            }
        } else {
            slot = env.deletable.byId(parsed.id)
        }
        if (slot === null) {
            return refusal('That character cannot be moved to the trash from this conversation.')
        }
        if (unwatched !== undefined) {
            const made = await stampNamed(unwatched, slot.chaId)
            if ('error' in made) {
                return refusal(made.error)
            }
            stamp = made.stamp
        }
        draft = { target: { k: 'character', id: slot.chaId }, args: {} }
        shownName = noteName(typeof slot.name === 'string' ? slot.name : '', 'a character without a name')
    }
    const stored = sink.storeLifecycle({ tool: name, target: draft.target, args: draft.args, ...(stamp === undefined ? {} : { stamp }) })
    if (stored === 'stored') {
        return [{
            type: 'text',
            text: name === IRIS_PROPOSE_CREATE_TOOL
                ? `Shown to the user as a suggestion card for a new character named "${shownName}". Nothing has changed; the user applies or discards it and you will see the outcome as a [Note] line.`
                : `Shown to the user as a suggestion card to move "${shownName}" to the trash. Nothing has changed; the user applies or discards it and you will see the outcome as a [Note] line.`,
        }]
    }
    if (stored === 'limit' || stored === 'tool-limit') {
        return refusal(WAITING_TEXT[stored](name))
    }
    return refusal(irisSinkRefusalText(stored === 'size'))
}
