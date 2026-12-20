// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { playSpeechClip } from '../playback'
import type { SpeechClipOutput } from '../types'
import { cancelTTSPlayback, currentTTSSignal } from '../../../ttsPlayback'
import { inFlightKinds, resetInFlightForTest } from '../../../inFlightWork'
import { getTTSPostprocessors, registerTTSPostprocessor, registerTTSPreprocessor, unregisterTTSPostprocessor, unregisterTTSPreprocessor } from '../../../ttsHooks'

class FakeNode {
    buffer: unknown = null
    onended: (() => void) | null = null
    connect = vi.fn()
    start = vi.fn()
    stop = vi.fn()
}

interface Mode {
    decode: 'now' | 'manual' | 'reject'
    construct: 'ok' | 'throw'
}

const mode: Mode = { decode: 'now', construct: 'ok' }

class FakeAudioContext {
    static instances: FakeAudioContext[] = []
    nodes: FakeNode[] = []
    pending: (() => void)[] = []
    destination = {}
    closed = false
    close = vi.fn(async () => { this.closed = true })
    constructor() {
        if (mode.construct === 'throw') throw new Error('no audio device')
        FakeAudioContext.instances.push(this)
    }
    decodeAudioData(data: ArrayBuffer): Promise<unknown> {
        if (mode.decode === 'reject') return Promise.reject(new DOMException('bad audio', 'EncodingError'))
        const decoded = { duration: 1, length: data.byteLength }
        if (mode.decode === 'manual') return new Promise((resolve) => { this.pending.push(() => resolve(decoded)) })
        return Promise.resolve(decoded)
    }
    createBufferSource() {
        const node = new FakeNode()
        this.nodes.push(node)
        return node
    }
    createGain() {
        return { gain: { value: 1 }, connect: vi.fn() }
    }
}

const started = () => FakeAudioContext.instances.flatMap((context) => context.nodes).filter((node) => node.start.mock.calls.length > 0)

function clipWith(era: AbortSignal = currentTTSSignal()): SpeechClipOutput {
    return { kind: 'clip', bytes: new Uint8Array([1, 2, 3, 4]).buffer, mimeType: 'audio/mpeg', era }
}

beforeEach(() => {
    mode.decode = 'now'
    mode.construct = 'ok'
    FakeAudioContext.instances = []
    vi.stubGlobal('AudioContext', FakeAudioContext)
})

afterEach(() => {
    vi.unstubAllGlobals()
    cancelTTSPlayback()
    resetInFlightForTest()
})

describe('playSpeechClip', () => {
    it('starts the clip and reports that audio started, holding an in-flight token until it ends', async () => {
        const clip = clipWith()
        const result = await playSpeechClip(clip)
        expect(result).toEqual({ ok: true })
        expect(started()).toHaveLength(1)
        expect(inFlightKinds()).toContain('tts')
        started()[0].onended?.()
        expect(inFlightKinds()).not.toContain('tts')
        expect(FakeAudioContext.instances[0].closed).toBe(true)
        expect(clip.bytes.byteLength).toBe(4)
    })

    it('stops a clip that is playing when playback is cancelled', async () => {
        await playSpeechClip(clipWith())
        cancelTTSPlayback()
        expect(started()[0].stop).toHaveBeenCalledTimes(1)
        expect(FakeAudioContext.instances[0].closed).toBe(true)
        expect(inFlightKinds()).not.toContain('tts')
    })

    it('stays silent for a clip whose own era was stopped, even though a newer era is current', async () => {
        const era = currentTTSSignal()
        cancelTTSPlayback()
        expect(currentTTSSignal().aborted).toBe(false)
        const result = await playSpeechClip(clipWith(era))
        expect(!result.ok && result.failure.kind).toBe('stopped')
        expect(FakeAudioContext.instances).toHaveLength(0)
        expect(started()).toHaveLength(0)
    })

    it('reports a Stop that lands while the clip decodes as stopped, with no audio and the context closed', async () => {
        mode.decode = 'manual'
        const playing = playSpeechClip(clipWith())
        await Promise.resolve()
        cancelTTSPlayback()
        FakeAudioContext.instances[0].pending[0]()
        const result = await playing
        expect(!result.ok && result.failure.kind).toBe('stopped')
        expect(started()).toHaveLength(0)
        expect(FakeAudioContext.instances[0].closed).toBe(true)
        expect(inFlightKinds()).not.toContain('tts')
    })

    it('reports a decode error as malformed and releases the context', async () => {
        mode.decode = 'reject'
        const result = await playSpeechClip(clipWith())
        expect(!result.ok && result.failure.kind).toBe('malformed')
        expect(FakeAudioContext.instances[0].closed).toBe(true)
        expect(started()).toHaveLength(0)
    })

    it('reports a decode that fails because of a Stop as stopped, never as malformed', async () => {
        mode.decode = 'manual'
        const context = vi.spyOn(FakeAudioContext.prototype, 'decodeAudioData').mockImplementation(() => new Promise((_resolve, reject) => {
            queueMicrotask(() => {
                cancelTTSPlayback()
                reject(new DOMException('context closed', 'InvalidStateError'))
            })
        }))
        const result = await playSpeechClip(clipWith())
        context.mockRestore()
        expect(!result.ok && result.failure.kind).toBe('stopped')
    })

    it('reports a caller abort as aborted', async () => {
        const controller = new AbortController()
        mode.decode = 'manual'
        const playing = playSpeechClip(clipWith(), controller.signal)
        await Promise.resolve()
        controller.abort()
        FakeAudioContext.instances[0].pending[0]()
        const result = await playing
        expect(!result.ok && result.failure.kind).toBe('aborted')
        expect(started()).toHaveLength(0)
    })

    it('reports unavailable without audio support or when the context cannot be built', async () => {
        mode.construct = 'throw'
        const first = await playSpeechClip(clipWith())
        expect(!first.ok && first.failure.kind).toBe('unavailable')
        vi.unstubAllGlobals()
        const second = await playSpeechClip(clipWith())
        expect(!second.ok && second.failure.kind).toBe('unavailable')
    })

    it('never runs a text or audio hook', async () => {
        const pre = vi.fn(async () => ({}))
        const post = vi.fn(async () => ({}))
        registerTTSPreprocessor(pre)
        registerTTSPostprocessor(post)
        try {
            expect(getTTSPostprocessors()).toHaveLength(1)
            await playSpeechClip(clipWith())
            expect(started()).toHaveLength(1)
        } finally {
            unregisterTTSPreprocessor(pre)
            unregisterTTSPostprocessor(post)
        }
        expect(pre).not.toHaveBeenCalled()
        expect(post).not.toHaveBeenCalled()
    })
})
