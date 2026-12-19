/**
 * The page-life report door: a report is delivered at most once, keyed by what was delivered and not by what was offered. The
 * mutants "no delivered set" and "the key is added when offered instead of when a listener took it" turn these red.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ScheduleOutcomeReport } from '../scheduleLedger'
import { deliver, emitScheduleRunEvent, onScheduleRunEvent, resetScheduleRunEventsForTests, type ScheduleRunEvent } from '../scheduleRunEvents'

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

describe('deliver', () => {
    test('the same report is delivered once, however many sources offer it', () => {
        const seen: ScheduleRunEvent[] = []
        onScheduleRunEvent((event) => seen.push(event))
        expect(deliver(REPORT)).toBe(true)
        expect(deliver({ ...REPORT })).toBe(false)
        expect(seen).toEqual([{ kind: 'outcome', report: REPORT }])
    })

    test('a report with another time or state is another report', () => {
        const seen: ScheduleRunEvent[] = []
        onScheduleRunEvent((event) => seen.push(event))
        deliver(REPORT)
        deliver({ ...REPORT, at: 6 })
        deliver({ ...REPORT, state: 'missed' })
        expect(seen).toHaveLength(3)
    })

    test('a report no listener took is not remembered: offered again with a listener, it is delivered once', () => {
        expect(deliver(REPORT)).toBe(false)
        const seen: ScheduleRunEvent[] = []
        onScheduleRunEvent((event) => seen.push(event))
        expect(deliver(REPORT)).toBe(true)
        expect(deliver(REPORT)).toBe(false)
        expect(seen).toHaveLength(1)
    })

    test('an injected notify that refuses the report once leaves it unremembered, and the next offer delivers it once', () => {
        const taken: ScheduleRunEvent[] = []
        let accept = false
        const notify = (event: ScheduleRunEvent): boolean => {
            if (accept) {
                taken.push(event)
            }
            return accept
        }
        expect(deliver(REPORT, notify)).toBe(false)
        accept = true
        expect(deliver(REPORT, notify)).toBe(true)
        expect(deliver(REPORT, notify)).toBe(false)
        expect(taken).toHaveLength(1)
    })

    test('a listener that throws once and then takes the same key: exactly one delivery on the second call', () => {
        let calls = 0
        const seen: ScheduleRunEvent[] = []
        onScheduleRunEvent((event) => {
            calls += 1
            if (calls === 1) {
                throw new Error('first offer is not taken')
            }
            seen.push(event)
        })
        expect(deliver(REPORT)).toBe(false)
        expect(deliver(REPORT)).toBe(true)
        expect(deliver(REPORT)).toBe(false)
        expect(seen).toHaveLength(1)
    })
})
