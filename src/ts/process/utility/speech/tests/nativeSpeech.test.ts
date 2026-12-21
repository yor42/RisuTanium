// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

/** Counts every in-flight token begun and ended, so a test can name how many are live. */
const tokens = vi.hoisted(() => ({ begun: 0, live: new Set<number>() }))
vi.mock('../../../inFlightWork', async () => {
    const actual = await vi.importActual<typeof import('../../../inFlightWork')>('../../../inFlightWork')
    return {
        ...actual,
        beginInFlight: (...args: Parameters<typeof actual.beginInFlight>) => {
            const id = tokens.begun++
            tokens.live.add(id)
            const end = actual.beginInFlight(...args)
            return (outcome?: Parameters<typeof end>[0]) => {
                tokens.live.delete(id)
                end(outcome)
            }
        },
    }
})

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createNativeSpeechAdapter, nativeFailureOf, type NativeHost, type NativeUtterance, type NativeVoice } from '../adapters/nativeSpeech'
import type { NativeSpeechHandle, SpeechAdapter } from '../types'
import { cancelTTSPlayback } from '../../../ttsPlayback'
import { inFlightKinds, resetInFlightForTest } from '../../../inFlightWork'

class FakeUtterance implements NativeUtterance {
    voice: NativeVoice | null = null
    lang = ''
    rate = 1
    pitch = 1
    onend: (() => void) | null = null
    onerror: ((event: { error?: string }) => void) | null = null
    constructor(public text: string) {}
}

interface FakeHost extends NativeHost {
    spoken: FakeUtterance[]
    cancel: Mock<() => void>
    voices: NativeVoice[]
    listeners: (() => void)[]
}

/** An engine whose `cancel` fires no event at all, like one that is silent about being cancelled. */
function fakeHost(voices: NativeVoice[] = [{ name: 'Voice A', voiceURI: 'uri-a', lang: 'en-US' }]): FakeHost {
    const host: FakeHost = {
        spoken: [],
        voices,
        listeners: [],
        cancel: vi.fn(),
        Utterance: FakeUtterance,
        synth: {
            getVoices: () => host.voices,
            speak: (utterance) => { host.spoken.push(utterance as FakeUtterance) },
            cancel: () => host.cancel(),
            addEventListener: (_type, listener) => { host.listeners.push(listener) },
            removeEventListener: (_type, listener) => { host.listeners = host.listeners.filter((entry) => entry !== listener) },
        },
    }
    return host
}

const live = () => new AbortController().signal

async function handleOf(adapter: SpeechAdapter, text = 'Hello.', signal: AbortSignal = live()): Promise<NativeSpeechHandle> {
    const result = await adapter.start({ text }, signal)
    if (!result.ok || result.output.kind !== 'native') throw new Error('expected a native handle')
    return result.output.handle
}

function fakeFetchAndAudio() {
    const fetchSpy = vi.fn()
    const audioSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    vi.stubGlobal('AudioContext', audioSpy)
    return { fetchSpy, audioSpy }
}

async function settledState<T>(promise: Promise<T>): Promise<'pending' | 'settled'> {
    return Promise.race([promise.then(() => 'settled' as const), new Promise<'pending'>((resolve) => setTimeout(() => resolve('pending'), 20))])
}

beforeEach(() => {
    tokens.begun = 0
    tokens.live.clear()
})

afterEach(() => {
    vi.unstubAllGlobals()
    cancelTTSPlayback()
    resetInFlightForTest()
})

