import { describe, expect, test } from 'vitest'
import {
    beginToolRound, budgetGate, capError, capResult, capTextFor, dispatchGateOf, gateResult, newToolLoop, reportToolStep, rootOf, roundLimitOf, toolBlockGate,
    TOOL_LOOP_MAX_CONSECUTIVE_ERRORS, TOOL_LOOP_MAX_ROUNDS, type ToolLoopState, type ToolStepOutcome,
} from '../toolLoop'

/**
 * The round limit of a turn (S-T4) and the cap link of a sub-task (A-T3..A-T6 at the state level): a root is capped at its
 * own limit, a child draws from the root's remaining rounds and leaves a wind-down round and the parent's reserved round.
 */

function rootAt(limit: number | undefined, rounds = 0): ToolLoopState {
    const root = newToolLoop(null)
    if (limit !== undefined) {
        root.maxRounds = limit
    }
    root.rounds = rounds
    return root
}

function childOf(root: ToolLoopState): ToolLoopState {
    return { rounds: 0, capped: false, signal: root.signal, parent: root }
}

function spend(state: ToolLoopState): ReturnType<typeof beginToolRound> {
    return beginToolRound({ toolLoop: state })
}

describe('S-T4 the limit of a root', () => {
    test('the failure of a capped turn names the turn\'s own limit, in every form', () => {
        const text = capTextFor(rootAt(40))
        expect(text).toContain('40')
        expect(capResult(rootAt(40))).toMatchObject({ type: 'fail', result: text })
        expect(gateResult('cap', rootAt(40))).toMatchObject({ type: 'fail', result: text })
        expect(capError(rootAt(40)).message).toBe(text)
    })

    test.each([25, 4, 40, 250])('a root at %d rounds goes that many times and then caps', (limit) => {
        const root = rootAt(limit)
        for (let round = 0; round < limit; round++) {
            expect(spend(root)).toBe('go')
        }

        expect(root.rounds).toBe(limit)
        expect(spend(root)).toBe('cap')
        expect(root.capped).toBe(true)
    })

    test('a root with no maxRounds caps at 25', () => {
        const root = rootAt(undefined)
        for (let round = 0; round < TOOL_LOOP_MAX_ROUNDS; round++) {
            expect(spend(root)).toBe('go')
        }

        expect(spend(root)).toBe('cap')
        expect(root.rounds).toBe(25)
    })

    test.each([NaN, Infinity, -Infinity, 0, -3, 2.5, Number.MAX_VALUE])('a maxRounds of %s fails closed to 25', (junk) => {
        const root = rootAt(junk)

        expect(roundLimitOf(root)).toBe(25)
        for (let round = 0; round < 25; round++) {
            expect(spend(root)).toBe('go')
        }
        expect(spend(root)).toBe('cap')
    })

    test('a maxRounds above the ceiling is cut to 250', () => {
        expect(roundLimitOf(rootAt(99999))).toBe(250)
    })

    test('S-T10 a root made by newToolLoop has no maxRounds, so the other tool loops keep 25', () => {
        const root = newToolLoop(null)

        expect(root.maxRounds).toBeUndefined()
        expect(roundLimitOf(root)).toBe(25)
    })

    test('the cap text names the limit of the turn and the default text names 25', () => {
        expect(capTextFor(rootAt(40))).toContain('40 rounds')
        expect(capTextFor(rootAt(40))).not.toContain('25')
        expect(capTextFor(rootAt(undefined))).toContain('25 rounds')
    })
})

