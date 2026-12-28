// @vitest-environment happy-dom

/**
 * The intake's settle gate, save gate, classification and ack paths over a host fake and fake page seams (A1-T19 to A1-T30). The
 * intake module is real; the host, the save loop and the conversation store are fakes whose answers the tests script. Mutants
 * the rows turn red: consume without a terminal row, ack before consume, match by claim key, consume before covered, no
 * re-check in the stretch, held row acked, no-success ack removed, record-less ack removed, unknown stamp read as null, stale
 * source ignored, unreadable occurrence acked, usage on `exists`.
 */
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
import type { SchedAnswer, SchedOutboxPage, SchedOutcomeRow } from 'src/ts/android/schedHost'
import type { BaselineStamp } from 'src/ts/storage/store2/baselineStamp'
import type { RunCommitDeps } from 'src/ts/storage/commitWait'
import type { Turn } from '../../conversations/conversationModel'
import { newConversationRecord, type WriteResult } from '../../conversations/conversationStore'
import type { UsageSinkEntry } from 'src/ts/usage/usageCapture'
import {
    createScheduleIntake, deliverForIntake, onIntakeSettled, onStaleScheduleIds, resetScheduleIntakeForTests, type IntakeBlob, type IntakeSeams, type ScheduleIntake,
} from '../scheduleIntake'
import type { HostFailedRun, HostFailureResult } from '../scheduleClaimPort'
import { setReportDrain } from '../scheduleRunEvents'
import type { ScheduleOutcomeReport } from '../scheduleLedger'
import { schedRecordKey } from '../scheduleRecordKey'
import { onScheduleRunEvent, resetScheduleRunEventsForTests, type ScheduleRunEvent } from '../scheduleRunEvents'

const SLOT = '2026-12-19T07:00'
const SLOT_AT = 1_766_000_000_000
const encoder = new TextEncoder()

interface FakeRecord {
    key: string
    state: 'live' | 'unreadable' | 'terminal' | 'incomplete' | 'dead'
    outcome: string | null
    status: number | null
    detail: string | null
    blob: string | null
    body: string
    /** The header's kind and 
eeds, listed only by a Node host. */
    kind?: string
    needs?: unknown[]
}

interface Env {
    rows: SchedOutcomeRow[]
    records: FakeRecord[]
    log: string[]
    reports: ScheduleOutcomeReport[]
    /** Whether a listener takes an offered report (the `deliver` seam's answer). */
    taken: boolean
    events: ScheduleRunEvent[]
    usage: Array<{ conversationId: string, entry: UsageSinkEntry }>
    turns: Turn[]
    sealed: boolean
    restoring: boolean
    cannotSave: 'stopped' | 'parked' | null
    root: object
    stamp: BaselineStamp
    runIds: Set<string>
    conversations: Set<string>
    readOnly: Set<string>
    busy: Set<string>
    marks: number
    committed: number
    commit: boolean
    loop: boolean
    ackAnswer: SchedAnswer<true>
    consumeAnswer: SchedAnswer<{ result: 'removed' | 'absent', flushed: boolean }>
    replayUsage: { input: number, output: number, cacheRead: number, cacheWrite: number } | null
    pageLimit: number
    onReplay: () => void
    listAnswer: 'ok' | 'refused'
    /** What the onRecordReport seam does: report, throw, or (undefined) be absent. */
    report: 'ok' | 'throws' | 'absent'
    reported: Array<{ key: string, blob: IntakeBlob }>
    /** Whether the replayed body says the reply broke off with a server error. */
    replayFailed: boolean
    ledgerAnswer: HostFailureResult
    ledgerRuns: HostFailedRun[]
    drains: Array<readonly string[] | null>
}

let env: Env
let intake: ScheduleIntake

function blobText(over: Record<string, unknown> = {}): string {
    return JSON.stringify({
        v: 1, kind: 'sched', id: 'r1', slot: SLOT, slotAt: SLOT_AT, attempt: 1, arm: { hash: 'H', at: 1 }, stamp: 's1', installId: 'i',
        conversationId: 'c1', preset: { id: 'p1', name: 'P' }, startedAt: SLOT_AT, text: 'ping', format: 'openai',
        readRule: { kind: 'anthropic-stream' }, ...over,
    })
}

const record = (key: string, over: Partial<FakeRecord> = {}): FakeRecord => ({
    key, state: 'terminal', outcome: 'done', status: 200, detail: null, blob: blobText(), body: 'pong', ...over,
})
const row = (claimKey: string, over: Partial<SchedOutcomeRow> = {}): SchedOutcomeRow => ({
    claimKey, id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'done', at: SLOT_AT + 5, ...over,
})
/** The key the host gives the record of one attempt of the default occurrence. */
const attemptKey = (attempt: number): string => schedRecordKey('r1', SLOT, SLOT_AT, attempt)
const ok = <T,>(value: T): SchedAnswer<T> => ({ kind: 'ok', value })

function freshEnv(): Env {
    return {
        rows: [], records: [], log: [], reports: [], taken: true, events: [], usage: [], turns: [], sealed: false, restoring: false, cannotSave: null,
        root: {}, stamp: { known: true, stamp: 's1' }, runIds: new Set(['r1']), conversations: new Set(['c1']), readOnly: new Set(), busy: new Set(),
        marks: 0, committed: 0, commit: true, loop: true, ackAnswer: ok(true), consumeAnswer: ok({ result: 'removed', flushed: true }),
        replayUsage: null, pageLimit: 64, onReplay: () => { }, listAnswer: 'ok', report: 'ok', reported: [],
        replayFailed: false, ledgerAnswer: { ok: true, wrote: true, reports: [] }, ledgerRuns: [], drains: [],
    }
}

