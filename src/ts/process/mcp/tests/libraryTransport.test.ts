// @vitest-environment node
/**
 * The workspace-server transport: origin pin, slot headers owned by the transport, flags on every request,
 * terminal close, late responses discarded.
 *
 * Real: `createLibraryTransport`, and `libraryNativeFetch` for the flag rows. MOCKED: `fetchNative` (its third
 * argument is asserted), the toggle store and the platform flag. A recording `fetch` seam stands in for
 * `libraryNativeFetch` everywhere else. Nothing here says anything about the native command.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    fetchNative: vi.fn(),
}))

vi.mock('src/ts/globalApi.svelte', () => ({
    fetchNative: h.fetchNative,
    globalFetch: vi.fn(),
}))
vi.mock('src/ts/network/privateNetworkConsent', () => ({
    getAllowPrivate: vi.fn(async () => false),
}))
vi.mock('src/ts/platform', () => ({
    isTauri: true,
}))

import { NativeDestinationError, type libraryNativeFetch } from 'src/ts/network/untrustedFetch'
import { createLibraryTransport, type LibrarySendInit, type TransportSlot } from '../libraryTransport'

const ORIGIN = 'https://mcp.example.invalid'
const URL_OK = `${ORIGIN}/mcp`

type SeamCall = { url: string, arg: Parameters<typeof libraryNativeFetch>[1], policy: Parameters<typeof libraryNativeFetch>[2] }

function recorder(reply: () => Promise<Response> = async () => new Response('{}')) {
    const calls: SeamCall[] = []
    const fetch = vi.fn(async (url: string, arg: SeamCall['arg'], policy: SeamCall['policy']) => {
        calls.push({ url, arg, policy })
        return reply()
    })
    return { calls, fetch: fetch as unknown as typeof libraryNativeFetch }
}

function deferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (error: unknown) => void
    const promise = new Promise<T>((res, rej) => {
        resolve = res
        reject = rej
    })
    return { promise, resolve, reject }
}

const post = (extra: Partial<LibrarySendInit> = {}): LibrarySendInit => ({ method: 'POST', body: '{}', ...extra })
const HEADER_SLOT: TransportSlot = { use: 'header', header: 'X-Api-Key', value: 'k-secret-value' }
const BEARER_SLOT: TransportSlot = { use: 'bearer', value: 'b-secret-value' }

beforeEach(() => {
    h.fetchNative.mockReset()
    h.fetchNative.mockImplementation(async () => new Response('{}'))
})

describe('T65 origin pin and header ownership', () => {
    test('another origin, userinfo and an unparsable address are refused with no fetch and no slot header', async () => {
        const { calls, fetch } = recorder()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [HEADER_SLOT], allowPrivate: async () => false }, { fetch, isTauri: true })
        for (const url of [
            'https://other.example.invalid/mcp',
            'https://user:pw@mcp.example.invalid/mcp',
            'https://user@mcp.example.invalid/mcp',
            'http://mcp.example.invalid/mcp',
            'https://mcp.example.invalid:8443/mcp',
            'not a url',
        ]) {
            await expect(transport.send(url, post())).rejects.toThrow()
        }
        expect(calls).toHaveLength(0)
        expect(transport.lastFailure()).toBe('origin-refused')
    })

    test('client-set headers named like a slot header or Authorization are replaced, others kept', async () => {
        const { calls, fetch } = recorder()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [HEADER_SLOT, BEARER_SLOT], allowPrivate: async () => false }, { fetch, isTauri: true })
        await transport.send(URL_OK, post({
            headers: { 'x-api-key': 'client-value', authorization: 'Bearer client', 'Content-Type': 'application/json', 'Mcp-Session-Id': 's1' },
        }))
        expect(calls[0].arg.headers).toEqual({
            'Content-Type': 'application/json',
            'Mcp-Session-Id': 's1',
            'X-Api-Key': 'k-secret-value',
            Authorization: 'Bearer b-secret-value',
        })
    })

    test('without slots a client Authorization header is still dropped', async () => {
        const { calls, fetch } = recorder()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false }, { fetch, isTauri: true })
        await transport.send(URL_OK, post({ headers: { Authorization: 'Bearer client', Accept: '*/*' } }))
        expect(calls[0].arg.headers).toEqual({ Accept: '*/*' })
    })

    test('only the four whitelisted fields reach the seam; interceptor and nativeReply never do', async () => {
        const { calls, fetch } = recorder()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false }, { fetch, isTauri: true })
        const init = { method: 'POST' as const, body: 'b', interceptor: 'x', nativeReply: {}, pumpProbe: {}, chatId: 'c' }
        await transport.send(URL_OK, init)
        expect(Object.keys(calls[0].arg).sort()).toEqual(['body', 'headers', 'method', 'signal'])
    })

    test('the sent URL is the checked, normalized href', async () => {
        const { calls, fetch } = recorder()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false }, { fetch, isTauri: true })
        await transport.send(`${ORIGIN}/x y`, post())
        expect(calls[0].url).toBe(`${ORIGIN}/x%20y`)
    })

    test('off Tauri send throws with no fetch', async () => {
        const { calls, fetch } = recorder()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false }, { fetch, isTauri: false })
        await expect(transport.send(URL_OK, post())).rejects.toThrow()
        expect(calls).toHaveLength(0)
    })
})

