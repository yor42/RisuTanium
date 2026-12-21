// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    currentManualReading, resetManualReaderForTests, startManualReading, stopAllSpeech, stopManualReading,
    stopReadingIfContextChanged, subscribeManualReading, type ReadingContext,
} from '../manualReader'
import type {
    NativeSpeechHandle, SpeechAdapter, SpeechCapabilities, SpeechFailure, SpeechPlayResult, SpeechStartResult,
} from '../types'
import { cancelTTSPlayback, currentTTSSignal, playEncodedAudio } from '../../../ttsPlayback'
import { inFlightKinds, resetInFlightForTest } from '../../../inFlightWork'

/**
 * The reader's own clip player over the shared clip registry, with fake audio contexts that behave like a browser's: close()
 * sets the state to closed and dispatches statechange. The clip's era is captured in `start` from the real playback era, as the
 * server adapter does.
 */
class FakeNode {
    buffer: unknown = null
    onended: (() => void) | null = null
    connect = vi.fn()
    start = vi.fn()
    stop = vi.fn()
}

interface Mode {
    decode: 'now' | 'manual' | 'reject'
    duration: number
}
const mode: Mode = { decode: 'now', duration: 1 }

class FakeAudioContext extends EventTarget {
    static instances: FakeAudioContext[] = []
    state: 'running' | 'closed' = 'running'
    nodes: FakeNode[] = []
    pending: (() => void)[] = []
    destination = {}
    close = vi.fn(async () => {
        this.state = 'closed'
        this.dispatchEvent(new Event('statechange'))
    })
    constructor() {
        super()
        FakeAudioContext.instances.push(this)
    }
    decodeAudioData(data: ArrayBuffer): Promise<unknown> {
        if (mode.decode === 'reject') return Promise.reject(new DOMException('bad audio', 'EncodingError'))
        const decoded = { duration: mode.duration, length: data.byteLength }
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

const CONTEXT: ReadingContext = { conversationId: 'c1', assistantId: 'a1', mode: 'hybrid' }
const CAPS: SpeechCapabilities = { output: 'clip', voices: 'manual', locality: 'network', features: new Set(), availability: 'available' }
const flush = async (): Promise<void> => { for (let i = 0; i < 8; i += 1) await Promise.resolve() }

function clipAdapter(): SpeechAdapter {
    return {
        capabilities: () => CAPS,
        start: async (): Promise<SpeechStartResult> => {
            const era = currentTTSSignal()
            return { ok: true, output: { kind: 'clip', bytes: new Uint8Array([1, 2, 3, 4]).buffer, mimeType: 'audio/mpeg', era } }
        },
    }
}

interface FakeNative { handle: NativeSpeechHandle, finish: (result: SpeechPlayResult) => void, stop: ReturnType<typeof vi.fn>, play: ReturnType<typeof vi.fn> }
function fakeNative(): FakeNative {
    let finish: (result: SpeechPlayResult) => void = () => {}
    const played = new Promise<SpeechPlayResult>((resolve) => { finish = resolve })
    const stop = vi.fn(() => finish({ ok: false, failure: { kind: 'stopped' } }))
    const play = vi.fn(() => played)
    return { handle: { play, stop }, finish, stop, play }
}
const nativeAdapter = (native: FakeNative): SpeechAdapter => ({
    capabilities: () => ({ ...CAPS, output: 'native' }),
    start: async () => ({ ok: true, output: { kind: 'native', handle: native.handle } }),
})
const failingAdapter = (failure: SpeechFailure): SpeechAdapter => ({
    capabilities: () => CAPS,
    start: async () => ({ ok: false, failure }),
})

const nodes = (index: number): FakeNode[] => FakeAudioContext.instances[index].nodes
const synth = { cancel: vi.fn() }

beforeEach(() => {
    mode.decode = 'now'
    mode.duration = 1
    FakeAudioContext.instances = []
    synth.cancel.mockReset()
    vi.stubGlobal('AudioContext', FakeAudioContext)
    vi.stubGlobal('speechSynthesis', synth)
})

afterEach(() => {
    vi.useRealTimers()
    resetManualReaderForTests()
    cancelTTSPlayback()
    resetInFlightForTest()
    vi.unstubAllGlobals()
})

async function playingReading(adapter: SpeechAdapter = clipAdapter()) {
    const reading = startManualReading(adapter, { text: 'Hello there.' }, CONTEXT)
    await flush()
    return reading
}

describe('owner Stop and supersede release only the reader\'s own clip (T-R4, T-R4s)', () => {
    it('T-R4: owner Stop closes this clip, leaves a character clip playing and calls no global stop', async () => {
        const stopAll = vi.fn()
        const reading = await playingReading()
        expect(reading.phase).toBe('playing')
        await playEncodedAudio(new ArrayBuffer(4), currentTTSSignal())
        expect(FakeAudioContext.instances).toHaveLength(2)

        expect(stopManualReading(reading)).toBe(true)

        expect(await reading.ended).toEqual({ kind: 'stopped' })
        expect(FakeAudioContext.instances[0].close).toHaveBeenCalledTimes(1)
        expect(FakeAudioContext.instances[1].close).not.toHaveBeenCalled()
        expect(synth.cancel).not.toHaveBeenCalled()
        expect(stopAll).not.toHaveBeenCalled()
        expect(currentManualReading()).toBeNull()
        expect(inFlightKinds()).toContain('tts')
    })

    it('T-R4s: a second Read aloud supersedes the first and releases only its clip', async () => {
        const first = await playingReading()
        await playEncodedAudio(new ArrayBuffer(4), currentTTSSignal())
        const second = startManualReading(clipAdapter(), { text: 'Next.' }, CONTEXT)
        await flush()

        expect(await first.ended).toEqual({ kind: 'superseded' })
        expect(FakeAudioContext.instances[0].close).toHaveBeenCalledTimes(1)
        expect(FakeAudioContext.instances[1].close).not.toHaveBeenCalled()
        expect(synth.cancel).not.toHaveBeenCalled()
        expect(currentManualReading()).toBe(second)
        expect(second.phase).toBe('playing')
        expect(stopManualReading(first)).toBe(false)
    })

    it('owner Stop of a clip that is still decoding releases it and never starts the audio', async () => {
        mode.decode = 'manual'
        const reading = startManualReading(clipAdapter(), { text: 'Hi.' }, CONTEXT)
        await flush()
        expect(reading.phase).toBe('preparing')
        stopManualReading(reading)
        FakeAudioContext.instances[0].pending.forEach((resolve) => resolve())
        await flush()
        expect(await reading.ended).toEqual({ kind: 'stopped' })
        expect(nodes(0)).toHaveLength(0)
        expect(FakeAudioContext.instances[0].close).toHaveBeenCalled()
    })
})

describe('how a clip reading ends (T-R10, T-R11, T-R12)', () => {
    it('T-R10: ends done when its own clip ends, although a character clip holds the tts token', async () => {
        vi.useFakeTimers()
        const reading = startManualReading(clipAdapter(), { text: 'Hello there.' }, CONTEXT)
        await vi.advanceTimersByTimeAsync(0)
        await playEncodedAudio(new ArrayBuffer(4), currentTTSSignal())
        expect(inFlightKinds()).toContain('tts')
        nodes(0)[0].onended?.()
        // well before the end watchdog: the end comes from the reader's own context closing
        await vi.advanceTimersByTimeAsync(100)
        expect(reading.end).toEqual({ kind: 'done' })
        expect(currentManualReading()).toBeNull()
        expect(inFlightKinds()).toContain('tts')
        expect(FakeAudioContext.instances[1].close).not.toHaveBeenCalled()
    })

    it('T-R11: a global Stop from elsewhere ends it stopped', async () => {
        const reading = await playingReading()
        cancelTTSPlayback()
        expect(await reading.ended).toEqual({ kind: 'stopped' })
        expect(currentManualReading()).toBeNull()
    })

    it('T-R12: a clip that never reports its end is released and ends done after its duration and the slack', async () => {
        vi.useFakeTimers()
        mode.duration = 2
        const reading = startManualReading(clipAdapter(), { text: 'Hi.' }, CONTEXT)
        await vi.advanceTimersByTimeAsync(0)
        expect(reading.phase).toBe('playing')
        await vi.advanceTimersByTimeAsync(2000 + 10_000 - 1)
        expect(reading.phase).toBe('playing')
        expect(FakeAudioContext.instances[0].close).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)
        expect(await reading.ended).toEqual({ kind: 'done' })
        expect(FakeAudioContext.instances[0].close).toHaveBeenCalledTimes(1)
    })

    it('an undecodable clip ends failed as malformed and a missing AudioContext as unavailable', async () => {
        mode.decode = 'reject'
        const bad = startManualReading(clipAdapter(), { text: 'Hi.' }, CONTEXT)
        expect(await bad.ended).toEqual({ kind: 'failed', failure: { kind: 'malformed' } })
        vi.stubGlobal('AudioContext', undefined)
        const none = startManualReading(clipAdapter(), { text: 'Hi.' }, CONTEXT)
        expect(await none.ended).toEqual({ kind: 'failed', failure: { kind: 'unavailable' } })
    })

    it('a clip whose era was stopped before it played ends stopped, not failed', async () => {
        const stale: SpeechAdapter = {
            capabilities: () => CAPS,
            start: async () => {
                const era = currentTTSSignal()
                cancelTTSPlayback()
                return { ok: true, output: { kind: 'clip', bytes: new ArrayBuffer(4), mimeType: 'audio/mpeg', era } }
            },
        }
        const reading = startManualReading(stale, { text: 'Hi.' }, CONTEXT)
        expect(await reading.ended).toEqual({ kind: 'stopped' })
        expect(FakeAudioContext.instances).toHaveLength(0)
    })
})

describe('device speech and the other outcomes', () => {
    it('a native reading is playing while its handle plays and ends done when it finishes', async () => {
        const native = fakeNative()
        const reading = startManualReading(nativeAdapter(native), { text: 'Hi.' }, CONTEXT)
        await flush()
        expect(reading.phase).toBe('playing')
        expect(native.play).toHaveBeenCalledTimes(1)
        native.finish({ ok: true })
        expect(await reading.ended).toEqual({ kind: 'done' })
        expect(currentManualReading()).toBeNull()
    })

    it('owner Stop of a native reading stops its handle; a failure other than a stop ends failed', async () => {
        const native = fakeNative()
        const reading = startManualReading(nativeAdapter(native), { text: 'Hi.' }, CONTEXT)
        await flush()
        stopManualReading(reading)
        expect(native.stop).toHaveBeenCalled()
        expect(await reading.ended).toEqual({ kind: 'stopped' })

        const broken = fakeNative()
        const second = startManualReading(nativeAdapter(broken), { text: 'Hi.' }, CONTEXT)
        await flush()
        broken.finish({ ok: false, failure: { kind: 'synthesis-error' } })
        expect(await second.ended).toEqual({ kind: 'failed', failure: { kind: 'synthesis-error' } })
    })

    it('T21: a hidden failure, from the start or from the playing handle, ends stopped with no failure; other device failures still end failed', async () => {
        expect(await startManualReading(failingAdapter({ kind: 'hidden' }), { text: 'x' }, CONTEXT).ended).toEqual({ kind: 'stopped' })
        const native = fakeNative()
        const reading = startManualReading(nativeAdapter(native), { text: 'x' }, CONTEXT)
        await flush()
        native.finish({ ok: false, failure: { kind: 'hidden' } })
        expect(await reading.ended).toEqual({ kind: 'stopped' })
        expect(await startManualReading(failingAdapter({ kind: 'language-unavailable' }), { text: 'x' }, CONTEXT).ended)
            .toEqual({ kind: 'failed', failure: { kind: 'language-unavailable' } })
        expect(await startManualReading(failingAdapter({ kind: 'engine-unavailable' }), { text: 'x' }, CONTEXT).ended)
            .toEqual({ kind: 'failed', failure: { kind: 'engine-unavailable' } })
    })

    it('a start that resolves after the reading was superseded never plays and stops its handle', async () => {
        let release: () => void = () => {}
        const held = new Promise<void>((resolve) => { release = resolve })
        const native = fakeNative()
        const slow: SpeechAdapter = {
            capabilities: () => ({ ...CAPS, output: 'native' }),
            start: async () => {
                await held
                return { ok: true, output: { kind: 'native', handle: native.handle } }
            },
        }
        const first = startManualReading(slow, { text: 'Hi.' }, CONTEXT)
        const second = startManualReading(failingAdapter({ kind: 'network' }), { text: 'Hi.' }, CONTEXT)
        release()
        await flush()
        expect(await first.ended).toEqual({ kind: 'superseded' })
        expect(native.play).not.toHaveBeenCalled()
        expect(native.stop).toHaveBeenCalledTimes(1)
        expect(await second.ended).toEqual({ kind: 'failed', failure: { kind: 'network' } })
    })

    it('a stopped or aborted start failure ends stopped; a stream output ends failed as unavailable', async () => {
        expect(await startManualReading(failingAdapter({ kind: 'stopped' }), { text: 'x' }, CONTEXT).ended).toEqual({ kind: 'stopped' })
        expect(await startManualReading(failingAdapter({ kind: 'aborted' }), { text: 'x' }, CONTEXT).ended).toEqual({ kind: 'stopped' })
        const stream: SpeechAdapter = {
            capabilities: () => CAPS,
            start: async () => ({ ok: true, output: { kind: 'stream', chunks: (async function* () {})(), mimeType: 'audio/mpeg', era: currentTTSSignal() } }),
        }
        expect(await startManualReading(stream, { text: 'x' }, CONTEXT).ended).toEqual({ kind: 'failed', failure: { kind: 'unavailable' } })
    })

    it('owner Stop and supersede abort the signal an adapter is still starting with', async () => {
        const signals: AbortSignal[] = []
        const pending: SpeechAdapter = {
            capabilities: () => CAPS,
            start: (_request, signal) => {
                signals.push(signal)
                return new Promise<SpeechStartResult>(() => {})
            },
        }
        const first = startManualReading(pending, { text: 'x' }, CONTEXT)
        expect(signals[0].aborted).toBe(false)
        stopManualReading(first)
        expect(signals[0].aborted).toBe(true)
        startManualReading(pending, { text: 'y' }, CONTEXT)
        startManualReading(pending, { text: 'z' }, CONTEXT)
        expect(signals[1].aborted).toBe(true)
        expect(signals[2].aborted).toBe(false)
    })

    it('an adapter that rejects ends failed instead of leaving the reading open', async () => {
        const rejecting: SpeechAdapter = { capabilities: () => CAPS, start: () => Promise.reject(new Error('boom')) }
        expect(await startManualReading(rejecting, { text: 'x' }, CONTEXT).ended).toEqual({ kind: 'failed', failure: { kind: 'unavailable' } })
    })
})

describe('global Stop, context and listeners', () => {
    it('stopAllSpeech runs the injected stop function once and ends the reading stopped', async () => {
        const stopAll = vi.fn()
        const reading = await playingReading()
        stopAllSpeech(stopAll)
        expect(stopAll).toHaveBeenCalledTimes(1)
        expect(await reading.ended).toEqual({ kind: 'stopped' })
        stopAllSpeech(stopAll)
        expect(stopAll).toHaveBeenCalledTimes(2)
    })

    it('stopAllSpeech still ends the reading when the injected stop throws', async () => {
        const reading = await playingReading()
        expect(() => stopAllSpeech(() => { throw new Error('x') })).toThrow('x')
        expect(await reading.ended).toEqual({ kind: 'stopped' })
    })

    it('a change of conversation, assistant or mode ends the reading; the same context does not', async () => {
        const reading = await playingReading()
        expect(stopReadingIfContextChanged({ ...CONTEXT })).toBe(false)
        expect(currentManualReading()).toBe(reading)
        expect(stopReadingIfContextChanged({ ...CONTEXT, mode: 'utility' })).toBe(true)
        expect(await reading.ended).toEqual({ kind: 'stopped' })
        for (const next of [{ conversationId: 'c2' }, { assistantId: 'a2' }]) {
            const again = await playingReading()
            expect(stopReadingIfContextChanged({ ...CONTEXT, ...next })).toBe(true)
            expect(await again.ended).toEqual({ kind: 'stopped' })
        }
        expect(stopReadingIfContextChanged({ ...CONTEXT, mode: 'utility' })).toBe(false)
    })

    it('listeners hear the start, the playing phase and the end, and one that throws does not stop the others', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const phases: string[] = []
        subscribeManualReading(() => { throw new Error('bad listener') })
        const off = subscribeManualReading((reading) => phases.push(reading.phase))
        const reading = await playingReading()
        stopManualReading(reading)
        expect(phases).toEqual(['preparing', 'playing', 'ended'])
        off()
        await playingReading()
        expect(phases).toHaveLength(3)
    })
})
