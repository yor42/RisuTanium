// @vitest-environment happy-dom

/**
 * The REAL `stopTTS` (`../../../tts`) against both new adapters. Its collaborators are mocked the way
 * `tts.cancellation.test.ts` mocks them; the speech adapters under test are not. The injected speech
 * host is separate from `globalThis.speechSynthesis` and its `cancel` fires no event, so a handle that
 * settles after the Stop does so through its link to the playback era, not through an engine event.
 * Fakes only: nothing here reaches a network, an audio device or a speech engine.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock(import('../../../../alert'), () => ({
    alertError: vi.fn(),
}) as unknown as typeof import('../../../../alert'))
vi.mock(import('../../../../storage/database.svelte'), () => ({
    getCurrentCharacter: vi.fn(() => null),
    getDatabase: vi.fn(() => ({ huggingfaceKey: 'hf-key', elevenLabKey: 'el-key', openAIKey: 'oai-key' })),
}) as unknown as typeof import('../../../../storage/database.svelte'))
vi.mock(import('../../../../translator/translator'), () => ({
    runTranslator: vi.fn(async (text: string) => text),
    translateVox: vi.fn(async (text: string) => text),
}) as unknown as typeof import('../../../../translator/translator'))
vi.mock(import('../../../../globalApi.svelte'), () => ({
    globalFetch: vi.fn(),
    loadAsset: vi.fn(async () => new Uint8Array(4)),
    saveAsset: vi.fn(),
}) as unknown as typeof import('../../../../globalApi.svelte'))
vi.mock(import('../../../../util'), () => ({
    sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    asBuffer: (buffer: ArrayBuffer) => buffer,
    selectSingleFile: vi.fn(),
}) as unknown as typeof import('../../../../util'))
vi.mock('@huggingface/transformers', () => ({ env: {}, pipeline: vi.fn() }))
vi.mock('wavefile', () => ({ WaveFile: class { fromScratch() {} toBuffer() { return { buffer: new ArrayBuffer(8) } } } }))

import { stopTTS } from '../../../tts'
import { createNativeSpeechAdapter, type NativeHost, type NativeUtterance } from '../adapters/nativeSpeech'
import { createOpenAIClipAdapter } from '../adapters/openaiClip'
import { playSpeechClip } from '../playback'
import type { SpeechTransport } from '../transport'
import type { SpeechClipOutput } from '../types'
import { inFlightKinds, resetInFlightForTest } from '../../../inFlightWork'
import { cancelTTSPlayback } from '../../../ttsPlayback'

class FakeNode {
    buffer: unknown = null
    onended: (() => void) | null = null
    connect = vi.fn()
    start = vi.fn()
    stop = vi.fn()
}

class FakeAudioContext {
    static instances: FakeAudioContext[] = []
    nodes: FakeNode[] = []
    destination = {}
    closed = false
    close = vi.fn(async () => { this.closed = true })
    constructor() {
        FakeAudioContext.instances.push(this)
    }
    decodeAudioData(): Promise<unknown> {
        return Promise.resolve({ duration: 1 })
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

class FakeUtterance implements NativeUtterance {
    voice = null
    lang = ''
    rate = 1
    pitch = 1
    onend: (() => void) | null = null
    onerror: ((event: { error?: string }) => void) | null = null
    constructor(public text: string) {}
}

function injectedHost() {
    const spoken: FakeUtterance[] = []
    const cancel = vi.fn()
    const host: NativeHost = {
        Utterance: FakeUtterance,
        synth: {
            getVoices: () => [],
            speak: (utterance) => { spoken.push(utterance as FakeUtterance) },
            cancel, // fires no event
        },
    }
    return { host, spoken, cancel }
}

const globalSpeech = { getVoices: vi.fn(() => []), speak: vi.fn(), cancel: vi.fn() }
const live = () => new AbortController().signal
const audioReply = () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'audio/mpeg' } })

function clipAdapter(transport: SpeechTransport) {
    const built = createOpenAIClipAdapter({
        baseUrl: 'https://tts.example.com/v1', model: 'm', voice: 'v', format: 'mp3', key: null, allowPrivate: false,
    }, { transport })
    if (!built.ok) throw new Error('adapter refused')
    return built.adapter
}

async function startClip(transport: SpeechTransport): Promise<SpeechClipOutput> {
    const result = await clipAdapter(transport).start({ text: 'Hello.' }, live())
    if (!result.ok || result.output.kind !== 'clip') throw new Error('expected a clip')
    return result.output
}

const startedNodes = () => FakeAudioContext.instances.flatMap((context) => context.nodes).filter((node) => node.start.mock.calls.length > 0)

beforeEach(() => {
    FakeAudioContext.instances = []
    globalSpeech.cancel.mockClear()
    vi.stubGlobal('AudioContext', FakeAudioContext)
    vi.stubGlobal('speechSynthesis', globalSpeech)
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance)
})

afterEach(() => {
    stopTTS()
    cancelTTSPlayback()
    resetInFlightForTest()
    vi.unstubAllGlobals()
})

describe('stopTTS silences the native handle', () => {
    it('leaves a handle that was started before the Stop silent when it is played afterwards', async () => {
        const { host, spoken } = injectedHost()
        const result = await createNativeSpeechAdapter({ voiceId: null }, { host: () => host }).start({ text: 'Hello.' }, live())
        if (!result.ok || result.output.kind !== 'native') throw new Error('expected a handle')
        stopTTS()
        const played = await result.output.handle.play()
        expect(!played.ok && played.failure.kind).toBe('stopped')
        expect(spoken).toHaveLength(0)
        expect(inFlightKinds()).not.toContain('tts')
    })

    it('settles a handle that is speaking through the era link alone, when the engine fires no event', async () => {
        const { host, spoken, cancel } = injectedHost()
        const result = await createNativeSpeechAdapter({ voiceId: null }, { host: () => host }).start({ text: 'Hello.' }, live())
        if (!result.ok || result.output.kind !== 'native') throw new Error('expected a handle')
        const playing = result.output.handle.play()
        expect(spoken).toHaveLength(1)
        expect(inFlightKinds()).toContain('tts')
        stopTTS()
        const settled = await Promise.race([playing, new Promise<'hung'>((resolve) => setTimeout(() => resolve('hung'), 50))])
        expect(settled).not.toBe('hung')
        expect(settled !== 'hung' && !settled.ok && settled.failure.kind).toBe('stopped')
        expect(inFlightKinds()).not.toContain('tts')
        expect(cancel).toHaveBeenCalledTimes(1)
        expect(globalSpeech.cancel).toHaveBeenCalled()
    })
})

describe('stopTTS silences the clip adapter', () => {
    it('keeps a clip silent that was fetched before the Stop and is played afterwards', async () => {
        const clip = await startClip(async () => audioReply())
        stopTTS()
        const played = await playSpeechClip(clip)
        expect(!played.ok && played.failure.kind).toBe('stopped')
        expect(FakeAudioContext.instances).toHaveLength(0)
        expect(startedNodes()).toHaveLength(0)
    })

    it('aborts a clip request that is pending when the Stop runs', async () => {
        const transport: SpeechTransport = (_url, request) => new Promise<Response>((_resolve, reject) => {
            request.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })
        })
        const pending = clipAdapter(transport).start({ text: 'Hello.' }, live())
        await Promise.resolve()
        expect(inFlightKinds()).toContain('tts')
        stopTTS()
        const result = await pending
        expect(!result.ok && result.failure.kind).toBe('stopped')
        expect(inFlightKinds()).not.toContain('tts')
    })

    it('stops a clip that is playing and closes its context', async () => {
        const clip = await startClip(async () => audioReply())
        expect(await playSpeechClip(clip)).toEqual({ ok: true })
        expect(startedNodes()).toHaveLength(1)
        stopTTS()
        expect(startedNodes()[0].stop).toHaveBeenCalledTimes(1)
        expect(FakeAudioContext.instances[0].closed).toBe(true)
        expect(inFlightKinds()).not.toContain('tts')
    })

    it('plays a clip started after the Stop', async () => {
        stopTTS()
        const clip = await startClip(async () => audioReply())
        expect(await playSpeechClip(clip)).toEqual({ ok: true })
        expect(startedNodes()).toHaveLength(1)
    })
})
