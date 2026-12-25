/**
 * Heartbeat timing, payload estimate and warning cooldown of `pluginWatchdog.ts`. The clock is injected and the
 * timers are fake, so no case waits in real time.
 *
 * Labels: R = regression reproducer (the module does not exist on the base, so every case fails there), G = guard.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'

const toast = vi.hoisted(() => vi.fn())
vi.mock('src/ts/toast/toastHost.svelte', () => ({ postUndoToast: toast, dismissUndo: vi.fn() }))

import {
    createHeartbeat, estimatePayloadBytes,
    HEARTBEAT_INTERVAL_MS, HEARTBEAT_SLOW_MS, RPC_PAYLOAD_LIMIT, WARNING_COOLDOWN_MS, type HeartbeatEvent,
} from './pluginWatchdog'
import { pluginHealthNotifier, slowPluginWarning } from './pluginHealthNotice'

let clock = 0
beforeEach(() => {
    vi.useFakeTimers()
    clock = 0
    toast.mockReset()
})
afterEach(() => { vi.useRealTimers() })

/** Moves both the injected clock and the fake timers forward. */
const advance = (ms: number) => {
    for (let left = ms; left > 0; left -= 100) {
        const step = Math.min(100, left)
        clock += step
        vi.advanceTimersByTime(step)
    }
}

function rig(options: { hidden?: () => boolean, isOn?: () => boolean } = {}) {
    const pings: number[] = []
    const events: HeartbeatEvent[] = []
    /** Pings and resumes in the order the guest would receive them. */
    const posted: string[] = []
    const hb = createHeartbeat({
        sendPing: (seq) => { pings.push(seq); posted.push('ping') },
        onEvent: (e) => { events.push(e) },
        onResume: () => { posted.push('resume') },
        now: () => clock,
        isHidden: options.hidden,
        isOn: options.isOn,
    })
    hb.start()
    return { hb, pings, events, posted }
}

describe('heartbeat', () => {
    test('R-a: a prompt answer produces a ping per interval and no event', () => {
        const { hb, pings, events } = rig()
        advance(HEARTBEAT_SLOW_MS)
        expect(pings).toEqual([1])
        advance(100)
        hb.pong(1)
        advance(HEARTBEAT_INTERVAL_MS + HEARTBEAT_SLOW_MS)
        expect(pings.length).toBe(2)
        expect(events).toEqual([])
        hb.stop()
    })

    test('R-b: an answer later than the slow limit reports the measured round trip once, then recovery', () => {
        const { hb, events } = rig()
        advance(HEARTBEAT_SLOW_MS)
        advance(HEARTBEAT_SLOW_MS + 500)
        hb.pong(1)
        expect(events.filter((e) => e.state === 'slow').length).toBe(1)
        advance(HEARTBEAT_INTERVAL_MS + HEARTBEAT_SLOW_MS)
        hb.pong(2)
        expect(events[events.length - 1].state).toBe('ok')
        hb.stop()
    })

    test('R-c: a ping that is never answered is reported once, without an answer', () => {
        const { hb, pings, events } = rig()
        advance(HEARTBEAT_SLOW_MS * 4)
        expect(pings).toEqual([1])
        expect(events).toEqual([{ state: 'slow', rttMs: null }])
        hb.stop()
    })

    test('R-d: nothing is measured while the page is hidden, and an answer that straddles it is dropped', () => {
        let hidden = false
        const { hb, pings, events } = rig({ hidden: () => hidden })
        advance(HEARTBEAT_SLOW_MS)
        hidden = true
        advance(HEARTBEAT_SLOW_MS * 4)
        hidden = false
        hb.pong(1)
        expect(events).toEqual([])
        hidden = true
        const sent = pings.length
        advance(HEARTBEAT_INTERVAL_MS * 3)
        expect(pings.length).toBe(sent)
        hb.stop()
    })

    test('R-j: a guest stall reported with a prompt answer still marks the plugin slow, once, except across a hidden page', () => {
        const { hb, events } = rig()
        advance(HEARTBEAT_SLOW_MS)
        hb.pong(1, 6000)
        expect(events).toEqual([{ state: 'slow', rttMs: 6000 }])
        hb.stop()

        let hidden = false
        const second = rig({ hidden: () => hidden })
        advance(HEARTBEAT_SLOW_MS)
        second.hb.pong(1, 0)
        hidden = true
        advance(HEARTBEAT_SLOW_MS)
        hidden = false
        advance(HEARTBEAT_INTERVAL_MS)
        expect(second.pings.length).toBe(2)
        second.hb.pong(2, 6000)
        expect(second.events).toEqual([])
        second.hb.stop()
    })

    test('R-k: a clock jump across a paused page (no tick saw it hidden) is not reported, with an outstanding ping', () => {
        const { hb, events } = rig()
        advance(HEARTBEAT_SLOW_MS)
        // The whole WebView is suspended: no timer runs, then the clock is far ahead on the first tick back.
        clock += 10 * 60 * 1000
        vi.advanceTimersByTime(1500)
        hb.pong(1, 10 * 60 * 1000)
        expect(events).toEqual([])
        hb.stop()
    })

    test('R-l: a clock jump across a paused page is not reported, and a guest stall from it is discounted', () => {
        const { hb, pings, events } = rig()
        advance(HEARTBEAT_SLOW_MS)
        hb.pong(1, 0)
        clock += 10 * 60 * 1000
        vi.advanceTimersByTime(1500)
        expect(pings.length).toBe(2)
        advance(100)
        hb.pong(2, 10 * 60 * 1000)
        expect(events).toEqual([])
        hb.stop()
    })

    test('R-m: a resume notification discards the outstanding ping and the guest stall, with no clock jump', () => {
        const { hb, events } = rig()
        advance(2000)
        hb.resume()
        advance(HEARTBEAT_SLOW_MS * 2)
        expect(events).toEqual([])
        hb.pong(1, 6000)
        expect(events).toEqual([])
        hb.stop()
    })

    test('R-o: resume tells the guest to drop its own stall measure, once per resume and not after stop', () => {
        const onResume = vi.fn()
        const hb = createHeartbeat({ sendPing: () => {}, onEvent: () => {}, now: () => clock, onResume })
        hb.start()
        hb.resume()
        expect(onResume).toHaveBeenCalledTimes(1)
        hb.stop()
        hb.resume()
        expect(onResume).toHaveBeenCalledTimes(1)
    })

    test('G-n: a genuinely slow plugin is still reported (passes before and after)', () => {
        const { hb, events } = rig()
        advance(HEARTBEAT_SLOW_MS)
        hb.pong(1, 0)
        advance(HEARTBEAT_INTERVAL_MS)
        advance(HEARTBEAT_SLOW_MS * 2)
        expect(events).toEqual([{ state: 'slow', rttMs: null }])
        hb.stop()
    })

    test('G-e: a stale or unknown sequence number is ignored, and stop ends the pings', () => {
        const { hb, pings, events } = rig()
        advance(HEARTBEAT_SLOW_MS)
        hb.pong(99)
        hb.pong('1')
        advance(HEARTBEAT_SLOW_MS * 2)
        expect(events.length).toBe(1)
        hb.stop()
        const sent = pings.length
        advance(HEARTBEAT_INTERVAL_MS * 4)
        expect(pings.length).toBe(sent)
    })
})

