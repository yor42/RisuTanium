// @vitest-environment node
/**
 * The transport's OAuth bearer source: the token the transport attaches, the single retry after a 401, the
 * fail-closed paths and the terminal close.
 *
 * Real: `createLibraryTransport` and `libraryNativeFetch`. MOCKED: `fetchNative`, the toggle store and the
 * platform flag. A recording `fetch` seam stands in for `libraryNativeFetch` where the policy is not the subject.
 * The bearer source is a hand-written fake: the owner that implements it is a separate module.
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

import type { libraryNativeFetch } from 'src/ts/network/untrustedFetch'
import { createLibraryTransport, type BearerOutcome, type BearerSource, type LibrarySendInit } from '../libraryTransport'

const ORIGIN = 'https://mcp.example.invalid'
const URL_OK = `${ORIGIN}/mcp`

type SeamCall = { url: string, arg: Parameters<typeof libraryNativeFetch>[1], policy: Parameters<typeof libraryNativeFetch>[2] }

function recorder(replies: (() => Promise<Response>)[] = []) {
    const calls: SeamCall[] = []
    const fetch = vi.fn(async (url: string, arg: SeamCall['arg'], policy: SeamCall['policy']) => {
        calls.push({ url, arg, policy })
        const next = replies[calls.length - 1]
        return next ? next() : new Response('{}')
    })
    return { calls, fetch: fetch as unknown as typeof libraryNativeFetch }
}

function deferred<T>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((res) => {
        resolve = res
    })
    return { promise, resolve }
}

function source(overrides: Partial<BearerSource> = {}) {
    const current = vi.fn(async (_signal: AbortSignal): Promise<BearerOutcome> => ({ token: 't1' }))
    const renew = vi.fn(async (_stale: string, _signal: AbortSignal): Promise<BearerOutcome> => ({ token: 't2' }))
    const markProven = vi.fn((_token: string) => {})
    return { current, renew, markProven, bearer: { current, renew, markProven, ...overrides } as BearerSource }
}

const post = (extra: Partial<LibrarySendInit> = {}): LibrarySendInit => ({ method: 'POST', body: '{"a":1}', ...extra })
const unauthorized = () => Promise.resolve(new Response('', { status: 401 }))
const ok = () => Promise.resolve(new Response('{}', { status: 200 }))

beforeEach(() => {
    h.fetchNative.mockReset()
    h.fetchNative.mockImplementation(async () => new Response('{}'))
})

describe('B1 the bearer source supplies the Authorization header', () => {
    test('attaches Bearer <token>, strips the caller Authorization and keeps other headers', async () => {
        const { calls, fetch } = recorder()
        const { bearer, current } = source()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false, bearer }, { fetch, isTauri: true })
        await transport.send(URL_OK, post({ headers: { authorization: 'Bearer client', 'Mcp-Session-Id': 's1' } }))
        expect(calls[0].arg.headers).toEqual({ 'Mcp-Session-Id': 's1', Authorization: 'Bearer t1' })
        expect(current).toHaveBeenCalledTimes(1)
        expect(current.mock.calls[0][0]).toBe(transport.closedSignal)
    })

    test('a current() failure sends nothing and records its kind', async () => {
        for (const fail of ['auth-required', 'secret-unavailable'] as const) {
            const { calls, fetch } = recorder()
            const { bearer } = source({ current: async () => ({ fail }) })
            const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false, bearer }, { fetch, isTauri: true })
            await expect(transport.send(URL_OK, post())).rejects.toThrow()
            expect(calls).toHaveLength(0)
            expect(transport.lastFailure()).toBe(fail)
        }
    })

    test('a current() that throws sends nothing and records auth-required', async () => {
        const { calls, fetch } = recorder()
        const { bearer } = source({ current: async () => { throw new Error('boom') } })
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false, bearer }, { fetch, isTauri: true })
        await expect(transport.send(URL_OK, post())).rejects.toThrow()
        expect(calls).toHaveLength(0)
        expect(transport.lastFailure()).toBe('auth-required')
    })

    test('the origin check runs before the source is asked', async () => {
        const { calls, fetch } = recorder()
        const { bearer, current } = source()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false, bearer }, { fetch, isTauri: true })
        await expect(transport.send('https://other.example.invalid/mcp', post())).rejects.toThrow()
        expect(calls).toHaveLength(0)
        expect(current).not.toHaveBeenCalled()
    })

    test('the first non-401 answer reports the token as proven', async () => {
        const { fetch } = recorder()
        const { bearer, markProven } = source()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false, bearer }, { fetch, isTauri: true })
        await transport.send(URL_OK, post())
        expect(markProven).toHaveBeenCalledWith('t1')
    })
})

describe('B2 one renewal after a 401', () => {
    test('a different token resends the same body once and proves the new token', async () => {
        const { calls, fetch } = recorder([unauthorized, ok])
        const { bearer, renew, markProven } = source()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false, bearer }, { fetch, isTauri: true })
        const response = await transport.send(URL_OK, post())
        expect(response.status).toBe(200)
        expect(calls.map((call) => call.arg.headers['Authorization'])).toEqual(['Bearer t1', 'Bearer t2'])
        expect(calls[1].arg.body).toBe('{"a":1}')
        expect(renew).toHaveBeenCalledTimes(1)
        expect(renew.mock.calls[0][0]).toBe('t1')
        expect(markProven).toHaveBeenCalledTimes(1)
        expect(markProven).toHaveBeenCalledWith('t2')
    })

    test('a second 401 is returned with no third send and records auth-required', async () => {
        const { calls, fetch } = recorder([unauthorized, unauthorized, ok])
        const { bearer, renew, markProven } = source()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false, bearer }, { fetch, isTauri: true })
        const response = await transport.send(URL_OK, post())
        expect(response.status).toBe(401)
        expect(calls).toHaveLength(2)
        expect(renew).toHaveBeenCalledTimes(1)
        expect(markProven).not.toHaveBeenCalled()
        expect(transport.lastFailure()).toBe('auth-required')
    })

    test('the same token back from renew means no resend', async () => {
        const { calls, fetch } = recorder([unauthorized])
        const renewSame = vi.fn(async (_stale: string, _signal: AbortSignal): Promise<BearerOutcome> => ({ token: 't1' }))
        const { bearer } = source({ renew: renewSame })
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false, bearer }, { fetch, isTauri: true })
        const response = await transport.send(URL_OK, post())
        expect(response.status).toBe(401)
        expect(calls).toHaveLength(1)
        expect(renewSame).toHaveBeenCalledTimes(1)
        expect(renewSame).toHaveBeenCalledWith('t1', expect.anything())
        expect(transport.lastFailure()).toBe('auth-required')
    })

    test('a renew failure returns the 401 and records the failure kind', async () => {
        for (const fail of ['auth-required', 'secret-unavailable'] as const) {
            const { calls, fetch } = recorder([unauthorized])
            const { bearer } = source({ renew: async () => ({ fail }) })
            const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false, bearer }, { fetch, isTauri: true })
            const response = await transport.send(URL_OK, post())
            expect(response.status).toBe(401)
            expect(calls).toHaveLength(1)
            expect(transport.lastFailure()).toBe(fail)
        }
    })

    test('a transport with no bearer source never renews and never resends on a 401', async () => {
        const { calls, fetch } = recorder([unauthorized])
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [{ use: 'bearer', value: 'own' }], allowPrivate: async () => false }, { fetch, isTauri: true })
        const response = await transport.send(URL_OK, post())
        expect(response.status).toBe(401)
        expect(calls).toHaveLength(1)
        expect(transport.lastFailure()).toBe('auth-required')
    })
})

describe('B3 the log mask', () => {
    test('a bearer source alone puts Authorization in redactHeaders', async () => {
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false, bearer: source().bearer }, { isTauri: true })
        await transport.send(URL_OK, post())
        const internal = h.fetchNative.mock.calls[0][2]
        expect(internal.nativePolicy).toEqual({ allowPrivate: false, sameOriginRedirects: true })
        expect(internal.redactHeaders).toEqual(['Authorization'])
    })

    test('a bearer source next to a bearer slot lists Authorization once', async () => {
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [{ use: 'bearer', value: 'own' }], allowPrivate: async () => false, bearer: source().bearer }, { isTauri: true })
        await transport.send(URL_OK, { method: 'GET' })
        expect(h.fetchNative.mock.calls[0][2].redactHeaders).toEqual(['Authorization'])
    })
})

describe('B5 terminal close with a bearer source', () => {
    test('close while current() is pending: no send, the source is not asked again', async () => {
        const { calls, fetch } = recorder()
        const gate = deferred<BearerOutcome>()
        const { bearer, renew, markProven } = source({ current: vi.fn(() => gate.promise) })
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false, bearer }, { fetch, isTauri: true })
        const pending = transport.send(URL_OK, post())
        await vi.waitFor(() => expect(bearer.current).toHaveBeenCalledTimes(1))
        transport.close()
        gate.resolve({ token: 'late' })
        await expect(pending).rejects.toThrow()
        expect(calls).toHaveLength(0)
        expect(renew).not.toHaveBeenCalled()
        expect(markProven).not.toHaveBeenCalled()
        expect(bearer.current).toHaveBeenCalledTimes(1)
        expect(transport.lastFailure()).toBe('closed')
    })

    test('close while current() never settles still ends the send', async () => {
        const { calls, fetch } = recorder()
        const { bearer } = source({ current: () => new Promise<BearerOutcome>(() => {}) })
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false, bearer }, { fetch, isTauri: true })
        const pending = transport.send(URL_OK, post())
        transport.close()
        await expect(pending).rejects.toThrow()
        expect(calls).toHaveLength(0)
    })

    test('close while renew() is pending: no resend and the source is not told of a proof', async () => {
        const gate = deferred<BearerOutcome>()
        const { calls, fetch } = recorder([unauthorized])
        const { bearer, markProven } = source({ renew: () => gate.promise })
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false, bearer }, { fetch, isTauri: true })
        const pending = transport.send(URL_OK, post())
        await vi.waitFor(() => expect(calls).toHaveLength(1))
        transport.close()
        gate.resolve({ token: 't2' })
        await expect(pending).rejects.toThrow()
        expect(calls).toHaveLength(1)
        expect(markProven).not.toHaveBeenCalled()
    })

    test('a send after close never reaches the source', async () => {
        const { calls, fetch } = recorder()
        const { bearer, current } = source()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false, bearer }, { fetch, isTauri: true })
        transport.close()
        await expect(transport.send(URL_OK, post())).rejects.toThrow()
        expect(current).not.toHaveBeenCalled()
        expect(calls).toHaveLength(0)
    })
})
