/**
 * The page-life report door: a report is shown at most once, keyed by what a listener took and not by what was offered, and the
 * drain request that follows an attach or an outcome is never lost. The mutants "no shown set", "the key is added when offered",
 * "done passes", "a request before the drain is registered is dropped", "the rerun reuses the first ids" turn these red.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ScheduleOutcomeReport } from '../scheduleLedger'
import {
    emitScheduleRunEvent, onScheduleRunEvent, requestReportDrain, resetScheduleRunEventsForTests, setReportDrain, showReport, type ScheduleRunEvent,
} from '../scheduleRunEvents'

const REPORT: ScheduleOutcomeReport = { id: 'r1', slot: '2026-12-19T07:00', slotAt: 1, state: 'failed', reason: 'interrupted', at: 5 }

beforeEach(() => {
    resetScheduleRunEventsForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('emitScheduleRunEvent', () => {
    test('with no listener an event is not taken', () => {
        expect(emitScheduleRunEvent({ kind: 'clock-changed', id: 'r1', slotAt: 1 })).toBe(false)
    })

    test('a listener receives the typed event and can unsubscribe', () => {
        const seen: ScheduleRunEvent[] = []
        const off = onScheduleRunEvent((event) => seen.push(event))
        expect(emitScheduleRunEvent({ kind: 'clock-changed', id: 'r1', slotAt: 1 })).toBe(true)
        off()
        expect(emitScheduleRunEvent({ kind: 'clock-changed', id: 'r1', slotAt: 2 })).toBe(false)
        expect(seen).toEqual([{ kind: 'clock-changed', id: 'r1', slotAt: 1 }])
    })

    test('a throwing listener is logged and does not take the event', () => {
        onScheduleRunEvent(() => { throw new Error('boom') })
        expect(emitScheduleRunEvent({ kind: 'clock-changed', id: 'r1', slotAt: 1 })).toBe(false)
        expect(console.error).toHaveBeenCalled()
    })
})

describe('T14: showReport', () => {
    test('the same report is shown once, however many sources offer it, and the second offer answers already', () => {
        const seen: ScheduleRunEvent[] = []
        onScheduleRunEvent((event) => seen.push(event))
        expect(showReport(REPORT)).toBe('shown')
        expect(showReport({ ...REPORT })).toBe('already')
        expect(seen).toEqual([{ kind: 'outcome', report: REPORT }])
    })

    test('a report with another time or state is another report', () => {
        const seen: ScheduleRunEvent[] = []
        onScheduleRunEvent((event) => seen.push(event))
        showReport(REPORT)
        showReport({ ...REPORT, at: 6 })
        showReport({ ...REPORT, state: 'missed' })
        expect(seen).toHaveLength(3)
    })

    test('a done report is not reportable: no event, and it answers before the shown set is read', () => {
        const seen: ScheduleRunEvent[] = []
        onScheduleRunEvent((event) => seen.push(event))
        expect(showReport({ ...REPORT, state: 'done' })).toBe('not-reportable')
        expect(showReport({ ...REPORT, state: 'claimed' })).toBe('not-reportable')
        expect(seen).toEqual([])
        for (const state of ['failed', 'skipped', 'missed'] as const) {
            expect(showReport({ ...REPORT, state, at: 99 })).toBe('shown')
        }
    })

    test('a report no listener took is not remembered: it answers not-taken, and offered again with a listener it is shown once', () => {
        expect(showReport(REPORT)).toBe('not-taken')
        const seen: ScheduleRunEvent[] = []
        onScheduleRunEvent((event) => seen.push(event))
        expect(showReport(REPORT)).toBe('shown')
        expect(showReport(REPORT)).toBe('already')
        expect(seen).toHaveLength(1)
    })

    test('an injected notify that refuses the report once leaves it unremembered, and the next offer shows it once', () => {
        const taken: ScheduleRunEvent[] = []
        let accept = false
        const notify = (event: ScheduleRunEvent): boolean => {
            if (accept) {
                taken.push(event)
            }
            return accept
        }
        expect(showReport(REPORT, notify)).toBe('not-taken')
        accept = true
        expect(showReport(REPORT, notify)).toBe('shown')
        expect(showReport(REPORT, notify)).toBe('already')
        expect(taken).toHaveLength(1)
    })

    test('a listener that throws once and then takes the same key: exactly one show on the second call', () => {
        let calls = 0
        const seen: ScheduleRunEvent[] = []
        onScheduleRunEvent((event) => {
            calls += 1
            if (calls === 1) {
                throw new Error('first offer is not taken')
            }
            seen.push(event)
        })
        expect(showReport(REPORT)).toBe('not-taken')
        expect(showReport(REPORT)).toBe('shown')
        expect(showReport(REPORT)).toBe('already')
        expect(seen).toHaveLength(1)
    })
})

describe('T13: the drain request', () => {
    const flushMicrotasks = async (times = 20): Promise<void> => {
        for (let i = 0; i < times; i++) {
            await Promise.resolve()
        }
    }
    const gated = () => {
        const calls: Array<readonly string[] | null> = []
        const gates: Array<() => void> = []
        const drain = vi.fn(async (ids: readonly string[] | null) => {
            calls.push(ids)
            await new Promise<void>((resolve) => { gates.push(resolve) })
        })
        return { calls, gates, drain }
    }

    test('attaching a listener requests a full drain', async () => {
        const drain = vi.fn(async () => { })
        setReportDrain(drain)
        expect(drain).not.toHaveBeenCalled()
        onScheduleRunEvent(() => { })
        await flushMicrotasks()
        expect(drain).toHaveBeenCalledTimes(1)
        expect(drain).toHaveBeenCalledWith(null)
    })

    test('a request made before the drain is registered runs once at registration, with the ids asked', async () => {
        await requestReportDrain(['a'])
        await requestReportDrain(['b'])
        const drain = vi.fn(async () => { })
        setReportDrain(drain)
        await flushMicrotasks()
        expect(drain).toHaveBeenCalledTimes(1)
        expect([...(drain.mock.calls[0] as unknown as [string[]])[0]].sort()).toEqual(['a', 'b'])
    })

    test('registering a drain with nothing requested runs nothing', async () => {
        const drain = vi.fn(async () => { })
        setReportDrain(drain)
        await flushMicrotasks()
        expect(drain).not.toHaveBeenCalled()
    })

    test('ids requested during a drain are drained once more, as one union', async () => {
        const g = gated()
        setReportDrain(g.drain)
        const first = requestReportDrain(['a'])
        await flushMicrotasks()
        void requestReportDrain(['b'])
        void requestReportDrain(['c'])
        void requestReportDrain(['b'])
        expect(g.calls).toEqual([['a']])
        g.gates[0]()
        await flushMicrotasks()
        expect(g.calls).toHaveLength(2)
        expect([...(g.calls[1] as string[])].sort()).toEqual(['b', 'c'])
        g.gates[1]()
        await first
        expect(g.calls).toHaveLength(2)
    })

    test('a full request during a drain absorbs the ids and the rerun is full', async () => {
        const g = gated()
        setReportDrain(g.drain)
        const first = requestReportDrain(['a'])
        await flushMicrotasks()
        void requestReportDrain(['b'])
        void requestReportDrain(null)
        void requestReportDrain(['c'])
        g.gates[0]()
        await flushMicrotasks()
        expect(g.calls).toEqual([['a'], null])
        g.gates[1]()
        await first
    })

    test('a drain that throws is logged, never rejects, and the next request runs again', async () => {
        let calls = 0
        const drain = vi.fn(async () => {
            calls += 1
            if (calls === 1) {
                throw new Error('boom')
            }
        })
        setReportDrain(drain)
        await expect(requestReportDrain(['a'])).resolves.toBeUndefined()
        expect(console.error).toHaveBeenCalled()
        await expect(requestReportDrain(['a'])).resolves.toBeUndefined()
        expect(drain).toHaveBeenCalledTimes(2)
    })

    test('a reset forgets the drain and the pending request', async () => {
        await requestReportDrain(['a'])
        resetScheduleRunEventsForTests()
        const drain = vi.fn(async () => { })
        setReportDrain(drain)
        await flushMicrotasks()
        expect(drain).not.toHaveBeenCalled()
        resetScheduleRunEventsForTests()
        await requestReportDrain(['a'])
        expect(drain).not.toHaveBeenCalled()
    })
})