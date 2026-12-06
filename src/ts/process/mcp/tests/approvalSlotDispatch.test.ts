/**
 * An approval slot's approval is void when the arguments differ from the snapshot it was given for, also when they change
 * after the gate returned (TS-14, #1368): the real `callMCPTool`, gate, grants and approval log over an in-memory byte store,
 * a recording stand-in for the workspace client, and a slot built by the test factory and installed by replacing
 * `activeApprovalSlot` in the test only. The arguments are changed at the first-use client hop, the last asynchronous step
 * before the handler is entered.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey, type ToolLoopState, type ToolStep } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'
import type { ApprovalSlot, SlotAdvisor, SlotDescriptor } from '../approvalSlot'

type HandlerCall = { name: string, args: unknown, text: string }

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
    slot: null as ApprovalSlot | null,
    /** Runs while the workspace client is being ensured, before its first call. */
    onEnsure: (() => {}) as () => void,
    /** Every tool call the stand-in workspace client's handler received, recorded at entry. */
    calls: [] as Array<{ name: string, args: unknown, text: string }>,
    destroyed: [] as string[],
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
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push(request)
        return h.answer
    }),
}))
vi.mock('../approvalSlot', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../approvalSlot')>()
    return { ...actual, activeApprovalSlot: () => h.slot ?? actual.NO_APPROVAL_SLOT }
})
vi.mock('../workspaceclient', () => ({
    WorkspaceClient: class {
        url = 'internal:workspace'
        serverInfo = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'ws', version: '1' } }
        async checkHandshake() { h.onEnsure(); return this.serverInfo }
        async getToolList() { return [] }
        // Recorded synchronously at entry: what the handler is handed is what a write would act on.
        async callTool(name: string, args: unknown) {
            h.calls.push({ name, args, text: JSON.stringify(args) })
            return [{ type: 'text', text: '{"path":"notes.md"}' }]
        }
        destroy() { h.destroyed.push('internal:workspace') }
    },
}))
vi.mock('../filesystemclient', () => ({
    FileSystemClient: class {
        url = 'internal:fs'
        serverInfo = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fs', version: '1' } }
        async checkHandshake() { return this.serverInfo }
        async getToolList() { return [] }
        async callTool() { return [{ type: 'text', text: 'fs-ran' }] }
        destroy() { h.destroyed.push('internal:fs') }
    },
}))

const WS = 'internal:workspace'
const REFUSAL = 'Tool write_file was not run: its arguments changed after they were approved.'
let store: MemoryByteStore
let mcp: typeof import('../mcp')
let toolAudit: typeof import('../toolAudit')
let toolGrants: typeof import('../toolGrants')
let approvalSlot: typeof import('../approvalSlot')
let steps: ToolStep[]

function loopFor(controller?: AbortController): ToolLoopState {
    const loop = newToolLoop(controller?.signal ?? null)
    loop.workspace = { id: 'ws1' }
    loop.advertised = new Set(['write_file', 'edit_file', 'read_file'].map((name) => advertisedToolKey(name, WS)))
    loop.onStep = (step) => { steps.push(step) }
    return loop
}

const run = (name: string, args: unknown, loop = loopFor()) => mcp.callMCPTool(name, args, { mcpURL: WS, toolLoop: loop })
const armed = (...advisors: SlotAdvisor[]) => { h.slot = approvalSlot.createApprovalSlot({ armed: true, advisors }) }
const textOf = (content: Array<{ type: string, text?: string }>) => content.map((part) => part.text ?? '').join('|')
/** The entries in the file right now: an awaited entry is there with no flush asked for. */
const written = () => {
    const bytes = store.files.get(toolAudit.TOOL_AUDIT_KEY)
    const entries: Array<{ dec: string, src: string | null }> = bytes ? JSON.parse(new TextDecoder().decode(bytes)).entries : []
    return entries.map((entry) => `${entry.dec}:${entry.src}`)
}

