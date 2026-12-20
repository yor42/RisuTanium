// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
    classifyHost, isPrivateNetworkHost, classifyStatus, hostLocality, isAudioContentType, isPrivateOrLoopbackHost, parseRetryAfter,
    readBounded, readErrorDetail, redactDetail, speechEndpoint,
} from '../clipPolicy'

/** A body that streams the given chunks with no Content-Length, the way a chunked response arrives. */
function chunkedResponse(chunks: Uint8Array[], init: ResponseInit = {}): Response {
    let index = 0
    const body = new ReadableStream<Uint8Array>({
        pull(controller) {
            if (index < chunks.length) controller.enqueue(chunks[index++])
            else controller.close()
        },
    })
    return new Response(body, { status: 200, headers: { 'content-type': 'audio/mpeg' }, ...init })
}

describe('speechEndpoint', () => {
    const anon = { keyed: false }
    it.each([
        ['https://tts.example.com/v1', 'https://tts.example.com/v1/audio/speech'],
        ['https://tts.example.com/v1/', 'https://tts.example.com/v1/audio/speech'],
        ['https://tts.example.com', 'https://tts.example.com/audio/speech'],
        ['https://tts.example.com/', 'https://tts.example.com/audio/speech'],
        ['https://tts.example.com/v1/audio/speech', 'https://tts.example.com/v1/audio/speech'],
        ['https://tts.example.com/v1/audio/speech/', 'https://tts.example.com/v1/audio/speech'],
        ['http://127.0.0.1:8000/v1', 'http://127.0.0.1:8000/v1/audio/speech'],
        ['https://tts.example.com/v1/AUDIO/SPEECH', 'https://tts.example.com/v1/AUDIO/SPEECH'],
        ['https://tts.example.com/Audio/Speech/', 'https://tts.example.com/Audio/Speech'],
    ])('builds %s as %s without duplicating the segment', (base, expected) => {
        const result = speechEndpoint(base, anon)
        expect(result.ok && result.url).toBe(expected)
    })

    it.each([
        'ftp://tts.example.com/v1',
        'file:///etc/passwd',
        'javascript:alert(1)',
        'https://user:pw@tts.example.com/v1',
        'https://tts.example.com/v1?x=1',
        'https://tts.example.com/v1#frag',
        'https://tts.example.com/v1?',
        'https://tts.example.com/v1#',
        'not a url',
        '',
    ])('refuses %s', (base) => {
        const result = speechEndpoint(base, anon)
        expect(result.ok).toBe(false)
        if (!result.ok) expect(result.failure.kind).toBe('invalid-input')
    })

    describe('keyed cleartext rule', () => {
        const keyed = { keyed: true }
        it.each([
            'http://localhost:8000/v1',
            'http://LOCALHOST/v1',
            'http://127.0.0.1/v1',
            'http://127.5.5.5/v1',
            'http://[::1]:8000/v1',
            'http://10.1.2.3/v1',
            'http://172.16.0.1/v1',
            'http://172.31.255.255/v1',
            'http://192.168.1.20/v1',
            'http://169.254.10.10/v1',
            'http://[fd00::1]/v1',
            'http://[fc00::1]/v1',
            'http://[fe80::1]/v1',
            'http://[::ffff:192.168.1.5]/v1',
            'http://[::ffff:127.0.0.1]/v1',
            'https://tts.example.com/v1',
        ])('allows a key to %s', (base) => {
            expect(speechEndpoint(base, keyed).ok).toBe(true)
        })

        it.each([
            'http://tts.example.com/v1',
            'http://localhost.example.com/v1',
            'http://8.8.8.8/v1',
            'http://172.32.0.1/v1',
            'http://172.15.0.1/v1',
            'http://192.169.1.1/v1',
            'http://169.253.1.1/v1',
            'http://11.0.0.1/v1',
            'http://100.64.0.1/v1',
            'http://100.127.255.254/v1',
            'http://[2001:db8::1]/v1',
            'http://[::ffff:8.8.8.8]/v1',
            'http://[fec0::1]/v1',
        ])('refuses a key over cleartext to %s', (base) => {
            const result = speechEndpoint(base, keyed)
            expect(result.ok).toBe(false)
            if (!result.ok) expect(result.failure.kind).toBe('insecure-transport')
        })

        it('keeps anonymous http to a public host allowed', () => {
            expect(speechEndpoint('http://tts.example.com/v1', anon).ok).toBe(true)
        })
    })
})

describe('hostLocality and isPrivateOrLoopbackHost', () => {
    it('calls only literal loopback and localhost device-local', () => {
        expect(hostLocality('localhost')).toBe('device')
        expect(hostLocality('127.0.0.1')).toBe('device')
        expect(hostLocality('[::1]')).toBe('device')
        expect(hostLocality('192.168.1.5')).toBe('network')
        expect(hostLocality('tts.example.com')).toBe('network')
        expect(isPrivateOrLoopbackHost('192.168.1.5')).toBe(true)
        expect(isPrivateOrLoopbackHost('tts.example.com')).toBe(false)
    })
})

