/**
 * Workspace hook rules through `callMCPTool` (#1270 H2a): the real `mcp.ts`, the real gate and the real workspace client
 * with stub fs and plugin clients and a stub approver that records the whole request. Every `config.hooks` is written by
 * the real H1 mutator `addHookRule` on a plain workspace record. Nothing here says anything about a native backend.
 *
 * (R) = regression reproducer: its first assertion is the base observable, so it fails by assertion before the hooks exist.
 * (G) = compatibility guard: it passes with and without the hook evaluation. Expected texts and keys are literals on
 * purpose; nothing here imports the hook engine.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { newToolLoop, advertisedToolKey, type ToolLoopState, type ToolStep } from '../../request/toolLoop'
import type { RPCToolCallContent } from '../mcplib'
import type { ToolApprovalRequest } from '../toolApproval'
import type { Database, UtilityWorkspace } from '../../../storage/database.svelte'
import type { ConfigMutationResult, HookRuleInput } from '../../utility/workspace/workspaceConfig'

const h = vi.hoisted(() => ({
    created: [] as string[],
    /** Every tool call a client received, as `url#name`. */
    calls: [] as string[],
    /** The arguments object of every `internal:fs` call, by identity. */
    fsArgs: [] as unknown[],
    /** What the stub fs client answers; it may run code while the call is in flight. */
    fsResult: ((name: string): unknown[] => [{ type: 'text', text: `fs-ran:${name}` }]) as (name: string) => unknown[],
    answer: (async () => 'once') as () => Promise<'once' | 'deny'>,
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
        return await h.answer()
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
        constructor() { h.created.push('internal:fs') }
        async checkHandshake() { return this.serverInfo }
        async getToolList() { return [] }
        async callTool(name: string, args: unknown) { h.calls.push(`internal:fs#${name}`); h.fsArgs.push(args); return h.fsResult(name) }
        destroy() {}
    },
}))
// Transparent spy: the real matcher runs, and the test reads how often it was asked.
vi.mock('../../utility/workspace/hookRules', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../utility/workspace/hookRules')>()
    return { ...actual, matchRule: vi.fn(actual.matchRule) }
})

type Obj = Record<string, unknown>
type Part = RPCToolCallContent

const WS = 'internal:workspace'
const FS = 'internal:fs'
const DENY_NOTE_FS = 'Tool fs_write_file is not allowed by a workspace rule.\nNote from the user: Ask me first.'
const DENY_NOTE_WRITE = 'Tool write_file is not allowed by a workspace rule.\nNote from the user: Ask me first.'
const CONTEXT = '[Workspace rule: L] T'

let mcp: typeof import('../mcp')
let DBState: { db: Database }
let addHookRule: (workspaceId: string, input: HookRuleInput) => ConfigMutationResult

