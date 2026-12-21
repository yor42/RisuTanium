// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { limitText, measureText, projectReadAloudText } from '../readAloudText'

describe('what a reply reads as (T-P1, T-P2)', () => {
    it('T-P1: fenced code of either fence, any length, becomes a paragraph break and an unclosed one runs to the end', () => {
        const text = 'Before.\n```js\nconst a = 1\n```\nAfter.\n~~~~\nx\n~~~~~\nLast.\n````\n```\nstill code\n````\nEnd.\n```\nunclosed code'
        const result = projectReadAloudText(text)
        expect(result.text).toBe('Before.\n\nAfter.\n\nLast.\n\nEnd.')
        expect(result.skipped).toBe(true)
        expect(result.cut).toBe(false)
    })

    it('T-P1: inline code and an indented fence marker with a backtick info string are not fences', () => {
        const result = projectReadAloudText('Use `npm test` now.\n```not a fence```\nDone.')
        expect(result.text).toBe('Use `npm test` now. ```not a fence``` Done.')
        expect(result.skipped).toBe(false)
    })

    it('T-P2: a Markdown link keeps its label; autolinks and bare addresses are removed; trailing punctuation stays', () => {
        const text = 'See [the guide](https://example.com/a_(b)) or <https://example.org/x> and https://example.net/p?q=1, then www.example.io/z. Also ftp://files.example/a;'
        const result = projectReadAloudText(text)
        expect(result.text).toBe('See the guide) or and , then . Also ;')
        expect(result.skipped).toBe(true)
        expect(projectReadAloudText('No links here.').skipped).toBe(false)
        expect(projectReadAloudText('An image ![a cat](https://example.com/cat.png) shown.').text).toBe('An image a cat shown.')
    })

    it('T-P2: a text of only an address or a code block is empty', () => {
        expect(projectReadAloudText('https://example.com').text).toBe('')
        expect(projectReadAloudText('```\ncode\n```').text).toBe('')
        expect(projectReadAloudText('   \n\n ').text).toBe('')
    })

    it('T-P3: line endings are unified and whitespace collapses, keeping a blank line as a paragraph break', () => {
        expect(projectReadAloudText('One   two\r\nthree\r\rFour\t five\n\n\n\nSix').text).toBe('One two three\n\nFour five\n\nSix')
    })
})

describe('the input limit (T-P4, T-P5, T-P6)', () => {
    const limit = (value: number, unit: 'codePoints' | 'utf8Bytes' | 'providerTokens' = 'codePoints') => ({ value, unit })

    it('T-P4: a text within the limit is untouched, and no limit means no cut', () => {
        expect(projectReadAloudText('Short text.', limit(11))).toEqual({ text: 'Short text.', cut: false, skipped: false })
        expect(projectReadAloudText('Short text.')).toEqual({ text: 'Short text.', cut: false, skipped: false })
    })

    it('T-P4: it cuts at the last sentence boundary within the limit, including closing quotes and brackets', () => {
        expect(limitText('First one. Second one. Third one.', limit(25))).toEqual({ text: 'First one. Second one.', cut: true })
        expect(limitText('He said "Go." Then left. More text', limit(24))).toEqual({ text: 'He said "Go." Then left.', cut: true })
        expect(limitText('Why? Because! And so on', limit(12))).toEqual({ text: 'Why?', cut: true })
        expect(limitText('日本語です。 次の文です。', limit(8))).toEqual({ text: '日本語です。', cut: true })
    })

    it('T-P4: a period inside a number is not a sentence boundary', () => {
        expect(limitText('Version 3.5 is out now, thanks', limit(10))).toEqual({ text: 'Version', cut: true })
    })

    it('T-P5: a blank line is a boundary; with no sentence end it falls back to the last whitespace, then a hard cut', () => {
        expect(limitText('A heading\n\nand then a long body without end', limit(20))).toEqual({ text: 'A heading', cut: true })
        expect(limitText('no punctuation in this long line', limit(15))).toEqual({ text: 'no punctuation', cut: true })
        expect(limitText('abcdefghijklmnop', limit(6))).toEqual({ text: 'abcdef', cut: true })
        expect(limitText('hello world', limit(5))).toEqual({ text: 'hello', cut: true })
    })

    it('T-P6: the unit is respected and a code point is never split', () => {
        expect(measureText('aé€\u{1F600}', 'codePoints')).toBe(4)
        expect(measureText('aé€\u{1F600}', 'utf8Bytes')).toBe(1 + 2 + 3 + 4)
        expect(measureText('aé€\u{1F600}', 'providerTokens')).toBe(4)
        expect(limitText('\u{1F600}\u{1F600}\u{1F600}\u{1F600}', limit(8, 'utf8Bytes'))).toEqual({ text: '\u{1F600}\u{1F600}', cut: true })
        expect(limitText('\u{1F600}\u{1F600}\u{1F600}', limit(3, 'codePoints'))).toEqual({ text: '\u{1F600}\u{1F600}\u{1F600}', cut: false })
        expect(limitText('\u{1F600}\u{1F600}\u{1F600}', limit(2, 'providerTokens'))).toEqual({ text: '\u{1F600}\u{1F600}', cut: true })
    })

    it('the cut applies after code and addresses are removed, so skipped text never uses the limit', () => {
        const result = projectReadAloudText('```\n' + 'x'.repeat(500) + '\n```\nOne. Two. Three.', limit(10))
        expect(result).toEqual({ text: 'One. Two.', cut: true, skipped: true })
    })
})