function seams(): IntakeSeams {
    const deps: RunCommitDeps = {
        getMarkCount: () => env.marks,
        getCommittedMarkCount: () => env.committed,
        afterNextCommit: () => { },
        // Like the live loop, a request adds a mark before it commits; with no loop it does nothing at all.
        requestSaveNow: () => {
            if (!env.loop) {
                return
            }
            env.marks += 1
            if (env.commit) {
                env.committed = env.marks
            }
        },
        isStopped: () => false,
        onStopped: () => () => { },
        setTimer: (callback) => setTimeout(callback, 0) as unknown as number,
        clearTimer: (handle) => clearTimeout(handle),
        now: () => Date.now(),
    }
    return {
        host: {
            listOutcomes: async () => { env.log.push('listOutcomes'); return ok(env.rows) },
            outboxList: async (cursor, limit): Promise<SchedAnswer<SchedOutboxPage>> => {
                env.log.push('outboxList')
                if (env.listAnswer === 'refused') {
                    return { kind: 'refused', code: 'io' }
                }
                const keys = env.records.map((entry) => entry.key).sort()
                const rest = cursor === null ? keys : keys.filter((key) => key > cursor)
                const page = rest.slice(0, limit ?? 64).slice(0, env.pageLimit)
                const next = rest.length > page.length ? page[page.length - 1] : null
                const items = page.map((key) => {
                    const entry = env.records.find((candidate) => candidate.key === key)!
                    return {
                        key, state: entry.state, blob: entry.blob, outcome: entry.outcome, status: entry.status, detail: entry.detail,
                        ...(entry.kind === undefined ? {} : { kind: entry.kind }), ...(entry.needs === undefined ? {} : { needs: entry.needs }),
                    }
                })
                return ok({ items, next })
            },
            outboxRead: async (key, offset, len) => {
                env.log.push(`read:${key}`)
                const bytes = encoder.encode(env.records.find((entry) => entry.key === key)?.body ?? '')
                const piece = bytes.subarray(offset, offset + len)
                return ok({ b64: btoa(String.fromCharCode(...piece)), total: bytes.length })
            },
            outboxConsume: async (key) => {
                env.log.push(`consume:${key}`)
                if (env.consumeAnswer.kind === 'ok') {
                    env.records = env.records.filter((entry) => entry.key !== key)
                }
                return env.consumeAnswer
            },
            ack: async (keys) => {
                env.log.push(`ack:${keys.join(',')}`)
                if (env.ackAnswer.kind === 'ok') {
                    env.rows = env.rows.filter((candidate) => !keys.includes(candidate.claimKey))
                }
                return env.ackAnswer
            },
        },
        now: () => SLOT_AT + 60_000,
        commitDeps: () => deps,
        sealed: () => env.sealed,
        restoring: () => env.restoring,
        cannotSave: () => env.cannotSave,
        root: () => env.root,
        stamp: () => env.stamp,
        runIds: () => env.runIds,
        saved: (id) => env.conversations.has(id)
            ? { id, record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1 }), mode: env.readOnly.has(id) ? 'future-mode' : 'utility' }, turns: [] }
            : undefined,
        busyOn: (id) => env.busy.has(id),
        importPair: (conversationId, user, assistant): WriteResult => {
            env.log.push('import')
            if (!env.conversations.has(conversationId)) {
                return { ok: false, reason: 'absent' }
            }
            if (env.turns.some((turn) => turn.id === user.id || turn.id === assistant.id)) {
                return { ok: false, reason: 'exists' }
            }
            env.turns.push(user, assistant)
            env.marks += 1
            return { ok: true }
        },
        reload: (id) => { env.log.push(`reload:${id}`) },
        addUsage: (conversationId, entry) => { env.usage.push({ conversationId, entry }) },
        replay: async (_rule, bytes) => {
            env.onReplay()
            const text = new TextDecoder().decode(bytes)
            if (text === 'BROKEN') {
                throw new Error('unreadable stream')
            }
            return { modelText: text, usage: env.replayUsage, ...(env.replayFailed ? { failed: true } : {}) }
        },
        recordFailedRun: async (run) => {
            env.log.push('ledger')
            env.ledgerRuns.push(run)
            return env.ledgerAnswer
        },
        deliver: (report) => {
            if (env.taken) {
                env.reports.push(report)
            }
            return env.taken
        },
        emit: (event) => { env.events.push(event) },
        ...(env.report === 'absent' ? {} : {
            onRecordReport: async (key: string, blob: IntakeBlob) => {
                env.log.push(`report:${key}`)
                env.reported.push({ key, blob })
                if (env.report === 'throws') {
                    throw new Error('cannot show')
                }
            },
        }),
    }
}

const consumed = () => env.log.filter((entry) => entry.startsWith('consume:'))
const acked = () => env.log.filter((entry) => entry.startsWith('ack:'))

beforeEach(() => {
    env = freshEnv()
    intake = createScheduleIntake(seams())
    resetScheduleIntakeForTests()
})

async function runPass(): Promise<void> {
    await intake.start('visible')
}

