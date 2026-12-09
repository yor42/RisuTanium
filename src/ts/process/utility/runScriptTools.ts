import { language } from 'src/lang'
import { DBState } from '../../stores.svelte'
import { SCRIPT_URL } from '../mcp/toolCapability'
import { lookupScriptApproval, readScriptApprovalsStatus } from '../mcp/scriptApprovals'
import type { ServerNotice } from './runServerTools'
import { cleanToolDescription } from '../mcp/serverToolText'
import { BUILT_IN_TOOL_NAMES, readScripts, scriptHash } from './workspace/scriptRecords'
import type { AdvertisedTool } from './advertisedFor'

/**
 * The approved workspace scripts a run offers the model. Listed once per send, at run start, for a run with a workspace. A
 * script is offered only when its entry reads `ok`, its name is not a built-in tool name, and the approvals file, read now,
 * holds the hash of the entry as stored; a new, edited, restored, held, newer, corrupt or reserved-name entry is never offered.
 * The dispatch reads the approvals again on every call, so this list is only what the model is told exists.
 */

/** The most scripts one run offers. */
export const SCRIPT_TOOLS_PER_RUN = 16

export type ScriptListing = {
    tools: AdvertisedTool[]
    /** The names of the offered scripts only: a script that is not offered reserves nothing. */
    names: ReadonlySet<string>
    /** One line when scripts exist but a `newer` or `corrupt` approvals file keeps every one of them from being offered. */
    notices: ServerNotice[]
}

const NONE = (): ScriptListing => ({ tools: [], names: new Set(), notices: [] })

function workspaceConfigOf(workspaceId: string): unknown {
    const list: unknown = DBState.db.utilityWorkspaces
    if (!Array.isArray(list)) {
        return undefined
    }
    const found = (list as unknown[]).find((item) => typeof item === 'object' && item !== null && (item as { id?: unknown }).id === workspaceId)
    return (found as { config?: unknown } | undefined)?.config
}

/** Never rejects: a listing that fails gives no scripts. */
export async function listWorkspaceScriptTools(workspaceId: string): Promise<ScriptListing> {
    try {
        const block = readScripts(workspaceConfigOf(workspaceId))
        if (block.state !== 'ok') {
            return NONE()
        }
        // A name held by more than one entry is offered by none: a call names a tool, and the dispatch runs a name only when
        // exactly one entry holds it.
        const holders = new Map<string, number>()
        for (const read of block.entries) {
            if (read.script !== undefined) {
                holders.set(read.script.name, (holders.get(read.script.name) ?? 0) + 1)
            }
        }
        const candidates = block.entries.flatMap((read) => {
            const script = read.script
            return read.state === 'ok' && script !== undefined && !BUILT_IN_TOOL_NAMES.has(script.name) && holders.get(script.name) === 1 ? [script] : []
        })
        const tools: AdvertisedTool[] = []
        const names = new Set<string>()
        for (const script of candidates) {
            if (tools.length >= SCRIPT_TOOLS_PER_RUN) {
                break
            }
            const hash = await scriptHash(script)
            if (await lookupScriptApproval(workspaceId, script.id, hash)) {
                names.add(script.name)
                tools.push({ name: script.name, description: cleanToolDescription(script.description), inputSchema: script.input, mcpURL: SCRIPT_URL })
            }
        }
        const notices: ServerNotice[] = []
        if (candidates.length > 0 && tools.length === 0) {
            const status = await readScriptApprovalsStatus()
            if (status === 'newer' || status === 'corrupt') {
                notices.push({ key: `scriptApprovals:${status}`, text: language.utility.scripts.notice[status] })
            }
        }
        return { tools, names, notices }
    } catch (error) {
        console.error('Utility: Failed to list the workspace scripts:', error)
        return NONE()
    }
}
