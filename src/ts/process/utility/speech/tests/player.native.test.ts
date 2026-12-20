// @vitest-environment node

/**
 * The speech player driver, `../player`, with the REAL native adapter over an injected speech host.
 * Invariants pinned here: native playback is strictly serial (the next item starts only after the
 * current one settles, Skip speaks the next item once, a late handle is stopped and never played, a
 * Pause during a start holds the handle and Resume plays it with no new start); no audio context is
 * constructed; an utterance stopped from outside on a live item is a recoverable `failed`/`stopped`
 * with no token, while a global stop is `stopped`, never `failed`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetSpeechPlayerForTest, startSpeechSession } from '../player'
import { createNativeSpeechAdapter, type NativeHost, type NativeUtterance } from '../adapters/nativeSpeech'
import { cancelTTSPlayback } from '../../../ttsPlayback'
import { inFlightKinds, resetInFlightForTest } from '../../../inFlightWork'
import type { NativeSpeechHandle, SpeechAdapter, SpeechRequest } from '../types'

class FakeUtterance implements NativeUtterance {
    voice = null
    lang = ''
    rate = 1
    pitch = 1
    onend: (() => void) | null = null
    onerror: ((event: { error?: string }) => void) | null = null
    constructor(public text: string) {}
}

class CountingAudioContext {
    static constructed = 0
    constructor() {
        CountingAudioContext.constructed += 1
    }
}

function makeHost() {
    const spoken: FakeUtterance[] = []
    const cancel = vi.fn()
    const host: NativeHost = {
        Utterance: FakeUtterance,
        synth: { getVoices: () => [], speak: (utterance) => { spoken.push(utterance as FakeUtterance) }, cancel },
    }
    return { host, spoken, cancel }
}

/** The real adapter, observed: every `start` call and every handle it returns, optionally held back by a gate. */
function observed(host: NativeHost) {
    const real = createNativeSpeechAdapter({ voiceId: null }, { host: () => host })
    const starts: string[] = []
    const handles: NativeSpeechHandle[] = []
    const control: { gate: Promise<void> | null } = { gate: null }
    const adapter: SpeechAdapter = {
        capabilities: () => real.capabilities(),
        async start(request, signal) {
            starts.push(request.text)
            const result = await real.start(request, signal)
            if (control.gate) await control.gate
            if (result.ok && result.output.kind === 'native') {
                const handle = result.output.handle
                vi.spyOn(handle, 'stop')
                handles.push(handle)
            }
            return result
        },
    }
    return { real, adapter, starts, handles, control }
}

const requests = (count: number): SpeechRequest[] => Array.from({ length: count }, (_, index) => ({ text: `item ${index}` }))

async function flush(): Promise<void> {
    for (let turn = 0; turn < 30; turn += 1) await Promise.resolve()
}

beforeEach(() => {
    CountingAudioContext.constructed = 0
    vi.stubGlobal('AudioContext', CountingAudioContext)
})

afterEach(() => {
    resetSpeechPlayerForTest()
    cancelTTSPlayback()
    resetInFlightForTest()
    vi.unstubAllGlobals()
})

describe('native is strictly serial (P12)', () => {
    it('starts item i+1 only after item i settles, and constructs no audio context (P12a, P2b)', async () => {
        const { host, spoken } = makeHost()
        const { adapter, starts } = observed(host)
        const session = startSpeechSession(adapter, requests(3))
        await flush()
        expect(starts).toEqual(['item 0'])
        expect(spoken.map((utterance) => utterance.text)).toEqual(['item 0'])
        expect(session.snapshot()).toMatchObject({ state: 'running', index: 0 })

        spoken[0].onend?.()
        await flush()
        expect(starts).toEqual(['item 0', 'item 1'])
        expect(spoken.map((utterance) => utterance.text)).toEqual(['item 0', 'item 1'])
        spoken[1].onend?.()
        await flush()
        spoken[2].onend?.()
        await flush()
        expect(session.snapshot()).toMatchObject({ state: 'done', index: 3 })
        expect(inFlightKinds()).not.toContain('tts')
        expect(CountingAudioContext.constructed).toBe(0)
    })

    it('Skip speaks the next item once, and the skipped utterance ending late changes nothing (P12b)', async () => {
        const { host, spoken, cancel } = makeHost()
        const { adapter, starts, handles } = observed(host)
        const session = startSpeechSession(adapter, requests(3))
        await flush()
        expect(session.skip()).toBe(true)
        expect(handles[0].stop).toHaveBeenCalled()
        expect(cancel).toHaveBeenCalled()
        await flush()
        expect(starts).toEqual(['item 0', 'item 1'])
        expect(spoken.map((utterance) => utterance.text)).toEqual(['item 0', 'item 1'])
        spoken[0].onend?.()
        await flush()
        expect(starts).toEqual(['item 0', 'item 1'])
        expect(session.snapshot()).toMatchObject({ state: 'running', index: 1 })
    })

    it('stops a handle that arrives after Stop and never plays it (P12c, P7)', async () => {
        const { host, spoken } = makeHost()
        const { adapter, handles, control } = observed(host)
        let release: () => void = () => {}
        control.gate = new Promise<void>((resolve) => { release = resolve })
        const session = startSpeechSession(adapter, requests(2))
        await flush()
        session.stop()
        release()
        await flush()
        expect(handles).toHaveLength(1)
        expect(handles[0].stop).toHaveBeenCalled()
        expect(spoken).toHaveLength(0)
        expect(inFlightKinds()).not.toContain('tts')
    })

    it('holds a handle loaded during a Pause, and Resume plays it with no new start (P12d, N7)', async () => {
        const { host, spoken } = makeHost()
        const { adapter, starts, control } = observed(host)
        let release: () => void = () => {}
        control.gate = new Promise<void>((resolve) => { release = resolve })
        const session = startSpeechSession(adapter, requests(2))
        await flush()
        session.pause()
        release()
        await flush()
        expect(session.snapshot()).toMatchObject({ state: 'paused', index: 0 })
        expect(spoken).toHaveLength(0)
        expect(inFlightKinds()).not.toContain('tts')

        expect(session.resume()).toEqual({ ok: true })
        await flush()
        expect(spoken.map((utterance) => utterance.text)).toEqual(['item 0'])
        expect(starts).toEqual(['item 0'])
    })
})

