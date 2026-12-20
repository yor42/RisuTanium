/**
 * The display hook of a model tool call (`onToolCall`, #2354). All cases drive the real `callTool` of mcp.ts with a stub
 * client and a stub authorization. The hook starts before the budget gate, ends exactly once on every path, never changes
 * a result, and `callTool` still reaches a client only through the gated `callMCPTool`.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { newToolLoop, type ToolLoopState, type ToolStep } from '../../request/toolLoop'

type Refusal = Array<{ type: string, text: string }>
type AuthorizeCtx = { onVia?: (via: string) => void }

const h = vi.hoisted(() => ({
    authorize: vi.fn(async (_ctx?: unknown): Promise<null | Array<{ type: string, text: string }>> => null),
    clientCalls: 0,
    clientThrows: false,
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
        return h.authorize(args[2])
    },
}))
vi.mock('../filesystemclient', () => ({
    FileSystemClient: class {
        url = 'internal:fs'
        serverInfo = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fs', version: '1' } }
        async checkHandshake() { return this.serverInfo }
        async getToolList() { return [] }
        async callTool() {
            h.clientCalls++
            h.order.push('client')
            if (h.clientThrows) {
                throw new Error('client broke')
            }
            return [{ type: 'text', text: 'fs-ran' }]
        }
        destroy() {}
    },
}))

let mcp: typeof import('../mcp')

beforeEach(async () => {
    vi.resetModules()
    h.authorize.mockReset()
    h.authorize.mockResolvedValue(null)
    h.clientCalls = 0
    h.clientThrows = false
    h.order = []
    mcp = await import('../mcp')
}, 60_000)

const READ = { path: 'a.txt' }

/** A loop whose display hook records its start and every end into `h.order`. */
function loopWithHook() {
    const steps: ToolStep[] = []
    const toolLoop: ToolLoopState = newToolLoop(null)
    toolLoop.onStep = (step) => { steps.push(step) }
    const ends = { count: 0 }
    toolLoop.onToolCall = () => {
        h.order.push('start')
        return () => { ends.count++; h.order.push('end') }
    }
    return { steps, toolLoop, ends }
}

const call = (toolLoop?: ToolLoopState) => mcp.callTool('fs_read_file', READ, { mcpURL: 'internal:fs', toolLoop })

describe('callTool counts a model tool call for display', () => {
    test('a normal run returns the client result; the hook starts first and ends once after the client', async () => {
        const { toolLoop, ends } = loopWithHook()
        const result = await call(toolLoop)
        expect(result).toEqual([{ type: 'text', text: 'fs-ran' }])
        expect(h.order).toEqual(['start', 'authorize', 'client', 'end'])
        expect(ends.count).toBe(1)
    })

    test('the hook starts before the budget gate', async () => {
        const { toolLoop } = loopWithHook()
        toolLoop.budget = async () => { h.order.push('budget'); return 'go' }
        await call(toolLoop)
        expect(h.order.slice(0, 3)).toEqual(['start', 'budget', 'authorize'])
    })

    test('a budget stop ends the count once and reaches no client', async () => {
        const { toolLoop, ends } = loopWithHook()
        toolLoop.budget = async () => 'stop'
        await call(toolLoop)
        expect(h.clientCalls).toBe(0)
        expect(h.order).toEqual(['start', 'end'])
        expect(ends.count).toBe(1)
    })

    test('an authorization refusal returns the refusal, never calls the client, ends once', async () => {
        const refusal: Refusal = [{ type: 'text', text: 'refused by the gate' }]
        h.authorize.mockResolvedValue(refusal)
        const { toolLoop, ends } = loopWithHook()
        const result = await call(toolLoop)
        expect(result).toEqual(refusal)
        expect(h.clientCalls).toBe(0)
        expect(ends.count).toBe(1)
    })

    test('a slot-approved call with no snapshot is refused, never dispatched, ends once', async () => {
        h.authorize.mockImplementation(async (ctx?: unknown) => { (ctx as AuthorizeCtx).onVia?.('auto'); return null })
        const { toolLoop, ends } = loopWithHook()
        await call(toolLoop)
        expect(h.clientCalls).toBe(0)
        expect(ends.count).toBe(1)
    })

    test('a dispatch-gate stop dispatches nothing and ends once', async () => {
        const { toolLoop, ends } = loopWithHook()
        toolLoop.dispatchGate = () => 'stop'
        await call(toolLoop)
        expect(h.clientCalls).toBe(0)
        expect(ends.count).toBe(1)
    })

    test('a client throw propagates and the count still ends once', async () => {
        h.clientThrows = true
        const { toolLoop, ends } = loopWithHook()
        await expect(call(toolLoop)).rejects.toThrow('client broke')
        expect(ends.count).toBe(1)
    })

    test('a child loop counts on the root loop hook', async () => {
        const { toolLoop, ends } = loopWithHook()
        const child: ToolLoopState = { ...newToolLoop(null), parent: toolLoop }
        await call(child)
        expect(h.order[0]).toBe('start')
        expect(ends.count).toBe(1)
    })

    test('a hook that throws at start or at end changes neither the result nor the steps', async () => {
        const clean = loopWithHook()
        const base = await call(clean.toolLoop)
        const baseSteps = clean.steps.map((step) => step.outcome)

        const throwing = loopWithHook()
        throwing.toolLoop.onToolCall = () => { throw new Error('start broke') }
        expect(await call(throwing.toolLoop)).toEqual(base)
        expect(throwing.steps.map((step) => step.outcome)).toEqual(baseSteps)

        const endThrows = loopWithHook()
        endThrows.toolLoop.onToolCall = () => () => { throw new Error('end broke') }
        expect(await call(endThrows.toolLoop)).toEqual(base)
        expect(endThrows.steps.map((step) => step.outcome)).toEqual(baseSteps)
    })

    test('no ctx loop, or no ctx at all, runs with a no-op count', async () => {
        expect(await call(undefined)).toEqual([{ type: 'text', text: 'fs-ran' }])
        expect(await mcp.callTool('fs_read_file', READ)).toBeDefined()
    })
})
