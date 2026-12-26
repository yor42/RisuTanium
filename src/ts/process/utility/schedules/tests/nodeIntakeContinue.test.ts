// @vitest-environment node
/**
 * The intake of the record of a run that was asked and went on, and its failure notice. The records are built by the real entry
 * and header builders; the intake, the report events and the scheduled-run notices are real. The page seams are fakes.
 */
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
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
vi.mock('src/ts/alert', () => ({ alertToast: vi.fn() }))
vi.mock('src/ts/toast/toastHost.svelte', () => ({ postToast: vi.fn(), postUndoToast: vi.fn() }))

import { language } from 'src/lang'
import type { SchedAnswer, SchedOutboxPage, SchedOutcomeRow } from 'src/ts/android/schedHost'
import type { RunCommitDeps } from 'src/ts/storage/commitWait'
import type { TokenUsage } from 'src/ts/usage/usageTypes'
import type { Turn } from '../../conversations/conversationModel'
import { newConversationRecord, type WriteResult } from '../../conversations/conversationStore'
import { buildPauseEntry, landingHeader, type LandingInput, type PauseEntry } from '../pausedCall'
import { installRunNotices, resetRunNoticesForTests } from '../runNotices'
import type { FileRow } from '../runContinuation'
import { createScheduleIntake, deliverForIntake, isNodeTextRule, replayNodeText, type IntakeSeams, type ScheduleIntake } from '../scheduleIntake'
import { schedRecordKey } from '../scheduleRecordKey'
import { resetScheduleRunEventsForTests, type ScheduleRunEvent } from '../scheduleRunEvents'

const SLOT = '2026-12-22T08:00'
const SLOT_AT = 1_766_390_400_000
const AT = SLOT_AT + 2000
const KEY = schedRecordKey('r1', SLOT, SLOT_AT, 6)
const USAGE: TokenUsage = { input: 3, output: 4, cacheRead: 0, cacheWrite: 0 }
const ok = <T,>(value: T): SchedAnswer<T> => ({ kind: 'ok', value })

type Stored = { key: string, blob: Record<string, unknown>, needs: string[], body: string, at: number }

let records: Stored[]
let turns: Turn[]
let log: string[]
let usage: unknown[]
let events: ScheduleRunEvent[]
let consumeFails: number
let posted: Array<{ text: string }>
let flushes: Array<() => void>
let servers: unknown[]

function seams(): IntakeSeams {
    let marks = 0
    let committed = 0
    const deps: RunCommitDeps = {
        getMarkCount: () => marks, getCommittedMarkCount: () => committed, afterNextCommit: () => { },
        requestSaveNow: () => { marks += 1; committed = marks }, isStopped: () => false, onStopped: () => () => { },
        setTimer: (callback) => setTimeout(callback, 0) as unknown as number, clearTimer: (handle) => clearTimeout(handle), now: () => Date.now(),
    }
    return {
        host: {
            listOutcomes: async () => ok(records.map((record): SchedOutcomeRow => ({ claimKey: record.key, id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'done', at: record.at }))),
            outboxList: async (): Promise<SchedAnswer<SchedOutboxPage>> => ok({
                items: records.map((record) => ({ key: record.key, state: 'terminal', outcome: 'done', status: 200, blob: JSON.stringify(record.blob), needs: record.needs })),
                next: null,
            }),
            outboxRead: async (key, offset, len) => {
                const bytes = new TextEncoder().encode(records.find((record) => record.key === key)?.body ?? '')
                return ok({ b64: Buffer.from(bytes.subarray(offset, offset + len)).toString('base64'), total: bytes.length })
            },
            outboxConsume: async (key) => {
                log.push('consume')
                if (consumeFails > 0) {
                    consumeFails -= 1
                    return { kind: 'refused', code: 'schedule-outbox-dropped' }
                }
                records = records.filter((record) => record.key !== key)
                return ok({ result: 'removed', flushed: true })
            },
            ack: async () => ok(true),
        },
        now: () => SLOT_AT + 60_000,
        commitDeps: () => deps,
        sealed: () => false,
        restoring: () => false,
        cannotSave: () => null,
        root: () => null,
        stamp: () => ({ known: true, stamp: 's1' }),
        runIds: () => new Set(['r1']),
        saved: (id) => ({ id, record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1 }), mode: 'utility' }, turns: [] }),
        busyOn: () => false,
        importPair: (_id, user, assistant): WriteResult => {
            if (turns.some((turn) => turn.id === assistant.id)) {
                return { ok: false, reason: 'exists' }
            }
            turns.push(user, assistant)
            return { ok: true }
        },
        reload: () => { },
        addUsage: (_id, entry) => { usage.push(entry) },
        replay: replayNodeText,
        acceptsReadRule: isNodeTextRule,
        deliver: (report) => {
            log.push('deliver')
            return deliverForIntake(report)
        },
        emit: (event) => { events.push(event) },
    }
}

