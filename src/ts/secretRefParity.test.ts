/**
 * The page and the Node server read `${NAME}` references with two implementations: the tripwire
 * (`assertNoSecretRef`) and the deferred restore in `src/ts/secretRef.ts`, and the substitution in
 * `server/node/envSecretRef.cjs`. This corpus holds them to one grammar: the auth schemes, the
 * variable-name characters, the query-piece decoding and the URLs `new URL` rejects. The server module
 * is the real one, loaded through `createRequire`; the platform and the Tauri command are mocks.
 */
import { createRequire } from 'node:module'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const platform = vi.hoisted(() => ({ isTauri: false, isNodeServer: true }))

vi.mock('src/ts/platform', () => ({
    get isTauri() { return platform.isTauri },
    get isNodeServer() { return platform.isNodeServer },
}))

vi.mock('@tauri-apps/api/core', () => ({
    invoke: vi.fn(),
}))

import { assertNoSecretRef, resetSecretRefState, resolveSecretForProxy, restoreDeferred, secretRefName } from 'src/ts/secretRef'

interface Module {
    parseReference(value: string): { prefix: string, name: string } | null
    substituteReferences(
        input: { url: string, headers: Record<string, string> },
        options: { env: Record<string, string>, isResolvableName: (name: string) => boolean },
    ): { url: string, headers: Record<string, string>, substitutedHeaderNames: string[] }
}
const server = createRequire(import.meta.url)('../../server/node/envSecretRef.cjs') as Module

const tripwireRefuses = (headers: Record<string, string> | undefined, url?: string): boolean => {
    try {
        assertNoSecretRef(headers, url)
    } catch {
        return true
    }
    return false
}

beforeEach(() => {
    resetSecretRefState()
    platform.isTauri = false
    platform.isNodeServer = true
})

describe('header values', () => {
    const corpus = [
        '${RISU_A_KEY}', '  ${RISU_A_KEY}  ', 'Bearer ${RISU_A_KEY}', 'bearer ${RISU_A_KEY}', 'BEARER ${RISU_A_KEY}',
        'Bearer\t${RISU_A_KEY}', 'Bearer   ${RISU_A_KEY}', 'DeepL-Auth-Key ${RISU_A_KEY}', 'deepl-auth-key ${RISU_A_KEY}',
        'Key ${RISU_A_KEY}', 'Token ${RISU_A_KEY}', 'Basic ${RISU_A_KEY}', 'Digest ${RISU_A_KEY}', 'Bot ${RISU_A_KEY}',
        'ApiKey ${RISU_A_KEY}', 'Bearer${RISU_A_KEY}', 'Bearer Bearer ${RISU_A_KEY}', 'x ${RISU_A_KEY}', '${RISU_A_KEY}x',
        'Bearer ${risu_a_key}', 'Bearer ${ RISU_A_KEY }', 'Bearer ${${RISU_A_KEY}}', 'Bearer $RISU_A_KEY', 'Bearer ${}',
        'Bearer ${1ABC}', 'Bearer ${A-B}', 'Bearer ${A.B}', 'Bearer ${AÉ}', 'Bearer ${_}', 'Bearer ${A1_2}', '',
    ]

    test.each(corpus)('the server and the tripwire agree on %j', (value) => {
        const reference = server.parseReference(value)
        expect(tripwireRefuses({ Authorization: value })).toBe(reference !== null)
        if (reference !== null) {
            expect(reference.name).toBe(secretRefName(value.trim().replace(/^(?:Bearer|DeepL-Auth-Key|Key|Token)\s+/i, '')))
        }
    })

    test('the auth schemes are exactly Bearer, DeepL-Auth-Key, Key and Token on both sides', () => {
        const accepted = (word: string) => server.parseReference(`${word} \${RISU_A_KEY}`) !== null
        for (const word of ['Bearer', 'DeepL-Auth-Key', 'Key', 'Token']) {
            expect(accepted(word), word).toBe(true)
            expect(tripwireRefuses({ a: `${word} \${RISU_A_KEY}` }), word).toBe(true)
        }
        for (const word of ['Basic', 'Digest', 'Bot', 'ApiKey', 'Key-X', 'Tokens', 'Bear']) {
            expect(accepted(word), word).toBe(false)
            expect(tripwireRefuses({ a: `${word} \${RISU_A_KEY}` }), word).toBe(false)
        }
    })

    test.each(['A', '_', '_A1', 'A_1', 'ABC_DEF_9', 'a', 'Ab', 'A-B', '1A', 'A.B', 'A B', 'AÉ', 'A١', ''])(
        'the variable name %j is one name on both sides',
        (name) => {
            const value = `\${${name}}`
            const reference = server.parseReference(value)
            expect(secretRefName(value)).toBe(reference === null ? null : reference.name)
            expect(tripwireRefuses({ a: value })).toBe(reference !== null)
        },
    )
})

