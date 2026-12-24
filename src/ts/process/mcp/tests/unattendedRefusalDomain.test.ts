// @vitest-environment happy-dom
/**
 * T3b-25 the closed domain of the unattended mapping: a `refused` outcome with a reason or folder code in the table takes the
 * policy once, and every other outcome (stops, errors, wind-down, changed files, a native run limit) passes through with its
 * own text and outcome and no exception row. The table rows are pure; the pass-through rows run the real gate and
 * `callMCPTool` over the stateful write fake. New rule, no pre-fix base.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { advertisedToolKey, newToolLoop, type ToolLoopState, type ToolRefusalReason, type ToolStep, type UnattendedException, type UnattendedPolicy } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'
import type { RPCToolCallContent } from '../mcplib'
import type { FolderCode } from '../folder/folderBackend'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => {} }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn() }))
vi.mock('src/ts/util', () => ({ sleep: async () => {} }))
vi.mock('src/ts/process/modules', () => ({ getModuleMcpEntries: () => [], getModuleMcps: () => [] }))
vi.mock('../mcplib', () => ({ MCPClient: class {} }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} }, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push(request)
        return 'deny'
    }),
}))

import { DBState } from 'src/ts/stores.svelte'
import { callMCPTool } from '../mcp'
import { addFolderTierGrant, resetToolGrantsForTests } from '../toolGrants'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { resetToolAuditForTests } from '../toolAudit'
import { folderRootKey, settleFolderJournalForTests } from '../folder/folderUndo'
import { createRig, type Rig } from '../folder/tests/folderUndoRig'
import { exceptionReasonOf, noteExecutionRefusal, policyAnswer } from '../unattended'

const FOLDER = 'internal:folder'
const ALL_TOOLS = ['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete']

describe('exceptionReasonOf: the table', () => {
    const IN_DOMAIN_REASONS: Array<[ToolRefusalReason, string]> = [
        ['unadvertised', 'refused'], ['floor', 'refused'], ['deny-list', 'refused'], ['hook', 'refused'],
        ['no-folder', 'workspace-off'], ['folder-missing', 'folder-missing'],
    ]
    const OUT_OF_DOMAIN_REASONS: ToolRefusalReason[] = ['no-server', 'no-workspace', 'folder-changed', 'server-changed', 'limit']
    const IN_DOMAIN_CODES: Array<[FolderCode, string]> = [
        ['workspace-full', 'workspace-full'], ['not-consented', 'workspace-off'], ['folder-unsupported', 'workspace-off'],
        ['root-missing', 'folder-missing'], ['root-revoked', 'folder-missing'], ['identity-changed', 'folder-missing'],
        ['link', 'refused'], ['floor', 'refused'], ['invalid', 'refused'], ['no-right', 'refused'], ['once-used', 'refused'], ['sync-folder', 'refused'],
    ]
    const OUT_OF_DOMAIN_CODES: FolderCode[] = ['changed', 'claim-gone', 'overlap', 'not-saved', 'run-limit', 'store-write-failed', 'bad-handle', 'grant-expired', 'unverifiable', 'io']

    test.each(IN_DOMAIN_REASONS)('a refused call with reason %s maps to %s', (reason, expected) => {
        expect(exceptionReasonOf({ outcome: 'refused', reason })).toBe(expected)
    })

    test.each(OUT_OF_DOMAIN_REASONS)('a refused call with reason %s passes through', (reason) => {
        expect(exceptionReasonOf({ outcome: 'refused', reason })).toBeNull()
    })

    test('a reason-less refusal (a changed file, the auto-create halt) passes through', () => {
        expect(exceptionReasonOf({ outcome: 'refused' })).toBeNull()
    })

    test.each(IN_DOMAIN_CODES)('a refused call with code %s maps to %s', (code, expected) => {
        expect(exceptionReasonOf({ outcome: 'refused', code })).toBe(expected)
    })

    test.each(OUT_OF_DOMAIN_CODES)('a refused call with code %s passes through', (code) => {
        expect(exceptionReasonOf({ outcome: 'refused', code })).toBeNull()
    })

    test('a code decides before the reason: a code outside the domain passes even with a mappable reason', () => {
        expect(exceptionReasonOf({ outcome: 'refused', code: 'changed', reason: 'floor' })).toBeNull()
    })

    test('no other outcome is ever in the domain, whatever it carries', () => {
        for (const outcome of ['ran', 'denied', 'error', 'stopped'] as const) {
            expect(exceptionReasonOf({ outcome, reason: 'floor', code: 'link', unattendedReason: 'class' })).toBeNull()
        }
    })

    test('policyAnswer: deny and notify are denied, skip is refused with its own text', () => {
        expect(policyAnswer('t', 'deny')).toEqual({ content: [{ type: 'text', text: 'Not allowed in this scheduled run: t' }], outcome: 'denied' })
        expect(policyAnswer('t', 'notify').outcome).toBe('denied')
        expect(policyAnswer('t', 'skip')).toEqual({ content: [{ type: 'text', text: 'Skipped in this scheduled run: t' }], outcome: 'refused' })
    })

    test('noteExecutionRefusal reports only a refused outcome with a code in the domain, with the class re-derived from the call', () => {
        const rows: UnattendedException[] = []
        const run = { snapshot: async () => ({ ok: true as const, tools: true, files: true }), policy: 'deny' as UnattendedPolicy, onException: (row: UnattendedException) => { rows.push(row) } }
        noteExecutionRefusal(run, 'folder_read', FOLDER, { path: 'a' }, 'refused', { code: 'root-missing' })
        noteExecutionRefusal(run, 'folder_write', FOLDER, { path: 'a', text: 'x' }, 'refused', { code: 'workspace-full' })
        noteExecutionRefusal(run, 'folder_read', FOLDER, { path: 'a' }, 'error', { code: 'root-missing' })
        noteExecutionRefusal(run, 'folder_read', FOLDER, { path: 'a' }, 'refused', { code: 'run-limit' })
        noteExecutionRefusal(run, 'folder_read', FOLDER, { path: 'a' }, 'refused', undefined)
        expect(rows).toEqual([
            { tool: 'folder_read', cap: 'folder-read', outcome: 'denied', reason: 'folder-missing' },
            { tool: 'folder_write', cap: 'folder-write', outcome: 'denied', reason: 'workspace-full' },
        ])
    })

    test('a throwing onException never changes the call', () => {
        const run = { snapshot: async () => ({ ok: true as const, tools: true, files: true }), policy: 'deny' as UnattendedPolicy, onException: () => { throw new Error('sink') } }
        vi.spyOn(console, 'error').mockImplementation(() => {})
        expect(() => noteExecutionRefusal(run, 'folder_read', FOLDER, {}, 'refused', { code: 'link' })).not.toThrow()
        vi.restoreAllMocks()
    })
})

describe('pass-through through the real gate and callMCPTool', () => {
    let rig: Rig
    const rows: UnattendedException[] = []
    const steps: ToolStep[] = []

    function loopOf(signal: AbortSignal | null = null): ToolLoopState {
        const loop = newToolLoop(signal)
        loop.workspace = { id: 'ws1' }
        loop.folder = { workspaceId: 'ws1', canon: rig.canon }
        loop.advertised = new Set(ALL_TOOLS.map((name) => advertisedToolKey(name, FOLDER)))
        loop.onStep = (step) => { steps.push(step) }
        loop.unattended = { snapshot: async () => ({ ok: true, tools: true, files: true }), policy: 'deny', onException: (row) => { rows.push(row) } }
        return loop
    }

    const textOf = (content: RPCToolCallContent[]): string => content.map((part) => part.type === 'text' ? part.text : '').join('')

    beforeEach(async () => {
        rows.length = 0
        steps.length = 0
        h.asked.length = 0
        setPageStorageMode({ kind: 'store2' })
        resetToolGrantsForTests()
        resetToolAuditForTests()
        resetServerChatGrantsForTests()
        DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'A', createdAt: 1, files: [] }] } as unknown as Database
        rig = createRig(h)
        await rig.bind()
        rig.fw.calls.length = 0
        expect(await addFolderTierGrant('ws1', await folderRootKey(rig.canon))).toBe(true)
        rig.fake.file('a.txt', 'old\n')
        vi.spyOn(console, 'error').mockImplementation(() => { })
        vi.spyOn(console, 'warn').mockImplementation(() => { })
    }, 60_000)

    afterEach(async () => {
        await settleFolderJournalForTests()
        rig.dispose()
        resetPageStorageModeForTests()
        vi.restoreAllMocks()
    })

    test('a stop before the call (the run was aborted) is stopped with its own text and no row', async () => {
        const controller = new AbortController()
        const loop = loopOf(controller.signal)
        controller.abort()
        const result = await callMCPTool('folder_write', { path: 'a.txt', text: 'new\n' }, { mcpURL: FOLDER, toolLoop: loop })

        expect(textOf(result)).toBe('Stopped before folder_write ran.')
        expect(rows).toEqual([])
    })

    test('a budget stop is the loop\'s stopped outcome and takes no policy', async () => {
        const loop = loopOf()
        loop.budget = async () => 'stop'
        const result = await callMCPTool('folder_write', { path: 'a.txt', text: 'new\n' }, { mcpURL: FOLDER, toolLoop: loop })

        expect(textOf(result)).toBe('Stopped before folder_write ran.')
        expect(steps.map((step) => step.outcome)).toEqual(['stopped'])
        expect(rows).toEqual([])
        expect(rig.fake.dump().files['a.txt']?.text).toBe('old\n')
    })

    test('a dispatch stop is the loop\'s stopped outcome and takes no policy', async () => {
        const loop = loopOf()
        loop.dispatchGate = () => 'stop'
        const result = await callMCPTool('folder_write', { path: 'a.txt', text: 'new\n' }, { mcpURL: FOLDER, toolLoop: loop })

        expect(textOf(result)).toBe('Stopped before folder_write ran.')
        expect(steps.map((step) => step.outcome)).toEqual(['stopped'])
        expect(rows).toEqual([])
    })

    test('a write that ends with an unknown outcome is an error and takes no policy', async () => {
        rig.failNext('folder_write', new Error('the reply was lost'))
        const loop = loopOf()
        await callMCPTool('folder_write', { path: 'a.txt', text: 'new\n' }, { mcpURL: FOLDER, toolLoop: loop })

        expect(steps.map((step) => step.outcome)).toEqual(['error'])
        expect(rows).toEqual([])
    })

    test('the native run limit passes through: text kept, outcome refused, no row', async () => {
        rig.failNext('folder_write', 'run-limit')
        const loop = loopOf()
        const result = await callMCPTool('folder_write', { path: 'a.txt', text: 'new\n' }, { mcpURL: FOLDER, toolLoop: loop })

        expect(textOf(result)).not.toMatch(/scheduled run/)
        expect(steps.map((step) => step.outcome)).toEqual(['refused'])
        expect(rows).toEqual([])
    })

    test('a changed file passes through: refused with no reason and no row', async () => {
        rig.failNext('folder_write', 'changed')
        const loop = loopOf()
        const result = await callMCPTool('folder_write', { path: 'a.txt', text: 'new\n' }, { mcpURL: FOLDER, toolLoop: loop })

        expect(textOf(result)).not.toMatch(/scheduled run/)
        expect(steps.map((step) => step.outcome)).toEqual(['refused'])
        expect(rows).toEqual([])
    })

    test('a call in a sub-task\'s wind-down round is the loop\'s own refusal and takes no policy', async () => {
        const root = loopOf()
        const child = newToolLoop(root.signal)
        Object.assign(child, { parent: root, windDown: true, readOnly: true })
        child.advertised = new Set([advertisedToolKey('calculate', 'internal:pure')])
        child.onStep = (step) => { steps.push(step) }
        const result = await callMCPTool('calculate', { expression: '1+1' }, { mcpURL: 'internal:pure', toolLoop: child })

        expect(textOf(result)).toMatch(/tool budget for this sub-task is spent/)
        expect(steps.map((step) => step.outcome)).toEqual(['refused'])
        expect(rows).toEqual([])
    })
})
