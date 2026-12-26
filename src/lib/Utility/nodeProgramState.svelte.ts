/**
 * The Node server's local MCP programs setting as state for the server pages and the workspace section. It reads `absent`
 * until the answer is known, so nothing that depends on it shows and then goes away. A page that is not served by a Node
 * server sends no request for it. Showing or hiding never writes a record.
 */
import { detach } from 'src/ts/process/abortRace'
import { isNodeProgramsPage, nodeProgramState, type NodeProgramState } from 'src/ts/process/mcp/nodePrograms'

export function createNodeProgramStateView(): { readonly current: NodeProgramState } {
    let current = $state<NodeProgramState>('absent')
    if (isNodeProgramsPage()) {
        detach('MCP: the server programs setting could not be read', async () => {
            current = await nodeProgramState()
        })
    }
    return {
        get current() {
            return current
        },
    }
}
