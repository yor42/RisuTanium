// @vitest-environment node

/**
 * The Node intake (S3a-2 stage 6): the dead discard under a proven current tree (N-4a..h), the Node read rule, replay, `needs`
 * and `afterImport` seams (N-8), and the Node host against the real `server/node/server.cjs` outbox (records appended by the
 * runner key through the page's transport, read and consumed by the attended key). The intake core is real; the page seams are
 * fakes whose answers each test scripts.
 *
 * The landing record of a waiting call is built by the real entry and header builders, stored by the real pause routes and
 * imported by the real intake into a real conversation.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const dbRef = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))
const tombstoned = vi.hoisted(() => ({ ids: new Set<string>() }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: dbRef, selIdState: { selId: -1 } }))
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
const toasts = vi.hoisted(() => ({ posted: [] as Array<Record<string, unknown>>, reportFails: false, reportCalls: [] as string[] }))
vi.mock('src/ts/toast/toastHost.svelte', () => ({
    postToast: (init: Record<string, unknown>) => { toasts.posted.push(init); return 1 },
    postUndoToast: (init: Record<string, unknown>) => { toasts.posted.push(init); return 1 },
}))
// The real report reader, behind a switch that makes it fail, so a tool-free import that wrongly reaches it is seen.
vi.mock('../scheduleToolReport', async (importOriginal) => {
    const real = await importOriginal<typeof import('../scheduleToolReport')>()
    return {
        ...real,
        reportRecord: (key: string, blob: unknown) => {
            toasts.reportCalls.push(key)
            if (toasts.reportFails) {
                throw new Error('report module failed')
            }
            return real.reportRecord(key, blob as Parameters<typeof real.reportRecord>[1])
        },
    }
})
vi.mock('../../conversations/conversationStore', async (importOriginal) => ({
    ...await importOriginal<typeof import('../../conversations/conversationStore')>(),
    isConversationTombstoned: (id: string) => tombstoned.ids.has(id),
}))
import type { SchedAnswer, SchedOutboxPage, SchedOutcomeRow } from 'src/ts/android/schedHost'
import type { BaselineStamp } from 'src/ts/storage/store2/baselineStamp'
import type { RunCommitDeps } from 'src/ts/storage/commitWait'
import type { TokenUsage } from 'src/ts/usage/usageTypes'
import { boundAssistantTurn, turnBytes, type Step, type Turn } from '../../conversations/conversationModel'
import { importScheduledPair, newConversationRecord, type WriteResult } from '../../conversations/conversationStore'
import { startNodeServer, type NodeServerFixture } from 'src/ts/storage/tests/nodeServerFixture'
import { alertToast } from 'src/ts/alert'
import { FAST_RUNNER_POLL, createKeyPair, loginAndPair } from 'src/ts/storage/tests/nodeScheduleKeys'
import { language } from 'src/lang'
import { createNodeIntakeHost, goneOfOnPage, nodeIntakeSeams } from '../nodeIntakeHost'
import { toolReasonText } from '../runCopy'
import { exceptionReportHeader, schedRunId, toolsMember, type ToolsReport } from '../schedTools'
import { scheduledReplyRun } from '../scheduleToolReport'
import { outboxAppend, pauseCreate, pauseFinish, setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { buildPauseEntry, landingHeader, type LandingInput, type PauseEntry } from '../pausedCall'
import { createScheduleIntake, isNodeTextRule, replayNodeText, type IntakeBlob, type IntakeSeams, type ScheduleIntake } from '../scheduleIntake'
import { schedRecordKey } from '../scheduleRecordKey'
import { withSteps, type RunSteps } from '../schedSteps'
import type { ScheduleRunEvent } from '../scheduleRunEvents'

const SLOT = '2026-12-22T08:00'
const SLOT_AT = 1_766_390_400_000
const KEY = schedRecordKey('r1', SLOT, SLOT_AT, 1)
const encoder = new TextEncoder()
const ok = <T,>(value: T): SchedAnswer<T> => ({ kind: 'ok', value })
const USAGE: TokenUsage = { input: 3, output: 4, cacheRead: 0, cacheWrite: 0 }

interface Env {
    log: string[]
    records: Array<{ key: string, blob: string, body: string, needs?: unknown[], kind?: string }>
    runIds: Set<string>
    conversations: Set<string>
    /** What `goneOf` answers; scripted per test. */
    gone: 'schedule' | 'conversation' | null
    /** What the proof answers: the judge runs (current), or the tree is not proven current. */
    proof: 'current' | 'not-current' | 'dead-then-alive'
    proofCalls: number
    afterImportFails: boolean
    consumeFails: number
    turns: Turn[]
    events: ScheduleRunEvent[]
    usage: unknown[]
    root: object
}

let env: Env
let intake: ScheduleIntake

const blobText = (over: Record<string, unknown> = {}): string => JSON.stringify({
    v: 1, kind: 'sched', id: 'r1', slot: SLOT, slotAt: SLOT_AT, conversationId: 'c1', stamp: 's1', text: 'ping',
    preset: { id: 'p1', name: 'P' }, format: 'm', readRule: { kind: 'node-text', v: 1, usage: USAGE }, ...over,
})

function freshEnv(): Env {
    return {
        log: [], records: [{ key: KEY, blob: blobText(), body: 'pong' }], runIds: new Set(['r1']), conversations: new Set(['c1']), gone: null,
        proof: 'current', proofCalls: 0, afterImportFails: false, consumeFails: 0, turns: [], events: [], usage: [], root: {},
    }
}

