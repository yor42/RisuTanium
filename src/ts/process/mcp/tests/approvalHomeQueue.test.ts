/**
 * A Hybrid approval through the real `authorizeToolCall`, the real `askToolApproval`, the real `alertToolApproval` and the
 * real prompt queue, with no Utility screen anywhere: the prompt is shown from the queue alone (the alert host sits outside
 * every screen), and two queued approvals each show their own run label. T10 is a compatibility guard that passes on the
 * base; T13 is a regression reproducer (no label is shown on the base).
 */
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { alertData } from 'src/ts/alert'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey, type ToolLoopState } from '../../request/toolLoop'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock(import('src/ts/stores.svelte'), () => ({
    alertStore: writable({ type: 'none', msg: '' }),
    DBState: { db: {} },
}) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({})),
}) as unknown as typeof import('src/ts/storage/database.svelte'))

import { ANSWER_GUARD_MS, resetAlertPromptsForTests } from 'src/ts/alertPrompts'
import { alertStore, DBState } from 'src/ts/stores.svelte'
import { authorizeToolCall } from '../toolAuthorize'
import { resetToolGrantsForTests } from '../toolGrants'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'

const WS = 'internal:workspace'
const shown = (): alertData => get(alertStore)

function loopWith(label: () => readonly string[]): ToolLoopState {
    const loop = newToolLoop(null)
    loop.workspace = { id: 'ws1' }
    loop.advertised = new Set([advertisedToolKey('write_file', WS)])
    loop.conversation = { key: 'hybrid:c1', mode: 'hybrid', label }
    return loop
}

const call = (loop: ToolLoopState) => authorizeToolCall('write_file', { path: 'a.txt', text: 'x' }, { mcpURL: WS, toolLoop: loop })

beforeEach(() => {
    vi.useFakeTimers()
    h.store = createMemoryByteStore()
    resetAlertPromptsForTests()
    resetToolGrantsForTests()
    resetServerChatGrantsForTests()
    alertStore.set({ type: 'none', msg: '' })
    DBState.db = { utilityWorkspaces: [{ id: 'ws1' }] } as unknown as Database
})

afterEach(() => {
    resetAlertPromptsForTests()
    alertStore.set({ type: 'none', msg: '' })
    vi.useRealTimers()
})

describe('a Hybrid approval over the prompt queue', () => {
    test('T10 CG: it is shown from the queue with no screen mounted, and the answer once lets the call run', async () => {
        const result = call(loopWith(() => ['Hybrid conversation "T"']))
        let done = false
        void result.then(() => { done = true })
        await vi.advanceTimersByTimeAsync(0)

        expect(shown().type).toBe('toolApproval')
        expect(done).toBe(false)

        await vi.advanceTimersByTimeAsync(ANSWER_GUARD_MS + 1)
        alertStore.set({ type: 'none', msg: 'once' })
        expect(await result).toBeNull()
    })

    test('T13 RR: two queued approvals each show their own label', async () => {
        const first = call(loopWith(() => ['Hybrid conversation "First"']))
        await vi.advanceTimersByTimeAsync(0)
        const second = call(loopWith(() => ['Hybrid conversation "Second"']))
        await vi.advanceTimersByTimeAsync(0)

        expect(shown().toolApproval?.run).toEqual(['Hybrid conversation "First"'])

        await vi.advanceTimersByTimeAsync(ANSWER_GUARD_MS + 1)
        alertStore.set({ type: 'none', msg: 'once' })
        await first
        await vi.advanceTimersByTimeAsync(0)
        await vi.waitFor(() => expect(shown().type).toBe('toolApproval'))
        expect(shown().type).toBe('toolApproval')
        expect(shown().toolApproval?.run).toEqual(['Hybrid conversation "Second"'])

        await vi.advanceTimersByTimeAsync(ANSWER_GUARD_MS + 1)
        alertStore.set({ type: 'none', msg: 'deny' })
        expect((await second)?.[0]).toMatchObject({ text: 'Denied by the user: write_file' })
    })
})
