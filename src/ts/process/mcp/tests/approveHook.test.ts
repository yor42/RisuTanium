/**
 * The run owner's approver on the tool-approval ask (#2322 T1): the real `callMCPTool`, gate, grants, allowance and server
 * grants over an in-memory byte store, a recording stand-in for the workspace client (the dispatch count), and a spy for the
 * dialog that answers the opposite of the hook. A hook set on the root answers in place of the dialog; its answer reaches the
 * gate only as one approval or a denial, and everything else is a policy refusal that is never attributed to the user.
 *
 * (RR) = regression reproducer: it fails on the base, where the hook is ignored and the dialog's answer is honoured.
 * (CG) = compatibility guard: it passes before and after.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey, type LoopAnswer, type LoopAsk, type ToolLoopState, type ToolStep } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as Array<{ request: ToolApprovalRequest, options: { signal?: AbortSignal | null } | undefined }>,
    answer: 'once' as ToolDecision,
    /** When set, the dialog stand-in rejects with it instead of answering. */
    askThrows: null as Error | null,
    calls: [] as Array<{ name: string, args: unknown }>,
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
    askToolApproval: vi.fn(async (request: ToolApprovalRequest, options?: { signal?: AbortSignal | null }): Promise<ToolDecision> => {
        h.asked.push({ request, options })
        if (h.askThrows) {
            throw h.askThrows
        }
        return h.answer
    }),
}))
vi.mock('../toolAudit', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../toolAudit')>()),
    appendAudit: vi.fn(),
    appendAuditAwaited: vi.fn(async () => true),
    appendAuditOnce: vi.fn(),
}))
vi.mock('../workspaceclient', () => ({
    WorkspaceClient: class {
        url = 'internal:workspace'
        serverInfo = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'ws', version: '1' } }
        async checkHandshake() { return this.serverInfo }
        async getToolList() { return [] }
        async callTool(name: string, args: unknown) {
            h.calls.push({ name, args })
            return [{ type: 'text', text: '{"path":"notes.md"}' }]
        }
        destroy() { }
    },
}))
vi.mock('../filesystemclient', () => ({
    FileSystemClient: class {
        url = 'internal:fs'
        serverInfo = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fs', version: '1' } }
        async checkHandshake() { return this.serverInfo }
        async getToolList() { return [] }
        async callTool() { return [{ type: 'text', text: 'fs-ran' }] }
        destroy() { }
    },
}))

const WS = 'internal:workspace'
const THIRD = 'https://srv.example/mcp'
const POLICY_TEXT = 'Tool write_file was not run: it needs the user\'s approval, and this run cannot ask for it.'
let mcp: typeof import('../mcp')
let toolAudit: typeof import('../toolAudit')
let toolGrants: typeof import('../toolGrants')
let allowance: typeof import('../toolAllowance.svelte')
let serverGrants: typeof import('../serverChatGrants.svelte')
let toolAuthorize: typeof import('../toolAuthorize')
let steps: ToolStep[]

function loopFor(controller?: AbortController): ToolLoopState {
    const loop = newToolLoop(controller?.signal ?? null)
    loop.workspace = { id: 'ws1' }
    loop.advertised = new Set(['write_file', 'edit_file', 'read_file'].map((name) => advertisedToolKey(name, WS)).concat(advertisedToolKey('remote_tool', THIRD)))
    loop.onStep = (step) => { steps.push(step) }
    return loop
}

/** A hook that records what it was asked and answers with `answer`. */
function hookOf(answer: unknown, asks: Array<{ ask: LoopAsk, options: { signal: AbortSignal | null } }> = []): NonNullable<ToolLoopState['approve']> {
    return async (ask, options) => {
        asks.push({ ask, options })
        return answer as LoopAnswer
    }
}

const WRITE = () => ({ path: 'notes.md', text: 'x' })
const run = (name: string, args: unknown, loop: ToolLoopState) => mcp.callMCPTool(name, args, { mcpURL: WS, toolLoop: loop })
const textOf = (content: Array<{ type: string, text?: string }>) => content.map((part) => part.text ?? '').join('|')
const auditCalls = () => vi.mocked(toolAudit.appendAudit).mock.calls.map((call) => call[0])

