// @vitest-environment happy-dom

/**
 * The page's watcher of native scheduled runs: its triggers, its gates, its generation and the busy retry. REAL: the watcher, the
 * lifecycle hub, the run bookkeeping (`utilityRuns`), the restore flag and the run-item reader. MOCKED: the host calls (`schedLiveRuns`
 * answers what a test scripts, the probe state is a variable), the seal flag, the database root and the utility conversation's
 * `preparing` and `runId`. The mutants "trigger every tick", "T-b dropped", "T-b with no run items", "polls while hidden, sealed,
 * restoring, with the probe not open or with no run items", "non-ok keeps the previous ids", "lastLive kept across sessions",
 * "generation check removed", "apply-time check removed", "T-c ignores runId or preparing", "retry not consumed" and "a null count
 * clears the busy flag" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { SchedAnswer } from 'src/ts/android/schedHost'

const probe = vi.hoisted(() => ({ state: 'open' as string }))
const live = vi.hoisted(() => ({ call: vi.fn() }))
const seal = vi.hoisted(() => ({ on: false }))
const conversation = vi.hoisted(() => ({ preparing: false, runId: null as string | null }))

vi.mock('src/ts/android/schedHost', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/android/schedHost')>()),
    peekNativeSyncState: () => probe.state,
    schedLiveRuns: () => live.call(),
    setBusyConversations: vi.fn(),
    rearmNow: vi.fn(),
}))
vi.mock('../scheduleState', () => ({ scheduleStateSealed: () => seal.on }))
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../utilityConversation.svelte', () => ({ utilityConversation: conversation }))

import { DBState } from '../../../../stores.svelte'
import type { Database } from '../../../../storage/database.svelte'
import { beginRestoreRun, resetRestoreInProgressForTests } from '../../../../drive/restoreInProgress'
import { startUtilityRun } from '../../utilityRuns.svelte'
import {
    intakeBusyPending, registerIntake, resetHostLifecycleForTests, runIntake, startHostLifecycle, type IntakeCount, type IntakeTrigger,
} from '../scheduleHostLifecycle'
import {
    followNativeRuns, nativeRunWatch, resetNativeRunWatchForTests, startNativeRunWatch,
} from '../scheduleNativeRunWatch.svelte'

const POLL = 2000
const visibility = { value: 'visible' }
const triggers: IntakeTrigger[] = []
let counts: Array<IntakeCount | null>

const item = (id: string, conversationId: string): Record<string, unknown> => ({
    v: 1, id, action: 'run', target: { kind: 'utility', conversationId }, trigger: { kind: 'wall', time: { h: 7, m: 0 }, repeat: { kind: 'daily' } },
    run: { presetId: 'p1' }, text: 'hi', createdAt: 1, updatedAt: 1,
})
const setItems = (...items: Array<[string, string]>): void => {
    ;(DBState as unknown as { db: Database }).db = { utilitySchedules: items.map(([id, conversationId]) => item(id, conversationId)) } as unknown as Database
}
const ok = (...ids: string[]): SchedAnswer<string[]> => ({ kind: 'ok', value: ids })
const answers = (...list: Array<SchedAnswer<string[]>>): void => {
    for (const answer of list) {
        live.call.mockResolvedValueOnce(answer)
    }
}
const ended = (): number => triggers.filter((trigger) => trigger === 'run-ended').length
const tick = async (ms = POLL): Promise<void> => {
    await vi.advanceTimersByTimeAsync(ms)
}
const setVisibility = (value: string): void => {
    visibility.value = value
    document.dispatchEvent(new Event('visibilitychange'))
}
function begin(followedId: string | null = 'c1'): void {
    registerIntake(async (trigger) => {
        triggers.push(trigger)
        return counts.shift() ?? null
    })
    startHostLifecycle()
    startNativeRunWatch()
    followNativeRuns(followedId)
}

beforeEach(() => {
    vi.useFakeTimers()
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility.value })
    visibility.value = 'visible'
    probe.state = 'open'
    seal.on = false
    conversation.preparing = false
    conversation.runId = null
    triggers.length = 0
    counts = []
    live.call.mockReset()
    live.call.mockResolvedValue(ok('sX'))
    resetRestoreInProgressForTests()
    setItems(['s1', 'c1'], ['s2', 'c2'])
})

afterEach(() => {
    resetNativeRunWatchForTests()
    resetHostLifecycleForTests()
    resetRestoreInProgressForTests()
    vi.useRealTimers()
})

describe('the triggers', () => {
    test('a live id that is gone from the next answer asks one run-ended pass, and the shown ids follow the answers', async () => {
        answers(ok('s1'), ok('s1'), ok())
        begin()
        await tick(0)
        expect(nativeRunWatch.shownIds).toEqual(['s1'])
        await tick()
        expect(nativeRunWatch.shownIds).toEqual(['s1'])
        expect(ended()).toBe(0)
        await tick()
        expect(nativeRunWatch.shownIds).toEqual([])
        expect(ended()).toBe(1)
    })

    test('a steady live set asks nothing on any tick', async () => {
        answers(ok('s1', 's2'), ok('s1', 's2'), ok('s2', 's1'), ok('s1', 's2'))
        begin()
        await tick(0)
        await tick()
        await tick()
        await tick()
        expect(live.call).toHaveBeenCalledTimes(4)
        expect(ended()).toBe(0)
    })

    test('a first empty answer with run items asks one pass; later empty answers ask no more', async () => {
        answers(ok(), ok(), ok())
        begin()
        await tick(0)
        expect(ended()).toBe(1)
        await tick()
        await tick()
        expect(ended()).toBe(1)
    })

    test('a first empty answer with the run items gone before it arrives asks nothing', async () => {
        let release: (answer: SchedAnswer<string[]>) => void = () => { }
        live.call.mockImplementationOnce(() => new Promise<SchedAnswer<string[]>>((resolve) => { release = resolve }))
        begin()
        await tick(0)
        setItems()
        release(ok())
        await tick(0)
        expect(ended()).toBe(0)
    })

    test('a refused answer empties the shown ids and asks nothing; the next empty answer is a first answer again', async () => {
        answers(ok('s1'), { kind: 'timeout' }, ok())
        begin()
        await tick(0)
        expect(nativeRunWatch.shownIds).toEqual(['s1'])
        await tick()
        expect(nativeRunWatch.shownIds).toEqual([])
        expect(ended()).toBe(0)
        await tick()
        expect(ended()).toBe(1)
    })

    test('a new session starts from unknown: hide, show, a first empty answer asks exactly one more pass', async () => {
        answers(ok(), ok())
        begin()
        await tick(0)
        expect(ended()).toBe(1)
        setVisibility('hidden')
        setVisibility('visible')
        await tick(0)
        expect(ended()).toBe(2)
        // The visible event also runs the `visible` intake of the hub; only the run-ended ones count here.
        expect(triggers.filter((trigger) => trigger === 'visible')).toHaveLength(1)
    })

    test('a change of the followed conversation starts a new session from unknown: its first empty answer asks one more pass', async () => {
        answers(ok(), ok())
        begin('c1')
        await tick(0)
        expect(ended()).toBe(1)
        followNativeRuns('c2')
        await tick(0)
        expect(ended()).toBe(2)
    })

    test('only the ids whose run item writes into the followed conversation are shown', async () => {
        answers(ok('s1', 's2'))
        begin('c2')
        await tick(0)
        expect(nativeRunWatch.shownIds).toEqual(['s2'])
    })
})

describe('the gates', () => {
    test('hidden: no call; showing the page asks', async () => {
        visibility.value = 'hidden'
        begin()
        await tick(10_000)
        expect(live.call).not.toHaveBeenCalled()
        setVisibility('visible')
        await tick(0)
        expect(live.call).toHaveBeenCalledTimes(1)
    })

    test('a seal, a restore, a probe that is not open or no run items: no call', async () => {
        seal.on = true
        begin()
        await tick(10_000)
        expect(live.call).not.toHaveBeenCalled()
        resetNativeRunWatchForTests()
        seal.on = false
        const restore = beginRestoreRun()
        begin()
        await tick(10_000)
        expect(live.call).not.toHaveBeenCalled()
        restore.end('failed' as never)
        resetNativeRunWatchForTests()
        resetHostLifecycleForTests()
        probe.state = 'dormant'
        begin()
        await tick(10_000)
        expect(live.call).not.toHaveBeenCalled()
        resetNativeRunWatchForTests()
        resetHostLifecycleForTests()
        probe.state = 'open'
        setItems()
        begin()
        await tick(10_000)
        expect(live.call).not.toHaveBeenCalled()
        expect(nativeRunWatch.shownIds).toEqual([])
    })

    test('a hide with a call in flight: the late answer applies nothing', async () => {
        let release: (answer: SchedAnswer<string[]>) => void = () => { }
        live.call.mockImplementationOnce(() => new Promise<SchedAnswer<string[]>>((resolve) => { release = resolve }))
        begin()
        await tick(0)
        setVisibility('hidden')
        release(ok('s1'))
        await tick(10_000)
        expect(nativeRunWatch.shownIds).toEqual([])
        expect(ended()).toBe(0)
        expect(live.call).toHaveBeenCalledTimes(1)
    })

    test('a seal or a restore while a call is in flight: the answer is dropped and the shown ids stay empty', async () => {
        let release: (answer: SchedAnswer<string[]>) => void = () => { }
        live.call.mockImplementationOnce(() => new Promise<SchedAnswer<string[]>>((resolve) => { release = resolve }))
        begin()
        await tick(0)
        seal.on = true
        release(ok('s1'))
        await vi.advanceTimersByTimeAsync(0)
        expect(nativeRunWatch.shownIds).toEqual([])
        seal.on = false
        resetNativeRunWatchForTests()
        resetHostLifecycleForTests()
        live.call.mockImplementationOnce(() => new Promise<SchedAnswer<string[]>>((resolve) => { release = resolve }))
        begin()
        await tick(0)
        const restore = beginRestoreRun()
        release(ok('s1'))
        await vi.advanceTimersByTimeAsync(0)
        expect(nativeRunWatch.shownIds).toEqual([])
        restore.end('failed' as never)
    })

    test('a change of the followed conversation during a call drops that answer and asks again', async () => {
        let release: (answer: SchedAnswer<string[]>) => void = () => { }
        live.call.mockImplementationOnce(() => new Promise<SchedAnswer<string[]>>((resolve) => { release = resolve }))
        begin('c1')
        await tick(0)
        followNativeRuns('c2')
        await Promise.resolve()
        release(ok('s2'))
        await Promise.resolve()
        await Promise.resolve()
        expect(nativeRunWatch.shownIds).toEqual([])
        expect(live.call).toHaveBeenCalledTimes(1)
        answers(ok('s2'))
        await tick(0)
        expect(live.call).toHaveBeenCalledTimes(2)
        expect(nativeRunWatch.shownIds).toEqual(['s2'])
    })

    test('follow(null) then follow(B) in one task starts one session', async () => {
        begin('c1')
        await tick(0)
        live.call.mockClear()
        followNativeRuns(null)
        followNativeRuns('c2')
        await tick(0)
        expect(live.call).toHaveBeenCalledTimes(1)
    })
})

describe('the busy retry', () => {
    const endRun = async (): Promise<void> => {
        startUtilityRun('c9')?.end()
        // Microtasks only: no poll tick runs, so only the run-end subscription can retry.
        for (let i = 0; i < 20; i++) {
            await Promise.resolve()
        }
    }

    test('a busy count from the boot pass: a run that ends with nothing else busy asks one run-ended pass', async () => {
        counts = [{ held: 1, deferred: 0, unreadable: 0, busy: 1 }, { held: 0, deferred: 0, unreadable: 0 }]
        begin()
        await runIntake('boot')
        expect(intakeBusyPending()).toBe(true)
        await endRun()
        expect(ended()).toBe(1)
        expect(intakeBusyPending()).toBe(false)
    })

    test('no retry while the open conversation has a run or is preparing; the poll tick retries once preparing clears', async () => {
        counts = [{ held: 1, deferred: 0, unreadable: 0, busy: 1 }]
        begin()
        await runIntake('boot')
        conversation.runId = 'own'
        await endRun()
        expect(ended()).toBe(0)
        conversation.runId = null
        conversation.preparing = true
        await endRun()
        await tick()
        expect(ended()).toBe(0)
        conversation.preparing = false
        await tick()
        expect(ended()).toBe(1)
    })

    test('a retry whose pass lists nothing (a null count) is consumed and asks no second pass', async () => {
        counts = [{ held: 1, deferred: 0, unreadable: 0, busy: 1 }, null]
        begin()
        await runIntake('boot')
        await endRun()
        expect(ended()).toBe(1)
        await endRun()
        await tick()
        expect(ended()).toBe(1)
        expect(intakeBusyPending()).toBe(false)
    })

    test('a null count while the flag is pending leaves it pending', async () => {
        counts = [{ held: 1, deferred: 0, unreadable: 0, busy: 1 }, null]
        begin()
        await runIntake('boot')
        await runIntake('visible')
        expect(intakeBusyPending()).toBe(true)
        await endRun()
        expect(ended()).toBe(1)
    })

    test('a retry that still finds a busy hold keeps the flag for the next end', async () => {
        const busy = { held: 1, deferred: 0, unreadable: 0, busy: 1 }
        counts = [busy, busy, { held: 0, deferred: 0, unreadable: 0 }]
        begin()
        await runIntake('boot')
        await endRun()
        expect(ended()).toBe(1)
        expect(intakeBusyPending()).toBe(true)
        await endRun()
        expect(ended()).toBe(2)
        expect(intakeBusyPending()).toBe(false)
    })
})
