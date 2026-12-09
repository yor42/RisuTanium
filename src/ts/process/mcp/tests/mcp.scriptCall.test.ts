// @vitest-environment node
/**
 * The `internal:script` branch of the dispatcher (`callMCPTool` in the real `mcp.ts`): a call reaches the script host only
 * through the gate and the run's workspace, reads the approvals file afresh for every call, uses one module-level host, and
 * reports the step by the host's outcome, never by the script's own text.
 *
 * Real: `mcp.ts`, the authorization gate, `scriptTool`, the script reader, the approvals file, the workspace writers.
 * MOCKED: the script host (a recording host), the approval dialog (answers once), platform, storage (in memory) and alerts.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { newToolLoop, advertisedToolKey, type ToolLoopState, type ToolStep } from '../../request/toolLoop'
import type { ScriptHost, ScriptRunRequest, ScriptRunResult } from '../script/scriptHost'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    runs: [] as Array<{ req: ScriptRunRequest, signal: AbortSignal | undefined }>,
    created: 0,
    result: { kind: 'ok', text: 'three', cut: false } as ScriptRunResult,
    onRun: null as null | (() => void),
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../storage/database.svelte', () => ({ getDatabase: () => ({}) }))
vi.mock('../../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} }, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('../../../alert', () => ({ alertError: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertConfirm: vi.fn(async () => true) }))
vi.mock('../../../util', () => ({ sleep: async () => {} }))
vi.mock('../../../globalApi.svelte', () => ({ fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn() }))
vi.mock('../../modules', () => ({ getModuleMcpEntries: () => [], getModuleMcps: () => [] }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async () => 'once'),
}))
vi.mock('../script/scriptHost', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../script/scriptHost')>()
    return {
        ...actual,
        createScriptHost: (): ScriptHost => {
            h.created++
            return {
                run: async (req, signal) => {
                    h.runs.push({ req, signal })
                    h.onRun?.()
                    return h.result
                },
            }
        },
    }
})

const SCRIPT = 'internal:script'
const WS = 'w'
const DRAFT = {
    name: 'add_two',
    description: 'Adds two numbers.',
    input: { type: 'object' as const, properties: { a: { type: 'integer' as const }, b: { type: 'integer' as const } }, required: ['a', 'b'] },
    source: 'local args = ...\nreturn tostring(args.a + args.b)',
}

let mcp: typeof import('../mcp')
let approvals: typeof import('../scriptApprovals')
let store: MemoryByteStore
let toolLoop: ToolLoopState
let controller: AbortController
let steps: ToolStep[]

const textOf = (content: Array<{ type: string, text?: string }>) => content.map((part) => part.text ?? '').join('|')
const approvalReads = (): number => store.reads.filter((key) => key === approvals.SCRIPT_APPROVALS_KEY).length

/** Adds the script with the real writer and approves it at the hash of the stored entry, read back by the real reader. */
async function addApproved(draft = DRAFT): Promise<{ id: string }> {
    const stores = await import('../../../stores.svelte')
    const config = await import('../../utility/workspace/workspaceConfig')
    const records = await import('../../utility/workspace/scriptRecords')
    expect(config.addScript(WS, draft, 1).ok).toBe(true)
    const workspace = (stores.DBState.db as unknown as { utilityWorkspaces: Array<{ config?: unknown }> }).utilityWorkspaces[0]
    const read = records.readScripts(workspace.config).entries.find((entry) => entry.script?.name === draft.name)
    const script = read?.script
    expect(script).toBeDefined()
    expect(await approvals.approveScript(WS, script!.id, await records.scriptHash(script!), 1)).toEqual({ ok: true })
    return { id: script!.id }
}

const callScript = (args: unknown = { a: 1, b: 2 }) => mcp.callMCPTool('add_two', args, { mcpURL: SCRIPT, toolLoop })

beforeEach(async () => {
    vi.resetModules()
    store = createMemoryByteStore()
    h.store = store
    h.runs.length = 0
    h.created = 0
    h.result = { kind: 'ok', text: 'three', cut: false }
    h.onRun = null
    mcp = await import('../mcp')
    approvals = await import('../scriptApprovals')
    approvals.resetScriptApprovalsForTests()
    const stores = await import('../../../stores.svelte')
    ;(stores.DBState as unknown as { db: unknown }).db = { utilityWorkspaces: [{ id: WS, name: 'WS', createdAt: 1, files: [] }] }
    controller = new AbortController()
    toolLoop = newToolLoop(controller.signal)
    toolLoop.workspace = { id: WS }
    toolLoop.advertised = new Set([advertisedToolKey('add_two', SCRIPT)])
    steps = []
    toolLoop.onStep = (step) => { steps.push(step) }
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
}, 60_000)

