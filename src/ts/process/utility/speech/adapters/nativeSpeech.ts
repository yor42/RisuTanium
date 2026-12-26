/**
 * The device speech adapter over the Android text-to-speech bridge when the host injected a channel,
 * else over the browser's Web Speech API: no URL, key, HTTP request or decoded clip. `start()` only prepares an utterance and returns a handle; nothing is spoken until `play()`,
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
import { androidTtsHost } from '../../../../android/ttsBridge'
import { failure } from '../clipPolicy'
import type {
    NativeSpeechHandle, SpeechAdapter, SpeechAvailability, SpeechCapabilities, SpeechFailure, SpeechFailureKind, SpeechOptions,
    SpeechPlayResult, SpeechRequest, SpeechStartResult, VoiceChoice,
} from '../types'

export interface NativeVoice {
    name: string
    voiceURI?: string
    lang?: string
    /** False for a voice the engine lists but has no data for. Absent where the engine does not say. */
    installed?: boolean
    /** True for a voice that needs a network connection. Absent where the engine does not say. */
    network?: boolean
    /** False for a browser voice that sends the text to the browser's online voice service. Absent where the engine does not say. */
    localService?: boolean
    /** True for the voice a browser marks as its default. */
    default?: boolean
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
    /** Resolves once the engine can speak, or 'no-engine' when it cannot (or the caller aborted). Absent where speech needs no preparation. */
    ready?(signal: AbortSignal): Promise<'ready' | 'no-engine'>
    /** What the host knows about speaking now; absent means available. */
    availability?(): SpeechAvailability
    /** True while nothing may speak because the page is hidden; absent means never. */
    hidden?(): boolean
}

export interface NativeSpeechSeams {
    /** Replaces the lazy lookup of the browser's speech globals. Null means there is no speech engine. */
    host?: () => NativeHost | null
}

export interface NativeSpeechConfig {
    /** The selected voice id, or null for the engine's default voice. */
    voiceId: string | null
    /**
     * What may speak in place of a selected voice this device lacks, on a Node page: the voice picked for this browser
     * (`voice: null` is the engine's default), or null when nothing was picked. Absent where a missing voice is only
     * unavailable.
     */
    substitute?: { voice: string | null } | null
    /**
     * Only a voice installed on this computer is listed or speaks, on a Node page: an online voice counts as missing, and
     * the default voice is set here, since the engine's own choice may be an online one.
     */
    installedOnly?: boolean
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
    const bridge = androidTtsHost()
    if (bridge) return bridge
    const scope = globalThis as unknown as { speechSynthesis?: NativeSynth, SpeechSynthesisUtterance?: NativeHost['Utterance'] }
    if (typeof scope.speechSynthesis === 'undefined' || typeof scope.SpeechSynthesisUtterance === 'undefined') return null
    return { synth: scope.speechSynthesis, Utterance: scope.SpeechSynthesisUtterance }
}

function voiceIdOf(voice: NativeVoice): string {
    return voice.voiceURI ? voice.voiceURI : voice.name
}

/** A voice that is offered and chosen: its data is on the device and it needs no network; with `installedOnly`, nor an online voice service. */
function usable(voice: NativeVoice, installedOnly: boolean): boolean {
    return voice.installed !== false && voice.network !== true && !(installedOnly && voice.localService === false)
}

function languageTagOf(tag: string | undefined): string {
    return (tag ?? '').toLowerCase().replace(/_/g, '-')
}

/**
 * The installed voice that stands for the default voice: the locale's, else one of its language, else the one the browser
 * marks as default, else the first. Null when no listed voice is installed.
 */
function installedDefault(voices: NativeVoice[], locale: string | undefined): NativeVoice | null {
    const installed = voices.filter((voice) => usable(voice, true))
    const wanted = languageTagOf(locale)
    if (wanted !== '') {
        const primary = wanted.split('-')[0]
        const match = installed.find((voice) => languageTagOf(voice.lang) === wanted)
            ?? installed.find((voice) => languageTagOf(voice.lang).split('-')[0] === primary)
        if (match) return match
    }
    return installed.find((voice) => voice.default === true) ?? installed[0] ?? null
}

/** Waits until the engine announces its voices, the signal aborts or the wait time runs out; true only for the last. */
function waitForVoices(synth: NativeSynth, signal: AbortSignal): Promise<boolean> {
    if (!synth.addEventListener || !synth.removeEventListener || signal.aborted) return Promise.resolve(false)
    return new Promise<boolean>((resolve) => {
        const settle = (ranOut: boolean) => {
            clearTimeout(timer)
            synth.removeEventListener?.('voiceschanged', announced)
            signal.removeEventListener('abort', announced)
            resolve(ranOut)
        }
        const announced = () => settle(false)
        const timer = setTimeout(() => settle(true), VOICES_WAIT_MS)
        synth.addEventListener?.('voiceschanged', announced)
        signal.addEventListener('abort', announced, { once: true })
    })
}

