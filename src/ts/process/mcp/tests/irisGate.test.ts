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
    applyCalls: 0,
    serviceLoads: 0,
    reviewLoads: 0,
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
vi.mock('../../modules', () => ({ getModuleMcpEntries: () => [], getModuleMcps: () => [], getModuleAssets: () => [] }))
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

vi.mock('../../../iris/irisApply', () => ({ applyIrisProposal: async () => { h.applyCalls++; return { kind: 'failed' } } }))
vi.mock('../../../iris/irisScriptReview.svelte', () => { h.reviewLoads++; return {} })
vi.mock('../../../studio/history/studioHistoryService.svelte', () => ({ loadStudioHistoryService: async () => { h.serviceLoads++; throw new Error('not loaded here') } }))
// The script proposal module is replaced the same way, by a fixed frozen script proposal.
vi.mock('../../../iris/irisScriptProposal', () => {
    const proposal = Object.freeze({
        id: 'iris-script-test', key: 'dialogue:cha-a', chaId: 'cha-a', characterName: 'Alice',
        script: Object.freeze({ mode: 'lua', lowLevel: false }),
        changes: Object.freeze([Object.freeze({ kind: 'script', op: 'lua', id: 'c1', label: 'Lua code' })]),
        addedHosts: Object.freeze([]), addedMore: 0,
    })
    return {
        parseScriptArgs: () => ({ ok: true, parsed: {} }),
        snapshotScriptProposal: () => ({ ok: true, proposal }),
    }
})
// The proposal module is replaced by a fixed result, so the handler's own effects are the only thing observed.
vi.mock('../../../iris/irisProposal', () => {
    const proposal = Object.freeze({
        id: 'iris-test',
        key: 'dialogue:cha-a',
        chaId: 'cha-a',
        characterName: 'Alice',
        changes: Object.freeze([Object.freeze({
            kind: 'field', arg: 'description', path: 'desc', label: 'Description',
            before: Object.freeze({ had: true, value: 'old' }), after: 'new',
            beforeSize: Object.freeze({ chars: 3, lines: 1 }), afterSize: Object.freeze({ chars: 3, lines: 1 }),
        })]),
        addedHosts: Object.freeze([]),
        addedMore: 0,
    })
    return {
        parseProposalArgs: () => ({ ok: true, parsed: { entries: [] } }),
        snapshotProposal: () => ({ ok: true, proposal }),
    }
})

let mcp: typeof import('../mcp')
let irisclient: typeof import('../irisclient')

beforeEach(async () => {
    vi.resetModules()
    h.prompts = 0
    h.accessCalls.length = 0
    h.applyCalls = 0
    h.serviceLoads = 0
    h.reviewLoads = 0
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
    toolLoop.advertised = new Set(['risu-get-chat-history', 'iris-read-skill', 'iris-propose-character-edit', 'iris-propose-script-edit'].map((name) => advertisedToolKey(name, 'internal:iris')))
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

    test('T4 the propose tool runs through the gate with no prompt, and with no sink for the run it answers Error', async () => {
        // Regression reproducer: on the base the tool is unlisted, so the gate classifies it mutating and asks (prompts is 1).
        const { steps, toolLoop } = irisLoop()
        const result = await mcp.callMCPTool('iris-propose-character-edit', { description: 'new' }, { mcpURL: irisclient.IRIS_URL, subject, toolLoop })
        expect(textOf(result)).toMatch(/^Error: /)
        expect(h.prompts).toBe(0)
        expect(h.accessCalls).toEqual([])
        // An Error: text is the run's error outcome; the gate neither refused nor denied the call.
        expect(steps.map((step) => step.outcome)).toEqual(['error'])
    })

    test('T4b a delivered proposal reaches the sink and the handler writes nothing and loads neither apply nor history', async () => {
        const stores = await import('../../../stores.svelte')
        stores.DBState.db = { characters: [{ type: 'character', chaId: 'cha-a', name: 'Alice', desc: 'old' }] } as never
        stores.selIdState.selId = 0
        const before = structuredClone(stores.DBState.db.characters)
        const local = {
            ...subject,
            resolve: () => ({ owner: stores.DBState.db.characters[0] }),
        } as unknown as RunSubject
        const { registerIrisProposalSink } = await import('../../../iris/irisProposalSink')
        const { steps, toolLoop } = irisLoop()
        const delivered: unknown[] = []
        registerIrisProposalSink(toolLoop, (proposal) => { delivered.push(proposal); return true })
        const result = await mcp.callMCPTool('iris-propose-character-edit', { description: 'new' }, { mcpURL: irisclient.IRIS_URL, subject: local, toolLoop })
        expect(textOf(result)).toContain('Shown to the user as a suggestion card for "Alice": Description')
        expect(textOf(result)).toContain('Nothing has changed')
        expect(textOf(result)).not.toContain('new')
        expect(steps.map((step) => step.outcome)).toEqual(['ran'])
        expect(delivered).toHaveLength(1)
        expect(h.prompts).toBe(0)
        expect(stores.DBState.db.characters).toEqual(before)
        expect((stores.DBState.db.characters[0] as { desc?: string }).desc).toBe('old')
        expect(h.applyCalls).toBe(0)
        expect(h.serviceLoads).toBe(0)
    })

    test('T22 the script propose tool runs through the gate with no prompt and loads neither apply, history nor the review state', async () => {
        // Regression reproducer on the unlisted tool: it would classify mutating and ask (prompts is 1).
        const { registerIrisProposalSink } = await import('../../../iris/irisProposalSink')
        const { steps, toolLoop } = irisLoop()
        const delivered: unknown[] = []
        registerIrisProposalSink(toolLoop, (proposal) => { delivered.push(proposal); return true })
        const result = await mcp.callMCPTool('iris-propose-script-edit', { lua: 'print(2)' }, { mcpURL: irisclient.IRIS_URL, subject, toolLoop })
        expect(textOf(result)).toContain('Shown to the user as a suggestion card for "Alice": Lua code')
        expect(steps.map((step) => step.outcome)).toEqual(['ran'])
        expect(delivered).toHaveLength(1)
        expect(h.prompts).toBe(0)
        expect(h.accessCalls).toEqual([])
        expect(h.applyCalls).toBe(0)
        expect(h.serviceLoads).toBe(0)
        expect(h.reviewLoads).toBe(0)
    })

    test('a sink that refuses makes the tool say the suggestion was not shown', async () => {
        const stores = await import('../../../stores.svelte')
        stores.DBState.db = { characters: [{ type: 'character', chaId: 'cha-a', name: 'Alice', desc: 'old' }] } as never
        const { registerIrisProposalSink } = await import('../../../iris/irisProposalSink')
        const { toolLoop } = irisLoop()
        registerIrisProposalSink(toolLoop, () => false)
        const result = await mcp.callMCPTool('iris-propose-character-edit', { description: 'new' }, { mcpURL: irisclient.IRIS_URL, subject, toolLoop })
        expect(textOf(result)).toMatch(/^Error: .*not shown/)
    })
})
