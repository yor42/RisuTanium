import { describe, expect, test } from 'vitest'
import { createRowRelease, type RowSubmit } from './rowRelease'

// A manual task queue: `runTask` resolves the oldest pending yield and lets its continuation run.
function harness(budgetMs = 40) {
    const clock = { t: 0 }
    const pending: (() => void)[] = []
    const flushes = { count: 0, advance: 0 }
    const rr = createRowRelease({
        now: () => clock.t,
        yieldTask: () => new Promise<void>((resolve) => { pending.push(resolve) }),
        flush: () => { flushes.count++; clock.t += flushes.advance },
        budgetMs,
    })
    const runTask = async (): Promise<void> => {
        const next = pending.shift()
        next?.()
        for (let i = 0; i < 20; i++) await Promise.resolve()
    }
    const released: number[] = []
    const entry = (priority: number, over: Partial<RowSubmit> = {}): RowSubmit => ({
        priority, immediate: false, alive: () => true, release: () => { released.push(priority) }, ...over,
    })
    return { rr, clock, pending, flushes, runTask, released, entry }
}

describe('rowRelease', () => {
    // U1: new-rule guard.
    test('with no batch open a submit releases synchronously', () => {
        const h = harness()
        h.rr.submit(h.entry(3))
        expect(h.released).toEqual([3])
        expect(h.rr.size()).toBe(0)
    })

    // U2: new-rule guard. Kills a batch that never closes.
    test('after the closing task a submit releases synchronously even while rows are queued', async () => {
        const h = harness(10)
        h.flushes.advance = 8
        h.rr.arm()
        for (const p of [1, 2, 3]) h.rr.submit(h.entry(p))
        await h.runTask()
        expect(h.released).toEqual([3, 2])
        expect(h.rr.size()).toBe(1)
        h.rr.submit(h.entry(9))
        expect(h.released).toEqual([3, 2, 9])
    })

    // U3: new-rule guard.
    test('in a batch an immediate submit releases at once and a non-immediate one queues, in either order', () => {
        const h = harness()
        h.rr.arm()
        h.rr.submit(h.entry(1))
        h.rr.submit(h.entry(5, { immediate: true }))
        expect(h.released).toEqual([5])
        expect(h.rr.size()).toBe(1)
        h.rr.submit(h.entry(7, { immediate: true }))
        expect(h.released).toEqual([5, 7])
    })

    // U4: new-rule guard.
    test('the drain releases by priority descending', async () => {
        const h = harness()
        h.rr.arm()
        for (const p of [1, 9, 5, 7]) h.rr.submit(h.entry(p))
        await h.runTask()
        expect(h.released).toEqual([9, 7, 5, 1])
    })

    // U5: new-rule guard.
    test('an entry that is not alive is never released', async () => {
        const h = harness()
        let live = true
        h.rr.arm()
        h.rr.submit(h.entry(4, { alive: () => live }))
        h.rr.submit(h.entry(2))
        live = false
        await h.runTask()
        expect(h.released).toEqual([2])
    })

    // U6: new-rule guard.
    test('the drain yields once the budget is spent: 8 ms per row under a 10 ms budget gives two rows per task', async () => {
        const h = harness(10)
        h.flushes.advance = 8
        h.rr.arm()
        for (const p of [1, 2, 3, 4, 5]) h.rr.submit(h.entry(p))
        await h.runTask()
        expect(h.released).toEqual([5, 4])
        await h.runTask()
        expect(h.released).toEqual([5, 4, 3, 2])
        await h.runTask()
        expect(h.released).toEqual([5, 4, 3, 2, 1])
        expect(h.flushes.count).toBe(5)
    })

    // U7: new-rule guard.
    test('cancel removes the entry', async () => {
        const h = harness()
        h.rr.arm()
        const handle = h.rr.submit(h.entry(3))
        h.rr.submit(h.entry(2))
        handle.cancel()
        expect(h.rr.size()).toBe(1)
        await h.runTask()
        expect(h.released).toEqual([2])
    })

    // U8: new-rule guard. Kills an arm that clears the queue.
    test('arm keeps queued entries', async () => {
        const h = harness()
        h.rr.arm()
        h.rr.submit(h.entry(3))
        h.rr.arm()
        expect(h.rr.size()).toBe(1)
        await h.runTask()
        await h.runTask()
        expect(h.released).toEqual([3])
    })

    // U9: new-rule guard. Kills a releaseAll that leaves the batch open.
    test('releaseAll releases every live queued entry without a flush and closes the batch', () => {
        const h = harness()
        h.rr.arm()
        h.rr.submit(h.entry(3))
        h.rr.submit(h.entry(2, { alive: () => false }))
        h.rr.submit(h.entry(1))
        h.rr.releaseAll()
        expect(h.released).toEqual([3, 1])
        expect(h.flushes.count).toBe(0)
        expect(h.rr.size()).toBe(0)
        h.rr.submit(h.entry(8))
        expect(h.released).toEqual([3, 1, 8])
    })

    // U10: new-rule guard.
    test('after reset a close or drain task from before releases nothing and leaves no batch open', async () => {
        const h = harness(10)
        h.flushes.advance = 8
        h.rr.arm()
        h.rr.submit(h.entry(3))
        h.rr.reset()
        await h.runTask()
        expect(h.released).toEqual([])
        h.rr.submit(h.entry(6))
        expect(h.released).toEqual([6])

        // A drain already waiting on a yield also stops: it must not take a row queued in a later batch.
        h.rr.arm()
        for (const p of [1, 2, 3]) h.rr.submit(h.entry(p))
        await h.runTask()
        const before = h.released.length
        h.rr.reset()
        h.rr.arm()
        h.rr.submit(h.entry(7))
        await h.runTask()
        expect(h.released.length).toBe(before)
        expect(h.rr.size()).toBe(1)
    })
})