describe('classifyHost (the page private-network classification)', () => {
    it.each([
        ['localhost', 'loopback'], ['LOCALHOST', 'loopback'], ['localhost.', 'loopback'], ['foo.localhost', 'loopback'], ['a.b.localhost.', 'loopback'],
        ['127.0.0.1', 'loopback'], ['127.200.1.1', 'loopback'], ['0.0.0.0', 'loopback'], ['[::]', 'loopback'], ['[::1]', 'loopback'],
        ['10.0.0.1', 'private'], ['172.16.0.1', 'private'], ['172.31.1.1', 'private'], ['192.168.0.1', 'private'], ['169.254.1.1', 'private'],
        ['100.64.0.1', 'private'], ['100.100.100.100', 'private'], ['100.127.255.255', 'private'], ['0.1.2.3', 'private'], ['0.0.0.1', 'private'],
        ['224.0.0.1', 'private'], ['239.255.255.255', 'private'], ['240.0.0.1', 'private'], ['255.255.255.255', 'private'],
        ['[fec0::1]', 'private'], ['[febf::1]', 'private'], ['[fe80::1]', 'private'], ['[fc00::1]', 'private'], ['[fdff::1]', 'private'], ['[ff02::1]', 'private'],
        ['[2001:0:4136:e378::1]', 'private'], ['[64:ff9b:1::1]', 'private'],
        ['[::ffff:10.0.0.1]', 'private'], ['[::ffff:127.0.0.1]', 'loopback'], ['[::ffff:8.8.8.8]', 'public'], ['[::ffff:100.64.0.1]', 'private'],
        ['[::ffff:0:c0a8:105]', 'private'], ['[::ffff:0:808:808]', 'public'],
        ['[64:ff9b::c0a8:105]', 'private'], ['[64:ff9b::808:808]', 'public'],
        ['[2002:c0a8:105::1]', 'private'], ['[2002:808:808::1]', 'public'],
        ['[::c0a8:105]', 'private'], ['[::808:808]', 'public'], ['[::7f00:1]', 'loopback'],
        ['100.63.255.255', 'public'], ['100.128.0.0', 'public'], ['172.15.255.255', 'public'], ['172.32.0.0', 'public'], ['223.255.255.255', 'public'],
        ['8.8.8.8', 'public'], ['[2606:4700::1111]', 'public'], ['[2001:db8::1]', 'public'], ['tts.example.com', 'public'], ['localhost.example.com', 'public'], ['notlocalhost', 'public'],
    ])('classifies %s as %s', (host, kind) => {
        expect(classifyHost(host)).toBe(kind)
        expect(isPrivateNetworkHost(host)).toBe(kind === 'private')
    })
})

describe('classifyStatus', () => {
    it.each([
        [200, null], [204, null],
        [301, 'redirect-refused'], [307, 'redirect-refused'],
        [401, 'unauthorized'], [403, 'unauthorized'],
        [400, 'rejected'], [422, 'rejected'],
        [404, 'not-found'],
        [429, 'rate-limited'],
        [500, 'server'], [503, 'server'],
        [409, 'http'], [418, 'http'],
    ])('maps %i to %s', (status, kind) => {
        expect(classifyStatus(status)).toBe(kind)
    })
})

describe('parseRetryAfter', () => {
    it('reads delta seconds and HTTP dates and ignores the rest', () => {
        expect(parseRetryAfter('120')).toBe(120)
        expect(parseRetryAfter(null)).toBeUndefined()
        expect(parseRetryAfter('soon')).toBeUndefined()
        const now = Date.UTC(2026, 0, 1, 0, 0, 0)
        expect(parseRetryAfter('Thu, 01 Jan 2026 00:00:30 GMT', now)).toBe(30)
    })
})

describe('isAudioContentType', () => {
    it('accepts audio/* only', () => {
        expect(isAudioContentType('audio/mpeg')).toBe(true)
        expect(isAudioContentType('audio/ogg; codecs=opus')).toBe(true)
        expect(isAudioContentType('AUDIO/WAV')).toBe(true)
        expect(isAudioContentType('application/octet-stream')).toBe(false)
        expect(isAudioContentType('text/html')).toBe(false)
        expect(isAudioContentType('application/json')).toBe(false)
        expect(isAudioContentType(null)).toBe(false)
    })
})

