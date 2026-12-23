import type { ToolLoopFolder } from '../../request/toolLoop'
import { nodeWorkspaceScopeKey } from './nodeWorkspaceAddress'

export { nodeWorkspaceAvailable } from '../../mcp/folder/folderBackendNode'

/**
 * What an assistant's server folder is on this page right now. `unavailable`: this page has no Node workspace (not a Node page,
 * not store2, or the server offers none). `off`: the assistant's switch is off, or the server no longer honours it. `missing`:
 * the switch is on but the folder cannot be checked. `bound`: the switch is on and the folder is present.
 */
export type NodeRunFolder =
    | { kind: 'unavailable' }
    | { kind: 'off' }
    | { kind: 'missing' }
    | { kind: 'bound', folder: ToolLoopFolder }

/**
 * The one mapping from an assistant's switch plus the root check to a run folder, importable without the attended conversation
 * module. `policyWorkspaceId` is the run's virtual workspace id, or null for a run with none: that workspace's deny rules and
 * hooks judge the folder's calls. Never throws.
 */
export async function resolveNodeRunFolder(assistantId: string, policyWorkspaceId: string | null): Promise<NodeRunFolder> {
    try {
        const { nodeWorkspaceAvailable } = await import('../../mcp/folder/folderBackendNode')
        const scope = nodeWorkspaceScopeKey(assistantId)
        if (scope === null || !(await nodeWorkspaceAvailable())) {
            return { kind: 'unavailable' }
        }
        const { getFolderConsent } = await import('../../mcp/folder/folderConsent')
        const canon = await getFolderConsent(scope)
        if (canon === null) {
            return { kind: 'off' }
        }
        const { folderRootCheck } = await import('../../mcp/folder/folderGate')
        const folder: ToolLoopFolder = { workspaceId: scope, canon, policyWorkspaceId }
        const checked = await folderRootCheck(folder)
        return checked === 'ok' ? { kind: 'bound', folder } : checked === 'no-folder' ? { kind: 'off' } : { kind: 'missing' }
    } catch (error) {
        console.error(error)
        return { kind: 'missing' }
    }
}
