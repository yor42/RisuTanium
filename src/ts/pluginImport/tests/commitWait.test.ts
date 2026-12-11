/**
 * The waits of the plugin import over a fake save loop and a fake timer (T5-N35). Every wait must end on a commit, a save
 * stop, an abort or a ceiling; a mutant that drops one exit leaves a wait that never resolves here, which the helper
 * reports as `hung` instead of hanging the suite.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('../../globalApi.svelte', () => ({
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => {}),
    requestSaveNow: vi.fn(),
}))

// The constants only: the real module pulls the whole Studio history graph.
vi.mock('../../studio/edit/saveAck.svelte', () => ({
    ACK_BOUND_MS: 30_000,
    ACK_CEILING_MS: 120_000,
}))

import { nextCommitOrExit, saveAndWait, waitRounds, type RunCommitDeps } from '../commitWait'

interface FakeLoop {
    deps: RunCommitDeps
    marks: number
    committed: number
    stopped: boolean
    requests: number
    /** Whether `requestSaveNow` adds a mark, as a live loop does. */
    live: boolean
    commitCallbacks: Array<() => void>
    stopListeners: Set<() => void>
    timers: Map<number, { at: number, fn: () => void }>
    clock: number
    /** Fires the commit callbacks; `covers` is the committed mark count after it. */
    commit(covers: number): void
    stop(): void
    /** Moves the clock and fires the timers that are due. */
    advance(ms: number): void
}

function fakeLoop(): FakeLoop {
    let nextHandle = 1
    const loop: FakeLoop = {
        marks: 0, committed: 0, stopped: false, requests: 0, live: true, clock: 0,
        commitCallbacks: [], stopListeners: new Set(), timers: new Map(),
        commit(covers) {
            loop.committed = Math.max(loop.committed, covers)
            const callbacks = loop.commitCallbacks.splice(0)
            for (const callback of callbacks) {
                callback()
            }
        },
        stop() {
            loop.stopped = true
            for (const listener of [...loop.stopListeners]) {
                listener()
            }
        },
        advance(ms) {
            loop.clock += ms
            for (const [handle, timer] of [...loop.timers]) {
                if (timer.at <= loop.clock && loop.timers.has(handle)) {
                    loop.timers.delete(handle)
                    timer.fn()
                }
            }
        },
        deps: {
            getMarkCount: () => loop.marks,
            getCommittedMarkCount: () => loop.committed,
            afterNextCommit: (callback) => { loop.commitCallbacks.push(callback) },
            requestSaveNow: () => {
                loop.requests += 1
                if (loop.live) {
                    loop.marks += 1
                }
            },
            isStopped: () => loop.stopped,
            onStopped: (callback) => {
                loop.stopListeners.add(callback)
                // The stop store calls a new subscriber at once.
                if (loop.stopped) {
                    callback()
                }
                return () => { loop.stopListeners.delete(callback) }
            },
            setTimer: (fn, ms) => {
                const handle = nextHandle++
                loop.timers.set(handle, { at: loop.clock + ms, fn })
                return handle
            },
            clearTimer: (handle) => { loop.timers.delete(handle) },
            now: () => loop.clock,
        },
    }
    return loop
}

/** The promise's result once the microtasks ran, else `hung`. */
async function outcomeOf<T>(promise: Promise<T>): Promise<T | 'hung'> {
    let result: T | 'hung' = 'hung'
    void promise.then((value) => { result = value })
    // `tick()` of the real Svelte runtime sits inside `saveAndWait`; one macrotask lets it and every chained microtask finish.
    await new Promise<void>((resolve) => { setTimeout(resolve, 0) })
    return result
}

