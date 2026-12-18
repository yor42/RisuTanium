/**
 * Where the workspace-script listing sits in a Utility or Hybrid send (`runSend`): once per send with a workspace, before the
 * workspace-server listing, which gets the script names as reserved; the scripts are offered after the workspace tools and
 * before the server tools, and are advertised under the script client. The listings themselves are covered by
 * runScriptTools.svelte.test.ts and runServerTools.svelte.test.ts.
 *
 * Real: the conversation engine and `runSend`. MOCKED: the model request and both listings (recording stand-ins).
 */
import { beforeEach, afterEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    servers: vi.fn(),
    scripts: vi.fn(),
    order: [] as string[],
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../runServerTools', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../runServerTools')>()),
    listWorkspaceServerTools: h.servers,
}))
vi.mock('../runScriptTools', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../runScriptTools')>()),
    listWorkspaceScriptTools: h.scripts,
}))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { WORKSPACE_TOOLS } from '../../mcp/workspaceclient'
import { advertisedToolKey, type ToolLoopState } from '../../request/toolLoop'
import {
    newUtilityConversation, sendUtility, setUtilityWorkspace, utilityConversation,
} from '../utilityConversation.svelte'
import { expectScopedRequests } from './requestScopeCheck'

type Sent = {
    tools: Array<{ name: string, mcpURL?: string }>
    toolLoop?: ToolLoopState
}

const SERVER_URL = `wsmcp:http/srv-1/${'a'.repeat(64)}`
const SERVER_TOOL = { name: 'srv_tool', description: 'd', inputSchema: { type: 'object' }, mcpURL: SERVER_URL }
const SCRIPT_TOOL = { name: 'add_two', description: 'd', inputSchema: { type: 'object' }, mcpURL: 'internal:script' }

function seedDb(): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'A persona.' }],
        utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [{ id: 'f0', path: 'AGENTS.md', text: 'Be brief.', size: 9, mtime: 1 }] }],
    }
}

const sent = (call = 0) => h.request.mock.calls[call][0] as Sent

beforeEach(async () => {
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'done' })
    h.order.length = 0
    h.scripts.mockReset()
    h.scripts.mockImplementation(async () => {
        h.order.push('scripts')
        return { tools: [SCRIPT_TOOL], names: new Set(['add_two']), notices: [] }
    })
    h.servers.mockReset()
    h.servers.mockImplementation(async () => {
        h.order.push('servers')
        return { tools: [SERVER_TOOL], notices: [] }
    })
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.mode = 'utility'
    await newUtilityConversation(async () => true)
})

afterEach(() => {
    expectScopedRequests(h.request.mock.calls)
    utilityConversation.mode = 'utility'
})

describe('the script listing of a send', () => {
    test.each(['utility', 'hybrid'] as const)('%s with a workspace lists the scripts once, before the servers, and passes their names as reserved', async (mode) => {
        utilityConversation.mode = mode
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(h.scripts).toHaveBeenCalledTimes(1)
        expect(h.scripts).toHaveBeenCalledWith('w1')
        expect(h.order).toEqual(['scripts', 'servers'])
        const input = h.servers.mock.calls[0][0] as { reservedNames: ReadonlySet<string> }
        expect([...input.reservedNames]).toEqual(['add_two'])
    })

    test('the model is offered the workspace tools, then the scripts, then the server tools, and the run advertises the script', async () => {
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(sent().tools.map((tool) => [tool.name, tool.mcpURL])).toEqual([
            ...WORKSPACE_TOOLS.map((tool) => [tool.name, 'internal:workspace']),
            ['update_checklist', 'internal:checklist'],
            ['add_two', 'internal:script'],
            ['srv_tool', SERVER_URL],
        ])
        expect(sent().toolLoop?.advertised?.has(advertisedToolKey('add_two', 'internal:script'))).toBe(true)
    })

    test('a script notice comes first among the notices of the run, before the server notices', async () => {
        h.scripts.mockImplementation(async () => ({
            tools: [], names: new Set(), notices: [{ key: 'scriptApprovals:corrupt', text: 'script notice' }],
        }))
        h.servers.mockImplementation(async () => ({ tools: [], notices: [{ key: 'server:x', text: 'server notice' }] }))
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(utilityConversation.serverNotices.map((notice) => notice.key)).toEqual(['scriptApprovals:corrupt', 'server:x'])
        expect(utilityConversation.serverNotices[0].text).toBe('script notice')
    })

    test.each(['utility', 'hybrid'] as const)('a %s send without a workspace lists no script and offers only the pure built-in tools', async (mode) => {
        utilityConversation.mode = mode

        await sendUtility('p1', 'go')

        expect(h.scripts).not.toHaveBeenCalled()
        expect(sent().tools.map((tool) => tool.name)).toEqual(['current_time', 'calculate', 'roll_dice', 'convert_units', 'update_checklist'])
    })
})
