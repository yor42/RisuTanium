/**
 * The gate for an approved workspace script (`internal:script`): the real `authorizeToolCall`, the grants store, the allowance
 * module, the approval log and the workspace writers, over an in-memory byte store with a stub approver. A run is
 * `newToolLoop` + `advertised`, built like the Utility run owner builds it.
 *
 * (R) = regression reproducer: fails on the pre-change source through base exports and the literal client URL; (G) =
 * compatibility guard, passes before and after. A decision that lets a call run is `null` here; dispatch is covered by
 * `mcp.scriptCall.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey, type ToolLoopState, type ToolStep } from '../../request/toolLoop'
import type { RPCToolCallContent } from '../mcplib'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('src/ts/skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push(request)
        return h.answer
    }),
}))

import { DBState } from 'src/ts/stores.svelte'
import { authorizeToolCall } from '../toolAuthorize'
import { addToolGrant, resetToolGrantsForTests, WORKSPACE_TOOL_GRANTS_KEY } from '../toolGrants'
import { allowanceClasses, allowanceKey, hasAllowance } from '../toolAllowance.svelte'
import { flushAudit, listAudit, resetToolAuditForTests, type AuditEntry } from '../toolAudit'
import { addDenyEntry, addHookRule } from '../../utility/workspace/workspaceConfig'

const SCRIPT = 'internal:script'
const WS = 'internal:workspace'
const NOT_AVAILABLE = (name: string) => `Tool ${name} is not available.`
const NOT_ALLOWED = (name: string) => `Tool ${name} is not allowed in this workspace.`

let store: MemoryByteStore
let runs: ToolLoopState[] = []
let steps: ToolStep[] = []

/** A run bound to `ws` (or to none) that advertises `add_two` of the script client. */
function startRun(ws: string | null = 'ws1', advertised = true): ToolLoopState {
    const loop = newToolLoop(null)
    if (ws !== null) {
        loop.workspace = { id: ws }
    }
    loop.advertised = advertised
        ? new Set([advertisedToolKey('add_two', SCRIPT), advertisedToolKey('write_file', WS)])
        : undefined
    loop.onStep = (step) => { steps.push(step) }
    runs.push(loop)
    return loop
}

const call = (loop: ToolLoopState, name: string, args: unknown, url: string = SCRIPT) =>
    authorizeToolCall(name, args, { mcpURL: url, toolLoop: loop })

const textOf = (content: RPCToolCallContent[] | null): string | null =>
    content === null ? null : content.map((part) => part.type === 'text' ? part.text : '').join('|')

async function logged(): Promise<AuditEntry[]> {
    await flushAudit()
    return (await listAudit()).reverse()
}