beforeEach(async () => {
    vi.resetModules()
    store = createMemoryByteStore()
    h.store = store
    h.asked.length = 0
    h.answer = 'once'
    h.slot = null
    h.onEnsure = () => {}
    h.calls.length = 0
    h.destroyed.length = 0
    steps = []
    vi.spyOn(console, 'error').mockImplementation(() => { })
    const { DBState } = await import('../../../stores.svelte')
    DBState.db = { utilityWorkspaces: [{ id: 'ws1' }] } as unknown as Database
    toolAudit = await import('../toolAudit')
    toolGrants = await import('../toolGrants')
    approvalSlot = await import('../approvalSlot')
    mcp = await import('../mcp')
    toolAudit.resetToolAuditForTests()
    toolGrants.resetToolGrantsForTests()
}, 60_000)

afterEach(async () => {
    vi.useRealTimers()
    await toolAudit.flushAudit()
})

describe('an approved call whose arguments are unchanged', () => {
    test('runs once with the caller\'s own object, bound by the approved hash, and is recorded as the slot\'s', async () => {
        const args = { path: 'notes.md', text: 'x' }
        const seen: SlotDescriptor[] = []
        armed((descriptor) => { seen.push(descriptor); return 'approve' })

        const result = await run('write_file', args)

        expect(h.calls).toHaveLength(1)
        expect(h.calls[0].args).toBe(args)
        expect(seen).toHaveLength(1)
        expect(await approvalSlot.hashSnapshot(approvalSlot.snapshotArgs(h.calls[0].args)!)).toBe(seen[0].argsHash)
        expect(textOf(result)).toBe('{"path":"notes.md"}')
        expect(steps).toMatchObject([{ name: 'write_file', outcome: 'ran', via: 'auto' }])
        expect(h.asked).toHaveLength(0)
        expect(written()).toEqual(['auto:slot'])
    })

    test('arguments changed and restored to equal values at the hop still run (value semantics)', async () => {
        const args = { path: 'notes.md', text: 'x' }
        armed(() => 'approve')
        h.onEnsure = () => { args.text = 'y'; args.text = 'x' }

        await run('write_file', args)

        expect(h.calls).toHaveLength(1)
        expect(steps).toMatchObject([{ outcome: 'ran', via: 'auto' }])
    })
})