describe('query values', () => {
    const corpus = [
        'https://h/?k=${RISU_A_KEY}', 'https://h/?k=Bearer ${RISU_A_KEY}', 'https://h/?k=Bearer%20${RISU_A_KEY}', 'https://h/?k=Basic%20${RISU_A_KEY}',
        'https://h/?k=%24%7BRISU_A_KEY%7D', 'https://h/?k=%2524%257BRISU_A_KEY%257D', 'https://h/?k=+${RISU_A_KEY}+', 'https://h/?k=%2B${RISU_A_KEY}',
        'https://h/?a=1&k=${RISU_A_KEY}&b=2', 'https://h/?k=${RISU_A_KEY}x', 'https://h/?k=${risu_a_key}', 'https://h/?k=1&k=${RISU_A_KEY}',
        'https://h/?k=\t${RISU_A_KEY}', 'https://h/?k=Key+${RISU_A_KEY}', 'https://h/?k=Token%20${RISU_A_KEY}', 'https://h/?k=DeepL-Auth-Key%20${RISU_A_KEY}',
        'https://h/?k=${RISU_A_KEY}#x', 'https://h/#${RISU_A_KEY}', 'https://h/${RISU_A_KEY}?k=1', 'https://h/?k==${RISU_A_KEY}',
        'https://h/?k=${RISU_A_KEY}&k2=${RISU_B_TOKEN}',
    ]

    test.each(corpus)('the server substitutes exactly what the tripwire refuses: %s', (url) => {
        const href = new URL(url).href
        const changed = server.substituteReferences(
            { url: href, headers: {} },
            { env: { RISU_A_KEY: 'value-a', RISU_B_TOKEN: 'value-b' }, isResolvableName: () => true },
        ).url !== href
        expect(changed).toBe(tripwireRefuses(undefined, url))
    })
})

describe('URLs that new URL rejects', () => {
    test.each([
        'http://exa mple.com/?key=${RISU_A_KEY}',
        'http://[::1/?key=${RISU_A_KEY}',
        '/v1?key=${RISU_A_KEY}',
        'ht!tp://h/?key=${RISU_A_KEY}',
        'ht!tp://h/?key=Bearer%20${RISU_A_KEY}',
        'ht!tp://h/?key=%24%7BRISU_A_KEY%7D',
    ])('the tripwire still refuses a reference in the raw query of %j', (url) => {
        expect(() => new URL(url)).toThrow()
        expect(tripwireRefuses(undefined, url)).toBe(true)
    })

    test.each([
        'ht!tp://h/?key=plain', 'ht!tp://h/?key=${RISU_A_KEY}x', 'ht!tp://h/#${RISU_A_KEY}', 'ht!tp://h/${RISU_A_KEY}', 'not a url',
    ])('guard: %j holds no reference value and passes', (url) => {
        expect(tripwireRefuses(undefined, url)).toBe(false)
    })
})

describe('what the page restores is what the server substitutes', () => {
    const ENV = { RISU_A_KEY: 'value-a', RISU_AMP_KEY: 'a&b c+d' }
    const resolvable = () => true

    test('a restored header is a reference the server reads, with its scheme kept', async () => {
        const token = await resolveSecretForProxy('${RISU_A_KEY}')
        for (const scheme of ['', 'Bearer ', 'bearer ', 'DeepL-Auth-Key ', 'Key ', 'Token ']) {
            const restored = restoreDeferred({ Authorization: scheme + token }, 'https://api.example.invalid/')
            const out = server.substituteReferences({ url: 'https://api.example.invalid/', headers: restored.headers }, { env: ENV, isResolvableName: resolvable })
            expect(out.headers.Authorization, scheme).toBe(`${scheme}value-a`)
            expect(out.substitutedHeaderNames).toEqual(['Authorization'])
        }
    })

    test('a restored query value is a reference the server reads and encodes', async () => {
        const token = await resolveSecretForProxy('${RISU_AMP_KEY}')
        const url = new URL('https://api.example.invalid/v1/models?alt=sse')
        url.searchParams.set('key', token)
        const restored = restoreDeferred({}, url.toString())
        expect(restored.url).toBe('https://api.example.invalid/v1/models?alt=sse&key=${RISU_AMP_KEY}')
        const out = server.substituteReferences({ url: new URL(restored.url).href, headers: {} }, { env: ENV, isResolvableName: resolvable })
        expect(out.url).toBe('https://api.example.invalid/v1/models?alt=sse&key=a%26b%20c%2Bd')
    })

    test('a token placed where the server would not read it as a reference is refused instead of sent', async () => {
        const token = await resolveSecretForProxy('${RISU_A_KEY}')
        expect(() => restoreDeferred({ Authorization: `Basic ${token}` }, 'https://api.example.invalid/')).toThrow()
        expect(() => restoreDeferred({}, `https://api.example.invalid/?k=${token}x`)).toThrow()
        expect(() => restoreDeferred({}, `https://api.example.invalid/?k=Basic%20${token}`)).toThrow()
    })
})
