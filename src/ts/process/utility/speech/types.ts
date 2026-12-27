/**
 * The speech adapter contract. Types only: this module has no runtime code and imports nothing, so
 * any speech module may import it in any context, including one without a window.
 *
 * An adapter instance is built from an already approved connection, so generated text can only reach
 * the request's `text`. Every adapter call returns a typed result and never rejects.
 */

export type SpeechOutputType = 'native' | 'clip' | 'stream'

export type SpeechLocality = 'device' | 'network' | 'unknown'

export type SpeechFeature =
    | 'rate' | 'pitch' | 'style' | 'locale' | 'pause'
    | 'timestamps' | 'cancelRemote' | 'referenceVoice'

/** 'unavailable' means the adapter cannot produce speech here; 'unknown' means it cannot tell without trying. */
export type SpeechAvailability = 'available' | 'unavailable' | 'unknown'

export interface SpeechCapabilities {
    output: SpeechOutputType
    voices: 'implicit' | 'manual' | 'discoverable'
    locality: SpeechLocality
    maxInput?: { value: number, unit: 'codePoints' | 'utf8Bytes' | 'providerTokens' }
    features: ReadonlySet<SpeechFeature>
    /** Computed each time `capabilities()` is called. */
    availability: SpeechAvailability
}

/** Optional profile options an adapter applies only when its `features` name them. */
export interface SpeechOptions {
    rate?: number
    pitch?: number
    locale?: string
    style?: string
}

/**
 * What an adapter is asked to speak: approved text and supported profile options. It has no
 * destination, voice or credential field; extra properties are ignored.
 */
export interface SpeechRequest {
    text: string
    options?: SpeechOptions
}

/** An opaque voice id with display metadata. */
export interface VoiceChoice {
    id: string
    label: string
    lang?: string
    /** Set for a voice whose text goes to the maker of the voice; listed only while the user allows online voices. */
    online?: true
}

export type SpeechFailureKind =
    | 'aborted'
    | 'stopped'
    | 'timeout'
    | 'unauthorized'
    | 'rejected'
    | 'not-found'
    | 'rate-limited'
    | 'server'
    | 'http'
    | 'wrong-content-type'
    | 'oversized'
    | 'malformed'
    | 'redirect-refused'
    | 'blocked-private'
    /** The Node server refused the address: private, or a name that resolves to a private one. */
    | 'server-blocked-private'
    /** The Node server could not reach the speech server. */
    | 'server-unreachable'
    /** On a Node page, the browser's own request to the speech server failed; the browser cannot tell why. */
    | 'browser-unreachable'
    | 'insecure-transport'
    | 'network'
    | 'credential-unavailable'
    | 'invalid-input'
    | 'input-too-long'
    | 'unavailable'
    | 'voice-unavailable'
    /** On a Node page, the chosen device voice is not on this device and no usable voice was picked for this browser. */
    | 'voice-not-here'
    | 'synthesis-error'
    /** The device has no data for the language of the voice or the text. */
    | 'language-unavailable'
    /** The device has no speech engine, or it did not come up. */
    | 'engine-unavailable'
    /** The page was hidden, so nothing may speak; a reading that ends this way ends stopped, with no notice. */
    | 'hidden'

export interface SpeechFailure {
    kind: SpeechFailureKind
    /** The HTTP status, when the failure came from a response. */
    status?: number
    /** Parsed from Retry-After and only reported; nothing retries on it. */
    retryAfterSeconds?: number
    /** Redacted against every secret the adapter held; 200 characters or fewer. */
    detail?: string
    /** The missing voice id of a `voice-not-here` failure. */
    voice?: string
}

// The success members declare `failure?: undefined` so `result.failure` type-checks without strict null checks.
export type SpeechPlayResult = { ok: true, failure?: undefined } | { ok: false, failure: SpeechFailure }

/**
 * A native utterance that is created but not yet speaking. `play()` is idempotent (a second call
 * returns the same promise), asks for the player's slot, speaks, and settles when the utterance
 * ends, fails or is stopped. `stop()` silences it and settles `play()` as stopped. `onStart`, taken from the first call, is
 * called at most once, when the engine reports the start of this utterance while it owns the slot; an engine that reports
 * no start never calls it.
 */
export interface NativeSpeechHandle {
    play(onStart?: () => void): Promise<SpeechPlayResult>
    stop(): void
}

export interface SpeechClipOutput {
    kind: 'clip'
    bytes: ArrayBuffer
    mimeType: string
    /** The playback era captured when `start()` began; a Stop that followed silences this clip however long it is held. */
    era: AbortSignal
}

export interface SpeechStreamOutput {
    kind: 'stream'
    chunks: AsyncIterable<ArrayBuffer>
    mimeType: string
    era: AbortSignal
}

export interface SpeechNativeOutput {
    kind: 'native'
    handle: NativeSpeechHandle
}

export type SpeechOutput = SpeechClipOutput | SpeechStreamOutput | SpeechNativeOutput

export type SpeechStartResult = { ok: true, output: SpeechOutput, failure?: undefined } | { ok: false, failure: SpeechFailure, output?: undefined }

export interface SpeechAdapter {
    capabilities(): SpeechCapabilities
    listVoices?(signal: AbortSignal): Promise<VoiceChoice[]>
    start(request: SpeechRequest, signal: AbortSignal): Promise<SpeechStartResult>
}