function nodeSeams(over: Partial<IntakeSeams> = {}): IntakeSeams {
    let marks = 0
    let committed = 0
    const deps: RunCommitDeps = {
        getMarkCount: () => marks, getCommittedMarkCount: () => committed, afterNextCommit: () => { },
        // Like the live loop, a save request adds a mark and the commit covers it.
        requestSaveNow: () => { marks += 1; committed = marks }, isStopped: () => false, onStopped: () => () => { },
        setTimer: (callback) => setTimeout(callback, 0) as unknown as number, clearTimer: (handle) => clearTimeout(handle), now: () => Date.now(),
    }
    const seams: IntakeSeams = {
        host: {
            listOutcomes: async () => {
                const rows: SchedOutcomeRow[] = env.records.map((entry) => ({ claimKey: entry.key, id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'done', at: SLOT_AT }))
                return ok(rows)
            },
            outboxList: async (): Promise<SchedAnswer<SchedOutboxPage>> => ok({
                items: env.records.map((entry) => ({ key: entry.key, state: 'terminal', outcome: 'done', status: 200, blob: entry.blob, ...(entry.needs === undefined ? {} : { needs: entry.needs }), ...(entry.kind === undefined ? {} : { kind: entry.kind }) })),
                next: null,
            }),
            outboxRead: async (key, offset, len) => {
                const bytes = encoder.encode(env.records.find((entry) => entry.key === key)?.body ?? '')
                return ok({ b64: Buffer.from(bytes.subarray(offset, offset + len)).toString('base64'), total: bytes.length })
            },
            outboxConsume: async (key) => {
                env.log.push(`consume:${key}`)
                if (env.consumeFails > 0) {
                    env.consumeFails -= 1
                    return { kind: 'refused', code: 'schedule-outbox-dropped' }
                }
                env.records = env.records.filter((entry) => entry.key !== key)
                return ok({ result: 'removed', flushed: true })
            },
            ack: async () => { env.log.push('ack'); return ok(true) },
        },
        now: () => SLOT_AT + 60_000,
        commitDeps: () => deps,
        sealed: () => false,
        restoring: () => false,
        cannotSave: () => null,
        root: () => env.root,
        stamp: (): BaselineStamp => ({ known: true, stamp: 's1' }),
        runIds: () => env.runIds,
        saved: (id) => env.conversations.has(id)
            ? { id, record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1 }), mode: 'utility' }, turns: [] }
            : undefined,
        busyOn: () => false,
        importPair: (_id, user, assistant): WriteResult => {
            env.log.push('import')
            env.turns.push(user, assistant)
            return { ok: true }
        },
        reload: () => { },
        addUsage: (_id, entry) => { env.usage.push(entry) },
        replay: replayNodeText,
        deliver: () => true,
        emit: (event) => { env.events.push(event) },
        acceptsReadRule: isNodeTextRule,
        afterImport: async (key) => {
            env.log.push(`afterImport:${key}`)
            if (env.afterImportFails) {
                throw new Error('refused')
            }
        },
        onRecordReport: async (key) => {
            env.log.push(`report:${key}`)
        },
        proveDead: async (judge) => {
            env.proofCalls += 1
            env.log.push('prove')
            if (env.proof === 'not-current') {
                return { current: false }
            }
            if (env.proof === 'dead-then-alive') {
                env.gone = null
            }
            return { current: true, value: judge() }
        },
        goneOf: () => env.gone,
        discardDead: (notice) => { env.log.push(`notice:${notice.gone}`) },
    }
    return { ...seams, ...over }
}

beforeEach(() => {
    env = freshEnv()
    toasts.posted = []
    toasts.reportFails = false
    toasts.reportCalls = []
    tombstoned.ids.clear()
    dbRef.db = {}
    intake = createScheduleIntake(nodeSeams())
})

const consumed = (): string[] => env.log.filter((entry) => entry.startsWith('consume:'))

describe('N-8 the Node read rule, replay, needs and afterImport seams', () => {
    test('a node-text record imports as UTF-8 with the rule usage, afterImport runs before the consume', async () => {
        env.records = [{ key: KEY, blob: blobText(), body: 'café ☕' }]
        await intake.start('visible')
        expect(env.turns.map((turn) => turn.content)).toEqual(['ping', 'café ☕'])
        expect(env.usage).toMatchObject([{ reported: USAGE }])
        expect(env.log).toEqual(['import', `afterImport:${KEY}`, `consume:${KEY}`, 'ack'])
    })

    test.each([[true, 'stopped'], [undefined, 'done'], ['yes', 'done']])('a record whose unfinished member is %s stores the reply as %s', async (unfinished, state) => {
        env.records = [{ key: KEY, blob: blobText({ unfinished }), body: 'words' }]
        await intake.start('visible')
        expect(env.turns[1]).toMatchObject({ role: 'assistant', content: 'words', state })
        expect(consumed()).toEqual([`consume:${KEY}`])
    })

    test('an afterImport that fails holds the occurrence: nothing consumed', async () => {
        env.afterImportFails = true
        await intake.start('visible')
        expect(consumed()).toEqual([])
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason: 'after-import' }])
    })

    test('a body that is not valid UTF-8 is held, not imported with replacement characters', async () => {
        await expect(replayNodeText({ kind: 'node-text', v: 1, usage: null }, Uint8Array.from([0xff, 0xfe]))).rejects.toThrow()
    })

    test('a stream rule is not a node-text rule, and a node-text rule is not accepted without the seam (Android, T3-26)', async () => {
        expect(isNodeTextRule({ kind: 'anthropic-stream' })).toBe(false)
        expect(isNodeTextRule({ kind: 'node-text', v: 2, usage: null })).toBe(false)
        expect(isNodeTextRule({ kind: 'node-text', v: 1, usage: { input: 1 } })).toBe(false)
        const { acceptsReadRule: _a, proveDead: _p, goneOf: _g, discardDead: _d, afterImport: _i, ...android } = nodeSeams()
        intake = createScheduleIntake(android)
        await intake.start('visible')
        expect(env.turns).toEqual([])
        expect(consumed()).toEqual([])
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason: 'parse' }])
    })

    test('a record that needs something is held: never imported, consumed or discarded', async () => {
        env.records = [{ key: KEY, blob: blobText(), body: 'pong', needs: ['tool'] }]
        env.gone = 'schedule'
        env.runIds = new Set()
        await intake.start('visible')
        expect(env.turns).toEqual([])
        expect(consumed()).toEqual([])
        expect(env.proofCalls).toBe(0)
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason: 'needs' }])
    })
})

describe('T3b-35 the exception-report listing on the Node page', () => {
    test('a listed exception-report is reported then consumed: never held as needs, never imported', async () => {
        env.records = [{ key: KEY, blob: blobText({ tools: { ran: 0, policy: 'deny', exceptions: [] } }), body: '', needs: ['tool-outcomes'], kind: 'exception-report' }]
        await intake.start('visible')
        expect(env.log).toEqual([`report:${KEY}`, `consume:${KEY}`, 'ack'])
        expect(env.turns).toEqual([])
        expect(env.events).toEqual([])
    })

    test('older-build fixture: a build that knows no token and no kind holds both the reply and the report (CG, passes before and after)', async () => {
        const { onRecordReport: _r, ...older } = nodeSeams()
        intake = createScheduleIntake(older)
        env.records = [{ key: KEY, blob: blobText(), body: '', needs: ['future-token'], kind: 'exception-report' }]
        await intake.start('visible')
        expect(consumed()).toEqual([])
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason: 'needs' }])
    })

    test('a reply that needs the known token is imported, a reply that needs another is held', async () => {
        env.records = [{ key: KEY, blob: blobText(), body: 'pong', needs: ['tool-outcomes'] }]
        await intake.start('visible')
        expect(env.turns).toHaveLength(2)
        env = freshEnv()
        intake = createScheduleIntake(nodeSeams())
        env.records = [{ key: KEY, blob: blobText(), body: 'pong', needs: ['tool-outcomes', 'other'] }]
        await intake.start('visible')
        expect(env.turns).toEqual([])
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason: 'needs' }])
    })
})

