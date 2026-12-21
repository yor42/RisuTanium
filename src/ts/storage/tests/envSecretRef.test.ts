// @vitest-environment jsdom
/**
 * server/node/envSecretRef.cjs, the server-side `${NAME}` substitution, as a
 * unit with an injected environment. It substitutes only what the page tripwire
 * (`assertNoSecretRef`) refuses a plugin to send, and a request is atomic: one
 * unresolvable reference refuses all of it without carrying a value.
 */
import { createRequire } from 'node:module'
import { describe, expect, test } from 'vitest'
import { assertNoSecretRef } from 'src/ts/secretRef'

interface Substituted { url: string, headers: Record<string, string>, substitutedHeaderNames: string[] }
interface Module {
    SECRET_REF_ERROR_HEADER: string
    SecretRefUnavailableError: new (name: string) => Error & { code: string, refName: string }
    secretRefErrorBody(error: Error): Record<string, string>
    parseReference(value: string): { prefix: string, name: string } | null
    substituteReferences(input: { url: string, headers: Record<string, string> }, options: { env: Record<string, string>, isResolvableName: (name: string) => boolean }): Substituted
}
const mod = createRequire(import.meta.url)('../../../../server/node/envSecretRef.cjs') as Module

const ENV: Record<string, string> = {
    RISU_A_KEY: '  value-a  ',
    RISU_B_TOKEN: 'value-b',
    RISU_AMP_KEY: 'a&b c+d/é',
    RISU_EURO_KEY: 'price€',
    RISU_EMPTY_KEY: '   ',
    RISU_CTRL_KEY: 'x\u0001y',
    RISU_LINES_KEY: 'a\nb',
    OTHER_NAME: 'other',
}
const isResolvableName = (name: string) => /^RISU_[A-Z0-9_]*_(KEY|TOKEN)$/.test(name)
const run = (url: string, headers: Record<string, string> = {}) => mod.substituteReferences({ url, headers }, { env: ENV, isResolvableName })
const refused = (url: string, headers: Record<string, string> = {}): string => {
    try {
        run(url, headers)
    } catch (error) {
        expect((error as { code?: string }).code).toBe('SECRET_REF_UNAVAILABLE')
        return (error as { refName: string }).refName
    }
    throw new Error('expected a refusal')
}

describe('header substitution', () => {
    test('a whole value, with or without a scheme prefix in any case, is replaced by the trimmed value', () => {
        const out = run('http://h/', {
            authorization: 'Bearer ${RISU_A_KEY}',
            'x-api-key': '  ${RISU_B_TOKEN}  ',
            'x-a': 'bearer\t${RISU_A_KEY}',
            'x-b': 'DEEPL-AUTH-KEY ${RISU_A_KEY}',
            'x-c': 'Key ${RISU_A_KEY}',
            'x-d': 'token ${RISU_A_KEY}',
            plain: 'untouched',
        })
        expect(out.headers).toEqual({
            authorization: 'Bearer value-a',
            'x-api-key': 'value-b',
            'x-a': 'bearer\tvalue-a',
            'x-b': 'DEEPL-AUTH-KEY value-a',
            'x-c': 'Key value-a',
            'x-d': 'token value-a',
            plain: 'untouched',
        })
        expect(out.substitutedHeaderNames.sort()).toEqual(['authorization', 'x-a', 'x-api-key', 'x-b', 'x-c', 'x-d'])
    })

    test.each([
        'Basic ${RISU_A_KEY}', '${RISU_A_KEY}x', 'x${RISU_A_KEY}', '${ RISU_A_KEY }', '${risu_a_key}', '${RISU-A-KEY}', '${${RISU_A_KEY}}',
        '$RISU_A_KEY', '${RISU_A_KEY} ${RISU_B_TOKEN}', 'Bearer', '',
    ])('a value outside the grammar is forwarded as it is: %s', (value) => {
        const out = run('http://h/', { 'x-v': value })
        expect(out.headers).toEqual({ 'x-v': value })
        expect(out.substitutedHeaderNames).toEqual([])
    })

    test('a value that is no header-legal string is refused for its name', () => {
        expect(refused('http://h/', { 'x-v': '${RISU_EURO_KEY}' })).toBe('RISU_EURO_KEY')
    })
})

