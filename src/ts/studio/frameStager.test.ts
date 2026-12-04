import { describe, expect, test } from 'vitest'
import { createFrameStager, type FrameHost } from './frameStager'

// A host with a manual frame queue and a clock that advances by `tick` on every read.
function fakeHost(tick: number): { host: FrameHost, frames: () => number, runFrame: () => void, setTick: (value: number) => void } {
    let clock = 0
    let step = tick
    let nextHandle = 1
    let queue: { handle: number, callback: () => void }[] = []
    const host: FrameHost = {
        request: (callback) => {
            const handle = nextHandle++
            queue.push({ handle, callback })
            return handle
        },
        cancel: (handle) => {
            queue = queue.filter((entry) => entry.handle !== handle)
        },
        now: () => {
            clock += step
            return clock
        },
    }
    return {
        host,
        frames: () => queue.length,
        runFrame: () => {
            const current = queue
            queue = []
            for (const entry of current) {
                entry.callback()
            }
        },
        setTick: (value) => { step = value },
    }
}

describe('createFrameStager', () => {
    test('U1: the budget bounds the steps of one frame', () => {
        const fake = fakeHost(2)
        let steps = 0
        const stager = createFrameStager({ step: () => { steps++; return steps < 20 }, paused: () => false, budgetMs: 6, host: fake.host })
        stager.start()
        fake.runFrame()
        // now() reads: 2 at start, then 4, 6, 8 after steps; the loop ends once 6 ms have passed since the start.
        expect(steps).toBe(3)
        expect(fake.frames()).toBe(1)
    })

    test('U2: a frame runs one step even when the clock already exceeds the budget', () => {
        const fake = fakeHost(100)
        let steps = 0
        const stager = createFrameStager({ step: () => { steps++; return steps < 50 }, paused: () => false, budgetMs: 6, host: fake.host })
        stager.start()
        fake.runFrame()
        expect(steps).toBe(1)
        fake.runFrame()
        expect(steps).toBe(2)
    })

    test('U3: while paused no step runs and the next frame is requested; work resumes when unpaused', () => {
        const fake = fakeHost(10)
        let steps = 0
        let paused = true
        const stager = createFrameStager({ step: () => { steps++; return false }, paused: () => paused, budgetMs: 6, host: fake.host })
        stager.start()
        fake.runFrame()
        fake.runFrame()
        expect(steps).toBe(0)
        expect(fake.frames()).toBe(1)
        expect(stager.running).toBe(true)
        paused = false
        fake.runFrame()
        expect(steps).toBe(1)
    })

    test('U4: cancel removes the pending frame and start twice queues one frame', () => {
        const fake = fakeHost(1)
        const stager = createFrameStager({ step: () => true, paused: () => false, budgetMs: 6, host: fake.host })
        stager.start()
        stager.start()
        expect(fake.frames()).toBe(1)
        expect(stager.running).toBe(true)
        stager.cancel()
        expect(fake.frames()).toBe(0)
        expect(stager.running).toBe(false)
        stager.start()
        expect(fake.frames()).toBe(1)
    })

    test('U5: a step that reports no more work stops the scheduling', () => {
        const fake = fakeHost(1)
        let steps = 0
        const stager = createFrameStager({ step: () => ++steps < 2, paused: () => false, budgetMs: 100, host: fake.host })
        stager.start()
        fake.runFrame()
        expect(steps).toBe(2)
        expect(fake.frames()).toBe(0)
        expect(stager.running).toBe(false)
    })

    test('S-1 [reproducer]: endFrame returning true stops the frame after one step with budget left, and more work requests the next frame', () => {
        const fake = fakeHost(1)
        let steps = 0
        const stager = createFrameStager({ step: () => { steps++; return steps < 20 }, paused: () => false, endFrame: () => true, budgetMs: 100, host: fake.host })
        stager.start()
        fake.runFrame()
        expect(steps).toBe(1)
        expect(fake.frames()).toBe(1)
        fake.runFrame()
        expect(steps).toBe(2)
    })

    test('S-2 [guard]: endFrame returning false leaves the budget loop unchanged', () => {
        const fake = fakeHost(2)
        let steps = 0
        const stager = createFrameStager({ step: () => { steps++; return steps < 20 }, paused: () => false, endFrame: () => false, budgetMs: 6, host: fake.host })
        stager.start()
        fake.runFrame()
        expect(steps).toBe(3)
        expect(fake.frames()).toBe(1)
    })
})
