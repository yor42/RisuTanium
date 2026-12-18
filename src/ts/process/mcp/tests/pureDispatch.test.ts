/**
 * The pure built-in tools through the real `callMCPTool`, gate and `PureClient`: an advertised call runs without an
 * approval and is reported once, whatever shape its arguments have (a provider may send none), and a call outside the
 * advertised set is refused before any client is started. Tests whose title starts with `guard:` pass with or without
 * the pure tools and pin refusals that must be preserved.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import { newToolLoop, advertisedToolKey, type ToolLoopState, type ToolStep } from '../../request/toolLoop'
import type { ToolApprovalRequest } from '../toolApproval'
import { advertisedFor } from '../../utility/advertisedFor'

const h = vi.hoisted(() => ({
    asked: [] as unknown[],
    built: [] as string[],
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()),
    isAndroidTransport: () => false,
}))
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
vi.mock('../../modules', () => ({ getModuleMcpEntries: () => [], getModuleMcps: () => [] }))
vi.mock('../../../util', () => ({ sleep: async () => {} }))
vi.mock('../mcplib', () => ({ MCPClient: class {} }))
vi.mock('../stdioApproval', () => ({ admitStdio: vi.fn(async () => false) }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest) => {
        h.asked.push(request)
        return 'once'
    }),
}))
vi.mock('../workspaceclient', () => ({
    WORKSPACE_TOOLS: [],
    READ_SKILL_TOOL: { name: 'read_skill', description: '', inputSchema: {} },
    WorkspaceClient: class {
        constructor() { h.built.push('internal:workspace') }
        serverInfo = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'ws', version: '1' } }
        async checkHandshake() { return this.serverInfo }
        async getToolList() { return [] }
        async callTool() { return [{ type: 'text', text: 'ws-ran' }] }
        destroy() {}
    },
}))

const PURE = 'internal:pure'
let mcp: typeof import('../mcp')
let steps: ToolStep[]

function loop(): ToolLoopState {
    const state = newToolLoop(null)
    state.advertised = advertisedFor({ mode: 'hybrid', workspace: null, pure: true }).advertised
    state.onStep = (step) => { steps.push(step) }
    return state
}

const textOf = (content: Array<{ type: string, text?: string }>) => content.map((part) => part.text ?? '').join('|')
const run = (name: string, args: unknown, url = PURE) => mcp.callMCPTool(name, args, { mcpURL: url, toolLoop: loop() })

beforeEach(async () => {
    vi.resetModules()
    h.asked.length = 0
    h.built.length = 0
    steps = []
    vi.spyOn(console, 'error').mockImplementation(() => { })
    const { DBState } = await import('../../../stores.svelte')
    DBState.db = {} as unknown as Database
    mcp = await import('../mcp')
}, 60_000)

describe('an advertised pure call', () => {
    test('runs without an approval and is reported once as ran', async () => {
        const result = await run('calculate', { expression: '2+2' })

        expect(textOf(result)).toBe('4')
        expect(h.asked).toEqual([])
        expect(steps).toMatchObject([{ name: 'calculate', outcome: 'ran', redacted: '' }])
    })

    test.each([
        ['calculate', undefined], ['calculate', null], ['calculate', 'x'], ['calculate', []], ['calculate', { expression: 5 }],
        ['roll_dice', undefined], ['roll_dice', null], ['roll_dice', 'x'],
        ['convert_units', undefined], ['convert_units', null], ['convert_units', []],
    ] as Array<[string, unknown]>)('%s with arguments %j comes back as an error step and does not throw', async (name, args) => {
        const result = await run(name, args)

        expect(textOf(result)).toMatch(/^Error: /)
        expect(steps).toMatchObject([{ name, outcome: 'error' }])
    })

    test('current_time with no arguments at all runs', async () => {
        const result = await run('current_time', undefined)

        expect(textOf(result)).toMatch(/^\d{4}-\d\d-\d\dT/)
        expect(steps).toMatchObject([{ name: 'current_time', outcome: 'ran' }])
    })

    test('an Error result counts toward the error cap through the step list', async () => {
        await run('calculate', { expression: '1/0' })

        expect(steps).toMatchObject([{ name: 'calculate', outcome: 'error' }])
    })
})

describe('guard: a call outside the advertised pure set is refused before any client starts', () => {
    test.each([
        ['list_files', 'internal:workspace'],
        ['calculate', 'internal:workspace'],
        ['list_files', PURE],
        ['rollDice', 'internal:dice'],
        ['calculate', 'internal:script'],
        ['calculate', 'wsmcp:http/srv-1/' + 'a'.repeat(64)],
        ['folder_read', 'internal:folder'],
        ['current_time', 'internal:pure#other'],
    ])('%s at %s', async (name, url) => {
        const result = await run(name, { expression: '1+1', path: 'a.md' }, url)

        expect(textOf(result)).toBe(`Tool ${name} is not available.`)
        expect(steps).toMatchObject([{ name, outcome: 'refused', reason: 'unadvertised' }])
        expect(h.built).toEqual([])
        expect(h.asked).toEqual([])
    })

    test('the pure call itself passes the same gate', async () => {
        expect(loop().advertised!.has(advertisedToolKey('calculate', PURE))).toBe(true)
        expect(textOf(await run('calculate', { expression: '3*3' }))).toBe('9')
    })
})
