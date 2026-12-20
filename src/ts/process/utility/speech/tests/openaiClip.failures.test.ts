// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createOpenAIClipAdapter, type ApprovedClipConnection } from '../adapters/openaiClip'
import { SpeechTransportError, type SpeechTransport } from '../transport'
import type { SpeechAdapter, SpeechFailure, SpeechStartResult } from '../types'
import { cancelTTSPlayback } from '../../../ttsPlayback'
import { inFlightKinds, resetInFlightForTest } from '../../../inFlightWork'

const KEY = 'sk-SENTINEL-FAILURES'

function build(transport: SpeechTransport, over: Partial<ApprovedClipConnection> = {}): SpeechAdapter {
    const result = createOpenAIClipAdapter({
        baseUrl: 'https://tts.example.com/v1',
        model: 'tts-1',
        voice: 'alloy',
        format: 'mp3',
        key: async () => KEY,
        allowPrivate: false,
        ...over,
    }, { transport })
    if (!result.ok) throw new Error(`adapter refused: ${result.failure.kind}`)
    return result.adapter
}

function counting(responder: (signal: AbortSignal) => Promise<Response> | Response): { calls: () => number, transport: SpeechTransport } {
    let calls = 0
    return {
        calls: () => calls,
        transport: async (_url, request) => {
            calls += 1
            return responder(request.signal)
        },
    }
}

/** Rejects like a real fetch when the signal aborts, and never settles otherwise. */
function hangUntilAborted(signal: AbortSignal): Promise<Response> {
    return new Promise<Response>((_resolve, reject) => {
        if (signal.aborted) reject(new DOMException('aborted', 'AbortError'))
        signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })
    })
}

function failureOf(result: SpeechStartResult): SpeechFailure {
    if (result.ok) throw new Error('expected a failure')
    return result.failure
}

const live = () => new AbortController().signal
const audio = (body: BodyInit | null = new Uint8Array([1, 2, 3]), init: ResponseInit = {}): Response =>
    new Response(body, { status: 200, headers: { 'content-type': 'audio/mpeg' }, ...init })

beforeEach(() => {
    cancelTTSPlayback()
    resetInFlightForTest()
})

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    cancelTTSPlayback()
    resetInFlightForTest()
})