describe('T4 a reply that reports picked servers', () => {
    test('a listed reply naming both tokens is imported and its turn keeps the summary', async () => {
        const external = { v: 1, servers: [{ name: 'Search', calls: 1, failed: 0, bytes: 2048, tools: [{ name: 'find', calls: 1, failed: 0 }] }] }
        env.records = [{ key: KEY, blob: blobText({ external }), body: 'pong', needs: ['tool-outcomes', 'external-transfer'] }]
        await intake.start('visible')
        expect(env.events).toEqual([])
        expect(env.turns).toHaveLength(2)
        expect(env.turns[1].external).toEqual(external)
    })
})

describe('T31 what of a reported member is kept', () => {
    const summaryUnreadable = vi.fn()
    const imported = async (external: unknown): Promise<Turn> => {
        env = freshEnv()
        intake = createScheduleIntake(nodeSeams({ summaryUnreadable }))
        env.records = [{ key: KEY, blob: blobText({ external }), body: 'pong', needs: ['external-transfer'] }]
        await intake.start('visible')
        return env.turns[1]
    }
    const server = { name: 'Search', calls: 1, failed: 0, bytes: 10 }

    test.each([
        ['is not a member', 'nope'],
        ['has another version', { v: 2, servers: [] }],
        ['has a negative count', { v: 1, servers: [{ ...server, calls: -1 }] }],
        ['has a reason that is not a short token', { v: 1, servers: [{ ...server, why: 'Server said: no' }] }],
        ['has too many servers', { v: 1, servers: Array.from({ length: 65 }, () => server) }],
        ['has too many tool rows', { v: 1, servers: [{ ...server, tools: Array.from({ length: 17 }, () => ({ name: 't', calls: 1, failed: 0 })) }] }],
    ])('a member that %s imports the reply without a summary and says so', async (_label, external) => {
        summaryUnreadable.mockClear()
        const turn = await imported(external)
        expect(turn.content).toBe('pong')
        expect(turn).not.toHaveProperty('external')
        expect(summaryUnreadable).toHaveBeenCalledTimes(1)
    })

    test('extra keys are dropped, names are cleaned and clipped again, and an unknown reason is kept', async () => {
        summaryUnreadable.mockClear()
        const turn = await imported({
            v: 1, extra: 'x', servers: [{ ...server, id: 's1', url: 'https://a', name: `a\u202Eb${'n'.repeat(100)}`, why: 'from-the-future', tools: [{ name: 'find\u0007', calls: 1, failed: 0, args: 'x' }] }],
        })
        const kept = turn.external as { servers: Array<Record<string, unknown> & { name: string, tools: Array<Record<string, unknown>> }> }
        expect(Object.keys(kept).sort()).toEqual(['servers', 'v'])
        expect(Object.keys(kept.servers[0]).sort()).toEqual(['bytes', 'calls', 'failed', 'name', 'tools', 'why'])
        expect(kept.servers[0].name).not.toContain('\u202E')
        expect(Array.from(kept.servers[0].name)).toHaveLength(64)
        expect(kept.servers[0].tools).toEqual([{ name: 'find', calls: 1, failed: 0 }])
        expect(kept.servers[0].why).toBe('from-the-future')
        expect(summaryUnreadable).not.toHaveBeenCalled()
    })

    test('the Node page\'s own seams warn about a member they cannot read', async () => {
        const { alertToast } = await import('src/ts/alert')
        intake = createScheduleIntake(nodeSeams({ summaryUnreadable: nodeIntakeSeams().summaryUnreadable }))
        env.records = [{ key: KEY, blob: blobText({ external: 'nope' }), body: 'pong', needs: ['external-transfer'] }]
        await intake.start('visible')
        expect(alertToast).toHaveBeenCalledWith(language.scheduledRuns.servicesUnreadable)
    })
})

describe('N-4 the dead discard', () => {
    beforeEach(() => {
        env.runIds = new Set()
        env.gone = 'schedule'
    })

    test('a: the tree is not proven current (a peer commit this page has not read): held, no notice, nothing consumed', async () => {
        env.proof = 'not-current'
        await intake.start('visible')
        expect(env.log).toEqual(['prove'])
        expect(consumed()).toEqual([])
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason: 'id' }])
    })

    test('b: proven current and the schedule gone: one notice, then the consume, then the acknowledgement', async () => {
        await intake.start('visible')
        expect(env.log).toEqual(['prove', 'notice:schedule', `consume:${KEY}`, 'ack'])
        expect(env.turns).toEqual([])
        expect(env.events).toEqual([])
    })

    test('b: a gone conversation is discarded the same way', async () => {
        env.runIds = new Set(['r1'])
        env.conversations = new Set()
        env.gone = 'conversation'
        await intake.start('visible')
        expect(env.log).toEqual(['prove', 'notice:conversation', `consume:${KEY}`, 'ack'])
    })

    test('a failed consume is retried at the next pass without a second notice', async () => {
        env.consumeFails = 1
        await intake.start('visible')
        expect(env.log.filter((entry) => entry.startsWith('notice'))).toHaveLength(1)
        expect(env.records).toHaveLength(1)
        await intake.start('visible')
        expect(env.log.filter((entry) => entry.startsWith('notice'))).toHaveLength(1)
        expect(env.records).toHaveLength(0)
        expect(env.log.filter((entry) => entry === 'ack')).toHaveLength(1)
    })

    test('f: without the seams (Android) a record whose schedule is gone stays held with no proof', async () => {
        const { proveDead: _p, discardDead: _d, goneOf: _g, ...android } = nodeSeams()
        intake = createScheduleIntake(android)
        await intake.start('visible')
        expect(env.proofCalls).toBe(0)
        expect(consumed()).toEqual([])
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason: 'id' }])
    })

    test('g: a record whose schedule and conversation exist takes no proof; a held record the unlocked pass does not judge dead takes none either', async () => {
        env.runIds = new Set(['r1'])
        env.gone = null
        await intake.start('visible')
        expect(env.proofCalls).toBe(0)
        expect(env.turns).toHaveLength(2)
        env.log = []
        env.records = [{ key: KEY, blob: blobText(), body: 'pong' }]
        env.runIds = new Set()
        env.gone = null
        intake = createScheduleIntake(nodeSeams())
        await intake.start('visible')
        expect(env.proofCalls).toBe(0)
        expect(consumed()).toEqual([])
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason: 'id' }])
    })

    test('h: the unlocked pass answers dead but the locked answer is not dead: held, nothing consumed, no notice', async () => {
        env.proof = 'dead-then-alive'
        await intake.start('visible')
        expect(env.log).toEqual(['prove'])
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason: 'id' }])
    })

    test('a root replaced between the unlocked pass and the lock holds the record', async () => {
        const base = nodeSeams()
        intake = createScheduleIntake({
            ...base,
            proveDead: async (judge) => {
                env.root = {}
                return { current: true, value: judge() }
            },
        })
        await intake.start('visible')
        expect(consumed()).toEqual([])
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason: 'id' }])
    })

    test('a stamp that differs holds the record before any proof', async () => {
        env.records = [{ key: KEY, blob: blobText({ stamp: 'other' }), body: 'pong' }]
        await intake.start('visible')
        expect(env.proofCalls).toBe(0)
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason: 'stamp' }])
    })
})

