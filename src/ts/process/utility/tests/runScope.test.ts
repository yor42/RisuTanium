// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ToolLoopFolder } from '../../request/toolLoop'

const h = vi.hoisted(() => ({
    node: vi.fn(),
    consent: null as string | null,
    available: true,
    check: 'ok' as string,
}))

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../nodeWorkspace/nodeWorkspace', () => ({ resolveNodeRunFolder: h.node }))
vi.mock('../../mcp/folder/folderConsent', () => ({ folderAvailable: () => h.available, getFolderConsent: async () => h.consent }))
vi.mock('../../mcp/folder/folderGate', () => ({ folderRootCheck: async () => h.check }))

import { assembleRunScope, resolveRunScopeFolders } from '../runScope'

const own: ToolLoopFolder = { workspaceId: 'w1', canon: 'C:\\work' }
const asst: ToolLoopFolder = { workspaceId: 'assistant:0b6f4f3e-1c1d-4f6e-9d51-3c8d2f6a7b10', canon: 'node-workspace:0b6f4f3e-1c1d-4f6e-9d51-3c8d2f6a7b10', policyWorkspaceId: null }
const live = () => new AbortController().signal

beforeEach(() => {
    h.node.mockReset()
    h.consent = null
    h.available = true
    h.check = 'ok'
})

describe('W2-T4 the run scope folders', () => {
    test('(RR) no assistant: the assistant folder is never looked up', async () => {
        const got = await resolveRunScopeFolders({ workspaceId: null, assistantId: null, files: true, signal: live() })
        expect(got).toEqual({ folder: null, folderState: null, assistantFolder: null, assistantState: null, missing: false })
        expect(h.node).not.toHaveBeenCalled()
    })

    test('(RR) a bound assistant folder is returned, judged by the run workspace', async () => {
        h.node.mockResolvedValue({ kind: 'bound', folder: asst })
        const got = await resolveRunScopeFolders({ workspaceId: 'w1', assistantId: 'a1', files: true, signal: live() })
        expect(h.node).toHaveBeenCalledWith('a1', 'w1')
        expect(got.assistantFolder).toBe(asst)
        expect(got.assistantState).toBe('bound')
    })

    test('(RR) an aborted signal skips the assistant lookup', async () => {
        const controller = new AbortController()
        controller.abort()
        const got = await resolveRunScopeFolders({ workspaceId: null, assistantId: 'a1', files: true, signal: controller.signal })
        expect(h.node).not.toHaveBeenCalled()
        expect(got.assistantState).toBeNull()
    })

    test('(RR) files off skips the assistant lookup', async () => {
        await resolveRunScopeFolders({ workspaceId: null, assistantId: 'a1', files: false, signal: live() })
        expect(h.node).not.toHaveBeenCalled()
    })

    test('(RR) a missing assistant folder alone raises the one missing flag', async () => {
        h.node.mockResolvedValue({ kind: 'missing' })
        const got = await resolveRunScopeFolders({ workspaceId: null, assistantId: 'a1', files: true, signal: live() })
        expect(got.missing).toBe(true)
        expect(got.assistantFolder).toBeNull()
    })

    test('(CG) both the workspace folder and the assistant folder bound: both are returned', async () => {
        h.consent = own.canon
        h.node.mockResolvedValue({ kind: 'bound', folder: asst })
        const got = await resolveRunScopeFolders({ workspaceId: 'w1', assistantId: 'a1', files: true, signal: live() })
        expect(got.folder).toEqual(own)
        expect(got.folderState).toBe('bound')
        expect(got.assistantFolder).toBe(asst)
        expect(got.missing).toBe(false)
    })

    test('(CG) each workspace folder kind maps as before', async () => {
        const kind = async () => (await resolveRunScopeFolders({ workspaceId: 'w1', assistantId: null, files: true, signal: live() })).folderState
        h.available = false
        expect(await kind()).toBe('unavailable')
        h.available = true
        expect(await kind()).toBe('not-bound')
        h.consent = own.canon
        h.check = 'missing'
        expect(await kind()).toBe('missing')
        h.check = 'no-folder'
        expect(await kind()).toBe('not-bound')
    })

    test('(CG) the module does not import the attended conversation', () => {
        const source = readFileSync('src/ts/process/utility/runScope.ts', 'utf8')
        expect(source).not.toMatch(/from '[^']*utilityConversation/)
    })
})

describe('W2-T26 the assembled scope input', () => {
    const base = { mode: 'utility' as const, workspaceId: null, toolFree: false, folder: null, assistantFolder: null, pureAllowed: true, checklistAllowed: true, subTasks: true, canRemind: true, appData: false, propose: false }

    test('(CG) a plugin provider builds an empty scope', () => {
        expect(assembleRunScope({ ...base, toolFree: true, assistantFolder: asst })).toEqual({ mode: 'utility', workspace: null })
    })

    test('(CG) the pure tools, reminders and delegation are offered only without a workspace', () => {
        const free = assembleRunScope(base)
        expect([free.pure, free.remind, free.delegate]).toEqual([true, true, true])
        const bound = assembleRunScope({ ...base, workspaceId: 'w1' })
        expect([bound.pure, bound.remind, bound.delegate, bound.checklist]).toEqual([false, false, false, true])
    })

    test('(RR) the loop folder is the workspace folder, else the assistant folder', () => {
        expect(assembleRunScope({ ...base, folder: own, assistantFolder: asst }).folder).toBe(own)
        expect(assembleRunScope({ ...base, assistantFolder: asst }).folder).toBe(asst)
        expect(assembleRunScope({ ...base, assistantFolder: asst }).assistantFolder).toBe(asst)
        expect(assembleRunScope(base).folder).toBeNull()
    })
})
