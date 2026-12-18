/**
 * T-V1: the page's Quit handshake against an injected save loop. The fake's commit registry fires each callback once
 * and forgets it, as `afterNextSaveCommit` does, so a missing re-arm or a late registration is observable.
 */
import { describe, expect, test } from 'vitest'
import { runQuitHandshake, type QuitHandshakeDeps } from './quitHandshake'

interface FakeLoop {
    deps: QuitHandshakeDeps
    log: string[]
    state: { marks: number, committed: number, stopped: boolean, live: boolean }
    /** Marks the flush adds, in order. */
    flushMarks: { count: number }
    /** Marks added by the settle step. */
    settleMarks: { count: number }
    /** A commit covering `covered` marks fires the registered callbacks once. */
    commit: (covered: number) => void
    stop: () => void
    pendingCommitCallbacks: () => number
    confirms: () => number
}

function fakeLoop(options: { marks?: number, committed?: number, stopped?: boolean, live?: boolean } = {}): FakeLoop {
    const state = {
        marks: options.marks ?? 0,
        committed: options.committed ?? 0,
        stopped: options.stopped ?? false,
        live: options.live ?? true,
    }
    const log: string[] = []
    const flushMarks = { count: 0 }
    const settleMarks = { count: 0 }
    let commitCallbacks = new Set<() => void>()
    const stopCallbacks = new Set<() => void>()
    let confirmCount = 0
    const deps: QuitHandshakeDeps = {
        flushPage: () => {
            log.push('flush')
            state.marks += flushMarks.count
        },
        settle: () => {
            log.push('settle')
            state.marks += settleMarks.count
        },
        getMarkCount: () => {
            log.push('target')
            return state.marks
        },
        getCommittedMarkCount: () => state.committed,
        isStopped: () => state.stopped,
        hasLiveLoop: () => state.live,
        requestSaveNow: () => {
            log.push('requestSaveNow')
        },
        onStopped: (callback) => {
            log.push('onStopped')
            stopCallbacks.add(callback)
            if (state.stopped) {
                callback()
            }
            return () => {
                stopCallbacks.delete(callback)
            }
        },
        afterNextCommit: (callback) => {
            log.push('afterNextCommit')
            commitCallbacks.add(callback)
        },
        confirm: () => {
            confirmCount += 1
            log.push('confirm')
        },
    }
    return {
        deps,
        log,
        state,
        flushMarks,
        settleMarks,
        commit: (covered) => {
            state.committed = Math.max(state.committed, covered)
            const fire = [...commitCallbacks]
            commitCallbacks = new Set()
            for (const callback of fire) {
                callback()
            }
        },
        stop: () => {
            state.stopped = true
            for (const callback of [...stopCallbacks]) {
                callback()
            }
        },
        pendingCommitCallbacks: () => commitCallbacks.size,
        confirms: () => confirmCount,
    }
}

describe('runQuitHandshake', () => {
    test('flushes, settles, then takes the target, in that order', () => {
        const loop = fakeLoop({ marks: 1, committed: 1 })
        runQuitHandshake(loop.deps)
        expect(loop.log.slice(0, 3)).toEqual(['flush', 'settle', 'target'])
    })

    test('confirms at once when everything marked is committed, with no save request', () => {
        const loop = fakeLoop({ marks: 4, committed: 4 })
        runQuitHandshake(loop.deps)
        expect(loop.confirms()).toBe(1)
        expect(loop.log).not.toContain('requestSaveNow')
        expect(loop.pendingCommitCallbacks()).toBe(0)
    })

    test('the target counts the marks the flush and the settle add', () => {
        const loop = fakeLoop({ marks: 2, committed: 2 })
        loop.flushMarks.count = 1
        loop.settleMarks.count = 1
        runQuitHandshake(loop.deps)
        expect(loop.confirms()).toBe(0)
        loop.commit(3)
        expect(loop.confirms()).toBe(0)
        loop.commit(4)
        expect(loop.confirms()).toBe(1)
    })

    test('confirms at once when saving has stopped', () => {
        const loop = fakeLoop({ marks: 3, committed: 0, stopped: true })
        runQuitHandshake(loop.deps)
        expect(loop.confirms()).toBe(1)
        expect(loop.log).not.toContain('requestSaveNow')
    })

    test('confirms at once when no save loop is live', () => {
        const loop = fakeLoop({ marks: 3, committed: 0, live: false })
        runQuitHandshake(loop.deps)
        expect(loop.confirms()).toBe(1)
        expect(loop.log).not.toContain('requestSaveNow')
    })

    test('asks for one save when not covered and waits for the commit', () => {
        const loop = fakeLoop({ marks: 2, committed: 1 })
        runQuitHandshake(loop.deps)
        expect(loop.log.filter((entry) => entry === 'requestSaveNow')).toHaveLength(1)
        expect(loop.confirms()).toBe(0)
        loop.commit(2)
        expect(loop.confirms()).toBe(1)
    })

    test('a pass already in flight: the first commit misses the target, the second covers it', () => {
        const loop = fakeLoop({ marks: 5, committed: 3 })
        runQuitHandshake(loop.deps)
        loop.commit(4)
        expect(loop.confirms()).toBe(0)
        expect(loop.pendingCommitCallbacks()).toBe(1)
        loop.commit(5)
        expect(loop.confirms()).toBe(1)
        expect(loop.pendingCommitCallbacks()).toBe(0)
    })

    test('a stop during the wait confirms once and a later commit sends nothing', () => {
        const loop = fakeLoop({ marks: 2, committed: 0 })
        runQuitHandshake(loop.deps)
        loop.stop()
        expect(loop.confirms()).toBe(1)
        loop.commit(2)
        expect(loop.confirms()).toBe(1)
    })

    test('a covering commit right after the save request still confirms: the check is registered in the same turn', async () => {
        const loop = fakeLoop({ marks: 2, committed: 0 })
        runQuitHandshake(loop.deps)
        // A commit in the very next microtask, with no await inside the handshake.
        await Promise.resolve()
        loop.commit(2)
        expect(loop.confirms()).toBe(1)
        const request = loop.log.indexOf('requestSaveNow')
        const check = loop.log.lastIndexOf('afterNextCommit')
        expect(request).toBeGreaterThan(-1)
        expect(check).toBeGreaterThan(request)
    })

    test('the handshake finishes synchronously from the target to the commit registration', () => {
        const loop = fakeLoop({ marks: 2, committed: 0 })
        runQuitHandshake(loop.deps)
        // Nothing needed a later turn: the check and the stop listener already exist.
        expect(loop.pendingCommitCallbacks()).toBe(1)
        loop.commit(2)
        expect(loop.confirms()).toBe(1)
    })

    test('confirms exactly once when the stop and the covering commit both arrive', () => {
        const loop = fakeLoop({ marks: 2, committed: 0 })
        runQuitHandshake(loop.deps)
        loop.commit(2)
        loop.stop()
        loop.commit(3)
        expect(loop.confirms()).toBe(1)
    })

    test('a flush that throws does not stop the handshake', () => {
        const loop = fakeLoop({ marks: 1, committed: 1 })
        loop.deps.flushPage = () => {
            throw new Error('flush failed')
        }
        const errors: unknown[] = []
        const original = console.error
        console.error = (error: unknown) => {
            errors.push(error)
        }
        try {
            runQuitHandshake(loop.deps)
        } finally {
            console.error = original
        }
        expect(errors).toHaveLength(1)
        expect(loop.confirms()).toBe(1)
    })
})
