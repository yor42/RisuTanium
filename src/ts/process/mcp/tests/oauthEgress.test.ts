// @vitest-environment node
/**
 * The OAuth egress: what it refuses, what it sends, the flags it passes to the native layer.
 *
 * Real: `createOAuthEgress` and `libraryNativeFetch`. MOCKED: `fetchNative` (its arguments are asserted), the
 * toggle store, the per-server consent store and the platform flag. Nothing here says anything about the native
 * command; the log canary lives in `network/libraryNativeFetch.log.svelte.test.ts` and oauthRefreshLog.svelte.test.ts drives it through the owner.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    fetchNative: vi.fn(),
    getAllowPrivate: vi.fn(async () => false),
    hasServerLanConsent: vi.fn(async (_entryId: string, _url: string) => false),
}))

vi.mock('src/ts/globalApi.svelte', () => ({
    fetchNative: h.fetchNative,
    globalFetch: vi.fn(),
}))
vi.mock('src/ts/network/privateNetworkConsent', () => ({
    getAllowPrivate: h.getAllowPrivate,
}))
vi.mock('src/ts/network/mcpServerNetworkConsent', () => ({
    hasServerLanConsent: h.hasServerLanConsent,
}))
vi.mock('src/ts/platform', () => ({
    isTauri: true,
}))

import type { libraryNativeFetch } from 'src/ts/network/untrustedFetch'
import { createOAuthEgress, OAuthEgressError, OAUTH_EGRESS_MAX_BYTES, type OAuthEgressRule } from '../libraryTransport'

const TOKEN_URL = 'https://auth.example.invalid/token'

const rule = (origin = 'https://auth.example.invalid', signal: AbortSignal = new AbortController().signal): OAuthEgressRule => ({
    allowed: (candidate) => candidate === origin,
    signal,
})

type SeamCall = { url: string, arg: Parameters<typeof libraryNativeFetch>[1], policy: Parameters<typeof libraryNativeFetch>[2] }

function recorder(reply: () => Promise<Response> = async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })) {
    const calls: SeamCall[] = []
    const fetch = vi.fn(async (url: string, arg: SeamCall['arg'], policy: SeamCall['policy']) => {
        calls.push({ url, arg, policy })
        return reply()
    })
    return { calls, fetch: fetch as unknown as typeof libraryNativeFetch }
}

async function kindOf(work: Promise<unknown>): Promise<string> {
    try {
        await work
    } catch (error) {
        return error instanceof OAuthEgressError ? error.kind : `other:${String(error)}`
    }
    return 'resolved'
}

beforeEach(() => {
    h.fetchNative.mockReset()
    h.fetchNative.mockImplementation(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }))
    h.getAllowPrivate.mockReset()
    h.getAllowPrivate.mockResolvedValue(false)
    h.hasServerLanConsent.mockReset()
    h.hasServerLanConsent.mockResolvedValue(false)
})

afterEach(() => {
    vi.useRealTimers()
})

describe('E1 refusals', () => {
    test('an origin the rule does not allow, userinfo, a bad address and a non-http scheme are refused with no fetch', async () => {
        const { calls, fetch } = recorder()
        const egress = createOAuthEgress('srv-1', { fetch, isTauri: true })
        for (const url of [
            'https://evil.example.invalid/token',
            'https://user:pw@auth.example.invalid/token',
            'https://user@auth.example.invalid/token',
            'http://auth.example.invalid/token',
            'https://auth.example.invalid:8443/token',
            'ftp://auth.example.invalid/token',
            'not a url',
        ]) {
            expect(await kindOf(egress.request(url, { method: 'POST', form: { a: 'b' } }, rule())), url).toBe('origin-refused')
        }
        expect(calls).toHaveLength(0)
    })

    test('a rule that names only the stored token origin lets that URL through and nothing else', async () => {
        const { calls, fetch } = recorder()
        const egress = createOAuthEgress('srv-1', { fetch, isTauri: true })
        expect(await kindOf(egress.request(TOKEN_URL, { method: 'POST', form: { a: 'b' } }, rule()))).toBe('resolved')
        expect(await kindOf(egress.request('https://auth.example.invalid.evil.invalid/token', { method: 'POST', form: { a: 'b' } }, rule()))).toBe('origin-refused')
        expect(calls.map((call) => call.url)).toEqual([TOKEN_URL])
    })

    test('outside the app it refuses with no fetch', async () => {
        const { calls, fetch } = recorder()
        const egress = createOAuthEgress('srv-1', { fetch, isTauri: false })
        expect(await kindOf(egress.request(TOKEN_URL, { method: 'GET' }, rule()))).toBe('app-only')
        expect(calls).toHaveLength(0)
    })

    test('allowPrivate follows the global toggle or this entry consent for the request URL', async () => {
        const { calls, fetch } = recorder()
        const egress = createOAuthEgress('srv-1', { fetch, isTauri: true })
        await egress.request(TOKEN_URL, { method: 'GET' }, rule())
        expect(h.hasServerLanConsent).toHaveBeenCalledWith('srv-1', TOKEN_URL)
        h.hasServerLanConsent.mockResolvedValue(true)
        await egress.request(TOKEN_URL, { method: 'GET' }, rule())
        h.hasServerLanConsent.mockResolvedValue(false)
        h.getAllowPrivate.mockResolvedValue(true)
        await egress.request(TOKEN_URL, { method: 'GET' }, rule())
        h.getAllowPrivate.mockRejectedValue(new Error('store down'))
        await egress.request(TOKEN_URL, { method: 'GET' }, rule())
        expect(calls.map((call) => call.policy.allowPrivate)).toEqual([false, true, true, false])
    })
})

describe('E2 flags on every request', () => {
    test('log off, Authorization masked and same-origin redirects reach fetchNative', async () => {
        const egress = createOAuthEgress('srv-1', { isTauri: true })
        await egress.request(TOKEN_URL, { method: 'POST', form: { grant_type: 'refresh_token' } }, rule())
        await egress.request(TOKEN_URL, { method: 'GET' }, rule())
        expect(h.fetchNative).toHaveBeenCalledTimes(2)
        for (const [, arg, internal] of h.fetchNative.mock.calls) {
            expect(arg.logFetch).toBe(false)
            expect(internal).toEqual({
                nativePolicy: { allowPrivate: false, sameOriginRedirects: true },
                redactHeaders: ['Authorization'],
            })
        }
    })

    test('a refused redirect makes one POST, no second one, and throws redirect-refused', async () => {
        h.fetchNative.mockRejectedValue(new Error('NATIVE_REDIRECT_REFUSED (cross-origin): evil.example.invalid'))
        const egress = createOAuthEgress('srv-1', { isTauri: true })
        expect(await kindOf(egress.request(TOKEN_URL, { method: 'POST', form: { a: 'b' } }, rule()))).toBe('redirect-refused')
        expect(h.fetchNative).toHaveBeenCalledTimes(1)
    })

    test('a blocked private destination and a plain failure are told apart', async () => {
        h.fetchNative.mockRejectedValueOnce(new Error('NATIVE_DESTINATION_BLOCKED (private): 10.0.0.1'))
        h.fetchNative.mockRejectedValueOnce(new Error('boom'))
        const egress = createOAuthEgress('srv-1', { isTauri: true })
        expect(await kindOf(egress.request(TOKEN_URL, { method: 'GET' }, rule()))).toBe('blocked-private')
        expect(await kindOf(egress.request(TOKEN_URL, { method: 'GET' }, rule()))).toBe('network')
    })
})

describe('E3 headers', () => {
    test('a form POST carries only Accept and Content-Type; the body is the encoded form', async () => {
        const { calls, fetch } = recorder()
        const egress = createOAuthEgress('srv-1', { fetch, isTauri: true })
        await egress.request(TOKEN_URL, { method: 'POST', form: { grant_type: 'refresh_token', refresh_token: 'a b' } }, rule())
        expect(calls[0].arg.headers).toEqual({ Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' })
        expect(calls[0].arg.body).toBe('grant_type=refresh_token&refresh_token=a+b')
        expect(calls[0].arg.method).toBe('POST')
    })

    test('a JSON POST and a custom Accept are honoured; a GET sends no body', async () => {
        const { calls, fetch } = recorder()
        const egress = createOAuthEgress('srv-1', { fetch, isTauri: true })
        await egress.request(TOKEN_URL, { method: 'POST', json: { a: 1 }, accept: 'application/json, text/event-stream' }, rule())
        await egress.request(TOKEN_URL, { method: 'GET' }, rule())
        expect(calls[0].arg.headers).toEqual({ Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' })
        expect(calls[0].arg.body).toBe('{"a":1}')
        expect(calls[1].arg.headers).toEqual({ Accept: 'application/json' })
        expect('body' in calls[1].arg).toBe(false)
    })

    test('Authorization appears only as Basic from the basic input, form-encoded before base64', async () => {
        const { calls, fetch } = recorder()
        const egress = createOAuthEgress('srv-1', { fetch, isTauri: true })
        await egress.request(TOKEN_URL, { method: 'POST', form: { a: 'b' }, basic: { id: 'a:b', secret: 'c d%' } }, rule())
        expect(calls[0].arg.headers['Authorization']).toBe(`Basic ${btoa('a%3Ab:c+d%25')}`)
        const names = Object.keys(calls[0].arg.headers).map((name) => name.toLowerCase())
        expect(names.sort()).toEqual(['accept', 'authorization', 'content-type'])
    })

    test('the arg holds only method, headers, signal and body', async () => {
        const { calls, fetch } = recorder()
        const egress = createOAuthEgress('srv-1', { fetch, isTauri: true })
        await egress.request(TOKEN_URL, { method: 'POST', form: { a: 'b' } }, rule())
        expect(Object.keys(calls[0].arg).sort()).toEqual(['body', 'headers', 'method', 'signal'])
        expect(calls[0].policy).toEqual({ allowPrivate: false, redactHeaders: ['Authorization'], log: false })
    })
})

describe('the bounded result', () => {
    test('status, content type, WWW-Authenticate and text come back', async () => {
        const { fetch } = recorder(async () => new Response('nope', {
            status: 401,
            headers: { 'content-type': 'text/plain', 'www-authenticate': 'Bearer resource_metadata="https://x.invalid/m"' },
        }))
        const result = await createOAuthEgress('srv-1', { fetch, isTauri: true }).request(TOKEN_URL, { method: 'GET' }, rule())
        expect(result).toEqual({
            status: 401,
            contentType: 'text/plain',
            wwwAuthenticate: 'Bearer resource_metadata="https://x.invalid/m"',
            text: 'nope',
        })
    })

    test('text over 64 KiB fails as oversize; exactly 64 KiB passes', async () => {
        const big = recorder(async () => new Response('x'.repeat(OAUTH_EGRESS_MAX_BYTES + 1)))
        expect(await kindOf(createOAuthEgress('srv-1', { fetch: big.fetch, isTauri: true }).request(TOKEN_URL, { method: 'GET' }, rule()))).toBe('oversize')
        const exact = recorder(async () => new Response('x'.repeat(OAUTH_EGRESS_MAX_BYTES)))
        const result = await createOAuthEgress('srv-1', { fetch: exact.fetch, isTauri: true }).request(TOKEN_URL, { method: 'GET' }, rule())
        expect(result.text).toHaveLength(OAUTH_EGRESS_MAX_BYTES)
    })

    test('the caller signal aborts the request as aborted', async () => {
        const stop = new AbortController()
        const fetch = vi.fn(async (_url: string, arg: SeamCall['arg']) => await new Promise<Response>((_resolve, reject) => {
            arg.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        })) as unknown as typeof libraryNativeFetch
        const pending = kindOf(createOAuthEgress('srv-1', { fetch, isTauri: true }).request(TOKEN_URL, { method: 'GET' }, rule('https://auth.example.invalid', stop.signal)))
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
        stop.abort()
        expect(await pending).toBe('aborted')
    })

    test('its own 30 s timeout aborts the request signal and throws timeout', async () => {
        vi.useFakeTimers()
        const calls: SeamCall[] = []
        const fetch = vi.fn(async (url: string, arg: SeamCall['arg'], policy: SeamCall['policy']) => {
            calls.push({ url, arg, policy })
            return await new Promise<Response>((_resolve, reject) => {
                arg.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
            })
        }) as unknown as typeof libraryNativeFetch
        const pending = kindOf(createOAuthEgress('srv-1', { fetch, isTauri: true }).request(TOKEN_URL, { method: 'GET' }, rule()))
        await vi.advanceTimersByTimeAsync(29_000)
        expect(calls[0].arg.signal.aborted).toBe(false)
        await vi.advanceTimersByTimeAsync(2_000)
        expect(calls[0].arg.signal.aborted).toBe(true)
        expect(await pending).toBe('timeout')
    })
})