/** Counts abort listeners added and removed on a real signal. */
function trackedSignal(): { signal: AbortSignal, controller: AbortController, live(): number } {
    const controller = new AbortController()
    let live = 0
    const add = controller.signal.addEventListener.bind(controller.signal)
    const remove = controller.signal.removeEventListener.bind(controller.signal)
    controller.signal.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: AddEventListenerOptions | boolean) => {
        if (type === 'abort') {
            live += 1
        }
        add(type, listener, options)
    }) as typeof controller.signal.addEventListener
    controller.signal.removeEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: EventListenerOptions | boolean) => {
        if (type === 'abort') {
            live -= 1
        }
        remove(type, listener, options)
    }) as typeof controller.signal.removeEventListener
    return { signal: controller.signal, controller, live: () => live }
}

function expectClean(loop: FakeLoop, tracked: { live(): number }): void {
    expect(loop.timers.size).toBe(0)
    expect(loop.stopListeners.size).toBe(0)
    expect(tracked.live()).toBe(0)
}

describe('T5-N35 nextCommitOrExit', () => {
    test('a commit ends the wait and releases the stop listener, timer and abort listener', async () => {
        const loop = fakeLoop()
        const tracked = trackedSignal()
        const wait = nextCommitOrExit(loop.deps, tracked.signal, 30_000)
        loop.commit(0)
        expect(await outcomeOf(wait)).toBe('commit')
        expectClean(loop, tracked)
    })

    test('a stop ends it at once', async () => {
        const loop = fakeLoop()
        const tracked = trackedSignal()
        const wait = nextCommitOrExit(loop.deps, tracked.signal, 30_000)
        loop.stop()
        expect(await outcomeOf(wait)).toBe('stopped')
        expectClean(loop, tracked)
    })

    test('an already stopped loop answers stopped without subscribing or arming a timer', async () => {
        const loop = fakeLoop()
        loop.stopped = true
        const tracked = trackedSignal()
        expect(await outcomeOf(nextCommitOrExit(loop.deps, tracked.signal, 30_000))).toBe('stopped')
        expect(loop.commitCallbacks).toHaveLength(0)
        expectClean(loop, tracked)
    })

    test('an abort ends it at once; an already aborted signal answers cancelled', async () => {
        const loop = fakeLoop()
        const tracked = trackedSignal()
        const wait = nextCommitOrExit(loop.deps, tracked.signal, 30_000)
        tracked.controller.abort()
        expect(await outcomeOf(wait)).toBe('cancelled')
        expectClean(loop, tracked)

        expect(await outcomeOf(nextCommitOrExit(loop.deps, tracked.signal, 30_000))).toBe('cancelled')
    })

    test('the ceiling ends it, and a commit that arrives later does nothing', async () => {
        const loop = fakeLoop()
        const tracked = trackedSignal()
        const wait = nextCommitOrExit(loop.deps, tracked.signal, 30_000)
        loop.advance(29_999)
        expect(await outcomeOf(wait)).toBe('hung')
        loop.advance(1)
        expect(await outcomeOf(wait)).toBe('timeout')
        expectClean(loop, tracked)
        expect(() => loop.commit(1)).not.toThrow()
    })
})