describe('A1-T20 the settle gate', () => {
    test('a success record with no terminal row is deferred: nothing imported, consumed or acknowledged', async () => {
        env.records = [record('k1')]
        await runPass()
        expect(env.turns).toEqual([])
        expect(consumed()).toEqual([])
        expect(acked()).toEqual([])
        expect(intake.held()).toBe(0)
    })

    test('a record still being written is deferred even with a terminal row', async () => {
        env.rows = [row('ck1')]
        env.records = [record('k1', { state: 'live', outcome: null, status: null })]
        await runPass()
        expect(consumed()).toEqual([])
        expect(acked()).toEqual([])
    })

    test('the occurrence is matched by (id, slot, slotAt), never by claim key', async () => {
        env.rows = [row('claim-key-unlike-the-record-key')]
        env.records = [record('k1')]
        await runPass()
        expect(env.turns.map((turn) => turn.id)).toEqual(['k1/u', 'k1/a'])
        expect(acked()).toEqual(['ack:claim-key-unlike-the-record-key'])
    })

    test('a record of another slot is not the occurrence of the row', async () => {
        env.rows = [row('ck1')]
        env.records = [record('k1', { blob: blobText({ slotAt: SLOT_AT + 1 }) })]
        await runPass()
        expect(env.turns).toEqual([])
        expect(consumed()).toEqual([])
        expect(env.log).not.toContain('import')
    })

    test('success order: import, consume the other records, the V1 record last, then acknowledge', async () => {
        env.rows = [row('ck1')]
        env.records = [
            record('k1', { blob: blobText({ attempt: 1 }), outcome: 'done', status: 503 }),
            record('k2', { blob: blobText({ attempt: 2 }) }),
            record('k3', { blob: blobText({ attempt: 3 }), outcome: 'stopped', status: null }),
        ]
        await runPass()
        const order = env.log.filter((entry) => /^(import|consume|ack)/.test(entry))
        expect(order).toEqual(['import', 'consume:k1', 'consume:k3', 'consume:k2', 'ack:ck1'])
        expect(env.turns.map((turn) => turn.id)).toEqual(['k2/u', 'k2/a'])
    })
})

describe('A1-T21 the save gate', () => {
    test('an import no commit covers is held: nothing consumed, nothing acknowledged', async () => {
        env.commit = false
        env.rows = [row('ck1')]
        env.records = [record('k1')]
        await runPass()
        expect(env.turns).toHaveLength(2)
        expect(consumed()).toEqual([])
        expect(acked()).toEqual([])
        expect(intake.held()).toBe(1)
    })

    test('the next pass finds the pair (exists), waits for the commit, and finishes without a second pair', async () => {
        env.commit = false
        env.replayUsage = { input: 3, output: 4, cacheRead: 0, cacheWrite: 0 }
        env.rows = [row('ck1')]
        env.records = [record('k1')]
        await runPass()
        env.commit = true
        await runPass()
        expect(env.turns).toHaveLength(2)
        expect(env.usage).toHaveLength(1)
        expect(consumed()).toEqual(['consume:k1'])
        expect(acked()).toEqual(['ack:ck1'])
        expect(intake.held()).toBe(0)
    })
})

describe('A1-T21b the save gate without a live loop', () => {
    test('an `exists` pair with no save loop (no-mark) is held not-saved: nothing consumed, nothing acknowledged', async () => {
        env.loop = false
        env.rows = [row('ck1')]
        env.records = [record('k1')]
        env.turns = [
            { id: 'k1/u', role: 'user', content: 'ping', at: SLOT_AT, sched: { id: 'r1', slot: SLOT } },
            { id: 'k1/a', role: 'assistant', content: 'pong', at: SLOT_AT, state: 'done' },
        ]
        await runPass()
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason: 'not-saved' }])
        expect(consumed()).toEqual([])
        expect(acked()).toEqual([])
        expect(intake.held()).toBe(1)
    })
})

describe('A1-T22 the synchronous stretch re-checks', () => {
    test.each([
        ['the seal', () => { env.sealed = true }, 'sealed'],
        ['a restore', () => { env.restoring = true }, 'restore'],
        ['a swapped database root', () => { env.root = {} }, 'root'],
        ['a page that cannot save', () => { env.cannotSave = 'parked' }, 'cannot-save'],
        ['a conversation turned busy', () => { env.busy.add('c1') }, 'busy'],
    ])('%s flipped between the reads and the import blocks the import', async (_name, flip, reason) => {
        env.rows = [row('ck1')]
        env.records = [record('k1')]
        env.onReplay = flip
        await runPass()
        expect(env.turns).toEqual([])
        expect(consumed()).toEqual([])
        expect(acked()).toEqual([])
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason }])
    })

    test('the same checks hold before any read', async () => {
        env.sealed = true
        env.rows = [row('ck1')]
        env.records = [record('k1')]
        await runPass()
        expect(env.log.filter((entry) => entry.startsWith('read:'))).toEqual([])
    })
})

describe('A1-T23 a held occurrence is never consumed or acknowledged', () => {
    test.each([
        ['an unknown stamp', () => { env.stamp = { known: false } }, 'stamp'],
        ['a differing stamp', () => { env.stamp = { known: true, stamp: 'other' } }, 'stamp'],
        ['an id the database holds no run item for', () => { env.runIds = new Set() }, 'id'],
        ['a conversation that is gone', () => { env.conversations.clear() }, 'conversation'],
        ['a read-only conversation', () => { env.readOnly.add('c1') }, 'conversation'],
        ['a busy conversation', () => { env.busy.add('c1') }, 'busy'],
    ])('%s', async (_name, setup, reason) => {
        setup()
        env.rows = [row('ck1')]
        env.records = [record('k1')]
        await runPass()
        expect(env.turns).toEqual([])
        expect(consumed()).toEqual([])
        expect(acked()).toEqual([])
        expect(env.events).toMatchObject([{ kind: 'intake-held', id: 'r1', slot: SLOT, slotAt: SLOT_AT, reason }])
        expect(intake.held()).toBe(1)
    })

    test('a stream the replay cannot read is held', async () => {
        env.rows = [row('ck1')]
        env.records = [record('k1', { body: 'BROKEN' })]
        await runPass()
        expect(consumed()).toEqual([])
        expect(acked()).toEqual([])
        expect(env.events).toMatchObject([{ reason: 'parse' }])
    })

    test('a reply with no text is held, not imported as an empty turn', async () => {
        env.rows = [row('ck1')]
        env.records = [record('k1', { body: '' })]
        await runPass()
        expect(env.turns).toEqual([])
        expect(acked()).toEqual([])
    })

    test('the event is announced once per page life, the count follows each pass', async () => {
        env.stamp = { known: false }
        env.rows = [row('ck1')]
        env.records = [record('k1')]
        await runPass()
        await runPass()
        expect(env.events).toHaveLength(1)
        expect(intake.held()).toBe(1)
        env.stamp = { known: true, stamp: 's1' }
        await runPass()
        expect(intake.held()).toBe(0)
        expect(acked()).toEqual(['ack:ck1'])
    })
})

