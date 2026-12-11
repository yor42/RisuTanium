// MEASURE is true under vitest because import.meta.env.DEV is true; the first test asserts it, so a run where it is
// false fails loudly instead of passing vacuously.
import { beforeEach, describe, expect, it } from 'vitest'
import { MEASURE } from './memory/measureFlag'
import { noteEditDisplayCall, noteEditDisplayPass, noteEditDisplayTrigger, type EditDisplayHandle } from './editDisplayMeasure'

function handleOf(target: object): EditDisplayHandle {
    return (target as { __risuEditDisplay: EditDisplayHandle }).__risuEditDisplay
}

describe('editDisplayMeasure', () => {
    let target: object

    beforeEach(() => {
        target = {}
        noteEditDisplayTrigger(0, target)
        handleOf(target).reset()
        target = {}
    })

    it('runs under a measurement flag', () => {
        expect(MEASURE).toBe(true)
    })

    it('counts skipped and listened calls, distinct rows and pass classes', () => {
        noteEditDisplayCall(3, 10, 2, { outcome: 'listen', listenMs: 1.5 }, target)
        noteEditDisplayCall(3, 12, 0.2, { outcome: 'skip', listenMs: 0 }, target)
        noteEditDisplayCall(4, 14, 0.3, { listenMs: 0 }, target)
        noteEditDisplayPass(2.2, 4, 1, 1, target)
        noteEditDisplayPass(0.5, 4, 1, 0, target)
        noteEditDisplayPass(0.1, 2, 0, 0, target)
        noteEditDisplayTrigger(7, target)
        const { totals, calls } = handleOf(target).snapshot()
        expect(totals.calls).toBe(3)
        expect(totals.listenCalls).toBe(1)
        expect(totals.skipCalls).toBe(2)
        expect(totals.listenMs).toBeCloseTo(1.5)
        expect(totals.distinctRows).toBe(2)
        expect(totals.passes).toBe(3)
        expect(totals.passesWithListen).toBe(1)
        expect(totals.passesAllSkip).toBe(1)
        expect(totals.passesWithoutLua).toBe(1)
        expect(totals.triggers).toBe(10)
        expect(totals.luaTriggers).toBe(2)
        expect(totals.displayTriggerRuns).toBe(1)
        expect(totals.displayTriggerMs).toBe(7)
        expect(calls.map((call) => call.outcome)).toEqual(['listen', 'skip', 'skip'])
    })

    it('reset clears totals and calls', () => {
        noteEditDisplayCall(1, 0, 1, { outcome: 'listen', listenMs: 1 }, target)
        handleOf(target).reset()
        const { totals, calls } = handleOf(target).snapshot()
        expect(totals.calls).toBe(0)
        expect(totals.distinctRows).toBe(0)
        expect(calls).toEqual([])
    })
})
