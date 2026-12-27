// @vitest-environment happy-dom
/**
 * Folder changes under the user's auto-approve choice, through the real gate, folder client and undo journal over the folder
 * fakes: they run with no question, keep their undo copy and their log entry, and the floor, a stop and a scheduled run's
 * limits still hold.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { advertisedToolKey, newToolLoop, type ToolLoopState, type ToolStepVia } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'
import type { RPCToolCallContent } from '../mcplib'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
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
import { DBState } from 'src/ts/stores.svelte'
import { authorizeToolCall } from '../toolAuthorize'
import { resetAutoApproveForTests, setAutoApprove, type AutoApproveMode } from '../autoApprove.svelte'
import { flushAudit, listAudit, resetToolAuditForTests } from '../toolAudit'
import { resetToolGrantsForTests } from '../toolGrants'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { FolderClient } from '../folderclient'
import { settleFolderJournalForTests } from '../folder/folderUndo'
import { createRig, readIndexOf, type Rig } from '../folder/tests/folderUndoRig'

const FOLDER = 'internal:folder'
const ALL_TOOLS = ['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete']
const CALLS: [string, Record<string, unknown>][] = [
    ['folder_write', { path: 'a.txt', text: 'new\n' }],
    ['folder_edit', { path: 'a.txt', old_text: 'old', new_text: 'new' }],
    ['folder_move', { from: 'a.txt', to: 'b.txt' }],
    ['folder_delete', { path: 'a.txt' }],
]

let rig: Rig
const choose = async (mode: AutoApproveMode) => { expect(await setAutoApprove({ kind: 'assistant', id: 'as1' }, mode)).toBe('saved') }

function loopFor(signal: AbortSignal | null = null): ToolLoopState {
    const loop = newToolLoop(signal)
    loop.workspace = { id: 'ws1' }
    loop.conversation = { key: 'utility:c1', mode: 'utility', assistantId: 'as1' }
    loop.folder = { workspaceId: 'ws1', canon: rig.canon }
    loop.advertised = new Set(ALL_TOOLS.map((name) => advertisedToolKey(name, FOLDER)))
    return loop
}

async function run(name: string, args: unknown, loop: ToolLoopState, vias: (ToolStepVia | undefined)[] = []): Promise<RPCToolCallContent[]> {
    const refusal = await authorizeToolCall(name, args, { mcpURL: FOLDER, toolLoop: loop, onVia: (via) => { vias.push(via) } })
    return refusal ?? await new FolderClient().callTool(name, args, { toolLoop: loop })
}

beforeEach(async () => {
    h.asked.length = 0
    h.answer = 'once'
    resetAutoApproveForTests()
    setPageStorageMode({ kind: 'store2' })
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'A', createdAt: 1, files: [] }] } as unknown as Database
    rig = createRig(h)
    await rig.bind()
    rig.fake.file('a.txt', 'old\n')
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(async () => {
    await settleFolderJournalForTests()
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

const log = async () => { await flushAudit(); return (await listAudit()).map((entry) => `${entry.dec}:${entry.src}`) }

describe('an attended run', () => {
    test.each(CALLS)('%s asks with Ask and runs with no question with either automatic choice', async (name, args) => {
        await choose('ask')
        h.answer = 'deny'
        await run(name, { ...args }, loopFor())
        expect(h.asked).toHaveLength(1)
        expect(rig.fake.dump().files['a.txt']?.text).toBe('old\n')

        h.asked.length = 0
        const vias: (ToolStepVia | undefined)[] = []
        await choose('files')
        await run(name, { ...args }, loopFor(), vias)
        expect(h.asked).toHaveLength(0)
        expect(vias).toEqual(['auto'])
        expect(rig.fake.dump().files['a.txt']?.text).toBe(name === 'folder_move' || name === 'folder_delete' ? undefined : 'new\n')
        // The undo copy is taken as for an answered call.
        expect(readIndexOf(rig.store).entries).toHaveLength(1)
        expect(await log()).toContain('auto:settings')
    })

    test('a stopped run changes nothing', async () => {
        await choose('everything')
        const controller = new AbortController()
        controller.abort()
        await run('folder_write', { path: 'a.txt', text: 'new\n' }, loopFor(controller.signal))
        expect(h.asked).toHaveLength(0)
        expect(rig.fake.dump().files['a.txt']?.text).toBe('old\n')
    })
})
