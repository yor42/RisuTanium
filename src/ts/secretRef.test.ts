/**
 * Environment-variable references: syntax, platform dispatch, result checks,
 * cache, tripwire and redaction. The Tauri command and the Node route are
 * mocks; a pass here says nothing about the native command or the real
 * server route.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const platform = vi.hoisted(() => ({ isTauri: false, isNodeServer: false }))

vi.mock('src/ts/platform', () => ({
    get isTauri() { return platform.isTauri },
    get isNodeServer() { return platform.isNodeServer },
}))

vi.mock('@tauri-apps/api/core', () => ({
    invoke: vi.fn(),
}))

vi.mock('src/ts/storage/nodeStorage', () => ({
    getNodeServerProxyAuth: vi.fn(async () => 'AUTH-HEADER'),
}))

import { invoke } from '@tauri-apps/api/core'
import {
    assertNoSecretRef,
    blankSecretRef,
    deferredSecretName,
    inPageKey,
    isSecretRef,
    redactResolved,
    resetSecretRefState,
    resolveSecret,
    resolveSecretForProxy,
    restoreDeferred,
    secretRefName,
    SecretRefError,
} from 'src/ts/secretRef'

const invokeMock = vi.mocked(invoke)
const KEY_VALUE = 'sk-live-0123456789abcdef'

function nodeResponse(value: unknown, status = 200) {
    return new Response(JSON.stringify({ value }), { status })
}

beforeEach(() => {
    platform.isTauri = false
    platform.isNodeServer = false
    resetSecretRefState()
    invokeMock.mockReset()
    vi.useFakeTimers()
})

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

describe('reference syntax', () => {
    test('a whole uppercase ${NAME} is a reference, with surrounding whitespace ignored', () => {
        expect(isSecretRef('${RISU_OPENAI_KEY}')).toBe(true)
        expect(isSecretRef('  ${RISU_OPENAI_KEY}\n')).toBe(true)
        expect(secretRefName(' ${_A1} ')).toBe('_A1')
    })

    test('lowercase, partial, nested and empty forms are not references', () => {
        for (const value of ['${risu_key}', '${Risu_Key}', 'sk-${RISU_KEY}', '${RISU_KEY}x', '$RISU_KEY', '${}', '${1ABC}', '${A B}', '', 'plain-key']) {
            expect(isSecretRef(value), value).toBe(false)
            expect(secretRefName(value), value).toBeNull()
        }
        expect(isSecretRef(undefined)).toBe(false)
        expect(isSecretRef(42)).toBe(false)
    })

    test('blankSecretRef blanks a whole reference and returns anything else unchanged', () => {
        expect(blankSecretRef('${RISU_X_KEY}')).toBe('')
        expect(blankSecretRef(' ${RISU_X_KEY} ')).toBe('')
        expect(blankSecretRef('sk-plain')).toBe('sk-plain')
        expect(blankSecretRef('${lower}')).toBe('${lower}')
        expect(blankSecretRef(undefined)).toBeUndefined()
    })
})

describe('resolveSecret dispatch', () => {
    test('a value that is not a reference is returned byte-identical without any lookup', async () => {
        platform.isTauri = true
        for (const value of ['sk-plain', ' padded key ', '${lower}', '']) {
            expect(await resolveSecret(value)).toBe(value)
        }
        expect(invokeMock).not.toHaveBeenCalled()
    })

    test('Tauri reads the variable through read_env_secret', async () => {
        platform.isTauri = true
        invokeMock.mockResolvedValue(KEY_VALUE)
        expect(await resolveSecret('${RISU_A_KEY}')).toBe(KEY_VALUE)
        expect(invokeMock).toHaveBeenCalledWith('read_env_secret', { name: 'RISU_A_KEY' })
    })

    test('the Node server value is never read by the page: the resolver throws unsupported and asks no one', async () => {
        platform.isNodeServer = true
        const fetchMock = vi.fn(async () => nodeResponse(KEY_VALUE))
        vi.stubGlobal('fetch', fetchMock)
        const error = await resolveSecret('${RISU_A_KEY}').catch((e) => e)
        expect(error).toBeInstanceOf(SecretRefError)
        expect(error.kind).toBe('unsupported')
        expect(error.variable).toBe('RISU_A_KEY')
        expect(fetchMock).not.toHaveBeenCalled()
        expect(invokeMock).not.toHaveBeenCalled()
    })

    test('a platform with no server environment throws an unsupported error naming the variable', async () => {
        const error = await resolveSecret('${RISU_A_KEY}').catch((e) => e)
        expect(error).toBeInstanceOf(SecretRefError)
        expect(error.kind).toBe('unsupported')
        expect(error.variable).toBe('RISU_A_KEY')
        expect(error.message).toContain('RISU_A_KEY')
    })
})

describe('resolveSecretForProxy', () => {
    const nonceOf = (token: string) => /^risu-deferred-([0-9a-f]{32})-/.exec(token)?.[1] ?? ''

    test('on the Node server a reference becomes a deferred token that is no reference, with no lookup', async () => {
        platform.isNodeServer = true
        const fetchMock = vi.fn(async () => nodeResponse(KEY_VALUE))
        vi.stubGlobal('fetch', fetchMock)
        const token = await resolveSecretForProxy('${RISU_A_KEY}')
        expect(token).toMatch(/^risu-deferred-[0-9a-f]{32}-RISU_A_KEY$/)
        expect(isSecretRef(token)).toBe(false)
        expect(deferredSecretName(token)).toBe('RISU_A_KEY')
        expect(deferredSecretName(` ${token} `)).toBe('RISU_A_KEY')
        expect(await resolveSecretForProxy(' ${RISU_A_KEY} ')).toBe(token)
        expect(fetchMock).not.toHaveBeenCalled()
        expect(invokeMock).not.toHaveBeenCalled()
    })

    test('the nonce is per page session and different names share it', async () => {
        platform.isNodeServer = true
        const a = await resolveSecretForProxy('${RISU_A_KEY}')
        const b = await resolveSecretForProxy('${RISU_B_KEY}')
        expect(nonceOf(a)).not.toBe('')
        expect(nonceOf(a)).toBe(nonceOf(b))
    })

    test('a value that is not a reference comes back unchanged, and a token is not a reference to resolve again', async () => {
        platform.isNodeServer = true
        for (const value of ['sk-plain', ' padded ', '${lower}', '']) {
            expect(await resolveSecretForProxy(value)).toBe(value)
        }
        const token = await resolveSecretForProxy('${RISU_A_KEY}')
        expect(await resolveSecretForProxy(token)).toBe(token)
    })

    test('a token is registered for redaction under its reference, and a forged one is not a token', async () => {
        platform.isNodeServer = true
        const token = await resolveSecretForProxy('${RISU_A_KEY}')
        expect(redactResolved(`Authorization: Bearer ${token}`)).toBe('Authorization: Bearer ${RISU_A_KEY}')
        expect(deferredSecretName('risu-deferred-' + '0'.repeat(32) + '-RISU_A_KEY')).toBeNull()
        expect(deferredSecretName(token + 'x')).toBeNull()
        expect(deferredSecretName(`Bearer ${token}`)).toBeNull()
        expect(deferredSecretName(undefined as unknown as string)).toBeNull()
    })

    test('Tauri reads the variable through read_env_secret and returns the value, never a token', async () => {
        platform.isTauri = true
        invokeMock.mockResolvedValue(KEY_VALUE)
        expect(await resolveSecretForProxy('${RISU_A_KEY}')).toBe(KEY_VALUE)
        expect(invokeMock).toHaveBeenCalledWith('read_env_secret', { name: 'RISU_A_KEY' })
        expect(deferredSecretName(KEY_VALUE)).toBeNull()
    })

    test('a plain web page throws unsupported from both resolvers', async () => {
        for (const resolve of [resolveSecret, resolveSecretForProxy]) {
            const error = await resolve('${RISU_A_KEY}').catch((e) => e)
            expect(error).toBeInstanceOf(SecretRefError)
            expect(error.kind).toBe('unsupported')
        }
    })
})

describe('inPageKey', () => {
    test('a deferred token throws unsupported; every other value passes unchanged', async () => {
        platform.isNodeServer = true
        const token = await resolveSecretForProxy('${RISU_A_KEY}')
        expect(() => inPageKey(token)).toThrow(SecretRefError)
        try {
            inPageKey(token)
        } catch (error) {
            expect((error as SecretRefError).kind).toBe('unsupported')
            expect((error as SecretRefError).variable).toBe('RISU_A_KEY')
        }
        for (const value of ['sk-plain', '${RISU_A_KEY}', '', 'AKID:SECRET:us-east-1']) {
            expect(inPageKey(value)).toBe(value)
        }
    })
})

describe('restoreDeferred', () => {
    async function token(name = 'RISU_A_KEY') {
        platform.isNodeServer = true
        return await resolveSecretForProxy('${' + name + '}')
    }

    test('a whole header value, with or without an auth scheme, goes back to the reference on a copy', async () => {
        const t = await token()
        const headers = { Authorization: `Bearer ${t}`, 'x-api-key': t, 'x-plain': 'keep' }
        const restored = restoreDeferred(headers, 'https://api.example.invalid/v1/chat')
        expect(restored.headers.Authorization).toBe('Bearer ${RISU_A_KEY}')
        expect(restored.headers['x-api-key']).toBe('${RISU_A_KEY}')
        expect(restored.headers['x-plain']).toBe('keep')
        expect(restored.names).toEqual(new Set(['RISU_A_KEY']))
        expect(headers.Authorization).toBe(`Bearer ${t}`)
        expect(restored.headers).not.toBe(headers)
    })

    test('a whole query value goes back to the reference and every other byte of the URL stays', async () => {
        const t = await token()
        const restored = restoreDeferred({}, `https://api.example.invalid/v1/models?alt=sse&key=${t}&x=%7E#frag`)
        expect(restored.url).toBe('https://api.example.invalid/v1/models?alt=sse&key=${RISU_A_KEY}&x=%7E#frag')
        const encoded = restoreDeferred({}, `https://api.example.invalid/v1/models?key=${encodeURIComponent(t)}`)
        expect(encoded.url).toBe('https://api.example.invalid/v1/models?key=${RISU_A_KEY}')
        const url = new URL('https://api.example.invalid/v1/models')
        url.searchParams.set('key', t)
        expect(restoreDeferred({}, url.toString()).url).toBe('https://api.example.invalid/v1/models?key=${RISU_A_KEY}')
    })

    test('a request with no token comes back equal and without names', async () => {
        await token()
        const restored = restoreDeferred({ a: 'b' }, 'https://x.invalid/?k=v', '{"a":1}')
        expect(restored).toEqual({ headers: { a: 'b' }, url: 'https://x.invalid/?k=v', names: new Set() })
    })

    test('a token anywhere but a whole header or query value is refused as unsupported', async () => {
        const t = await token()
        const refusals: Array<[string, () => unknown]> = [
            ['body', () => restoreDeferred({}, 'https://x.invalid/', `{"key":"${t}"}`)],
            ['path', () => restoreDeferred({}, `https://x.invalid/${t}/v1`)],
            ['partial header', () => restoreDeferred({ a: `prefix-${t}` }, 'https://x.invalid/')],
            ['partial query', () => restoreDeferred({}, `https://x.invalid/?k=${t}x`)],
            ['fragment', () => restoreDeferred({}, `https://x.invalid/#${t}`)],
            ['header name', () => restoreDeferred({ [t]: 'v' }, 'https://x.invalid/')],
        ]
        for (const [label, run] of refusals) {
            try {
                run()
            } catch (error) {
                expect(error, label).toBeInstanceOf(SecretRefError)
                expect((error as SecretRefError).kind, label).toBe('unsupported')
                expect((error as SecretRefError).variable, label).toBe('RISU_A_KEY')
                continue
            }
            throw new Error(`${label}: expected a refusal`)
        }
    })

    test('a forged token or a token of another session is no token and passes verbatim', async () => {
        await token()
        const forged = 'risu-deferred-' + '0'.repeat(32) + '-RISU_A_KEY'
        const restored = restoreDeferred({ Authorization: `Bearer ${forged}` }, `https://x.invalid/?k=${forged}`, forged)
        expect(restored.headers.Authorization).toBe(`Bearer ${forged}`)
        expect(restored.url).toBe(`https://x.invalid/?k=${forged}`)
        expect(restored.names.size).toBe(0)
    })

    test('before any token was made nothing is scanned and nothing changes', () => {
        const restored = restoreDeferred({ a: 'b' }, 'https://x.invalid/', 'body')
        expect(restored).toEqual({ headers: { a: 'b' }, url: 'https://x.invalid/', names: new Set() })
    })
})

describe('resolved value checks', () => {
    test('the result is trimmed', async () => {
        platform.isTauri = true
        invokeMock.mockResolvedValue(`  ${KEY_VALUE}\n`)
        expect(await resolveSecret('${RISU_A_KEY}')).toBe(KEY_VALUE)
    })

    test.each([
        ['empty', ''],
        ['blank', '   '],
        ['CR inside', 'abc\rdef'],
        ['LF inside', 'abc\ndef'],
        ['CRLF inside', 'abc\r\ndef'],
        ['not a string', null],
    ])('%s is rejected as unavailable', async (_label, raw) => {
        platform.isTauri = true
        invokeMock.mockResolvedValue(raw)
        const error = await resolveSecret('${RISU_A_KEY}').catch((e) => e)
        expect(error).toBeInstanceOf(SecretRefError)
        expect(error.kind).toBe('unavailable')
    })

    test('the error carries the variable name and never the value', async () => {
        platform.isTauri = true
        invokeMock.mockResolvedValue(`${KEY_VALUE}\nsecond-line`)
        const error = await resolveSecret('${RISU_A_KEY}').catch((e) => e)
        expect(error.message).not.toContain(KEY_VALUE)
        expect(JSON.stringify({ message: error.message, variable: error.variable })).not.toContain(KEY_VALUE)
        expect(error.variable).toBe('RISU_A_KEY')
    })
})

describe('cache and in-flight sharing', () => {
    test('a second resolution within the TTL does not look again, and one after it does', async () => {
        platform.isTauri = true
        invokeMock.mockResolvedValue(KEY_VALUE)
        await resolveSecret('${RISU_A_KEY}')
        await resolveSecret('${RISU_A_KEY}')
        expect(invokeMock).toHaveBeenCalledTimes(1)

        vi.advanceTimersByTime(4 * 60 * 1000)
        await resolveSecret('${RISU_A_KEY}')
        expect(invokeMock).toHaveBeenCalledTimes(1)

        vi.advanceTimersByTime(2 * 60 * 1000)
        await resolveSecret('${RISU_A_KEY}')
        expect(invokeMock).toHaveBeenCalledTimes(2)
    })

    test('concurrent resolutions of one name share one lookup', async () => {
        platform.isTauri = true
        let release: (value: string) => void = () => {}
        invokeMock.mockImplementation(() => new Promise<string>((resolve) => { release = resolve }))
        const first = resolveSecret('${RISU_A_KEY}')
        const second = resolveSecret(' ${RISU_A_KEY} ')
        release(KEY_VALUE)
        expect(await first).toBe(KEY_VALUE)
        expect(await second).toBe(KEY_VALUE)
        expect(invokeMock).toHaveBeenCalledTimes(1)
    })

    test('different names are looked up separately', async () => {
        platform.isTauri = true
        invokeMock.mockImplementation(async (_cmd, args) => `value-of-${(args as { name: string }).name}`)
        expect(await resolveSecret('${RISU_A_KEY}')).toBe('value-of-RISU_A_KEY')
        expect(await resolveSecret('${RISU_B_KEY}')).toBe('value-of-RISU_B_KEY')
        expect(invokeMock).toHaveBeenCalledTimes(2)
    })

    test('a failure is not cached: the next call looks again and can succeed', async () => {
        platform.isTauri = true
        invokeMock.mockRejectedValueOnce(new Error('not set'))
        await expect(resolveSecret('${RISU_A_KEY}')).rejects.toBeInstanceOf(SecretRefError)
        invokeMock.mockResolvedValueOnce(KEY_VALUE)
        expect(await resolveSecret('${RISU_A_KEY}')).toBe(KEY_VALUE)
        expect(invokeMock).toHaveBeenCalledTimes(2)
    })

    test('concurrent callers of a failing lookup all fail, and the failure is not kept', async () => {
        platform.isTauri = true
        invokeMock.mockRejectedValueOnce(new Error('not set'))
        const results = await Promise.allSettled([resolveSecret('${RISU_A_KEY}'), resolveSecret('${RISU_A_KEY}')])
        expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected'])
        invokeMock.mockResolvedValueOnce(KEY_VALUE)
        expect(await resolveSecret('${RISU_A_KEY}')).toBe(KEY_VALUE)
    })
})

describe('tripwire', () => {
    test('a plain object header whose value is a whole reference throws naming the variable', () => {
        const trip = () => assertNoSecretRef({ Authorization: '${RISU_A_KEY}' }, 'https://api.example.invalid/v1')
        expect(trip).toThrow(SecretRefError)
        expect(trip).toThrow('RISU_A_KEY')
    })

    test.each(['Bearer ${RISU_A_KEY}', 'bearer ${RISU_A_KEY}', 'DeepL-Auth-Key ${RISU_A_KEY}', 'Key ${RISU_A_KEY}', 'Token ${RISU_A_KEY}', '  ${RISU_A_KEY}  '])(
        'the header value %j trips',
        (value) => {
            expect(() => assertNoSecretRef({ Authorization: value }, 'https://x.invalid/')).toThrow(SecretRefError)
        },
    )

    test('Headers instances and array pairs are inspected too', () => {
        expect(() => assertNoSecretRef(new Headers({ 'x-api-key': '${RISU_A_KEY}' }), 'https://x.invalid/')).toThrow(SecretRefError)
        expect(() => assertNoSecretRef([['x-api-key', '${RISU_A_KEY}']], 'https://x.invalid/')).toThrow(SecretRefError)
    })

    test('a URL query value that is a reference trips, encoded or not', () => {
        expect(() => assertNoSecretRef({}, 'https://x.invalid/v1/models?key=${RISU_A_KEY}')).toThrow(SecretRefError)
        expect(() => assertNoSecretRef({}, 'https://x.invalid/v1/models?key=%24%7BRISU_A_KEY%7D')).toThrow(SecretRefError)
    })

    test.each([
        'http://exa mple.com/?key=${RISU_A_KEY}',
        'http://[::1/?key=${RISU_A_KEY}',
        '/v1?key=${RISU_A_KEY}',
        'ht!tp://h/?key=${RISU_A_KEY}',
        'http://[::1/?a=1&key=Bearer%20${RISU_A_KEY}#x',
        'ht!tp://h/?key=%24%7BRISU_A_KEY%7D',
        'ht!tp://h/?key=${RISU_A_KEY}\n',
    ])('a URL that does not parse is still scanned by its raw query: %j', (url) => {
        expect(() => assertNoSecretRef({}, url)).toThrow(SecretRefError)
    })

    test('guard: an unparseable URL without a reference in its query passes', () => {
        expect(() => assertNoSecretRef({}, 'ht!tp://h/?key=plain&q=${RISU_A_KEY}x#${RISU_A_KEY}')).not.toThrow()
    })

    test('guard: plain keys, lowercase look-alikes and a reference inside a longer value pass', () => {
        expect(() => assertNoSecretRef({ Authorization: 'Bearer sk-plain', 'x-note': 'uses ${RISU_A_KEY} somewhere', 'x-low': '${risu_a_key}' }, 'https://x.invalid/?key=sk-plain&q=${RISU_A_KEY}x')).not.toThrow()
        expect(() => assertNoSecretRef(undefined, 'not a url')).not.toThrow()
        expect(() => assertNoSecretRef(undefined, undefined)).not.toThrow()
    })

    test('it never reads the environment', () => {
        platform.isTauri = true
        try { assertNoSecretRef({ a: '${RISU_A_KEY}' }) } catch { /* expected */ }
        expect(invokeMock).not.toHaveBeenCalled()
    })
})