beforeEach(async () => {
    vi.resetModules()
    h.store = createMemoryByteStore()
    h.asked.length = 0
    h.answer = 'once'
    h.askThrows = null
    h.calls.length = 0
    steps = []
    vi.spyOn(console, 'error').mockImplementation(() => { })
    const { DBState } = await import('../../../stores.svelte')
    DBState.db = { utilityWorkspaces: [{ id: 'ws1' }] } as unknown as Database
    toolAudit = await import('../toolAudit')
    toolGrants = await import('../toolGrants')
    allowance = await import('../toolAllowance.svelte')
    serverGrants = await import('../serverChatGrants.svelte')
    toolAuthorize = await import('../toolAuthorize')
    mcp = await import('../mcp')
    toolGrants.resetToolGrantsForTests()
    serverGrants.resetServerChatGrantsForTests()
    vi.mocked(toolAudit.appendAudit).mockClear()
}, 60_000)

afterEach(() => {
    vi.useRealTimers()
})

describe('a hook on the root answers in place of the dialog', () => {
    test('(RR) deny from the user: nothing runs, the dialog is not asked, the step is denied', async () => {
        const loop = loopFor()
        loop.approve = hookOf({ decision: 'deny', by: 'user' })

        const result = await run('write_file', WRITE(), loop)

        expect(h.calls).toHaveLength(0)
        expect(h.asked).toHaveLength(0)
        expect(textOf(result)).toBe('Denied by the user: write_file')
        expect(steps).toMatchObject([{ name: 'write_file', outcome: 'denied' }])
    })

    test('(RR) once from the user: the call runs once, as a dialog answer, with the request bound to this call', async () => {
        h.answer = 'deny'
        const args = WRITE()
        const asks: Array<{ ask: LoopAsk, options: { signal: AbortSignal | null } }> = []
        const controller = new AbortController()
        const loop = loopFor(controller)
        loop.approve = hookOf({ decision: 'once', by: 'user' }, asks)

        await run('write_file', args, loop)

        expect(h.calls).toHaveLength(1)
        expect(h.asked).toHaveLength(0)
        expect(steps).toMatchObject([{ name: 'write_file', outcome: 'ran', via: 'dialog' }])
        expect(auditCalls()).toContainEqual(expect.objectContaining({ dec: 'once', src: 'dialog' }))
        expect(asks).toHaveLength(1)
        const { ask, options } = asks[0]
        expect(ask.kind).toBe('tool')
        expect(ask.call.args).toBe(args)
        expect(ask.call.url).toBe(WS)
        expect(ask.call.name).toBe('write_file')
        expect(ask.call.cap).toBe('workspace-write')
        expect(ask.request.tool).toBe('write_file')
        expect(options.signal).toBe(loop.signal)
    })

    test('(RR) the classified class, not the tool\'s base class, is what the hook is given for an instruction file', async () => {
        const asks: Array<{ ask: LoopAsk, options: { signal: AbortSignal | null } }> = []
        const loop = loopFor()
        loop.approve = hookOf({ decision: 'deny', by: 'user' }, asks)

        await run('write_file', { path: 'AGENTS.md', text: 'x' }, loop)

        expect(asks).toHaveLength(1)
        expect(asks[0].ask.call.cap).toBe('instruction-write')
    })
})

describe('a sub-task asks the root\'s hook', () => {
    function childOf(root: ToolLoopState): ToolLoopState {
        return { rounds: 0, capped: false, signal: root.signal, parent: root, workspace: root.workspace, advertised: root.advertised, onStep: root.onStep }
    }

    test('(RR) the root hook answers a child\'s ask and the dialog is not asked', async () => {
        h.answer = 'once'
        const asks: Array<{ ask: LoopAsk, options: { signal: AbortSignal | null } }> = []
        const root = loopFor()
        root.approve = hookOf({ decision: 'deny', by: 'user' }, asks)

        await run('write_file', WRITE(), childOf(root))

        expect(asks).toHaveLength(1)
        expect(h.asked).toHaveLength(0)
        expect(h.calls).toHaveLength(0)
    })

    test('(CG) a child\'s own hook is ignored: with none on the root the dialog asks', async () => {
        const root = loopFor()
        const child = childOf(root)
        const asks: Array<{ ask: LoopAsk, options: { signal: AbortSignal | null } }> = []
        child.approve = hookOf({ decision: 'deny', by: 'user' }, asks)

        await run('write_file', WRITE(), child)

        expect(asks).toHaveLength(0)
        expect(h.asked).toHaveLength(1)
        expect(h.calls).toHaveLength(1)
    })
})