describe('availability and capabilities', () => {
    it('reports unavailable and never throws when there is no speech engine', async () => {
        const adapter = createNativeSpeechAdapter({ voiceId: null }, { host: () => null })
        expect(adapter.capabilities().availability).toBe('unavailable')
        const result = await adapter.start({ text: 'Hi.' }, live())
        expect(!result.ok && result.failure.kind).toBe('unavailable')
        expect(await adapter.listVoices!(live())).toEqual([])
    })

    it('treats a host lookup that throws as no engine', async () => {
        const adapter = createNativeSpeechAdapter({ voiceId: null }, { host: () => { throw new Error('no window') } })
        expect(adapter.capabilities().availability).toBe('unavailable')
        expect((await adapter.start({ text: 'Hi.' }, live())).ok).toBe(false)
    })

    it('is unavailable by default in a context with no speech globals', async () => {
        const adapter = createNativeSpeechAdapter({ voiceId: null })
        expect(adapter.capabilities().availability).toBe('unavailable')
        expect((await adapter.start({ text: 'Hi.' }, live())).ok).toBe(false)
    })

    it('never claims where the speech is produced and names its features', () => {
        const caps = createNativeSpeechAdapter({ voiceId: null }, { host: () => fakeHost() }).capabilities()
        expect(caps.locality).toBe('unknown')
        expect(caps.output).toBe('native')
        expect(caps.availability).toBe('available')
        expect([...caps.features].sort()).toEqual(['locale', 'pitch', 'rate'])
    })

    it('lists voices, waiting a bounded time for the engine to load them', async () => {
        const host = fakeHost([])
        const adapter = createNativeSpeechAdapter({ voiceId: null }, { host: () => host })
        const pending = adapter.listVoices!(live())
        await Promise.resolve()
        host.voices = [{ name: 'Late', voiceURI: 'uri-late', lang: 'ko-KR' }]
        host.listeners.forEach((listener) => listener())
        expect(await pending).toEqual([{ id: 'uri-late', label: 'Late', lang: 'ko-KR' }])
        expect(host.listeners).toHaveLength(0)
    })
})

describe('start prepares and play speaks', () => {
    it('does not speak, take a token or touch fetch or audio on start', async () => {
        const { fetchSpy, audioSpy } = fakeFetchAndAudio()
        const host = fakeHost()
        await handleOf(createNativeSpeechAdapter({ voiceId: null }, { host: () => host }))
        expect(host.spoken).toHaveLength(0)
        expect(tokens.begun).toBe(0)
        expect(fetchSpy).not.toHaveBeenCalled()
        expect(audioSpy).not.toHaveBeenCalled()
    })

    it('speaks once on play, applies the options and voice, and settles ok on the end event', async () => {
        const { fetchSpy, audioSpy } = fakeFetchAndAudio()
        const host = fakeHost()
        const adapter = createNativeSpeechAdapter({ voiceId: 'uri-a' }, { host: () => host })
        const start = await adapter.start({ text: 'Hello.', options: { rate: 1.5, pitch: 0.8, locale: 'ko-KR' } }, live())
        if (!start.ok || start.output.kind !== 'native') throw new Error('expected a handle')
        const playing = start.output.handle.play()
        expect(host.spoken).toHaveLength(1)
        expect(host.spoken[0]).toMatchObject({ text: 'Hello.', rate: 1.5, pitch: 0.8, lang: 'ko-KR' })
        expect(host.spoken[0].voice).toMatchObject({ name: 'Voice A' })
        expect(inFlightKinds()).toContain('tts')
        host.spoken[0].onend?.()
        expect(await playing).toEqual({ ok: true })
        expect(inFlightKinds()).not.toContain('tts')
        expect(fetchSpy).not.toHaveBeenCalled()
        expect(audioSpy).not.toHaveBeenCalled()
    })

    it('makes play idempotent: one speak and one token however often it is called', async () => {
        const host = fakeHost()
        const handle = await handleOf(createNativeSpeechAdapter({ voiceId: null }, { host: () => host }))
        const first = handle.play()
        const second = handle.play()
        expect(second).toBe(first)
        expect(host.spoken).toHaveLength(1)
        expect(tokens.begun).toBe(1)
        host.spoken[0].onend?.()
        await first
        expect(handle.play()).toBe(first)
        expect(host.spoken).toHaveLength(1)
        expect(tokens.begun).toBe(1)
    })

    it('reports a missing selected voice instead of falling back to the default', async () => {
        const host = fakeHost()
        const result = await createNativeSpeechAdapter({ voiceId: 'uri-gone' }, { host: () => host }).start({ text: 'Hi.' }, live())
        expect(!result.ok && result.failure.kind).toBe('voice-unavailable')
        expect(host.spoken).toHaveLength(0)
    })

    it('does not fail when the caller passes no signal', async () => {
        const host = fakeHost()
        const adapter = createNativeSpeechAdapter({ voiceId: null }, { host: () => host })
        const result = await adapter.start({ text: 'Hi.' }, undefined as unknown as AbortSignal)
        expect(result.ok).toBe(true)
    })

    it('refuses empty text and an already aborted signal without a handle', async () => {
        const adapter = createNativeSpeechAdapter({ voiceId: null }, { host: () => fakeHost() })
        expect((await adapter.start({ text: ' ' }, live()))).toMatchObject({ ok: false, failure: { kind: 'invalid-input' } })
        const controller = new AbortController()
        controller.abort()
        expect((await adapter.start({ text: 'Hi.' }, controller.signal))).toMatchObject({ ok: false, failure: { kind: 'aborted' } })
    })

    it('maps engine error codes: interrupted and canceled are stopped, others are synthesis errors', async () => {
        const host = fakeHost()
        const adapter = createNativeSpeechAdapter({ voiceId: null }, { host: () => host })
        const codes: [string, string][] = [['interrupted', 'stopped'], ['canceled', 'stopped'], ['synthesis-failed', 'synthesis-error'], ['audio-busy', 'synthesis-error']]
        for (const [code, kind] of codes) {
            const handle = await handleOf(adapter)
            const playing = handle.play()
            host.spoken[host.spoken.length - 1].onerror?.({ error: code })
            const result = await playing
            expect(!result.ok && result.failure.kind).toBe(kind)
            expect(inFlightKinds()).not.toContain('tts')
        }
    })

    it('maps a speak that throws to a synthesis error and releases the token', async () => {
        const host = fakeHost()
        host.synth.speak = () => { throw new Error('engine down') }
        const handle = await handleOf(createNativeSpeechAdapter({ voiceId: null }, { host: () => host }))
        const result = await handle.play()
        expect(!result.ok && result.failure.kind).toBe('synthesis-error')
        expect(inFlightKinds()).not.toContain('tts')
    })

    it('releases a speech that never reports an end through a watchdog', async () => {
        vi.useFakeTimers()
        try {
            const host = fakeHost()
            const handle = await handleOf(createNativeSpeechAdapter({ voiceId: null }, { host: () => host }), 'Hi.')
            const playing = handle.play()
            await vi.advanceTimersByTimeAsync(60_000 + 100 * 3 + 1)
            const result = await playing
            expect(!result.ok && result.failure.kind).toBe('timeout')
            expect(host.cancel).toHaveBeenCalledTimes(1)
            expect(inFlightKinds()).not.toContain('tts')
        } finally {
            vi.useRealTimers()
        }
    })
})

