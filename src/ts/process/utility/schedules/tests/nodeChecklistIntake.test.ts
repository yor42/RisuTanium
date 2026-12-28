// @vitest-environment node

/**
 * The import of the runner's checklists on an attended Node page, against the real `server/node/server.cjs` outbox: records
 * built by the real header builder, appended by the runner key and read and consumed by the attended key. The intake core, the
 * conversation store and the guarded list store are real; the save loop, the tree proof and the page states are switches this
 * file sets.
 */
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

const dbRef = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))
const page = vi.hoisted(() => ({
    tombstoned: new Set<string>(), marks: 0, committed: 0, covers: true, current: true, busy: false, stopped: false, restore: false,
    usage: [] as Array<{ conversationId: string, entry: unknown }>, usageThrows: 0, log: [] as string[], toasts: [] as Array<Record<string, unknown>>,
    reloads: [] as string[], reloadThrows: 0, alerts: [] as string[],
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
    reloadOpenConversation: (conversationId: string) => {
        if (page.reloadThrows > 0) {
            page.reloadThrows -= 1
            throw new Error('reload failed')
        }
        page.reloads.push(conversationId)
    },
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
vi.mock('src/ts/alert', () => ({ alertToast: (text: string) => { page.alerts.push(text) } }))
vi.mock('src/ts/toast/toastHost.svelte', () => ({
    postToast: (init: Record<string, unknown>) => { page.toasts.push(init); return 1 },
    postUndoToast: (init: Record<string, unknown>) => { page.toasts.push(init); return 1 },
}))
vi.mock('../../conversations/conversationStore', async (importOriginal) => ({
    ...await importOriginal<typeof import('../../conversations/conversationStore')>(),
    isConversationTombstoned: (id: string) => page.tombstoned.has(id),
}))

import { language } from 'src/lang'
import { FAST_RUNNER_POLL, createKeyPair, loginAndPair } from 'src/ts/storage/tests/nodeScheduleKeys'
import { startNodeServer, type NodeServerFixture } from 'src/ts/storage/tests/nodeServerFixture'
import type { ChecklistItem } from '../../conversations/checklist'
import type { Conversation, Turn } from '../../conversations/conversationModel'
import { newConversationRecord } from '../../conversations/conversationStore'
import { createNodeIntakeHost, importSetAside, nodeIntakeSeams, resetNodeIntakeForTests, startNodeScheduleIntake } from '../nodeIntakeHost'
import { drainDroppedOutbox, resetOutboxDrainForTests } from '../nodeOutboxDrain'
import { outboxAppend, setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { createScheduleIntake } from '../scheduleIntake'
import { CHECKLIST_ATTEMPT, schedRecordKey, SUMMARY_ATTEMPT } from '../scheduleRecordKey'
import { importChecklists, type ChecklistIntakeSeams } from '../checklistIntake'
import { checklistHeader, listBasis } from '../checklistRecord'
import { basisOf, summaryHeader } from '../summaryRecord'
import { sourceBetween } from '../runSummary'

const SLOT = '2026-12-22T08:00'
const SLOT_AT = 1_766_390_400_000
const KEY = schedRecordKey('r1', SLOT, SLOT_AT, CHECKLIST_ATTEMPT)
const SECOND_KEY = schedRecordKey('r1', SLOT, SLOT_AT + 1, CHECKLIST_ATTEMPT)
const THIRD_KEY = schedRecordKey('r1', SLOT, SLOT_AT + 2, CHECKLIST_ATTEMPT)
const REPLY_KEY = schedRecordKey('r1', SLOT, SLOT_AT, 1)
const SECOND_REPLY = schedRecordKey('r1', SLOT, SLOT_AT + 1, 1)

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

const items = (text: string, status: ChecklistItem['status'] = 'todo'): ChecklistItem[] => [{ text, status }]
const listOf = (text: string, extra: Record<string, unknown> = {}) => ({ v: 1, items: items(text), ...extra })
const refused = () => [{ name: 'update_checklist', summary: 'x', outcome: 'refused' }]

const turnsOf = (): Turn[] => [
    { id: 't1', role: 'user', content: 'one', at: 1 },
    { id: 't2', role: 'assistant', content: 'two', at: 1, state: 'done' },
]
const pairOf = (key: string): Turn[] => [
    { id: `${key}/u`, role: 'user', content: 'ping', at: 2 },
    { id: `${key}/a`, role: 'assistant', content: 'pong', at: 2, state: 'done', steps: refused() },
]

const chat = (id = 'c1', record: Record<string, unknown> = {}, replies: string[] = [REPLY_KEY]): Conversation => ({
    id,
    record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1 }), mode: 'utility', checklist: listOf('A', { later: 1 }), ...record } as Conversation['record'],
    turns: [...turnsOf(), ...replies.flatMap(pairOf)],
})

const runItem = { v: 1, id: 'r1', action: 'run', target: { kind: 'conversation', conversationId: 'c1' }, trigger: { kind: 'daily', at: '08:00' }, createdAt: 1, updatedAt: 1, text: 'ping' }

function seedDb(...conversations: unknown[]): void {
    dbRef.db = { utilitySchedules: [runItem], utilityConversations: conversations.length === 0 ? [chat()] : conversations }
}

const conversationAt = (index = 0): Conversation => (dbRef.db.utilityConversations as Conversation[])[index]
const stored = (index = 0): unknown => conversationAt(index).record?.checklist
const stepsOf = (index = 0) => conversationAt(index).turns.flatMap((turn) => turn.steps ?? []).map((step) => step.outcome)
const warnings = () => page.toasts.filter((toast) => toast.kind === 'warning')
const reason = () => language.scheduledRuns.toolBlockedReason['checklist-changed']

beforeEach(async () => {
    // Only the records: the server remembers that the folder is there.
    const outbox = join(fixture.saveDir, '__schedule-outbox')
    for (const name of existsSync(outbox) ? readdirSync(outbox) : []) {
        rmSync(join(outbox, name))
    }
    Object.assign(page, { marks: 0, committed: 0, covers: true, current: true, busy: false, stopped: false, restore: false, usage: [], usageThrows: 0, log: [], toasts: [], reloads: [], reloadThrows: 0, alerts: [] })
    page.tombstoned.clear()
    faults.consume = 0
    faults.body = 0
    resetNodeIntakeForTests()
    resetOutboxDrainForTests()
    transport(() => fixture.authHeader())
    seedDb()
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

async function post(header: string, body = ''): Promise<void> {
    transport(runnerToken)
    expect((await outboxAppend(header, Buffer.from(body).toString('base64'))).status).toBe(200)
    transport(() => fixture.authHeader())
}

/** A list record as the runner builds it; `edit` changes the line afterwards. */
async function appendList(over: {
    key?: string, reply?: string, from?: string, to?: string, createdAt?: number, conversationId?: string,
    policy?: 'deny' | 'notify' | 'skip', edit?: (header: Record<string, unknown> & { blob: Record<string, unknown> }) => void,
} = {}): Promise<void> {
    const { key = KEY, reply = REPLY_KEY, from = 'A', to = 'B', createdAt = 1000, conversationId = 'c1', policy = 'deny' } = over
    let line = checklistHeader({ key, restoreGen: 0, at: createdAt, blob: { conversationId, reply, basis: listBasis(items(from)), createdAt, policy, items: items(to) } })
    if (over.edit !== undefined) {
        const parsed = JSON.parse(line) as Record<string, unknown> & { blob: Record<string, unknown> }
        over.edit(parsed)
        line = JSON.stringify(parsed)
    }
    await post(line)
}

async function appendReply(key = REPLY_KEY, slotAt = SLOT_AT): Promise<void> {
    const body = 'pong'
    await post(JSON.stringify({
        v: 1, kind: 'reply', key, restoreGen: 0, at: slotAt + 1000, bodyBytes: body.length,
        blob: {
            v: 1, kind: 'sched', id: 'r1', slot: SLOT, slotAt, conversationId: 'c1', stamp: 's1', text: 'ping',
            preset: null, format: 'gpt4o', readRule: { kind: 'node-text', v: 1, usage: null }, steps: { rows: refused() },
        },
    }), body)
}

/** One page: its own listing of the server now. */
async function pageOf(over: Partial<ChecklistIntakeSeams> = {}): Promise<{ items: unknown[], seams: ChecklistIntakeSeams }> {
    const host = createNodeIntakeHost()
    await host.listOutcomes()
    return {
        items: host.takeSummaries(),
        seams: {
            ...nodeIntakeSeams(host), currentTree: async (judge) => (page.current ? { current: true, value: judge() } : { current: false }),
            conversationGone: (id) => page.tombstoned.has(id) || !(dbRef.db.utilityConversations as Array<{ id: string }>).some((each) => each.id === id),
            ...over,
        },
    }
}
const run = async (over: Partial<ChecklistIntakeSeams> = {}): Promise<void> => {
    const { items: listed, seams } = await pageOf(over)
    await importChecklists(listed, seams)
}

async function remaining(): Promise<string[]> {
    const host = createNodeIntakeHost()
    await host.listOutcomes()
    const core = await host.outboxList(null, 64)
    const aside = host.takeSummaries() as Array<{ key: string }>
    return [...(core.kind === 'ok' ? core.value.items.map((item) => String(item.key)) : []), ...aside.map((item) => item.key)].sort()
}

/** Counts each assignment of the conversation list. */
function countingAssignments(): { n: number } {
    const count = { n: 0 }
    let held = dbRef.db.utilityConversations
    Object.defineProperty(dbRef.db, 'utilityConversations', {
        configurable: true, enumerable: true,
        get: () => held,
        set: (next: unknown) => { count.n += 1; held = next },
    })
    return count
}

describe('I1 the list is stored with the step, and its record removed after the covered commit', () => {
    test('a reply and its list in one pass', async () => {
        seedDb(chat('c1', {}, []))
        await appendReply()
        await appendList()
        await startNodeScheduleIntake('visible')
        expect(stored()).toEqual(listOf('B', { later: 1 }))
        expect(stepsOf()).toEqual(['ran'])
        expect(await remaining()).toEqual([])
        expect(page.reloads).toContain('c1')
    }, 60_000)

    test('one assignment, unchanged updatedAt and turns, and the view reloaded', async () => {
        await appendList()
        const { updatedAt } = conversationAt().record
        const others = JSON.stringify(conversationAt().turns.slice(0, -1))
        const count = countingAssignments()
        await run()
        expect(count.n).toBe(1)
        expect(stored()).toEqual(listOf('B', { later: 1 }))
        expect(stepsOf()).toEqual(['ran'])
        expect(conversationAt().record.updatedAt).toBe(updatedAt)
        expect(JSON.stringify(conversationAt().turns.slice(0, -1))).toBe(others)
        expect(page.reloads).toEqual(['c1'])
        expect(page.log.indexOf('save')).toBeLessThan(page.log.indexOf('consume'))
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('a save that does not cover keeps the record; the next pass removes it without a second store', async () => {
        await appendList()
        page.covers = false
        await run()
        expect(stored()).toEqual(listOf('B', { later: 1 }))
        expect(page.log).not.toContain('consume')
        expect(await remaining()).toEqual([KEY])
        page.covers = true
        const count = countingAssignments()
        await run()
        expect(count.n).toBe(0)
        expect(await remaining()).toEqual([])
        expect(warnings()).toEqual([])
    }, 60_000)
})

describe('I2 a list that was stored is not judged again', () => {
    test('the removal failed and the chat went back to the start: the list stays out and no warning is shown', async () => {
        await appendList()
        faults.consume = 1
        await run()
        ;(conversationAt().record as Record<string, unknown>).checklist = listOf('A')
        await run()
        expect(stored()).toEqual(listOf('A'))
        expect(warnings()).toEqual([])
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('a later list on top of it leaves it taken', async () => {
        await appendList()
        faults.consume = 1
        await run()
        ;(conversationAt().record as Record<string, unknown>).checklist = listOf('C')
        await run()
        expect(stored()).toEqual(listOf('C'))
        expect(warnings()).toEqual([])
        expect(await remaining()).toEqual([])
    }, 60_000)
})

describe('I3 two pages', () => {
    test('one listing each: one list, no warning', async () => {
        await appendList()
        const a = await pageOf()
        const b = await pageOf()
        await importChecklists(a.items, a.seams)
        await importChecklists(b.items, b.seams)
        expect(stored()).toEqual(listOf('B', { later: 1 }))
        expect(warnings()).toEqual([])
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('a conflict shows one warning', async () => {
        seedDb(chat('c1', { checklist: listOf('X') }))
        await appendList()
        const a = await pageOf()
        const b = await pageOf()
        await importChecklists(a.items, a.seams)
        await importChecklists(b.items, b.seams)
        expect(warnings()).toHaveLength(1)
        expect(await remaining()).toEqual([])
    }, 60_000)

    test.each([
        ['a list that fits', 'A', 0],
        ['a list that does not', 'X', 1],
    ])('two overlapping passes on one page, %s', async (_name, held, shown) => {
        seedDb(chat('c1', { checklist: listOf(held) }))
        await appendList()
        const a = await pageOf()
        const b = await pageOf()
        const count = countingAssignments()
        await Promise.all([importChecklists(a.items, a.seams), importChecklists(b.items, b.seams)])
        expect(count.n).toBe(held === 'A' ? 1 : 0)
        expect(warnings()).toHaveLength(shown)
        expect(await remaining()).toEqual([])
    }, 60_000)
})

describe('I4 a chat whose list changed keeps it', () => {
    const twoLists = async (policy: 'deny' | 'skip'): Promise<void> => {
        seedDb(chat('c1', { checklist: listOf('X') }, [REPLY_KEY, SECOND_REPLY]))
        await appendList({ policy })
        await appendList({ key: SECOND_KEY, reply: SECOND_REPLY, from: 'B', to: 'C', createdAt: 2000, policy })
    }

    test('both runs stay refused, both records go and each shows one warning', async () => {
        await twoLists('deny')
        await run()
        expect(stored()).toEqual(listOf('X'))
        expect(stepsOf()).toEqual(['refused', 'refused'])
        expect(await remaining()).toEqual([])
        expect(warnings()).toHaveLength(2)
        for (const toast of warnings()) {
            expect(toast.text).toBe(language.scheduledRuns.toolsBlocked)
            expect(toast.sub).toContain(reason())
            expect(toast.sub).toContain('ping')
        }
    }, 60_000)

    test('a schedule that skips shows none', async () => {
        await twoLists('skip')
        await run()
        expect(stored()).toEqual(listOf('X'))
        expect(await remaining()).toEqual([])
        expect(page.toasts).toEqual([])
    }, 60_000)
})

describe('I5 what keeps a record, and what waits behind it', () => {
    test.each([
        ['the tree is not current', () => { page.current = false }],
        ['the chat is busy', () => { page.busy = true }],
        ['saving has stopped', () => { page.stopped = true }],
        ['a restore runs', () => { page.restore = true }],
        ['the chat is read-only', () => { seedDb(chat('c1', { mode: 'from-the-future' })) }],
        ['the chat is a placeholder', () => { seedDb({ id: 'c1' }) }],
        ['the stored list is of a newer version', () => { seedDb(chat('c1', { checklist: { v: 2, items: [] } })) }],
    ])('%s: the record stays and nothing is written', async (_name, set) => {
        await appendList()
        set()
        const before = JSON.stringify(dbRef.db.utilityConversations)
        await run()
        expect(JSON.stringify(dbRef.db.utilityConversations)).toBe(before)
        expect(page.log).not.toContain('consume')
        expect(warnings()).toEqual([])
        expect(await remaining()).toEqual([KEY])
    }, 60_000)

    test.each([
        ['a list of a newer version', (header: Record<string, unknown> & { blob: Record<string, unknown> }) => { header.blob.checklist = { v: 2, items: [] } }],
    ])('a record with %s stays, and holds the later list of its chat only', async (_name, edit) => {
        seedDb(chat(), chat('c2'))
        await appendList({ edit })
        await appendList({ key: SECOND_KEY, createdAt: 2000 })
        await appendList({ key: THIRD_KEY, createdAt: 3000, conversationId: 'c2' })
        await run()
        expect(stored(0)).toEqual(listOf('A', { later: 1 }))
        expect(stored(1)).toEqual(listOf('B', { later: 1 }))
        expect(await remaining()).toEqual([KEY, SECOND_KEY].sort())
    }, 60_000)

    test('a removal that did not succeed holds the later list of its chat', async () => {
        seedDb(chat('c1', {}, [REPLY_KEY, SECOND_REPLY]))
        await appendList()
        await appendList({ key: SECOND_KEY, reply: SECOND_REPLY, from: 'B', to: 'C', createdAt: 2000 })
        faults.consume = 1
        await run()
        expect(stored()).toEqual(listOf('B', { later: 1 }))
        expect(await remaining()).toEqual([KEY, SECOND_KEY].sort())
        await run()
        expect(stored()).toEqual(listOf('C', { later: 1 }))
        expect(await remaining()).toEqual([])
    }, 60_000)
})

describe('I6 the list goes with its reply', () => {
    test('a reply that waits on the server holds the list, and both arrive later', async () => {
        seedDb(chat('c1', {}, []))
        await appendReply()
        await appendList()
        await run()
        expect(stored()).toEqual(listOf('A', { later: 1 }))
        expect(await remaining()).toEqual([KEY, REPLY_KEY].sort())
        await startNodeScheduleIntake('visible')
        expect(stored()).toEqual(listOf('B', { later: 1 }))
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('a deleted schedule shows the reply notice only and the list is removed', async () => {
        dbRef.db = { utilitySchedules: [], utilityConversations: [chat('c1', {}, [])] }
        await appendReply()
        await appendList()
        await startNodeScheduleIntake('visible')
        expect(stored()).toEqual(listOf('A', { later: 1 }))
        expect(page.alerts).toEqual([language.scheduledRuns.replyDiscardedGone])
        expect(page.toasts).toEqual([])
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('a deleted chat removes the list while its reply still waits, with no save and no warning', async () => {
        await appendReply()
        await appendList()
        dbRef.db = { utilitySchedules: [runItem], utilityConversations: [] }
        page.covers = false
        await run()
        expect(await remaining()).toEqual([REPLY_KEY])
        expect(warnings()).toEqual([])
    }, 60_000)

    test('a reply that another page removes during the proof keeps the list: this page may not have loaded that reply yet', async () => {
        seedDb(chat('c1', {}, []))
        await appendReply()
        await appendList()
        const { items: listed, seams } = await pageOf()
        await importChecklists(listed, { ...seams, currentTree: async (judge) => {
            expect(await seams.host.outboxConsume(REPLY_KEY)).toMatchObject({ kind: 'ok' })
            return { current: true, value: judge() }
        } })
        expect(await remaining()).toEqual([KEY])
        expect(stored()).toEqual(listOf('A', { later: 1 }))
    }, 60_000)

    test('a gone reply that the read cannot confirm keeps the list', async () => {
        seedDb(chat('c1', {}, []))
        await appendList()
        faults.body = 1
        await run()
        expect(await remaining()).toEqual([KEY])
        await run()
        expect(await remaining()).toEqual([])
        expect(stored()).toEqual(listOf('A', { later: 1 }))
    }, 60_000)
})

describe('I7 old records, errors and what the core sees', () => {
    test('a list dropped by a restore is removed with no notice, its reply shows one', async () => {
        await appendReply()
        await appendList()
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

    test('a waiting list is in no count', async () => {
        const empty = await startNodeScheduleIntake('visible')
        await appendList()
        page.busy = true
        expect(await startNodeScheduleIntake('visible')).toEqual(empty)
        expect(await remaining()).toEqual([KEY])
    }, 60_000)

    test('an error of a summary does not stop a list, nor of a list a summary', async () => {
        seedDb(chat(), chat('c2'))
        const appendSummary = async (conversationId: string, key: string, createdAt: number): Promise<void> => {
            const source = sourceBetween(chat(conversationId), null, 0, 1)
            const text = 'summed'
            await post(summaryHeader({
                key, restoreGen: 0, at: createdAt, bodyBytes: text.length,
                blob: { conversationId, through: source.through, basis: await basisOf(source), createdAt, modelKey: 'm', usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 } },
            }), text)
        }
        await appendSummary('c1', schedRecordKey('r1', SLOT, SLOT_AT, SUMMARY_ATTEMPT), 500)
        await appendList()
        await appendList({ key: SECOND_KEY, createdAt: 2000, conversationId: 'c2' })
        await appendSummary('c2', schedRecordKey('r1', SLOT, SLOT_AT + 1, SUMMARY_ATTEMPT), 600)
        page.usageThrows = 1
        page.reloadThrows = 1
        const { items: listed, seams } = await pageOf()
        await importSetAside(listed, { ...seams, addUsage: nodeIntakeSeams().addUsage })
        expect(stored(1)).toEqual(listOf('B', { later: 1 }))
        expect((conversationAt(1).record.compaction as { summary: string }).summary).toBe('summed')
    }, 60_000)

    test('a page that does not know the kind keeps the record and imports the reply', async () => {
        const reply = {
            v: 1, kind: 'sched', id: 'r1', slot: SLOT, slotAt: SLOT_AT, conversationId: 'c1', stamp: 's1', text: 'ping',
            preset: null, format: 'gpt4o', readRule: { kind: 'node-text', v: 1, usage: null },
        }
        const list = JSON.parse(checklistHeader({
            key: KEY, restoreGen: 0, at: 1, blob: { conversationId: 'c1', reply: REPLY_KEY, basis: listBasis([]), createdAt: 1, policy: 'deny', items: [] },
        })) as { blob: unknown }
        const listing = [
            { key: KEY, state: 'terminal', outcome: 'done', status: 200, blob: JSON.stringify(list.blob), needs: ['checklist'], kind: 'checklist' },
            { key: REPLY_KEY, state: 'terminal', outcome: 'done', status: 200, blob: JSON.stringify(reply) },
        ].sort((a, b) => (a.key < b.key ? -1 : 1))
        seedDb(chat('c1', {}, []))
        const consumed: string[] = []
        const core = createScheduleIntake({
            ...nodeIntakeSeams(),
            host: {
                listOutcomes: async () => ({ kind: 'ok', value: [{ claimKey: REPLY_KEY, id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'done', at: SLOT_AT }] }),
                outboxList: async () => ({ kind: 'ok', value: { items: listing, next: null } }),
                outboxRead: async () => ({ kind: 'ok', value: { b64: Buffer.from('pong').toString('base64'), total: 4 } }),
                outboxConsume: async (key) => { consumed.push(key); return { kind: 'ok', value: { result: 'removed', flushed: true } } },
                ack: async () => ({ kind: 'ok', value: true }),
            },
        })
        const count = await core.start('visible')
        expect(count).toMatchObject({ unreadable: 1 })
        expect(consumed).toEqual([REPLY_KEY])
        expect(conversationAt().turns.slice(-2).map((turn) => turn.content)).toEqual(['ping', 'pong'])
    }, 60_000)
})