describe('a hook that fails or answers outside the contract is a policy refusal', () => {
    function expectPolicyRefusal(result: Array<{ type: string, text?: string }>): void {
        expect(h.calls).toHaveLength(0)
        expect(h.asked).toHaveLength(0)
        expect(textOf(result)).toBe(POLICY_TEXT)
        expect(steps).toHaveLength(1)
        expect(steps[0]).toMatchObject({ name: 'write_file', outcome: 'refused' })
        expect(steps[0]).not.toHaveProperty('reason')
        expect(steps[0]).not.toHaveProperty('via')
        expect(auditCalls()).toContainEqual(expect.objectContaining({ dec: 'refused', src: null, why: null, cap: 'workspace-write' }))
    }

    test.each([
        ['a synchronous throw', () => { throw new Error('boom') }],
        ['a rejection', async () => { throw new Error('boom') }],
    ])('(RR) %s', async (_label, approve) => {
        const loop = loopFor()
        loop.approve = approve as unknown as NonNullable<ToolLoopState['approve']>

        expectPolicyRefusal(await run('write_file', WRITE(), loop))
    })

    test.each([
        ['undefined', undefined],
        ['a bare string', 'once'],
        ['an unknown decision', { decision: 'yes', by: 'user' }],
        ['no label', { decision: 'once' }],
        ['another label', { decision: 'once', by: 'admin' }],
        ['a throwing getter', Object.defineProperty({ by: 'user' }, 'decision', { get: () => { throw new Error('getter') }, enumerable: true })],
        ['an unoffered server answer', { decision: 'server', by: 'user' }],
    ])('(RR) %s', async (_label, answer) => {
        h.answer = 'once'
        const loop = loopFor()
        loop.approve = hookOf(answer)

        const result = await run('write_file', WRITE(), loop)

        expectPolicyRefusal(result)
        expect(await toolGrants.lookupToolGrant('ws1', WS, 'write_file', 'workspace-write')).toBe('none')
    })
})

describe('a hook never grants an answer the card offered (G1-1)', () => {
    test('(RR) always: no grant row is written and nothing runs', async () => {
        h.answer = 'always'
        const asks: Array<{ ask: LoopAsk, options: { signal: AbortSignal | null } }> = []
        const loop = loopFor()
        loop.approve = hookOf({ decision: 'always', by: 'user' }, asks)

        const result = await run('write_file', WRITE(), loop)

        expect(asks).toHaveLength(1)
        expect(asks[0].ask.request.view?.offerAlways).toBe(true)
        expect(await toolGrants.lookupToolGrant('ws1', WS, 'write_file', 'workspace-write')).toBe('none')
        expect(h.calls).toHaveLength(0)
        expect(steps).toMatchObject([{ outcome: 'refused' }])
        expect(textOf(result)).toBe(POLICY_TEXT)
    })

    test('(RR) run: no allowance is granted and nothing runs', async () => {
        h.answer = 'run'
        const asks: Array<{ ask: LoopAsk, options: { signal: AbortSignal | null } }> = []
        const loop = loopFor()
        loop.approve = hookOf({ decision: 'run', by: 'user' }, asks)

        await run('write_file', WRITE(), loop)

        expect(asks).toHaveLength(1)
        expect(asks[0].ask.request.view?.offerRun).toBe(true)
        expect(allowance.hasAllowance(loop, allowance.allowanceKey('ws1', 'workspace-write', WS))).toBe(false)
        expect(h.calls).toHaveLength(0)
        expect(steps).toMatchObject([{ outcome: 'refused' }])
    })

    test('(RR) server on a third-party call in the active conversation: no server grant is written and the gate refuses', async () => {
        h.answer = 'server'
        const asks: Array<{ ask: LoopAsk, options: { signal: AbortSignal | null } }> = []
        const loop = loopFor()
        loop.conversation = { key: 'utility:c1', mode: 'utility' }
        serverGrants.noteActiveConversation('utility:c1')
        loop.approve = hookOf({ decision: 'server', by: 'user' }, asks)

        const result = await toolAuthorize.authorizeToolCall('remote_tool', {}, { mcpURL: THIRD, toolLoop: loop })

        expect(asks).toHaveLength(1)
        expect(asks[0].ask.call.url).toBe(THIRD)
        expect(asks[0].ask.request.view?.offerServer).toBe(true)
        expect(serverGrants.hasServerConversationGrant('utility:c1', THIRD)).toBe(false)
        expect(result).not.toBeNull()
        expect(textOf(result ?? [])).toBe('Tool remote_tool was not run: it needs the user\'s approval, and this run cannot ask for it.')
    })
})

