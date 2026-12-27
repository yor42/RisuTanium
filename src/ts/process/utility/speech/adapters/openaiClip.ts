/**
 * The OpenAI-compatible complete-clip adapter: one POST to `<base>/audio/speech` per `start()`, with
 * exactly `{model, voice, input, response_format}`, plus `instructions` when the request names a speaking style. The destination is fixed when the adapter is built
 * from an approved in-memory connection, and the only secret is the connection's own key. There is no
 * health or voice-list call, no retry, and no app-wide key, hook, translator or interceptor.
 */
import { beginInFlight } from '../../../inFlightWork'
import { linkedAbort } from '../../../abortRace'
import { currentTTSSignal } from '../../../ttsPlayback'
import { isSecretRef } from 'src/ts/secretRefPattern'
import {
    classifyStatus, failure, hostLocality, isAudioContentType, mediaType, parseRetryAfter,
    readBounded, readErrorDetail, redactDetail, speechEndpoint,
} from '../clipPolicy'
import { SpeechTransportError, selectTransport, type SpeechTransport } from '../transport'
import type {
    SpeechAdapter, SpeechCapabilities, SpeechFailure, SpeechRequest, SpeechStartResult,
} from '../types'

export type ClipFormat = 'mp3' | 'opus' | 'aac' | 'flac' | 'wav'

export interface ClipLimits {
    timeoutMs: number
    maxAudioBytes: number
    maxInputCodePoints: number
}

export interface ApprovedClipConnection {
    baseUrl: string
    model: string
    voice: string
    format: ClipFormat
    /** Resolves the connection's own key. Null is an anonymous connection; a keyed one never becomes anonymous. */
    key: (() => Promise<string>) | null
    allowPrivate: boolean
    /** Send through the Node server's route, whatever the address. */
    viaServer?: boolean
    limits?: Partial<ClipLimits>
}

export interface ClipAdapterSeams {
    /** Replaces the transport selection; the request is then sent only through it. */
    transport?: SpeechTransport
}

export type ClipAdapterResult =
    | { ok: true, adapter: SpeechAdapter, failure?: undefined }
    | { ok: false, failure: SpeechFailure }

const DEFAULT_LIMITS: ClipLimits = {
    timeoutMs: 60_000,
    maxAudioBytes: 24 * 1024 * 1024,
    maxInputCodePoints: 4096,
}

const FORMATS: readonly ClipFormat[] = ['mp3', 'opus', 'aac', 'flac', 'wav']

// The longest delay a timer honours; a larger one fires at once.
const MAX_TIMER_MS = 2 ** 31 - 1

/** A limit must be a finite positive number within max (a whole number of at least 1 for counts); anything else is replaced by the default. */
function clampLimit(value: number | undefined, fallback: number, max: number, whole = false): number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= max && (!whole || (Number.isInteger(value) && value >= 1))
        ? value : fallback
}

function exceedsCodePoints(text: string, max: number): boolean {
    const points = text[Symbol.iterator]()
    for (let count = 0; count <= max; count += 1) {
        if (points.next().done) return false
    }
    return true
}

function validKey(raw: unknown): raw is string {
    return typeof raw === 'string'
        && raw.trim() !== ''
        // eslint-disable-next-line no-control-regex
        && !/[\u0000-\u001f\u007f]/.test(raw)
        && !isSecretRef(raw)
}