describe('ownership', () => {
    it('settles the previous owner as stopped when another handle takes the slot, and cancels the engine once', async () => {
        const host = fakeHost()
        const adapter = createNativeSpeechAdapter({ voiceId: null }, { host: () => host })
        const first = await handleOf(adapter, 'First.')
        const second = await handleOf(adapter, 'Second.')
        const firstPlaying = first.play()
        const secondPlaying = second.play()
        const firstResult = await firstPlaying
        expect(!firstResult.ok && firstResult.failure.kind).toBe('stopped')
        expect(host.cancel).toHaveBeenCalledTimes(1)
        expect(host.spoken.map((u) => u.text)).toEqual(['First.', 'Second.'])
        expect(tokens.live.size).toBe(1)
        host.spoken[1].onend?.()
        expect(await secondPlaying).toEqual({ ok: true })
        expect(tokens.live.size).toBe(0)
    })

    it('ignores a stale end event of a settled handle: it never clears the owner or releases the newer token', async () => {
        const host = fakeHost()
        const adapter = createNativeSpeechAdapter({ voiceId: null }, { host: () => host })
        const a = await handleOf(adapter, 'A.')
        const b = await handleOf(adapter, 'B.')
        const aPlaying = a.play()
        host.spoken[0].onend?.()
        await aPlaying
        const bPlaying = b.play()
        expect(tokens.live.size).toBe(1)
        host.spoken[0].onend?.()
        host.spoken[0].onerror?.({ error: 'interrupted' })
        expect(tokens.live.size).toBe(1)
        expect(await settledState(bPlaying)).toBe('pending')
        // B is still the owner: stopping it cancels the engine
        host.cancel.mockClear()
        b.stop()
        expect(host.cancel).toHaveBeenCalledTimes(1)
        const result = await bPlaying
        expect(!result.ok && result.failure.kind).toBe('stopped')
    })

    it('ignores the late events of a replaced handle and keeps the replacement playing', async () => {
        const host = fakeHost()
        const adapter = createNativeSpeechAdapter({ voiceId: null }, { host: () => host })
        const a = await handleOf(adapter, 'A.')
        const b = await handleOf(adapter, 'B.')
        void a.play()
        const bPlaying = b.play()
        host.spoken[0].onerror?.({ error: 'interrupted' })
        host.spoken[0].onend?.()
        expect(tokens.live.size).toBe(1)
        expect(await settledState(bPlaying)).toBe('pending')
        host.spoken[1].onend?.()
        expect(await bPlaying).toEqual({ ok: true })
    })

    it('does not cancel the engine when stopping a handle that is not the owner', async () => {
        const host = fakeHost()
        const adapter = createNativeSpeechAdapter({ voiceId: null }, { host: () => host })
        const owner = await handleOf(adapter, 'Owner.')
        const idle = await handleOf(adapter, 'Idle.')
        const ownerPlaying = owner.play()
        idle.stop()
        expect(host.cancel).not.toHaveBeenCalled()
        expect(await settledState(ownerPlaying)).toBe('pending')
        const idleResult = await idle.play()
        expect(!idleResult.ok && idleResult.failure.kind).toBe('stopped')
        expect(host.spoken).toHaveLength(1)
        owner.stop()
        expect(host.cancel).toHaveBeenCalledTimes(1)
    })
})

