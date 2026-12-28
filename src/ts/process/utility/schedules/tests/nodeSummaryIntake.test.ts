// @vitest-environment node

/**
 * The import of the runner's summaries on an attended Node page, against the real `server/node/server.cjs` outbox: records
 * built by the real header and digest builders, appended by the runner key and read and consumed by the attended key through
 * `startNodeScheduleIntake`. The intake core, the conversation store and the guarded summary store are real; the save loop, the
 * tree proof and the page states are switches this file sets.
 */
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

const dbRef = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))
const page = vi.hoisted(() => ({
    tombstoned: new Set<string>(), marks: 0, committed: 0, covers: true, current: true, busy: false, stopped: false, restore: false,
    usage: [] as Array<{ conversationId: string, entry: unknown }>, usageThrows: 0, log: [] as string[], toasts: [] as Array<Record<string, unknown>>,
}))
vi.mock('src/ts/stores.svelte', () => ({ DBState: dbRef, selIdState: { selId: -1 } }))
vi.mock('src/ts/process/utility/utilityConversation.svelte', () => ({
    addUsageTo: (conversationId: string, entry: unknown) => {
        if (page.usageThrows > 0) {
            page.usageThrows -= 1
            throw new Error('usage failed')
        }
        page.usage.push({ conversationId, entry })
    },
    reloadOpenConversation: vi.fn(),
    utilityCannotSave: () => (page.stopped ? 'stopped' : null),
    utilityConversation: {},
    shownTurnOf: (turn: unknown) => turn,
    labelledTurn: (turn: unknown) => turn,
    carriesSummaryText: () => true,
}))
vi.mock('src/ts/process/utility/schedules/runNotes', () => ({ runPromptMessages: vi.fn() }))
vi.mock('src/ts/process/utility/utilityRuns.svelte', () => ({ utilityRunLive: () => page.busy }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => page.restore }))
vi.mock('src/ts/storage/store2/baselineStamp', () => ({ bootBaselineStamp: () => ({ known: true, stamp: 's1' }) }))
vi.mock('src/ts/globalApi.svelte', () => ({
    afterNextSaveCommit: vi.fn(), getCommittedSaveMarkCount: () => page.committed, getSaveMarkCount: () => page.marks, isSavingStopped: () => false,
    onSavingStopped: () => () => { },
    requestSaveNow: () => {
        page.log.push('save')
        if (page.covers) {
            page.marks += 1
            page.committed = page.marks
        }
    },
}))
vi.mock('src/ts/studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))
vi.mock('src/ts/storage/store2/saveLoop', () => ({
    withCurrentTree: async (judge: () => unknown) => (page.current ? { current: true, value: judge() } : { current: false }),
}))
vi.mock('src/ts/alert', () => ({ alertToast: vi.fn() }))
vi.mock('src/ts/toast/toastHost.svelte', () => ({
    postToast: (init: Record<string, unknown>) => { page.toasts.push(init); return 1 },
    postUndoToast: (init: Record<string, unknown>) => { page.toasts.push(init); return 1 },
}))
vi.mock('../../conversations/conversationStore', async (importOriginal) => ({
    ...await importOriginal<typeof import('../../conversations/conversationStore')>(),
    isConversationTombstoned: (id: string) => page.tombstoned.has(id),
}))

import { FAST_RUNNER_POLL, createKeyPair, loginAndPair } from 'src/ts/storage/tests/nodeScheduleKeys'
import { startNodeServer, type NodeServerFixture } from 'src/ts/storage/tests/nodeServerFixture'
import type { TokenUsage } from 'src/ts/usage/usageTypes'
import type { Compaction, Conversation, Turn } from '../../conversations/conversationModel'
import { newConversationRecord } from '../../conversations/conversationStore'
import { createNodeIntakeHost, nodeIntakeSeams, resetNodeIntakeForTests, startNodeScheduleIntake } from '../nodeIntakeHost'
import { drainDroppedOutbox, resetOutboxDrainForTests } from '../nodeOutboxDrain'
import { outboxAppend, setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { createScheduleIntake } from '../scheduleIntake'
import { schedRecordKey, SUMMARY_ATTEMPT } from '../scheduleRecordKey'
import { importSummaries, type SummaryIntakeSeams } from '../summaryIntake'
import { basisOf, summaryHeader } from '../summaryRecord'
import { sourceBetween, type SummarySource } from '../runSummary'

const SLOT = '2026-12-22T08:00'
const SLOT_AT = 1_766_390_400_000
const USAGE: TokenUsage = { input: 300, output: 40, cacheRead: 0, cacheWrite: 0 }
const KEY = schedRecordKey('r1', SLOT, SLOT_AT, SUMMARY_ATTEMPT)
const SECOND_KEY = schedRecordKey('r1', SLOT, SLOT_AT + 1, SUMMARY_ATTEMPT)
const REPLY_KEY = schedRecordKey('r1', SLOT, SLOT_AT, 1)

let fixture: NodeServerFixture
let runnerToken: () => Promise<string>
/** The next requests that this file fails: the consume route and the body route. */
const faults = { consume: 0, body: 0 }

function transport(token: () => Promise<string>): void {
    setNodeRunnerTransportForTests({
        fetch: async (url, init) => {
            const path = String(url)
            const consume = (init as RequestInit | undefined)?.method === 'DELETE'
            if (consume) {
                page.log.push('consume')
                if (faults.consume > 0) {
                    faults.consume -= 1
                    return new Response('{}', { status: 500 })
                }
            }
            if (faults.body > 0 && path.includes('/body')) {
                faults.body -= 1
                return new Response('{}', { status: 500 })
            }
            return fetch(`${fixture.baseUrl}${url}`, init)
        },
        authHeader: token,
    })
}

beforeAll(async () => {
    fixture = await startNodeServer({ env: { ...FAST_RUNNER_POLL } })
    const runner = await createKeyPair()
    await loginAndPair(fixture.baseUrl, fixture.saveDir, runner)
    runnerToken = () => runner.token()
    const put = await fetch(`${fixture.baseUrl}/api/schedule/state`, {
        method: 'PUT',
        headers: { 'risu-auth': await fixture.authHeader(), 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'change', ifRev: 0, writeId: 'a'.repeat(32), doc: {} }),
    })
    expect(put.status).toBe(200)
}, 60_000)

afterAll(async () => {
    setNodeRunnerTransportForTests(null)
    await fixture?.stop()
}, 60_000)

const turnsOf = (prefix = 't'): Turn[] => [
    { id: `${prefix}1`, role: 'user', content: 'one', at: 1 },
    { id: `${prefix}2`, role: 'assistant', content: 'two', at: 1, state: 'done' },
    { id: `${prefix}3`, role: 'user', content: 'three', at: 1 },
    { id: `${prefix}4`, role: 'assistant', content: 'four', at: 1, state: 'done' },
]

const chat = (id = 'c1', record: Record<string, unknown> = {}): Conversation => ({
    id,
    record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1 }), mode: 'utility', ...record } as Conversation['record'],
    turns: turnsOf(),
})

