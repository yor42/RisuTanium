/**
 * An "always" answer whose grant could not be saved (MC-7195): the real `authorizeToolCall` and the real grants store over
 * an in-memory byte store with a stub approver. The call runs once, the user is told once per occurrence that the approval
 * was not saved, and the next call asks again. A grant the unreadable-file hold keeps in memory is saved as far as the user
 * was promised, so it shows no such notice. (R) = regression reproducer; (G) = compatibility guard.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'
import type { Database } from 'src/ts/storage/database.svelte'
import { DBState } from 'src/ts/stores.svelte'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as Array<{ tool: string, view?: { offerAlways: boolean } }>,
    answer: 'always' as ToolDecision,
    duringDialog: null as (() => Promise<void>) | null,
    notices: [] as string[],
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: (text: string) => { h.notices.push(text) } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} } }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push(request)
        await h.duringDialog?.()
        return h.answer
    }),
}))

import { language } from 'src/lang'
import { authorizeToolCall } from '../toolAuthorize'
import { clearToolGrantsForRestore, resetToolGrantsForTests } from '../toolGrants'

const WS = 'internal:workspace'
const KEY = 'consent/workspace-tool-grants.json'
let store: MemoryByteStore

function loop(signal?: AbortSignal) {
    const state = newToolLoop(signal ?? null)
    state.workspace = { id: 'ws1' }
    state.advertised = new Set(['write_file', 'edit_file'].map(name => advertisedToolKey(name, WS)))
    return state
}

const call = (name = 'write_file', args: unknown = { path: 'a.txt', text: 'x' }) =>
    authorizeToolCall(name, args, { mcpURL: WS, toolLoop: loop() })

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    h.asked.length = 0
    h.answer = 'always'
    h.duringDialog = null
    h.notices.length = 0
    resetToolGrantsForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'ws1' }] } as unknown as Database
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('an always answer that is not saved', () => {
    test('(R) a store write that throws: the call runs once, one notice is shown, and the next call asks again', async () => {
        store.failWrite = () => new Error('disk full')

        expect(await call()).toBeNull()

        expect(h.notices).toEqual([language.alerts.workspaceToolGrantNotSaved])
        store.failWrite = null
        h.answer = 'once'
        expect(await call()).toBeNull()
        expect(h.asked).toHaveLength(2)
    })

    test('(R) the notice is shown for each occurrence, not once per session', async () => {
        store.failWrite = () => new Error('disk full')

        await call()
        await call()

        expect(h.asked).toHaveLength(2)
        expect(h.notices).toEqual([language.alerts.workspaceToolGrantNotSaved, language.alerts.workspaceToolGrantNotSaved])
    })

    test('(R) a grant refused because a restore sealed the store while the dialog was open: the call runs once with the notice', async () => {
        h.duringDialog = async () => { await clearToolGrantsForRestore() }

        expect(await call()).toBeNull()

        expect(h.notices).toEqual([language.alerts.workspaceToolGrantNotSaved])
    })

    test('(G) a saved grant shows no notice and covers the next call', async () => {
        expect(await call()).toBeNull()
        expect(h.notices).toEqual([])
        expect(await call()).toBeNull()
        expect(h.asked).toHaveLength(1)
    })

    test('(G) unparsable bytes: the always answer is held in memory, shows no "not saved" notice, and the next call is covered', async () => {
        store.files.set(KEY, new TextEncoder().encode('not json'))

        expect(await call()).toBeNull()

        // The one notice the unreadable file promises is the grants store's own, not this one.
        expect(h.notices).not.toContain(language.alerts.workspaceToolGrantNotSaved)
        expect(h.notices).toHaveLength(1)
        expect(await call()).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(store.writes).toEqual([])
    })

    test('(R) a run stopped while the grant was being saved runs nothing', async () => {
        const controller = new AbortController()
        const realWrite = store.write.bind(store)
        store.write = async (...args: Parameters<MemoryByteStore['write']>) => {
            controller.abort()
            return await realWrite(...args)
        }

        const result = await authorizeToolCall('write_file', { path: 'a.txt', text: 'x' }, { mcpURL: WS, toolLoop: loop(controller.signal) })

        expect(result?.[0]).toMatchObject({ text: 'Stopped before write_file ran.' })
    })
})