describe('stop and abort', () => {
    it('settles stopped without speaking when the playback era was stopped between start and play', async () => {
        const host = fakeHost()
        const handle = await handleOf(createNativeSpeechAdapter({ voiceId: null }, { host: () => host }))
        cancelTTSPlayback()
        const result = await handle.play()
        expect(!result.ok && result.failure.kind).toBe('stopped')
        expect(host.spoken).toHaveLength(0)
        expect(tokens.begun).toBe(0)
    })

    it('reports a caller abort as aborted, before and during play', async () => {
        const host = fakeHost()
        const adapter = createNativeSpeechAdapter({ voiceId: null }, { host: () => host })
        const before = new AbortController()
        const early = await handleOf(adapter, 'Hi.', before.signal)
        before.abort()
        const earlyResult = await early.play()
        expect(!earlyResult.ok && earlyResult.failure.kind).toBe('aborted')
        const during = new AbortController()
        const late = await handleOf(adapter, 'Hi.', during.signal)
        const playing = late.play()
        during.abort()
        const lateResult = await playing
        expect(!lateResult.ok && lateResult.failure.kind).toBe('aborted')
        expect(host.cancel).toHaveBeenCalledTimes(1)
        expect(inFlightKinds()).not.toContain('tts')
    })

    it('silences a playing handle through the start-time era alone, even when the engine reports nothing', async () => {
        const host = fakeHost()
        const handle = await handleOf(createNativeSpeechAdapter({ voiceId: null }, { host: () => host }))
        const playing = handle.play()
        expect(tokens.live.size).toBe(1)
        cancelTTSPlayback()
        const result = await playing
        expect(!result.ok && result.failure.kind).toBe('stopped')
        expect(tokens.live.size).toBe(0)
        expect(host.cancel).toHaveBeenCalledTimes(1)
    })

    it('does not touch a handle created after the Stop', async () => {
        const host = fakeHost()
        const adapter = createNativeSpeechAdapter({ voiceId: null }, { host: () => host })
        cancelTTSPlayback()
        const handle = await handleOf(adapter)
        const playing = handle.play()
        expect(host.spoken).toHaveLength(1)
        host.spoken[0].onend?.()
        expect(await playing).toEqual({ ok: true })
    })
})