describe('T3-20 the Node guards hold without consuming', () => {
    const held = (reason: string): void => {
        expect(consumed()).toEqual([])
        expect(env.turns).toEqual([])
        expect(env.log).not.toContain('prove')
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason }])
    }

    test('a parked page', async () => {
        intake = createScheduleIntake(nodeSeams({ cannotSave: () => 'parked' }))
        await intake.start('visible')
        held('cannot-save')
    })

    test('a busy conversation', async () => {
        intake = createScheduleIntake(nodeSeams({ busyOn: () => true }))
        await intake.start('visible')
        held('busy')
    })

    test('a read-only conversation', async () => {
        intake = createScheduleIntake(nodeSeams({
            saved: (id) => ({ id, record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1 }), mode: 'unknown-mode' }, turns: [] }),
        }))
        await intake.start('visible')
        held('conversation')
    })

    test('a stamp that differs, and a schedule that is not held (proof not current)', async () => {
        env.records = [{ key: KEY, blob: blobText({ stamp: 'other' }), body: 'pong' }]
        await intake.start('visible')
        held('stamp')
        env.events = []
        env.log = []
        env.records = [{ key: KEY, blob: blobText(), body: 'pong' }]
        env.runIds = new Set()
        env.gone = 'schedule'
        env.proof = 'not-current'
        intake = createScheduleIntake(nodeSeams())
        await intake.start('visible')
        expect(consumed()).toEqual([])
        expect(env.events).toMatchObject([{ kind: 'intake-held', reason: 'id' }])
    })
})

describe('N-4c, N-4d what is gone, read from the page database', () => {
    const blob = (over: Partial<IntakeBlob> = {}): IntakeBlob => ({
        id: 'r1', slot: SLOT, slotAt: SLOT_AT, conversationId: 'c1', stamp: 's1', text: 'ping', preset: null, format: 'm', readRule: null, ...over,
    })
    const runItem = (id: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
        v: 1, id, action: 'run', target: { kind: 'conversation', conversationId: 'c1' }, trigger: { kind: 'daily', at: '08:00' },
        createdAt: 1, updatedAt: 1, text: 'ping', ...over,
    })

    test('the schedule is gone only from a readable list with no unreadable entry and no entry of that id', () => {
        dbRef.db = { utilitySchedules: [runItem('other')], utilityConversations: [{ id: 'c1' }] }
        expect(goneOfOnPage(blob())).toBe('schedule')
    })

    test('an absent list, a container that is not a list and an unreadable entry are held', () => {
        const conversations = [{ id: 'c1' }]
        dbRef.db = { utilityConversations: conversations }
        expect(goneOfOnPage(blob())).toBeNull()
        dbRef.db = { utilitySchedules: { not: 'a list' }, utilityConversations: conversations }
        expect(goneOfOnPage(blob())).toBeNull()
        dbRef.db = { utilitySchedules: [runItem('other'), 'broken'], utilityConversations: conversations }
        expect(goneOfOnPage(blob())).toBeNull()
    })

    test('an entry of that id is not gone whatever its action, an inert one included', () => {
        const conversations = [{ id: 'c1' }]
        dbRef.db = { utilitySchedules: [runItem('r1', { action: 'unknown-future-action' })], utilityConversations: conversations }
        expect(goneOfOnPage(blob())).toBeNull()
        dbRef.db = { utilitySchedules: [runItem('r1')], utilityConversations: conversations }
        expect(goneOfOnPage(blob())).toBeNull()
    })

    test('a conversation is gone when tombstoned or absent from an array list; a placeholder, an absent array and a present one are held', () => {
        dbRef.db = { utilitySchedules: [runItem('r1')], utilityConversations: [{ id: 'c2' }] }
        expect(goneOfOnPage(blob())).toBe('conversation')
        dbRef.db = { utilitySchedules: [runItem('r1')], utilityConversations: [{ id: 'c1', placeholder: true }] }
        expect(goneOfOnPage(blob())).toBeNull()
        dbRef.db = { utilitySchedules: [runItem('r1')], utilityConversations: [{ id: 'c1' }] }
        expect(goneOfOnPage(blob())).toBeNull()
        dbRef.db = { utilitySchedules: [runItem('r1')] }
        expect(goneOfOnPage(blob())).toBeNull()
        dbRef.db = { utilitySchedules: [runItem('r1')], utilityConversations: [{ id: 'c1' }] }
        tombstoned.ids.add('c1')
        expect(goneOfOnPage(blob())).toBe('conversation')
    })
})