describe('an approved call whose arguments change before the handler runs', () => {
    test('is refused: the handler is never called, the step is refused with no via, the refusal is already in the file', async () => {
        const args = { path: 'notes.md', text: 'x' }
        armed(() => 'approve')
        h.onEnsure = () => { args.text = 'y' }

        const result = await run('write_file', args)

        expect(h.calls).toEqual([])
        expect(textOf(result)).toBe(REFUSAL)
        expect(steps).toHaveLength(1)
        expect(steps[0]).toMatchObject({ name: 'write_file', outcome: 'refused' })
        expect(steps[0]).not.toHaveProperty('via')
        expect(h.asked).toHaveLength(0)
        // Awaited: both entries are in the file with no flush asked for.
        expect(written()).toEqual(['auto:slot', 'refused:slot'])
    })

    test('a changed path is refused and both the step and the refusal entry show the approved path, never the live one', async () => {
        const args = { path: 'notes.md', text: 'x' }
        armed(() => 'approve')
        h.onEnsure = () => { args.path = 'other.md' }

        const result = await run('write_file', args)

        expect(h.calls).toEqual([])
        expect(textOf(result)).toBe(REFUSAL)
        expect(steps).toHaveLength(1)
        expect(steps[0]).toMatchObject({ outcome: 'refused', summary: 'notes.md' })
        expect(steps[0].summary).not.toContain('other.md')
        const bytes = store.files.get(toolAudit.TOOL_AUDIT_KEY)
        const entries: Array<{ dec: string, src: string | null, tgt: string | null }> = JSON.parse(new TextDecoder().decode(bytes!)).entries
        const refused = entries.filter((entry) => entry.dec === 'refused' && entry.src === 'slot')
        expect(refused).toHaveLength(1)
        expect(refused[0].tgt).toBe('notes.md')
    })

    test('a field replaced by a getter at the hop is refused', async () => {
        const args = { path: 'notes.md', text: 'x' }
        armed(() => 'approve')
        h.onEnsure = () => { Object.defineProperty(args, 'text', { get: () => 'x', enumerable: true, configurable: true }) }

        const result = await run('write_file', args)

        expect(h.calls).toEqual([])
        expect(textOf(result)).toBe(REFUSAL)
        expect(steps).toMatchObject([{ outcome: 'refused' }])
    })

    test('is refused although the refusal entry cannot be written', async () => {
        const args = { path: 'notes.md', text: 'x' }
        armed(() => 'approve')
        const original = store.write.bind(store)
        let audits = 0
        vi.spyOn(store, 'write').mockImplementation(async (key, bytes, condition) => {
            if (key === toolAudit.TOOL_AUDIT_KEY && ++audits > 1) {
                throw new Error('disk full')
            }
            return original(key, bytes, condition)
        })
        h.onEnsure = () => { args.text = 'y' }

        const result = await run('write_file', args)

        expect(audits).toBeGreaterThan(1)
        expect(h.calls).toEqual([])
        expect(textOf(result)).toBe(REFUSAL)
        expect(steps).toMatchObject([{ outcome: 'refused' }])
        expect(written()).toEqual(['auto:slot'])
    })

    test('a refused call leaves no call in flight: the client is swept once it has idled past the guard', async () => {
        const args = { path: 'notes.md', text: 'x' }
        armed(() => 'approve')
        h.onEnsure = () => { args.text = 'y' }
        await run('write_file', args)
        expect(h.calls).toEqual([])

        // Another client's activity sweeps every client it does not list; a leaked count would keep this one alive.
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(Date.now() + 6 * 60 * 1000)
        await mcp.callMCPToolByUser('internal:fs', 'ping', {})

        expect(h.destroyed).toContain('internal:workspace')
    })

    test('a run stopped during the hop is a stopped step, the handler is not called and no refusal is recorded', async () => {
        const controller = new AbortController()
        const args = { path: 'notes.md', text: 'x' }
        armed(() => 'approve')
        h.onEnsure = () => { args.text = 'y'; controller.abort() }

        await run('write_file', args, loopFor(controller))

        expect(h.calls).toEqual([])
        expect(steps.map((step) => step.outcome)).toEqual(['stopped'])
        expect(written()).toEqual(['auto:slot'])
    })
})

describe('a decision that is not the slot\'s is not held to a snapshot', () => {
    test.each([
        ['no slot (the dialog answers once)', 'write_file', async () => {}],
        ['an abstaining slot (the dialog answers once)', 'write_file', async () => { armed(() => 'abstain') }],
        ['a saved grant over an approving slot', 'write_file', async () => {
            armed(() => 'approve')
            await toolGrants.addToolGrant('ws1', WS, 'write_file')
        }],
        ['a read tool that needs no approval', 'read_file', async () => { armed(() => 'approve') }],
    ])('%s: the handler runs with the changed arguments and no refusal is recorded', async (_label, name, setup) => {
        await setup()
        const args = { path: 'notes.md', text: 'x' }
        h.onEnsure = () => { args.text = 'y' }

        const result = await run(name, args)

        expect(h.calls).toHaveLength(1)
        expect(h.calls[0].text).toContain('"y"')
        expect(textOf(result)).toBe('{"path":"notes.md"}')
        expect(steps.map((step) => step.outcome)).toEqual(['ran'])
        expect(steps[0]).not.toMatchObject({ via: 'auto' })
        await toolAudit.flushAudit()
        expect(written()).not.toContain('refused:slot')
    })
})
