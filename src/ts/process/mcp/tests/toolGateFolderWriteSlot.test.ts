// @vitest-environment happy-dom
/**
 * The approval slot never sees a folder write (#1269 T6-4 Part A): an armed slot with an advisor is replaced at the gate only,
 * and write, edit, move and delete, and the `changed`, floor and stop outcomes, reach neither the advisor nor
 * `consultApprovalSlot`. Every one asks the dialog and is recorded with the dialog as source; a delete offers no always and no run.
 *
 * (CG) = the slot never reaches a folder write: on the base the write tools are unadvertised and refused earlier.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { advertisedToolKey, newToolLoop, type ToolLoopState, type ToolStepVia } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'
import type { ApprovalSlot } from '../approvalSlot'
import type { RPCToolCallContent } from '../mcplib'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
    slot: null as ApprovalSlot | null,
    onAsk: null as (() => void) | null,
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push(request)
        h.onAsk?.()
        return h.answer
    }),
}))
vi.mock('../approvalSlot', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../approvalSlot')>()
    return {
        ...actual,
        activeApprovalSlot: () => h.slot ?? actual.NO_APPROVAL_SLOT,
        consultApprovalSlot: vi.fn(actual.consultApprovalSlot),
    }
})

import { DBState } from 'src/ts/stores.svelte'
import { authorizeToolCall } from '../toolAuthorize'
import { consultApprovalSlot, createApprovalSlot } from '../approvalSlot'
import { flushAudit, listAudit, resetToolAuditForTests } from '../toolAudit'
import { resetToolGrantsForTests } from '../toolGrants'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { FolderClient } from '../folderclient'
import { settleFolderJournalForTests } from '../folder/folderUndo'
import { createRig, type Rig } from '../folder/tests/folderUndoRig'

const FOLDER = 'internal:folder'
const ALL_TOOLS = ['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete']
const CALLS: [string, Record<string, unknown>][] = [
    ['folder_write', { path: 'a.txt', text: 'new\n' }],
    ['folder_edit', { path: 'a.txt', old_text: 'old', new_text: 'new' }],
    ['folder_move', { from: 'a.txt', to: 'b.txt' }],
    ['folder_delete', { path: 'a.txt' }],
]

let rig: Rig
let advisor = vi.fn(() => 'approve')

function loopFor(signal: AbortSignal | null = null): ToolLoopState {
    const loop = newToolLoop(signal)
    loop.workspace = { id: 'ws1' }
    loop.folder = { workspaceId: 'ws1', canon: rig.canon }
    loop.advertised = new Set(ALL_TOOLS.map((name) => advertisedToolKey(name, FOLDER)))
    return loop
}

async function run(name: string, args: unknown, loop: ToolLoopState, vias: (ToolStepVia | undefined)[] = []): Promise<RPCToolCallContent[]> {
    const refusal = await authorizeToolCall(name, args, { mcpURL: FOLDER, toolLoop: loop, onVia: (via) => { vias.push(via) } })
    return refusal ?? await new FolderClient().callTool(name, args, { toolLoop: loop })
}

function expectSlotUntouched(): void {
    expect(advisor).not.toHaveBeenCalled()
    expect(consultApprovalSlot).not.toHaveBeenCalled()
}

beforeEach(async () => {
    h.asked.length = 0
    h.answer = 'once'
    h.onAsk = null
    setPageStorageMode({ kind: 'store2' })
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'A', createdAt: 1, files: [] }] } as unknown as Database
    rig = createRig(h)
    await rig.bind()
    rig.fake.file('a.txt', 'old\n')
    advisor = vi.fn(() => 'approve')
    h.slot = createApprovalSlot({ armed: true, advisors: [advisor] })
    vi.mocked(consultApprovalSlot).mockClear()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(async () => {
    await settleFolderJournalForTests()
    h.slot = null
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

describe('W20 the slot guard', () => {
    test.each(CALLS)('(CG) %s asks the dialog and never the slot; only a delete offers no always and no run', async (name, args) => {
        await run(name, { ...args }, loopFor())

        expect(h.asked).toHaveLength(1)
        const offered = name !== 'folder_delete'
        expect(h.asked[0].view?.offerAlways ?? false).toBe(offered)
        expect(h.asked[0].view?.offerRun ?? false).toBe(offered)
        expect(h.asked[0].view?.folder).toBeDefined()
        expectSlotUntouched()
    })

    test.each(CALLS)('(NR) %s is recorded with the dialog as its source and its step via is the dialog', async (name, args) => {
        const vias: (ToolStepVia | undefined)[] = []

        await run(name, { ...args }, loopFor(), vias)

        await flushAudit()
        expect((await listAudit()).map((entry) => [entry.dec, entry.src])).toEqual([['once', 'dialog']])
        expect(vias).toEqual(['dialog'])
    })

    test('(CG) a call whose file changes during the dialog never reaches the slot', async () => {
        h.onAsk = () => { rig.fake.file('a.txt', 'someone else\n') }

        await run('folder_write', { path: 'a.txt', text: 'new\n' }, loopFor())

        expectSlotUntouched()
    })

    test('(CG) a floor path never reaches the slot or the dialog', async () => {
        await run('folder_write', { path: '.env', text: 'x' }, loopFor())

        expect(h.asked).toHaveLength(0)
        expectSlotUntouched()
    })

    test('(CG) a stopped run never reaches the slot or the dialog', async () => {
        const controller = new AbortController()
        const loop = loopFor(controller.signal)
        controller.abort()

        await run('folder_write', { path: 'a.txt', text: 'new\n' }, loop)

        expect(h.asked).toHaveLength(0)
        expectSlotUntouched()
    })
})