const row = (path: string, over: Partial<FileRow> = {}): FileRow => ({ tool: 'folder_write', path, outcome: 'ran', byAnswer: true, ...over })

function entry(rows: FileRow[]): PauseEntry {
    const built = buildPauseEntry({
        blob: {
            v: 1, kind: 'sched', id: 'r1', slot: SLOT, slotAt: SLOT_AT, conversationId: 'c1', stamp: 's1', text: 'ping',
            preset: { id: 'p1', name: 'P' }, format: 'm', readRule: { kind: 'node-text', v: 1, usage: USAGE },
        },
        arm: { hash: 'h'.repeat(64), at: 10 },
        itemAt: 20,
        assistant: '11111111-2222-4333-8444-555555555555',
        call: { name: 'folder_write', url: 'internal:folder', args: { path: 'notes/last.txt', content: 'new' }, pre: 'absent' },
        request: { summary: 'write', kind: 'mutating', view: { action: [], instructionTarget: false, replacement: null, offerAlways: false } },
        report: { ran: 0, policy: 'deny', rows: [], overflow: 0, undo: null },
        external: null,
        run: { asked: rows.length + 1, rounds: 1, covers: 1, rows },
    })
    if (built === null) {
        throw new Error('the entry builder refused')
    }
    return built
}

/** The record the runner lands, as the outbox lists it. */
function record(rows: FileRow[], over: Partial<LandingInput> = {}, body = ''): Stored {
    const header = JSON.parse(landingHeader({
        key: KEY, restoreGen: 0, at: AT, stamp: 's1', entry: entry(rows), outcome: 'ran', ...(body === '' ? {} : { bodyBytes: new TextEncoder().encode(body).length }), ...over,
    })) as { needs: string[], blob: Record<string, unknown>, at: number }
    return { key: KEY, blob: header.blob, needs: header.needs, body, at: header.at }
}

let intake: ScheduleIntake

function listen(): void {
    installRunNotices({
        post: (init) => { posted.push(init as { text: string }) },
        visible: () => true,
        onVisible: () => () => { },
        after: (_ms, fn) => {
            flushes.push(fn)
            return () => { flushes = flushes.filter((each) => each !== fn) }
        },
        nameOf: () => 'ping',
        changesOf: async () => null,
        serversOf: async (report) => { servers.push(report) },
    })
}

async function pass(): Promise<void> {
    await intake.start('visible')
    for (let i = 0; i < 5; i++) {
        await Promise.resolve()
    }
    for (const fn of flushes.splice(0)) {
        fn()
    }
}

beforeEach(() => {
    records = []
    turns = []
    log = []
    usage = []
    events = []
    consumeFails = 0
    posted = []
    flushes = []
    servers = []
    resetRunNoticesForTests()
    resetScheduleRunEventsForTests()
    listen()
    intake = createScheduleIntake(seams())
})

afterEach(() => {
    resetRunNoticesForTests()
    resetScheduleRunEventsForTests()
})

describe('T26 the record of a run that went on', () => {
    test('imports the reply with its steps in order and its usage once', async () => {
        records = [record([row('notes/one.txt'), row('notes/two.txt', { outcome: 'denied', args: undefined })], {}, 'the reply')]
        const first = records

        await pass()

        expect(events).toEqual([])
        expect(turns[1].content).toBe('the reply')
        expect(turns[1].steps).toEqual([
            { name: 'folder_write', summary: 'notes/one.txt', outcome: 'ran' },
            { name: 'folder_write', summary: 'notes/two.txt', outcome: 'denied', reason: 'user' },
            { name: 'folder_write', summary: 'notes/last.txt', outcome: 'ran' },
        ])
        expect(usage).toMatchObject([{ reported: USAGE }])

        records = first
        await pass()
        expect(turns).toHaveLength(2)
        expect(usage).toHaveLength(1)
    })

    test('copies the reason onto the last step', async () => {
        records = [record([row('notes/one.txt')], { noReply: 'rounds' })]
        await pass()
        expect(turns[1].steps?.at(-1)).toEqual({ name: 'folder_write', summary: 'notes/last.txt', outcome: 'ran', noReply: 'rounds' })
        expect(turns[1].steps?.[0]).not.toHaveProperty('noReply')
    })

    const good = { name: 'folder_write', summary: 'notes/a.txt', outcome: 'ran' }
    test.each<[string, (stored: Stored) => void]>([
        ['an empty earlier', (stored) => { stored.blob.earlier = [] }],
        ['an earlier of three', (stored) => { stored.blob.earlier = [good, good, good] }],
        ['an earlier that is no list', (stored) => { stored.blob.earlier = good }],
        ['an earlier with a bad call', (stored) => { stored.blob.earlier = [{ ...good, outcome: 'approved' }] }],
        ['a change that ran without a reason', (stored) => { delete (stored.blob.call as Record<string, unknown>).noReply }],
        ['a reason that is no token', (stored) => { (stored.blob.call as Record<string, unknown>).noReply = 'Server said no' }],
        ['no call', (stored) => { delete stored.blob.call }],
        ['paused-run without paused-call', (stored) => { stored.needs = ['paused-run'] }],
    ])('is held with %s', async (_label, edit) => {
        const stored = record([row('notes/one.txt')], { noReply: 'rounds' })
        edit(stored)
        records = [stored]

        await pass()

        expect(turns).toEqual([])
        expect(log).toEqual([])
        expect(events).toMatchObject([{ kind: 'intake-held', reason: 'parse' }])
    })

    test('imports a reply whose text reads like a server error: a landing record is never taken as a failed reply', async () => {
        const text = 'Error: 500 {"type":"error","error":{"type":"server_error","message":"Overloaded"}}'
        records = [record([row('notes/one.txt')], {}, text)]

        await pass()

        expect(events).toEqual([])
        expect(turns[1].content).toBe(text)
        expect(records).toEqual([])
    })

    test('a denied change with no reply and no reason imports', async () => {
        records = [record([row('notes/one.txt')], { outcome: 'denied', reason: 'expired' })]
        await pass()
        expect(turns[1].steps).toHaveLength(2)
    })
})