export function createOpenAIClipAdapter(conn: ApprovedClipConnection, seams: ClipAdapterSeams = {}): ClipAdapterResult {
    const keyed = conn.key !== null
    const endpoint = speechEndpoint(conn.baseUrl, { keyed })
    if (!endpoint.ok) return { ok: false, failure: endpoint.failure }
    if (typeof conn.model !== 'string' || conn.model === '' || typeof conn.voice !== 'string' || conn.voice === ''
        || !FORMATS.includes(conn.format)) {
        return { ok: false, failure: failure('invalid-input', { detail: 'The speech connection needs a model, a voice and a supported format.' }) }
    }
    const limits: ClipLimits = {
        timeoutMs: clampLimit(conn.limits?.timeoutMs, DEFAULT_LIMITS.timeoutMs, MAX_TIMER_MS),
        maxAudioBytes: clampLimit(conn.limits?.maxAudioBytes, DEFAULT_LIMITS.maxAudioBytes, Number.MAX_SAFE_INTEGER, true),
        maxInputCodePoints: clampLimit(conn.limits?.maxInputCodePoints, DEFAULT_LIMITS.maxInputCodePoints, Number.MAX_SAFE_INTEGER, true),
    }
    const { url, hostname } = endpoint
    const viaServer = conn.viaServer === true
    // Through the server the text leaves this device even for a loopback address, which is then the server's machine.
    const locality = viaServer ? 'network' : hostLocality(hostname)
    const model = conn.model
    const voice = conn.voice
    const format = conn.format
    const keyResolver = conn.key
    const allowPrivate = conn.allowPrivate

    const adapter: SpeechAdapter = {
        capabilities(): SpeechCapabilities {
            return {
                output: 'clip',
                voices: 'manual',
                locality,
                maxInput: { value: limits.maxInputCodePoints, unit: 'codePoints' },
                features: new Set(['style']),
                availability: seams.transport || typeof window !== 'undefined' ? 'available' : 'unavailable',
            }
        },

        async start(request: SpeechRequest, callerSignal: AbortSignal): Promise<SpeechStartResult> {
            const signal = callerSignal ?? new AbortController().signal
            const era = currentTTSSignal()
            const endInFlight = beginInFlight('tts')
            const timeout = new AbortController()
            let timedOut = false
            const timer = setTimeout(() => {
                timedOut = true
                timeout.abort()
            }, limits.timeoutMs)
            const linked = linkedAbort(signal, era, timeout.signal)
            const secrets: string[] = []

            // The caller's own abort outranks the Stop era, which outranks the timer.
            const interrupted = (): SpeechFailure | null => {
                if (signal.aborted) return failure('aborted')
                if (era.aborted) return failure('stopped')
                if (timedOut) return failure('timeout')
                return null
            }

            try {
                const text: unknown = request?.text
                if (typeof text !== 'string' || text.trim() === '') return { ok: false, failure: failure('invalid-input') }
                if (exceedsCodePoints(text, limits.maxInputCodePoints)) return { ok: false, failure: failure('input-too-long') }
                const early = interrupted()
                if (early) return { ok: false, failure: early }

                const headers: Record<string, string> = { 'Content-Type': 'application/json' }
                if (keyResolver !== null) {
                    let raw: unknown
                    try {
                        raw = await keyResolver()
                    } catch {
                        return { ok: false, failure: failure('credential-unavailable') }
                    }
                    if (!validKey(raw)) return { ok: false, failure: failure('credential-unavailable') }
                    const key = raw.trim()
                    secrets.push(key)
                    headers.Authorization = `Bearer ${key}`
                }

                let transport = seams.transport
                if (!transport) {
                    const selection = await selectTransport({ allowPrivate, keyed, viaServer })
                    if (!selection.ok) return { ok: false, failure: selection.failure }
                    transport = selection.transport
                }
                const beforeSend = interrupted()
                if (beforeSend) return { ok: false, failure: beforeSend }

                const style = request.options?.style
                const instructions = typeof style === 'string' && style !== '' ? { instructions: style } : {}

                let response: Response
                try {
                    response = await transport(url, {
                        headers,
                        body: JSON.stringify({ model, voice, input: text, response_format: format, ...instructions }),
                        signal: linked.signal,
                    })
                } catch (error) {
                    const stopped = interrupted()
                    if (stopped) return { ok: false, failure: stopped }
                    if (error instanceof SpeechTransportError) return { ok: false, failure: error.failure }
                    const message = error instanceof Error ? error.message : String(error)
                    return { ok: false, failure: failure('network', { detail: redactDetail(message, secrets) }) }
                }

                const afterSend = interrupted()
                if (afterSend) {
                    response.body?.cancel().catch(() => {})
                    return { ok: false, failure: afterSend }
                }
                const failed = classifyStatus(response.status)
                if (failed !== null) {
                    const retry = parseRetryAfter(response.headers.get('retry-after'))
                    const detail = await readErrorDetail(response, secrets)
                    const after = interrupted()
                    if (after) return { ok: false, failure: after }
                    return {
                        ok: false,
                        failure: failure(failed, {
                            status: response.status,
                            ...(retry !== undefined && failed === 'rate-limited' ? { retryAfterSeconds: retry } : {}),
                            ...(detail !== undefined ? { detail } : {}),
                        }),
                    }
                }
                const contentType = response.headers.get('content-type')
                if (!isAudioContentType(contentType)) {
                    response.body?.cancel().catch(() => {})
                    return { ok: false, failure: failure('wrong-content-type', { status: response.status }) }
                }

                const read = await readBounded(response, limits.maxAudioBytes, linked.signal)
                const finished = interrupted()
                if (finished) return { ok: false, failure: finished }
                if (!read.ok) return { ok: false, failure: read.failure }
                if (read.bytes.byteLength === 0) return { ok: false, failure: failure('malformed') }
                return {
                    ok: true,
                    output: { kind: 'clip', bytes: read.bytes, mimeType: mediaType(contentType ?? ''), era },
                }
            } catch (error) {
                const stopped = interrupted()
                if (stopped) return { ok: false, failure: stopped }
                const message = error instanceof Error ? error.message : String(error)
                return { ok: false, failure: failure('network', { detail: redactDetail(message, secrets) }) }
            } finally {
                clearTimeout(timer)
                linked.dispose()
                endInFlight()
            }
        },
    }
    return { ok: true, adapter }
}
