// @vitest-environment happy-dom

/**
 * The device speech adapter and the speech player over the REAL page shim of the Android bridge and a fake host channel: the
 * chain from `play()` through `tts.speak` and the host's events to the player's snapshot. The host side is the frozen fixture's
 * protocol; a passing test says nothing about the native engine.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHostChannelFake, type HostChannelFake } from '../../../../android/hostChannelFake'

type AdapterModule = typeof import('../adapters/nativeSpeech')
type PlayerModule = typeof import('../player')
type BridgeModule = typeof import('../../../../android/hostBridge')

let fake: HostChannelFake
let adapters: AdapterModule
let player: PlayerModule
let nonce: () => string
let visibility: 'visible' | 'hidden' = 'visible'
const watchers: Array<() => void> = []

const live = () => new AbortController().signal
const flush = async (): Promise<void> => { for (let turn = 0; turn < 30; turn += 1) await Promise.resolve() }

async function load(): Promise<void> {
    vi.resetModules()
    adapters = await import('../adapters/nativeSpeech')
    player = await import('../player')
    const hostBridge: BridgeModule = await import('../../../../android/hostBridge')
    nonce = hostBridge.hostPageNonce
}

function tts(method: string): Array<{ method: string, id?: number, args: unknown[] }> {
    return fake.posted().filter((message) => message.bridge === 'tts' && message.method === method) as Array<{ method: string, id?: number, args: unknown[] }>
}

function answerInit(ok: boolean): void {
    const requests = tts('init')
    const id = requests[requests.length - 1].id
    fake.deliver(JSON.stringify(ok
        ? { id, method: 'tts.init', ok: true, voices: [{ name: 'en-us-x-sfg-local', lang: 'en-US', installed: true, network: false }], defaultVoice: 'en-us-x-sfg-local' }
        : { id, method: 'tts.init', ok: false, code: 'engine-missing' }))
}

const event = (n: number, type: string, code?: string): string => JSON.stringify({ event: 'tts', id: `${nonce()}-${n}`, type, ...(code ? { code } : {}) })

function setVisibility(state: 'visible' | 'hidden'): void {
    visibility = state
    document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(async () => {
    visibility = 'visible'
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
    // Each fresh module graph adds its own visibility listener; the previous graphs' listeners must not answer this test's events.
    const add = document.addEventListener.bind(document)
    vi.spyOn(document, 'addEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
        if (type === 'visibilitychange') watchers.push(() => document.removeEventListener(type, listener))
        add(type, listener, options)
    })
    vi.stubGlobal('speechSynthesis', undefined)
    vi.stubGlobal('SpeechSynthesisUtterance', undefined)
    fake = createHostChannelFake()
    window.__risuTaniumHost = fake.channel
    await load()
})

afterEach(() => {
    for (const stop of watchers.splice(0)) stop()
    vi.restoreAllMocks()
    player.resetSpeechPlayerForTest()
    delete window.__risuTaniumHost
    Reflect.deleteProperty(document, 'visibilityState')
    vi.unstubAllGlobals()
})

describe('the default host is the bridge', () => {
    it('T1: with no Web Speech and a channel, play posts tts.speak with the page nonce and ends ok on done', async () => {
        const adapter = adapters.createNativeSpeechAdapter({ voiceId: null })
        expect(adapter.capabilities().availability).toBe('unknown')
        const starting = adapter.start({ text: 'Hello.' }, live())
        await flush()
        answerInit(true)
        const started = await starting
        if (!started.ok || started.output.kind !== 'native') throw new Error('expected a native handle')
        expect(adapter.capabilities().availability).toBe('available')
        expect(tts('speak')).toHaveLength(0)
        const playing = started.output.handle.play()
        expect(tts('speak')).toHaveLength(1)
        expect(tts('speak')[0].args.slice(0, 3)).toEqual([nonce(), `${nonce()}-1`, 'Hello.'])
        fake.deliver(event(1, 'done'))
        expect(await playing).toEqual({ ok: true })
    })

    it('T11/M8: with a channel and Web Speech both present, the bridge speaks and Web Speech does not', async () => {
        const webSpeak = vi.fn()
        class WebUtterance { voice = null; lang = ''; rate = 1; pitch = 1; onend = null; onerror = null; constructor(public text: string) {} }
        vi.stubGlobal('speechSynthesis', { getVoices: () => [], speak: webSpeak, cancel: vi.fn() })
        vi.stubGlobal('SpeechSynthesisUtterance', WebUtterance)
        const adapter = adapters.createNativeSpeechAdapter({ voiceId: null })
        const starting = adapter.start({ text: 'Hello.' }, live())
        await flush()
        answerInit(true)
        const started = await starting
        if (!started.ok || started.output.kind !== 'native') throw new Error('expected a native handle')
        void started.output.handle.play()
        expect(tts('speak')).toHaveLength(1)
        expect(webSpeak).not.toHaveBeenCalled()
    })

    it('without a channel Web Speech is used as before', async () => {
        delete window.__risuTaniumHost
        const webSpeak = vi.fn()
        class WebUtterance { voice = null; lang = ''; rate = 1; pitch = 1; onend = null; onerror = null; constructor(public text: string) {} }
        vi.stubGlobal('speechSynthesis', { getVoices: () => [], speak: webSpeak, cancel: vi.fn() })
        vi.stubGlobal('SpeechSynthesisUtterance', WebUtterance)
        const adapter = adapters.createNativeSpeechAdapter({ voiceId: null })
        const started = await adapter.start({ text: 'Hello.' }, live())
        if (!started.ok || started.output.kind !== 'native') throw new Error('expected a native handle')
        void started.output.handle.play()
        expect(webSpeak).toHaveBeenCalledTimes(1)
        expect(fake.posted().filter((message) => message.bridge === 'tts' && message.method === 'speak')).toEqual([])
    })

    it('T17: an engine the host reports missing ends start as engine-unavailable and no tts.speak is ever posted', async () => {
        const adapter = adapters.createNativeSpeechAdapter({ voiceId: null })
        const starting = adapter.start({ text: 'Hello.' }, live())
        await flush()
        answerInit(false)
        const result = await starting
        expect(!result.ok && result.failure.kind).toBe('engine-unavailable')
        expect(adapter.capabilities().availability).toBe('unavailable')
        expect(tts('speak')).toHaveLength(0)
    })

    it('the voice list is the installed, non-network voices of the host', async () => {
        const adapter = adapters.createNativeSpeechAdapter({ voiceId: null })
        const listing = adapter.listVoices!(live())
        await flush()
        fake.deliver(JSON.stringify({
            id: tts('init')[0].id, method: 'tts.init', ok: true, defaultVoice: null,
            voices: [
                { name: 'a', lang: 'en-US', installed: true, network: false },
                { name: 'b', lang: 'en-US', installed: false, network: false },
                { name: 'c', lang: 'ko-KR', installed: true, network: true },
            ],
        }))
        expect(await listing).toEqual([{ id: 'a', label: 'a', lang: 'en-US' }])
    })
})

describe('hidden', () => {
    it('T18: a hidden stop from the host ends the session failed with kind hidden, and nothing more is posted', async () => {
        const adapter = adapters.createNativeSpeechAdapter({ voiceId: null })
        const session = player.startSpeechSession(adapter, [{ text: 'One.' }, { text: 'Two.' }])
        await flush()
        answerInit(true)
        await flush()
        expect(tts('speak')).toHaveLength(1)
        fake.deliver(event(1, 'stop', 'hidden'))
        await flush()
        expect(session.snapshot()).toMatchObject({ state: 'failed', index: 0, failure: { kind: 'hidden' } })
        expect(tts('speak')).toHaveLength(1)
    })

    it('MC-14439: with the engine failed and the page hidden, availability is not unavailable and start ends hidden with nothing posted', async () => {
        const adapter = adapters.createNativeSpeechAdapter({ voiceId: null })
        const first = adapter.start({ text: 'Hello.' }, live())
        await flush()
        answerInit(false)
        expect((await first).ok).toBe(false)
        expect(adapter.capabilities().availability).toBe('unavailable')
        setVisibility('hidden')
        expect(adapter.capabilities().availability).toBe('unknown')
        const hiddenStart = await adapter.start({ text: 'Hello.' }, live())
        expect(!hiddenStart.ok && hiddenStart.failure.kind).toBe('hidden')
        expect(tts('speak')).toHaveLength(0)
    })

    it('a page that went hidden while the engine was starting ends the start hidden, even when the engine then fails', async () => {
        const adapter = adapters.createNativeSpeechAdapter({ voiceId: null })
        const starting = adapter.start({ text: 'Hello.' }, live())
        await flush()
        setVisibility('hidden')
        answerInit(false)
        const result = await starting
        expect(!result.ok && result.failure.kind).toBe('hidden')
        expect(tts('speak')).toHaveLength(0)
    })

    it('T22/M33: a speak while the page is hidden posts nothing and fails hidden; a visible speak the host refuses as hidden is hidden too', async () => {
        const adapter = adapters.createNativeSpeechAdapter({ voiceId: null })
        const starting = adapter.start({ text: 'Hello.' }, live())
        await flush()
        answerInit(true)
        const started = await starting
        if (!started.ok || started.output.kind !== 'native') throw new Error('expected a native handle')
        setVisibility('hidden')
        const refused = await started.output.handle.play()
        expect(!refused.ok && refused.failure.kind).toBe('hidden')
        expect(tts('speak')).toHaveLength(0)

        setVisibility('visible')
        const second = await adapter.start({ text: 'Again.' }, live())
        if (!second.ok || second.output.kind !== 'native') throw new Error('expected a native handle')
        const playing = second.output.handle.play()
        expect(tts('speak')).toHaveLength(1)
        fake.deliver(event(1, 'error', 'hidden'))
        const result = await playing
        expect(!result.ok && result.failure.kind).toBe('hidden')
    })
})

describe('the bridge reports the start of an utterance (#2925)', () => {
    async function handle() {
        const adapter = adapters.createNativeSpeechAdapter({ voiceId: null })
        const starting = adapter.start({ text: 'Hello.' }, live())
        await flush()
        if (tts('init').length > 0 && adapter.capabilities().availability === 'unknown') answerInit(true)
        const started = await starting
        if (!started.ok || started.output.kind !== 'native') throw new Error('expected a native handle')
        return started.output.handle
    }

    it('calls onStart for the current id once; an id of a replaced utterance changes nothing', async () => {
        const first = vi.fn()
        const second = vi.fn()
        void (await handle()).play(first)
        void (await handle()).play(second)
        fake.deliver(event(1, 'start'))
        expect(first).not.toHaveBeenCalled()
        expect(second).not.toHaveBeenCalled()
        fake.deliver(event(2, 'start'))
        fake.deliver(event(2, 'start'))
        expect(second).toHaveBeenCalledTimes(1)
    })

    it('with no start event, onStart is never called', async () => {
        const onStart = vi.fn()
        const playing = (await handle()).play(onStart)
        fake.deliver(event(1, 'done'))
        expect(await playing).toEqual({ ok: true })
        expect(onStart).not.toHaveBeenCalled()
    })
})