const NATIVE_FAILURE_KINDS = new Map<string, SpeechFailureKind>([
    ['interrupted', 'stopped'], ['canceled', 'stopped'],
    ['stopped', 'stopped'], ['superseded', 'stopped'], ['focus-lost', 'stopped'], ['page', 'stopped'],
    ['hidden', 'hidden'],
    ['language-unavailable', 'language-unavailable'], ['voice-unavailable', 'voice-unavailable'],
    ['not-ready', 'engine-unavailable'], ['service', 'engine-unavailable'],
])

/** The one table from an engine's error or stop code (Web Speech or the Android bridge) to a failure; an unknown code is a synthesis error that keeps it as detail. */
export function nativeFailureOf(code: string | undefined): SpeechFailure {
    const kind = code ? NATIVE_FAILURE_KINDS.get(code) : undefined
    if (kind) return failure(kind)
    return failure('synthesis-error', code ? { detail: String(code).slice(0, 200) } : {})
}

export function createNativeSpeechAdapter(config: NativeSpeechConfig, seams: NativeSpeechSeams = {}): SpeechAdapter {
    const resolveHost = seams.host ?? defaultHost
    const voiceId = config.voiceId
    const substitute = config.substitute
    const installedOnly = config.installedOnly === true
    // Set once a wait ran its full time and the list stayed empty: this engine lists no voices.
    let listsNone = false

    function findVoice(host: NativeHost, id: string): NativeVoice | null {
        return host.synth.getVoices().find((candidate) => voiceIdOf(candidate) === id && usable(candidate, installedOnly)) ?? null
    }

    function lookupHost(): NativeHost | null {
        try {
            return resolveHost()
        } catch {
            return null
        }
    }

    function availabilityOf(host: NativeHost | null): SpeechAvailability {
        if (!host) return 'unavailable'
        try {
            return host.availability?.() ?? 'available'
        } catch {
            return 'unavailable'
        }
    }

    return {
        capabilities(): SpeechCapabilities {
            return {
                output: 'native',
                voices: 'discoverable',
                locality: 'unknown',
                features: new Set(['rate', 'pitch', 'locale']),
                availability: availabilityOf(lookupHost()),
            }
        },

        async listVoices(signal: AbortSignal): Promise<VoiceChoice[]> {
            const host = lookupHost()
            if (!host) return []
            try {
                if (host.ready && (await host.ready(signal)) === 'no-engine') return []
                let voices = host.synth.getVoices()
                if (voices.length === 0) {
                    await waitForVoices(host.synth, signal)
                    voices = host.synth.getVoices()
                }
                // Each id once: a choice stores only the id, which finds the first voice that has it.
                const listed = new Map<string, VoiceChoice>()
                for (const voice of voices) {
                    const id = voiceIdOf(voice)
                    if (!usable(voice, installedOnly) || listed.has(id)) continue
                    listed.set(id, { id, label: voice.name, ...(voice.lang ? { lang: voice.lang } : {}) })
                }
                return [...listed.values()]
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
                // A hidden page is a stop, not an engine fault: the engine is not asked and no notice follows.
                if (host.hidden?.()) return { ok: false, failure: failure('hidden') }
                if (host.ready) {
                    const state = await host.ready(signal)
                    if (signal.aborted) return { ok: false, failure: failure('aborted') }
                    if (era.aborted) return { ok: false, failure: failure('stopped') }
                    if (host.hidden?.()) return { ok: false, failure: failure('hidden') }
                    if (state === 'no-engine') return { ok: false, failure: failure('engine-unavailable') }
                }
                let voice: NativeVoice | null = null
                // An empty list may only be one that is still loading: a saved voice would read as missing, and no installed
                // voice could be set for the default.
                const needsList = installedOnly || (voiceId !== null && substitute !== undefined)
                if (needsList && !listsNone && host.synth.getVoices().length === 0) {
                    if (await waitForVoices(host.synth, signal) && host.synth.getVoices().length === 0) listsNone = true
                    if (signal.aborted) return { ok: false, failure: failure('aborted') }
                    if (era.aborted) return { ok: false, failure: failure('stopped') }
                    if (host.hidden?.()) return { ok: false, failure: failure('hidden') }
                }
                if (voiceId !== null) {
                    voice = findVoice(host, voiceId)
                    if (voice === null) {
                        if (substitute === undefined) return { ok: false, failure: failure('voice-unavailable') }
                        const picked = substitute === null || substitute.voice === null ? null : findVoice(host, substitute.voice)
                        // Only a stored choice speaks in its place: its default, or its voice while this device has it.
                        if (substitute === null || (substitute.voice !== null && picked === null)) {
                            return { ok: false, failure: failure('voice-not-here', { voice: voiceId }) }
                        }
                        voice = picked
                    }
                }
                if (installedOnly && voice === null) {
                    // A list that stays empty names no voice to set, so the engine is asked with its default.
                    const voices = host.synth.getVoices()
                    if (voices.length > 0) {
                        voice = installedDefault(voices, request.options?.locale)
                        if (voice === null) return { ok: false, failure: failure('engine-unavailable') }
                    }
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
                settle({ ok: false, failure: nativeFailureOf(event?.error) })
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
