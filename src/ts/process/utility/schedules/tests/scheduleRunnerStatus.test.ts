/**
 * The shared runner status: a change is told to subscribers and emitted once as `runner-status`; no change is silent; a
 * subscription neither requests a report drain nor takes outcome events. Guards over a new module.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { emitScheduleRunEvent, onScheduleRunEvent, resetScheduleRunEventsForTests, setReportDrain, type ScheduleRunEvent } from '../scheduleRunEvents'
import { currentRunnerStatus, onRunnerStatus, resetRunnerStatusForTests, setRunnerStatus } from '../scheduleRunnerStatus'

beforeEach(() => {
    resetScheduleRunEventsForTests()
    resetRunnerStatusForTests()
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('the runner status', () => {
    test('T5 it starts as waiting-for-host', () => {
        expect(currentRunnerStatus()).toBe('waiting-for-host')
    })

    test('T5 a change tells every subscriber and emits one runner-status event; an unchanged status does neither', () => {
        const events: ScheduleRunEvent[] = []
        onScheduleRunEvent((event) => { events.push(event) })
        const seen: string[] = []
        onRunnerStatus((next) => { seen.push(next) })
        setRunnerStatus('running')
        setRunnerStatus('running')
        setRunnerStatus('gave-up')
        expect(seen).toEqual(['running', 'gave-up'])
        expect(events.filter((event) => event.kind === 'runner-status')).toEqual([
            { kind: 'runner-status', status: 'running' },
            { kind: 'runner-status', status: 'gave-up' },
        ])
        expect(currentRunnerStatus()).toBe('gave-up')
    })

    test('T5 the status is set before the subscribers run, and a throwing subscriber blocks neither the others nor the event', () => {
        vi.spyOn(console, 'error').mockImplementation(() => { })
        const events: ScheduleRunEvent[] = []
        onScheduleRunEvent((event) => { events.push(event) })
        const read: string[] = []
        onRunnerStatus(() => { throw new Error('boom') })
        onRunnerStatus(() => { read.push(currentRunnerStatus()) })
        setRunnerStatus('running')
        expect(read).toEqual(['running'])
        expect(events.filter((event) => event.kind === 'runner-status')).toHaveLength(1)
    })

    test('T5 the remover stops the notifications', () => {
        const seen: string[] = []
        const off = onRunnerStatus((next) => { seen.push(next) })
        off()
        setRunnerStatus('running')
        expect(seen).toEqual([])
    })

    test('T5 a subscription requests no report drain and is no taker of events', async () => {
        const drain = vi.fn(async () => { })
        setReportDrain(drain)
        onRunnerStatus(() => { })
        await Promise.resolve()
        await Promise.resolve()
        expect(drain).not.toHaveBeenCalled()
        expect(emitScheduleRunEvent({ kind: 'probe-gave-up' })).toBe(false)
    })
})