describe('A1-T24 the no-success path', () => {
    test('failure-only records: the report is delivered, every record consumed, the row acknowledged', async () => {
        env.rows = [row('ck1', { state: 'failed', reason: 'http 500' })]
        env.records = [
            record('k1', { blob: blobText({ attempt: 1 }), outcome: 'done', status: 500 }),
            record('k2', { blob: blobText({ attempt: 2 }), outcome: 'stopped', status: null }),
        ]
        await runPass()
        expect(env.reports).toEqual([{ id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'failed', reason: 'http 500', at: SLOT_AT + 5 }])
        expect(consumed()).toEqual(['consume:k1', 'consume:k2'])
        expect(acked()).toEqual(['ack:ck1'])
        expect(env.turns).toEqual([])
    })

    test('a consume the host refuses leaves the row unacknowledged', async () => {
        env.rows = [row('ck1', { state: 'failed' })]
        env.records = [record('k1', { outcome: 'done', status: 500 })]
        env.consumeAnswer = { kind: 'refused', code: 'io' }
        await runPass()
        expect(acked()).toEqual([])
    })
})

describe('A1-T25 the record-less path and a crash between consume and ack', () => {
    test('a terminal row with no records is offered as a report and acknowledged', async () => {
        env.rows = [row('ck1', { state: 'skipped', reason: 'paused' })]
        await runPass()
        expect(env.reports).toHaveLength(1)
        expect(consumed()).toEqual([])
        expect(acked()).toEqual(['ack:ck1'])
    })

    test('an acknowledgement lost after the consume is made good by the next pass with no second import and one usage count', async () => {
        env.replayUsage = { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 }
        env.rows = [row('ck1')]
        env.records = [record('k1')]
        env.ackAnswer = { kind: 'timeout' }
        await runPass()
        expect(consumed()).toEqual(['consume:k1'])
        env.ackAnswer = ok(true)
        await runPass()
        expect(env.log.filter((entry) => entry === 'import')).toHaveLength(1)
        expect(env.usage).toHaveLength(1)
        expect(env.rows).toEqual([])
    })
})

describe('the no-success ack follows what a listener was told', () => {
    test('T16: a failed row no listener took stays unacknowledged, and the pass counts nothing', async () => {
        env.taken = false
        env.rows = [row('ck1', { state: 'failed', reason: 'http 500' })]
        const count = await intake.start('visible')
        expect(acked()).toEqual([])
        expect(env.rows.map((entry) => entry.claimKey)).toEqual(['ck1'])
        expect(count).toEqual({ held: 0, deferred: 0, unreadable: 0 })
    })

    test('T17: a row of an id the database holds no run item for is acknowledged without being offered', async () => {
        env.runIds = new Set()
        env.rows = [row('ck1', { state: 'failed' })]
        await runPass()
        expect(env.reports).toEqual([])
        expect(acked()).toEqual(['ack:ck1'])
    })

    test('T18: a done row and a success import are acknowledged whether or not a listener takes anything', async () => {
        env.taken = false
        env.rows = [row('ck1', { state: 'done' })]
        await runPass()
        expect(acked()).toEqual(['ack:ck1'])
        env.rows = [row('ck2', { slotAt: SLOT_AT + 1 })]
        env.records = [record('k2', { blob: blobText({ slotAt: SLOT_AT + 1 }) })]
        await runPass()
        expect(env.turns.map((turn) => turn.id)).toEqual(['k2/u', 'k2/a'])
        expect(acked()).toEqual(['ack:ck1', 'ack:ck2'])
    })

    test('T19: a row withheld for want of a listener is shown once on the next pass, then acknowledged', async () => {
        env.taken = false
        env.rows = [row('ck1', { state: 'failed', reason: 'http 500' })]
        env.records = [record('k1', { outcome: 'done', status: 500 })]
        await runPass()
        expect(env.reports).toEqual([])
        expect(acked()).toEqual([])
        env.taken = true
        await runPass()
        expect(env.reports).toEqual([{ id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'failed', reason: 'http 500', at: SLOT_AT + 5 }])
        expect(acked()).toEqual(['ack:ck1'])
        expect(env.rows).toEqual([])
    })

    test('only the rows told or not reportable are acknowledged; the withheld one is re-offered and acknowledged later', async () => {
        env.taken = false
        env.rows = [row('ck1', { state: 'failed' }), row('ck2', { state: 'done' })]
        await runPass()
        expect(acked()).toEqual(['ack:ck2'])
        expect(env.rows.map((entry) => entry.claimKey)).toEqual(['ck1'])
        env.taken = true
        await runPass()
        expect(acked()).toEqual(['ack:ck2', 'ack:ck1'])
    })

    test('T19b: a report shown in one pass whose acknowledgement failed is acknowledged by the next pass with no second event', async () => {
        resetScheduleRunEventsForTests()
        const told: ScheduleRunEvent[] = []
        const off = onScheduleRunEvent((event) => { told.push(event) })
        const production = createScheduleIntake({ ...seams(), deliver: deliverForIntake })
        env.rows = [row('ck1', { state: 'failed', reason: 'http 500' })]
        env.ackAnswer = { kind: 'timeout' }
        await production.start('visible')
        expect(told.filter((event) => event.kind === 'outcome')).toHaveLength(1)
        env.ackAnswer = ok(true)
        await production.start('visible')
        off()
        expect(told.filter((event) => event.kind === 'outcome')).toHaveLength(1)
        expect(acked()).toEqual(['ack:ck1', 'ack:ck1'])
        expect(env.rows).toEqual([])
        resetScheduleRunEventsForTests()
    })

    test('the production adapter is true for a report shown now or earlier and false while no listener takes it', () => {
        resetScheduleRunEventsForTests()
        const report: ScheduleOutcomeReport = { id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'failed', at: SLOT_AT + 5 }
        expect(deliverForIntake(report)).toBe(false)
        const off = onScheduleRunEvent(() => { })
        expect(deliverForIntake(report)).toBe(true)
        expect(deliverForIntake(report)).toBe(true)
        off()
        resetScheduleRunEventsForTests()
    })
})

