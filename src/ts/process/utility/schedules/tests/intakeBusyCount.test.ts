// @vitest-environment happy-dom

/**
 * The intake's `busy` count: holds that waited for a conversation with a run of its own, counted at the early check and at the
 * stretch's re-check, present only when non-zero. REAL: the intake module. FAKE: the host and the page seams, with the host's
 * record and row shapes. The mutants "busy not counted", "counted only at the early check" and "`busy: 0` always written" turn
 * these red. The last rows join it to the watcher: a run that leaves the live set reaches the real intake, which imports and reloads
 * once, and a spurious second trigger writes nothing.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const live = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/process/utility/utilityConversation.svelte', () => ({
    addUsageTo: vi.fn(), reloadOpenConversation: vi.fn(), utilityCannotSave: () => null, utilityConversation: {},
}))
vi.mock('src/ts/android/schedHost', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/android/schedHost')>()),
    peekNativeSyncState: () => 'open',
    schedLiveRuns: () => live.call(),
    setBusyConversations: vi.fn(),
    rearmNow: vi.fn(),
}))
vi.mock('../scheduleState', () => ({ scheduleStateSealed: () => false }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/globalApi.svelte', () => ({
    afterNextSaveCommit: vi.fn(), getCommittedSaveMarkCount: vi.fn(() => 0), getSaveMarkCount: vi.fn(() => 0), isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => { }), requestSaveNow: vi.fn(),
}))
vi.mock('src/ts/studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))
import type { SchedAnswer, SchedOutboxPage, SchedOutcomeRow } from 'src/ts/android/schedHost'
import type { RunCommitDeps } from 'src/ts/storage/commitWait'
import { newConversationRecord, type WriteResult } from '../../conversations/conversationStore'
import { DBState } from 'src/ts/stores.svelte'
import type { Database } from 'src/ts/storage/database.svelte'
import { createScheduleIntake, type IntakeSeams } from '../scheduleIntake'
import { registerIntake, resetHostLifecycleForTests, startHostLifecycle } from '../scheduleHostLifecycle'
import { startNativeRunWatch, resetNativeRunWatchForTests } from '../scheduleNativeRunWatch.svelte'
import { schedRecordKey } from '../scheduleRecordKey'

const SLOT = '2026-12-19T07:00'
const SLOT_AT = 1_766_000_000_000
const ROOT = {}
const ok = <T,>(value: T): SchedAnswer<T> => ({ kind: 'ok', value })

const blobText = (id: string): string => JSON.stringify({
    v: 1, kind: 'sched', id, slot: SLOT, slotAt: SLOT_AT, attempt: 1, arm: { hash: 'H', at: 1 }, stamp: 's1', installId: 'i',
    conversationId: 'c1', preset: { id: 'p1', name: 'P' }, startedAt: SLOT_AT, text: 'ping', format: 'openai', readRule: { kind: 'anthropic-stream' },
})

interface Env { ids: string[], busy: boolean, busyAfterReplay: boolean, marks: number, done: Set<string>, imports: number, reloads: number }
let env: Env

function seams(): IntakeSeams {
    const deps: RunCommitDeps = {
        getMarkCount: () => env.marks,
        getCommittedMarkCount: () => env.marks,
        afterNextCommit: () => { },
        requestSaveNow: () => { env.marks += 1 },
        isStopped: () => false,
        onStopped: () => () => { },
        setTimer: (callback) => setTimeout(callback, 0) as unknown as number,
        clearTimer: (handle) => clearTimeout(handle),
        now: () => Date.now(),
    }
    return {
        host: {
            listOutcomes: async () => ok(env.ids.filter((id) => !env.done.has(id)).map((id): SchedOutcomeRow => ({ claimKey: `${id}|${SLOT}|${SLOT_AT}`, id, slot: SLOT, slotAt: SLOT_AT, state: 'done', at: SLOT_AT + 5 }))),
            outboxList: async (): Promise<SchedAnswer<SchedOutboxPage>> => ok({
                items: env.ids.filter((id) => !env.done.has(id)).map((id) => ({ key: schedRecordKey(id, SLOT, SLOT_AT, 1), state: 'terminal', blob: blobText(id), outcome: 'done', status: 200, detail: null })),
                next: null,
            }),
            outboxRead: async () => ok({ b64: btoa('pong'), total: 4 }),
            outboxConsume: async () => ok({ result: 'removed', flushed: true }),
            ack: async (keys) => {
                for (const key of keys) {
                    env.done.add(key.split('|')[0])
                }
                return ok(true)
            },
        },
        now: () => SLOT_AT + 60_000,
        commitDeps: () => deps,
        sealed: () => false,
        restoring: () => false,
        cannotSave: () => null,
        root: () => ROOT,
        stamp: () => ({ known: true, stamp: 's1' }),
        runIds: () => new Set(env.ids),
        saved: (id) => ({ id, record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1 }), mode: 'utility' }, turns: [] }),
        busyOn: () => env.busy,
        importPair: (): WriteResult => {
            env.imports += 1
            return { ok: true }
        },
        reload: () => { env.reloads += 1 },
        addUsage: () => { },
        replay: async () => {
            if (env.busyAfterReplay) {
                env.busy = true
            }
            return { modelText: 'pong', usage: null }
        },
        deliver: () => true,
        emit: () => { },
    }
}

beforeEach(() => {
    env = { ids: ['r1'], busy: false, busyAfterReplay: false, marks: 0, done: new Set(), imports: 0, reloads: 0 }
})

afterEach(() => {
    resetNativeRunWatchForTests()
    resetHostLifecycleForTests()
    vi.useRealTimers()
})

describe('the busy count', () => {
    test('a hold at the early check is counted as held and busy', async () => {
        env.busy = true
        expect(await createScheduleIntake(seams()).start('visible')).toEqual({ held: 1, deferred: 0, unreadable: 0, busy: 1 })
    })

    test('a hold at the stretch re-check is counted as held and busy', async () => {
        env.busyAfterReplay = true
        expect(await createScheduleIntake(seams()).start('visible')).toEqual({ held: 1, deferred: 0, unreadable: 0, busy: 1 })
    })

    test('two busy occurrences count two, and a pass that follows resets the count', async () => {
        env.ids = ['r1', 'r2']
        env.busy = true
        const intake = createScheduleIntake(seams())
        expect(await intake.start('visible')).toEqual({ held: 2, deferred: 0, unreadable: 0, busy: 2 })
        env.busy = false
        expect(await intake.start('visible')).toEqual({ held: 0, deferred: 0, unreadable: 0 })
    })

    test('no busy hold leaves the member absent, not zero', async () => {
        const count = await createScheduleIntake(seams()).start('visible')
        expect(count).toEqual({ held: 0, deferred: 0, unreadable: 0 })
        expect(count !== null && 'busy' in count).toBe(false)
    })

    test('a hold for another reason is not busy', async () => {
        env.ids = ['r1']
        const intake = createScheduleIntake({ ...seams(), runIds: () => new Set<string>() })
        const count = await intake.start('visible')
        expect(count).toEqual({ held: 1, deferred: 0, unreadable: 0 })
    })
})

describe('the watcher with the real intake', () => {
    const item = { v: 1, id: 'r1', action: 'run', target: { kind: 'utility', conversationId: 'c1' }, trigger: { kind: 'wall', time: { h: 7, m: 0 }, repeat: { kind: 'daily' } }, run: { presetId: 'p1' }, text: 'hi', createdAt: 1, updatedAt: 1 }

    test('T6: a run that leaves the live set imports its pair and reloads once; a spurious later trigger writes nothing', async () => {
        vi.useFakeTimers()
        ;(DBState as unknown as { db: Database }).db = { utilitySchedules: [item] } as unknown as Database
        live.call.mockReset()
        live.call.mockResolvedValueOnce(ok(['r1'])).mockResolvedValueOnce(ok([])).mockResolvedValue(ok([]))
        const intake = createScheduleIntake(seams())
        registerIntake((trigger) => intake.start(trigger))
        startHostLifecycle()
        startNativeRunWatch()
        await vi.advanceTimersByTimeAsync(0)
        expect(env.imports).toBe(0)
        await vi.advanceTimersByTimeAsync(2000)
        expect(env.imports).toBe(1)
        expect(env.reloads).toBe(1)
        await vi.advanceTimersByTimeAsync(1000)
        expect(env.done.has('r1')).toBe(true)
        const { runIntake } = await import('../scheduleHostLifecycle')
        await runIntake('run-ended')
        await runIntake('run-ended')
        expect(env.imports).toBe(1)
        expect(env.reloads).toBe(1)
    })
})