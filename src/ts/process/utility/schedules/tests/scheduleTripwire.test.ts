/**
 * The tripwire and the header rule. The mutants "base64 forms are not searched", "the query is not searched", "two placeholders
 * are allowed", "the header check skips DEL" and "a reserved header name passes" turn these red. The import scan also pins the
 * leaves: the tripwire imports nothing and the request-rest leaf imports types only.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import {
    hasControlCharacter, headersAreSendable, keyForms, leaksKey, percentEncode, placeholderCount, SCHED_KEY_PLACEHOLDER, tripwireHolds,
    type RequestParts,
} from '../scheduleTripwire'

const KEY = 'sk-synthetic-key-123'
const P = SCHED_KEY_PLACEHOLDER
const base = (): RequestParts => ({
    url: 'https://api.example.invalid/v1/chat',
    headers: { Authorization: `Bearer ${P}`, 'Content-Type': 'application/json' },
    body: '{"m":1}',
})

describe('tripwireHolds', () => {
    test('one placeholder and no key anywhere holds', () => {
        expect(tripwireHolds(base(), KEY)).toBe(true)
    })

    test('the raw key in the URL, a header or the body breaks it', () => {
        expect(tripwireHolds({ ...base(), url: `https://api.example.invalid/v1?x=${KEY}` }, KEY)).toBe(false)
        expect(tripwireHolds({ ...base(), headers: { ...base().headers, 'X-Extra': KEY } }, KEY)).toBe(false)
        expect(tripwireHolds({ ...base(), body: `{"k":"${KEY}"}` }, KEY)).toBe(false)
    })

    test('the percent-encoded key in a query breaks it', () => {
        const key = 'a b/c+d'
        expect(percentEncode(key)).toBe('a%20b%2Fc%2Bd')
        expect(tripwireHolds({ ...base(), url: 'https://api.example.invalid/v1?q=a%20b%2Fc%2Bd' }, key)).toBe(false)
    })

    test('the base64 forms of the key break it, standard, URL-safe and unpadded', () => {
        const key = 'sk-???>>'
        const standard = btoa(key)
        expect(standard).toContain('/')
        expect(standard).toContain('=')
        for (const form of keyForms(key)) {
            expect(tripwireHolds({ ...base(), body: `{"k":"${form}"}` }, key)).toBe(false)
        }
        expect(keyForms(key)).toContain(standard.replace(/=+$/, ''))
        expect(keyForms(key)).toContain(standard.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''))
    })

    test('a key with a quote leaks in its JSON-escaped form', () => {
        const key = 'ab"cd'
        expect(tripwireHolds({ ...base(), body: '{"k":"ab\\"cd"}' }, key)).toBe(false)
    })

    test('no placeholder, or two, breaks it', () => {
        expect(tripwireHolds({ ...base(), headers: { 'Content-Type': 'application/json' } }, KEY)).toBe(false)
        expect(tripwireHolds({ ...base(), body: `{"k":"${P}"}` }, KEY)).toBe(false)
        expect(placeholderCount({ ...base(), body: `${P}${P}` })).toBe(3)
    })

    test('a placeholder in a header name counts', () => {
        expect(placeholderCount({ ...base(), headers: { [P]: 'x' } })).toBe(1)
    })

    test('an empty key leaks nothing', () => {
        expect(leaksKey(base(), '')).toBe(false)
    })
})

describe('headersAreSendable', () => {
    test('ordinary headers pass', () => {
        expect(headersAreSendable({ Authorization: `Bearer ${P}`, 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01' })).toBe(true)
    })

    test.each([
        ['CR', 'a\rb'], ['LF', 'a\nb'], ['CRLF injection', 'a\r\nX-Evil: 1'], ['NUL', 'a\u0000b'], ['TAB', 'a\tb'], ['DEL', 'a\u007fb'], ['US', 'a\u001fb'],
    ])('a value with %s is refused', (_label, value) => {
        expect(headersAreSendable({ 'X-Test': value })).toBe(false)
        expect(hasControlCharacter(value)).toBe(true)
    })

    test('a name that is not an HTTP token is refused', () => {
        expect(headersAreSendable({ 'X Bad': 'a' })).toBe(false)
        expect(headersAreSendable({ 'X:Bad': 'a' })).toBe(false)
        expect(headersAreSendable({ '': 'a' })).toBe(false)
        expect(headersAreSendable({ 'X-Bad\r\n': 'a' })).toBe(false)
    })

    test.each(['Connection', 'accept-encoding', 'Content-Length', 'TRANSFER-ENCODING', 'Host'])('the reserved name %s is refused', (name) => {
        expect(headersAreSendable({ [name]: 'x' })).toBe(false)
    })

    test('a value that is not a string is refused', () => {
        expect(headersAreSendable({ 'X-N': 5 })).toBe(false)
    })
})

describe('module graph', () => {
    const read = (name: string): string => readFileSync(resolve(process.cwd(), 'src/ts/process/utility/schedules', name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const valueImports = (code: string): string[] => [...code.matchAll(/^import\s+(?!type\b)(?:[\s\S]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)].map((match) => match[1])

    test('the tripwire imports nothing', () => {
        expect(valueImports(read('scheduleTripwire.ts'))).toEqual([])
    })

    test('the request-rest leaf has type-only imports', () => {
        expect(valueImports(read('scheduledRequestRest.ts'))).toEqual([])
    })
})
