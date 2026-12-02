/**
 * An Iris read runs through the real `callMCPTool` and the real gate (`authorizeToolCall`) with no approval prompt,
 * while a setter, a module tool or a call without a server never reaches the Iris client's RisuAccess delegate.
 * The real `IrisClient` runs over a stub `RisuAccessClient`; nothing here says anything about a native backend.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { advertisedToolKey, newToolLoop, type ToolStep } from '../../request/toolLoop'
import type { RunSubject } from '../../chatOrigin'

const h = vi.hoisted(() => ({
    prompts: 0,
    accessCalls: [] as Array<{ name: string, args: Record<string, unknown> }>,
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
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async () => { h.prompts++; return 'once' }),
}))
vi.mock('../risuaccess', () => ({
    RisuAccessClient: class {
        async callTool(name: string, args: Record<string, unknown>) {
            h.accessCalls.push({ name, args })
            return [{ type: 'text', text: 'bound read' }]
        }
    },
}))

let mcp: typeof import('../mcp')
let irisclient: typeof import('../irisclient')

beforeEach(async () => {
    vi.resetModules()
    h.prompts = 0
    h.accessCalls.length = 0
    mcp = await import('../mcp')
    irisclient = await import('../irisclient')
}, 60_000)

const OWNER = { type: 'character', chaId: 'cha-a', name: 'Alice' }
const subject = {
    origin: { chaId: 'cha-a', chatId: 'chat-a' },
    resolve: () => ({ owner: OWNER }),
    status: () => 'ok',
    memberStatus: () => null,
    mark: () => {},
} as unknown as RunSubject

function irisLoop() {
    const steps: ToolStep[] = []
    const toolLoop = newToolLoop(new AbortController().signal)
    toolLoop.advertised = new Set(['risu-get-chat-history', 'iris-read-skill'].map((name) => advertisedToolKey(name, 'internal:iris')))
    toolLoop.onStep = (step) => { steps.push(step) }
    return { steps, toolLoop }
}

const textOf = (result: Array<{ type: string, text?: string }>) => result.map((part) => part.text ?? '').join('\n')

describe('Iris calls through the gate', () => {
    test('T-G1 a stamped read runs with no approval and returns the bound read', async () => {
        const { steps, toolLoop } = irisLoop()
        const result = await mcp.callMCPTool('risu-get-chat-history', { id: '' }, { mcpURL: irisclient.IRIS_URL, subject, toolLoop })
        expect(textOf(result)).toBe('bound read')
        expect(h.prompts).toBe(0)
        expect(h.accessCalls).toEqual([{ name: 'risu-get-chat-history', args: { id: '' } }])
        expect(steps.map((step) => step.outcome)).toEqual(['ran'])
    })

    test('T-G2 guard: a call that names no server is refused, before and after', async () => {
        const { toolLoop } = irisLoop()
        const result = await mcp.callMCPTool('risu-get-chat-history', { id: '' }, { subject, toolLoop })
        expect(textOf(result)).toMatch(/without a server/)
        expect(h.accessCalls).toEqual([])
    })

    test('T-G3 a setter named under the Iris URL is refused with no prompt and no client call', async () => {
        const { steps, toolLoop } = irisLoop()
        const result = await mcp.callMCPTool('risu-set-character-info', { id: 'cha-a', data: { name: 'Owned' } }, { mcpURL: irisclient.IRIS_URL, subject, toolLoop })
        expect(textOf(result)).toMatch(/not available/i)
        expect(h.prompts).toBe(0)
        expect(h.accessCalls).toEqual([])
        expect(steps.map((step) => step.outcome)).toEqual(['refused'])
    })

    test('a loop without an advertised set still never reaches RisuAccess for a setter: the client refuses it after the prompt', async () => {
        const toolLoop = newToolLoop(new AbortController().signal)
        const result = await mcp.callMCPTool('risu-set-character-info', { id: 'cha-a' }, { mcpURL: irisclient.IRIS_URL, subject, toolLoop })
        expect(textOf(result)).toMatch(/^Error: /)
        expect(h.accessCalls).toEqual([])
    })
})