describe('the Node host against the real server outbox', () => {
    let fixture: NodeServerFixture | null = null

    afterEach(async () => {
        setNodeRunnerTransportForTests(null)
        await fixture?.stop()
        fixture = null
    }, 60_000)

    async function seeded(): Promise<{ append: (key: string, text: string) => Promise<void>, appendLine: (headerLine: string, body: string) => Promise<number> }> {
        fixture = await startNodeServer({ env: { ...FAST_RUNNER_POLL } })
        const live = fixture
        const runner = await createKeyPair()
        await loginAndPair(live.baseUrl, live.saveDir, runner)
        const put = await fetch(`${live.baseUrl}/api/schedule/state`, {
            method: 'PUT',
            headers: { 'risu-auth': await live.authHeader(), 'content-type': 'application/json' },
            body: JSON.stringify({ kind: 'change', ifRev: 0, writeId: 'a'.repeat(32), doc: {} }),
        })
        expect(put.status).toBe(200)
        const as = async (token: () => Promise<string>): Promise<void> => {
            setNodeRunnerTransportForTests({ fetch: (url, init) => fetch(`${live.baseUrl}${url}`, init), authHeader: token })
        }
        await as(() => runner.token())
        return {
            append: async (key, text) => {
                await as(() => runner.token())
                const body = Buffer.from(text, 'utf-8')
                const header = JSON.stringify({ v: 1, kind: 'reply', key, restoreGen: 0, at: SLOT_AT + 1000, bodyBytes: body.length, blob: JSON.parse(blobText()) })
                expect((await outboxAppend(header, body.toString('base64'))).status).toBe(200)
                await as(() => live.authHeader())
            },
            appendLine: async (headerLine, body) => {
                await as(() => runner.token())
                const answer = await outboxAppend(headerLine, Buffer.from(body, 'utf-8').toString('base64'))
                await as(() => live.authHeader())
                return answer.status
            },
        }
    }

    /** The intake over the real Node host and the real server, with the production report seams (`nodeIntakeSeams`). */
    function realIntake(): ScheduleIntake {
        const production = nodeIntakeSeams()
        return createScheduleIntake({ ...nodeSeams(), host: createNodeIntakeHost(), afterImport: production.afterImport, onRecordReport: production.onRecordReport })
    }

    const DENY_ROWS = [
        { tool: 'folder_delete', cap: 'folder-delete', outcome: 'denied', reason: 'class', n: 1 },
        { tool: 'folder_write', cap: 'folder-write', outcome: 'denied', reason: 'no-row', n: 2 },
    ] as const
    const reportFor = (policy: 'deny' | 'skip' | 'notify', rows: readonly Record<string, unknown>[] = DENY_ROWS) => toolsMember({ ran: 1, policy, rows: rows.map((entry) => ({ ...entry })) as ToolsReport['rows'], overflow: 0, undo: null })

    function replyLine(tools: unknown): string {
        const body = Buffer.from('pong', 'utf-8')
        return JSON.stringify({ v: 1, kind: 'reply', key: KEY, restoreGen: 0, at: SLOT_AT + 1000, needs: ['tool-outcomes'], bodyBytes: body.length, blob: { ...JSON.parse(blobText()), tools } })
    }

    test('T3b-35 (a) a deny reply with two refusals: one toast naming both reasons, shown after the import, then consumed', async () => {
        const { appendLine } = await seeded()
        expect(await appendLine(replyLine(reportFor('deny')), 'pong')).toBe(200)
        await realIntake().start('visible')
        expect(env.turns.map((turn) => turn.content)).toEqual(['ping', 'pong'])
        // The turns the real intake wrote derive the run id the runner reports in the member.
        expect(scheduledReplyRun(env.turns, env.turns[1].id)).toBe(schedRunId('r1', SLOT, SLOT_AT))
        expect(toasts.posted).toEqual([{ kind: 'warning', text: language.scheduledRuns.toolsBlocked, sub: `ping: ${toolReasonText('class')}; ${toolReasonText('no-row')}` }])
        const host = createNodeIntakeHost()
        await host.listOutcomes()
        expect(await host.outboxList(null, 64)).toMatchObject({ kind: 'ok', value: { items: [] } })
    }, 60_000)

    test('T3b-35 (b) an exception-report from the producer goes through the report branch: toast, consume, no import, no network report', async () => {
        const { appendLine } = await seeded()
        const line = exceptionReportHeader(JSON.parse(blobText()), KEY, 0, SLOT_AT + 1000, reportFor('deny'))
        expect(await appendLine(line, '')).toBe(200)
        await realIntake().start('visible')
        expect(env.turns).toEqual([])
        expect(env.events).toEqual([])
        expect(toasts.posted).toHaveLength(1)
        expect(toasts.posted[0]).toMatchObject({ text: language.scheduledRuns.toolsBlocked })
        const host = createNodeIntakeHost()
        await host.listOutcomes()
        expect(await host.outboxList(null, 64)).toMatchObject({ kind: 'ok', value: { items: [] } })
    }, 60_000)

    test('T3b-36 a member the page cannot read (producer header with only tools replaced) shows nothing and the record is still consumed', async () => {
        const { appendLine } = await seeded()
        expect(await appendLine(replyLine({ policy: 'deny', exceptions: 'not a list' }), 'pong')).toBe(200)
        await realIntake().start('visible')
        expect(env.turns).toHaveLength(2)
        expect(toasts.posted).toEqual([])
        expect(env.events).toEqual([])
        const host = createNodeIntakeHost()
        await host.listOutcomes()
        expect(await host.outboxList(null, 64)).toMatchObject({ kind: 'ok', value: { items: [] } })
    }, 60_000)

    test('T3b-35 (c) and R3-5 a tool-free reply keeps its exact blob keys and never reaches the report module, even when that module would fail', async () => {
        const { append } = await seeded()
        await append(KEY, 'pong')
        toasts.reportFails = true
        const seen: IntakeBlob[] = []
        const production = nodeIntakeSeams()
        const wrapped = createScheduleIntake({
            ...nodeSeams(), host: createNodeIntakeHost(), onRecordReport: production.onRecordReport,
            afterImport: (key, blob) => { seen.push(blob); return production.afterImport?.(key, blob) },
        })
        await wrapped.start('visible')
        expect(Object.keys(seen[0]).sort()).toEqual(['conversationId', 'format', 'id', 'preset', 'readRule', 'slot', 'slotAt', 'stamp', 'text'])
        expect(toasts.reportCalls).toEqual([])
        expect(env.turns).toHaveLength(2)
        expect(env.events).toEqual([])
    }, 60_000)

    test('T4 a reply naming both tokens is stored by the real server and imported with its member', async () => {
        const { appendLine } = await seeded()
        const external = { v: 1, servers: [{ name: 'Search', calls: 2, failed: 1, bytes: 4000 }] }
        const body = Buffer.from('pong', 'utf-8')
        const line = JSON.stringify({ v: 1, kind: 'reply', key: KEY, restoreGen: 0, at: SLOT_AT + 1000, needs: ['external-transfer'], bodyBytes: body.length, blob: { ...JSON.parse(blobText()), external } })
        expect(await appendLine(line, 'pong')).toBe(200)
        await realIntake().start('visible')
        expect(env.events).toEqual([])
        expect(env.turns[1].external).toEqual(external)
    }, 60_000)

    test('one cached listing per pass: rows synthesised, the body read in ranges, the consume carries the listing generation, the ack is a no-op', async () => {
        const { append } = await seeded()
        await append(KEY, 'Good morning ☕')
        const host = createNodeIntakeHost()
        const rows = await host.listOutcomes()
        expect(rows).toMatchObject({ kind: 'ok', value: [{ claimKey: KEY, id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'done' }] })
        const page = await host.outboxList(null, 64)
        expect(page).toMatchObject({ kind: 'ok', value: { next: null, items: [{ key: KEY, state: 'terminal', outcome: 'done', status: 200 }] } })
        const first = await host.outboxRead(KEY, 0, 4)
        const second = await host.outboxRead(KEY, 4, 64 * 1024)
        const bytes = Buffer.concat([
            Buffer.from(first.kind === 'ok' ? first.value.b64 : '', 'base64'),
            Buffer.from(second.kind === 'ok' ? second.value.b64 : '', 'base64'),
        ])
        expect(bytes.toString('utf-8')).toBe('Good morning ☕')
        expect(await host.ack([KEY])).toEqual({ kind: 'ok', value: true })
        expect(await host.outboxConsume(KEY)).toMatchObject({ kind: 'ok', value: { result: 'removed' } })
        expect(await host.outboxConsume(KEY)).toMatchObject({ kind: 'ok', value: { result: 'absent' } })
    }, 60_000)

    test('a consume with a generation older than the server restore generation is refused, never read as consumed', async () => {
        const { append } = await seeded()
        await append(KEY, 'text')
        const host = createNodeIntakeHost()
        await host.listOutcomes()
        const gen = await fetch(`${fixture!.baseUrl}/api/schedule/outbox`, { headers: { 'risu-auth': await fixture!.authHeader() } })
        expect(gen.status).toBe(200)
        // A listing the page never fetched has no generation to consume against.
        const stranger = createNodeIntakeHost()
        expect(await stranger.outboxConsume(KEY)).toEqual({ kind: 'unavailable' })
        expect(await stranger.outboxList(null, 64)).toEqual({ kind: 'unavailable' })
    }, 60_000)
})

