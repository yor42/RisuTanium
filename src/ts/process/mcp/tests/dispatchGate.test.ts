/**
 * The dispatch gate of a run's tool loop (#2235). (R) = regression reproducer, (G) = compatibility guard. A call that
 * passed the budget and the authorization still reaches no client when the loop's gate answers 'stop'; a loop with no
 * gate dispatches as before; a gate that throws or answers anything but 'go' fails closed. Drives the real
 * `callMCPTool` and `dispatchGateOf` with a stub client and a stub authorization.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { dispatchGateOf, newToolLoop, type ToolLoopState, type ToolStep } from '../../request/toolLoop'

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

function loopWith(gate?: () => 'go' | 'stop') {
    const steps: ToolStep[] = []
    const toolLoop: ToolLoopState = newToolLoop(null)
    toolLoop.onStep = (step) => { steps.push(step) }
    if (gate) {
        toolLoop.dispatchGate = gate
    }
    return { steps, toolLoop }
}

const READ = { path: 'a.txt' }
const STOPPED = [{ type: 'text', text: 'Stopped before fs_read_file ran.' }]

describe('T16: the dispatch point of callMCPTool', () => {
    test('(R) a gate that answers stop is asked after the authorization and dispatches nothing', async () => {
        const { steps, toolLoop } = loopWith(() => { h.order.push('gate'); return 'stop' })

        const result = await mcp.callMCPTool('fs_read_file', READ, { mcpURL: 'internal:fs', toolLoop })

        expect(h.clientCalls).toBe(0)
        expect(result).toEqual(STOPPED)
        expect(h.order).toEqual(['authorize', 'gate'])
        expect(steps.map((step) => step.outcome)).toEqual(['stopped'])
    })

    test('(G) a gate that answers go dispatches after the authorization', async () => {
        const { toolLoop } = loopWith(() => { h.order.push('gate'); return 'go' })

        const result = await mcp.callMCPTool('fs_read_file', READ, { mcpURL: 'internal:fs', toolLoop })

        expect(result).toEqual([{ type: 'text', text: 'fs-ran' }])
        expect(h.order).toEqual(['authorize', 'gate', 'client'])
    })

    test('(G) a loop with no gate, and a call with no loop, dispatch as before', async () => {
        const { toolLoop } = loopWith()

        await mcp.callMCPTool('fs_read_file', READ, { mcpURL: 'internal:fs', toolLoop })
        await mcp.callMCPTool('fs_read_file', READ, { mcpURL: 'internal:fs' })

        expect(h.clientCalls).toBe(2)
    })

    test('(R) a gate that throws fails closed: nothing is dispatched and the call is a stopped step', async () => {
        const { steps, toolLoop } = loopWith(() => { throw new Error('gate broke') })

        const result = await mcp.callMCPTool('fs_read_file', READ, { mcpURL: 'internal:fs', toolLoop })

        expect(h.clientCalls).toBe(0)
        expect(result).toEqual(STOPPED)
        expect(steps.map((step) => step.outcome)).toEqual(['stopped'])
    })
})

describe('dispatchGateOf', () => {
    test('no loop or no gate goes; stop, a throw and any other answer stop', () => {
        expect(dispatchGateOf(undefined)).toBe('go')
        expect(dispatchGateOf(newToolLoop(null))).toBe('go')
        expect(dispatchGateOf(loopWith(() => 'go').toolLoop)).toBe('go')
        expect(dispatchGateOf(loopWith(() => 'stop').toolLoop)).toBe('stop')
        expect(dispatchGateOf(loopWith(() => { throw new Error('x') }).toolLoop)).toBe('stop')
        expect(dispatchGateOf(loopWith((() => 'maybe') as unknown as () => 'go' | 'stop').toolLoop)).toBe('stop')
    })
})