describe('A1-T26 the stamp fence', () => {
    test('an unknown current stamp holds even a blob stamped null', async () => {
        env.stamp = { known: false }
        env.rows = [row('ck1')]
        env.records = [record('k1', { blob: blobText({ stamp: null }) })]
        await runPass()
        expect(env.turns).toEqual([])
        expect(acked()).toEqual([])
    })

    test('a known null stamp equals a blob stamped null, and differs from a stamped blob', async () => {
        env.stamp = { known: true, stamp: null }
        env.rows = [row('ck1')]
        env.records = [record('k1', { blob: blobText({ stamp: null }) })]
        await runPass()
        expect(acked()).toEqual(['ack:ck1'])
        env.rows = [row('ck2', { slotAt: SLOT_AT + 1 })]
        env.records = [record('k2', { blob: blobText({ stamp: 's1', slotAt: SLOT_AT + 1 }) })]
        await runPass()
        expect(acked()).toEqual(['ack:ck1'])
    })
})

describe('A1-T27 the turn shape', () => {
    test('the user turn carries the schedule marker, the slot time and the record-key id; the assistant turn is done', async () => {
        env.rows = [row('ck1')]
        env.records = [record('rk1')]
        await runPass()
        expect(env.turns[0]).toEqual({ id: 'rk1/u', role: 'user', content: 'ping', at: SLOT_AT, sched: { id: 'r1', slot: SLOT } })
        expect(env.turns[1]).toEqual({ id: 'rk1/a', role: 'assistant', content: 'pong', at: SLOT_AT + 60_000, state: 'done' })
        expect(env.log).toContain('reload:c1')
    })
})

describe('A1-T28 usage', () => {
    test('the stream usage is added once, under the request format as the model label', async () => {
        env.replayUsage = { input: 10, output: 20, cacheRead: 1, cacheWrite: 2 }
        env.rows = [row('ck1')]
        env.records = [record('k1')]
        await runPass()
        expect(env.usage).toEqual([{
            conversationId: 'c1',
            entry: { modelKey: 'openai', reported: { input: 10, output: 20, cacheRead: 1, cacheWrite: 2 }, estimated: null },
        }])
    })

    test('a stream that reported no usage adds none', async () => {
        env.rows = [row('ck1')]
        env.records = [record('k1')]
        await runPass()
        expect(env.usage).toEqual([])
    })
})

describe('A1-T29 stale ids', () => {
    test('an id the database holds no run item for is reported on every pass, whatever happens to its rows', async () => {
        env.runIds = new Set()
        env.rows = [row('ck1', { state: 'skipped' })]
        const seen: string[][] = []
        onStaleScheduleIds((ids) => { seen.push([...ids]) })
        await runPass()
        env.rows = [row('ck1', { state: 'skipped' })]
        env.ackAnswer = { kind: 'timeout' }
        await runPass()
        expect(seen).toEqual([['r1'], ['r1']])
    })

    test('a held record of an unknown id is reported too, and nothing is reported when every id is known', async () => {
        const seen: string[][] = []
        onStaleScheduleIds((ids) => { seen.push([...ids]) })
        env.rows = [row('ck1')]
        env.records = [record('k1')]
        await runPass()
        expect(seen).toEqual([])
        env.runIds = new Set()
        env.rows = [row('ck2', { slotAt: SLOT_AT + 9 })]
        env.records = [record('k2', { blob: blobText({ slotAt: SLOT_AT + 9 }) })]
        await runPass()
        expect(seen).toEqual([['r1']])
    })
})