describe('device engines behind the bridge: failure kinds, readiness and voices', () => {
    const fixture = JSON.parse(readFileSync(resolve(__dirname, '../../../../../../src-tauri/gen/android/app/src/test/resources/tts-host-messages.json'), 'utf8')) as {
        codes: { error: string[], stop: string[] }
    }

    it('T2: a host error of language-unavailable ends the play with that kind, and voice-unavailable and hidden keep their own', async () => {
        const host = fakeHost()
        const adapter = createNativeSpeechAdapter({ voiceId: null }, { host: () => host })
        for (const kind of ['language-unavailable', 'voice-unavailable', 'hidden']) {
            const playing = (await handleOf(adapter)).play()
            host.spoken[host.spoken.length - 1].onerror?.({ error: kind })
            const result = await playing
            expect(!result.ok && result.failure.kind).toBe(kind)
        }
    })

    it('T19: one table maps every native error code, every stop code and the Web Speech codes', () => {
        const expected: Record<string, string> = {
            'language-unavailable': 'language-unavailable', 'voice-unavailable': 'voice-unavailable', 'hidden': 'hidden',
            'not-ready': 'engine-unavailable', 'service': 'engine-unavailable',
            'focus-denied': 'synthesis-error', 'synthesis': 'synthesis-error', 'output': 'synthesis-error',
            'network': 'synthesis-error', 'invalid': 'synthesis-error',
        }
        expect(Object.keys(expected).sort()).toEqual([...fixture.codes.error].sort())
        for (const code of fixture.codes.error) expect(nativeFailureOf(code).kind).toBe(expected[code])
        for (const code of fixture.codes.stop) expect(nativeFailureOf(code).kind).toBe(code === 'hidden' ? 'hidden' : 'stopped')
        for (const code of ['interrupted', 'canceled']) expect(nativeFailureOf(code).kind).toBe('stopped')
        for (const code of ['synthesis-failed', 'audio-busy', 'not-allowed']) expect(nativeFailureOf(code).kind).toBe('synthesis-error')
        expect(nativeFailureOf(undefined).kind).toBe('synthesis-error')
    })

    it('T16: an engine that is not ready ends start as engine-unavailable and nothing is spoken', async () => {
        const host = { ...fakeHost(), ready: vi.fn(async () => 'no-engine' as const) }
        const adapter = createNativeSpeechAdapter({ voiceId: null }, { host: () => host })
        const result = await adapter.start({ text: 'Hi.' }, live())
        expect(!result.ok && result.failure.kind).toBe('engine-unavailable')
        expect(host.ready).toHaveBeenCalledTimes(1)
        expect(host.spoken).toHaveLength(0)
        expect(await adapter.listVoices!(live())).toEqual([])
    })

    it('MC-14439: a hidden page ends start as hidden before the engine is asked, so a broken engine shows no notice', async () => {
        const host = { ...fakeHost(), ready: vi.fn(async () => 'no-engine' as const), hidden: () => true }
        const adapter = createNativeSpeechAdapter({ voiceId: null }, { host: () => host })
        const result = await adapter.start({ text: 'Hi.' }, live())
        expect(!result.ok && result.failure.kind).toBe('hidden')
        expect(host.ready).not.toHaveBeenCalled()
        expect(host.spoken).toHaveLength(0)
        const visible = { ...host, hidden: () => false }
        const shown = await createNativeSpeechAdapter({ voiceId: null }, { host: () => visible }).start({ text: 'Hi.' }, live())
        expect(!shown.ok && shown.failure.kind).toBe('engine-unavailable')
    })

    it('start waits for the engine, hands it the caller signal, and speaks once it is ready; an abort during the wait ends aborted', async () => {
        let release: (state: 'ready' | 'no-engine') => void = () => {}
        const seen: AbortSignal[] = []
        const host = {
            ...fakeHost(),
            ready: (signal: AbortSignal) => {
                seen.push(signal)
                return new Promise<'ready' | 'no-engine'>((resolve) => { release = resolve })
            },
        }
        const adapter = createNativeSpeechAdapter({ voiceId: null }, { host: () => host })
        const controller = new AbortController()
        const starting = adapter.start({ text: 'Hi.' }, controller.signal)
        expect(seen[0]).toBe(controller.signal)
        controller.abort()
        release('ready')
        expect(await starting).toMatchObject({ ok: false, failure: { kind: 'aborted' } })
        const second = adapter.start({ text: 'Hi.' }, live())
        release('ready')
        expect((await second).ok).toBe(true)
    })

    it('T6: the device voice list keeps installed, non-network voices only; a stored voice that is not usable is treated as missing', async () => {
        const host = fakeHost([
            { name: 'Local', voiceURI: 'local', lang: 'en-US', installed: true, network: false },
            { name: 'Absent', voiceURI: 'absent', lang: 'en-US', installed: false, network: false },
            { name: 'Cloud', voiceURI: 'cloud', lang: 'en-US', installed: true, network: true },
            { name: 'Plain', voiceURI: 'plain', lang: 'ko-KR' },
        ])
        const adapter = createNativeSpeechAdapter({ voiceId: null }, { host: () => host })
        expect((await adapter.listVoices!(live())).map((voice) => voice.id)).toEqual(['local', 'plain'])
        for (const id of ['absent', 'cloud']) {
            const result = await createNativeSpeechAdapter({ voiceId: id }, { host: () => host }).start({ text: 'Hi.' }, live())
            expect(!result.ok && result.failure.kind).toBe('voice-unavailable')
        }
        expect((await createNativeSpeechAdapter({ voiceId: 'local' }, { host: () => host }).start({ text: 'Hi.' }, live())).ok).toBe(true)
    })

    it('capabilities report the host availability when the host knows it', () => {
        const states = ['unknown', 'unavailable', 'available'] as const
        for (const state of states) {
            const host = { ...fakeHost(), availability: () => state }
            expect(createNativeSpeechAdapter({ voiceId: null }, { host: () => host }).capabilities().availability).toBe(state)
        }
    })
})
