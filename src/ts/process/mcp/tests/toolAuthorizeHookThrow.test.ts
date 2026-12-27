/**
 * A rule evaluation that throws (#1270 H2a, MC-8526): `matchRule` is replaced by a function that throws, run alone in this
 * file so no other test sees the replacement. The real `mcp.ts`, the real gate and the real workspace client run with stub
 * fs clients and a stub approver; every `config.hooks` is written by the real H1 mutator `addHookRule`.
 *
 * (R) = regression reproducer: its first assertion is the base observable, so it fails by assertion before the hooks exist.
 * (N) = a row about the new path only; it passes with and without the change and claims nothing about the base.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { newToolLoop, advertisedToolKey, type ToolLoopState, type ToolStep } from '../../request/toolLoop'
import type { RPCToolCallContent } from '../mcplib'
import type { ToolApprovalRequest } from '../toolApproval'
import type { Database, UtilityWorkspace } from '../../../storage/database.svelte'
import type { ConfigMutationResult, HookRuleInput } from '../../utility/workspace/workspaceConfig'

const h = vi.hoisted(() => ({
    calls: [] as string[],
    approvals: [] as ToolApprovalRequest[],
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('@tauri-apps/plugin-shell', () => ({ Command: { create: () => { throw new Error('no program may start in this file') } } }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../platform', () => ({ isTauri: true, isNodeServer: false }))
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
vi.mock('../../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../alert', () => ({ alertError: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn() }))
vi.mock('../../modules', () => ({ getModuleMcpEntries: () => [], getModuleMcps: () => [] }))
vi.mock('../../../util', () => ({ sleep: async () => {} }))
vi.mock('../mcplib', () => ({ MCPClient: class {} }))
vi.mock('../stdioApproval', () => ({ admitStdio: vi.fn(async () => false) }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest) => {
        h.approvals.push(request)
        return 'once'
    }),
}))
// An empty store: no saved auto-approve choice, so the real choice code answers Ask. The real store would load globalApi, which needs Tauri here.
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => ({ capabilities: { conditionalWrites: false }, read: async () => ({ bytes: null, version: null }) }) }))
vi.mock('../toolAudit', () => ({
    appendAudit: vi.fn(),
    appendAuditAwaited: vi.fn(async () => true),
    appendAuditOnce: vi.fn(),
}))
vi.mock('../toolGrants', () => ({
    hasToolGrant: vi.fn(async () => false),
    lookupToolGrant: vi.fn(async () => 'none'),
    addToolGrant: vi.fn(async () => true),
    toolGrantsOffered: () => true,
}))
vi.mock('../filesystemclient', () => ({
    FileSystemClient: class {
        url = 'internal:fs'
        serverInfo = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fs', version: '1' } }
        async checkHandshake() { return this.serverInfo }
        async getToolList() { return [] }
        async callTool(name: string) { h.calls.push(`internal:fs#${name}`); return [{ type: 'text', text: `fs-ran:${name}` }] }
        destroy() {}
    },
}))
vi.mock('../../utility/workspace/hookRules', async (importOriginal) => ({
    ...await importOriginal<typeof import('../../utility/workspace/hookRules')>(),
    matchRule: () => { throw new Error('x') },
}))

type Obj = Record<string, unknown>

const WS = 'internal:workspace'
const FS = 'internal:fs'
const LOCKED = (name: string) => `Tool ${name} is not allowed: this workspace's rules can't be read.`

let mcp: typeof import('../mcp')
let DBState: { db: Database }
let addHookRule: (workspaceId: string, input: HookRuleInput) => ConfigMutationResult

function isObj(value: unknown): value is Obj {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function workspaces(): UtilityWorkspace[] {
    return DBState.db.utilityWorkspaces ?? []
}

function addRule(input: HookRuleInput): void {
    expect(addHookRule('ws-1', input)).toEqual({ ok: true })
    const config: unknown = workspaces()[0].config
    expect(isObj(config) && isObj(config.hooks)).toBe(true)
}

function runFor(advertise: Array<[string, string]>): { loop: ToolLoopState, steps: ToolStep[] } {
    const loop = newToolLoop(null)
    loop.workspace = { id: 'ws-1' }
    loop.advertised = new Set(advertise.map(([name, url]) => advertisedToolKey(name, url)))
    const steps: ToolStep[] = []
    loop.onStep = (step) => { steps.push(step) }
    return { loop, steps }
}

const textOf = (content: RPCToolCallContent[]): string => content.map((part) => part.type === 'text' ? part.text : '').join('|')

beforeEach(async () => {
    vi.resetModules()
    h.calls.length = 0
    h.approvals.length = 0
    DBState = (await import('../../../stores.svelte')).DBState as unknown as { db: Database }
    DBState.db = { utilityWorkspaces: [{ id: 'ws-1', name: 'W', createdAt: 1, files: [] }] } as unknown as Database
    mcp = await import('../mcp')
    addHookRule = (await import('../../utility/workspace/workspaceConfig')).addHookRule
})

describe('a rule evaluation that throws', () => {
    test('(R) W4b a gate that cannot evaluate a deny rule refuses the call, with no rule note, before the dialog', async () => {
        addRule({ label: 'Rule', on: 'before-tool-call', do: 'deny', when: { tools: ['delete_file'] }, text: 'Delete note.' })
        const { loop, steps } = runFor([['write_file', WS]])

        const result = await mcp.callMCPTool('write_file', { path: 'a.md', text: 'x' }, { mcpURL: WS, toolLoop: loop })

        expect(h.approvals).toHaveLength(0)
        expect(textOf(result)).toBe(LOCKED('write_file'))
        expect(textOf(result)).not.toContain('Delete note.')
        expect(steps.map((step) => ({ outcome: step.outcome, reason: step.reason }))).toEqual([{ outcome: 'refused', reason: 'hook' }])
        const audit = await import('../toolAudit')
        expect(audit.appendAudit).toHaveBeenCalledWith(expect.objectContaining({ dec: 'refused', why: 'hook', hook: 'before-tool-call:error', ws: 'ws-1' }))
    })

    test('(N) W4c a context evaluation that throws adds nothing: the client result comes back as it is and the step ran', async () => {
        addRule({ label: 'L', on: 'after-tool-call', do: 'context', when: { tools: ['fs_write_file'] }, text: 'T' })
        const { loop, steps } = runFor([['fs_write_file', FS]])

        const result = await mcp.callMCPTool('fs_write_file', { path: 'a.txt', content: 'x' }, { mcpURL: FS, toolLoop: loop })

        expect(result).toEqual([{ type: 'text', text: 'fs-ran:fs_write_file' }])
        expect(textOf(result)).not.toContain('[Workspace rule:')
        expect(h.calls).toEqual(['internal:fs#fs_write_file'])
        expect(steps.map((step) => step.outcome)).toEqual(['ran'])
    })
})
