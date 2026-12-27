// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createOpenAIClipAdapter, type ApprovedClipConnection } from '../adapters/openaiClip'
import type { SpeechTransport, SpeechTransportRequest } from '../transport'
import type { SpeechAdapter, SpeechRequest } from '../types'
import { cancelTTSPlayback, currentTTSSignal } from '../../../ttsPlayback'
import { inFlightKinds, resetInFlightForTest } from '../../../inFlightWork'

interface Captured {
    url: string
    request: SpeechTransportRequest
}

function audioResponse(): Response {
    return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200, headers: { 'content-type': 'audio/mpeg' } })
}

function capture(responder: () => Response = audioResponse): { calls: Captured[], transport: SpeechTransport } {
    const calls: Captured[] = []
    return {
        calls,
        transport: async (url, request) => {
            calls.push({ url, request })
            return responder()
        },
    }
}

function build(over: Partial<ApprovedClipConnection>, transport: SpeechTransport): SpeechAdapter {
    const result = createOpenAIClipAdapter({
        baseUrl: 'https://tts.example.com/v1',
        model: 'tts-1',
        voice: 'alloy',
        format: 'mp3',
        key: null,
        allowPrivate: false,
        ...over,
    }, { transport })
    if (!result.ok) throw new Error(`adapter refused: ${result.failure.kind}`)
    return result.adapter
}

const live = () => new AbortController().signal

afterEach(() => {
    cancelTTSPlayback()
    resetInFlightForTest()
})