describe('A1-T30 an unreadable record', () => {
    test('any unreadable record holds the occurrence: nothing consumed, nothing acknowledged, even beside a V1 record', async () => {
        env.rows = [row('ck1')]
        env.records = [
            record(attemptKey(1), { blob: null, state: 'unreadable', outcome: null, status: null }),
            record('k2', { blob: blobText({ attempt: 2 }) }),
        ]
        await runPass()
        expect(env.turns).toEqual([])
        expect(consumed()).toEqual([])
        expect(acked()).toEqual([])
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason: 'unreadable' }])
        expect(intake.held()).toBe(1)
    })

    test('a done row whose V1 record is listed unreadable is held, then imported and acknowledged once when it reads', async () => {
        env.rows = [row('ck1')]
        const keyOne = attemptKey(1)
        env.records = [record(keyOne, { blob: null, state: 'unreadable', outcome: null, status: null })]
        await runPass()
        expect(acked()).toEqual([])
        expect(consumed()).toEqual([])
        expect(env.turns).toEqual([])
        expect(intake.held()).toBe(1)
        env.records = [record(keyOne)]
        await runPass()
        expect(env.turns.map((turn) => turn.id)).toEqual([`${keyOne}/u`, `${keyOne}/a`])
        expect(consumed()).toEqual([`consume:${keyOne}`])
        expect(acked()).toEqual(['ack:ck1'])
        expect(intake.held()).toBe(0)
    })

    test('a no-success occurrence beside an unreadable attempt is not acknowledged', async () => {
        env.rows = [row('ck1', { state: 'failed', reason: 'http 500' })]
        env.records = [
            record('k1', { blob: blobText({ attempt: 1 }), outcome: 'done', status: 500 }),
            record(attemptKey(2), { blob: null, state: 'unreadable', outcome: null, status: null }),
        ]
        await runPass()
        expect(consumed()).toEqual([])
        expect(acked()).toEqual([])
        expect(env.reports).toEqual([])
        expect(intake.held()).toBe(1)
    })

    test('an unreadable listing under no attempt key of any occurrence stays a stray and does not block a record-less row', async () => {
        env.rows = [row('ck1', { state: 'skipped' })]
        env.records = [record('not-a-record-key', { state: 'unreadable', blob: null, outcome: null, status: null })]
        await runPass()
        expect(acked()).toEqual(['ack:ck1'])
        expect(consumed()).toEqual([])
        expect(intake.held()).toBe(1)
    })

    test('an unreadable record whose blob names no occurrence is counted as held and never touched', async () => {
        env.records = [record('k1', { state: 'unreadable', blob: null, outcome: null, status: null })]
        await runPass()
        expect(consumed()).toEqual([])
        expect(intake.held()).toBe(1)
    })
})

describe('the chain, paging and the subscribers', () => {
    test('a pass started while one runs makes it run again, and both starters settle with the chain', async () => {
        const first = intake.start('boot')
        const second = intake.start('visible')
        await Promise.all([first, second])
        expect(env.log.filter((entry) => entry === 'listOutcomes')).toHaveLength(2)
    })

    test('every outbox page is read', async () => {
        env.pageLimit = 1
        env.rows = [row('ck1')]
        env.records = [
            record('k1', { blob: blobText({ attempt: 1 }), outcome: 'done', status: 500 }),
            record('k2', { blob: blobText({ attempt: 2 }), outcome: 'stopped', status: null }),
            record('k3', { blob: blobText({ attempt: 3 }), outcome: 'stopped', status: null }),
        ]
        await runPass()
        expect(consumed()).toEqual(['consume:k1', 'consume:k2', 'consume:k3'])
    })

    test('a refused listing ends the pass with nothing consumed or acknowledged', async () => {
        env.listAnswer = 'refused'
        env.rows = [row('ck1', { state: 'skipped' })]
        await runPass()
        expect(acked()).toEqual([])
        expect(env.reports).toEqual([])
    })

    test('intake-settled subscribers run after a pass that acknowledged a row, and not after one that did not', async () => {
        const settled = vi.fn()
        onIntakeSettled(settled)
        await runPass()
        expect(settled).not.toHaveBeenCalled()
        env.rows = [row('ck1', { state: 'skipped' })]
        await runPass()
        expect(settled).toHaveBeenCalledTimes(1)
    })

    test('a throwing subscriber does not stop the pass', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => { })
        onIntakeSettled(() => { throw new Error('subscriber') })
        env.rows = [row('ck1', { state: 'skipped' })]
        await expect(runPass()).resolves.toBeUndefined()
    })
})

describe('T-B1 the count a pass resolves with: replies held outside the database', () => {
    const zero = { held: 0, deferred: 0, unreadable: 0 }
    const refusedAnswer = { kind: 'refused', code: 'io' } as const

    test.each([
        ['a success record whose conversation is gone is held before any write', () => {
            env.conversations.clear()
            env.rows = [row('ck1')]
            env.records = [record('k1')]
        }, { held: 1, deferred: 0, unreadable: 0 }],
        ['an unreadable record of an occurrence with a row is counted unreadable', () => {
            env.rows = [row('ck1')]
            env.records = [record(attemptKey(1), { blob: null, state: 'unreadable', outcome: null, status: null })]
        }, { held: 0, deferred: 0, unreadable: 1 }],
        ['a stray record is counted unreadable', () => {
            env.records = [record('k1', { state: 'unreadable', blob: null, outcome: null, status: null })]
        }, { held: 0, deferred: 0, unreadable: 1 }],
        ['a readable record with no row is deferred', () => {
            env.records = [record('k1')]
        }, { held: 0, deferred: 1, unreadable: 0 }],
        ['a live record beside a row is deferred', () => {
            env.rows = [row('ck1')]
            env.records = [record('k1', { state: 'live', outcome: null, status: null })]
        }, { held: 0, deferred: 1, unreadable: 0 }],
    ])('counted: %s', async (_name, arrange, expected) => {
        arrange()
        expect(await intake.start('boot')).toEqual(expected)
    })

    test.each([
        ['the acknowledgement is refused after a covered import', () => {
            env.ackAnswer = refusedAnswer
            env.rows = [row('ck1')]
            env.records = [record('k1')]
        }],
        ['the acknowledgement is refused on a record-less occurrence', () => {
            env.ackAnswer = refusedAnswer
            env.rows = [row('ck1', { state: 'skipped' })]
        }],
        ['the consume is refused after a covered import', () => {
            env.consumeAnswer = refusedAnswer
            env.rows = [row('ck1')]
            env.records = [record('k1')]
        }],
        ['the consume is refused on a no-success occurrence', () => {
            env.consumeAnswer = refusedAnswer
            env.rows = [row('ck1', { state: 'failed', reason: 'http 500' })]
            env.records = [record('k1', { outcome: 'done', status: 500 })]
        }],
        ['the import is written but no commit covers it', () => {
            env.commit = false
            env.rows = [row('ck1')]
            env.records = [record('k1')]
        }],
    ])('not counted: %s', async (_name, arrange) => {
        arrange()
        expect(await intake.start('boot')).toEqual(zero)
    })

    test('a counted pass followed by a pass that cannot list resolves null, not the earlier count', async () => {
        env.records = [record('k1')]
        expect(await intake.start('boot')).toEqual({ held: 0, deferred: 1, unreadable: 0 })
        env.listAnswer = 'refused'
        expect(await intake.start('boot')).toBeNull()
    })

    test('a start during a running pass resolves with the count of the pass that re-ran', async () => {
        env.rows = [row('ck1')]
        env.records = [record('k1')]
        let second: Promise<unknown> | null = null
        env.onReplay = () => {
            env.onReplay = () => { }
            env.sealed = true
            env.rows = []
            env.records = []
            second = intake.start('visible')
        }
        const first = await intake.start('boot')
        expect(first).toEqual(zero)
        expect(await second).toEqual(zero)
        expect(intake.held()).toBe(0)
    })
})

