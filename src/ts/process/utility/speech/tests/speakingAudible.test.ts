// @vitest-environment node

/**
 * When a voice can be heard (#2925): a device voice from the start its engine reports, a clip while its audio context runs,
 * through the player's `onAudible` and the manual reader's `audible`. All are regression reproducers (neither reports
 * anything on the base).
 *
 * REAL: the native adapter over an injected speech host, the player, the manual reader and the clip registry. FAKED: the
 * audio context (it changes state the way a browser's does) and the server adapter.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNativeSpeechAdapter, type NativeHost, type NativeUtterance, type NativeVoice } from '../adapters/nativeSpeech'
import { resetManualReaderForTests, startManualReading, stopManualReading, subscribeManualReading, type ReadingContext } from '../manualReader'
import { openSpeechSession, resetSpeechPlayerForTest, startSpeechSession } from '../player'
import type { SpeechAdapter, SpeechRequest, SpeechStartResult } from '../types'
import { cancelTTSPlayback, currentTTSSignal } from '../../../ttsPlayback'
import { resetInFlightForTest } from '../../../inFlightWork'

class FakeUtterance implements NativeUtterance {
    voice: NativeVoice | null = null
    lang = ''
    rate = 1
    pitch = 1
    onstart: (() => void) | null = null
    onend: (() => void) | null = null
    onerror: ((event: { error?: string }) => void) | null = null
    constructor(public text: string) {}
}

function makeHost() {
    const spoken: FakeUtterance[] = []
    const host: NativeHost = {
        Utterance: FakeUtterance,
        synth: { getVoices: () => [], speak: (utterance) => { spoken.push(utterance as FakeUtterance) }, cancel: () => {} },
    }
    return { host, spoken }
}

class FakeNode {
    buffer: unknown = null
    onended: (() => void) | null = null
    connect = vi.fn()
    disconnect = vi.fn()
    start = vi.fn()
    stop = vi.fn()
}

const audio = { initial: 'running' as 'running' | 'suspended', resumeWakes: true, rejectDecode: false }

class FakeAudioContext extends EventTarget {
    static instances: FakeAudioContext[] = []
    state: 'running' | 'suspended' | 'closed' = audio.initial
    nodes: FakeNode[] = []
    pending: Array<() => void> = []
    destination = {}
    close = vi.fn(async () => { this.to('closed') })
    constructor() {
        super()
        FakeAudioContext.instances.push(this)
    }
    to(state: 'running' | 'suspended' | 'closed'): void {
        this.state = state
        this.dispatchEvent(new Event('statechange'))
    }
    resume(): Promise<void> {
        if (audio.resumeWakes) this.to('running')
        return Promise.resolve()
    }
    decodeAudioData(data: ArrayBuffer): Promise<unknown> {
        if (audio.rejectDecode) return Promise.reject(new Error('bad audio'))
        return new Promise((resolve) => { this.pending.push(() => resolve({ duration: 1, length: data.byteLength })) })
    }
    createBufferSource() {
        const node = new FakeNode()
        this.nodes.push(node)
        return node
    }
}

const clipAdapter: SpeechAdapter = {
    capabilities: () => ({ output: 'clip', voices: 'implicit', locality: 'unknown', features: new Set(), availability: 'available' }),
    start: async (): Promise<SpeechStartResult> => ({
        ok: true,
        output: { kind: 'clip', bytes: new Uint8Array([1, 2]).buffer, mimeType: 'audio/mpeg', era: currentTTSSignal() },
    }),
}

const requests = (count: number): SpeechRequest[] => Array.from({ length: count }, (_, index) => ({ text: `item ${index}` }))
const CONTEXT: ReadingContext = { conversationId: 'c1', assistantId: 'a1', mode: 'hybrid' }
const flush = async (): Promise<void> => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve() }
const context = (): FakeAudioContext => FakeAudioContext.instances[0]
async function decode(): Promise<void> {
    context().pending.shift()?.()
    await flush()
}
async function endNode(index: number): Promise<void> {
    context().nodes[index].onended?.()
    await flush()
}

beforeEach(() => {
    FakeAudioContext.instances = []
    audio.initial = 'running'
    audio.resumeWakes = true
    audio.rejectDecode = false
    vi.stubGlobal('AudioContext', FakeAudioContext)
})

afterEach(() => {
    resetSpeechPlayerForTest()
    resetManualReaderForTests()
    cancelTTSPlayback()
    resetInFlightForTest()
    vi.unstubAllGlobals()
})

const native = (host: NativeHost) => createNativeSpeechAdapter({ voiceId: null }, { host: () => host })

describe('a device voice is heard from the engine\'s own start report (T1)', () => {
    async function handle(host: NativeHost) {
        const started = await native(host).start({ text: 'Hello.' }, new AbortController().signal)
        if (!started.ok || started.output.kind !== 'native') throw new Error('expected a native handle')
        return started.output.handle
    }

    it('calls onStart once for the utterance, and never without a report', async () => {
        const { host, spoken } = makeHost()
        const onStart = vi.fn()
        const playing = (await handle(host)).play(onStart)
        expect(onStart).not.toHaveBeenCalled()
        spoken[0].onstart?.()
        spoken[0].onstart?.()
        expect(onStart).toHaveBeenCalledTimes(1)
        spoken[0].onend?.()
        expect(await playing).toEqual({ ok: true })
    })

    it('ignores the late start of a replaced utterance and a start after it ended', async () => {
        const { host, spoken } = makeHost()
        const first = vi.fn()
        const second = vi.fn()
        void (await handle(host)).play(first)
        void (await handle(host)).play(second)
        spoken[0].onstart?.()
        expect(first).not.toHaveBeenCalled()
        expect(second).not.toHaveBeenCalled()
        spoken[1].onend?.()
        spoken[1].onstart?.()
        expect(second).not.toHaveBeenCalled()
    })

    it('the player: audible only from the start report, false between two items and after the last', async () => {
        const { host, spoken } = makeHost()
        const heard: boolean[] = []
        startSpeechSession(native(host), requests(2), { onAudible: (audible) => heard.push(audible) })
        await flush()
        expect(spoken).toHaveLength(1)
        expect(heard).toEqual([])
        spoken[0].onstart?.()
        expect(heard).toEqual([true])
        spoken[0].onend?.()
        await flush()
        expect(heard).toEqual([true, false])
        spoken[1].onstart?.()
        expect(heard).toEqual([true, false, true])
        spoken[1].onend?.()
        await flush()
        expect(heard).toEqual([true, false, true, false])
    })

    it('the player: an engine that reports no start is never audible', async () => {
        const { host, spoken } = makeHost()
        const heard: boolean[] = []
        startSpeechSession(native(host), requests(1), { onAudible: (audible) => heard.push(audible) })
        await flush()
        spoken[0].onend?.()
        await flush()
        expect(heard).toEqual([])
    })

    it.each(['stop', 'skip', 'fail'] as const)('the player: %s of the audible item reports false', async (how) => {
        const { host, spoken } = makeHost()
        const heard: boolean[] = []
        const session = startSpeechSession(native(host), requests(2), { onAudible: (audible) => heard.push(audible) })
        await flush()
        spoken[0].onstart?.()
        if (how === 'stop') session.stop()
        else if (how === 'skip') session.skip()
        else spoken[0].onerror?.({ error: 'synthesis-failed' })
        await flush()
        expect(heard).toEqual([true, false])
        spoken[0].onstart?.()
        expect(heard).toEqual([true, false])
    })

    it('the manual reader: audible only from the start report and false once it ends', async () => {
        const { host, spoken } = makeHost()
        const seen: boolean[] = []
        subscribeManualReading((reading) => seen.push(reading.audible))
        const reading = startManualReading(native(host), { text: 'Hello.' }, CONTEXT)
        await flush()
        expect(reading.phase).toBe('playing')
        expect(reading.audible).toBe(false)
        spoken[0].onstart?.()
        expect(reading.audible).toBe(true)
        expect(seen.at(-1)).toBe(true)
        stopManualReading(reading)
        expect(reading.audible).toBe(false)
        expect(seen.at(-1)).toBe(false)
    })
})

describe('a clip is heard only while its context runs (T2)', () => {
    it('the player: not while loading or decoding, follows the context, false between items and after the end', async () => {
        const heard: boolean[] = []
        startSpeechSession(clipAdapter, requests(2), { onAudible: (audible) => heard.push(audible) })
        await flush()
        expect(heard).toEqual([])
        await decode()
        expect(context().nodes).toHaveLength(1)
        expect(heard).toEqual([true])
        context().to('suspended')
        expect(heard).toEqual([true, false])
        context().to('running')
        expect(heard).toEqual([true, false, true])
        await decode()
        await endNode(0)
        expect(heard).toEqual([true, false, true, false, true])
        await endNode(1)
        expect(heard).toEqual([true, false, true, false, true, false])
    })

    it('the player: a context that cannot be woken is never audible', async () => {
        audio.initial = 'suspended'
        audio.resumeWakes = false
        const heard: boolean[] = []
        startSpeechSession(clipAdapter, requests(1), { onAudible: (audible) => heard.push(audible) })
        await flush()
        await decode()
        expect(heard).toEqual([])
    })

    it.each(['skip', 'stop'] as const)('the player: %s reports false', async (how) => {
        const heard: boolean[] = []
        const session = startSpeechSession(clipAdapter, requests(2), { onAudible: (audible) => heard.push(audible) })
        await flush()
        await decode()
        session[how]()
        await flush()
        expect(heard).toEqual([true, false])
    })

    it('the player: a paused session finishes the sentence and is not audible while it waits', async () => {
        const heard: boolean[] = []
        const session = startSpeechSession(clipAdapter, requests(2), { onAudible: (audible) => heard.push(audible) })
        await flush()
        await decode()
        session.pause()
        expect(heard).toEqual([true])
        await decode()
        await endNode(0)
        expect(session.snapshot().state).toBe('paused')
        expect(heard).toEqual([true, false])
    })

    it('the player: a session superseded by another, and a withdrawn rest, leave nothing audible behind', async () => {
        const heard: boolean[] = []
        const session = openSpeechSession(clipAdapter, requests(2), { onAudible: (audible) => heard.push(audible) })
        await flush()
        await decode()
        expect(session.withdraw()).toBe(1)
        expect(heard).toEqual([true])
        startSpeechSession(clipAdapter, requests(1))
        await flush()
        expect(heard).toEqual([true, false])
    })

    it('the player: a decode failure is never audible', async () => {
        audio.rejectDecode = true
        const heard: boolean[] = []
        startSpeechSession(clipAdapter, requests(1), { onAudible: (audible) => heard.push(audible) })
        await flush()
        expect(heard).toEqual([])
    })

    it('the manual reader: a running context is part of the one playing notice, then follows the context', async () => {
        const seen: Array<[string, boolean]> = []
        subscribeManualReading((reading) => seen.push([reading.phase, reading.audible]))
        const reading = startManualReading(clipAdapter, { text: 'Hello.' }, CONTEXT)
        await flush()
        expect(reading.audible).toBe(false)
        await decode()
        expect(seen).toEqual([['preparing', false], ['playing', true]])
        context().to('suspended')
        expect(reading.audible).toBe(false)
        context().to('running')
        expect(reading.audible).toBe(true)
        // The mark follows the listeners, so a later context change has to reach them as well.
        expect(seen.slice(2)).toEqual([['playing', false], ['playing', true]])
        await endNode(0)
        await flush()
        expect(reading.end).toEqual({ kind: 'done' })
        expect(reading.audible).toBe(false)
    })

    it('the manual reader: a suspended context is not audible until it runs, and Stop ends it', async () => {
        audio.initial = 'suspended'
        const reading = startManualReading(clipAdapter, { text: 'Hello.' }, CONTEXT)
        await flush()
        await decode()
        expect(reading.phase).toBe('playing')
        expect(reading.audible).toBe(false)
        context().to('running')
        expect(reading.audible).toBe(true)
        stopManualReading(reading)
        expect(reading.audible).toBe(false)
    })
})
