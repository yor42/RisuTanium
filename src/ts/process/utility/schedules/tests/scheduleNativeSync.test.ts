/**
 * The wiring of the content reconcile (A2-T29 triggers, T34 stale ids, the boot registration, the visible-only timers). REAL: the
 * wiring module and its tick, midnight and subscription logic. FAKED: the reconcile (a recorder that also moves its last-round
 * counter like the real one), the lifecycle hub (callbacks the test fires), the intake's listeners, the boot's registration seam,
 * the revocation channel's call, the preparer module and the timers and clock. The mutants "the timer runs without a counter
 * move", "the timer runs on the first move", "hide never reconciles", "hide runs a round with nothing owed", "the timers run
 * while hidden", "the stale ids are ignored", "the boot registration is missing" and "no midnight rollover" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const wiring = vi.hoisted(() => ({
    visible: new Set<() => void>(),
    hidden: new Set<() => void>(),
    settled: new Set<() => void>(),
    stale: new Set<(ids: readonly string[]) => void>(),
    registered: [] as Array<null | ((trigger: 'boot') => Promise<void>)>,
    reconcile: [] as string[],
    hides: 0,
    lastRound: 0,
    marks: 0,
    revoked: [] as string[][],
    revokeAnswer: { ok: true as boolean, sent: true },
    reconcileRequester: null as null | ((trigger: 'command') => void),
}))

vi.mock('../scheduleHostLifecycle', () => ({
    onHostVisible: (fn: () => void) => { wiring.visible.add(fn); return () => { wiring.visible.delete(fn) } },
    onHostHidden: (fn: () => void) => { wiring.hidden.add(fn); return () => { wiring.hidden.delete(fn) } },
}))
vi.mock('../scheduleIntake', () => ({
    onIntakeSettled: (fn: () => void) => { wiring.settled.add(fn); return () => { wiring.settled.delete(fn) } },
    onStaleScheduleIds: (fn: (ids: readonly string[]) => void) => { wiring.stale.add(fn); return () => { wiring.stale.delete(fn) } },
}))
vi.mock('../scheduledRunBoot', () => ({
    registerNativeSync: (start: null | ((trigger: 'boot') => Promise<void>)) => { wiring.registered.push(start) },
    activeClaimPort: () => null,
    startScheduledRunsIfOn: async () => true,
}))
vi.mock('../schedulePrepare', () => ({ prepareDueEntry: async () => ({ ok: false, reason: 'unarmed' }) }))
vi.mock('../scheduleReconcile', () => ({
    createReconciler: () => ({
        reconcileContent: async (trigger: string) => {
            wiring.reconcile.push(trigger)
            wiring.lastRound = wiring.marks
            return { kind: 'empty', owed: false }
        },
        onHide: async () => { wiring.hides += 1; return null },
        owed: () => false,
        lastRoundMarks: () => wiring.lastRound,
        dispose: () => { },
    }),
}))
vi.mock('../scheduleRevoke', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../scheduleRevoke')>()),
    revoke: async (spec: { nulls?: string[] }) => {
        wiring.revoked.push([...(spec.nulls ?? [])])
        return wiring.revokeAnswer
    },
    registerReconcile: (fn: null | ((trigger: 'command') => void)) => { wiring.reconcileRequester = fn },
}))

import { MARK_MAX_WAIT_MS, MARK_TICK_MS, resetNativeSyncForTests, startNativeSync } from '../scheduleNativeSync'

type RecordedTimer = { ms: number, fn: () => void, live: boolean }

/** Timers that never run by themselves: a test fires them. */
function recordedTimers() {
    const all: RecordedTimer[] = []
    return {
        set: (fn: () => void, ms: number): ReturnType<typeof setTimeout> => {
            const timer: RecordedTimer = { ms, fn, live: true }
            all.push(timer)
            return timer as unknown as ReturnType<typeof setTimeout>
        },
        clear: (handle: ReturnType<typeof setTimeout>): void => {
            (handle as unknown as RecordedTimer).live = false
        },
        live: (): RecordedTimer[] => all.filter((timer) => timer.live),
        fire: (timer: RecordedTimer): void => {
            timer.live = false
            timer.fn()
        },
    }
}
const NOW = Date.UTC(2026, 11, 19, 12, 0)
let clock: number
let timers: ReturnType<typeof recordedTimers>

async function start(visible = true): Promise<void> {
    await startNativeSync({
        marks: () => wiring.marks, timers, now: () => clock, zone: () => 'UTC', visible: () => visible,
        prepare: async () => ({ ok: false, reason: 'unarmed' }), startRunner: async () => true, port: () => null,
    })
}

/** Advances the clock one tick and fires the tick timer that is live. */
function tick(): void {
    clock += MARK_TICK_MS
    const live = timers.live().filter((timer) => timer.ms === MARK_TICK_MS)
    expect(live).toHaveLength(1)
    timers.fire(live[0])
}

beforeEach(() => {
    clock = NOW
    wiring.visible.clear()
    wiring.hidden.clear()
    wiring.settled.clear()
    wiring.stale.clear()
    wiring.registered.length = 0
    wiring.reconcile.length = 0
    wiring.hides = 0
    wiring.lastRound = 0
    wiring.marks = 0
    wiring.revoked.length = 0
    wiring.revokeAnswer = { ok: true, sent: true }
    timers = recordedTimers()
})