const LANDED = schedRecordKey('r1', SLOT, SLOT_AT, 6)
const MARK = 'MARKED-CONTENT-7f3a'

/** The entry the run stores: the arguments, the card summary and the card view all hold the marked content. */
function pausedEntry(name = 'folder_write', path = 'notes/a.txt'): PauseEntry {
    const entry = buildPauseEntry({
        blob: JSON.parse(blobText({ readRule: { kind: 'node-text', v: 1, usage: USAGE } })) as Record<string, unknown>,
        arm: { hash: 'h'.repeat(64), at: 10 },
        itemAt: 20,
        assistant: '11111111-2222-4333-8444-555555555555',
        call: { name, url: 'internal:folder', args: { path, content: MARK }, pre: 'absent' },
        request: { summary: `write ${MARK}`, kind: 'mutating', view: { action: [{ text: MARK }], instructionTarget: false, replacement: null, offerAlways: false } },
        report: { ran: 0, policy: 'deny', rows: [], overflow: 0, undo: null },
        external: null,
    })
    if (entry === null) {
        throw new Error('the entry builder refused')
    }
    return entry
}

const headerOf = (over: Partial<LandingInput> = {}): string => landingHeader({
    key: LANDED, restoreGen: 0, at: SLOT_AT + 2000, stamp: 's1', entry: pausedEntry(), outcome: 'denied', reason: 'expired', ...over,
})

describe('I1, I3 the landing record of a waiting call, through the real pause routes, intake and conversation', () => {
    let fixture: NodeServerFixture | null = null

    beforeEach(() => {
        vi.mocked(alertToast).mockClear()
    })

    afterEach(async () => {
        setNodeRunnerTransportForTests(null)
        await fixture?.stop()
        fixture = null
    }, 60_000)

    const runItem = { v: 1, id: 'r1', action: 'run', target: { kind: 'conversation', conversationId: 'c1' }, trigger: { kind: 'daily', at: '08:00' }, createdAt: 1, updatedAt: 1, text: 'ping' }
    const conversation = (): Record<string, unknown> => ({
        id: 'c1', record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: 'c1', at: 1 }), mode: 'utility' }, turns: [],
    })
    const turnsOf = (): Turn[] => (dbRef.db.utilityConversations as Array<{ turns: Turn[] }>)[0].turns

    /** Stores a waiting call and ends it with `header` as the runner does, so the record in the outbox is the server's own. */
    async function landedRig(): Promise<{ land: (header: string) => Promise<void>, repeat: (header: string) => Promise<void>, pending: () => Promise<string[]> }> {
        fixture = await startNodeServer({ env: { ...FAST_RUNNER_POLL } })
        const live = fixture
        const runner = await createKeyPair()
        await loginAndPair(live.baseUrl, live.saveDir, runner)
        const put = await fetch(`${live.baseUrl}/api/schedule/state`, {
            method: 'PUT',
            headers: { 'risu-auth': await live.authHeader(), 'content-type': 'application/json' },
            body: JSON.stringify({ kind: 'change', ifRev: 0, writeId: 'a'.repeat(32), doc: {} }),
        })
        expect(put.status).toBe(200)
        const as = (token: () => Promise<string>): void => {
            setNodeRunnerTransportForTests({ fetch: (url, init) => fetch(`${live.baseUrl}${url}`, init), authHeader: token })
        }
        return {
            land: async (header) => {
                as(() => runner.token())
                expect((await pauseCreate({ key: LANDED, restoreGen: 0, hours: 24, pause: pausedEntry() })).status).toBe(200)
                expect((await pauseFinish(LANDED, null, header)).status).toBe(200)
                as(() => live.authHeader())
            },
            repeat: async (header) => {
                as(() => runner.token())
                expect((await outboxAppend(header, '')).status).toBe(200)
                as(() => live.authHeader())
            },
            pending: async () => {
                const host = createNodeIntakeHost()
                await host.listOutcomes()
                const page = await host.outboxList(null, 64)
                return page.kind === 'ok' ? page.value.items.map((item) => String(item.key)) : ['unavailable']
            },
        }
    }

    /** The page's own seams; only the stamp, the save loop, the proof of the tree and the event sink are the test's. */
    function pageIntake(): ScheduleIntake {
        const fake = nodeSeams()
        return createScheduleIntake({
            ...nodeIntakeSeams(), host: createNodeIntakeHost(), commitDeps: fake.commitDeps, stamp: fake.stamp,
            proveDead: async (judge) => ({ current: true, value: judge() }), emit: fake.emit,
        })
    }

    test('I1 becomes one pair at the tail with one step and no argument text; a repeat adds nothing', async () => {
        const r = await landedRig()
        dbRef.db = { utilitySchedules: [runItem], utilityConversations: [conversation()] }
        const header = headerOf()
        await r.land(header)

        await pageIntake().start('visible')

        expect(env.events).toEqual([])
        expect(turnsOf()).toMatchObject([
            { id: `${LANDED}/u`, role: 'user', content: 'ping' },
            {
                id: `${LANDED}/a`, role: 'assistant', content: '', state: 'done',
                steps: [{ name: 'folder_write', summary: 'notes/a.txt', outcome: 'denied', reason: 'expired' }],
            },
        ])
        expect(Object.keys(turnsOf()[1].steps![0]).sort()).toEqual(['name', 'outcome', 'reason', 'summary'])
        expect(JSON.stringify(dbRef.db)).not.toContain(MARK)
        expect(await r.pending()).toEqual([])

        await r.repeat(header)
        await pageIntake().start('visible')

        expect(turnsOf()).toHaveLength(2)
        expect(env.events).toEqual([])
        expect(await r.pending()).toEqual([])
    }, 60_000)

    test.each<['schedule' | 'conversation']>([['schedule'], ['conversation']])(
        'I3 a landing whose %s is gone: one discard notice, the record consumed, nothing imported',
        async (gone) => {
            const r = await landedRig()
            dbRef.db = gone === 'schedule'
                ? { utilitySchedules: [], utilityConversations: [conversation()] }
                : { utilitySchedules: [runItem], utilityConversations: [] }
            await r.land(headerOf())

            const intake = pageIntake()
            await intake.start('visible')
            await intake.start('visible')

            expect(vi.mocked(alertToast).mock.calls).toEqual([[language.scheduledRuns.replyDiscardedGone]])
            expect(await r.pending()).toEqual([])
            expect(env.events).toEqual([])
            expect(gone === 'schedule' ? turnsOf() : dbRef.db.utilityConversations).toEqual([])
        }, 60_000)
})