describe('T3b-35 the exception-report occurrence (the report branch of the intake)', () => {
    const TOOLS = { ran: 1, policy: 'deny', exceptions: [{ tool: 'folder_delete', cap: 'folder-delete', outcome: 'denied', reason: 'class', n: 1 }] }
    const reportRecord = (key: string, over: Partial<FakeRecord> = {}): FakeRecord => record(key, {
        kind: 'exception-report', needs: ['tool-outcomes'], body: '', blob: blobText({ tools: TOOLS, readRule: undefined }), ...over,
    })
    const quiet = (): string[] => env.log.filter((entry) => !entry.startsWith('listOutcomes') && !entry.startsWith('outboxList'))

    test('the report is shown, then every record consumed, then the row acknowledged; nothing is imported, no verdict report is offered', async () => {
        env.rows = [row('ck1', { state: 'failed', reason: 'timeout' })]
        env.records = [reportRecord(attemptKey(1))]
        await runPass()
        expect(quiet()).toEqual([`report:${attemptKey(1)}`, `consume:${attemptKey(1)}`, 'ack:ck1'])
        expect(env.turns).toEqual([])
        expect(env.reports).toEqual([])
        expect(env.events).toEqual([])
        expect(env.reported[0].blob.tools).toEqual(TOOLS)
    })

    test('a report that cannot be shown holds the occurrence as after-import: nothing consumed, nothing acknowledged', async () => {
        env.report = 'throws'
        intake = createScheduleIntake(seams())
        env.rows = [row('ck1', { state: 'failed', reason: 'timeout' })]
        env.records = [reportRecord(attemptKey(1))]
        await runPass()
        expect(consumed()).toEqual([])
        expect(acked()).toEqual([])
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason: 'after-import' }])
    })

    test('a host with no report seam holds the record (needs) and never consumes it', async () => {
        env.report = 'absent'
        intake = createScheduleIntake(seams())
        env.rows = [row('ck1', { state: 'failed' })]
        env.records = [reportRecord(attemptKey(1))]
        await runPass()
        expect(consumed()).toEqual([])
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason: 'needs' }])
    })

    test('a record that needs a token this build does not know is held, report or reply', async () => {
        env.rows = [row('ck1', { state: 'failed' })]
        env.records = [reportRecord(attemptKey(1), { needs: ['tool-outcomes', 'future-token'] })]
        await runPass()
        expect(consumed()).toEqual([])
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason: 'needs' }])
        env.log = []
        env.events = []
        intake = createScheduleIntake(seams())
        env.rows = [row('ck1')]
        env.records = [record(attemptKey(1), { needs: ['future-token'] })]
        await runPass()
        expect(env.turns).toEqual([])
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason: 'needs' }])
    })

    test('a reply that needs only the known token is imported', async () => {
        env.rows = [row('ck1')]
        env.records = [record(attemptKey(1), { needs: ['tool-outcomes'] })]
        await runPass()
        expect(env.turns).toHaveLength(2)
        expect(consumed()).toEqual([`consume:${attemptKey(1)}`])
    })

    test('an exception-report beside a reply record is a mixed occurrence: held unreadable, nothing consumed', async () => {
        env.rows = [row('ck1')]
        env.records = [reportRecord(attemptKey(1)), record(attemptKey(2))]
        await runPass()
        expect(consumed()).toEqual([])
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason: 'unreadable' }])
    })

    test('the blob carries tools only when the record does (a tool-free blob keeps exactly its S3a-2 keys)', async () => {
        env.rows = [row('ck1')]
        env.records = [record(attemptKey(1))]
        const seen: IntakeBlob[] = []
        intake = createScheduleIntake({ ...seams(), afterImport: (_key, blob) => { seen.push(blob) } })
        await runPass()
        expect(Object.keys(seen[0]).sort()).toEqual(['conversationId', 'format', 'id', 'preset', 'readRule', 'slot', 'slotAt', 'stamp', 'text'])
        env.turns = []
        env.rows = [row('ck1')]
        env.records = [record(attemptKey(1), { blob: blobText({ tools: { opaque: [1, 2] } }) })]
        await runPass()
        expect(seen[1].tools).toEqual({ opaque: [1, 2] })
    })
})

