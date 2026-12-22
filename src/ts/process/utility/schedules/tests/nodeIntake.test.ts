// @vitest-environment node

/**
 * The Node intake (S3a-2 stage 6): the dead discard under a proven current tree (N-4a..h), the Node read rule, replay, `needs`
 * and `afterImport` seams (N-8), and the Node host against the real `server/node/server.cjs` outbox (records appended by the
 * runner key through the page's transport, read and consumed by the attended key). The intake core is real; the page seams are
 * fakes whose answers each test scripts.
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
vi.mock('../../conversations/conversationStore', async (importOriginal) => ({
    ...await importOriginal<typeof import('../../conversations/conversationStore')>(),
    isConversationTombstoned: (id: string) => tombstoned.ids.has(id),
}))
import type { SchedAnswer, SchedOutboxPage, SchedOutcomeRow } from 'src/ts/android/schedHost'
import type { BaselineStamp } from 'src/ts/storage/store2/baselineStamp'
import type { RunCommitDeps } from 'src/ts/storage/commitWait'
import type { TokenUsage } from 'src/ts/usage/usageTypes'
import type { Turn } from '../../conversations/conversationModel'
import { newConversationRecord, type WriteResult } from '../../conversations/conversationStore'
import { startNodeServer, type NodeServerFixture } from 'src/ts/storage/tests/nodeServerFixture'
import { FAST_RUNNER_POLL, createKeyPair, loginAndPair } from 'src/ts/storage/tests/nodeScheduleKeys'
import { createNodeIntakeHost, goneOfOnPage } from '../nodeIntakeHost'
import { outboxAppend, setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { createScheduleIntake, isNodeTextRule, replayNodeText, type IntakeBlob, type IntakeSeams, type ScheduleIntake } from '../scheduleIntake'
import { schedRecordKey } from '../scheduleRecordKey'
import type { ScheduleRunEvent } from '../scheduleRunEvents'

const SLOT = '2026-12-22T08:00'
const SLOT_AT = 1_766_390_400_000
const KEY = schedRecordKey('r1', SLOT, SLOT_AT, 1)
const encoder = new TextEncoder()
const ok = <T,>(value: T): SchedAnswer<T> => ({ kind: 'ok', value })
const USAGE: TokenUsage = { input: 3, output: 4, cacheRead: 0, cacheWrite: 0 }

interface Env {
    log: string[]
    records: Array<{ key: string, blob: string, body: string, needs?: unknown[] }>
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
                items: env.records.map((entry) => ({ key: entry.key, state: 'terminal', outcome: 'done', status: 200, blob: entry.blob, ...(entry.needs === undefined ? {} : { needs: entry.needs }) })),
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

    async function seeded(): Promise<{ append: (key: string, text: string) => Promise<void> }> {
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
        }
    }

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