describe('typed failures, one attempt, released token', () => {
    const table: [string, () => Response, string, number | undefined][] = [
        ['401 echoing the key', () => new Response(JSON.stringify({ error: { message: `bad key ${KEY}` } }), { status: 401 }), 'unauthorized', 401],
        ['403', () => new Response('forbidden', { status: 403 }), 'unauthorized', 403],
        ['404', () => new Response('nope', { status: 404 }), 'not-found', 404],
        ['422 JSON', () => new Response(JSON.stringify({ detail: 'voice unknown' }), { status: 422 }), 'rejected', 422],
        ['400', () => new Response('bad', { status: 400 }), 'rejected', 400],
        ['429 with Retry-After', () => new Response('slow down', { status: 429, headers: { 'retry-after': '7' } }), 'rate-limited', 429],
        ['500', () => new Response('boom', { status: 500 }), 'server', 500],
        ['503', () => new Response('busy', { status: 503 }), 'server', 503],
        ['418', () => new Response('teapot', { status: 418 }), 'http', 418],
        ['200 text/html', () => new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } }), 'wrong-content-type', 200],
        ['200 JSON', () => new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } }), 'wrong-content-type', 200],
        ['200 octet-stream', () => new Response(new Uint8Array([1]), { status: 200, headers: { 'content-type': 'application/octet-stream' } }), 'wrong-content-type', 200],
        ['200 without content-type', () => new Response(null, { status: 200 }), 'wrong-content-type', 200],
        ['200 audio with an empty body', () => audio(new Uint8Array(0)), 'malformed', undefined],
        ['200 audio with no body', () => audio(null), 'malformed', undefined],
        ['over-cap Content-Length', () => audio(new Uint8Array(10), { headers: { 'content-type': 'audio/mpeg', 'content-length': '5000' } }), 'oversized', undefined],
    ]

    it.each(table)('%s', async (_label, respond, kind, status) => {
        const { calls, transport } = counting(() => respond())
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        const log = vi.spyOn(console, 'log').mockImplementation(() => {})
        const result = await build(transport, { limits: { maxAudioBytes: 100 } }).start({ text: 'Hi.' }, live())
        const failure = failureOf(result)
        expect(failure.kind).toBe(kind)
        expect(failure.status).toBe(status)
        expect(calls()).toBe(1)
        expect(inFlightKinds()).not.toContain('tts')
        const everything = JSON.stringify([failure, warn.mock.calls, error.mock.calls, log.mock.calls])
        expect(everything).not.toContain(KEY)
    })

    it('reports Retry-After on a 429 without acting on it', async () => {
        const { calls, transport } = counting(() => new Response('x', { status: 429, headers: { 'retry-after': '7' } }))
        const failure = failureOf(await build(transport).start({ text: 'Hi.' }, live()))
        expect(failure.retryAfterSeconds).toBe(7)
        expect(calls()).toBe(1)
    })

    it('redacts the key from the failure detail and keeps it at 200 characters or fewer', async () => {
        const { transport } = counting(() => new Response(`${KEY} `.repeat(200), { status: 500 }))
        const failure = failureOf(await build(transport).start({ text: 'Hi.' }, live()))
        expect(failure.detail).toBeDefined()
        expect(failure.detail).not.toContain(KEY)
        expect(failure.detail?.length ?? 0).toBeLessThanOrEqual(200)
    })

    it('does not retry a 5xx, a 429 or a timeout', async () => {
        for (const status of [500, 502, 429]) {
            const { calls, transport } = counting(() => new Response('x', { status }))
            await build(transport).start({ text: 'Hi.' }, live())
            expect(calls()).toBe(1)
        }
        vi.useFakeTimers()
        const hung = counting(hangUntilAborted)
        const pending = build(hung.transport, { limits: { timeoutMs: 1000 } }).start({ text: 'Hi.' }, live())
        await vi.advanceTimersByTimeAsync(5000)
        expect(failureOf(await pending).kind).toBe('timeout')
        expect(hung.calls()).toBe(1)
    })

    it('caps a chunked stream that omits Content-Length', async () => {
        let pulls = 0
        const body = new ReadableStream<Uint8Array>({
            pull(controller) {
                pulls += 1
                if (pulls > 50) controller.close()
                else controller.enqueue(new Uint8Array(60))
            },
        })
        const { transport } = counting(() => new Response(body, { status: 200, headers: { 'content-type': 'audio/mpeg' } }))
        const result = await build(transport, { limits: { maxAudioBytes: 100 } }).start({ text: 'Hi.' }, live())
        expect(failureOf(result).kind).toBe('oversized')
        expect(pulls).toBeLessThan(10)
    })
})

describe('never throws into the caller', () => {
    it.each([
        ['a TypeError', () => { throw new TypeError('fetch failed') }],
        ['a thrown string', () => { throw 'boom' }],
        ['a thrown null', () => { throw null }],
        ['a thrown plain object', () => { throw { code: 7 } }],
    ])('maps %s to network', async (_label, thrower) => {
        const { calls, transport } = counting(() => thrower())
        const result = await build(transport).start({ text: 'Hi.' }, live())
        expect(failureOf(result).kind).toBe('network')
        expect(calls()).toBe(1)
        expect(inFlightKinds()).not.toContain('tts')
    })

    it('maps a transport failure with a kind to that kind', async () => {
        const { transport } = counting(() => { throw new SpeechTransportError({ kind: 'redirect-refused', status: 307 }) })
        expect(failureOf(await build(transport).start({ text: 'Hi.' }, live())).kind).toBe('redirect-refused')
        const blocked = counting(() => { throw new SpeechTransportError({ kind: 'blocked-private' }) })
        expect(failureOf(await build(blocked.transport).start({ text: 'Hi.' }, live())).kind).toBe('blocked-private')
    })

    it('redacts the key from a thrown error message', async () => {
        const { transport } = counting(() => { throw new Error(`connect failed with ${KEY}`) })
        const failure = failureOf(await build(transport).start({ text: 'Hi.' }, live()))
        expect(failure.kind).toBe('network')
        expect(JSON.stringify(failure)).not.toContain(KEY)
    })

    it.each([
        ['undefined', () => undefined],
        ['a response whose status getter throws', () => Object.defineProperty(new Response('x'), 'status', { get() { throw new Error(`getter ${KEY}`) } })],
    ])('maps a malformed transport result (%s) to network', async (_label, make) => {
        const { calls, transport } = counting(() => make() as unknown as Response)
        const failure = failureOf(await build(transport).start({ text: 'Hi.' }, live()))
        expect(failure.kind).toBe('network')
        expect(JSON.stringify(failure)).not.toContain(KEY)
        expect(calls()).toBe(1)
        expect(inFlightKinds()).not.toContain('tts')
    })

    it('maps a transport that returns a 3xx without throwing to redirect-refused', async () => {
        const { transport } = counting(() => new Response(null, { status: 307, headers: { location: 'https://evil.example/' } }))
        expect(failureOf(await build(transport).start({ text: 'Hi.' }, live())).kind).toBe('redirect-refused')
    })
})