afterEach(() => {
    vi.restoreAllMocks()
})

describe('a call to an approved script', () => {
    test('runs the stored entry once on one host, with a copy of the arguments, and reports it as ran', async () => {
        const { id } = await addApproved()
        const args = { a: 1, b: 2 }

        const answer = await callScript(args)

        expect(textOf(answer)).toBe('three')
        expect(h.runs).toHaveLength(1)
        expect(h.runs[0].req.source).toBe(DRAFT.source)
        expect(h.runs[0].req.args).toEqual({ a: 1, b: 2 })
        expect(h.runs[0].req.args).not.toBe(args)
        expect(h.runs[0].req.schema).toEqual(DRAFT.input)
        const { SCRIPT_CAPS } = await import('../script/scriptHost')
        expect(h.runs[0].req.caps).toEqual(SCRIPT_CAPS)
        expect(steps.map((step) => step.outcome)).toEqual(['ran'])
        expect(id).toHaveLength(8)
    })

    test('two calls read the approvals file once each and share one host', async () => {
        await addApproved()
        const before = approvalReads()

        await callScript()
        const afterFirst = approvalReads()
        await callScript({ a: 5, b: 6 })

        expect(afterFirst - before).toBe(1)
        expect(approvalReads() - afterFirst).toBe(1)
        expect(h.runs).toHaveLength(2)
        expect(h.created).toBe(1)
    })

    test('a revoke between two calls is honoured by the second: refused, not run, reported as refused', async () => {
        const { id } = await addApproved()
        expect(textOf(await callScript())).toBe('three')

        expect(await approvals.revokeScriptApproval(WS, id)).toEqual({ ok: true })
        const answer = await callScript()

        expect(textOf(answer)).toBe('add_two was not run: this script is not approved on this device. Do not retry it.')
        expect(h.runs).toHaveLength(1)
        expect(steps.map((step) => step.outcome)).toEqual(['ran', 'refused'])
    })

    test('a call with no run (the Playground) finds nothing: no host, no dialog', async () => {
        await addApproved()
        const { askToolApproval } = await import('../toolApproval')
        const asked = vi.mocked(askToolApproval).mock.calls.length

        const answer = await mcp.callMCPToolByUser(SCRIPT, 'add_two', { a: 1, b: 2 })

        expect(textOf(answer)).toBe('Tool add_two not found on any MCP')
        expect(h.runs).toHaveLength(0)
        expect(h.created).toBe(0)
        expect(vi.mocked(askToolApproval).mock.calls.length).toBe(asked)
    })

    test('a stop during the run is reported as stopped', async () => {
        await addApproved()
        h.onRun = () => { controller.abort() }
        h.result = { kind: 'refused', reason: 'stopped' }

        const answer = await callScript()

        expect(textOf(answer)).toBe('Stopped before add_two ran.')
        expect(steps.map((step) => step.outcome)).toEqual(['stopped'])
    })

    test.each([
        ['time-cap', undefined, 'Error calling add_two: the script ran longer than 10 seconds and was stopped.'],
        ['memory-cap', undefined, 'Error calling add_two: the script ran out of memory.'],
        ['lua-error', 'boom', 'Error calling add_two: the script failed: boom'],
        ['bad-result', 'a table', 'Error calling add_two: the script returned a table instead of text or a number.'],
        ['unavailable', undefined, 'Error calling add_two: the script could not start.'],
    ] as const)('a host refusal %s is reported as an error with a fixed text', async (reason, detail, text) => {
        await addApproved()
        h.result = detail === undefined ? { kind: 'refused', reason } : { kind: 'refused', reason, detail }

        const answer = await callScript()

        expect(textOf(answer)).toBe(text)
        expect(steps.map((step) => step.outcome)).toEqual(['error'])
    })

    test('arguments that do not match the script are reported as an error and nothing runs', async () => {
        await addApproved()

        const answer = await callScript({ a: '1', b: 2 })

        expect(textOf(answer)).toMatch(/^Error calling add_two: the arguments do not match the script's parameters \(.+\)\.$/)
        expect(steps.map((step) => step.outcome)).toEqual(['error'])
        expect(h.runs).toHaveLength(0)
    })

    test.each(['Stopped before add_two ran.', 'Error: x', '{"error":"x"}', 'Tool add_two not found on any MCP'])(
        'a script result that reads like a failure (%s) is still reported as ran', async (text) => {
            await addApproved()
            h.result = { kind: 'ok', text, cut: false }

            const answer = await callScript()

            expect(textOf(answer)).toBe(text)
            expect(steps.map((step) => step.outcome)).toEqual(['ran'])
        })
})
