/**
 * The shared-output clips of `./ttsPlayback`, used by the speech player.
 *
 * Invariants pinned here:
 *  - a clip on a shared output never closes the shared context, however it ends;
 *  - every clip fires `onRelease` exactly once, whether it ended, was stopped or was swept by a cancel;
 *  - a released shared output hands out no more clips and its context is closed exactly once;
 *  - a cancel releases clips before the shared outputs, and an owned clip still closes its own context.
 *
 * `AudioContext` is a fake; nothing here touches an audio device.
 */

import { afterEach, describe, expect, test, vi } from 'vitest'
import {
    beginClip,
    beginOutputClip,
    beginSharedOutput,
    cancelTTSPlayback,
    currentTTSSignal,
    releaseClip,
    releaseSharedOutput,
    startClip,
    stopClip,
} from './ttsPlayback'

function fakeContext() {
    const node = {
        buffer: null as unknown,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null as (() => void) | null,
    }
    const gain = { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }
    return {
        node,
        gain,
        destination: {},
        close: vi.fn(async () => {}),
        createBufferSource: () => node,
        createGain: () => gain,
    }
}

type FakeContext = ReturnType<typeof fakeContext>

function asContext(context: FakeContext): AudioContext {
    return context as unknown as AudioContext
}

const BUFFER = {} as AudioBuffer

afterEach(() => {
    cancelTTSPlayback()
})

describe('a clip on a shared output', () => {
    test('S1a: a shared clip that ends does not close the context and disconnects its node', () => {
        const context = fakeContext()
        const output = beginSharedOutput(asContext(context))
        const onRelease = vi.fn()
        const clip = beginOutputClip(output, onRelease)
        expect(clip).not.toBeNull()
        if (!clip) return
        startClip(clip, BUFFER, currentTTSSignal(), 0.5)

        context.node.onended?.()

        expect(context.close).not.toHaveBeenCalled()
        expect(context.node.disconnect).toHaveBeenCalledTimes(1)
        expect(context.gain.disconnect).toHaveBeenCalledTimes(1)
        expect(onRelease).toHaveBeenCalledTimes(1)
        releaseSharedOutput(output)
        expect(context.close).toHaveBeenCalledTimes(1)
    })

    test('S1b: stopClip and the cancel sweep each fire onRelease once', () => {
        const context = fakeContext()
        const output = beginSharedOutput(asContext(context))
        const stopped = vi.fn()
        const swept = vi.fn()
        const first = beginOutputClip(output, stopped)
        const second = beginOutputClip(output, swept)
        if (!first || !second) throw new Error('the output was registered')
        startClip(first, BUFFER, currentTTSSignal())
        startClip(second, BUFFER, currentTTSSignal())

        stopClip(first)
        expect(context.node.stop).toHaveBeenCalledTimes(1)
        expect(stopped).toHaveBeenCalledTimes(1)
        cancelTTSPlayback()
        context.node.onended?.()

        expect(stopped).toHaveBeenCalledTimes(1)
        expect(swept).toHaveBeenCalledTimes(1)
    })

    test('S1b: a clip refused by an aborted signal is released and fires onRelease once', () => {
        const context = fakeContext()
        const output = beginSharedOutput(asContext(context))
        const onRelease = vi.fn()
        const clip = beginOutputClip(output, onRelease)
        if (!clip) throw new Error('the output was registered')
        const aborted = new AbortController()
        aborted.abort()

        expect(startClip(clip, BUFFER, aborted.signal)).toBe(false)

        expect(onRelease).toHaveBeenCalledTimes(1)
        expect(context.close).not.toHaveBeenCalled()
    })

    test('S1b: a throwing onRelease does not stop the sweep from releasing the other clips', () => {
        const context = fakeContext()
        const output = beginSharedOutput(asContext(context))
        const later = vi.fn()
        const first = beginOutputClip(output, () => { throw new Error('boom') })
        const second = beginOutputClip(output, later)
        if (!first || !second) throw new Error('the output was registered')

        expect(() => cancelTTSPlayback()).not.toThrow()

        expect(later).toHaveBeenCalledTimes(1)
        expect(context.close).toHaveBeenCalledTimes(1)
    })

    test('S1c: beginOutputClip on a released output gives null and registers nothing', () => {
        const context = fakeContext()
        const output = beginSharedOutput(asContext(context))
        releaseSharedOutput(output)

        const clip = beginOutputClip(output, vi.fn())

        expect(clip).toBeNull()
        cancelTTSPlayback()
        expect(context.close).toHaveBeenCalledTimes(1)
    })

    test('S1d: a cancel closes a shared output once and aborts the era first', () => {
        const context = fakeContext()
        const output = beginSharedOutput(asContext(context))
        const era = currentTTSSignal()
        const clip = beginOutputClip(output, vi.fn())
        if (!clip) throw new Error('the output was registered')
        let eraAbortedAtRelease: boolean | null = null
        clip.onRelease = () => { eraAbortedAtRelease = era.aborted }
        startClip(clip, BUFFER, currentTTSSignal())

        cancelTTSPlayback()
        cancelTTSPlayback()

        expect(eraAbortedAtRelease).toBe(true)
        expect(context.close).toHaveBeenCalledTimes(1)
        expect(beginOutputClip(output, vi.fn())).toBeNull()
    })

    test('S1d: a cancel closes the shared context after the clips on it are released', () => {
        const context = fakeContext()
        const output = beginSharedOutput(asContext(context))
        const order: string[] = []
        const clip = beginOutputClip(output, () => order.push('release'))
        if (!clip) throw new Error('the output was registered')
        context.close.mockImplementation(async () => { order.push('close') })

        cancelTTSPlayback()

        expect(order).toEqual(['release', 'close'])
    })

    test('S1e: releasing a shared output twice, or a clip twice, closes and releases once', () => {
        const context = fakeContext()
        const output = beginSharedOutput(asContext(context))
        const onRelease = vi.fn()
        const clip = beginOutputClip(output, onRelease)
        if (!clip) throw new Error('the output was registered')

        releaseClip(clip)
        releaseClip(clip)
        releaseSharedOutput(output)
        releaseSharedOutput(output)

        expect(onRelease).toHaveBeenCalledTimes(1)
        expect(context.close).toHaveBeenCalledTimes(1)
    })
})

describe('an owned clip beside shared outputs', () => {
    test('new behaviour: an owned clip still closes its own context when it ends and fires no callback', () => {
        const context = fakeContext()
        const clip = beginClip(asContext(context))
        startClip(clip, BUFFER, currentTTSSignal())

        context.node.onended?.()

        expect(context.close).toHaveBeenCalledTimes(1)
        expect(context.node.disconnect).not.toHaveBeenCalled()
    })
})