describe('query substitution', () => {
    test('a query value that is a reference is replaced by the encoded value and every other byte stays', () => {
        const out = run('http://h/p%20q?q=a+b%20c&key=${RISU_AMP_KEY}&x=%7E&flag&=&k=a=b#${RISU_A_KEY}')
        expect(out.url).toBe(`http://h/p%20q?q=a+b%20c&key=${encodeURIComponent('a&b c+d/é')}&x=%7E&flag&=&k=a=b#\${RISU_A_KEY}`)
    })

    test('the percent-encoded and plus forms of a reference decode to a reference', () => {
        expect(run('http://h/?k=%24%7BRISU_A_KEY%7D').url).toBe('http://h/?k=value-a')
        expect(run('http://h/?k=%24%7bRISU_B_TOKEN%7d').url).toBe('http://h/?k=value-b')
        expect(run('http://h/?k=Bearer+%24%7BRISU_A_KEY%7D').url).toBe(`http://h/?k=${encodeURIComponent('Bearer value-a')}`)
        expect(run('http://h/?k=%20${RISU_A_KEY}%20').url).toBe('http://h/?k=value-a')
    })

    test('a double-encoded or partial reference is left alone; path, userinfo and fragment are never touched', () => {
        for (const url of [
            'http://h/?k=%2524%257BRISU_A_KEY%257D', 'http://h/?k=x${RISU_A_KEY}', 'http://h/${RISU_A_KEY}', 'http://h/?k=1#k=${RISU_A_KEY}',
            'http://h/?${RISU_A_KEY}', 'http://h/?k=${RISU_A_KEY}${RISU_B_TOKEN}',
        ]) {
            expect(run(url).url).toBe(url)
        }
    })

    test('a value that is not header-legal is still a legal query value', () => {
        expect(run('http://h/?k=${RISU_EURO_KEY}').url).toBe(`http://h/?k=${encodeURIComponent('price€')}`)
    })
})

describe('fail closed', () => {
    test.each([
        ['an unset name', 'RISU_MISSING_KEY'],
        ['a name the policy does not allow', 'OTHER_NAME'],
        ['an empty value', 'RISU_EMPTY_KEY'],
        ['a value with a control character', 'RISU_CTRL_KEY'],
        ['a multiline value', 'RISU_LINES_KEY'],
    ])('%s refuses in a header and in the query, naming the reference only', (_label, name) => {
        expect(refused('http://h/', { authorization: `Bearer \${${name}}` })).toBe(name)
        expect(refused(`http://h/?k=\${${name}}`)).toBe(name)
    })

    test('one unresolvable reference refuses the whole request', () => {
        expect(refused('http://h/?a=${RISU_A_KEY}', { x: '${RISU_B_TOKEN}', y: '${RISU_MISSING_KEY}' })).toBe('RISU_MISSING_KEY')
        expect(refused('http://h/?a=${RISU_A_KEY}&b=${RISU_MISSING_KEY}', { x: '${RISU_B_TOKEN}' })).toBe('RISU_MISSING_KEY')
    })

    test('the 400 body names the reference and never carries a value', () => {
        const error = new mod.SecretRefUnavailableError('RISU_A_KEY')
        expect(mod.secretRefErrorBody(error)).toEqual({ error: 'Secret reference unavailable', code: 'SECRET_REF_UNAVAILABLE', name: 'RISU_A_KEY' })
        expect(mod.SECRET_REF_ERROR_HEADER).toBe('risu-secret-ref-error')
        try {
            run('http://h/', { x: '${RISU_EMPTY_KEY}', y: '${RISU_A_KEY}' })
        } catch (caught) {
            expect(JSON.stringify(mod.secretRefErrorBody(caught as Error)) + (caught as Error).message).not.toContain('value-a')
        }
    })
})

describe('parity with the page tripwire', () => {
    const corpus = [
        'http://h/?k=${RISU_A_KEY}', 'http://h/?k=Bearer ${RISU_A_KEY}', 'http://h/?k=bearer%20${RISU_A_KEY}', 'http://h/?k=Basic ${RISU_A_KEY}',
        'http://h/?k=%24%7BRISU_A_KEY%7D', 'http://h/?k=%2524%257BRISU_A_KEY%257D', 'http://h/?k=+${RISU_A_KEY}+', 'http://h/?k=%2B${RISU_A_KEY}',
        'http://h/?a=1&k=${RISU_A_KEY}&b=2', 'http://h/?k=${RISU_A_KEY}x', 'http://h/?k=${risu_a_key}', 'http://h/?k=${ RISU_A_KEY }',
        'http://h/?k=1&k=${RISU_A_KEY}', 'http://h/?k=\t${RISU_A_KEY}', 'http://h/?${RISU_A_KEY}', 'http://h/?k=Key%20${RISU_B_TOKEN}',
        'http://h/?k=Token+${RISU_B_TOKEN}', 'http://h/?k=DeepL-Auth-Key%20${RISU_A_KEY}', 'http://h/?k=${RISU_A_KEY}#x', 'http://h/#${RISU_A_KEY}',
    ]
    test.each(corpus)('the server substitutes exactly what the tripwire refuses: %s', (url) => {
        let tripwire = false
        try {
            assertNoSecretRef(undefined, url)
        } catch {
            tripwire = true
        }
        const changed = new URL(url).href !== run(new URL(url).href).url
        expect(changed).toBe(tripwire)
    })
})