describe('I2 and the checks of `call`: a record with no text is imported only with a valid call under its token', () => {
    type Header = { needs?: unknown[], blob: Record<string, unknown> }

    /** A landing record from the real builder, changed the way a hostile or broken producer would. */
    function record(edit: (header: Header) => void = () => { }, body = ''): void {
        const header = JSON.parse(headerOf()) as Header
        edit(header)
        env.records = [{ key: KEY, blob: JSON.stringify(header.blob), body, ...(header.needs === undefined ? {} : { needs: header.needs }) }]
    }

    const expectHeld = (): void => {
        expect(env.turns).toEqual([])
        expect(consumed()).toEqual([])
        expect(env.events).toMatchObject([{ kind: 'intake-held' }])
    }

    const callWith = (over: Record<string, unknown>) => (header: Header): void => {
        header.blob.call = { ...(header.blob.call as Record<string, unknown>), ...over }
    }

    test('the builder\'s record is imported (the base of the rows below)', async () => {
        record()
        await intake.start('visible')
        expect(env.turns[1]).toEqual({ id: `${KEY}/a`, role: 'assistant', content: '', at: SLOT_AT + 60_000, state: 'done', steps: [{ name: 'folder_write', summary: 'notes/a.txt', outcome: 'denied', reason: 'expired' }] })
        expect(env.usage).toMatchObject([{ reported: USAGE }])
    })

    test('I2 an empty text without the token is held, with or without a call', async () => {
        record((header) => { delete header.needs })
        await intake.start('visible')
        expectHeld()
    })

    test.each<[string, (header: Header) => void]>([
        ['no call', (header) => { delete header.blob.call }],
        ['a call that is no object', (header) => { header.blob.call = 'folder_write' }],
        ['a call that is null', (header) => { header.blob.call = null }],
        ['a call that is a list', (header) => { header.blob.call = [header.blob.call] }],
        ['a name that is no string', callWith({ name: 7 })],
        ['an empty name', callWith({ name: '' })],
        ['a name of only control characters', callWith({ name: '\u0001\u0002' })],
        ['an over-long name', callWith({ name: 'n'.repeat(65) })],
        ['no summary', callWith({ summary: undefined })],
        ['a summary that is no string', callWith({ summary: { path: 'a' } })],
        ['an over-long summary', callWith({ summary: 's'.repeat(124) })],
        ['an unknown outcome', callWith({ outcome: 'approved' })],
        ['an outcome that is no string', callWith({ outcome: ['ran'] })],
        ['a reason that is no string', callWith({ reason: ['user'] })],
        ['a reason that is not a short token', callWith({ reason: 'The server said no' })],
        ['an over-long reason', callWith({ reason: 'r'.repeat(65) })],
        ['an empty reason', callWith({ reason: '' })],
    ])('I2 an empty text with %s is held', async (_label, edit) => {
        record(edit)
        await intake.start('visible')
        expectHeld()
    })

    test('a record under the token that has a text is held, not imported without its step', async () => {
        record(() => { }, 'pong')
        await intake.start('visible')
        expectHeld()
    })

    test('a call is stored member by member: extra members are dropped and control characters cleaned', async () => {
        record(callWith({ name: 'folder\u202E_write\u0007', summary: 'notes/\u2066a.txt\u0000', args: { content: MARK }, content: MARK, url: 'internal:folder', via: 'run' }))
        await intake.start('visible')
        expect(env.turns[1].steps).toEqual([{ name: 'folder\\u202e_write', summary: 'notes/\\u2066a.txt', outcome: 'denied', reason: 'expired' }])
        expect(JSON.stringify(env.turns)).not.toContain(MARK)
    })

    test.each<[LandingInput['outcome']]>([['ran'], ['denied'], ['refused'], ['stopped'], ['error']])(
        'the outcome %s is imported, without a reason when the record has none', async (outcome) => {
            env.records = [{ key: KEY, blob: JSON.stringify((JSON.parse(headerOf({ outcome, reason: undefined })) as Header).blob), body: '', needs: ['paused-call'] }]
            await intake.start('visible')
            expect(env.turns[1].steps).toEqual([{ name: 'folder_write', summary: 'notes/a.txt', outcome }])
        })

    test.each<[string, string, string, number, number]>([
        ['name', 'n'.repeat(200), 'notes/a.txt', 64, 0],
        ['path', 'folder_write', `${Array.from({ length: 8 }, () => 'p'.repeat(40)).join('/')}.txt`, 12, 123],
    ])('the longest %s the builder writes is imported', async (_label, name, path, nameLength, summaryLength) => {
        const header = JSON.parse(headerOf({ entry: pausedEntry(name, path) })) as Header
        env.records = [{ key: KEY, blob: JSON.stringify(header.blob), body: '', needs: header.needs }]
        await intake.start('visible')
        const step = env.turns[1].steps![0]
        expect(Array.from(step.name)).toHaveLength(nameLength)
        expect(Array.from(step.summary)).toHaveLength(summaryLength)
        expect(step).toEqual({ ...(header.blob.call as Record<string, unknown>) })
    })

    test('a call under no token is ignored: a reply with a text imports with no step', async () => {
        record((header) => { delete header.needs }, 'pong')
        await intake.start('visible')
        expect(env.turns[1]).toMatchObject({ content: 'pong' })
        expect(env.turns[1]).not.toHaveProperty('steps')
    })
})

