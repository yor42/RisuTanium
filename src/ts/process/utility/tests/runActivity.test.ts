import { describe, expect, test, vi } from 'vitest'
import { beginRunActivity, countWaits, type ActivityHolder } from '../runActivity'
import type { RunKeepAlive } from '../runKeepAlive'

const holder = (): ActivityHolder => ({ activity: null })

function fakeKeepAlive() {
    const order: string[] = []
    const keepEnd = vi.fn(() => { order.push('keep-end') })
    const keepAlive: RunKeepAlive = {
        start: vi.fn(),
        wait: vi.fn(() => { order.push('keep-wait'); return keepEnd }),
        settled: vi.fn(),
        finish: vi.fn(),
    }
    return { keepAlive, keepEnd, order }
}

describe('beginRunActivity', () => {
    test('counts rise and fall; an end is idempotent and never goes negative', () => {
        const h = holder()
        const handle = beginRunActivity(h, 'a')
        const endA = handle.wait()
        const endB = handle.wait()
        expect(h.activity?.waiting).toBe(2)
        endA(); endA()
        expect(h.activity?.waiting).toBe(1)
        endB()
        expect(h.activity?.waiting).toBe(0)
        endB()
        expect(h.activity?.waiting).toBe(0)
        const tool = handle.toolCall()
        expect(h.activity?.tools).toBe(1)
        tool(); tool()
        expect(h.activity?.tools).toBe(0)
    })

    test('a late end after the activity was replaced changes nothing', () => {
        const h = holder()
        const old = beginRunActivity(h, 'old')
        const endOld = old.toolCall()
        const fresh = beginRunActivity(h, 'new')
        const endNew = fresh.toolCall()
        endOld()
        expect(h.activity).toEqual({ owner: 'new', waiting: 0, tools: 1 })
        old.end()
        expect(h.activity?.owner).toBe('new')
        endNew()
        expect(h.activity?.tools).toBe(0)
    })

    test('a count opened by a replaced owner is not counted and its end is a no-op', () => {
        const h = holder()
        const old = beginRunActivity(h, 'old')
        beginRunActivity(h, 'new')
        const end = old.wait()
        expect(h.activity?.waiting).toBe(0)
        end()
        expect(h.activity?.waiting).toBe(0)
    })

    test('end clears only for its owner', () => {
        const h = holder()
        const handle = beginRunActivity(h, 'a')
        handle.end()
        expect(h.activity).toBeNull()
        handle.end()
        expect(h.activity).toBeNull()
    })

    test('detached methods work without this', () => {
        const h = holder()
        const { toolCall, wait, end } = beginRunActivity(h, 'a')
        const endTool = toolCall()
        const endWait = wait()
        expect(h.activity).toEqual({ owner: 'a', waiting: 1, tools: 1 })
        endTool(); endWait()
        end()
        expect(h.activity).toBeNull()
    })
})

describe('countWaits', () => {
    test('calls the keep-alive wait first, counts, and ends both once', () => {
        const h = holder()
        const handle = beginRunActivity(h, 'a')
        const { keepAlive, keepEnd, order } = fakeKeepAlive()
        const end = countWaits(keepAlive, handle).wait()
        expect(order).toEqual(['keep-wait'])
        expect(h.activity?.waiting).toBe(1)
        end(); end()
        expect(h.activity?.waiting).toBe(0)
        expect(keepEnd).toHaveBeenCalledTimes(1)
    })

    test('start, settled and finish are delegated with their arguments', () => {
        const { keepAlive } = fakeKeepAlive()
        const wrapped = countWaits(keepAlive, beginRunActivity(holder(), 'a'))
        wrapped.start()
        wrapped.settled()
        wrapped.finish('stopped')
        expect(keepAlive.start).toHaveBeenCalledTimes(1)
        expect(keepAlive.settled).toHaveBeenCalledTimes(1)
        expect(keepAlive.finish).toHaveBeenCalledWith('stopped')
    })

    test('a detached wait works', () => {
        const h = holder()
        const { keepAlive } = fakeKeepAlive()
        const { wait } = countWaits(keepAlive, beginRunActivity(h, 'a'))
        const end = wait()
        expect(h.activity?.waiting).toBe(1)
        end()
        expect(h.activity?.waiting).toBe(0)
    })

    test('a counting start that throws leaves the wait working and uncounted', () => {
        const { keepAlive, keepEnd } = fakeKeepAlive()
        const handle = { ...beginRunActivity(holder(), 'a'), wait: (): (() => void) => { throw new Error('read broke') } }
        const end = countWaits(keepAlive, handle).wait()
        expect(() => end()).not.toThrow()
        expect(keepEnd).toHaveBeenCalledTimes(1)
    })

    test('a counting end that throws still ends the keep-alive wait, once, without throwing', () => {
        const { keepAlive, keepEnd } = fakeKeepAlive()
        const handle = { ...beginRunActivity(holder(), 'a'), wait: () => () => { throw new Error('end broke') } }
        const end = countWaits(keepAlive, handle).wait()
        expect(() => end()).not.toThrow()
        expect(() => end()).not.toThrow()
        expect(keepEnd).toHaveBeenCalledTimes(1)
    })

    test("the keep-alive's own throw passes through", () => {
        const { keepAlive } = fakeKeepAlive()
        keepAlive.wait = () => { throw new Error('keep broke') }
        expect(() => countWaits(keepAlive, beginRunActivity(holder(), 'a')).wait()).toThrow('keep broke')
    })
})
