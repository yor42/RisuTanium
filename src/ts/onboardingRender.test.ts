import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCoalescedRender } from './onboardingRender'

// Fake timers drive both the throttle and the default clock; a run is a manually released promise.
function manualRun() {
  const releases: Array<() => void> = []
  const run = vi.fn(() => new Promise<void>((resolve) => { releases.push(resolve) }))
  return { run, releases, finishOne: async () => { releases.shift()?.(); await vi.advanceTimersByTimeAsync(0) } }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('createCoalescedRender', () => {
  it('R R1: a request during a run gets one trailing run', async () => {
    const { run, finishOne } = manualRun()
    const render = createCoalescedRender({ run })
    render.request()
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(1)
    render.request()
    await finishOne()
    expect(run).toHaveBeenCalledTimes(2)
    await finishOne()
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('R R2: five requests in flight give exactly one extra run', async () => {
    const { run, finishOne } = manualRun()
    const render = createCoalescedRender({ run })
    render.request()
    await vi.advanceTimersByTimeAsync(0)
    for (let i = 0; i < 5; i++) render.request()
    expect(run).toHaveBeenCalledTimes(1)
    await finishOne()
    await finishOne()
    await vi.advanceTimersByTimeAsync(1000)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('R R3: ten requests within the interval give at most two runs, the last seeing the last state', async () => {
    let latest = 0
    const seen: number[] = []
    const render = createCoalescedRender({
      run: async () => { seen.push(latest) },
      minIntervalMs: 250,
    })
    for (let i = 1; i <= 10; i++) {
      latest = i
      render.request()
      await vi.advanceTimersByTimeAsync(20)
    }
    await vi.advanceTimersByTimeAsync(1000)
    expect(seen.length).toBeLessThanOrEqual(2)
    expect(seen.at(-1)).toBe(10)
  })

  it('G: dispose cancels a waiting trailing run and later requests', async () => {
    const run = vi.fn(async () => {})
    const render = createCoalescedRender({ run, minIntervalMs: 250 })
    render.request()
    await vi.advanceTimersByTimeAsync(0)
    render.request()
    render.dispose()
    await vi.advanceTimersByTimeAsync(1000)
    expect(run).toHaveBeenCalledTimes(1)
    render.request()
    await vi.advanceTimersByTimeAsync(1000)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('G: a throwing run is logged and later requests still run', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const run = vi.fn(async () => { throw new Error('boom') })
    const render = createCoalescedRender({ run })
    render.request()
    await vi.advanceTimersByTimeAsync(0)
    render.request()
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(2)
    expect(error).toHaveBeenCalled()
    error.mockRestore()
  })
})