describe('readBounded', () => {
    const signal = () => new AbortController().signal

    it('reads a body under the cap', async () => {
        const result = await readBounded(chunkedResponse([new Uint8Array([1, 2]), new Uint8Array([3])]), 10, signal())
        expect(result.ok && Array.from(new Uint8Array(result.bytes))).toEqual([1, 2, 3])
    })

    it('refuses an over-cap Content-Length before reading any byte', async () => {
        let pulled = false
        const body = new ReadableStream<Uint8Array>({
            pull(controller) {
                pulled = true
                controller.enqueue(new Uint8Array(5))
                controller.close()
            },
        })
        const response = new Response(body, { status: 200, headers: { 'content-length': '999999', 'content-type': 'audio/mpeg' } })
        const result = await readBounded(response, 100, signal())
        expect(result.ok).toBe(false)
        if (!result.ok) expect(result.failure.kind).toBe('oversized')
        expect(pulled).toBe(false)
    })

    it('caps a chunked body without Content-Length and stops pulling after the overflow', async () => {
        let pulls = 0
        const body = new ReadableStream<Uint8Array>({
            pull(controller) {
                pulls += 1
                if (pulls > 50) controller.close()
                else controller.enqueue(new Uint8Array(40))
            },
        })
        const response = new Response(body, { status: 200, headers: { 'content-type': 'audio/mpeg' } })
        expect(response.headers.get('content-length')).toBeNull()
        const result = await readBounded(response, 100, signal())
        expect(result.ok).toBe(false)
        if (!result.ok) expect(result.failure.kind).toBe('oversized')
        const settled = pulls
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(pulls).toBe(settled)
        expect(pulls).toBeLessThan(10)
    })

    it('reports an abort while the body is hung', async () => {
        const body = new ReadableStream<Uint8Array>({ pull: () => new Promise<void>(() => {}) })
        const controller = new AbortController()
        const pending = readBounded(new Response(body, { status: 200 }), 100, controller.signal)
        controller.abort()
        const result = await pending
        expect(result.ok).toBe(false)
        if (!result.ok) expect(result.failure.kind).toBe('aborted')
    })
})

describe('redactDetail and readErrorDetail', () => {
    it('finds a key that a control character was inserted into', () => {
        const secret = 'sk-ABCDEFGHIJKLMNOP'
        for (const control of ['\u0000', '\r\n', '\u001b', '\t']) {
            const text = `bad key ${secret.slice(0, 8)}${control}${secret.slice(8)} given`
            expect(redactDetail(text, [secret])).toBe('bad key [redacted] given')
        }
        expect(redactDetail('line one\nline two', ['sk-ABCDEFGHIJKLMNOP'])).toBe('line one line two')
    })

    it('replaces every occurrence of every secret and truncates to 200 characters', () => {
        const text = redactDetail('bad key sk-SECRET-1 and sk-SECRET-1 again, also tok-2', ['sk-SECRET-1', 'tok-2'])
        expect(text).not.toContain('sk-SECRET-1')
        expect(text).not.toContain('tok-2')
        expect(text).toContain('[redacted]')
        expect(redactDetail('x'.repeat(500), []).length).toBe(200)
    })

    it('drops a key cut short at the end of the text, but keeps text that merely ends alike for fewer than four characters', () => {
        const secret = 'sk-SECRET-1'
        for (const length of [4, 5, 8, 10]) {
            const cut = redactDetail(`Incorrect API key ${secret.slice(0, length)}`, [secret])
            expect(cut).toBe('Incorrect API key')
        }
        expect(redactDetail('Incorrect API key sk-', [secret])).toBe('Incorrect API key sk-')
        expect(redactDetail(`key ${secret} then ${secret.slice(0, 6)}`, [secret])).toBe('key [redacted] then')
    })

    it('never leaves a torn marker at the 200-character cut', () => {
        const secret = 'sk-SECRET-1'
        for (let pad = 185; pad <= 200; pad += 1) {
            const out = redactDetail(`${'x'.repeat(pad)}${secret} tail`, [secret])
            expect(out.length).toBeLessThanOrEqual(200)
            expect(out).not.toContain('sk-')
            if (pad + '[redacted]'.length > 200) expect(out).toBe('x'.repeat(pad))
            else expect(out.startsWith(`${'x'.repeat(pad)}[redacted]`)).toBe(true)
        }
    })

    it('redacts a key that straddles the 200-character limit before truncating', () => {
        const secret = 'sk-SECRET-1'
        const text = `${'a'.repeat(190)}${secret}${'b'.repeat(50)}`
        expect(redactDetail(text, [secret])).toBe(`${'a'.repeat(190)}[redacted]`)
    })

    it('reads only a 2 KiB prefix and prefers the JSON error message', async () => {
        const json = JSON.stringify({ error: { message: 'Incorrect key sk-SECRET-1 provided' } })
        const detail = await readErrorDetail(new Response(json, { status: 401 }), ['sk-SECRET-1'])
        expect(detail).toBe('Incorrect key [redacted] provided')

        let pulls = 0
        const endless = new ReadableStream<Uint8Array>({
            pull(controller) {
                pulls += 1
                if (pulls > 40) controller.close()
                else controller.enqueue(new TextEncoder().encode('e'.repeat(1024)))
            },
        })
        const long = await readErrorDetail(new Response(endless, { status: 500 }), [])
        expect(long?.length).toBe(200)
        expect(pulls).toBeLessThan(6)
    })

    it('reads a detail field and returns undefined for an empty body', async () => {
        expect(await readErrorDetail(new Response(JSON.stringify({ detail: 'nope' }), { status: 422 }), [])).toBe('nope')
        expect(await readErrorDetail(new Response('', { status: 500 }), [])).toBeUndefined()
    })
})
