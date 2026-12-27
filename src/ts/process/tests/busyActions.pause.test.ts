/**
 * `pauseChokePoint` and the plugin store gate's count at the bridge (#410 S7, T1-FLIP at module level). A write that
 * waits gives back exactly the count of its own call and takes it again before it writes, so other work beside it stays
 * counted. The bridge is stood in for by its own steps: count the call, run it, end the count. Guard.
 */
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { beginChokePoint, chokePointInFlight, pauseChokePoint, resetBusyActionsForTest } from '../memory/busyActions'
import { closePluginStore, openPluginStore, resetPluginStoreGateForTest, writePluginStore } from '../../plugins/pluginStoreGate'

beforeEach(() => {
    resetBusyActionsForTest()
    resetPluginStoreGateForTest()
})

afterEach(() => {
    resetPluginStoreGateForTest()
})

const counted = (): number => chokePointInFlight('pluginBridge')

/** A plugin's write call as the bridge runs it. */
function bridged(write: () => Promise<void>): Promise<void> {
    const end = beginChokePoint('pluginBridge')
    return writePluginStore(write).finally(end)
}

function held(): { write: () => Promise<void>, runs: () => number, countWhileRunning: () => number[], finish: () => void, fail: () => void } {
    let resolve: () => void = () => { }
    let reject: (error: Error) => void = () => { }
    const promise = new Promise<void>((done, failed) => { resolve = done; reject = failed })
    const seen: number[] = []
    return {
        write: () => { seen.push(counted()); return promise },
        runs: () => seen.length,
        countWhileRunning: () => seen,
        finish: () => resolve(),
        fail: () => reject(new Error('the write failed')),
    }
}

describe('pauseChokePoint', () => {
    test('gives back exactly one count, takes it again once, and never goes below zero', () => {
        beginChokePoint('pluginBridge')
        beginChokePoint('pluginBridge')
        const resume = pauseChokePoint('pluginBridge')
        expect(counted()).toBe(1)
        resume()
        resume()
        expect(counted()).toBe(2)
    })

    test('with no count it does nothing, and its resume adds nothing', () => {
        const resume = pauseChokePoint('pluginBridge')
        expect(counted()).toBe(0)
        resume()
        expect(counted()).toBe(0)
    })
})

describe('the count of a plugin write at the gate (T1-FLIP, module level)', () => {
    test.each(['succeeds', 'fails'] as const)('0 while it waits, 1 while it runs after the release, 0 after it %s', async (end) => {
        await closePluginStore()
        const h = held()
        const call = bridged(h.write)
        const outcome = call.then(() => 'ok', () => 'failed')
        expect(counted()).toBe(0)
        expect(h.runs()).toBe(0)
        openPluginStore()
        expect(h.runs()).toBe(1)
        expect(h.countWhileRunning()).toEqual([1])
        expect(counted()).toBe(1)
        if (end === 'succeeds') {
            h.finish()
        } else {
            h.fail()
        }
        expect(await outcome).toBe(end === 'succeeds' ? 'ok' : 'failed')
        expect(counted()).toBe(0)
    })

    test('another counted call stays counted beside a waiting write, on the first release and on a second round', async () => {
        for (const round of [1, 2]) {
            await closePluginStore()
            // Counted before the write pauses, and not a storage write.
            const endOther = beginChokePoint('pluginBridge')
            const h = held()
            const call = bridged(h.write)
            expect(counted(), `round ${round}`).toBe(1)
            openPluginStore()
            expect(counted(), `round ${round}`).toBe(2)
            h.finish()
            await call
            expect(counted(), `round ${round}`).toBe(1)
            endOther()
            expect(counted(), `round ${round}`).toBe(0)
        }
    })

    test('writes waiting behind a running one stay uncounted until their turn', async () => {
        await closePluginStore()
        const first = held()
        const second = held()
        const a = bridged(first.write)
        const b = bridged(second.write)
        expect(counted()).toBe(0)
        openPluginStore()
        expect(counted()).toBe(1)
        expect(second.runs()).toBe(0)
        first.finish()
        await a
        await Promise.resolve()
        expect(second.countWhileRunning()).toEqual([1])
        second.finish()
        await b
        expect(counted()).toBe(0)
    })

    test('an open gate leaves the count of a call alone', async () => {
        const h = held()
        const call = bridged(h.write)
        expect(h.countWhileRunning()).toEqual([1])
        h.finish()
        await call
        expect(counted()).toBe(0)
    })
})