describe('redaction', () => {
    test('a resolved value is replaced by its reference, also inside JSON and URL text', async () => {
        platform.isTauri = true
        const tricky = 'sk-"quoted"\\path-0123456789'
        invokeMock.mockResolvedValue(tricky)
        await resolveSecret('${RISU_T_KEY}')

        expect(redactResolved(`token=${tricky}`)).toBe('token=${RISU_T_KEY}')
        const jsonHeaders = JSON.stringify({ Authorization: `Bearer ${tricky}` })
        expect(jsonHeaders).not.toContain('${RISU_T_KEY}')
        expect(redactResolved(jsonHeaders)).toBe(JSON.stringify({ Authorization: 'Bearer ${RISU_T_KEY}' }))
        expect(redactResolved(`https://x.invalid/?key=${encodeURIComponent(tricky)}`)).toBe('https://x.invalid/?key=${RISU_T_KEY}')
        expect(redactResolved(JSON.stringify(jsonHeaders))).not.toContain('0123456789')
    })

    test('a value inside a JSON-encoded header object is redacted', async () => {
        platform.isTauri = true
        invokeMock.mockResolvedValue(KEY_VALUE)
        await resolveSecret('${RISU_A_KEY}')
        const text = JSON.stringify({ 'risu-header': JSON.stringify({ 'x-api-key': KEY_VALUE }) })
        expect(redactResolved(text)).not.toContain(KEY_VALUE)
        expect(redactResolved(text)).toContain('${RISU_A_KEY}')
    })

    test('text without resolved values is returned unchanged', async () => {
        expect(redactResolved('nothing to hide')).toBe('nothing to hide')
        platform.isTauri = true
        invokeMock.mockResolvedValue(KEY_VALUE)
        await resolveSecret('${RISU_A_KEY}')
        expect(redactResolved('nothing to hide')).toBe('nothing to hide')
    })

    test('a resolved value shorter than eight characters is not redacted', async () => {
        platform.isTauri = true
        invokeMock.mockResolvedValue('short')
        await resolveSecret('${RISU_S_KEY}')
        expect(redactResolved('a short value')).toBe('a short value')
    })

    test('redaction outlives the cache TTL', async () => {
        platform.isTauri = true
        invokeMock.mockResolvedValue(KEY_VALUE)
        await resolveSecret('${RISU_A_KEY}')
        vi.advanceTimersByTime(10 * 60 * 1000)
        expect(redactResolved(`k=${KEY_VALUE}`)).toBe('k=${RISU_A_KEY}')
    })
})
