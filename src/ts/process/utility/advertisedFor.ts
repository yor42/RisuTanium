import { advertisedToolKey, type ToolLoopFolder, type ToolLoopWorkspace } from '../request/toolLoop'
import { WORKSPACE_TOOLS } from '../mcp/workspaceclient'

/** The client URL of the workspace tools. */
export const WORKSPACE_URL = 'internal:workspace'

export type AdvertisedTool = (typeof WORKSPACE_TOOLS)[number] & { mcpURL: string }

export type AdvertisedFor = {
    /** The tools the request offers the model. */
    tools: AdvertisedTool[]
    /** The `advertisedToolKey` keys of exactly those tools; empty when none are offered. */
    advertised: Set<string>
}

/**
 * The tools a Utility or Hybrid run offers, and the set the gate holds the run's calls to. A run without a workspace is
 * offered no workspace, folder or file-system tool, and its empty `advertised` set makes the gate refuse a call to one
 * the model invents anyway. The two modes follow the same rule. `folder` names the real folder of a workspace the user
 * consented to on this device; no folder tool exists yet, so it adds none.
 */
export function advertisedFor(input: { mode: 'utility' | 'hybrid', workspace: ToolLoopWorkspace | null, folder?: ToolLoopFolder | null }): AdvertisedFor {
    if (input.workspace === null) {
        return { tools: [], advertised: new Set() }
    }
    const tools = WORKSPACE_TOOLS.map((tool) => ({ ...tool, mcpURL: WORKSPACE_URL }))
    return { tools, advertised: new Set(tools.map((tool) => advertisedToolKey(tool.name, WORKSPACE_URL))) }
}