beforeEach(() => {
    vi.useRealTimers()
    store = createMemoryByteStore()
    h.store = store
    h.asked.length = 0
    h.answer = 'once'
    steps = []
    runs = []
    resetToolGrantsForTests()
    resetToolAuditForTests()
    DBState.db = {
        utilityWorkspaces: [
            { id: 'ws1', name: 'One', createdAt: 1, files: [] },
            { id: 'ws2', name: 'Two', createdAt: 1, files: [] },
        ],
    } as unknown as Database
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(async () => {
    await flushAudit()
    vi.restoreAllMocks()
})

describe('a script call without a run that listed it', () => {
    test('(R) no advertised set: refused as unadvertised, before any dialog', async () => {
        const loop = startRun('ws1', false)

        expect(textOf(await call(loop, 'add_two', { a: 1 }))).toBe(NOT_AVAILABLE('add_two'))

        expect(h.asked).toEqual([])
        expect(steps.map((step) => step.reason)).toEqual(['unadvertised'])
    })

    test('(R) an advertised set but no run workspace: refused as no-workspace, before any dialog', async () => {
        const loop = startRun(null)

        expect(textOf(await call(loop, 'add_two', { a: 1 }))).toBe(NOT_AVAILABLE('add_two'))

        expect(h.asked).toEqual([])
        expect(steps.map((step) => step.reason)).toEqual(['no-workspace'])
    })

    test('(R) a bound workspace whose config cannot be read, with no advertised set: unadvertised, not the deny list', async () => {
        const workspaces = DBState.db.utilityWorkspaces as unknown as Array<{ config?: unknown }>
        workspaces[0].config = 5
        const loop = startRun('ws1', false)

        expect(textOf(await call(loop, 'add_two', {}))).toBe(NOT_AVAILABLE('add_two'))

        expect(h.asked).toEqual([])
        expect(steps.map((step) => step.reason)).toEqual(['unadvertised'])
    })

    test('(G) a name outside the advertised set is refused as unadvertised', async () => {
        const loop = startRun()

        expect(textOf(await call(loop, 'other', {}))).toBe(NOT_AVAILABLE('other'))

        expect(h.asked).toEqual([])
    })
})

describe('every script call asks', () => {
    test('(G) two calls give two plain dialogs; always, run and server answers deny and create no grant, allowance or later cover', async () => {
        const loop = startRun()

        expect(await call(loop, 'add_two', { a: 1 })).toBeNull()
        expect(await call(loop, 'add_two', { a: 2 })).toBeNull()
        expect(h.asked).toHaveLength(2)
        for (const request of h.asked) {
            expect(request.view).toBeUndefined()
        }

        for (const answer of ['always', 'run', 'server'] as const) {
            h.answer = answer
            expect(textOf(await call(loop, 'add_two', {}))).toBe('Denied by the user: add_two')
        }
        expect(h.asked).toHaveLength(5)
        expect(store.files.get(WORKSPACE_TOOL_GRANTS_KEY)).toBeUndefined()
        expect(hasAllowance(loop, allowanceKey('ws1', 'code-run', SCRIPT))).toBe(false)
        expect(allowanceClasses(loop)).toEqual([])

        h.answer = 'once'
        expect(await call(loop, 'add_two', {})).toBeNull()
        expect(h.asked).toHaveLength(6)
    })

    test('(G) an always grant cannot be stored for the script client', async () => {
        expect(await addToolGrant('ws1', SCRIPT, 'add_two')).toBe(false)

        expect(store.files.get(WORKSPACE_TOOL_GRANTS_KEY)).toBeUndefined()
    })
})

describe('the workspace rules apply to a script call', () => {
    test('(R) a deny entry for the class code-run refuses the call before any dialog', async () => {
        expect(addDenyEntry('ws1', 'tools', 'code-run').ok).toBe(true)
        const loop = startRun()

        expect(textOf(await call(loop, 'add_two', {}))).toBe(NOT_ALLOWED('add_two'))

        expect(h.asked).toEqual([])
        expect(steps.map((step) => step.reason)).toEqual(['deny-list'])
    })

    test('(R) a hook rule on the class code-run denies the call before any dialog', async () => {
        expect(addHookRule('ws1', { label: 'No code', on: 'before-tool-call', do: 'deny', when: { classes: ['code-run'] } }).ok).toBe(true)
        const loop = startRun()

        expect(textOf(await call(loop, 'add_two', {}))).toBe('Tool add_two is not allowed by a workspace rule.')

        expect(h.asked).toEqual([])
        expect(steps.map((step) => step.reason)).toEqual(['hook'])
    })

    test('(G) a deny entry for the tool name refuses the call before any dialog', async () => {
        expect(addDenyEntry('ws1', 'tools', 'add_two').ok).toBe(true)
        const loop = startRun()

        expect(textOf(await call(loop, 'add_two', {}))).toBe(NOT_ALLOWED('add_two'))

        expect(h.asked).toEqual([])
    })
})

describe('the audit entry of a script call', () => {
    test('(R) a once-answered call is logged with the script client and the code-run class, and the key set of a workspace entry', async () => {
        const loop = startRun()
        expect(await call(loop, 'add_two', { a: 'SECRET-ARG' })).toBeNull()
        expect(await call(loop, 'write_file', { path: 'a.md', text: 'x' }, WS)).toBeNull()

        const [script, workspace] = await logged()

        expect(script).toMatchObject({ srv: SCRIPT, cap: 'code-run', tool: 'add_two', ws: null, tgt: null, n: null, dec: 'once' })
        expect(Object.keys(script).sort()).toEqual(Object.keys(workspace).sort())
        expect(JSON.stringify(script)).not.toContain('SECRET-ARG')
    })
})
