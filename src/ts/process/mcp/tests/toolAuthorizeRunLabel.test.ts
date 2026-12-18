/**
 * The asking-run label at the tool gate: the real `authorizeToolCall` and grants store over an in-memory byte store with
 * a stub approver. RR = regression reproducer (`request.run` is absent before the change); CG = compatibility guard.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey, type ToolLoopState } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'
import type { Database } from 'src/ts/storage/database.svelte'
import { DBState } from 'src/ts/stores.svelte'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} } }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push(request)
        return h.answer
    }),
}))

import { authorizeToolCall } from '../toolAuthorize'
import { resetToolGrantsForTests } from '../toolGrants'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'

const WS = 'internal:workspace'
const LABEL = ['Hybrid conversation "T"', 'Assistant: A', 'Workspace: W']
let store: MemoryByteStore

function loopWith(label?: () => readonly string[], withConversation = true): ToolLoopState {
    const loop = newToolLoop(null)
    loop.workspace = { id: 'ws1' }
    loop.advertised = new Set(['write_file'].map(name => advertisedToolKey(name, WS)))
    if (withConversation) {
        loop.conversation = { key: 'hybrid:c1', mode: 'hybrid', ...(label === undefined ? {} : { label }) }
    }
    return loop
}

const call = (loop: ToolLoopState) => authorizeToolCall('write_file', { path: 'a.txt', text: 'x' }, { mcpURL: WS, toolLoop: loop })

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    h.asked.length = 0
    h.answer = 'once'
    resetToolGrantsForTests()
    resetServerChatGrantsForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'ws1' }] } as unknown as Database
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('the asking-run label at the gate', () => {
    test('T4 RR: the request carries the label lines, and the offers and the result equal the same call without a label', async () => {
        const labelled = await call(loopWith(() => LABEL))
        const plain = await call(loopWith())

        expect(h.asked).toHaveLength(2)
        expect(h.asked[0].run).toEqual(LABEL)
        expect(h.asked[1].run).toBeUndefined()
        const { run: _run, ...withoutRun } = h.asked[0]
        expect(withoutRun).toEqual(h.asked[1])
        expect(labelled).toEqual(plain)
    })

    test('T5 CG: a label that throws leaves no run and the answer is honoured', async () => {
        h.answer = 'deny'
        const result = await call(loopWith(() => { throw new Error('boom') }))

        expect(h.asked[0].run).toBeUndefined()
        expect(result?.[0]).toMatchObject({ text: 'Denied by the user: write_file' })
    })

    test('T6 CG: a run without a conversation has no run on the request', async () => {
        await call(loopWith(undefined, false))

        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].run).toBeUndefined()
    })
})