describe('T57 flags on every request', () => {
    test('a secret-less server sets sameOriginRedirects and no redactHeaders', async () => {
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => true }, { isTauri: true })
        await transport.send(URL_OK, post())
        const internal = h.fetchNative.mock.calls[0][2]
        expect(internal).toEqual({ nativePolicy: { allowPrivate: true, sameOriginRedirects: true } })
        expect('redactHeaders' in internal).toBe(false)
    })

    test('a secret-carrying server also names its slot headers and Authorization for the log', async () => {
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [HEADER_SLOT, BEARER_SLOT], allowPrivate: async () => false }, { isTauri: true })
        await transport.send(URL_OK, { method: 'GET' })
        const internal = h.fetchNative.mock.calls[0][2]
        expect(internal.nativePolicy).toEqual({ allowPrivate: false, sameOriginRedirects: true })
        expect([...internal.redactHeaders].sort()).toEqual(['Authorization', 'X-Api-Key'])
    })

    test('the private-network decision is read for each request', async () => {
        const { calls, fetch } = recorder()
        let allow = false
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => allow }, { fetch, isTauri: true })
        await transport.send(URL_OK, post())
        allow = true
        await transport.send(URL_OK, post())
        expect(calls.map((call) => call.policy.allowPrivate)).toEqual([false, true])
    })

    test('GET sends no body', async () => {
        const { calls, fetch } = recorder()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false }, { fetch, isTauri: true })
        await transport.send(URL_OK, { method: 'GET', body: 'ignored' })
        expect('body' in calls[0].arg).toBe(false)
    })
})

describe('T61 terminal close', () => {
    test('close while allowPrivate is pending: no request starts and the send rejects', async () => {
        const { calls, fetch } = recorder()
        const gate = deferred<boolean>()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [HEADER_SLOT], allowPrivate: () => gate.promise }, { fetch, isTauri: true })
        const pending = transport.send(URL_OK, post())
        transport.close()
        gate.resolve(true)
        await expect(pending).rejects.toThrow()
        expect(calls).toHaveLength(0)
        expect(transport.closed).toBe(true)
    })

    test('close during a pending initialize aborts its signal and discards the late response', async () => {
        const reply = deferred<Response>()
        const { calls, fetch } = recorder(() => reply.promise)
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false }, { fetch, isTauri: true })
        const pending = transport.send(URL_OK, post())
        await vi.waitFor(() => expect(calls).toHaveLength(1))
        expect(calls[0].arg.signal.aborted).toBe(false)
        transport.close()
        expect(calls[0].arg.signal.aborted).toBe(true)
        const cancel = vi.fn(async () => {})
        const late = new Response('{}')
        Object.defineProperty(late, 'body', { value: { cancel } })
        reply.resolve(late)
        await expect(pending).rejects.toThrow()
        expect(cancel).toHaveBeenCalledTimes(1)
        expect(transport.lastFailure()).toBe('closed')
    })

    test('after close no send starts, close is idempotent and nothing reopens', async () => {
        const { calls, fetch } = recorder()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false }, { fetch, isTauri: true })
        transport.close()
        transport.close()
        expect(transport.closedSignal.aborted).toBe(true)
        await expect(transport.send(URL_OK, post())).rejects.toThrow()
        await expect(transport.send(URL_OK, post())).rejects.toThrow()
        expect(calls).toHaveLength(0)
        expect(transport.closed).toBe(true)
    })

    test('a request whose response already arrived keeps its signal until close (an SSE stream)', async () => {
        const { calls, fetch } = recorder()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false }, { fetch, isTauri: true })
        await transport.send(URL_OK, { method: 'GET' })
        expect(calls[0].arg.signal.aborted).toBe(false)
        transport.close()
        expect(calls[0].arg.signal.aborted).toBe(true)
    })

    test('the client signal still aborts its own request', async () => {
        const { calls, fetch } = recorder()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false }, { fetch, isTauri: true })
        const own = new AbortController()
        await transport.send(URL_OK, post({ signal: own.signal }))
        own.abort()
        await vi.waitFor(() => expect(calls[0].arg.signal.aborted).toBe(true))
        expect(transport.closed).toBe(false)
    })
})

describe('failure classification', () => {
    test('401 records auth-required and returns the response', async () => {
        const { fetch } = recorder(async () => new Response('', { status: 401 }))
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false }, { fetch, isTauri: true })
        const response = await transport.send(URL_OK, post())
        expect(response.status).toBe(401)
        expect(transport.lastFailure()).toBe('auth-required')
    })

    test('redirect-refused, blocked-private and other errors are recorded and rethrown', async () => {
        for (const [error, kind] of [
            [new NativeDestinationError('redirect-refused', 'evil.invalid', 'x'), 'redirect-refused'],
            [new NativeDestinationError('blocked-private', '10.0.0.1', 'x'), 'blocked-private'],
            [new Error('boom'), 'network'],
        ] as const) {
            const { fetch } = recorder(async () => { throw error })
            const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false }, { fetch, isTauri: true })
            await expect(transport.send(URL_OK, post())).rejects.toBe(error)
            expect(transport.lastFailure()).toBe(kind)
        }
    })

    test('a clean transport reports no failure', () => {
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false }, { isTauri: true })
        expect(transport.lastFailure()).toBeNull()
    })
})
