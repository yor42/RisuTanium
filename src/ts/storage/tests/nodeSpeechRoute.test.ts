// @vitest-environment node
/**
 * Speech on a Node page end to end: the real voice adapter registry, clip adapter, transport selection, `libraryNativeFetch`
 * and sender, over HTTP to the real `server/node/server.cjs` (a child process with the `nodeNetGuard.cjs` preload) and to
 * fake speech servers on 127.0.0.1 that send no CORS headers.
 *
 * MOCKED: the platform flags (a Node page), the global API's fetch log, the language table and the device's private-network
 * consent. A direct request from the page to any origin but its own server is counted and rejected with `TypeError`, which
 * models the browser's refusal of a server without CORS headers; Node itself enforces no CORS.
 */
import { existsSync, readFileSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { startNodeServer, type NodeServerFixture } from './nodeServerFixture'

vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: true }))
vi.mock('src/ts/globalApi.svelte', () => ({
    fetchNative: vi.fn(),
    globalFetch: vi.fn(),
    addFetchLog: vi.fn(() => ({ success: true, response: '' })),
    fetchLogRedactor: () => (_field: string, text: string) => text,
}))
vi.mock('src/lang', () => ({ language: { nativePrivateNetworkBlocked: (host: string) => `blocked ${host}` } }))
vi.mock('src/ts/network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => false) }))

import { addFetchLog } from 'src/ts/globalApi.svelte'
import { createOpenAIClipAdapter } from 'src/ts/process/utility/speech/adapters/openaiClip'
import { buildVoiceAdapter } from 'src/ts/process/utility/speech/voiceAdapters'
import type { SpeechStartResult } from 'src/ts/process/utility/speech/types'
import { setNodeLibrarySourceForTests } from 'src/ts/network/untrustedFetch'

const GUARD = join(dirname(fileURLToPath(import.meta.url)), 'nodeNetGuard.cjs')
const NAMES = {
    'private.test': [['10.0.0.7']],
    'turning.test': [['127.0.0.1'], ['10.0.0.7']],
}
const AUDIO = Buffer.from([1, 2, 3, 4])
const BODY = '{"model":"tts-1","voice":"nova","input":"Hello.","response_format":"mp3"}'
const realFetch = globalThis.fetch

interface Hit {
    method: string
    url: string
    headers: IncomingHttpHeaders
    body: string
}

interface Upstream {
    server: Server
    origin: string
    port: number
    hits: Hit[]
}

let main: NodeServerFixture
let privateOn: NodeServerFixture
let speech: Upstream
let other: Upstream
let active: NodeServerFixture
/** Requests the page sent to its own server's `/proxy-library`. */
let proxied = 0
/** Requests the page tried to send anywhere else. */
let direct: string[] = []

/** A speech server whose answer is chosen by the path: `/s400`, `/s401`, `/s404`, `/away` (a redirect to `other`). */
async function startSpeech(): Promise<Upstream> {
    const upstream: Upstream = { server: undefined as unknown as Server, origin: '', port: 0, hits: [] }
    upstream.server = createServer((request, response) => {
        const chunks: Buffer[] = []
        request.on('data', (chunk: Buffer) => chunks.push(chunk))
        request.on('end', () => {
            const url = request.url ?? ''
            upstream.hits.push({ method: request.method ?? '', url, headers: request.headers, body: Buffer.concat(chunks).toString('utf-8') })
            const status = /^\/s(\d{3})\//.exec(url)
            if (status !== null) {
                response.writeHead(Number(status[1]), { 'content-type': 'application/json', 'connection': 'close' })
                response.end(JSON.stringify({ error: { message: `upstream says ${status[1]}` } }))
            } else if (url.startsWith('/away/')) {
                response.writeHead(307, { location: `${other.origin}/v1/audio/speech`, 'connection': 'close' })
                response.end()
            } else {
                response.writeHead(200, { 'content-type': 'audio/mpeg', 'connection': 'close' })
                response.end(AUDIO)
            }
        })
    })
    await new Promise<void>((resolve) => upstream.server.listen(0, '127.0.0.1', resolve))
    upstream.port = (upstream.server.address() as AddressInfo).port
    upstream.origin = `http://127.0.0.1:${upstream.port}`
    return upstream
}

function attempts(fx: NodeServerFixture): Array<{ host: string, address: string }> {
    const file = join(fx.saveDir, '..', 'connect-attempts.jsonl')
    return existsSync(file) ? readFileSync(file, 'utf-8').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line)) : []
}