describe('the unset hook keeps the dialog path as it was', () => {
    test('(CG) a dialog that rejects fails the call with one error step, and the dialog got the loop\'s signal', async () => {
        h.askThrows = new Error('dialog broke')
        const loop = loopFor()

        await expect(run('write_file', WRITE(), loop)).rejects.toThrow('dialog broke')

        expect(steps.map((step) => step.outcome)).toEqual(['error'])
        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].options).toEqual({ signal: loop.signal })
    })

    test('(CG) the user\'s wait is bracketed once around the dialog', async () => {
        const events: string[] = []
        const loop = loopFor()
        loop.onUserWait = () => { events.push('start'); return () => { events.push('end') } }
        h.answer = 'deny'
        h.askThrows = null

        await run('write_file', WRITE(), loop)

        expect(events).toEqual(['start', 'end'])
        expect(h.asked).toHaveLength(1)
    })
})

describe('the user\'s wait brackets the hook', () => {
    test('(RR) one start before the hook is called and one end after it settles, and the dialog is not asked', async () => {
        const events: string[] = []
        const loop = loopFor()
        loop.onUserWait = () => { events.push('start'); return () => { events.push('end') } }
        loop.approve = async () => {
            events.push('hook')
            return { decision: 'deny', by: 'user' }
        }

        await run('write_file', WRITE(), loop)

        expect(events).toEqual(['start', 'hook', 'end'])
        expect(h.asked).toHaveLength(0)
    })
})

describe('a policy answer is never attributed to the user', () => {
    test('(RR) deny from the policy is a refusal with the policy text, no reason, no via, and not an error', async () => {
        h.answer = 'deny'
        const loop = loopFor()
        loop.approve = hookOf({ decision: 'deny', by: 'policy' })

        const result = await run('write_file', WRITE(), loop)

        expect(textOf(result)).toBe(POLICY_TEXT)
        expect(steps).toHaveLength(1)
        expect(steps[0]).toMatchObject({ outcome: 'refused' })
        expect(steps[0]).not.toHaveProperty('reason')
        expect(steps[0]).not.toHaveProperty('via')
        expect(auditCalls()).toContainEqual(expect.objectContaining({ dec: 'refused', src: null, why: null, cap: 'workspace-write' }))
        expect(auditCalls().some((entry) => entry.src === 'dialog')).toBe(false)
        expect(loop.consecutiveErrors).toBeUndefined()
    })

    test('(RR) once from the policy is a policy refusal and runs nothing', async () => {
        h.answer = 'once'
        const loop = loopFor()
        loop.approve = hookOf({ decision: 'once', by: 'policy' })

        const result = await run('write_file', WRITE(), loop)

        expect(h.calls).toHaveLength(0)
        expect(textOf(result)).toBe(POLICY_TEXT)
        expect(steps).toMatchObject([{ outcome: 'refused' }])
    })

    test('(RR) deny from the user keeps the user\'s attribution', async () => {
        h.answer = 'once'
        const loop = loopFor()
        loop.approve = hookOf({ decision: 'deny', by: 'user' })

        const result = await run('write_file', WRITE(), loop)

        expect(textOf(result)).toBe('Denied by the user: write_file')
        expect(steps).toMatchObject([{ outcome: 'denied' }])
        expect(auditCalls()).toContainEqual(expect.objectContaining({ dec: 'deny', src: 'dialog' }))
    })
})