function isObj(value: unknown): value is Obj {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function workspaces(): UtilityWorkspace[] {
    return DBState.db.utilityWorkspaces ?? []
}

function seedWorkspace(): void {
    DBState.db = { utilityWorkspaces: [{ id: 'ws-1', name: 'W', createdAt: 1, files: [] }] } as unknown as Database
}

function lastRuleId(): string {
    const config: unknown = workspaces()[0].config
    const hooks = isObj(config) ? config.hooks : undefined
    const rules = isObj(hooks) && Array.isArray(hooks.rules) ? hooks.rules : []
    const last: unknown = rules[rules.length - 1]
    if (!isObj(last) || typeof last.id !== 'string') {
        throw new Error('the stored rule has no id')
    }
    return last.id
}

/** Writes a rule with the real mutator and returns the id it stored. */
function addRule(input: HookRuleInput): string {
    expect(addHookRule('ws-1', input)).toEqual({ ok: true })
    return lastRuleId()
}

const denyTools = (tools: string[], text?: string): HookRuleInput =>
    ({ label: 'Rule', on: 'before-tool-call', do: 'deny', when: { tools }, ...(text === undefined ? {} : { text }) })

const contextRule = (when: HookRuleInput['when']): HookRuleInput =>
    ({ label: 'L', on: 'after-tool-call', do: 'context', ...(when === undefined ? {} : { when }), text: 'T' })

function deepFreeze<T>(value: T): T {
    if (typeof value === 'object' && value !== null) {
        for (const child of Object.values(value)) {
            deepFreeze(child)
        }
        Object.freeze(value)
    }
    return value
}

interface Run {
    loop: ToolLoopState
    steps: ToolStep[]
}

function runFor(advertise: Array<[string, string]>, signal?: AbortSignal): Run {
    const loop = newToolLoop(signal ?? null)
    loop.workspace = { id: 'ws-1' }
    loop.advertised = new Set(advertise.map(([name, url]) => advertisedToolKey(name, url)))
    const steps: ToolStep[] = []
    loop.onStep = (step) => { steps.push(step) }
    return { loop, steps }
}

const FS_WRITE: Array<[string, string]> = [['fs_write_file', FS]]
const FS_ARGS = { path: 'a.txt', content: 'x' }

const textOf = (content: Part[]): string => content.map((part) => part.type === 'text' ? part.text : '').join('|')

beforeEach(async () => {
    vi.resetModules()
    h.created.length = 0
    h.calls.length = 0
    h.fsArgs.length = 0
    h.approvals.length = 0
    h.answer = async () => 'once'
    h.fsResult = (name) => [{ type: 'text', text: `fs-ran:${name}` }]
    DBState = (await import('../../../stores.svelte')).DBState as unknown as { db: Database }
    seedWorkspace()
    mcp = await import('../mcp')
    addHookRule = (await import('../../utility/workspace/workspaceConfig')).addHookRule
})

afterEach(() => {
    vi.useRealTimers()
})

describe('a hook deny through callMCPTool', () => {
    test('(R) W1a a workspace tool is refused before the dialog with the note, the step says hook, the log names the rule', async () => {
        const id = addRule(denyTools(['write_file', 'fs_write_file'], 'Ask me first.'))
        const { loop, steps } = runFor([['write_file', WS]])

        const result = await mcp.callMCPTool('write_file', { path: 'a.md', text: 'x' }, { mcpURL: WS, toolLoop: loop })

        expect(h.approvals).toHaveLength(0)
        expect(textOf(result)).toBe(DENY_NOTE_WRITE)
        expect(steps.map((step) => ({ outcome: step.outcome, reason: step.reason }))).toEqual([{ outcome: 'refused', reason: 'hook' }])
        const audit = await import('../toolAudit')
        expect(audit.appendAudit).toHaveBeenCalledWith(expect.objectContaining({ dec: 'refused', src: null, why: 'hook', hook: `before-tool-call:${id}`, ws: 'ws-1' }))
    })

    test('(R) W1b an fs tool is refused before it reaches its client', async () => {
        const id = addRule(denyTools(['write_file', 'fs_write_file'], 'Ask me first.'))
        const { loop, steps } = runFor(FS_WRITE)

        const result = await mcp.callMCPTool('fs_write_file', FS_ARGS, { mcpURL: FS, toolLoop: loop })

        expect(h.calls).toEqual([])
        expect(h.approvals).toHaveLength(0)
        expect(textOf(result)).toBe(DENY_NOTE_FS)
        expect(steps.map((step) => ({ outcome: step.outcome, reason: step.reason }))).toEqual([{ outcome: 'refused', reason: 'hook' }])
        const audit = await import('../toolAudit')
        expect(audit.appendAudit).toHaveBeenCalledWith(expect.objectContaining({ why: 'hook', hook: `before-tool-call:${id}`, ws: 'ws-1' }))
    })
})

describe('after-tool context', () => {
    test('(R) W5 a context rule appends to the first text part of a result, and the client array and parts stay as they were', async () => {
        addRule(contextRule({ tools: ['fs_write_file'] }))
        const original = deepFreeze([{ type: 'text', text: 'fs-ran:fs_write_file' }])
        h.fsResult = () => original
        const { loop, steps } = runFor(FS_WRITE)

        const result = await mcp.callMCPTool('fs_write_file', FS_ARGS, { mcpURL: FS, toolLoop: loop })

        expect(textOf(result)).toBe(`fs-ran:fs_write_file\n\n${CONTEXT}`)
        expect(result).toHaveLength(1)
        expect(result).not.toBe(original)
        expect(original).toEqual([{ type: 'text', text: 'fs-ran:fs_write_file' }])
        expect(steps.map((step) => step.outcome)).toEqual(['ran'])
    })

    test('(R) W5b a result with no text part gets one text part in front of it', async () => {
        addRule(contextRule({ tools: ['fs_write_file'] }))
        const image = { type: 'image', data: 'AAAA', mimeType: 'image/png' }
        h.fsResult = () => deepFreeze([image])
        const { loop } = runFor(FS_WRITE)

        const result = await mcp.callMCPTool('fs_write_file', FS_ARGS, { mcpURL: FS, toolLoop: loop })

        expect(result).toHaveLength(2)
        expect(result[0]).toEqual({ type: 'text', text: CONTEXT })
        expect(result[1]).toEqual(image)
    })

    test('(R) W5b2 the suffix goes on the first text part, not on element 0', async () => {
        addRule(contextRule({ tools: ['fs_write_file'] }))
        const image = { type: 'image', data: 'AAAA', mimeType: 'image/png' }
        h.fsResult = () => deepFreeze([image, { type: 'text', text: 'E' }])
        const { loop } = runFor(FS_WRITE)

        const result = await mcp.callMCPTool('fs_write_file', FS_ARGS, { mcpURL: FS, toolLoop: loop })

        expect(result).toHaveLength(2)
        expect(result[1]).toEqual({ type: 'text', text: `E\n\n${CONTEXT}` })
        expect(result[0]).toEqual(image)
    })

    test('(R) W5e an error answer of the real workspace client keeps the step an error and still gets the context of an error rule', async () => {
        addRule(contextRule({ tools: ['read_file'], outcomes: ['error'] }))
        const { loop, steps } = runFor([['read_file', WS]])

        const result = await mcp.callMCPTool('read_file', { path: 'missing.md' }, { mcpURL: WS, toolLoop: loop })

        expect(textOf(result).endsWith(`\n\n${CONTEXT}`)).toBe(true)
        expect(textOf(result)).toContain('does not exist')
        expect(steps.map((step) => step.outcome)).toEqual(['error'])
    })

    test('(G) W5c a run stopped during dispatch gets no context and the step is stopped', async () => {
        addRule(contextRule({ tools: ['fs_write_file'] }))
        const controller = new AbortController()
        h.fsResult = (name) => { controller.abort(); return [{ type: 'text', text: `fs-ran:${name}` }] }
        const { loop, steps } = runFor(FS_WRITE, controller.signal)

        const result = await mcp.callMCPTool('fs_write_file', FS_ARGS, { mcpURL: FS, toolLoop: loop })

        expect(textOf(result)).not.toContain('[Workspace rule:')
        expect(steps.map((step) => step.outcome)).toEqual(['stopped'])
    })

    test('(G) W5d a call the user denied gets no context', async () => {
        addRule(contextRule({ tools: ['fs_write_file'] }))
        h.answer = async () => 'deny'
        const { loop } = runFor(FS_WRITE)

        const result = await mcp.callMCPTool('fs_write_file', FS_ARGS, { mcpURL: FS, toolLoop: loop })

        expect(textOf(result)).toBe('Denied by the user: fs_write_file')
    })

    test('(G) W5g a rule for the error outcome adds nothing to a call that ran', async () => {
        addRule(contextRule({ tools: ['fs_write_file'], outcomes: ['error'] }))
        const { loop, steps } = runFor(FS_WRITE)

        const result = await mcp.callMCPTool('fs_write_file', FS_ARGS, { mcpURL: FS, toolLoop: loop })

        expect(textOf(result)).toBe('fs-ran:fs_write_file')
        expect(steps.map((step) => step.outcome)).toEqual(['ran'])
    })
})

describe('what a workspace without a blocking or context rule keeps', () => {
    test('(G) W6 deep-frozen arguments reach the client with the same identity and the result is returned as the client gave it', async () => {
        addRule({ label: 'Off-topic', on: 'before-tool-call', do: 'deny', when: { tools: ['other_tool'] } })
        const args = deepFreeze({ path: 'a.txt', content: 'x' })
        const answer = deepFreeze([{ type: 'text', text: 'fs-ran:fs_write_file' }])
        h.fsResult = () => answer
        const { loop, steps } = runFor(FS_WRITE)

        const result = await mcp.callMCPTool('fs_write_file', args, { mcpURL: FS, toolLoop: loop })

        expect(h.fsArgs).toHaveLength(1)
        expect(h.fsArgs[0]).toBe(args)
        expect(result).toBe(answer)
        expect(steps.map((step) => step.outcome)).toEqual(['ran'])
    })

    test('(G) W7 an after-tool context rule never widens an approval: the second write asks again with the same offers as without the rule', async () => {
        async function twoWrites(withRule: boolean): Promise<{ asked: number, views: Array<ToolApprovalRequest['view']> }> {
            h.approvals.length = 0
            seedWorkspace()
            if (withRule) {
                addRule(contextRule({ tools: ['write_file'] }))
            }
            const { loop } = runFor([['write_file', WS]])
            loop.conversation = { key: 'utility:c1', mode: 'utility' }
            await mcp.callMCPTool('write_file', { path: 'a.md', text: 'x' }, { mcpURL: WS, toolLoop: loop })
            await mcp.callMCPTool('write_file', { path: 'a.md', text: 'y' }, { mcpURL: WS, toolLoop: loop })
            return { asked: h.approvals.length, views: h.approvals.map((request) => request.view) }
        }

        const control = await twoWrites(false)
        const hooked = await twoWrites(true)

        expect(control.asked).toBe(2)
        expect(hooked.asked).toBe(2)
        expect(hooked.views.map((view) => [view?.offerAlways, view?.offerRun])).toEqual(control.views.map((view) => [view?.offerAlways, view?.offerRun]))
    })
})

describe('a run with no workspace evaluates no rule', () => {
    test('(G) W9 an RP run and the Playground call ask and run as before: the matcher is never asked', async () => {
        addRule({ label: 'Everything', on: 'before-tool-call', do: 'deny' })
        addRule(contextRule(undefined))
        const rules = await import('../../utility/workspace/hookRules')
        const spy = vi.mocked(rules.matchRule)
        spy.mockClear()

        const rp = newToolLoop(null)
        const result = await mcp.callMCPTool('fs_write_file', FS_ARGS, { mcpURL: FS, toolLoop: rp })
        const played = await mcp.callMCPToolByUser(FS, 'fs_write_file', { path: 'b.txt', content: 'y' })

        expect(h.approvals).toHaveLength(1)
        expect(textOf(result)).toBe('fs-ran:fs_write_file')
        expect(textOf(played)).toBe('fs-ran:fs_write_file')
        expect(spy).not.toHaveBeenCalled()
    })
})