function usePage(fx: NodeServerFixture): void {
    active = fx
    proxied = 0
    direct = []
    setNodeLibrarySourceForTests({
        origin: fx.baseUrl,
        authHeader: () => fx.authHeader(),
        fetch: async (url, init) => {
            proxied += 1
            return await realFetch(url, init)
        },
    })
}

interface Settings {
    route?: string
    allowPrivate?: boolean
}

function built(baseUrl: string, settings: Settings = { route: 'server' }) {
    const voice = buildVoiceAdapter(
        { connectionId: 'c', voice: 'nova' },
        { adapter: 'openai-speech', settings: { baseUrl, model: 'tts-1', format: 'mp3', allowPrivate: false, ...settings } },
        { inApp: false, nodePage: true },
    )
    if (voice.ok === false) throw new Error(`fixture: ${voice.reason}`)
    return voice
}

function start(baseUrl: string, settings?: Settings, signal = new AbortController().signal): Promise<SpeechStartResult> {
    return built(baseUrl, settings).adapter.start({ text: 'Hello.' }, signal)
}

function kindOf(result: SpeechStartResult): string {
    return result.ok === false ? result.failure.kind : 'ok'
}

beforeAll(async () => {
    main = await startNodeServer({ nodeArgs: ['--require', GUARD], env: { RISU_NET_GUARD_NAMES: JSON.stringify(NAMES) } })
    privateOn = await startNodeServer({ nodeArgs: ['--require', GUARD], env: { RISU_NET_GUARD_NAMES: JSON.stringify(NAMES), RISU_PROXY_ALLOW_PRIVATE: '1' } })
    other = await startSpeech()
    speech = await startSpeech()
}, 90_000)