describe('a scheduled reply the provider left unfinished', () => {
    /** The seams of the file, with a replay that says the stored body ended unfinished. */
    const unfinishedIntake = (): ScheduleIntake => {
        const base = seams()
        return createScheduleIntake({ ...base, replay: async (rule, bytes) => ({ ...await base.replay(rule, bytes), unfinished: true }) })
    }
    beforeEach(() => {
        resetScheduleRunEventsForTests()
        setReportDrain(async (ids) => { env.drains.push(ids) })
    })
    afterEach(() => {
        setReportDrain(null)
        resetScheduleRunEventsForTests()
    })

    test('with words it imports as stopped, consumed and acknowledged in the usual order', async () => {
        env.replayUsage = { input: 3, output: 4, cacheRead: 0, cacheWrite: 0 }
        env.rows = [row('ck1')]
        env.records = [record('k1', { blob: blobText({ attempt: 1 }), status: 503 }), record('k2', { blob: blobText({ attempt: 2 }) })]
        intake = unfinishedIntake()
        await runPass()
        expect(env.turns).toMatchObject([{ id: 'k2/u' }, { id: 'k2/a', content: 'pong', state: 'stopped' }])
        expect(env.usage).toHaveLength(1)
        expect(env.ledgerRuns).toEqual([])
        expect(env.log.filter((entry) => /^(import|ledger|consume|ack)/.test(entry))).toEqual(['import', 'consume:k1', 'consume:k2', 'ack:ck1'])
    })

    test.each([['no text', ''], ['blank text', ' \n\n ']])('with %s it is a failed run and imports nothing', async (_name, body) => {
        env.replayUsage = { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 }
        env.rows = [row('ck1')]
        env.records = [record('k1', { body })]
        intake = unfinishedIntake()
        await runPass()
        expect(env.turns).toEqual([])
        expect(env.usage).toEqual([])
        expect(env.ledgerRuns).toEqual([{ id: 'r1', slot: SLOT, slotAt: SLOT_AT, at: SLOT_AT + 5 }])
        expect(env.log.filter((entry) => /^(import|ledger|consume|ack)/.test(entry))).toEqual(['ledger', 'consume:k1', 'ack:ck1'])
    })

    test('a finished reply stays done', async () => {
        env.rows = [row('ck1')]
        env.records = [record('k1')]
        await runPass()
        expect(env.turns[1]).toMatchObject({ id: 'k1/a', state: 'done' })
    })
})

describe('a scheduled reply that broke off with a server error', () => {
    beforeEach(() => {
        resetScheduleRunEventsForTests()
        setReportDrain(async (ids) => { env.drains.push(ids) })
    })
    afterEach(() => {
        setReportDrain(null)
        resetScheduleRunEventsForTests()
    })
    const displaced: ScheduleOutcomeReport = { id: 'r1', slot: 'older', slotAt: 1, state: 'failed', reason: 'late', at: 2 }

    test('T18: nothing is imported; the failure is written, then every record is consumed, then the row is acknowledged', async () => {
        env.replayFailed = true
        env.replayUsage = { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 }
        env.rows = [row('ck1')]
        env.records = [record('k1', { blob: blobText({ attempt: 1 }), status: 503 }), record('k2', { blob: blobText({ attempt: 2 }) })]
        await runPass()
        expect(env.turns).toEqual([])
        expect(env.usage).toEqual([])
        expect(env.ledgerRuns).toEqual([{ id: 'r1', slot: SLOT, slotAt: SLOT_AT, at: SLOT_AT + 5 }])
        expect(env.log.filter((entry) => /^(import|ledger|consume|ack)/.test(entry))).toEqual(['ledger', 'consume:k1', 'consume:k2', 'ack:ck1'])
        expect(env.drains).toEqual([['r1']])
    })

    test('a failure that was already written asks for no drain and is still consumed and acknowledged', async () => {
        env.replayFailed = true
        env.ledgerAnswer = { ok: true, wrote: false, reports: [] }
        env.rows = [row('ck1')]
        env.records = [record('k1')]
        await runPass()
        expect(env.drains).toEqual([])
        expect(consumed()).toEqual(['consume:k1'])
        expect(acked()).toEqual(['ack:ck1'])
    })

    test('a report the ledger could not keep is offered to the listeners', async () => {
        env.replayFailed = true
        env.ledgerAnswer = { ok: true, wrote: false, reports: [displaced] }
        env.rows = [row('ck1')]
        env.records = [record('k1')]
        await runPass()
        expect(env.reports).toEqual([displaced])
        expect(acked()).toEqual(['ack:ck1'])
    })

    test('a row that is not done is not written; its own report is offered as before', async () => {
        env.replayFailed = true
        env.rows = [row('ck1', { state: 'failed', reason: 'http 500' })]
        env.records = [record('k1')]
        await runPass()
        expect(env.ledgerRuns).toEqual([])
        expect(env.turns).toEqual([])
        expect(env.reports).toMatchObject([{ state: 'failed', reason: 'http 500' }])
        expect(acked()).toEqual(['ack:ck1'])
    })

    test('T20: a refused write holds the occurrence; the pass after a write consumes it and drains once', async () => {
        env.replayFailed = true
        env.ledgerAnswer = { ok: false, reason: 'sealed' }
        env.rows = [row('ck1')]
        env.records = [record('k1')]
        await runPass()
        expect(env.turns).toEqual([])
        expect(consumed()).toEqual([])
        expect(acked()).toEqual([])
        expect(env.drains).toEqual([])
        expect(intake.held()).toBe(1)
        env.ledgerAnswer = { ok: true, wrote: true, reports: [] }
        await runPass()
        expect(env.drains).toEqual([['r1']])
        expect(consumed()).toEqual(['consume:k1'])
        expect(acked()).toEqual(['ack:ck1'])
    })

    test('a host with no ledger seam holds the occurrence', async () => {
        env.replayFailed = true
        env.rows = [row('ck1')]
        env.records = [record('k1')]
        intake = createScheduleIntake({ ...seams(), recordFailedRun: undefined })
        await runPass()
        expect(env.turns).toEqual([])
        expect(consumed()).toEqual([])
        expect(acked()).toEqual([])
    })
})
