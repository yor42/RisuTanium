// @vitest-environment node

/**
 * The dropped drain of an attended Node page (T3-21 drain part, MC-13930, MC-14632) against the real `server/node/server.cjs`
 * outbox: records appended by the runner key before a restore clear list `dropped`, the drain shows one notice per record and
 * then consumes it with `as=dropped`. The page seams (toast, schedule names) are fakes.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/toast/toastHost.svelte', () => ({ postToast: vi.fn() }))
vi.mock('src/ts/alert', () => ({ alertToast: vi.fn() }))
vi.mock('src/ts/process/utility/utilityConversation.svelte', () => ({
    addUsageTo: vi.fn(), reloadOpenConversation: vi.fn(), utilityCannotSave: () => null, utilityConversation: {},
}))
vi.mock('src/ts/process/utility/utilityRuns.svelte', () => ({ utilityRunLive: () => false }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/globalApi.svelte', () => ({
    afterNextSaveCommit: vi.fn(), getCommittedSaveMarkCount: vi.fn(() => 0), getSaveMarkCount: vi.fn(() => 0), isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => { }), requestSaveNow: vi.fn(),
}))
vi.mock('src/ts/studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))
vi.mock('src/ts/storage/store2/saveLoop', () => ({ withCurrentTree: vi.fn() }))

import { language } from 'src/lang'
import type { PlainToastInit } from 'src/ts/toast/toastHost.svelte'
import { startNodeServer, type NodeServerFixture } from 'src/ts/storage/tests/nodeServerFixture'
import { FAST_RUNNER_POLL, createKeyPair, loginAndPair } from 'src/ts/storage/tests/nodeScheduleKeys'
import { createNodeIntakeHost } from '../nodeIntakeHost'
import { drainDroppedOutbox, resetOutboxDrainForTests } from '../nodeOutboxDrain'
import { outboxAppend, outboxConsume, outboxList, setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { schedRecordKey } from '../scheduleRecordKey'
import { exceptionReportHeader, toolsMember } from '../schedTools'

const SLOT = '2026-12-22T08:00'
const SLOT_AT = 1_766_390_400_000
const keyOf = (attempt: number): string => schedRecordKey('r1', SLOT, SLOT_AT, attempt)
const COPY = language.scheduledRuns.replyDroppedRestore

let fixture: NodeServerFixture | null = null

afterEach(async () => {
    setNodeRunnerTransportForTests(null)
    resetOutboxDrainForTests()
    await fixture?.stop()
    fixture = null
}, 60_000)

async function rig(): Promise<{
    append: (key: string, gen: number, id?: string) => Promise<void>
    appendReport: (key: string, gen: number) => Promise<void>
    restoreClear: (gen: number) => Promise<void>
    posts: PlainToastInit[]
    deps: (over?: Parameters<typeof drainDroppedOutbox>[0]) => Parameters<typeof drainDroppedOutbox>[0]
    listed: (cls: string) => Promise<string[]>
}> {
    fixture = await startNodeServer({ env: { ...FAST_RUNNER_POLL } })
    const live = fixture
    const runner = await createKeyPair()
    await loginAndPair(live.baseUrl, live.saveDir, runner)
    const viewerFetch = async (method: string, path: string, body?: unknown): Promise<Response> => fetch(`${live.baseUrl}${path}`, {
        method,
        headers: { 'risu-auth': await live.authHeader(), 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    expect((await viewerFetch('PUT', '/api/schedule/state', { kind: 'change', ifRev: 0, writeId: 'a'.repeat(32), doc: {} })).status).toBe(200)
    const as = (token: () => Promise<string>): void => {
        setNodeRunnerTransportForTests({ fetch: (url, init) => fetch(`${live.baseUrl}${url}`, init), authHeader: token })
    }
    const posts: PlainToastInit[] = []
    as(() => live.authHeader())
    return {
        append: async (key, gen, id = 'r1') => {
            as(() => runner.token())
            const body = Buffer.from('reply text', 'utf-8')
            const header = JSON.stringify({
                v: 1, kind: 'reply', key, restoreGen: gen, at: SLOT_AT + 1000, bodyBytes: body.length,
                blob: { v: 1, kind: 'sched', id, slot: SLOT, slotAt: SLOT_AT, conversationId: 'c1', stamp: 's1', text: 'ping', preset: null, format: 'm', readRule: { kind: 'node-text', v: 1, usage: null } },
            })
            expect((await outboxAppend(header, body.toString('base64'))).status).toBe(200)
            as(() => live.authHeader())
        },
        appendReport: async (key, gen) => {
            as(() => runner.token())
            const blob = { v: 1, kind: 'sched', id: 'r1', slot: SLOT, slotAt: SLOT_AT, conversationId: 'c1', stamp: 's1', text: 'ping', preset: null, format: 'm' }
            const tools = toolsMember({ ran: 0, policy: 'deny', rows: [{ tool: 'folder_delete', cap: 'folder-delete', outcome: 'denied', reason: 'class', n: 1 }], overflow: 0, undo: null })
            expect((await outboxAppend(exceptionReportHeader(blob, key, gen, SLOT_AT + 1000, tools), '')).status).toBe(200)
            as(() => live.authHeader())
        },
        restoreClear: async (gen) => {
            const state = await (await viewerFetch('GET', '/api/schedule/state')).json() as { rev: number }
            const reply = await viewerFetch('PUT', '/api/schedule/state', { kind: 'restore-clear', ifRev: state.rev, writeId: 'b'.repeat(32), doc: { restoreGen: gen } })
            expect(reply.status).toBe(200)
        },
        posts,
        deps: (over = {}) => ({ post: (init) => { posts.push(init) }, nameOf: () => null, ...over }),
        listed: async (cls) => {
            const answer = await outboxList({ cls: cls as 'deliver' | 'dropped' })
            return ((answer.body as { items: Array<{ key: string }> }).items).map((item) => item.key)
        },
    }
}

describe('T3-21 the dropped drain', () => {
    test('one notice per dropped record, then each is consumed; a record appended after the clear is left alone', async () => {
        const r = await rig()
        await r.append(keyOf(1), 0)
        await r.append(keyOf(2), 0)
        await r.restoreClear(1)
        await r.append(keyOf(3), 1)
        expect(await r.listed('dropped')).toEqual([keyOf(1), keyOf(2)].sort())
        await drainDroppedOutbox(r.deps())
        expect(r.posts).toHaveLength(2)
        expect(r.posts.every((post) => post.text === COPY)).toBe(true)
        expect(await r.listed('dropped')).toEqual([])
        expect(await r.listed('deliver')).toEqual([keyOf(3)])
        await drainDroppedOutbox(r.deps())
        expect(r.posts).toHaveLength(2)
    }, 60_000)

    test('T3b-41 a dropped exception-report is consumed with no reply notice; a dropped reply beside it is still noticed', async () => {
        const r = await rig()
        await r.append(keyOf(1), 0)
        await r.appendReport(keyOf(2), 0)
        await r.restoreClear(1)
        expect(await r.listed('dropped')).toEqual([keyOf(1), keyOf(2)].sort())
        await drainDroppedOutbox(r.deps())
        expect(r.posts).toEqual([{ kind: 'info', text: COPY }])
        expect(await r.listed('dropped')).toEqual([])
    }, 60_000)

    test('the notice carries the schedule name when the page holds it and none when the schedule is gone', async () => {
        const r = await rig()
        await r.append(keyOf(1), 0, 'r1')
        await r.append(keyOf(2), 0, 'gone')
        await r.restoreClear(1)
        await drainDroppedOutbox(r.deps({ nameOf: (id) => id === 'r1' ? 'Morning' : null }))
        const named = r.posts.filter((post) => post.sub === 'Morning')
        const generic = r.posts.filter((post) => post.sub === undefined)
        expect(named).toHaveLength(1)
        expect(generic).toHaveLength(1)
        expect(await r.listed('dropped')).toEqual([])
    }, 60_000)

    test('a consume that fails after the notice is retried without a second notice; a new page life shows it again', async () => {
        const r = await rig()
        await r.append(keyOf(1), 0)
        await r.restoreClear(1)
        let fail = true
        const flaky = r.deps({
            consume: async (key, gen) => {
                if (fail) {
                    throw new Error('connection lost')
                }
                return await outboxConsume(key, 'dropped', gen)
            },
        })
        await drainDroppedOutbox(flaky)
        expect(r.posts).toHaveLength(1)
        expect(await r.listed('dropped')).toHaveLength(1)
        fail = false
        await drainDroppedOutbox(flaky)
        expect(r.posts).toHaveLength(1)
        expect(await r.listed('dropped')).toEqual([])
        // A crash between show and consume: the next page life shows the record again, never loses it.
        await r.append(keyOf(2), 1)
        await r.restoreClear(2)
        fail = true
        await drainDroppedOutbox(flaky)
        expect(r.posts).toHaveLength(2)
        resetOutboxDrainForTests()
        fail = false
        await drainDroppedOutbox(flaky)
        expect(r.posts).toHaveLength(3)
        expect(await r.listed('dropped')).toEqual([])
    }, 60_000)

    test('a notice that cannot be shown leaves the record unconsumed', async () => {
        const r = await rig()
        await r.append(keyOf(1), 0)
        await r.restoreClear(1)
        vi.spyOn(console, 'error').mockImplementation(() => { })
        await drainDroppedOutbox(r.deps({ post: () => { throw new Error('toast host down') } }))
        expect(await r.listed('dropped')).toHaveLength(1)
        await drainDroppedOutbox(r.deps())
        expect(r.posts).toHaveLength(1)
        expect(await r.listed('dropped')).toEqual([])
    }, 60_000)

    test('concurrent triggers show a record once', async () => {
        const r = await rig()
        await r.append(keyOf(1), 0)
        await r.restoreClear(1)
        await Promise.all([drainDroppedOutbox(r.deps()), drainDroppedOutbox(r.deps()), drainDroppedOutbox(r.deps())])
        expect(r.posts).toHaveLength(1)
    }, 60_000)

    test('the server refuses a deliver consume carrying the generation listed before a restore clear, and the record stays for the drain', async () => {
        const r = await rig()
        await r.append(keyOf(1), 0)
        const host = createNodeIntakeHost()
        await host.listOutcomes()
        await r.restoreClear(1)
        expect(await host.outboxConsume(keyOf(1))).toEqual({ kind: 'refused', code: 'schedule-outbox-dropped' })
        expect(await r.listed('dropped')).toEqual([keyOf(1)])
        await drainDroppedOutbox(r.deps())
        expect(r.posts).toHaveLength(1)
        expect(await r.listed('dropped')).toEqual([])
    }, 60_000)
})
