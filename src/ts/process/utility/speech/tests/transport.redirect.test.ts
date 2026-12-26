// @vitest-environment node
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Browser branch: a real fetch against real local servers. Native branch: the real libraryNativeFetch with
 * only fetchNative mocked, so its policy argument and its marker-to-error mapping are the code under test.
 */
const mocks = vi.hoisted(() => ({
    fetchNative: vi.fn(),
    globalFetch: vi.fn(),
    isTauri: { value: false },
    isNodeServer: { value: false },
}))
vi.mock('src/ts/globalApi.svelte', () => ({ fetchNative: mocks.fetchNative, globalFetch: mocks.globalFetch }))
vi.mock('src/ts/network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => false) }))
vi.mock('src/lang', () => ({ language: { nativePrivateNetworkBlocked: (host: string) => `blocked ${host}` } }))
vi.mock('src/ts/platform', () => ({
    get isTauri() {
        return mocks.isTauri.value
    },
    get isNodeServer() {
        return mocks.isNodeServer.value
    },
}))

import { createBrowserSpeechTransport, createNativeSpeechTransport, selectTransport, SpeechTransportError } from '../transport'
import { createOpenAIClipAdapter } from '../adapters/openaiClip'
import { buildVoiceAdapter } from '../voiceAdapters'

interface Hit {
    method: string
    url: string
    body: string
    authorization: string | undefined
}

function listen(handler: (req: IncomingMessage, res: ServerResponse, hits: Hit[]) => void): Promise<{ server: Server, hits: Hit[], origin: string }> {
    const hits: Hit[] = []
    return new Promise((resolve) => {
        const server = createServer((req, res) => {
            const chunks: Buffer[] = []
            req.on('data', (chunk: Buffer) => chunks.push(chunk))
            req.on('end', () => {
                hits.push({ method: req.method ?? '', url: req.url ?? '', body: Buffer.concat(chunks).toString(), authorization: req.headers.authorization })
                handler(req, res, hits)
            })
        })
        server.listen(0, '127.0.0.1', () => {
            const { port } = server.address() as AddressInfo
            resolve({ server, hits, origin: `http://127.0.0.1:${port}` })
        })
    })
}

let a: Awaited<ReturnType<typeof listen>>
let b: Awaited<ReturnType<typeof listen>>

beforeAll(async () => {
    b = await listen((_req, res) => {
        res.writeHead(200, { 'content-type': 'audio/mpeg' })
        res.end(Buffer.from([1, 2, 3]))
    })
    a = await listen((req, res) => {
        if (req.url?.startsWith('/cross307')) {
            res.writeHead(307, { location: `${b.origin}/audio/speech` })
        } else if (req.url === '/cross302') {
            res.writeHead(302, { location: `${b.origin}/audio/speech` })
        } else if (req.url === '/same307') {
            res.writeHead(307, { location: `${a.origin}/audio/ok` })
        } else {
            res.writeHead(200, { 'content-type': 'audio/mpeg' })
        }
        res.end(res.statusCode === 200 ? Buffer.from([1]) : undefined)
    })
})

afterAll(async () => {
    await Promise.all([a, b].map((s) => new Promise<void>((resolve) => s.server.close(() => resolve()))))
})

beforeEach(() => {
    a.hits.length = 0
    b.hits.length = 0
    mocks.fetchNative.mockReset()
    mocks.globalFetch.mockReset()
    mocks.isTauri.value = false
    mocks.isNodeServer.value = false
})

afterEach(() => {
    vi.unstubAllGlobals()
})

const request = () => ({ headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sk-SENTINEL-T6' }, body: '{"input":"secret text"}', signal: new AbortController().signal })

const browserSpeechTransport = createBrowserSpeechTransport({ allowPrivate: false, keyed: true })

describe('browser transport', () => {
    it.each(['/cross307', '/cross302', '/same307'])('refuses the redirect at %s and the second server sees no request', async (path) => {
        await expect(browserSpeechTransport(`${a.origin}${path}`, request())).rejects.toMatchObject({
            name: 'SpeechTransportError',
            failure: { kind: 'redirect-refused' },
        })
        expect(a.hits).toHaveLength(1)
        expect(b.hits).toHaveLength(0)
    })

    it('refuses an opaque redirect response', async () => {
        const opaque = Object.defineProperty(new Response(null, { status: 200 }), 'type', { value: 'opaqueredirect' })
        vi.stubGlobal('fetch', vi.fn(async () => opaque))
        await expect(browserSpeechTransport('https://x.example.com/audio/speech', request())).rejects.toBeInstanceOf(SpeechTransportError)
    })

    it('sends the request with redirects off and without credentials, cookies or a referrer', async () => {
        const fetchSpy = vi.fn(async () => new Response(new Uint8Array([1]), { status: 200, headers: { 'content-type': 'audio/mpeg' } }))
        vi.stubGlobal('fetch', fetchSpy)
        await browserSpeechTransport('https://x.example.com/audio/speech', request())
        const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit]
        expect(url).toBe('https://x.example.com/audio/speech')
        expect(init).toMatchObject({ method: 'POST', redirect: 'manual', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' })
    })

    it('reaches the approved server and returns the audio when there is no redirect', async () => {
        const response = await browserSpeechTransport(`${a.origin}/audio/speech`, request())
        expect(response.status).toBe(200)
        expect(a.hits[0]).toMatchObject({ method: 'POST', url: '/audio/speech', authorization: 'Bearer sk-SENTINEL-T6' })
    })

    it('reports redirect-refused through the adapter with one request and nothing sent onward', async () => {
        const built = createOpenAIClipAdapter({
            baseUrl: `${a.origin}/cross307`, model: 'm', voice: 'v', format: 'mp3', key: async () => 'sk-SENTINEL-T6', allowPrivate: true,
        }, { transport: browserSpeechTransport })
        if (!built.ok) throw new Error('adapter refused')
        const result = await built.adapter.start({ text: 'secret text' }, new AbortController().signal)
        expect(!result.ok && result.failure.kind).toBe('redirect-refused')
        expect(a.hits).toHaveLength(1)
        expect(b.hits).toHaveLength(0)
    })
})

describe('private-network decision on a page', () => {
    const build = (baseUrl: string, allowPrivate: boolean, key: (() => Promise<string>) | null = null) => {
        const built = createOpenAIClipAdapter({ baseUrl, model: 'm', voice: 'v', format: 'mp3', key, allowPrivate }, { transport: createBrowserSpeechTransport({ allowPrivate, keyed: key !== null }) })
        if (!built.ok) throw new Error(`adapter refused: ${built.failure.kind}`)
        return built.adapter
    }
    const stopSignal = () => new AbortController().signal
    const audioFetch = () => vi.fn(async () => new Response(new Uint8Array([1]), { status: 200, headers: { 'content-type': 'audio/mpeg' } }))

    it('reaches a loopback server without the connection allowing private hosts, as the app does', async () => {
        const result = await build(a.origin, false).start({ text: 'secret text' }, stopSignal())
        expect(result.ok).toBe(true)
        expect(a.hits).toHaveLength(1)
    })

    it('sends a key over http to a loopback literal without allowPrivate', async () => {
        const result = await build(a.origin, false, async () => 'sk-SENTINEL-T6').start({ text: 'secret text' }, stopSignal())
        expect(result.ok).toBe(true)
        expect(a.hits[0].authorization).toBe('Bearer sk-SENTINEL-T6')
    })

    it.each([
        'http://127.0.0.1:9/v1', 'http://127.5.5.5/v1', 'http://localhost:9/v1', 'http://localhost.:9/v1', 'http://foo.localhost:9/v1',
        'http://0.0.0.0:9/v1', 'http://[::]:9/v1', 'http://[::1]:9/v1', 'https://tts.example.com/v1', 'https://8.8.8.8/v1',
        'http://localhost.example.com/v1', 'http://100.63.255.255/v1', 'http://100.128.0.1/v1', 'http://172.15.0.1/v1', 'http://172.32.0.1/v1',
        'http://223.255.255.255/v1', 'http://[2001:db8::1]/v1', 'http://[2606:4700::1111]/v1',
    ])('allows %s without allowPrivate (loopback and public)', async (baseUrl) => {
        const fetchSpy = audioFetch()
        vi.stubGlobal('fetch', fetchSpy)
        const result = await build(baseUrl, false).start({ text: 'Hi.' }, stopSignal())
        expect(result.ok).toBe(true)
        expect(fetchSpy).toHaveBeenCalledTimes(1)
    })

    it.each([
        ['RFC 1918 10/8', 'http://10.0.0.7/v1'],
        ['RFC 1918 172.16/12', 'http://172.16.0.1/v1'],
        ['RFC 1918 192.168/16', 'http://192.168.1.5/v1'],
        ['link-local', 'http://169.254.10.10/v1'],
        ['100.64/10 start', 'http://100.64.0.1/v1'],
        ['100.64/10 overlay', 'http://100.100.100.100/v1'],
        ['100.64/10 end', 'http://100.127.255.254/v1'],
        ['0/8 other than 0.0.0.0', 'http://0.1.2.3/v1'],
        ['multicast', 'http://224.0.0.1/v1'],
        ['reserved and broadcast', 'http://255.255.255.255/v1'],
        ['site-local fec0::/10', 'http://[fec0::1]/v1'],
        ['unique-local fc00::/7', 'http://[fd00::1]/v1'],
        ['link-local fe80::/10', 'http://[fe80::1]/v1'],
        ['multicast ff00::/8', 'http://[ff02::1]/v1'],
        ['Teredo', 'http://[2001:0:4136:e378::1]/v1'],
        ['NAT64 local-use', 'http://[64:ff9b:1::1]/v1'],
        ['IPv4-mapped private', 'http://[::ffff:10.0.0.7]/v1'],
        ['IPv4-mapped CGNAT', 'http://[::ffff:100.64.0.1]/v1'],
        ['SIIT of 192.168.1.5', 'http://[::ffff:0:c0a8:105]/v1'],
        ['NAT64 of 192.168.1.5', 'http://[64:ff9b::c0a8:105]/v1'],
        ['6to4 of 192.168.1.5', 'http://[2002:c0a8:105::1]/v1'],
        ['IPv4-compatible of 192.168.1.5', 'http://[::192.168.1.5]/v1'],
        ['IPv4-compatible of 10.0.0.1', 'http://[::a00:1]/v1'],
    ])('refuses %s (%s) before any request without allowPrivate', async (_label, baseUrl) => {
        const fetchSpy = audioFetch()
        vi.stubGlobal('fetch', fetchSpy)
        const result = await build(baseUrl, false).start({ text: 'Hi.' }, stopSignal())
        expect(!result.ok && result.failure.kind).toBe('blocked-private')
        expect(fetchSpy).not.toHaveBeenCalled()
    })

    it('refuses a keyed https connection to a private literal without resolving past the request', async () => {
        const fetchSpy = audioFetch()
        vi.stubGlobal('fetch', fetchSpy)
        const result = await build('https://100.64.0.1/v1', false, async () => 'sk-SENTINEL-T6').start({ text: 'Hi.' }, stopSignal())
        expect(!result.ok && result.failure.kind).toBe('blocked-private')
        expect(fetchSpy).not.toHaveBeenCalled()
    })

    it.each(['http://100.64.0.1/v1', 'http://192.168.1.5/v1', 'http://[fec0::1]/v1', 'http://224.0.0.1/v1', 'http://[::ffff:0:c0a8:105]/v1'])('reaches %s when the connection allows private hosts', async (baseUrl) => {
        const fetchSpy = audioFetch()
        vi.stubGlobal('fetch', fetchSpy)
        const result = await build(baseUrl, true).start({ text: 'Hi.' }, stopSignal())
        expect(result.ok).toBe(true)
        expect(fetchSpy).toHaveBeenCalledTimes(1)
    })

    it('applies the connection decision through the page branch of selectTransport', async () => {
        vi.stubGlobal('window', {})
        const fetchSpy = audioFetch()
        vi.stubGlobal('fetch', fetchSpy)
        const selection = await selectTransport({ allowPrivate: false, keyed: false })
        if (!selection.ok) throw new Error('expected a transport')
        await expect(selection.transport('http://100.64.0.1/audio/speech', request())).rejects.toMatchObject({ failure: { kind: 'blocked-private' } })
        expect(fetchSpy).not.toHaveBeenCalled()
        const allowed = await selectTransport({ allowPrivate: true, keyed: false })
        if (!allowed.ok) throw new Error('expected a transport')
        expect((await allowed.transport('http://100.64.0.1/audio/speech', request())).status).toBe(200)
        expect(fetchSpy).toHaveBeenCalledTimes(1)
    })
})

describe('native transport through the real libraryNativeFetch', () => {
    it('passes the same-origin, private-network and log policy and masks the Authorization header', async () => {
        mocks.fetchNative.mockResolvedValue(new Response(new Uint8Array([1]), { status: 200 }))
        const controller = new AbortController()
        const transport = createNativeSpeechTransport({ allowPrivate: true, keyed: true })
        await transport('https://x.example.com/v1/audio/speech', { headers: { Authorization: 'Bearer k' }, body: '{"a":1}', signal: controller.signal })
        expect(mocks.fetchNative).toHaveBeenCalledTimes(1)
        const [url, arg, internal] = mocks.fetchNative.mock.calls[0]
        expect(url).toBe('https://x.example.com/v1/audio/speech')
        expect(arg).toMatchObject({ method: 'POST', body: '{"a":1}', logFetch: false, signal: controller.signal })
        expect(internal).toEqual({ nativePolicy: { allowPrivate: true, sameOriginRedirects: true }, redactHeaders: ['Authorization'] })
    })

    it('does not name a redacted header for an anonymous request and keeps private addresses blocked by default', async () => {
        mocks.fetchNative.mockResolvedValue(new Response(new Uint8Array([1]), { status: 200 }))
        const transport = createNativeSpeechTransport({ allowPrivate: false, keyed: false })
        await transport('https://x.example.com/audio/speech', { headers: {}, body: '{}', signal: new AbortController().signal })
        expect(mocks.fetchNative.mock.calls[0][2]).toEqual({ nativePolicy: { allowPrivate: false, sameOriginRedirects: true } })
    })

    it('maps the Rust redirect and private-destination markers to typed refusals', async () => {
        const transport = createNativeSpeechTransport({ allowPrivate: false, keyed: false })
        mocks.fetchNative.mockRejectedValueOnce(new Error('NATIVE_REDIRECT_REFUSED (cross-origin): evil.example'))
        await expect(transport('https://x.example.com/audio/speech', request())).rejects.toMatchObject({ failure: { kind: 'redirect-refused' } })
        mocks.fetchNative.mockRejectedValueOnce(new Error('NATIVE_DESTINATION_BLOCKED (private): 10.0.0.5'))
        await expect(transport('https://x.example.com/audio/speech', request())).rejects.toMatchObject({ failure: { kind: 'blocked-private' } })
        const other = new Error('connection reset')
        mocks.fetchNative.mockRejectedValueOnce(other)
        await expect(transport('https://x.example.com/audio/speech', request())).rejects.toBe(other)
    })

    it('reports the markers as redirect-refused and blocked-private through the adapter, one request each', async () => {
        const built = createOpenAIClipAdapter({
            baseUrl: 'https://x.example.com/v1', model: 'm', voice: 'v', format: 'mp3', key: null, allowPrivate: false,
        }, { transport: createNativeSpeechTransport({ allowPrivate: false, keyed: false }) })
        if (!built.ok) throw new Error('adapter refused')
        mocks.fetchNative.mockRejectedValueOnce(new Error('NATIVE_REDIRECT_REFUSED (cross-origin): evil.example'))
        const redirect = await built.adapter.start({ text: 'Hi.' }, new AbortController().signal)
        expect(!redirect.ok && redirect.failure.kind).toBe('redirect-refused')
        mocks.fetchNative.mockRejectedValueOnce(new Error('NATIVE_DESTINATION_BLOCKED (private): 10.0.0.5'))
        const blocked = await built.adapter.start({ text: 'Hi.' }, new AbortController().signal)
        expect(!blocked.ok && blocked.failure.kind).toBe('blocked-private')
        expect(mocks.fetchNative).toHaveBeenCalledTimes(2)
    })
})

describe('selectTransport', () => {
    it('reports unavailable where there is no window and loads nothing', async () => {
        expect(typeof window).toBe('undefined')
        const selection = await selectTransport({ allowPrivate: false, keyed: false })
        expect(!selection.ok && selection.failure.kind).toBe('unavailable')
    })

    it('uses the native transport in the app and never the user script fetch, the global fetch or a proxy route', async () => {
        const userScriptFetch = vi.fn()
        vi.stubGlobal('window', { userScriptFetch })
        mocks.isTauri.value = true
        mocks.fetchNative.mockResolvedValue(new Response(new Uint8Array([1]), { status: 200 }))
        const selection = await selectTransport({ allowPrivate: false, keyed: false })
        if (!selection.ok) throw new Error('expected a transport')
        await selection.transport('https://x.example.com/v1/audio/speech', request())
        expect(mocks.fetchNative).toHaveBeenCalledTimes(1)
        expect(userScriptFetch).not.toHaveBeenCalled()
        expect(mocks.globalFetch).not.toHaveBeenCalled()
        expect(String(mocks.fetchNative.mock.calls[0][0])).not.toContain('proxy2')
    })

    it('uses the no-redirect browser fetch in a page, even when a user script fetch is defined', async () => {
        const userScriptFetch = vi.fn()
        vi.stubGlobal('window', { userScriptFetch })
        const fetchSpy = vi.fn(async () => new Response(new Uint8Array([1]), { status: 200 }))
        vi.stubGlobal('fetch', fetchSpy)
        const selection = await selectTransport({ allowPrivate: false, keyed: false })
        if (!selection.ok) throw new Error('expected a transport')
        await selection.transport('https://x.example.com/v1/audio/speech', request())
        expect(fetchSpy).toHaveBeenCalledTimes(1)
        expect(userScriptFetch).not.toHaveBeenCalled()
        expect(mocks.fetchNative).not.toHaveBeenCalled()
        expect(mocks.globalFetch).not.toHaveBeenCalled()
        const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit]
        expect(url).not.toContain('proxy2')
        expect(init.redirect).toBe('manual')
    })
})

describe('the server route outside a Node page (T11)', () => {
    const viaServer = { allowPrivate: false, keyed: false, viaServer: true }

    it('T11a: the app sends a server-route connection with the same native arguments', async () => {
        vi.stubGlobal('window', {})
        mocks.isTauri.value = true
        mocks.fetchNative.mockResolvedValue(new Response(new Uint8Array([1]), { status: 200, headers: { 'content-type': 'audio/mpeg' } }))
        const built = buildVoiceAdapter(
            { connectionId: 'c', voice: 'v' },
            { adapter: 'openai-speech', settings: { baseUrl: 'https://x.example.com/v1', model: 'm', format: 'mp3', allowPrivate: false, route: 'server' } },
            { inApp: true, nodePage: false },
        )
        if (!built.ok) throw new Error('adapter refused')
        expect((await built.adapter.start({ text: 'Hi.' }, new AbortController().signal)).ok).toBe(true)
        expect(mocks.fetchNative).toHaveBeenCalledTimes(1)
        expect(mocks.fetchNative.mock.calls[0][2]).toEqual({ nativePolicy: { allowPrivate: false, sameOriginRedirects: true } })
        expect(mocks.fetchNative.mock.calls[0][1]).toMatchObject({ method: 'POST', logFetch: false })
    })

    it('T11c: in the app a server-route selection still takes the native path', async () => {
        vi.stubGlobal('window', {})
        mocks.isTauri.value = true
        mocks.fetchNative.mockResolvedValue(new Response(new Uint8Array([1]), { status: 200 }))
        const selection = await selectTransport(viaServer)
        if (!selection.ok) throw new Error('expected a transport')
        expect((await selection.transport('http://10.0.0.7/audio/speech', request())).status).toBe(200)
        expect(mocks.fetchNative).toHaveBeenCalledTimes(1)
    })

    it('T11d: on a plain web page a refused fetch stays a plain network failure', async () => {
        vi.stubGlobal('window', {})
        vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
        const built = createOpenAIClipAdapter({ baseUrl: 'https://x.example.com/v1', model: 'm', voice: 'v', format: 'mp3', key: null, allowPrivate: false })
        if (!built.ok) throw new Error('adapter refused')
        const result = await built.adapter.start({ text: 'Hi.' }, new AbortController().signal)
        expect(!result.ok && result.failure.kind).toBe('network')
    })

    it('T11e: on a plain web page a server-route selection is unavailable and sends nothing', async () => {
        vi.stubGlobal('window', {})
        const fetchSpy = vi.fn()
        vi.stubGlobal('fetch', fetchSpy)
        const selection = await selectTransport(viaServer)
        expect(!selection.ok && selection.failure.kind).toBe('unavailable')
        expect(fetchSpy).not.toHaveBeenCalled()
        expect(mocks.fetchNative).not.toHaveBeenCalled()
    })
})