describe('A5 the steps of a record on the imported turn (T8, the import half of T9)', () => {
    const LIMIT = 16 * 1024
    const AT = SLOT_AT + 60_000
    const rows = (count: number): Step[] => Array.from({ length: count }, (_value, at) => ({ name: `tool${at}`, summary: `notes/${at}.txt`, outcome: 'ran', via: 'grant' }))

    type Header = { needs?: unknown[], blob: Record<string, unknown> }

    /**
     * Imports one record into a real conversation through the page's own import seam, and returns its two turns. Without `fit`
     * the pair is stored as it is built, so no step gives way ahead of the turn's own bound.
     */
    async function imported(line: string, body: string, fit = true): Promise<Turn[]> {
        const header = JSON.parse(line) as Header
        env = freshEnv()
        env.records = [{ key: KEY, blob: JSON.stringify(header.blob), body, ...(header.needs === undefined ? {} : { needs: header.needs }) }]
        dbRef.db = {
            utilityHistoryLimits: { turnBytes: LIMIT },
            utilityConversations: [{ id: 'c1', record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: 'c1', at: 1 }), mode: 'utility' }, turns: [] }],
        }
        const page = nodeIntakeSeams()
        const importPair: IntakeSeams['importPair'] = fit ? page.importPair
            : (id, user, assistant, preset) => importScheduledPair(id, user, assistant, preset, LIMIT)
        await createScheduleIntake(nodeSeams({ importPair, saved: page.saved })).start('visible')
        expect(env.events).toEqual([])
        return (dbRef.db.utilityConversations as Array<{ turns: Turn[] }>)[0].turns
    }

    /** A reply line as the runner sends it; `withSteps` adds the steps as the runner does. */
    const replyOf = (body: string, steps?: RunSteps): string => {
        const line = JSON.stringify({ v: 1, kind: 'reply', key: KEY, restoreGen: 0, at: SLOT_AT + 1000, bodyBytes: encoder.encode(body).length, blob: JSON.parse(blobText()) })
        return steps === undefined ? line : withSteps(line, steps)
    }

    const landedOf = (body: string, steps?: RunSteps): string => {
        const line = headerOf({ outcome: 'ran', reason: undefined, bodyBytes: encoder.encode(body).length })
        return steps === undefined ? line : withSteps(line, steps)
    }

    /** A reply bounded by the runner to the turn limit, as long as the turn `shape` leaves room for. */
    const bounded = (shape: Partial<Turn> = {}): string =>
        boundAssistantTurn({ id: `${KEY}/a`, role: 'assistant', content: 'r'.repeat(2 * LIMIT), at: AT, state: 'done', ...shape }, LIMIT).content

    test('T9 a record without steps imports as before, byte for byte', async () => {
        const turns = await imported(replyOf('pong'), 'pong')
        expect(JSON.stringify(turns[1])).toBe(JSON.stringify({ id: `${KEY}/a`, role: 'assistant', content: 'pong', at: AT, state: 'done' }))
        expect(JSON.stringify(turns[0])).toBe(JSON.stringify({ id: `${KEY}/u`, role: 'user', content: 'ping', at: SLOT_AT, sched: { id: 'r1', slot: SLOT } }))
    })

    test('T9 a paused record without steps imports its asked call without a mark or a count', async () => {
        const turns = await imported(landedOf('done'), 'done')
        expect(turns[1]).toStrictEqual({ id: `${KEY}/a`, role: 'assistant', content: 'done', at: AT, state: 'done', steps: [{ name: 'folder_write', summary: 'notes/a.txt', outcome: 'ran' }] })
    })

    test('the steps and the count of a record are stored on the reply', async () => {
        const turns = await imported(replyOf('pong', { rows: rows(2), omitted: 3 }), 'pong')
        expect(turns[1].steps).toEqual(rows(2))
        expect(turns[1].stepsOmitted).toBe(3)
        expect(turns[1].content).toBe('pong')
    })

    test('a count without rows is stored alone', async () => {
        const turns = await imported(replyOf('pong', { rows: [], omitted: 4 }), 'pong')
        expect(turns[1].stepsOmitted).toBe(4)
        expect(turns[1]).not.toHaveProperty('steps')
    })

    test.each<[string, unknown]>([['text', 'steps'], ['an object with no rows', { omitted: 1 }], ['a negative count', { rows: [], omitted: -1 }]])(
        'T7 a steps member that is %s never holds the record: the reply arrives without steps', async (_name, member) => {
            const header = JSON.parse(replyOf('pong')) as Header
            header.blob.steps = member
            const turns = await imported(JSON.stringify(header), 'pong')
            expect(turns[1]).toStrictEqual({ id: `${KEY}/a`, role: 'assistant', content: 'pong', at: AT, state: 'done' })
            expect(consumed()).toEqual([`consume:${KEY}`])
        })

    test('a paused record lists its asked call first, marked, then the other steps, at most 100 in all', async () => {
        const turns = await imported(landedOf('done', { rows: rows(2), omitted: 1 }), 'done')
        expect(turns[1].steps).toEqual([{ name: 'folder_write', summary: 'notes/a.txt', outcome: 'ran', asked: true }, ...rows(2)])
        expect(turns[1].stepsOmitted).toBe(1)

        const many = Array.from({ length: 100 }, () => ({ name: 't', summary: '', outcome: 'ran' }))
        const full = await imported(landedOf('done', { rows: many, omitted: 0 }), 'done')
        expect(full[1].steps).toHaveLength(100)
        expect(full[1].steps![0].asked).toBe(true)
        expect(full[1].stepsOmitted).toBe(1)
    })

    test('a paused record with a count alone marks its asked call', async () => {
        const turns = await imported(landedOf('done', { rows: [], omitted: 2 }), 'done')
        expect(turns[1].steps).toEqual([{ name: 'folder_write', summary: 'notes/a.txt', outcome: 'ran', asked: true }])
        expect(turns[1].stepsOmitted).toBe(2)
    })

    test('T8 a reply that fills the turn limit arrives as it would without steps', async () => {
        const body = bounded()
        const without = await imported(replyOf(body), body)
        const turns = await imported(replyOf(body, { rows: rows(60), omitted: 0 }), body)
        expect(turns[1].content).toBe(body)
        expect(turns[1]).toStrictEqual(without[1])
    })

    test('T8 a reply just under the limit keeps its text whole and what fits of the steps', async () => {
        const body = bounded().slice(0, -400)
        const without = await imported(replyOf(body), body)
        const turns = await imported(replyOf(body, { rows: rows(60), omitted: 0 }), body)
        expect(turns[1].content).toBe(body)
        expect(turns[1].truncated).toBe(without[1].truncated)
        expect(turns[1].steps!.length).toBeGreaterThan(0)
        expect(turns[1].steps!.length + turns[1].stepsOmitted!).toBe(60)
        expect(turnBytes(turns[1])).toBeLessThanOrEqual(LIMIT)
    })

    test('T8 a paused reply that fills the turn limit arrives as it would without steps, with no mark', async () => {
        const body = bounded({ steps: [{ name: 'folder_write', summary: 'notes/a.txt', outcome: 'ran' }] })
        const without = await imported(landedOf(body), body)
        const turns = await imported(landedOf(body, { rows: rows(60), omitted: 0 }), body)
        expect(turns[1].content).toBe(body)
        expect(turns[1]).toStrictEqual(without[1])
        expect(turns[1].truncated).toBeUndefined()
    })

    /** A reply bounded as a run that goes on bounds it: the turn has no steps, and its id is shorter than the imported one. */
    const wentOnBody = (): string =>
        boundAssistantTurn({ id: crypto.randomUUID(), role: 'assistant', content: 'r'.repeat(2 * LIMIT), at: AT, state: 'done' }, LIMIT).content

    const askedOnly: Step[] = [{ name: 'folder_write', summary: 'notes/a.txt', outcome: 'ran' }]

    test.each([0, 20, 40])('a paused record without steps, %i characters under a full reply, keeps its asked call as without the fit', async (under) => {
        const body = wentOnBody().slice(under)
        const without = await imported(landedOf(body), body, false)
        const turns = await imported(landedOf(body), body)
        expect(without[1].steps).toEqual(askedOnly)
        expect(turns[1]).toStrictEqual(without[1])
    })

    test('a paused record with steps whose reply fills the turn limit keeps its asked call and drops the others', async () => {
        const body = wentOnBody()
        const without = await imported(landedOf(body), body, false)
        const turns = await imported(landedOf(body, { rows: rows(60), omitted: 0 }), body)
        expect(without[1].steps).toEqual(askedOnly)
        expect(turns[1]).toStrictEqual(without[1])
    })
})
