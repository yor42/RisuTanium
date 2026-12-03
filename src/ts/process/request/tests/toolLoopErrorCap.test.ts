import { describe, expect, test } from 'vitest'
import { beginToolRound, newToolLoop, reportToolStep, toolBlockGate, TOOL_LOOP_MAX_CONSECUTIVE_ERRORS, type ToolStepOutcome } from '../toolLoop'

/** The consecutive-error cap: only a loop that sets `maxConsecutiveErrors` is capped, and only by 'error' steps. */

function loopWithCap() {
    const state = newToolLoop(null)
    state.maxConsecutiveErrors = TOOL_LOOP_MAX_CONSECUTIVE_ERRORS
    return state
}

function report(state: ReturnType<typeof newToolLoop>, ...outcomes: ToolStepOutcome[]) {
    for (const outcome of outcomes) {
        reportToolStep(state, 'write_file', { path: 'a.md' }, outcome)
    }
}

describe('consecutive tool-call error cap', () => {
    test('the cap is five', () => {
        expect(TOOL_LOOP_MAX_CONSECUTIVE_ERRORS).toBe(5)
    })

    test('the fifth consecutive error caps the turn and marks it error-capped', () => {
        const state = loopWithCap()
        report(state, 'error', 'error', 'error', 'error')
        expect(state.capped).toBe(false)
        expect(state.errorCapped).toBeUndefined()

        report(state, 'error')

        expect(state.capped).toBe(true)
        expect(state.errorCapped).toBe(true)
        expect(toolBlockGate({ toolLoop: state })).toBe('cap')
        expect(beginToolRound({ toolLoop: state })).toBe('cap')
    })

    test('a call that ran resets the streak', () => {
        const state = loopWithCap()
        report(state, 'error', 'error', 'error', 'error', 'ran', 'error', 'error', 'error', 'error')
        expect(state.capped).toBe(false)

        report(state, 'error')

        expect(state.capped).toBe(true)
    })

    test('denied, refused and stopped neither count nor reset', () => {
        const state = loopWithCap()
        report(state, 'error', 'error', 'denied', 'error', 'refused', 'error', 'stopped')
        expect(state.capped).toBe(false)

        report(state, 'error')

        expect(state.capped).toBe(true)
    })

    test('a loop without maxConsecutiveErrors is never error-capped', () => {
        const state = newToolLoop(null)
        report(state, 'error', 'error', 'error', 'error', 'error', 'error', 'error')
        expect(state.capped).toBe(false)
        expect(state.errorCapped).toBeUndefined()
    })

    test('the count advances even when the loop has no step hook', () => {
        const state = loopWithCap()
        expect(state.onStep).toBeUndefined()
        report(state, 'error', 'error', 'error', 'error', 'error')
        expect(state.errorCapped).toBe(true)
    })
})
