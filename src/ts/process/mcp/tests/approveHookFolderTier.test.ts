// @vitest-environment happy-dom
/**
 * A run owner's approver never widens the file-changes tier of a workspace folder (#2322 T1, G1-1): the card offers "always" and
 * "this reply", the hook answers either one with the user's label, and nothing is saved, no allowance is granted and nothing
 * is written. The gate, the grants store, the allowance, the consent, the journal and the folder client are the real ones over
 * the stateful write fake; the dialog is a spy that answers the opposite of the hook.
 *
 * (RR) = regression reproducer: it fails on the base, where the hook is ignored and the dialog's widening answer is honoured.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { advertisedToolKey, newToolLoop, type LoopAnswer, type LoopAsk, type ToolLoopState, type ToolStep } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'
import type { RPCToolCallContent } from '../mcplib'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
    notices: [] as string[],
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: (text: string) => { h.notices.push(text) } }))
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
import { resetToolGrantsForTests } from '../toolGrants'
import { allowanceClasses, hasAllowance } from '../toolAllowance.svelte'
import { folderTierAllowanceKey } from '../folder/folderTier'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { flushAudit, resetToolAuditForTests } from '../toolAudit'
import { FolderClient } from '../folderclient'
import { settleFolderJournalForTests } from '../folder/folderUndo'
import { createRig, type Rig } from '../folder/tests/folderUndoRig'

const FOLDER = 'internal:folder'
const ALL_TOOLS = ['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete']
const GRANTS_KEY = 'consent/workspace-tool-grants.json'
const POLICY_TEXT = 'Tool folder_write was not run: it needs the user\'s approval, and this run cannot ask for it.'

let rig: Rig
let steps: ToolStep[]

function loopFor(approve: (ask: LoopAsk) => Promise<LoopAnswer>, asks: LoopAsk[]): ToolLoopState {
    const loop = newToolLoop(null)
    loop.workspace = { id: 'ws1' }
    loop.folder = { workspaceId: 'ws1', canon: rig.canon }
    loop.advertised = new Set(ALL_TOOLS.map((name) => advertisedToolKey(name, FOLDER)))
    loop.onStep = (step) => { steps.push(step) }
    loop.approve = async (ask) => {
        asks.push(ask)
        return await approve(ask)
    }
    return loop
}

/** The gate and then the client on the very arguments object, as the dispatcher does. */
async function run(name: string, args: unknown, loop: ToolLoopState): Promise<RPCToolCallContent[]> {
    const refusal = await authorizeToolCall(name, args, { mcpURL: FOLDER, toolLoop: loop })
    if (refusal) {
        return refusal
    }
    return await new FolderClient().callTool(name, args, { toolLoop: loop })
}

const textOf = (content: RPCToolCallContent[]): string => content.map((part) => part.type === 'text' ? part.text : '').join('')

beforeEach(async () => {
    h.asked.length = 0
    h.answer = 'once'
    h.notices.length = 0
    steps = []
    setPageStorageMode({ kind: 'store2' })
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'A', createdAt: 1, files: [] }] } as unknown as Database
    rig = createRig(h)
    await rig.bind()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(async () => {
    await settleFolderJournalForTests()
    await flushAudit()
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

describe('a hook answer on an eligible folder write that offers always and this reply', () => {
    test.each([
        ['always'],
        ['run'],
    ] as const)('(RR) %s from the hook with the user\'s label saves no row, grants no allowance and writes nothing', async (answer) => {
        rig.fake.file('a.txt', 'x\n')
        h.answer = answer
        const asks: LoopAsk[] = []
        const loop = loopFor(async () => ({ decision: answer, by: 'user' }) as unknown as LoopAnswer, asks)

        const content = await run('folder_write', { path: 'a.txt', text: 'y\n' }, loop)

        // The hook was asked and the card offered the widening answer it gave.
        expect(asks).toHaveLength(1)
        expect(asks[0].request.view?.offerAlways).toBe(true)
        expect(asks[0].request.view?.offerRun).toBe(true)
        // Nothing wrote, saved or granted.
        expect(rig.fw.callsOf('folder_write')).toHaveLength(0)
        expect(rig.fake.dump().files['a.txt'].text).toBe('x\n')
        expect(rig.store.files.has(GRANTS_KEY)).toBe(false)
        expect(hasAllowance(loop, folderTierAllowanceKey('ws1'))).toBe(false)
        expect(allowanceClasses(loop)).toEqual([])
        expect(textOf(content)).toBe(POLICY_TEXT)
        expect(steps).toMatchObject([{ name: 'folder_write', outcome: 'refused' }])
        // The dialog was never shown.
        expect(h.asked).toHaveLength(0)
    })
})