const runItem = { v: 1, id: 'r1', action: 'run', target: { kind: 'conversation', conversationId: 'c1' }, trigger: { kind: 'daily', at: '08:00' }, createdAt: 1, updatedAt: 1, text: 'ping' }

function seedDb(...conversations: unknown[]): void {
    dbRef.db = { utilitySchedules: [runItem], utilityConversations: conversations.length === 0 ? [chat()] : conversations }
}

const stored = (index = 0): unknown => (dbRef.db.utilityConversations as Conversation[])[index].record?.compaction

beforeEach(async () => {
    // Only the records: the server remembers that the folder is there.
    const outbox = join(fixture.saveDir, '__schedule-outbox')
    for (const name of existsSync(outbox) ? readdirSync(outbox) : []) {
        rmSync(join(outbox, name))
    }
    Object.assign(page, { marks: 0, committed: 0, covers: true, current: true, busy: false, stopped: false, restore: false, usage: [], usageThrows: 0, log: [], toasts: [] })
    page.tombstoned.clear()
    faults.consume = 0
    faults.body = 0
    resetNodeIntakeForTests()
    resetOutboxDrainForTests()
    transport(() => fixture.authHeader())
    seedDb()
})

/** What the runner would post for a summary of `source`: the real digest and header over the real outbox route. */
async function append(input: {
    source: SummarySource, text: string, createdAt: number, key?: string, conversationId?: string, needs?: string[],
}): Promise<void> {
    const { source, text, createdAt, key = KEY, conversationId = 'c1' } = input
    const body = Buffer.from(text, 'utf-8')
    let header = summaryHeader({
        key, restoreGen: 0, at: createdAt, bodyBytes: body.length,
        blob: { conversationId, through: source.through, basis: await basisOf(source), createdAt, modelKey: 'gpt4o', usage: USAGE },
    })
    if (input.needs !== undefined) {
        header = JSON.stringify({ ...JSON.parse(header), needs: input.needs })
    }
    transport(runnerToken)
    expect((await outboxAppend(header, body.toString('base64'))).status).toBe(200)
    transport(() => fixture.authHeader())
}

