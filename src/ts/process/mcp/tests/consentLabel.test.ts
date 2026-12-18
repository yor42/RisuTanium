/**
 * The label helpers of the consent surfaces: untrusted names reach a prompt only as one clipped line. Diagnostic units
 * of `consentLabelText` and `consentLabelLines`.
 */
import { describe, expect, test } from 'vitest'
import { consentLabelLines, consentLabelText } from '../consentLabel'

const ch = (code: number) => String.fromCodePoint(code)
const ELLIPSIS = ch(0x2026)
const GRIN = ch(0x1f600)
const RLO = ch(0x202e)

describe('consentLabelText', () => {
    test.each([
        ['LF', '\n'], ['CRLF', '\r\n'], ['tab', '\t'], ['NBSP', ch(0xa0)], ['LS', ch(0x2028)], ['PS', ch(0x2029)],
        ['NEL', ch(0x85)], ['RLO', RLO], ['isolate', ch(0x2066)], ['PDI', ch(0x2069)], ['ALM', ch(0x61c)], ['soft hyphen', ch(0xad)],
        ['tag', ch(0xe0041)],
    ])('%s becomes one space', (_name, separator) => {
        expect(consentLabelText(`a${separator}b`)).toBe('a b')
    })

    test('runs collapse and the ends are trimmed', () => {
        expect(consentLabelText('  a \n\n\t b  ')).toBe('a b')
    })

    test('quotes and backslashes are escaped', () => {
        expect(consentLabelText('x"y\\z')).toBe('x\\"y\\\\z')
    })

    test('the clip counts code points after collapsing and never splits an escape or a pair', () => {
        expect(consentLabelText('a\n\n\nb', 3)).toBe('a b')
        expect(consentLabelText('abcd', 3)).toBe(`abc${ELLIPSIS}`)
        expect(consentLabelText(`${GRIN}${GRIN}${GRIN}`, 2)).toBe(`${GRIN}${GRIN}${ELLIPSIS}`)
        expect(consentLabelText('ab"cd', 3)).toBe(`ab\\"${ELLIPSIS}`)
    })
})

describe('consentLabelLines', () => {
    test('is one line per element, drops empties and keeps four', () => {
        expect(consentLabelLines([`a\nWorkspace: X${RLO}`, '', ' \n ', 'b', 'c', 'd', 'e'])).toEqual(['a Workspace: X', 'b', 'c', 'd'])
        expect(consentLabelLines(undefined)).toEqual([])
    })

    test('is idempotent over producer output and clips at 160', () => {
        const once = consentLabelText('x"y')
        expect(consentLabelLines([once])).toEqual([once])
        expect(Array.from(consentLabelLines(['z'.repeat(300)])[0])).toHaveLength(161)
    })
})
