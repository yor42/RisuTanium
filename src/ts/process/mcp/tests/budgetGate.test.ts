/**
 * The run's token budget is asked before a model-driven tool call is authorized (#1266 S3, X9). A call the budget stops
 * reaches neither the approval gate nor a client; a loop with no budget (Iris, plain chat) is untouched; a budget that
 * throws fails closed. Drives the real `callMCPTool` and `budgetGate` with a stub client and a spy for the authorization.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { budgetGate, newToolLoop, type ToolStep } from '../../request/toolLoop'

const h = vi.hoisted(() => ({
    authorize: vi.fn(async (): Promise<null | Array<{ type: string, text: string }>> => null),
    clientCalls: 0,
    order: [] as string[],
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../../storage/database.svelte', () => ({ getDatabase: () => ({}) }))
vi.mock('../../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} }, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('../../../alert', () => ({ alertError: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn() }))
vi.mock('../../../util', () => ({ sleep: async () => {} }))
vi.mock('../../modules', () => ({ getModuleMcpEntries: () => [], getModuleMcps: () => [] }))
vi.mock('../mcplib', () => ({ MCPClient: class {} }))
vi.mock('../toolAuthorize', () => ({
    authorizeToolCall: (...args: unknown[]) => {
        h.order.push('authorize')
        return (h.authorize as (...a: unknown[]) => Promise<null | Array<{ type: string, text: string }>>)(...args)
    },
}))
vi.mock('../filesystemclient', () => ({
    FileSystemClient: class {
        url = 'internal:fs'
        serverInfo = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fs', version: '1' } }
        async checkHandshake() { return this.serverInfo }
        async getToolList() { return [] }
        async callTool() { h.clientCalls++; h.order.push('client'); return [{ type: 'text', text: 'fs-ran' }] }
        destroy() {}
    },
}))

let mcp: typeof import('../mcp')

beforeEach(async () => {
    vi.resetModules()
    h.authorize.mockReset()
    h.authorize.mockResolvedValue(null)
    h.clientCalls = 0
    h.order = []
    mcp = await import('../mcp')
}, 60_000)

function loopWith(budget?: () => Promise<'go' | 'stop'>) {
    const steps: ToolStep[] = []
    const toolLoop = newToolLoop(null)
    toolLoop.onStep = (step) => { steps.push(step) }
    if (budget) {
        toolLoop.budget = budget
    }
    return { steps, toolLoop }
}

const READ = { path: 'a.txt' }

describe('T17: the budget is asked before authorization', () => {
    test('a stop reaches neither the authorization nor a client, and ends as one stopped step', async () => {
        const { steps, toolLoop } = loopWith(async () => 'stop')

        const result = await mcp.callMCPTool('fs_read_file', READ, { mcpURL: 'internal:fs', toolLoop })

        expect(result).toEqual([{ type: 'text', text: 'Stopped before fs_read_file ran.' }])
        expect(h.authorize).not.toHaveBeenCalled()
        expect(h.clientCalls).toBe(0)
        expect(steps.map((step) => step.outcome)).toEqual(['stopped'])
    })

    test('go asks the budget first, then authorizes, then dispatches', async () => {
        const { toolLoop } = loopWith(async () => { h.order.push('budget'); return 'go' })

        const result = await mcp.callMCPTool('fs_read_file', READ, { mcpURL: 'internal:fs', toolLoop })

        expect(result).toEqual([{ type: 'text', text: 'fs-ran' }])
        expect(h.order).toEqual(['budget', 'authorize', 'client'])
    })

    test('a loop without a budget (Iris, plain chat) is authorized as before', async () => {
        const { toolLoop } = loopWith()

        await mcp.callMCPTool('fs_read_file', READ, { mcpURL: 'internal:fs', toolLoop })
        await mcp.callMCPTool('fs_read_file', READ, { mcpURL: 'internal:fs' })

        expect(h.authorize).toHaveBeenCalledTimes(2)
        expect(h.clientCalls).toBe(2)
    })

    test('a budget that throws fails closed', async () => {
        const { toolLoop } = loopWith(async () => { throw new Error('budget broke') })

        const result = await mcp.callMCPTool('fs_read_file', READ, { mcpURL: 'internal:fs', toolLoop })

        expect(result).toEqual([{ type: 'text', text: 'Stopped before fs_read_file ran.' }])
        expect(h.authorize).not.toHaveBeenCalled()
        expect(h.clientCalls).toBe(0)
    })
})

describe('budgetGate', () => {
    test('no loop or no budget goes; stop and a throwing budget stop', async () => {
        expect(await budgetGate(undefined)).toBe('go')
        expect(await budgetGate(newToolLoop(null))).toBe('go')
        expect(await budgetGate(loopWith(async () => 'go').toolLoop)).toBe('go')
        expect(await budgetGate(loopWith(async () => 'stop').toolLoop)).toBe('stop')
        expect(await budgetGate(loopWith(async () => { throw new Error('x') }).toolLoop)).toBe('stop')
    })
})
