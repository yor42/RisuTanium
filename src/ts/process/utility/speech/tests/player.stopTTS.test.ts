// @vitest-environment happy-dom

/**
 * The speech player driver, `../player`, against the REAL `stopTTS` (`../../../tts`). Its collaborators
 * are mocked the way `speechStop.test.ts` mocks them; the player and both adapters are not. Invariants
 * pinned here: `stopTTS` acts as a Stop of the running session (its fetch is aborted, its utterance is
 * silenced, the session reports `stopped`, never `failed`), and a session started afterwards plays.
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
import { resetSpeechPlayerForTest, startSpeechSession } from '../player'
import { createNativeSpeechAdapter, type NativeHost, type NativeUtterance } from '../adapters/nativeSpeech'
import { createOpenAIClipAdapter } from '../adapters/openaiClip'
import type { SpeechTransport } from '../transport'
import type { SpeechRequest } from '../types'
import { inFlightKinds, resetInFlightForTest } from '../../../inFlightWork'
import { cancelTTSPlayback } from '../../../ttsPlayback'

class FakeNode {
    buffer: unknown = null
    onended: (() => void) | null = null
    connect = vi.fn()
    disconnect = vi.fn()
    start = vi.fn()
    stop = vi.fn()
}

class FakeAudioContext {
    static instances: FakeAudioContext[] = []
    nodes: FakeNode[] = []
    destination = {}
    state = 'running'
    close = vi.fn(async () => {})
    constructor() {
        FakeAudioContext.instances.push(this)
    }
    decodeAudioData(): Promise<unknown> {
        return Promise.resolve({ duration: 1 })
    }
    resume(): Promise<void> {
        return Promise.resolve()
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

const globalSpeech = { getVoices: vi.fn(() => []), speak: vi.fn(), cancel: vi.fn() }
const requests = (count: number): SpeechRequest[] => Array.from({ length: count }, (_, index) => ({ text: `item ${index}` }))
const audioReply = () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'audio/mpeg' } })
const startedNodes = () => FakeAudioContext.instances.flatMap((context) => context.nodes).filter((node) => node.start.mock.calls.length > 0)

async function flush(): Promise<void> {
    for (let turn = 0; turn < 30; turn += 1) await Promise.resolve()
}

function clipAdapter(transport: SpeechTransport) {
    const built = createOpenAIClipAdapter({
        baseUrl: 'https://tts.example.com/v1', model: 'm', voice: 'v', format: 'mp3', key: null, allowPrivate: false,
    }, { transport })
    if (!built.ok) throw new Error('adapter refused')
    return built.adapter
}

beforeEach(() => {
    FakeAudioContext.instances = []
    globalSpeech.cancel.mockClear()
    vi.stubGlobal('AudioContext', FakeAudioContext)
    vi.stubGlobal('speechSynthesis', globalSpeech)
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance)
})

afterEach(() => {
    resetSpeechPlayerForTest()
    stopTTS()
    cancelTTSPlayback()
    resetInFlightForTest()
    vi.unstubAllGlobals()
})

describe('stopTTS acts as Stop of the running session (P4, A3)', () => {
    it('aborts a fetch in flight, reports stopped, and a new session then plays', async () => {
        let signal: AbortSignal | null = null
        const hanging: SpeechTransport = (_url, request) => new Promise<Response>((_resolve, reject) => {
            signal = request.signal
            request.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })
        })
        const session = startSpeechSession(clipAdapter(hanging), requests(2))
        await flush()
        expect(signal).not.toBeNull()
        expect(inFlightKinds()).toContain('tts')

        stopTTS()
        await flush()
        expect((signal as AbortSignal | null)?.aborted).toBe(true)
        expect(session.snapshot()).toMatchObject({ state: 'stopped', stopReason: 'stopped' })
        expect(session.resume()).toEqual({ ok: false, failure: { kind: 'stopped' } })
        expect(inFlightKinds()).not.toContain('tts')

        const next = startSpeechSession(clipAdapter(async () => audioReply()), requests(1))
        await flush()
        expect(startedNodes()).toHaveLength(1)
        expect(next.snapshot()).toMatchObject({ state: 'running', index: 0 })
    })

    it('silences an utterance that is speaking: stopped, never failed, and a new native session speaks', async () => {
        const spoken: FakeUtterance[] = []
        const host: NativeHost = {
            Utterance: FakeUtterance,
            synth: { getVoices: () => [], speak: (utterance) => { spoken.push(utterance as FakeUtterance) }, cancel: vi.fn() },
        }
        const adapter = createNativeSpeechAdapter({ voiceId: null }, { host: () => host })
        const session = startSpeechSession(adapter, requests(2))
        await flush()
        expect(spoken).toHaveLength(1)

        stopTTS()
        await flush()
        expect(session.snapshot()).toMatchObject({ state: 'stopped', stopReason: 'stopped' })
        expect(session.snapshot().failure).toBeUndefined()
        expect(inFlightKinds()).not.toContain('tts')
        expect(globalSpeech.cancel).toHaveBeenCalled()

        const next = startSpeechSession(adapter, requests(1))
        await flush()
        expect(spoken).toHaveLength(2)
        expect(next.snapshot().state).toBe('running')
    })
})
