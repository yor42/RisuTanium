/**
 * The timing rules of the streaming sanitize cadence, on an injected clock and fake timers. Diagnostic unit rows for a
 * new module: they have no pre-fix base. The component rows are in `ChatBody.streamingSanitize.svelte.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createSanitizeCadence, STREAMING_SANITIZE_INTERVAL_MS, throttlesDisplay } from './streamingSanitizeCadence'
import type { PendingDisplay } from './chatBodyRenderCache'

let clock = 0
let dueCalls = 0

/** Moves the injected clock and the fake timers together. */
function advance(ms: number) {
    clock += ms
    vi.advanceTimersByTime(ms)
}

function make(onDue?: () => void) {
    return createSanitizeCadence({ onDue: () => { dueCalls++; onDue?.() }, now: () => clock })
}

beforeEach(() => {
    clock = 1000
    dueCalls = 0
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})

afterEach(() => {
    vi.useRealTimers()
})

describe('streaming sanitize cadence', () => {
    test('U1: the first throttled input is released at once', () => {
        const cadence = make()
        expect(cadence.admit(true)).toBe(true)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('U2: a hold schedules exactly one timer, however many inputs arrive', () => {
        const cadence = make()
        cadence.admit(true)
        advance(10)
        expect(cadence.admit(true)).toBe(false)
        advance(10)
        expect(cadence.admit(true)).toBe(false)
        expect(vi.getTimerCount()).toBe(1)
        advance(STREAMING_SANITIZE_INTERVAL_MS)
        expect(dueCalls).toBe(1)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('U3: the due release carries the call after the timer and counts as a release for the rate cap', () => {
        const cadence = make()
        cadence.admit(true)
        advance(10)
        expect(cadence.admit(true)).toBe(false)
        advance(STREAMING_SANITIZE_INTERVAL_MS - 10)
        expect(dueCalls).toBe(1)
        expect(cadence.admit(true)).toBe(true)
        advance(5)
        expect(cadence.admit(true)).toBe(false)
        expect(vi.getTimerCount()).toBe(1)
        advance(STREAMING_SANITIZE_INTERVAL_MS - 5)
        expect(dueCalls).toBe(2)
    })

    test('U4: an unthrottled admit cancels the pending timer', () => {
        const cadence = make()
        cadence.admit(true)
        advance(5)
        cadence.admit(true)
        expect(vi.getTimerCount()).toBe(1)
        expect(cadence.admit(false)).toBe(true)
        expect(vi.getTimerCount()).toBe(0)
        advance(500)
        expect(dueCalls).toBe(0)
    })

    test('U5: dispose clears the timer and onDue never fires', () => {
        const cadence = make()
        cadence.admit(true)
        advance(5)
        cadence.admit(true)
        cadence.dispose()
        expect(vi.getTimerCount()).toBe(0)
        advance(500)
        expect(dueCalls).toBe(0)
    })

    test('U5b: a throttled admit after dispose returns false and schedules nothing', () => {
        const cadence = make()
        cadence.admit(true)
        cadence.dispose()
        advance(5)
        expect(cadence.admit(true)).toBe(false)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('U6: a backwards clock never delays past one interval', () => {
        const cadence = make()
        cadence.admit(true)
        clock -= 5000
        expect(cadence.admit(true)).toBe(false)
        vi.advanceTimersByTime(STREAMING_SANITIZE_INTERVAL_MS)
        expect(dueCalls).toBe(1)
    })

    test('U7: an unthrottled admit forgets the last release, so the next throttled input releases', () => {
        const cadence = make()
        expect(cadence.admit(true)).toBe(true)
        advance(5)
        expect(cadence.admit(false)).toBe(true)
        advance(5)
        expect(cadence.admit(true)).toBe(true)
    })

    test('U7b: reset forgets the last release and the pending timer', () => {
        const cadence = make()
        cadence.admit(true)
        advance(5)
        expect(cadence.admit(true)).toBe(false)
        expect(vi.getTimerCount()).toBe(1)
        cadence.reset()
        expect(vi.getTimerCount()).toBe(0)
        advance(5)
        expect(cadence.admit(true)).toBe(true)
        advance(500)
        expect(dueCalls).toBe(0)
    })

    test('U8: during each hold exactly one timer is pending, and none otherwise', () => {
        const cadence = make()
        cadence.admit(true)
        expect(vi.getTimerCount()).toBe(0)
        advance(10)
        cadence.admit(true)
        expect(vi.getTimerCount()).toBe(1)
        cadence.settle()
        expect(vi.getTimerCount()).toBe(0)
        advance(10)
        cadence.admit(true)
        expect(vi.getTimerCount()).toBe(1)
        advance(STREAMING_SANITIZE_INTERVAL_MS)
        expect(vi.getTimerCount()).toBe(0)
        expect(cadence.admit(true)).toBe(true)
        expect(vi.getTimerCount()).toBe(0)
        advance(10)
        cadence.admit(true)
        expect(vi.getTimerCount()).toBe(1)
        cadence.reset()
        expect(vi.getTimerCount()).toBe(0)
    })

    test('U9: only an html display of a streaming tail is throttled', () => {
        const kinds: Array<PendingDisplay['kind']> = ['html', 'spinner', 'indicator', 'blank']
        for (const kind of kinds) {
            expect(throttlesDisplay(true, kind)).toBe(kind === 'html')
            expect(throttlesDisplay(false, kind)).toBe(false)
        }
    })
})