async function appendReply(): Promise<void> {
    const body = Buffer.from('pong', 'utf-8')
    const header = JSON.stringify({
        v: 1, kind: 'reply', key: REPLY_KEY, restoreGen: 0, at: SLOT_AT + 1000, bodyBytes: body.length,
        blob: {
            v: 1, kind: 'sched', id: 'r1', slot: SLOT, slotAt: SLOT_AT, conversationId: 'c1', stamp: 's1', text: 'ping',
            preset: null, format: 'gpt4o', readRule: { kind: 'node-text', v: 1, usage: null },
        },
    })
    transport(runnerToken)
    expect((await outboxAppend(header, body.toString('base64'))).status).toBe(200)
    transport(() => fixture.authHeader())
}

/** The records still on the server, as a page lists them. */
async function remaining(): Promise<string[]> {
    const host = createNodeIntakeHost()
    const rows = await host.listOutcomes()
    expect(rows.kind).toBe('ok')
    const core = await host.outboxList(null, 64)
    const summaries = host.takeSummaries() as Array<{ key: string }>
    return [...(core.kind === 'ok' ? core.value.items.map((item) => String(item.key)) : []), ...summaries.map((item) => item.key)].sort()
}

const first = (through = 1): SummarySource => sourceBetween(chat(), null, 0, through)

const WHOLE: Compaction = { summary: 'the summary', through: 't4', createdAt: 1000, modelKey: 'gpt4o' }
const appendWhole = (over: Partial<Parameters<typeof append>[0]> = {}): Promise<void> =>
    append({ source: first(3), text: WHOLE.summary, createdAt: WHOLE.createdAt, ...over })

const usageOnce = [{ conversationId: 'c1', entry: { modelKey: 'gpt4o', reported: USAGE, estimated: null } }]

describe('I1 the summary is stored and its record removed after the covered commit', () => {
    test('the compaction is stored, the turns are unchanged, the usage is added once and the record is gone', async () => {
        await appendWhole()
        const before = JSON.stringify((dbRef.db.utilityConversations as Conversation[])[0].turns)
        await startNodeScheduleIntake('visible')
        expect(stored()).toEqual(WHOLE)
        expect(JSON.stringify((dbRef.db.utilityConversations as Conversation[])[0].turns)).toBe(before)
        expect(page.usage).toEqual(usageOnce)
        expect(await remaining()).toEqual([])
        expect(page.log.indexOf('save')).toBeGreaterThanOrEqual(0)
        expect(page.log.indexOf('save')).toBeLessThan(page.log.indexOf('consume'))
    }, 60_000)

    test('a commit that does not cover the store keeps the record', async () => {
        await appendWhole()
        page.covers = false
        await startNodeScheduleIntake('visible')
        expect(stored()).toEqual(WHOLE)
        expect(page.log).not.toContain('consume')
        expect(await remaining()).toEqual([KEY])
    }, 60_000)
})