afterEach(() => {
    resetNativeSyncForTests()
})

describe('a change of the plugin interceptors that run', () => {
    test('asks for a round at once, with no save mark, and no longer after the stop', async () => {
        const { setMayEditGuardedRequests } = await import('../../../../plugins/apiV3/pluginRequestEdits.svelte')
        await start(false)
        setMayEditGuardedRequests('a', true)
        expect(wiring.reconcile).toEqual(['interceptors'])
        setMayEditGuardedRequests('a', false)
        expect(wiring.reconcile).toEqual(['interceptors', 'interceptors'])
        resetNativeSyncForTests()
        setMayEditGuardedRequests('a', true)
        setMayEditGuardedRequests('a', false)
        expect(wiring.reconcile).toHaveLength(2)
    })
})

describe('registration', () => {
    test('the boot reconcile is registered with the boot and runs the boot trigger', async () => {
        await start()
        const registered = wiring.registered[wiring.registered.length - 1]
        expect(registered).not.toBeNull()
        await registered?.('boot')
        expect(wiring.reconcile).toEqual(['boot'])
    })

    test('a command end() reaches the reconcile through the registered requester', async () => {
        await start()
        wiring.reconcileRequester?.('command')
        expect(wiring.reconcile).toEqual(['command'])
    })

    test('visible, intake-settled and the hide hook are subscribed, and stop() removes everything', async () => {
        await start()
        expect([wiring.visible.size, wiring.hidden.size, wiring.settled.size, wiring.stale.size]).toEqual([1, 1, 1, 1])
        for (const fn of wiring.visible) {
            fn()
        }
        for (const fn of wiring.settled) {
            fn()
        }
        for (const fn of wiring.hidden) {
            fn()
        }
        expect(wiring.reconcile).toEqual(['visible', 'intake-settled'])
        expect(wiring.hides).toBe(1)

        resetNativeSyncForTests()
        expect([wiring.visible.size, wiring.hidden.size, wiring.settled.size, wiring.stale.size]).toEqual([0, 0, 0, 0])
        expect(timers.live()).toEqual([])
        expect(wiring.registered[wiring.registered.length - 1]).toBeNull()
        expect(wiring.reconcileRequester).toBeNull()
    })

    test('a second start stops the first installation', async () => {
        await start()
        await start()
        expect(wiring.visible.size).toBe(1)
    })
})

describe('A2-T29 the save-mark timer', () => {
    test('with the counter unchanged no round runs, however many ticks pass', async () => {
        await start()
        for (let i = 0; i < 20; i++) {
            tick()
        }
        expect(wiring.reconcile).toEqual([])
    })

    test('a move that then holds still for one tick runs one round, and the round itself ends the trigger', async () => {
        await start()
        wiring.marks = 5
        tick()
        expect(wiring.reconcile).toEqual([])
        tick()
        expect(wiring.reconcile).toEqual(['marks'])
        for (let i = 0; i < 10; i++) {
            tick()
        }
        expect(wiring.reconcile).toEqual(['marks'])
    })

    test('a counter that keeps moving runs a round once 30 s have passed since the first move, not before', async () => {
        await start()
        // The first tick that sees the move is the start of the wait.
        const ticks = MARK_MAX_WAIT_MS / MARK_TICK_MS + 1
        for (let i = 1; i <= ticks; i++) {
            wiring.marks += 1
            tick()
            expect(wiring.reconcile).toEqual(i === ticks ? ['marks'] : [])
            if (i === ticks) {
                break
            }
        }
    })

    test('the timers exist only while visible: hidden clears them, visible sets them again', async () => {
        await start()
        expect(timers.live()).toHaveLength(2)
        for (const fn of wiring.hidden) {
            fn()
        }
        expect(timers.live()).toEqual([])
        for (const fn of wiring.visible) {
            fn()
        }
        expect(timers.live()).toHaveLength(2)
    })

    test('a page that starts hidden sets no timer', async () => {
        await start(false)
        expect(timers.live()).toEqual([])
    })
})

describe('A2-T29 the local-day rollover', () => {
    test('a timer at the next local midnight runs one round and arms the next midnight', async () => {
        await start()
        const midnight = timers.live().find((timer) => timer.ms !== MARK_TICK_MS)
        expect(midnight?.ms).toBe(Date.UTC(2026, 11, 20) - NOW + 1_000)
        clock = Date.UTC(2026, 11, 20) + 1_000
        timers.fire(midnight as NonNullable<typeof midnight>)
        expect(wiring.reconcile).toEqual(['day'])
        expect(timers.live().find((timer) => timer.ms !== MARK_TICK_MS)?.ms).toBe(86_400_000)
    })
})

describe('A2-T34 stale ids are revoked', () => {
    test('a stale id is revoked once; the same id on a later pass is not sent again, and a refused revoke is retried', async () => {
        await start()
        const [report] = [...wiring.stale]
        report(['S1'])
        await Promise.resolve()
        await Promise.resolve()
        report(['S1', 'S2'])
        await Promise.resolve()
        await Promise.resolve()
        expect(wiring.revoked).toEqual([['S1'], ['S2']])

        wiring.revokeAnswer = { ok: false, sent: false }
        report(['S3'])
        await Promise.resolve()
        await Promise.resolve()
        report(['S3'])
        await Promise.resolve()
        expect(wiring.revoked).toEqual([['S1'], ['S2'], ['S3'], ['S3']])
    })
})