describe('clip request', () => {
    it('sends one anonymous POST with the exact URL, header set and body', async () => {
        const { calls, transport } = capture()
        const result = await build({}, transport).start({ text: 'Hello there.' }, live())
        expect(result.ok).toBe(true)
        expect(calls).toHaveLength(1)
        expect(calls[0].url).toBe('https://tts.example.com/v1/audio/speech')
        expect(calls[0].request.headers).toEqual({ 'Content-Type': 'application/json' })
        expect(Object.keys(calls[0].request.headers).map((name) => name.toLowerCase())).not.toContain('authorization')
        expect(JSON.parse(calls[0].request.body)).toEqual({ model: 'tts-1', voice: 'alloy', input: 'Hello there.', response_format: 'mp3' })
        expect(Object.keys(JSON.parse(calls[0].request.body)).sort()).toEqual(['input', 'model', 'response_format', 'voice'])
    })

    it('sends a keyed request with exactly one bearer header and the key resolved once', async () => {
        const { calls, transport } = capture()
        let resolved = 0
        const adapter = build({ key: async () => { resolved += 1; return 'sk-SENTINEL-CONN' } }, transport)
        const result = await adapter.start({ text: 'Hi.' }, live())
        expect(result.ok).toBe(true)
        expect(resolved).toBe(1)
        expect(calls[0].request.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer sk-SENTINEL-CONN' })
    })

    it('returns the clip with its mime type, bytes and the playback era of its start', async () => {
        const { transport } = capture()
        const era = currentTTSSignal()
        const result = await build({}, transport).start({ text: 'Hi.' }, live())
        expect(result.ok && result.output.kind === 'clip' && result.output.era).toBe(era)
        expect(result.ok && result.output.kind === 'clip' && result.output.mimeType).toBe('audio/mpeg')
        expect(result.ok && result.output.kind === 'clip' && Array.from(new Uint8Array(result.output.bytes))).toEqual([1, 2, 3, 4])
    })

    it('lets no option but the style, no extra property and no URL-like text reach the body or URL', async () => {
        const { calls, transport } = capture()
        const request = {
            text: 'Visit https://evil.example/steal now',
            options: { rate: 1.5, pitch: 2, locale: 'fr-FR', style: 'angry' },
            url: 'https://evil.example/',
            headers: { Authorization: 'Bearer stolen' },
            voice: 'other',
            model: 'other',
        } as SpeechRequest
        await build({}, transport).start(request, live())
        const body = JSON.parse(calls[0].request.body)
        expect(body).toEqual({ model: 'tts-1', voice: 'alloy', input: 'Visit https://evil.example/steal now', response_format: 'mp3', instructions: 'angry' })
        expect(calls[0].url).toBe('https://tts.example.com/v1/audio/speech')
        expect(JSON.stringify(calls[0].request.headers)).not.toContain('stolen')
    })

    it('makes exactly one request per start and no health or voice-list call', async () => {
        const { calls, transport } = capture()
        const adapter = build({}, transport)
        expect(adapter.listVoices).toBeUndefined()
        expect([...adapter.capabilities().features]).toEqual(['style'])
        await adapter.start({ text: 'One.' }, live())
        expect(calls).toHaveLength(1)
        await adapter.start({ text: 'Two.' }, live())
        expect(calls).toHaveLength(2)
        expect(calls.every((call) => call.url.endsWith('/audio/speech'))).toBe(true)
    })

    it('releases the in-flight token after a successful start', async () => {
        const { transport } = capture()
        await build({}, transport).start({ text: 'Hi.' }, live())
        expect(inFlightKinds()).not.toContain('tts')
    })

    it.each([
        ['an empty key', ''],
        ['a blank key', '   '],
        ['a key with a line break', 'sk-a\r\nX-Evil: 1'],
        ['a key with a newline', 'sk-a\nb'],
        ['a ${NAME} reference', '${OPENAI_KEY}'],
        ['a padded ${NAME} reference', '  ${OPENAI_KEY} '],
    ])('refuses %s without sending and never falls back to anonymous', async (_label, key) => {
        const { calls, transport } = capture()
        const result = await build({ key: async () => key }, transport).start({ text: 'Hi.' }, live())
        expect(result.ok).toBe(false)
        if (!result.ok) expect(result.failure.kind).toBe('credential-unavailable')
        expect(calls).toHaveLength(0)
    })

    it('refuses a rejecting or non-string key resolver without sending', async () => {
        const rejecting = capture()
        const first = await build({ key: async () => { throw new Error('vault locked sk-LEAK') } }, rejecting.transport).start({ text: 'Hi.' }, live())
        expect(first.ok).toBe(false)
        if (!first.ok) {
            expect(first.failure.kind).toBe('credential-unavailable')
            expect(JSON.stringify(first.failure)).not.toContain('sk-LEAK')
        }
        const odd = capture()
        const second = await build({ key: (async () => 42) as unknown as () => Promise<string> }, odd.transport).start({ text: 'Hi.' }, live())
        expect(second.ok).toBe(false)
        expect(rejecting.calls.length + odd.calls.length).toBe(0)
    })

    it('refuses empty and over-long text before any request', async () => {
        const { calls, transport } = capture()
        const adapter = build({ limits: { maxInputCodePoints: 5 } }, transport)
        const empty = await adapter.start({ text: '' }, live())
        const blank = await adapter.start({ text: '  ' }, live())
        const notText = await adapter.start({ text: 7 } as unknown as SpeechRequest, live())
        const long = await adapter.start({ text: 'abcdef' }, live())
        const exact = await adapter.start({ text: 'abcde' }, live())
        expect([empty, blank, notText].map((r) => !r.ok && r.failure.kind)).toEqual(['invalid-input', 'invalid-input', 'invalid-input'])
        expect(!long.ok && long.failure.kind).toBe('input-too-long')
        expect(exact.ok).toBe(true)
        expect(calls).toHaveLength(1)
    })

    it('does not throw when the caller passes no signal', async () => {
        const { transport } = capture()
        const adapter = build({}, transport)
        const result = await adapter.start({ text: 'Hi.' }, undefined as unknown as AbortSignal)
        expect(result.ok).toBe(true)
    })

    it.each([NaN, -5, 0, Infinity, 'x' as unknown as number])('falls back to the default limits for an unusable value (%s)', async (bad) => {
        const { calls, transport } = capture(() => new Response(new Uint8Array(100_000), { status: 200, headers: { 'content-type': 'audio/mpeg' } }))
        const adapter = build({ limits: { timeoutMs: bad, maxAudioBytes: bad, maxInputCodePoints: bad } }, transport)
        expect(adapter.capabilities().maxInput).toEqual({ value: 4096, unit: 'codePoints' })
        const result = await adapter.start({ text: 'Hello.' }, live())
        expect(result.ok).toBe(true)
        expect(calls).toHaveLength(1)
    })

    it('falls back to the default timeout when it is larger than a timer can hold', async () => {
        vi.useFakeTimers()
        try {
            const controller = new AbortController()
            const hung: SpeechTransport = (_url, request) => new Promise<Response>((_resolve, reject) => {
                request.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })
            })
            const pending = build({ limits: { timeoutMs: 2 ** 31 } }, hung).start({ text: 'Hi.' }, controller.signal)
            await vi.advanceTimersByTimeAsync(30_000)
            controller.abort()
            const result = await pending
            expect(!result.ok && result.failure.kind).toBe('aborted')
        } finally {
            vi.useRealTimers()
        }
    })

    it.each([0.5, 1.5, 0])('falls back to the default for a fractional or zero count (%s)', async (bad) => {
        const { transport } = capture()
        const adapter = build({ limits: { maxAudioBytes: bad, maxInputCodePoints: bad } }, transport)
        expect(adapter.capabilities().maxInput).toEqual({ value: 4096, unit: 'codePoints' })
        expect((await adapter.start({ text: 'Hello.' }, live())).ok).toBe(true)
    })

    it('keeps a finite positive limit and enforces it', async () => {
        const { transport } = capture(() => new Response(new Uint8Array(50), { status: 200, headers: { 'content-type': 'audio/mpeg' } }))
        const adapter = build({ limits: { maxAudioBytes: 10, maxInputCodePoints: 7 } }, transport)
        expect(adapter.capabilities().maxInput).toEqual({ value: 7, unit: 'codePoints' })
        const result = await adapter.start({ text: 'Hello.' }, live())
        expect(!result.ok && result.failure.kind).toBe('oversized')
    })

    it('counts code points, not UTF-16 units, against the input limit', async () => {
        const { transport } = capture()
        const adapter = build({ limits: { maxInputCodePoints: 3 } }, transport)
        expect((await adapter.start({ text: '\u{1F600}\u{1F600}\u{1F600}' }, live())).ok).toBe(true)
        const over = await adapter.start({ text: '\u{1F600}\u{1F600}\u{1F600}\u{1F600}' }, live())
        expect(!over.ok && over.failure.kind).toBe('input-too-long')
    })
})