describe('I2 stored once, counted once', () => {
    test('a page that stored it but could not remove it counts nothing again', async () => {
        await appendWhole()
        faults.consume = 1
        await startNodeScheduleIntake('visible')
        expect(page.usage).toEqual(usageOnce)
        expect(await remaining()).toEqual([KEY])
        await startNodeScheduleIntake('visible')
        expect(stored()).toEqual(WHOLE)
        expect(page.usage).toEqual(usageOnce)
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('two pages with the same listing store once and count once', async () => {
        await appendWhole()
        const seams = async (): Promise<() => Promise<void>> => {
            const host = createNodeIntakeHost()
            await host.listOutcomes()
            const items = host.takeSummaries()
            expect(host.takeSummaries()).toEqual([])
            const page1: SummaryIntakeSeams = {
                ...nodeIntakeSeams(host), currentTree: async (judge) => ({ current: true, value: judge() }),
                conversationGone: () => false,
            }
            return () => importSummaries(items, page1)
        }
        const a = await seams()
        const b = await seams()
        await a()
        await b()
        expect(page.usage).toEqual(usageOnce)
        expect(await remaining()).toEqual([])
    }, 60_000)
})

describe('I3 a summary that no longer fits leaves the chat alone and counts its tokens once', () => {
    const newer = { summary: 'newer', through: 't2', createdAt: 2000, modelKey: 'm' }

    test.each([
        ['the chat has another summary', () => chat('c1', { compaction: newer })],
        ['a covered turn was edited', () => { const conversation = chat(); conversation.turns[1].content = 'edited'; return conversation }],
        ['a covered turn was removed', () => { const conversation = chat(); conversation.turns.splice(1, 1); return conversation }],
    ])('%s', async (_name, build) => {
        await appendWhole()
        const conversation = build()
        seedDb(conversation)
        const before = conversation.record.compaction
        const host = createNodeIntakeHost()
        await host.listOutcomes()
        const items = host.takeSummaries()
        const other = createNodeIntakeHost()
        await other.listOutcomes()
        const otherItems = other.takeSummaries()
        const seams = (from: ReturnType<typeof createNodeIntakeHost>): SummaryIntakeSeams => ({
            ...nodeIntakeSeams(from), currentTree: async (judge) => ({ current: true, value: judge() }), conversationGone: () => false,
        })
        await importSummaries(items, seams(host))
        await importSummaries(otherItems, seams(other))
        expect(stored()).toEqual(before)
        expect(page.usage).toEqual(usageOnce)
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('the tokens of a record that stays after a failed removal are not counted', async () => {
        await appendWhole()
        seedDb(chat('c1', { compaction: newer }))
        faults.consume = 1
        await startNodeScheduleIntake('visible')
        expect(page.usage).toEqual([])
        await startNodeScheduleIntake('visible')
        expect(page.usage).toEqual(usageOnce)
    }, 60_000)

    test('the reply of the same run imports beside it', async () => {
        await appendReply()
        await appendWhole()
        seedDb(chat('c1', { compaction: newer }))
        await startNodeScheduleIntake('visible')
        const conversation = (dbRef.db.utilityConversations as Conversation[])[0]
        expect(conversation.turns.slice(-2).map((turn) => turn.content)).toEqual(['ping', 'pong'])
        expect(stored()).toEqual(newer)
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('the reply of the same run imports and the summary still fits after it', async () => {
        await appendReply()
        await appendWhole()
        await startNodeScheduleIntake('visible')
        expect((dbRef.db.utilityConversations as Conversation[])[0].turns).toHaveLength(6)
        expect(stored()).toEqual(WHOLE)
        expect(await remaining()).toEqual([])
    }, 60_000)
})

describe('I4 what keeps a record, and what a gone chat and a gone schedule do', () => {
    test.each([
        ['the tree is not current', () => { page.current = false }],
        ['the chat is busy', () => { page.busy = true }],
        ['saving has stopped', () => { page.stopped = true }],
        ['a restore runs', () => { page.restore = true }],
        ['the chat is read-only', () => { seedDb(chat('c1', { mode: 'from-the-future' })) }],
        ['the chat is a placeholder', () => { seedDb({ id: 'c1' }) }],
    ])('%s: the record stays and nothing is written', async (_name, set) => {
        await appendWhole()
        set()
        await startNodeScheduleIntake('visible')
        expect(stored()).toBeUndefined()
        expect(page.usage).toEqual([])
        expect(page.log).not.toContain('consume')
        expect(await remaining()).toEqual([KEY])
    }, 60_000)

    test('a tree that is not current does not refuse a summary that does not fit', async () => {
        await appendWhole()
        const conversation = chat()
        conversation.turns[1].content = 'edited'
        seedDb(conversation)
        page.current = false
        await startNodeScheduleIntake('visible')
        expect(page.log).not.toContain('consume')
        expect(await remaining()).toEqual([KEY])
    }, 60_000)

    test('a record this page cannot read stays', async () => {
        await appendWhole({ needs: ['summary', 'paused-run'] })
        await startNodeScheduleIntake('visible')
        expect(stored()).toBeUndefined()
        expect(await remaining()).toEqual([KEY])
    }, 60_000)

    test('a deleted chat removes the record without a notice', async () => {
        await appendWhole()
        dbRef.db = { utilitySchedules: [runItem], utilityConversations: [] }
        await startNodeScheduleIntake('visible')
        expect(await remaining()).toEqual([])
        expect(page.usage).toEqual([])
        expect(page.toasts).toEqual([])
    }, 60_000)

    test('a deleted schedule with the chat still there stores the summary', async () => {
        await appendWhole()
        dbRef.db = { utilitySchedules: [], utilityConversations: [chat()] }
        await startNodeScheduleIntake('visible')
        expect(stored()).toEqual(WHOLE)
        expect(await remaining()).toEqual([])
    }, 60_000)
})

describe('I5 summaries of one chat go in order', () => {
    /** The second summary folds the first in: the source after the first one is stored. */
    async function appendPair(): Promise<void> {
        const conversation = chat()
        await append({ source: sourceBetween(conversation, null, 0, 1), text: 'one', createdAt: 1000 })
        const previous: Compaction = { summary: 'one', through: 't2', createdAt: 1000, modelKey: 'gpt4o' }
        conversation.record.compaction = previous
        await append({ source: sourceBetween(conversation, previous, 2, 3), text: 'two', createdAt: 2000, key: SECOND_KEY })
    }

    const SECOND: Compaction = { summary: 'two', through: 't4', createdAt: 2000, modelKey: 'gpt4o' }

    test('a first that cannot be read yet holds the second; the next pass applies both', async () => {
        await appendPair()
        faults.body = 1
        await startNodeScheduleIntake('visible')
        expect(stored()).toBeUndefined()
        expect(await remaining()).toEqual([KEY, SECOND_KEY].sort())
        await startNodeScheduleIntake('visible')
        expect(stored()).toEqual(SECOND)
        expect(page.usage).toHaveLength(2)
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('a first whose removal fails stops the second; the next pass counts each once', async () => {
        await appendPair()
        faults.consume = 1
        await startNodeScheduleIntake('visible')
        expect(stored()).toMatchObject({ summary: 'one' })
        expect(page.usage).toHaveLength(1)
        expect(await remaining()).toEqual([KEY, SECOND_KEY].sort())
        await startNodeScheduleIntake('visible')
        expect(stored()).toEqual(SECOND)
        expect(page.usage).toHaveLength(2)
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('an error of one summary stops neither the reply nor the other chat', async () => {
        seedDb(chat(), chat('c2'))
        await appendReply()
        await appendWhole()
        await append({ source: first(3), text: 'other', createdAt: 3000, key: SECOND_KEY, conversationId: 'c2' })
        page.usageThrows = 1
        await startNodeScheduleIntake('visible')
        expect((dbRef.db.utilityConversations as Conversation[])[0].turns).toHaveLength(6)
        expect(stored(1)).toMatchObject({ summary: 'other' })
    }, 60_000)
})

describe('I6 a summary is no reply', () => {
    test('a waiting summary is in no count and never reaches the core', async () => {
        const empty = await startNodeScheduleIntake('visible')
        await appendWhole()
        page.busy = true
        expect(await startNodeScheduleIntake('visible')).toEqual(empty)
        expect(await remaining()).toEqual([KEY])
    }, 60_000)

    test('a dropped summary is removed with no notice, a dropped reply still shows one', async () => {
        await appendReply()
        await appendWhole()
        const clear = await fetch(`${fixture.baseUrl}/api/schedule/state`, {
            method: 'PUT',
            headers: { 'risu-auth': await fixture.authHeader(), 'content-type': 'application/json' },
            body: JSON.stringify({ kind: 'restore-clear', ifRev: 1, writeId: 'b'.repeat(32), doc: {} }),
        })
        expect(clear.status).toBe(200)
        await drainDroppedOutbox()
        expect(page.toasts).toHaveLength(1)
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('a page that does not know the kind keeps the record and imports the reply', async () => {
        const reply = {
            v: 1, kind: 'sched', id: 'r1', slot: SLOT, slotAt: SLOT_AT, conversationId: 'c1', stamp: 's1', text: 'ping',
            preset: null, format: 'gpt4o', readRule: { kind: 'node-text', v: 1, usage: null },
        }
        const summary = JSON.parse(summaryHeader({
            key: KEY, restoreGen: 0, at: 1, bodyBytes: 3,
            blob: { conversationId: 'c1', through: 't4', basis: await basisOf(first(3)), createdAt: 1, modelKey: 'gpt4o', usage: null },
        })) as { blob: unknown }
        // The listing item of a page without the summary branch: no row, the record's blob, its key.
        const items = [
            { key: KEY, state: 'terminal', outcome: 'done', status: 200, blob: JSON.stringify(summary.blob), needs: ['summary'], kind: 'summary' },
            { key: REPLY_KEY, state: 'terminal', outcome: 'done', status: 200, blob: JSON.stringify(reply) },
        ].sort((a, b) => (a.key < b.key ? -1 : 1))
        const consumed: string[] = []
        const core = createScheduleIntake({
            ...nodeIntakeSeams(),
            host: {
                listOutcomes: async () => ({ kind: 'ok', value: [{ claimKey: REPLY_KEY, id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'done', at: SLOT_AT }] }),
                outboxList: async () => ({ kind: 'ok', value: { items, next: null } }),
                outboxRead: async () => ({ kind: 'ok', value: { b64: Buffer.from('pong').toString('base64'), total: 4 } }),
                outboxConsume: async (key) => { consumed.push(key); return { kind: 'ok', value: { result: 'removed', flushed: true } } },
                ack: async () => ({ kind: 'ok', value: true }),
            },
        })
        const count = await core.start('visible')
        expect(count).toMatchObject({ unreadable: 1 })
        expect(consumed).toEqual([REPLY_KEY])
        expect((dbRef.db.utilityConversations as Conversation[])[0].turns.slice(-2).map((turn) => turn.content)).toEqual(['ping', 'pong'])
    }, 60_000)
})