describe('an utterance stopped from outside (P12e, A15)', () => {
    async function speakingFirst() {
        const made = makeHost()
        const watched = observed(made.host)
        const session = startSpeechSession(watched.adapter, requests(3))
        await flush()
        expect(made.spoken).toHaveLength(1)
        return { ...made, ...watched, session }
    }

    it('(i) another handle of the same adapter supersedes it: failed/stopped at that item, no token, recoverable', async () => {
        const { session, real, spoken, starts } = await speakingFirst()
        const outside = await real.start({ text: 'outside' }, new AbortController().signal)
        if (!outside.ok || outside.output.kind !== 'native') throw new Error('expected a handle')
        const playing = outside.output.handle.play()
        await flush()
        expect(session.snapshot()).toMatchObject({ state: 'failed', index: 0, failure: { kind: 'stopped' } })
        outside.output.handle.stop()
        await playing
        await flush()
        expect(inFlightKinds()).not.toContain('tts')
        let idle = false
        void session.idle().then(() => { idle = true })
        await flush()
        expect(idle).toBe(false)

        expect(session.retry()).toEqual({ ok: true })
        await flush()
        expect(starts).toEqual(['item 0', 'item 0'])
        expect(spoken.filter((utterance) => utterance.text === 'item 0')).toHaveLength(2)
    })

    it('(ii) the engine reports interrupted: failed/stopped, and Skip recovers to paused at the next item', async () => {
        const { session, spoken, starts } = await speakingFirst()
        spoken[0].onerror?.({ error: 'interrupted' })
        await flush()
        expect(session.snapshot()).toMatchObject({ state: 'failed', index: 0, failure: { kind: 'stopped' } })
        expect(inFlightKinds()).not.toContain('tts')

        expect(session.skip()).toBe(true)
        await flush()
        expect(session.snapshot()).toMatchObject({ state: 'paused', index: 1 })
        expect(starts).toEqual(['item 0'])
        expect(session.resume()).toEqual({ ok: true })
        await flush()
        expect(starts).toEqual(['item 0', 'item 1'])
    })

    it('(ii) Retry after interrupted starts that item exactly once', async () => {
        const { session, spoken, starts } = await speakingFirst()
        spoken[0].onerror?.({ error: 'canceled' })
        await flush()
        expect(session.retry()).toEqual({ ok: true })
        await flush()
        expect(starts).toEqual(['item 0', 'item 0'])
    })

    it('(iii) a global stop gives stopped, never failed', async () => {
        const { session } = await speakingFirst()
        cancelTTSPlayback()
        await flush()
        expect(session.snapshot()).toMatchObject({ state: 'stopped', stopReason: 'stopped' })
        expect(session.snapshot().failure).toBeUndefined()
        expect(inFlightKinds()).not.toContain('tts')
    })

    it('reports a synthesis error as failed at that item and keeps nothing running', async () => {
        const { session, spoken } = await speakingFirst()
        spoken[0].onerror?.({ error: 'synthesis-failed' })
        await flush()
        expect(session.snapshot()).toMatchObject({ state: 'failed', index: 0, failure: { kind: 'synthesis-error' } })
        expect(inFlightKinds()).not.toContain('tts')
    })
})