describe('adapter construction', () => {
    const base = { model: 'm', voice: 'v', format: 'mp3' as const, allowPrivate: false }

    it('refuses a keyed connection over cleartext to a public host and allows it to loopback and private ranges', () => {
        const key = async () => 'k'
        const refused = createOpenAIClipAdapter({ ...base, baseUrl: 'http://tts.example.com/v1', key })
        expect(!refused.ok && refused.failure.kind).toBe('insecure-transport')
        for (const host of ['http://127.0.0.1:8000/v1', 'http://localhost/v1', 'http://192.168.1.4/v1', 'http://[::1]/v1', 'https://tts.example.com/v1']) {
            expect(createOpenAIClipAdapter({ ...base, baseUrl: host, key }).ok).toBe(true)
        }
        expect(createOpenAIClipAdapter({ ...base, baseUrl: 'http://tts.example.com/v1', key: null }).ok).toBe(true)
    })

    it('refuses a bad base and unsupported format, and reports locality from the host', () => {
        expect(createOpenAIClipAdapter({ ...base, baseUrl: 'ftp://x', key: null }).ok).toBe(false)
        expect(createOpenAIClipAdapter({ ...base, baseUrl: 'https://x.example.com/v1?a=1', key: null }).ok).toBe(false)
        expect(createOpenAIClipAdapter({ ...base, baseUrl: 'https://x.example.com', key: null, format: 'pcm' as unknown as 'mp3' }).ok).toBe(false)
        const local = createOpenAIClipAdapter({ ...base, baseUrl: 'http://127.0.0.1:8000', key: null }, { transport: async () => audioResponse() })
        const remote = createOpenAIClipAdapter({ ...base, baseUrl: 'https://x.example.com', key: null }, { transport: async () => audioResponse() })
        expect(local.ok && local.adapter.capabilities().locality).toBe('device')
        expect(remote.ok && remote.adapter.capabilities().locality).toBe('network')
    })
})