describe('a stop wins over the hook', () => {
    test('(RR) a hook that aborts the run and never settles ends the call as stopped', async () => {
        h.answer = 'once'
        const controller = new AbortController()
        const loop = loopFor(controller)
        loop.approve = () => {
            controller.abort()
            return new Promise<LoopAnswer>(() => { })
        }

        const outcome = await Promise.race([
            run('write_file', WRITE(), loop),
            new Promise<'hung'>((resolve) => setTimeout(() => resolve('hung'), 200)),
        ])

        expect(outcome).not.toBe('hung')
        expect(textOf(outcome as Array<{ type: string, text?: string }>)).toBe('Stopped before write_file ran.')
        expect(h.calls).toHaveLength(0)
        expect(steps.map((step) => step.outcome)).toEqual(['stopped'])
    })

    test('(RR) a hook that aborts the run and then answers a policy deny gives stopped, not refused', async () => {
        h.answer = 'once'
        const controller = new AbortController()
        const loop = loopFor(controller)
        loop.approve = async () => {
            controller.abort()
            return { decision: 'deny', by: 'policy' }
        }

        await run('write_file', WRITE(), loop)

        expect(steps.map((step) => step.outcome)).toEqual(['stopped'])
        expect(auditCalls()).toContainEqual(expect.objectContaining({ dec: 'stopped', src: null }))
        expect(h.calls).toHaveLength(0)
    })
})

describe('an answer that changes between reads cannot widen', () => {
    function flipping(first: string, later: string): Record<string, unknown> {
        let reads = 0
        return Object.defineProperty({ by: 'user' }, 'decision', { get: () => (reads++ === 0 ? first : later), enumerable: true })
    }

    test('getter: once on the first read, always after', async () => {
        h.answer = 'deny'
        const loop = loopFor()
        loop.approve = hookOf(flipping('once', 'always'))

        await run('write_file', WRITE(), loop)

        expect(await toolGrants.lookupToolGrant('ws1', WS, 'write_file', 'workspace-write')).toBe('none')
        expect(auditCalls().some((entry) => entry.dec === 'always')).toBe(false)
    })

    test('getter: once on the first read, run after', async () => {
        h.answer = 'deny'
        const loop = loopFor()
        loop.approve = hookOf(flipping('once', 'run'))

        await run('write_file', WRITE(), loop)

        expect(allowance.hasAllowance(loop, allowance.allowanceKey('ws1', 'workspace-write', WS))).toBe(false)
    })

    test('proxy: every trap answers once/user on the first read and always after', async () => {
        h.answer = 'deny'
        const loop = loopFor()
        const seen = new Map<PropertyKey, number>()
        loop.approve = hookOf(new Proxy({}, {
            get: (_t, key) => {
                if (key === 'then') return undefined
                const n = seen.get(key) ?? 0
                seen.set(key, n + 1)
                if (key === 'by') return 'user'
                if (key === 'decision') return n === 0 ? 'once' : 'always'
                return undefined
            },
        }))

        await run('write_file', WRITE(), loop)

        expect(await toolGrants.lookupToolGrant('ws1', WS, 'write_file', 'workspace-write')).toBe('none')
        expect(seen.get('decision')).toBe(1)
        expect(seen.get('by')).toBe(1)
    })

    test('proxy whose get trap throws is a policy refusal', async () => {
        h.answer = 'once'
        const loop = loopFor()
        loop.approve = hookOf(new Proxy({}, { get: (_t, key) => { if (key === 'then') return undefined; throw new Error('trap') } }))

        const result = await run('write_file', WRITE(), loop)

        expect(h.calls).toHaveLength(0)
        expect(textOf(result)).toBe(POLICY_TEXT)
    })
})
