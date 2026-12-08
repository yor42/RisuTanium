// @vitest-environment happy-dom
/**
 * The deny-path rules of an `internal:workspace` call (#1269 T6-G): the real `authorizeToolCall` and the real
 * `WorkspaceClient` over the real workspace model on a plain in-memory database. The folder rows run the real folder
 * consent with the folder commands answered at the invoke wire.
 *
 * Labels: RR is a regression reproducer (fails on the pre-change gate or client), NR a new-rule test (fails until the
 * new export exists), CG a compatibility guard (passes before and after the change).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey, type ToolLoopState, type ToolStep, type ToolStepVia } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'
import type { ApprovalSlot } from '../approvalSlot'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
    slot: null as ApprovalSlot | null,
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push(request)
        return h.answer
    }),
}))
// The slot is replaced in the test only; the spies replace the bindings the gate imports, not the module-internal ones.
vi.mock('../approvalSlot', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../approvalSlot')>()
    return {
        ...actual,
        activeApprovalSlot: () => h.slot ?? actual.NO_APPROVAL_SLOT,
        consultApprovalSlot: vi.fn(actual.consultApprovalSlot),
        slotEligible: vi.fn(actual.slotEligible),
    }
})
// A pass-through spy on the binding the workspace client reads files through.
vi.mock('../../utility/workspace/workspaceModel.svelte', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../utility/workspace/workspaceModel.svelte')>()
    return { ...actual, readText: vi.fn(actual.readText) }
})

import { DBState } from 'src/ts/stores.svelte'
import * as authorize from '../toolAuthorize'
import { authorizeToolCall } from '../toolAuthorize'
import { WorkspaceClient } from '../workspaceclient'
import { consultApprovalSlot, createApprovalSlot, slotEligible } from '../approvalSlot'
import { readText } from '../../utility/workspace/workspaceModel.svelte'
import { capabilityFlags } from '../toolCapability'
import { flushAudit, listAudit, resetToolAuditForTests } from '../toolAudit'
import { resetToolGrantsForTests } from '../toolGrants'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { bindFolder, resetFolderConsentForTests } from '../folder/folderConsent'
import { installFolderWire, type FolderWire } from '../folder/tests/folderWire'
import { FolderWriteFake } from '../folder/tests/folderWriteFake'

const WS = 'internal:workspace'
const FOLDER = 'internal:folder'
const THIRD = 'https://srv.example/mcp'

type Config = { v: 1, denyPaths: unknown }
const textFile = (id: string, path: string, text: string) => ({ id, path, text, size: text.length, mtime: 1 })
/** A file whose text could not be read: no `text`, the model reads it as damaged. */
const damagedFile = (id: string, path: string) => ({ id, path, size: 40, mtime: 1 })

function seed(config: Config | undefined) {
    DBState.db = {
        utilityWorkspaces: [{
            id: 'ws1', name: 'A', createdAt: 1, config,
            files: [textFile('a', 'a.txt', 'needle a'), textFile('s', 'secret/k.txt', 'needle s'), damagedFile('b', 'secret/broken.txt')],
        }],
    } as unknown as Database
}

function loopFor(steps: ToolStep[] = [], tools: Array<[string, string]> = [['list_files', WS], ['search_files', WS], ['read_skill', WS]]): ToolLoopState {
    const loop = newToolLoop(null)
    loop.workspace = { id: 'ws1' }
    loop.advertised = new Set(tools.map(([name, url]) => advertisedToolKey(name, url)))
    loop.onStep = (step) => { steps.push(step) }
    return loop
}

async function clientJson(name: string, args: unknown): Promise<Record<string, unknown>> {
    const content = await new WorkspaceClient().callTool(name, args, { toolLoop: loopFor() })
    const first = content[0]
    return JSON.parse(first.type === 'text' ? first.text : '') as Record<string, unknown>
}