describe('abort, stop and timeout', () => {
    it('reports a signal that is already aborted without sending', async () => {
        const { calls, transport } = counting(() => audio())
        const controller = new AbortController()
        controller.abort()
        expect(failureOf(await build(transport).start({ text: 'Hi.' }, controller.signal)).kind).toBe('aborted')
        expect(calls()).toBe(0)
        expect(inFlightKinds()).not.toContain('tts')
    })

    it('reports an abort during the request as aborted and releases the token', async () => {
        const { transport } = counting(hangUntilAborted)
        const controller = new AbortController()
        const pending = build(transport).start({ text: 'Hi.' }, controller.signal)
        await Promise.resolve()
        expect(inFlightKinds()).toContain('tts')
        controller.abort()
        expect(failureOf(await pending).kind).toBe('aborted')
        expect(inFlightKinds()).not.toContain('tts')
    })

    it('reports an abort in the middle of the body as aborted', async () => {
        const controller = new AbortController()
        const body = new ReadableStream<Uint8Array>({
            start(stream) {
                stream.enqueue(new Uint8Array([1, 2, 3]))
            },
            pull: () => new Promise<void>(() => {}),
        })
        const { transport } = counting(() => new Response(body, { status: 200, headers: { 'content-type': 'audio/mpeg' } }))
        const pending = build(transport).start({ text: 'Hi.' }, controller.signal)
        await new Promise((resolve) => setTimeout(resolve, 20))
        controller.abort()
        expect(failureOf(await pending).kind).toBe('aborted')
        expect(inFlightKinds()).not.toContain('tts')
    })

    it('silences a request in flight when the app stops playback', async () => {
        const { transport } = counting(hangUntilAborted)
        const pending = build(transport).start({ text: 'Hi.' }, live())
        await Promise.resolve()
        cancelTTSPlayback()
        expect(failureOf(await pending).kind).toBe('stopped')
        expect(inFlightKinds()).not.toContain('tts')
    })

    it('reports a Stop that lands after the response head on a non-audio 200 as stopped, not wrong-content-type', async () => {
        const { transport } = counting(() => {
            const response = new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } })
            cancelTTSPlayback()
            return response
        })
        expect(failureOf(await build(transport).start({ text: 'Hi.' }, live())).kind).toBe('stopped')
    })

    it('reports a Stop that lands after the body was read, never a clip', async () => {
        const body = new ReadableStream<Uint8Array>({
            start(stream) {
                stream.enqueue(new Uint8Array([1, 2, 3]))
            },
            pull(stream) {
                stream.close()
                queueMicrotask(() => cancelTTSPlayback())
            },
        })
        const { transport } = counting(() => new Response(body, { status: 200, headers: { 'content-type': 'audio/mpeg' } }))
        const result = await build(transport).start({ text: 'Hi.' }, live())
        expect(failureOf(result).kind).toBe('stopped')
    })

    it('keeps the start-time era on a clip, so a later Stop is visible on the output', async () => {
        const { transport } = counting(() => audio())
        const result = await build(transport).start({ text: 'Hi.' }, live())
        if (!result.ok || result.output.kind !== 'clip') throw new Error('expected a clip')
        expect(result.output.era.aborted).toBe(false)
        cancelTTSPlayback()
        expect(result.output.era.aborted).toBe(true)
    })

    it('reports its own timer as a timeout and not as an abort', async () => {
        vi.useFakeTimers()
        const { transport } = counting(hangUntilAborted)
        const pending = build(transport, { limits: { timeoutMs: 500 } }).start({ text: 'Hi.' }, live())
        await vi.advanceTimersByTimeAsync(600)
        expect(failureOf(await pending).kind).toBe('timeout')
        expect(inFlightKinds()).not.toContain('tts')
    })

    it('reports a caller abort that races the timer as aborted', async () => {
        vi.useFakeTimers()
        const { transport } = counting(hangUntilAborted)
        const controller = new AbortController()
        const pending = build(transport, { limits: { timeoutMs: 500 } }).start({ text: 'Hi.' }, controller.signal)
        await vi.advanceTimersByTimeAsync(10)
        controller.abort()
        expect(failureOf(await pending).kind).toBe('aborted')
    })
})