describe('T5-N35 waitRounds', () => {
    test('commits that never come end as pending after three round ceilings', async () => {
        const loop = fakeLoop()
        const tracked = trackedSignal()
        const wait = waitRounds(loop.deps, 3, () => false, tracked.signal, 30_000)
        for (let round = 0; round < 3; round++) {
            expect(await outcomeOf(wait)).toBe('hung')
            loop.advance(30_000)
        }
        expect(await outcomeOf(wait)).toBe('pending')
        expect(loop.requests).toBe(3)
        expectClean(loop, tracked)
    })

    test('a round ends on a commit and the wait is settled once the predicate turns true', async () => {
        const loop = fakeLoop()
        const tracked = trackedSignal()
        let done = false
        const wait = waitRounds(loop.deps, 3, () => done, tracked.signal, 30_000)
        await outcomeOf(wait)
        done = true
        loop.commit(1)
        expect(await outcomeOf(wait)).toBe('settled')
        expect(loop.requests).toBe(1)
        expectClean(loop, tracked)
    })

    test('a settled owner needs no round', async () => {
        const loop = fakeLoop()
        expect(await outcomeOf(waitRounds(loop.deps, 3, () => true, new AbortController().signal))).toBe('settled')
        expect(loop.requests).toBe(0)
    })

    test('a stop during a round ends it as stopped at once', async () => {
        const loop = fakeLoop()
        const tracked = trackedSignal()
        const wait = waitRounds(loop.deps, 3, () => false, tracked.signal, 30_000)
        await outcomeOf(wait)
        loop.stop()
        expect(await outcomeOf(wait)).toBe('stopped')
        expectClean(loop, tracked)
    })

    test('a stopped loop answers stopped before any request', async () => {
        const loop = fakeLoop()
        loop.stopped = true
        expect(await outcomeOf(waitRounds(loop.deps, 3, () => false, new AbortController().signal))).toBe('stopped')
        expect(loop.requests).toBe(0)
    })

    test('an abort during a round ends it as cancelled at once', async () => {
        const loop = fakeLoop()
        const tracked = trackedSignal()
        const wait = waitRounds(loop.deps, 3, () => false, tracked.signal, 30_000)
        await outcomeOf(wait)
        tracked.controller.abort()
        expect(await outcomeOf(wait)).toBe('cancelled')
        expectClean(loop, tracked)
    })

    test('the last round ends and the predicate is checked once more', async () => {
        const loop = fakeLoop()
        const tracked = trackedSignal()
        let done = false
        const wait = waitRounds(loop.deps, 1, () => done, tracked.signal, 30_000)
        await outcomeOf(wait)
        done = true
        loop.advance(30_000)
        expect(await outcomeOf(wait)).toBe('settled')
    })
})

describe('T5-N35 saveAndWait', () => {
    test('covered once a commit covers the mark taken after the request', async () => {
        const loop = fakeLoop()
        const tracked = trackedSignal()
        const wait = saveAndWait(loop.deps, loop.marks, tracked.signal)
        await outcomeOf(wait)
        loop.commit(loop.marks - 1)
        expect(await outcomeOf(wait)).toBe('hung')
        loop.commit(loop.marks)
        expect(await outcomeOf(wait)).toBe('covered')
        expectClean(loop, tracked)
    })

    test('an abort gives cancelled', async () => {
        const loop = fakeLoop()
        const tracked = trackedSignal()
        const wait = saveAndWait(loop.deps, loop.marks, tracked.signal)
        await outcomeOf(wait)
        tracked.controller.abort()
        expect(await outcomeOf(wait)).toBe('cancelled')
        expectClean(loop, tracked)
    })

    test('a stop during the wait gives stopped at once, not after the ceiling', async () => {
        const loop = fakeLoop()
        const tracked = trackedSignal()
        const wait = saveAndWait(loop.deps, loop.marks, tracked.signal)
        await outcomeOf(wait)
        loop.stop()
        expect(await outcomeOf(wait)).toBe('stopped')
        expect(loop.clock).toBe(0)
        expectClean(loop, tracked)
    })

    test('a loop that is not live adds no mark and answers no-mark at once', async () => {
        const loop = fakeLoop()
        loop.live = false
        expect(await outcomeOf(saveAndWait(loop.deps, loop.marks, new AbortController().signal))).toBe('no-mark')
    })

    test('a stopped loop answers stopped, not no-mark', async () => {
        const loop = fakeLoop()
        loop.stopped = true
        loop.live = false
        expect(await outcomeOf(saveAndWait(loop.deps, loop.marks, new AbortController().signal))).toBe('stopped')
    })

    test('the ceiling is a total deadline: commits that do not cover the mark do not restart it', async () => {
        const loop = fakeLoop()
        const tracked = trackedSignal()
        const wait = saveAndWait(loop.deps, loop.marks, tracked.signal, 120_000)
        await outcomeOf(wait)
        for (let i = 0; i < 3; i++) {
            loop.advance(30_000)
            loop.commit(0)
            expect(await outcomeOf(wait)).toBe('hung')
        }
        loop.advance(30_000)
        expect(await outcomeOf(wait)).toBe('timeout')
        expectClean(loop, tracked)
    })
})