beforeEach(() => {
    h.store = createMemoryByteStore()
    h.asked.length = 0
    h.answer = 'once'
    h.slot = null
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    vi.mocked(readText).mockClear()
    vi.mocked(consultApprovalSlot).mockClear()
    // Back to the pass-through implementation given to vi.fn above.
    vi.mocked(slotEligible).mockReset()
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('V1 deny-all paths refuse a path-less list and search', () => {
    // An unparsable entry and more than 1024 entries both read as deny-all paths with the view state ok.
    const denyAll: Array<[string, unknown[]]> = [
        ['an unparsable entry', [5]],
        ['1025 entries', Array.from({ length: 1025 }, () => 'x')],
    ]

    test.each(denyAll)('(RR) with %s, list_files {} and search_files {query} are refused deny-list with no dialog', async (_label, entries) => {
        seed({ v: 1, denyPaths: entries })
        for (const [name, args] of [['list_files', {}], ['search_files', { query: 'needle' }]] as const) {
            const steps: ToolStep[] = []
            const result = await authorizeToolCall(name, args, { mcpURL: WS, toolLoop: loopFor(steps) })
            expect(result, name).not.toBeNull()
            expect(steps.map(step => [step.outcome, step.reason]), name).toEqual([['refused', 'deny-list']])
        }
        expect(h.asked).toHaveLength(0)
        await flushAudit()
    })

    test('(CG) with deny-all paths read_skill is not refused by the path rules', async () => {
        seed({ v: 1, denyPaths: [5] })
        const steps: ToolStep[] = []
        expect(await authorizeToolCall('read_skill', { name: 's' }, { mcpURL: WS, toolLoop: loopFor(steps) })).toBeNull()
        expect(steps.map(step => step.reason)).not.toContain('deny-list')
        await flushAudit()
    })

    test('(CG) a non-deny-all rule leaves a path-less list_files to the client filter, not the gate', async () => {
        seed({ v: 1, denyPaths: ['secret'] })
        expect(await authorizeToolCall('list_files', {}, { mcpURL: WS, toolLoop: loopFor() })).toBeNull()
        await flushAudit()
    })
})

describe('V2 the client never lists or reads a denied file', () => {
    beforeEach(() => seed({ v: 1, denyPaths: ['secret'] }))

    test('(RR) list_files {} omits the denied files, damaged ones included, and keeps the others', async () => {
        const listed = await clientJson('list_files', {}) as { files: Array<{ path: string, damaged?: boolean }> }
        const paths = listed.files.map(file => file.path)
        expect(paths).not.toContain('secret/k.txt')
        expect(paths).not.toContain('secret/broken.txt')
        expect(paths).toContain('a.txt')
    })

    test('(RR) search_files {query} never reads a denied file, returns no match or damaged name from it, and still searches the rest', async () => {
        const found = await clientJson('search_files', { query: 'needle' }) as { matches: Array<{ path: string }>, damaged?: string[] }
        expect(readText).not.toHaveBeenCalledWith('ws1', 'secret/k.txt')
        expect(readText).not.toHaveBeenCalledWith('ws1', 'secret/broken.txt')
        expect(found.matches.map(match => match.path)).not.toContain('secret/k.txt')
        expect(found.matches.map(match => match.path)).toContain('a.txt')
        expect(found.damaged ?? []).not.toContain('secret/broken.txt')
    })

    test('(CG) with no deny rules the client lists and searches every file', async () => {
        seed(undefined)
        const listed = await clientJson('list_files', {}) as { files: Array<{ path: string }> }
        expect(listed.files.map(file => file.path)).toEqual(['a.txt', 'secret/broken.txt', 'secret/k.txt'])
        const found = await clientJson('search_files', { query: 'needle' }) as { matches: Array<{ path: string }>, damaged?: string[] }
        expect(found.matches.map(match => match.path)).toEqual(['a.txt', 'secret/k.txt'])
        expect(found.damaged).toEqual(['secret/broken.txt'])
    })
})

describe('V4 the path-rule urls', () => {
    test('(CG) a third-party server read_file naming a denied path is not refused by the path rules', async () => {
        seed({ v: 1, denyPaths: ['secret'] })
        const steps: ToolStep[] = []
        await authorizeToolCall('read_file', { path: 'secret/x' }, { mcpURL: THIRD, toolLoop: loopFor(steps, [['read_file', THIRD]]) })
        expect(steps.map(step => step.reason)).not.toContain('deny-list')
        await flushAudit()
    })

    test('(CG) with deny-all paths, a third-party server read_file or list_files is still not refused by the path rules', async () => {
        seed({ v: 1, denyPaths: [5] })
        const steps: ToolStep[] = []
        const toolLoop = loopFor(steps, [['read_file', THIRD], ['list_files', THIRD]])
        await authorizeToolCall('read_file', { path: 'secret/x' }, { mcpURL: THIRD, toolLoop })
        await authorizeToolCall('list_files', {}, { mcpURL: THIRD, toolLoop })
        expect(steps.map(step => step.reason)).not.toContain('deny-list')
        await flushAudit()
    })

    test('(NR) PATH_RULE_URLS is exactly internal:workspace and internal:folder', () => {
        expect(authorize.PATH_RULE_URLS).toEqual(new Set([WS, FOLDER]))
    })
})

describe('V5 a folder call never reaches the approval slot', () => {
    const vias: ToolStepVia[] = []
    const FOLDER_WRITE = { path: 'a.txt', text: 'x' }
    const CANON = 'C:\\work\\canon-root'
    const FOLDER_TOOLS: Array<[string, string]> = [
        ['folder_write', FOLDER], ['folder_edit', FOLDER], ['folder_move', FOLDER], ['folder_delete', FOLDER], ['folder_read', FOLDER], ['write_file', WS],
    ]
    let fw: FolderWire

    function folderLoop(): ToolLoopState {
        const loop = loopFor([], FOLDER_TOOLS)
        loop.folder = { workspaceId: 'ws1', canon: CANON }
        return loop
    }
    const call = (loop: ToolLoopState, name: string, args: unknown, url: string) => authorizeToolCall(name, args, { mcpURL: url, toolLoop: loop, onVia: (via) => { vias.push(via) } })
    const slotEntries = async () => { await flushAudit(); return (await listAudit()).filter(entry => entry.src === 'slot') }

    beforeEach(async () => {
        vias.length = 0
        seed(undefined)
        resetFolderConsentForTests()
        fw = installFolderWire('windows')
        // The preview of a folder write reads the target, so every row reaches the dialog over a seeded folder.
        new FolderWriteFake(CANON).file('a.txt', 'x\n').attach(fw)
        await bindFolder('ws1', CANON)
    })

    afterEach(() => {
        fw.uninstall()
    })

    // The real folder rows, so a slot approval cannot cover any of them under either eligibility.
    const FOLDER_ROWS: Array<[string, unknown]> = [
        ['folder_write', FOLDER_WRITE],
        ['folder_edit', { path: 'a.txt', old_text: 'x', new_text: 'y' }],
        ['folder_move', { from: 'a.txt', to: 'b.txt' }],
        ['folder_delete', { path: 'a.txt' }],
        ['folder_write', { path: 'AGENTS.md', text: 'x' }],
    ]

    test.each(FOLDER_ROWS)('(CG) %s %j with an armed slot and the real eligibility asks once and consults nothing', async (name, args) => {
        const advisor = vi.fn(() => 'approve')
        h.slot = createApprovalSlot({ armed: true, advisors: [advisor] })
        expect(await call(folderLoop(), name, args, FOLDER)).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].view?.folder).toBeDefined()
        expect(advisor).not.toHaveBeenCalled()
        expect(consultApprovalSlot).not.toHaveBeenCalled()
        expect(vias).toEqual(['dialog'])
        expect(await slotEntries()).toEqual([])
    })

    test.each(FOLDER_ROWS)('(CG) %s %j with eligibility forced true and a raw slot is kept out by the url and workspace layers (kills M146)', async (name, args) => {
        vi.mocked(slotEligible).mockImplementation(() => true)
        const consult = vi.fn(() => 'approve' as const)
        h.slot = { consult }
        expect(await call(folderLoop(), name, args, FOLDER)).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].view?.folder).toBeDefined()
        expect(consult).not.toHaveBeenCalled()
        expect(consultApprovalSlot).not.toHaveBeenCalled()
        expect(vias).toEqual(['dialog'])
        expect(await slotEntries()).toEqual([])
    })

    test('(CG) a folder read goes without a dialog and without the slot, and no folder class is auto-approvable', async () => {
        vi.mocked(slotEligible).mockImplementation(() => true)
        const consult = vi.fn(() => 'approve' as const)
        h.slot = { consult }
        expect(await call(folderLoop(), 'folder_read', { path: 'a.txt' }, FOLDER)).toBeNull()
        expect(h.asked).toHaveLength(0)
        expect(consult).not.toHaveBeenCalled()
        for (const cls of ['folder-read', 'folder-write', 'folder-delete'] as const) {
            expect(capabilityFlags(cls).autoApprove, cls).toBe(false)
        }
    })

    test('(CG) (a) an armed slot with the real eligibility is not consulted and the dialog asks once', async () => {
        const advisor = vi.fn(() => 'approve')
        h.slot = createApprovalSlot({ armed: true, advisors: [advisor] })
        expect(await call(folderLoop(), 'folder_write', FOLDER_WRITE, FOLDER)).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].view?.folder).toBeDefined()
        expect(advisor).not.toHaveBeenCalled()
        expect(consultApprovalSlot).not.toHaveBeenCalled()
        expect(vias).toEqual(['dialog'])
        expect(await slotEntries()).toEqual([])
    })

    test('(CG) (b) with eligibility forced true and a raw approve-everything slot, only the url and workspace layers keep the slot out', async () => {
        vi.mocked(slotEligible).mockImplementation(() => true)
        const consult = vi.fn(() => 'approve' as const)
        h.slot = { consult }
        expect(await call(folderLoop(), 'folder_write', FOLDER_WRITE, FOLDER)).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].view?.folder).toBeDefined()
        expect(consult).not.toHaveBeenCalled()
        expect(consultApprovalSlot).not.toHaveBeenCalled()
        expect(vias).toEqual(['dialog'])
        expect(await slotEntries()).toEqual([])
    })

    test('(CG) (c) control: a workspace write on the same fixture reaches the advisor', async () => {
        const advisor = vi.fn(() => 'approve')
        h.slot = createApprovalSlot({ armed: true, advisors: [advisor] })
        expect(await call(folderLoop(), 'write_file', { path: 'notes.md', text: 'x' }, WS)).toBeNull()
        expect(advisor).toHaveBeenCalledTimes(1)
        expect(consultApprovalSlot).toHaveBeenCalledTimes(1)
        expect(h.asked).toHaveLength(0)
        expect(vias).toEqual(['auto'])
    })
})
