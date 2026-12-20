/**
 * The device speech adapter over the browser's Web Speech API: no URL, key, HTTP request or decoded
 * clip. `start()` only prepares an utterance and returns a handle; nothing is spoken until `play()`,
 * which the player calls when it grants the slot. One utterance is the owner at a time, and every
 * event is checked against the owner, so a late event of a replaced utterance changes nothing.
 *
 * The handle is tied to the playback era captured when `start()` began, so a Stop that came before
 * `play()` leaves it silent, and a Stop that comes during it silences it through that link alone,
 * whether or not the engine reports a cancel.
 *
 * Node-safe at load: the speech globals are read only when a method runs. A legacy `sayTTS`
 * utterance is not an owner and is not cancelled by a new handle.
 */
import { beginInFlight } from '../../../inFlightWork'
import { linkedAbort } from '../../../abortRace'
import { currentTTSSignal } from '../../../ttsPlayback'
import { failure } from '../clipPolicy'
import type {
    NativeSpeechHandle, SpeechAdapter, SpeechCapabilities, SpeechFailure, SpeechOptions, SpeechPlayResult,
    SpeechRequest, SpeechStartResult, VoiceChoice,
} from '../types'

export interface NativeVoice {
    name: string
    voiceURI?: string
    lang?: string
}

export interface NativeUtterance {
    text: string
    voice: NativeVoice | null
    lang: string
    rate: number
    pitch: number
    onend: (() => void) | null
    onerror: ((event: { error?: string }) => void) | null
}

export interface NativeSynth {
    getVoices(): NativeVoice[]
    speak(utterance: NativeUtterance): void
    cancel(): void
    addEventListener?(type: 'voiceschanged', listener: () => void): void
    removeEventListener?(type: 'voiceschanged', listener: () => void): void
}

export interface NativeHost {
    synth: NativeSynth
    Utterance: new (text: string) => NativeUtterance
}

export interface NativeSpeechSeams {
    /** Replaces the lazy lookup of the browser's speech globals. Null means there is no speech engine. */
    host?: () => NativeHost | null
}

export interface NativeSpeechConfig {
    /** The selected voice id, or null for the engine's default voice. */
    voiceId: string | null
}

// A speech that never reports an end is released after a time that grows with the text.
const UTTERANCE_BASE_MAX_AGE_MS = 60_000
const UTTERANCE_MAX_AGE_PER_CHAR_MS = 100
const VOICES_WAIT_MS = 2_000

interface Owner {
    /** Settles the owner as stopped because another handle took the slot. */
    supersede(): void
}

let activeOwner: Owner | null = null

function defaultHost(): NativeHost | null {
    const scope = globalThis as unknown as { speechSynthesis?: NativeSynth, SpeechSynthesisUtterance?: NativeHost['Utterance'] }
    if (typeof scope.speechSynthesis === 'undefined' || typeof scope.SpeechSynthesisUtterance === 'undefined') return null
    return { synth: scope.speechSynthesis, Utterance: scope.SpeechSynthesisUtterance }
}

function voiceIdOf(voice: NativeVoice): string {
    return voice.voiceURI ? voice.voiceURI : voice.name
}

export function createNativeSpeechAdapter(config: NativeSpeechConfig, seams: NativeSpeechSeams = {}): SpeechAdapter {
    const resolveHost = seams.host ?? defaultHost
    const voiceId = config.voiceId

    function lookupHost(): NativeHost | null {
        try {
            return resolveHost()
        } catch {
            return null
        }
    }

    return {
        capabilities(): SpeechCapabilities {
            return {
                output: 'native',
                voices: 'discoverable',
                locality: 'unknown',
                features: new Set(['rate', 'pitch', 'locale']),
                availability: lookupHost() ? 'available' : 'unavailable',
            }
        },

        async listVoices(signal: AbortSignal): Promise<VoiceChoice[]> {
            const host = lookupHost()
            if (!host) return []
            try {
                let voices = host.synth.getVoices()
                if (voices.length === 0 && host.synth.addEventListener && host.synth.removeEventListener && !signal.aborted) {
                    const { synth } = host
                    await new Promise<void>((resolve) => {
                        const finish = () => {
                            clearTimeout(timer)
                            synth.removeEventListener?.('voiceschanged', finish)
                            signal.removeEventListener('abort', finish)
                            resolve()
                        }
                        const timer = setTimeout(finish, VOICES_WAIT_MS)
                        synth.addEventListener?.('voiceschanged', finish)
                        signal.addEventListener('abort', finish, { once: true })
                    })
                    voices = host.synth.getVoices()
                }
                return voices.map((voice) => ({ id: voiceIdOf(voice), label: voice.name, ...(voice.lang ? { lang: voice.lang } : {}) }))
            } catch {
                return []
            }
        },

        async start(request: SpeechRequest, callerSignal: AbortSignal): Promise<SpeechStartResult> {
            try {
                const signal = callerSignal ?? new AbortController().signal
                const era = currentTTSSignal()
                const host = lookupHost()
                if (!host) return { ok: false, failure: failure('unavailable') }
                const text: unknown = request?.text
                if (typeof text !== 'string' || text.trim() === '') return { ok: false, failure: failure('invalid-input') }
                if (signal.aborted) return { ok: false, failure: failure('aborted') }
                if (era.aborted) return { ok: false, failure: failure('stopped') }
                let voice: NativeVoice | null = null
                if (voiceId !== null) {
                    voice = host.synth.getVoices().find((candidate) => voiceIdOf(candidate) === voiceId) ?? null
                    if (voice === null) return { ok: false, failure: failure('voice-unavailable') }
                }
                return { ok: true, output: { kind: 'native', handle: createHandle(host, text, voice, request.options, signal, era) } }
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error)
                return { ok: false, failure: failure('unavailable', { detail: message.slice(0, 200) }) }
            }
        },
    }
}

