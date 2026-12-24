// @vitest-environment jsdom
/**
 * The named character references the link warning and the markup classifier decode are the ones an HTML attribute value
 * decodes to the same character, checked against the DOM parser's own decoding.
 */
import { describe, expect, test } from 'vitest'

import { decodeCharacterReferences } from '../irisLinks'

const NAMES = ['Tab', 'NewLine', 'sol', 'colon', 'bsol', 'period', 'commat'] as const

describe('L7 the seven named references against the attribute decoding of the DOM', () => {
    for (const name of NAMES) {
        test(`&${name}; decodes to the character an attribute value decodes it to`, () => {
            const holder = document.createElement('div')
            holder.innerHTML = `<a href="x&${name};y"></a>`
            const attribute = holder.querySelector('a')?.getAttribute('href')
            expect(attribute).not.toBe(`x&${name};y`)
            expect(decodeCharacterReferences(`x&${name};y`)).toBe(attribute)
        })
    }

    test('a numeric reference decodes the same way as the attribute decoding', () => {
        const holder = document.createElement('div')
        holder.innerHTML = '<a href="&#47;&#x2F;h.invalid"></a>'
        expect(decodeCharacterReferences('&#47;&#x2F;h.invalid')).toBe(holder.querySelector('a')?.getAttribute('href'))
    })
})
