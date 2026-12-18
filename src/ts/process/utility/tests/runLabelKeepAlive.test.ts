/**
 * The needs-you notice of a hidden run is unchanged by the asking-run label: a user wait that begins while the page is
 * hidden posts the notice once and releases the token, and an approval with a label still opens and ends that wait.
 * The two wait tests are compatibility guards that pass before and after the label; the last test is a regression
 * reproducer (the base puts no `run` on the request).
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../../mcp/toolApproval'
import type { Database } from 'src/ts/storage/database.svelte'
import { createRunKeepAlive } from '../runKeepAlive'

const h = vi.hoisted(() => ({ store: null as ByteStore | null, asked: [] as ToolApprovalRequest[] }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} } }))
vi.mock('../../mcp/toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push(request)
        return 'once'
    }),
}))

import { authorizeToolCall } from '../../mcp/toolAuthorize'
import { resetToolGrantsForTests } from '../../mcp/toolGrants'
import { DBState } from 'src/ts/stores.svelte'

beforeEach(() => {
    h.store = createMemoryByteStore()
    h.asked.length = 0
    resetToolGrantsForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'ws1' }] } as unknown as Database
})

describe('MC-12894 with a label', () => {
    test('T11 CG: a wait begun while hidden posts the needs-you notice once and releases the token', () => {
        const notify = vi.fn()
        const end = vi.fn()
        const keepAlive = createRunKeepAlive({
            begin: () => end,
            isHidden: () => true,
            onVisibility: () => () => { },
            holdSave: () => { },
            notifyNeedsYou: notify,
            cancelNeedsYou: () => { },
        })
        keepAlive.start()

        const endWait = keepAlive.wait()
        keepAlive.wait()()

        expect(notify).toHaveBeenCalledTimes(1)
        endWait()
    })

    test('T11 CG: a labelled approval opens the run wait before the question and ends it after the answer', async () => {
        const events: string[] = []
        const loop = newToolLoop(null)
        loop.workspace = { id: 'ws1' }
        loop.advertised = new Set([advertisedToolKey('write_file', 'internal:workspace')])
        loop.conversation = { key: 'hybrid:c1', mode: 'hybrid', label: () => ['Hybrid conversation "T"'] }
        loop.onUserWait = () => {
            events.push('wait')
            return () => { events.push('end') }
        }

        await authorizeToolCall('write_file', { path: 'a.txt', text: 'x' }, { mcpURL: 'internal:workspace', toolLoop: loop })

        expect(events).toEqual(['wait', 'end'])
    })

    test('T11 RR: the labelled approval carries the run lines to the question', async () => {
        const loop = newToolLoop(null)
        loop.workspace = { id: 'ws1' }
        loop.advertised = new Set([advertisedToolKey('write_file', 'internal:workspace')])
        loop.conversation = { key: 'hybrid:c1', mode: 'hybrid', label: () => ['Hybrid conversation "T"'] }

        await authorizeToolCall('write_file', { path: 'a.txt', text: 'x' }, { mcpURL: 'internal:workspace', toolLoop: loop })

        expect(h.asked[0].run).toEqual(['Hybrid conversation "T"'])
    })
})