function createHandle(
    host: NativeHost,
    text: string,
    voice: NativeVoice | null,
    options: SpeechOptions | undefined,
    signal: AbortSignal,
    era: AbortSignal,
): NativeSpeechHandle {
    const linked = linkedAbort(signal, era)
    let settled = false
    let outcome: SpeechPlayResult | null = null
    let playing: Promise<SpeechPlayResult> | null = null
    let resolvePlay: (result: SpeechPlayResult) => void = () => {}
    let endToken: (() => void) | null = null
    let watchdog: ReturnType<typeof setTimeout> | null = null

    const owner: Owner = {
        supersede() {
            settle({ ok: false, failure: failure('stopped') })
        },
    }

    function abortFailure(): SpeechFailure {
        return signal.aborted ? failure('aborted') : failure('stopped')
    }

    function settle(result: SpeechPlayResult): void {
        if (settled) return
        settled = true
        outcome = result
        if (activeOwner === owner) activeOwner = null
        if (watchdog !== null) {
            clearTimeout(watchdog)
            watchdog = null
        }
        endToken?.()
        endToken = null
        linked.signal.removeEventListener('abort', onAbort)
        linked.dispose()
        resolvePlay(result)
    }

    function stop(): void {
        if (settled) return
        if (activeOwner === owner) {
            activeOwner = null
            try {
                host.synth.cancel()
            } catch {
                // an engine that cannot cancel still leaves the handle settled
            }
        }
        settle({ ok: false, failure: abortFailure() })
    }

    const onAbort = () => stop()
    linked.signal.addEventListener('abort', onAbort, { once: true })

    function play(): Promise<SpeechPlayResult> {
        if (playing) return playing
        playing = new Promise<SpeechPlayResult>((resolve) => {
            resolvePlay = resolve
        })
        if (settled) {
            // stopped between start() and play(): the answer is already known
            resolvePlay(outcome ?? { ok: false, failure: failure('stopped') })
            return playing
        }
        if (linked.signal.aborted) {
            settle({ ok: false, failure: abortFailure() })
            return playing
        }
        const previous = activeOwner
        if (previous !== null) {
            previous.supersede()
            try {
                host.synth.cancel()
            } catch {
                // the replaced utterance is already settled
            }
        }
        activeOwner = owner
        const maxAgeMs = UTTERANCE_BASE_MAX_AGE_MS + UTTERANCE_MAX_AGE_PER_CHAR_MS * text.length
        endToken = beginInFlight('tts', { maxAgeMs })
        watchdog = setTimeout(() => {
            watchdog = null
            if (activeOwner === owner) {
                activeOwner = null
                try {
                    host.synth.cancel()
                } catch {
                    // see stop
                }
            }
            settle({ ok: false, failure: failure('timeout') })
        }, maxAgeMs)
        try {
            const utterance = new host.Utterance(text)
            if (voice !== null) utterance.voice = voice
            if (options?.rate !== undefined) utterance.rate = options.rate
            if (options?.pitch !== undefined) utterance.pitch = options.pitch
            if (options?.locale !== undefined) utterance.lang = options.locale
            utterance.onend = () => {
                if (activeOwner !== owner) return
                settle({ ok: true })
            }
            utterance.onerror = (event) => {
                if (activeOwner !== owner) return
                const code = event?.error
                if (code === 'interrupted' || code === 'canceled') {
                    settle({ ok: false, failure: failure('stopped') })
                } else {
                    settle({ ok: false, failure: failure('synthesis-error', code ? { detail: String(code).slice(0, 200) } : {}) })
                }
            }
            host.synth.speak(utterance)
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            settle({ ok: false, failure: failure('synthesis-error', { detail: message.slice(0, 200) }) })
        }
        return playing
    }

    return { play, stop }
}