beforeEach(() => {
    vi.stubGlobal('window', {})
    vi.stubGlobal('fetch', async (url: string) => {
        direct.push(String(url))
        throw new TypeError('Failed to fetch')
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    speech.hits.length = 0
    other.hits.length = 0
    usePage(main)
})

afterEach(() => {
    setNodeLibrarySourceForTests()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

afterAll(async () => {
    for (const upstream of [speech, other]) {
        upstream?.server.closeAllConnections()
        await new Promise<void>((resolve) => upstream?.server.close(() => resolve()))
    }
    await main?.stop()
    await privateOn?.stop()
}, 60_000)

describe('the server route', { timeout: 30_000 }, () => {
    test('T1: a loopback speech server without CORS headers answers through the server with one POST', async () => {
        const result = await start(`${speech.origin}/v1`)
        expect(kindOf(result)).toBe('ok')
        if (result.ok === false || result.output.kind !== 'clip') throw new Error('no clip')
        expect(Array.from(new Uint8Array(result.output.bytes))).toEqual(Array.from(AUDIO))
        expect(speech.hits).toHaveLength(1)
        expect(speech.hits[0]).toMatchObject({ method: 'POST', url: '/v1/audio/speech', body: BODY })
        expect(Object.keys(speech.hits[0].headers).filter((name) => name.startsWith('risu-'))).toEqual([])
        expect(direct).toEqual([])
        expect(proxied).toBe(1)
        expect(addFetchLog).not.toHaveBeenCalled()
    })

    test('T2: a redirect to another origin is refused and the second server sees nothing', async () => {
        const result = await start(`${speech.origin}/away`)
        expect(kindOf(result)).toBe('redirect-refused')
        expect(speech.hits).toHaveLength(1)
        expect(other.hits).toHaveLength(0)
        expect(direct).toEqual([])
    })

    test.each([
        ['a private literal the connection approved', 'http://10.0.0.7/v1'],
        ['a name that resolves to a private address', 'http://private.test/v1'],
    ])('T3: the server refuses %s and attempts no connection', async (_name, baseUrl) => {
        const before = attempts(main).length
        const result = await start(baseUrl, { route: 'server', allowPrivate: true })
        expect(kindOf(result)).toBe('server-blocked-private')
        expect(attempts(main)).toHaveLength(before)
        expect(direct).toEqual([])
    })

    test('T4: with RISU_PROXY_ALLOW_PRIVATE the server attempts the same literal', async () => {
        usePage(privateOn)
        const before = attempts(privateOn).length
        await start('http://10.0.0.7/v1', { route: 'server', allowPrivate: true })
        expect(attempts(privateOn).slice(before).some((attempt) => attempt.host === '10.0.0.7' || attempt.address === '10.0.0.7')).toBe(true)
    })

    test('T5: a name whose answer turns private after a first success is refused on the next clip', async () => {
        const baseUrl = `http://turning.test:${speech.port}/v1`
        expect(kindOf(await start(baseUrl))).toBe('ok')
        const before = attempts(main).length
        expect(kindOf(await start(baseUrl))).toBe('server-blocked-private')
        expect(attempts(main)).toHaveLength(before)
        expect(speech.hits).toHaveLength(1)
    })

    test('T6: a private literal the connection did not approve is refused by the page with nothing sent', async () => {
        const result = await start('http://10.0.0.7/v1')
        expect(kindOf(result)).toBe('blocked-private')
        expect(proxied).toBe(0)
        expect(direct).toEqual([])
    })

    test('T7: a speech server nothing listens on is server-unreachable, with one page request and no other route', async () => {
        const probe = createServer()
        await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve))
        const port = (probe.address() as AddressInfo).port
        await new Promise<void>((resolve) => probe.close(() => resolve()))
        expect(kindOf(await start(`http://127.0.0.1:${port}/v1`))).toBe('server-unreachable')
        expect(direct).toEqual([])
        expect(proxied).toBe(1)
    })

    test.each([
        [400, 'rejected'],
        [401, 'unauthorized'],
        [404, 'not-found'],
    ])('T7: the speech server\'s own %i stays %s with its detail', async (status, kind) => {
        const result = await start(`${speech.origin}/s${status}`)
        expect(kindOf(result)).toBe(kind)
        expect(result.ok === false && result.failure.detail).toBe(`upstream says ${status}`)
        expect(direct).toEqual([])
        expect(proxied).toBe(1)
    })

    test('T9: Stop settles a clip whose sign-in never answers', async () => {
        const authHeader = vi.fn(() => new Promise<string>(() => {}))
        setNodeLibrarySourceForTests({ origin: active.baseUrl, authHeader })
        const stop = new AbortController()
        const pending = start(`${speech.origin}/v1`, { route: 'server' }, stop.signal)
        await vi.waitFor(() => expect(authHeader).toHaveBeenCalled())
        stop.abort()
        expect(kindOf(await pending)).toBe('aborted')
        expect(speech.hits).toHaveLength(0)
    })

    test('T9: the time limit settles a clip whose sign-in never answers', async () => {
        setNodeLibrarySourceForTests({ origin: active.baseUrl, authHeader: () => new Promise<string>(() => {}) })
        const clip = createOpenAIClipAdapter({
            baseUrl: `${speech.origin}/v1`, model: 'tts-1', voice: 'nova', format: 'mp3', key: null, allowPrivate: false,
            viaServer: true, limits: { timeoutMs: 50 },
        })
        if (!clip.ok) throw new Error('adapter refused')
        expect(kindOf(await clip.adapter.start({ text: 'Hello.' }, new AbortController().signal))).toBe('timeout')
        expect(speech.hits).toHaveLength(0)
    })
})

describe('the browser route on a Node page', { timeout: 30_000 }, () => {
    test('T10: a connection without a route goes from the browser once, and a refused fetch is browser-unreachable', async () => {
        const result = await start(`${speech.origin}/v1`, {})
        expect(kindOf(result)).toBe('browser-unreachable')
        expect(direct).toEqual([`${speech.origin}/v1/audio/speech`])
        expect(proxied).toBe(0)
        expect(speech.hits).toHaveLength(0)
    })
})
