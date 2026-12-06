/**
 * The "allow for this reply" store (#1265 S3, MC-7192) and the step `via` hand-off. The store is per run by construction:
 * keyed by the run's own state object and the workspace and class, valid only at the epoch it was granted in. The `via` of
 * an approved call reaches the `ran` step that `callMCPTool` reports after dispatch and never another outcome's step.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { newToolLoop, type ToolStep, type ToolStepVia } from '../../request/toolLoop'
import {
    allowanceClasses, allowanceKey, bumpAllowanceEpoch, endAllowance, grantAllowance, hasAllowance,
} from '../toolAllowance.svelte'

const h = vi.hoisted(() => ({
    via: undefined as undefined | 'dialog' | 'grant' | 'run' | 'server' | 'auto',
    clientText: 'fs-ran',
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
vi.mock('../toolAuthorize', () => ({
    authorizeToolCall: async (_name: string, _args: unknown, info: { onVia?: (via: ToolStepVia) => void }) => {
        if (h.via !== undefined) {
            info.onVia?.(h.via)
        }
        return null
    },
}))
vi.mock('../toolAudit', () => ({ appendAuditAwaited: vi.fn(async () => true) }))
vi.mock('../filesystemclient', () => ({
    FileSystemClient: class {
        url = 'internal:fs'
        serverInfo = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fs', version: '1' } }
        async checkHandshake() { return this.serverInfo }
        async getToolList() { return [] }
        async callTool() { return [{ type: 'text', text: h.clientText }] }
        destroy() {}
    },
}))

describe('the allowance store', () => {
    const KEY = allowanceKey('ws1', 'workspace-write')

    test('it is keyed by the run state: another state, another workspace and another class are not covered', () => {
        const a = newToolLoop(null)
        const b = newToolLoop(null)
        grantAllowance(a, KEY)

        expect(hasAllowance(a, KEY)).toBe(true)
        expect(hasAllowance(b, KEY)).toBe(false)
        expect(hasAllowance(a, allowanceKey('ws2', 'workspace-write'))).toBe(false)
        expect(hasAllowance(a, allowanceKey('ws1', 'workspace-delete'))).toBe(false)
    })

    test('ending a state drops every key of that state only', () => {
        const a = newToolLoop(null)
        const b = newToolLoop(null)
        grantAllowance(a, KEY)
        grantAllowance(a, allowanceKey('ws1', 'workspace-delete'))
        grantAllowance(b, KEY)

        endAllowance(a)

        expect(allowanceClasses(a)).toEqual([])
        expect(allowanceClasses(b)).toEqual(['workspace-write'])
    })

    test('the chip read lists the valid classes in a stable order and ignores a stale epoch', () => {
        const a = newToolLoop(null)
        grantAllowance(a, allowanceKey('ws1', 'workspace-write'))
        grantAllowance(a, allowanceKey('ws1', 'workspace-delete'))
        expect(allowanceClasses(a)).toEqual(['workspace-delete', 'workspace-write'])
        expect(allowanceClasses(null)).toEqual([])

        bumpAllowanceEpoch()

        expect(allowanceClasses(a)).toEqual([])
    })
})

describe('the step via (callMCPTool)', () => {
    let mcp: typeof import('../mcp')

    beforeEach(async () => {
        vi.resetModules()
        h.via = undefined
        h.clientText = 'fs-ran'
        mcp = await import('../mcp')
    }, 60_000)

    function loopWithSteps() {
        const steps: ToolStep[] = []
        const toolLoop = newToolLoop(null)
        toolLoop.onStep = (step) => { steps.push(step) }
        return { steps, toolLoop }
    }

    test.each(['dialog', 'grant', 'run', 'server'] as const)('a ran step carries via %s', async (via) => {
        h.via = via
        const { steps, toolLoop } = loopWithSteps()

        await mcp.callMCPTool('fs_read_file', { path: 'a.txt' }, { mcpURL: 'internal:fs', toolLoop })

        expect(steps).toEqual([{ name: 'fs_read_file', summary: 'a.txt', redacted: '', outcome: 'ran', via }])
    })

    test('a call that needed no approval has no via', async () => {
        const { steps, toolLoop } = loopWithSteps()

        await mcp.callMCPTool('fs_read_file', { path: 'a.txt' }, { mcpURL: 'internal:fs', toolLoop })

        expect(steps).toEqual([{ name: 'fs_read_file', summary: 'a.txt', redacted: '', outcome: 'ran' }])
    })

    test('a call reported as slot-approved with no snapshot to hold it to is refused and never reaches the client', async () => {
        h.via = 'auto'
        const { steps, toolLoop } = loopWithSteps()

        const result = await mcp.callMCPTool('fs_read_file', { path: 'a.txt' }, { mcpURL: 'internal:fs', toolLoop })

        expect(steps).toEqual([{ name: 'fs_read_file', summary: 'a.txt', redacted: '', outcome: 'refused' }])
        expect(JSON.stringify(result)).not.toContain('fs-ran')
    })

    test('an error dispatch and a stopped dispatch carry no via', async () => {
        h.via = 'run'
        h.clientText = 'Error: nope'
        const failed = loopWithSteps()
        await mcp.callMCPTool('fs_read_file', { path: 'a.txt' }, { mcpURL: 'internal:fs', toolLoop: failed.toolLoop })
        expect(failed.steps).toEqual([{ name: 'fs_read_file', summary: 'a.txt', redacted: '', outcome: 'error' }])

        h.clientText = 'fs-ran'
        const controller = new AbortController()
        const stopped = { steps: [] as ToolStep[], toolLoop: newToolLoop(controller.signal) }
        stopped.toolLoop.onStep = (step) => { stopped.steps.push(step) }
        controller.abort()
        await mcp.callMCPTool('fs_read_file', { path: 'a.txt' }, { mcpURL: 'internal:fs', toolLoop: stopped.toolLoop })
        expect(stopped.steps.map(step => step.outcome)).toEqual(['stopped'])
        expect(stopped.steps[0]).not.toHaveProperty('via')
    })
})