describe('estimatePayloadBytes', () => {
    test('R-f: counts string length, keys and scalars, and ends early past the limit', () => {
        expect(estimatePayloadBytes('x'.repeat(1000), 1e9)).toBe(1000)
        expect(estimatePayloadBytes({ a: 'xy' }, 1e9)).toBe(16 + 1 + 2)
        const big = ['x'.repeat(1000), 'y'.repeat(1000), 'z'.repeat(1000)]
        expect(estimatePayloadBytes(big, 1500)).toBeGreaterThan(1500)
        expect(estimatePayloadBytes(big, 1500)).toBeLessThan(3000 + 16)
    })

    test('R-g: transferred buffers are not counted, and a cycle ends', () => {
        expect(estimatePayloadBytes([new ArrayBuffer(10_000_000), new Uint8Array(10_000_000)], 1e9)).toBe(16)
        const loop: Record<string, unknown> = {}
        loop.self = loop
        expect(estimatePayloadBytes(loop, 1e9)).toBeLessThan(100)
    })

    test('G-h: the limit leaves a chunked write piece (1 MiB) and ordinary calls far below it', () => {
        expect(RPC_PAYLOAD_LIMIT).toBeGreaterThanOrEqual(32 * 1024 * 1024)
        expect(estimatePayloadBytes(['x'.repeat(1024 * 1024)], RPC_PAYLOAD_LIMIT)).toBeLessThan(RPC_PAYLOAD_LIMIT)
    })
})

describe('warning', () => {
    test('R-i: the toast names the plugin, once per cooldown, and never for recovery', () => {
        let t = 0
        const notify = pluginHealthNotifier('Demo', async () => {}, () => t)
        notify({ state: 'ok', rttMs: 10 })
        expect(toast).not.toHaveBeenCalled()
        notify({ state: 'slow', rttMs: null })
        expect(toast).toHaveBeenCalledTimes(1)
        expect(toast.mock.calls[0][0].text).toContain('Demo')
        expect(toast.mock.calls[0][0].text).toBe(slowPluginWarning('Demo'))
        t += WARNING_COOLDOWN_MS - 1
        notify({ state: 'slow', rttMs: 5000 })
        expect(toast).toHaveBeenCalledTimes(1)
        t += 1
        notify({ state: 'slow', rttMs: 5000 })
        expect(toast).toHaveBeenCalledTimes(2)
    })
})

describe('heartbeat switched off', () => {
    /** The heartbeat timer ticks at half the slow limit. */
    const TICK_MS = HEARTBEAT_SLOW_MS / 2

    // reproducer: red when the switch is ignored
    test('nothing is sent or reported while off', () => {
        const { hb, posted, events } = rig({ isOn: () => false })
        advance(30000)
        expect(posted).toEqual([])
        expect(events).toEqual([])
        hb.stop()
    })

    // reproducer: red when a pong is handled while off, or ignored without dropping its ping
    test('a late answer arriving while off reports nothing and does not block the next ping', () => {
        let on = true
        const { hb, pings, events } = rig({ isOn: () => on })
        advance(TICK_MS)
        expect(pings).toEqual([1])
        on = false
        hb.pong(1, 6000)
        expect(events).toEqual([])
        on = true
        advance(TICK_MS)
        expect(pings).toEqual([1, 2])
        hb.pong(2)
        advance(HEARTBEAT_SLOW_MS)
        expect(events).toEqual([])
        hb.stop()
    })

    // reproducer: red when the outstanding ping survives an off period or no resume precedes the next ping
    test('a ping outstanding when switched off is dropped, and the next one follows one resume', () => {
        let on = true
        const { hb, posted, events } = rig({ isOn: () => on })
        advance(TICK_MS)
        on = false
        advance(TICK_MS * 4)
        expect(events).toEqual([])
        on = true
        advance(TICK_MS)
        expect(posted).toEqual(['ping', 'resume', 'ping'])
        advance(TICK_MS)
        expect(events).toEqual([])
        advance(TICK_MS)
        expect(events).toEqual([{ state: 'slow', rttMs: null }])
        expect(posted).toEqual(['ping', 'resume', 'ping'])
        hb.stop()
    })
})