describe('the cap link of a sub-task', () => {
    test('rootOf follows exactly one link', () => {
        const root = rootAt(40)
        const child = childOf(root)

        expect(rootOf(root)).toBe(root)
        expect(rootOf(child)).toBe(root)
        expect(roundLimitOf(child)).toBe(40)
    })

    test('a limit set on a child is never read', () => {
        const root = rootAt(40)
        const child = childOf(root)
        child.maxRounds = 5

        expect(roundLimitOf(child)).toBe(40)
    })

    // The parent's delegating response is already charged when the child starts: the root is at L-3, so the child runs one
    // round (L-2), the wind-down is charged at L-1 and the parent keeps round L.
    test.each([25, 4, 40])('L=%d: child round, then the wind-down, then the child is capped without capping the root', (limit) => {
        const root = rootAt(limit, limit - 3)
        const child = childOf(root)

        expect(spend(child)).toBe('go')
        expect(root.rounds).toBe(limit - 2)
        expect(child.windDown).toBeUndefined()

        expect(spend(child)).toBe('go')
        expect(root.rounds).toBe(limit - 1)
        expect(child.windDown).toBe(true)
        expect(toolBlockGate({ toolLoop: child })).toBe('go')

        expect(spend(child)).toBe('cap')
        expect(child.childCapped).toBe(true)
        expect(root.capped).toBe(false)
        expect(root.rounds).toBe(limit - 1)
        expect(toolBlockGate({ toolLoop: child })).toBe('cap')
        expect(toolBlockGate({ toolLoop: root })).toBe('go')
    })

    test.each([25, 4, 40])('L=%d: the parent keeps its reserved round and is capped after it', (limit) => {
        const root = rootAt(limit, limit - 3)
        const child = childOf(root)
        spend(child)
        spend(child)
        spend(child)

        expect(spend(root)).toBe('go')
        expect(root.rounds).toBe(limit)
        expect(spend(root)).toBe('cap')
        expect(root.capped).toBe(true)
    })

    test.each([25, 4, 40])('L=%d: a child that starts at L-1 is capped at once', (limit) => {
        const root = rootAt(limit, limit - 1)
        const child = childOf(root)

        expect(spend(child)).toBe('cap')
        expect(child.childCapped).toBe(true)
        expect(root.rounds).toBe(limit - 1)
        expect(root.capped).toBe(false)
    })

    test.each([25, 4, 40])('L=%d: a child that starts at L-2 gets only the wind-down round', (limit) => {
        const root = rootAt(limit, limit - 2)
        const child = childOf(root)

        expect(spend(child)).toBe('go')
        expect(child.windDown).toBe(true)
        expect(root.rounds).toBe(limit - 1)
        expect(spend(child)).toBe('cap')
    })

    test('a capped root caps its child, and a child under a child is capped', () => {
        const root = rootAt(40, 3)
        root.capped = true
        expect(spend(childOf(root))).toBe('cap')
        expect(toolBlockGate({ toolLoop: childOf(root) })).toBe('cap')

        const live = rootAt(40, 3)
        const grandchild = childOf(childOf(live))
        expect(spend(grandchild)).toBe('cap')
        expect(live.rounds).toBe(3)
        expect(toolBlockGate({ toolLoop: grandchild })).toBe('cap')
    })

    test('a child never charges more than the root has left, whatever it asks', () => {
        const root = rootAt(40)
        const child = childOf(root)
        for (let attempt = 0; attempt < 100; attempt++) {
            spend(child)
        }

        expect(root.rounds).toBe(39)
        expect(root.capped).toBe(false)
    })
})

describe('A-T6 errors and gates are the root\'s', () => {
    function report(state: ToolLoopState, ...outcomes: ToolStepOutcome[]) {
        for (const outcome of outcomes) {
            reportToolStep(state, 'calculate', {}, outcome)
        }
    }

    test('three parent errors and two child errors cap the root as error-capped, and the child carries no count', () => {
        const root = newToolLoop(null)
        root.maxConsecutiveErrors = TOOL_LOOP_MAX_CONSECUTIVE_ERRORS
        const child = childOf(root)

        report(root, 'error', 'error', 'error')
        report(child, 'error')
        expect(root.capped).toBe(false)
        report(child, 'error')

        expect(root.capped).toBe(true)
        expect(root.errorCapped).toBe(true)
        expect(child.consecutiveErrors).toBeUndefined()
        expect(child.capped).toBe(false)
    })

    test('a call that ran in the child resets the root count', () => {
        const root = newToolLoop(null)
        root.maxConsecutiveErrors = 5
        const child = childOf(root)

        report(root, 'error', 'error', 'error', 'error')
        report(child, 'ran')
        report(root, 'error')

        expect(root.capped).toBe(false)
    })

    test('a child step reaches the child hook and not the root hook', () => {
        const root = newToolLoop(null)
        const seen: string[] = []
        root.onStep = () => seen.push('root')
        const child = childOf(root)
        child.onStep = () => seen.push('child')

        report(child, 'ran')

        expect(seen).toEqual(['child'])
    })

    test('the budget and the dispatch gate asked of a child are the root\'s', async () => {
        const root = newToolLoop(null)
        let asked = 0
        root.budget = async () => { asked++; return 'stop' }
        root.dispatchGate = () => 'stop'
        const child = childOf(root)

        expect(await budgetGate(child)).toBe('stop')
        expect(asked).toBe(1)
        expect(dispatchGateOf(child)).toBe('stop')
    })
})
