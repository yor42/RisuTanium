// @vitest-environment node
/**
 * The Node-page sender of workspace-server requests (`nodeLibraryFetch`, reached through `libraryNativeFetch`) and the
 * availability of its route (`nodeLibraryAvailable`).
 *
 * Real: the sender, `assertNoSecretRef`, `attachFetchLogResponse`, `NativeDestinationError`.
 * MOCKED: the `fetch` it sends with (the source seam, a recording fake), the platform flags, `nodeCaps` and the server
 * auth header, `fetchNative` (never reached on a Node page) and `addFetchLog` (its masking is the global API's own
 * rule; here the call's arguments are what is proven). A pass says nothing about the real server: the fixture file
 * `nodeLibrarySender.test.ts` does.
 *
 * Classes: NR rows fail without the Node route; CG rows pass with and without it.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const plat = vi.hoisted(() => ({ isTauri: false, isNodeServer: true }))
const caps = vi.hoisted(() => ({
    value: { ok: true, workspace: true, libraryProxy: true, privateProxy: false, serverClockOffset: 0 } as {
        ok: boolean, workspace: boolean, libraryProxy: boolean, privateProxy: boolean, serverClockOffset: number,
    },
    fail: false,
}))
const auth = vi.hoisted(() => ({
    header: vi.fn(async () => 'runner-auth'),
    proxyAuth: vi.fn(async () => 'proxy-auth'),
}))
const logs = vi.hoisted(() => ({
    calls: [] as Array<{ arg: Record<string, unknown>, entry: { success: boolean, response: string, status?: number } }>,
}))
const fetchNative = vi.hoisted(() => vi.fn())

vi.mock('src/ts/platform', () => ({
    get isTauri() { return plat.isTauri },
    get isNodeServer() { return plat.isNodeServer },
}))
vi.mock('src/ts/storage/nodeStorage', () => ({
    nodeCaps: async () => {
        if (caps.fail) {
            throw new Error('caps failed')
        }
        return caps.value
    },
    nodeServerAuthHeader: auth.header,
    getNodeServerProxyAuth: auth.proxyAuth,
}))
vi.mock('src/ts/globalApi.svelte', () => ({
    fetchNative,
    globalFetch: vi.fn(),
    addFetchLog: vi.fn((arg: Record<string, unknown>) => {
        const entry = { success: true, response: 'Streamed Fetch' as string, status: undefined as number | undefined }
        logs.calls.push({ arg, entry })
        return entry
    }),
    fetchLogRedactor: () => (_field: string, text: string) => text,
}))
vi.mock('src/ts/network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => false) }))

import { SecretRefError } from 'src/ts/secretRef'
import {
    libraryNativeFetch, NativeDestinationError, NODE_LIBRARY_GET_STREAMS, nodeLibraryAvailable, nodeLibraryFetch, NodeProxyRefusal,
    setNodeLibrarySourceForTests,
} from '../untrustedFetch'

type Sent = { url: string, init: RequestInit }

const MARK = 'risu-proxy-error'
const UPSTREAM = 'https://mcp.example.invalid/mcp'
const policy = { allowPrivate: false }

const sent: Sent[] = []
let handler: (call: Sent) => Response | Promise<Response> = () => new Response('ok', { status: 200 })

function install(origin = ''): void {
    setNodeLibrarySourceForTests({
        origin,
        authHeader: async () => 'page-auth',
        fetch: async (url, init) => {
            const call = { url, init }
            sent.push(call)
            return await handler(call)
        },
    })
}

const headersOf = (call: Sent): Record<string, string> => call.init.headers as Record<string, string>
const get = (url = UPSTREAM, signal: AbortSignal = new AbortController().signal) => nodeLibraryFetch(url, { method: 'GET', headers: {}, signal }, policy)
const post = (body: string, headers: Record<string, string> = {}) => nodeLibraryFetch(UPSTREAM, { method: 'POST', headers, body, signal: new AbortController().signal }, policy)

/** Whether a GET is admitted right now, without keeping its slot: the probe address answers an empty body. */
async function probe(): Promise<'sent' | 'refused'> {
    try {
        await get('https://probe.example.invalid/p')
        return 'sent'
    } catch (error) {
        if (error instanceof Error && error.message.includes('Too many')) {
            return 'refused'
        }
        throw error
    }
}