describe('T40 the failure notice', () => {
    const failed = { text: language.scheduledRuns.outcomeFailed }

    test.each<[string, Partial<LandingInput>]>([
        ['after Allow', { noReply: 'provider-error' }],
        ['after Deny', { outcome: 'denied', reason: 'user', noReply: 'empty-reply' }],
    ])('shows once %s', async (_label, over) => {
        records = [record([row('notes/one.txt')], over)]

        await pass()
        await pass()

        expect(posted).toMatchObject([failed])
        expect(log).toEqual(['deliver', 'consume'])
        expect(records).toEqual([])
    })

    test.each<[NonNullable<LandingInput['noReply']>, () => string]>([
        ['rounds', () => language.scheduledRuns.outcomeFailedRounds],
        ['tool-errors', () => language.scheduledRuns.outcomeFailedToolErrors],
        ['cap-tokens', () => language.scheduledRuns.outcomeFailedDayLimit],
        ['interrupted', () => language.scheduledRuns.outcomeFailed],
        ['not-delivered', () => language.scheduledRuns.outcomeFailed],
        ['timeout', () => language.scheduledRuns.outcomeFailed],
    ])('reads %s with its own words and looks up no servers', async (noReply, text) => {
        records = [record([], { noReply })]

        await pass()

        expect(posted).toMatchObject([{ text: text() }])
        expect(servers).toEqual([])
    })

    test.each<[string, () => Stored]>([
        ['a reply', () => record([row('notes/one.txt')], {}, 'the reply')],
        ['a stopped run', () => record([], { noReply: 'stopped' })],
        ['a Stop while the next question was stored', () => record([row('notes/one.txt')], { outcome: 'stopped', noReply: 'stopped' })],
        ['the switch off while a later change was made', () => record([row('notes/one.txt')], { noReply: 'stopped' })],
        ['a record of an earlier build', () => {
            const header = JSON.parse(readFileSync(new URL('./fixtures/pause016Record.json', import.meta.url), 'utf-8')) as { needs: string[], at: number, blob: Record<string, unknown> }
            return { key: KEY, needs: header.needs, at: header.at, body: '', blob: { ...header.blob, id: 'r1', slot: SLOT, slotAt: SLOT_AT, stamp: 's1', readRule: { kind: 'node-text', v: 1, usage: null } } }
        }],
    ])('is not shown for %s', async (_label, make) => {
        records = [make()]

        await pass()

        expect(turns).toHaveLength(2)
        expect(records).toEqual([])
        expect(posted).toEqual([])
    })

    test('a record no listener took stays, and the next page shows it', async () => {
        resetRunNoticesForTests()
        resetScheduleRunEventsForTests()
        records = [record([], { noReply: 'rounds' })]

        await pass()

        expect(log).toEqual(['deliver'])
        expect(records).toHaveLength(1)
        expect(events).toMatchObject([{ kind: 'intake-held', reason: 'after-import' }])

        // A new page: its listener is up and the turn is already saved.
        listen()
        intake = createScheduleIntake(seams())
        await pass()

        expect(posted).toMatchObject([{ text: language.scheduledRuns.outcomeFailedRounds }])
        expect(records).toEqual([])
        expect(usage).toHaveLength(1)
    })

    test('a page that lost its consume shows it once and not again after the consume', async () => {
        consumeFails = 1
        records = [record([], { noReply: 'timeout' })]

        await pass()
        await pass()
        await pass()

        expect(posted).toMatchObject([failed])
        expect(records).toEqual([])
    })
})