function openStream(): Response {
    return new Response(new ReadableStream<Uint8Array>({ start() {} }), { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

beforeEach(() => {
    plat.isTauri = false
    plat.isNodeServer = true
    caps.value = { ok: true, workspace: true, libraryProxy: true, privateProxy: false, serverClockOffset: 0 }
    caps.fail = false
    sent.length = 0
    logs.calls.length = 0
    fetchNative.mockReset()
    auth.header.mockClear()
    auth.proxyAuth.mockClear()
    handler = (call) => (call.url.includes('/proxy-library') && decodeURIComponent(headersOf(call)['risu-url']).includes('probe.example.invalid')
        ? new Response(null, { status: 200 })
        : new Response('ok', { status: 200 }))
    install()
})

afterEach(() => {
    setNodeLibrarySourceForTests()
    vi.unstubAllGlobals()
})

describe('M2-T1 request shape', () => {
    test('a POST goes to /proxy-library with the encoded address and headers, the page auth and the body bytes', async () => {
        install('https://page.example.invalid')
        const response = await post('{"jsonrpc":"2.0","id":1}', { 'X-Key': 'slot-value', 'Content-Type': 'application/json' })
        expect(await response.text()).toBe('ok')
        expect(sent).toHaveLength(1)
        const call = sent[0]
        expect(call.url).toBe('https://page.example.invalid/proxy-library')
        expect(call.init.method).toBe('POST')
        expect(call.init.redirect).toBe('error')
        expect(call.init.cache).toBe('no-store')
        const headers = headersOf(call)
        expect(decodeURIComponent(headers['risu-url'])).toBe(UPSTREAM)
        expect(JSON.parse(decodeURIComponent(headers['risu-header']))).toEqual({ 'X-Key': 'slot-value', 'Content-Type': 'application/json' })
        expect(headers['risu-auth']).toBe('page-auth')
        expect(headers['content-type']).toBe('application/octet-stream')
        expect(Object.keys(headers).sort()).toEqual(['content-type', 'risu-auth', 'risu-header', 'risu-url'])
        expect(new TextDecoder().decode(call.init.body as Uint8Array)).toBe('{"jsonrpc":"2.0","id":1}')
    })

    test('a POST body travels as its UTF-8 bytes', async () => {
        await post('café \u{1F600}')
        expect([...(sent[0].init.body as Uint8Array)]).toEqual([...new TextEncoder().encode('café \u{1F600}')])
    })

    test('a GET carries no body and no content type', async () => {
        const response = await get()
        await response.text()
        const call = sent[0]
        expect(call.init.method).toBe('GET')
        expect(call.init.body).toBeUndefined()
        expect(headersOf(call)['content-type']).toBeUndefined()
        expect(headersOf(call)['risu-auth']).toBe('page-auth')
    })

    test('a percent sequence in a header value and in the address arrives at the upstream unchanged', async () => {
        const response = await nodeLibraryFetch(`${UPSTREAM}?q=a%26b`, { method: 'POST', headers: { 'X-Key': 'a%41b' }, body: '', signal: new AbortController().signal }, policy)
        await response.text()
        // The server decodes each proxy header once; a value sent unencoded would lose its escapes.
        expect(headersOf(sent[0])['risu-url']).toBe(encodeURIComponent(`${UPSTREAM}?q=a%26b`))
        expect(headersOf(sent[0])['risu-header']).toBe(encodeURIComponent(JSON.stringify({ 'X-Key': 'a%41b' })))
        expect(decodeURIComponent(headersOf(sent[0])['risu-url'])).toBe(`${UPSTREAM}?q=a%26b`)
        expect(JSON.parse(decodeURIComponent(headersOf(sent[0])['risu-header']))).toEqual({ 'X-Key': 'a%41b' })
    })

    test('a URL fragment is dropped before the check and the send', async () => {
        const response = await nodeLibraryFetch(`${UPSTREAM}?a=1#frag?k=\${RISU_X_KEY}`, { method: 'POST', headers: {}, body: '', signal: new AbortController().signal }, policy)
        await response.text()
        expect(sent).toHaveLength(1)
        expect(decodeURIComponent(headersOf(sent[0])['risu-url'])).toBe(`${UPSTREAM}?a=1`)
    })

    test('the proxy headers are serialized from what the check saw, whatever a caller does while the auth is awaited', async () => {
        let release = () => {}
        setNodeLibrarySourceForTests({
            authHeader: () => new Promise<string>((resolve) => { release = () => resolve('slow-auth') }),
            fetch: async (url, init) => { sent.push({ url, init }); return new Response('ok') },
        })
        const headers: Record<string, string> = { 'X-Key': 'checked' }
        const pending = nodeLibraryFetch(UPSTREAM, { method: 'POST', headers, body: '', signal: new AbortController().signal }, policy)
        await vi.waitFor(() => expect(logs.calls).toHaveLength(1))
        headers['X-Key'] = '${RISU_X_KEY}'
        release()
        await (await pending).text()
        expect(JSON.parse(decodeURIComponent(headersOf(sent[0])['risu-header']))).toEqual({ 'X-Key': 'checked' })
    })
})

describe('M2-T1 answers', () => {
    test.each([
        ['PROXY_DESTINATION_BLOCKED', 'blocked-private', 403],
        ['PROXY_REDIRECT_CROSS_ORIGIN', 'redirect-refused', 502],
    ] as const)('the mark %s is a %s refusal that names the host and carries no body', async (mark, kind, status) => {
        handler = () => new Response(`{"leak":"upstream-body-secret"}`, { status, headers: { [MARK]: mark } })
        const error = await get('https://private.example.invalid:8443/mcp').catch((reason: unknown) => reason)
        expect(error).toBeInstanceOf(NativeDestinationError)
        expect((error as NativeDestinationError).kind).toBe(kind)
        expect((error as NativeDestinationError).host).toBe('private.example.invalid')
        expect((error as Error).message).toBe(mark)
        expect((error as Error).message).not.toContain('upstream-body-secret')
    })

    test.each([
        ['PROXY_UPSTREAM_UNREACHABLE', 502],
        ['PROXY_REDIRECT_INVALID', 502],
        ['PROXY_TIMEOUT', 504],
        ['PROXY_REQUEST_INVALID', 400],
        ['SECRET_REF_UNAVAILABLE', 400],
    ])('the mark %s is a plain Error, never a destination refusal', async (mark, status) => {
        handler = () => new Response('body', { status, headers: { [MARK]: mark } })
        const error = await post('{}').catch((reason: unknown) => reason)
        expect(error).toBeInstanceOf(Error)
        expect(error).not.toBeInstanceOf(NativeDestinationError)
        expect(error).toBeInstanceOf(NodeProxyRefusal)
        expect((error as NodeProxyRefusal).mark).toBe(mark)
        expect((error as Error).message).toBe(`MCP proxy refused the request: ${mark}`)
        expect((error as Error).message).toContain(mark)
        expect((error as Error).message).not.toContain('body')
    })

    test('a mark that is not a server code is never echoed', async () => {
        handler = () => new Response('', { status: 502, headers: { [MARK]: 'x'.repeat(500) } })
        const error = await post('{}').catch((reason: unknown) => reason)
        expect((error as Error).message).not.toContain('xxxx')
    })

    test('the mark, not the status, decides the refusal kind', async () => {
        handler = () => new Response('', { status: 403, headers: { [MARK]: 'PROXY_REQUEST_INVALID' } })
        expect(await post('{}').catch((reason: unknown) => reason)).not.toBeInstanceOf(NativeDestinationError)
        handler = () => new Response('', { status: 502, headers: { [MARK]: 'PROXY_DESTINATION_BLOCKED' } })
        const blocked = await post('{}').catch((reason: unknown) => reason)
        expect((blocked as NativeDestinationError).kind).toBe('blocked-private')
    })

    test.each([403, 404, 400, 429])('an unmarked %i is the upstream answer, returned as a Response with its body', async (status) => {
        handler = () => new Response(`upstream said ${status}`, { status })
        const response = await post('{}')
        expect(response.status).toBe(status)
        expect(await response.text()).toBe(`upstream said ${status}`)
    })

    test('the refused body is cancelled', async () => {
        let cancelled = false
        handler = () => new Response(new ReadableStream<Uint8Array>({ start() {}, cancel() { cancelled = true } }), { status: 403, headers: { [MARK]: 'PROXY_DESTINATION_BLOCKED' } })
        await post('{}').catch(() => undefined)
        await vi.waitFor(() => expect(cancelled).toBe(true))
    })
})

describe('M2-T1 fetch log', () => {
    test('the entry holds the upstream headers with the redaction list, never the proxy headers', async () => {
        const response = await nodeLibraryFetch(UPSTREAM, { method: 'POST', headers: { 'X-Key': 'slot-value' }, body: '{}', signal: new AbortController().signal }, { allowPrivate: false, redactHeaders: ['X-Key'] })
        await response.text()
        expect(logs.calls).toHaveLength(1)
        const { arg, entry } = logs.calls[0]
        expect(arg.headers).toEqual({ 'X-Key': 'slot-value' })
        expect(arg.redactHeaders).toEqual(['X-Key'])
        expect(arg.url).toBe(UPSTREAM)
        expect(JSON.stringify(arg)).not.toContain('page-auth')
        expect(JSON.stringify(arg)).not.toContain('risu-')
        expect(entry.success).toBe(true)
        expect(entry.response).toBe('ok')
    })

    test('log:false writes no entry', async () => {
        const response = await nodeLibraryFetch(UPSTREAM, { method: 'POST', headers: {}, body: '{}', signal: new AbortController().signal }, { allowPrivate: false, log: false })
        await response.text()
        expect(logs.calls).toHaveLength(0)
    })

    test('a marked refusal is logged as failed with its code', async () => {
        handler = () => new Response('', { status: 403, headers: { [MARK]: 'PROXY_DESTINATION_BLOCKED' } })
        await post('{}').catch(() => undefined)
        expect(logs.calls[0].entry.success).toBe(false)
        expect(logs.calls[0].entry.response).toBe('PROXY_DESTINATION_BLOCKED')
        expect(logs.calls[0].entry.status).toBe(403)
    })
})

describe('M2-T2 routing and availability', () => {
    const nativeArg = () => ({ method: 'POST' as const, headers: {}, body: '{}', signal: new AbortController().signal })

    test('a Node page sends through the sender and never reaches fetchNative', async () => {
        const response = await libraryNativeFetch(UPSTREAM, nativeArg(), policy)
        await response.text()
        expect(sent).toHaveLength(1)
        expect(fetchNative).not.toHaveBeenCalled()
    })

    test('guard: a Tauri page reaches fetchNative only', async () => {
        plat.isTauri = true
        plat.isNodeServer = false
        fetchNative.mockResolvedValue(new Response('native'))
        const response = await libraryNativeFetch(UPSTREAM, nativeArg(), policy)
        expect(await response.text()).toBe('native')
        expect(sent).toHaveLength(0)
        expect(fetchNative).toHaveBeenCalledTimes(1)
    })

    test('guard: a plain web page reaches fetchNative only', async () => {
        plat.isNodeServer = false
        fetchNative.mockResolvedValue(new Response('native'))
        await libraryNativeFetch(UPSTREAM, nativeArg(), policy)
        expect(sent).toHaveLength(0)
        expect(fetchNative).toHaveBeenCalledTimes(1)
    })

    test('available on a Node page whose server offers the route', async () => {
        expect(await nodeLibraryAvailable()).toBe(true)
    })

    test('not available without the route, with an older server, or when the caps read fails', async () => {
        caps.value = { ...caps.value, libraryProxy: false }
        expect(await nodeLibraryAvailable()).toBe(false)
        caps.value = { ok: false, workspace: false, libraryProxy: false, privateProxy: false, serverClockOffset: 0 }
        expect(await nodeLibraryAvailable()).toBe(false)
        caps.fail = true
        expect(await nodeLibraryAvailable()).toBe(false)
    })

    test('guard: a plain web page is never available, even when a caps source claims the route', async () => {
        plat.isNodeServer = false
        expect(await nodeLibraryAvailable()).toBe(false)
    })

    test('guard: a Tauri page is never available', async () => {
        plat.isTauri = true
        plat.isNodeServer = false
        expect(await nodeLibraryAvailable()).toBe(false)
    })
})

describe('M2-T6 the reference tripwire', () => {
    test.each([
        ['a header value', { 'X-Key': '${RISU_X_KEY}' }, UPSTREAM],
        ['a bearer value', { Authorization: 'Bearer ${RISU_X_KEY}' }, UPSTREAM],
        ['a query value', {}, `${UPSTREAM}?k=\${RISU_X_KEY}`],
    ])('%s with a reference throws inRequest before anything is built or sent', async (_name, headers, url) => {
        const error = await nodeLibraryFetch(url, { method: 'POST', headers, body: '', signal: new AbortController().signal }, policy).catch((reason: unknown) => reason)
        expect(error).toBeInstanceOf(SecretRefError)
        expect((error as SecretRefError).kind).toBe('inRequest')
        expect(sent).toHaveLength(0)
        expect(logs.calls).toHaveLength(0)
        expect(auth.header).not.toHaveBeenCalled()
    })

    test('a GET refused by the tripwire takes no stream slot', async () => {
        for (let attempt = 0; attempt < NODE_LIBRARY_GET_STREAMS + 2; attempt++) {
            await nodeLibraryFetch(`${UPSTREAM}?k=\${RISU_X_KEY}`, { method: 'GET', headers: {}, signal: new AbortController().signal }, policy).catch(() => undefined)
        }
        expect(await probe()).toBe('sent')
    })
})

describe('M2-T7 the legacy stream bound', () => {
    test('two GETs open, the third is refused with nothing sent, and a POST still goes', async () => {
        handler = () => openStream()
        await get('https://a.example.invalid/sse')
        await get('https://b.example.invalid/sse')
        expect(sent).toHaveLength(2)
        const error = await get('https://c.example.invalid/sse').catch((reason: unknown) => reason)
        expect(error).toBeInstanceOf(Error)
        expect((error as Error).message).toContain('Too many')
        expect(error).not.toBeInstanceOf(NativeDestinationError)
        expect(sent).toHaveLength(2)
        handler = () => new Response('ok')
        const response = await post('{}')
        expect(await response.text()).toBe('ok')
        expect(sent).toHaveLength(3)
    })

    test('three GETs started together without awaiting: exactly one is refused and two are sent', async () => {
        handler = () => openStream()
        const outcomes = await Promise.all(['a', 'b', 'c'].map((name) => get(`https://${name}.example.invalid/sse`).then(
            () => 'sent' as const,
            (reason: unknown) => (reason instanceof Error && reason.message.includes('Too many') ? 'refused' as const : Promise.reject(reason)),
        )))
        expect(outcomes.filter((outcome) => outcome === 'refused')).toHaveLength(1)
        expect(outcomes.filter((outcome) => outcome === 'sent')).toHaveLength(NODE_LIBRARY_GET_STREAMS)
        expect(sent).toHaveLength(NODE_LIBRARY_GET_STREAMS)
    })

    test('POSTs are never counted', async () => {
        handler = () => openStream()
        for (let index = 0; index < NODE_LIBRARY_GET_STREAMS + 3; index++) {
            await post('{}')
        }
        expect(sent).toHaveLength(NODE_LIBRARY_GET_STREAMS + 3)
        expect(await probe()).toBe('sent')
    })

    async function fill(): Promise<{ first: Response, firstSignal: AbortController }> {
        handler = (call) => (decodeURIComponent(headersOf(call)['risu-url']).includes('probe.example.invalid') ? new Response(null) : openStream())
        const firstSignal = new AbortController()
        const first = await get('https://a.example.invalid/sse', firstSignal.signal)
        await get('https://b.example.invalid/sse')
        expect(await probe()).toBe('refused')
        return { first, firstSignal }
    }

    test('reading the body to its end frees the slot', async () => {
        handler = (call) => (decodeURIComponent(headersOf(call)['risu-url']).includes('probe.example.invalid') ? new Response(null) : new Response('data: x\n\n'))
        const done = await get('https://a.example.invalid/sse')
        await get('https://b.example.invalid/sse')
        expect(await probe()).toBe('refused')
        await done.text()
        expect(await probe()).toBe('sent')
    })

    test('cancelling the body frees the slot', async () => {
        const { first } = await fill()
        await first.body?.cancel()
        expect(await probe()).toBe('sent')
    })

    test('an abort after the head frees the slot, though nobody reads the body', async () => {
        const { firstSignal } = await fill()
        firstSignal.abort()
        expect(await probe()).toBe('sent')
    })

    test('an abort before the head frees the slot', async () => {
        handler = (call) => {
            if (decodeURIComponent(headersOf(call)['risu-url']).includes('probe.example.invalid')) {
                return new Response(null)
            }
            const signal = call.init.signal
            return new Promise<Response>((_resolve, reject) => {
                signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
            })
        }
        const controller = new AbortController()
        const pending = get('https://a.example.invalid/sse', controller.signal).catch(() => 'rejected')
        const other = get('https://b.example.invalid/sse', new AbortController().signal).catch(() => 'rejected')
        await vi.waitFor(() => expect(sent).toHaveLength(2))
        expect(await probe()).toBe('refused')
        controller.abort()
        expect(await pending).toBe('rejected')
        expect(await probe()).toBe('sent')
        void other
    })

    test('an already aborted signal takes no slot', async () => {
        const controller = new AbortController()
        controller.abort()
        handler = () => { throw new Error('aborted') }
        await get('https://a.example.invalid/sse', controller.signal).catch(() => undefined)
        handler = () => new Response(null)
        for (let index = 0; index < NODE_LIBRARY_GET_STREAMS + 1; index++) {
            expect(await probe()).toBe('sent')
        }
    })

    test('a rejected fetch frees the slot', async () => {
        handler = () => { throw new TypeError('network down') }
        for (let index = 0; index < NODE_LIBRARY_GET_STREAMS + 2; index++) {
            await get('https://a.example.invalid/sse').catch(() => undefined)
        }
        handler = () => new Response(null)
        expect(await probe()).toBe('sent')
    })

    test('an answer without a body frees the slot', async () => {
        handler = () => new Response(null, { status: 200 })
        for (let index = 0; index < NODE_LIBRARY_GET_STREAMS + 2; index++) {
            await get('https://a.example.invalid/sse')
        }
        expect(await probe()).toBe('sent')
    })

    test('a marked refusal on a GET frees the slot at once', async () => {
        handler = () => new Response('', { status: 504, headers: { [MARK]: 'PROXY_TIMEOUT' } })
        for (let index = 0; index < NODE_LIBRARY_GET_STREAMS + 2; index++) {
            await get('https://a.example.invalid/sse').catch(() => undefined)
        }
        handler = () => new Response(null)
        expect(await probe()).toBe('sent')
    })

    test('a failing auth read after the slot was taken frees it', async () => {
        setNodeLibrarySourceForTests({ authHeader: async () => { throw new Error('auth failed') }, fetch: async (url, init) => { sent.push({ url, init }); return new Response(null) } })
        for (let index = 0; index < NODE_LIBRARY_GET_STREAMS + 2; index++) {
            await get('https://a.example.invalid/sse').catch(() => undefined)
        }
        install()
        handler = () => new Response(null)
        expect(await probe()).toBe('sent')
    })

    test('a body that errors mid-stream frees its slot when the read rejects', async () => {
        handler = (call) => (decodeURIComponent(headersOf(call)['risu-url']).includes('probe.example.invalid')
            ? new Response(null)
            : new Response(new ReadableStream<Uint8Array>({ pull(controller) { controller.error(new Error('cut')) } }), { status: 200 }))
        const first = await get('https://a.example.invalid/sse')
        await get('https://b.example.invalid/sse')
        expect(await probe()).toBe('refused')
        await first.text().catch(() => undefined)
        expect(await probe()).toBe('sent')
    })

    test('an already aborted signal keeps no slot even when the fetch ignores the signal and answers', async () => {
        const controller = new AbortController()
        controller.abort()
        handler = (call) => (decodeURIComponent(headersOf(call)['risu-url']).includes('probe.example.invalid') ? new Response(null) : openStream())
        await get('https://a.example.invalid/sse', controller.signal)
        await get('https://b.example.invalid/sse')
        expect(await probe()).toBe('sent')
    })

    test('an abort followed by a cancel of the same stream frees one slot only', async () => {
        const { first, firstSignal } = await fill()
        firstSignal.abort()
        await first.body?.cancel().catch(() => undefined)
        handler = (call) => (decodeURIComponent(headersOf(call)['risu-url']).includes('probe.example.invalid') ? new Response(null) : openStream())
        await get('https://c.example.invalid/sse')
        const error = await get('https://d.example.invalid/sse').catch((reason: unknown) => reason)
        expect((error as Error).message).toContain('Too many')
    })
})

describe('M2-T10 the runner page path', () => {
    test('the default auth is the server auth header of the page, and never the proxy auth that writes storage', async () => {
        setNodeLibrarySourceForTests({ fetch: async (url, init) => { sent.push({ url, init }); return new Response('ok') } })
        await (await post('{}')).text()
        expect(auth.header).toHaveBeenCalledTimes(1)
        expect(auth.proxyAuth).not.toHaveBeenCalled()
        expect(headersOf(sent[0])['risu-auth']).toBe('runner-auth')
    })

    test('no failure path asks the user anything', async () => {
        const ask = { alert: vi.fn(), prompt: vi.fn(), confirm: vi.fn() }
        vi.stubGlobal('alert', ask.alert)
        vi.stubGlobal('prompt', ask.prompt)
        vi.stubGlobal('confirm', ask.confirm)
        const marks = ['PROXY_DESTINATION_BLOCKED', 'PROXY_REDIRECT_CROSS_ORIGIN', 'PROXY_UPSTREAM_UNREACHABLE', 'PROXY_TIMEOUT']
        for (const mark of marks) {
            handler = () => new Response('', { status: 502, headers: { [MARK]: mark } })
            await post('{}').catch(() => undefined)
        }
        handler = () => { throw new TypeError('down') }
        await post('{}').catch(() => undefined)
        await post('{}', { 'X-Key': '${RISU_X_KEY}' }).catch(() => undefined)
        handler = () => new Response(null)
        for (let index = 0; index < NODE_LIBRARY_GET_STREAMS; index++) {
            await get('https://a.example.invalid/sse')
        }
        handler = () => openStream()
        await get('https://a.example.invalid/sse')
        await get('https://b.example.invalid/sse')
        await get('https://c.example.invalid/sse').catch(() => undefined)
        expect(ask.alert).not.toHaveBeenCalled()
        expect(ask.prompt).not.toHaveBeenCalled()
        expect(ask.confirm).not.toHaveBeenCalled()
    })
})
