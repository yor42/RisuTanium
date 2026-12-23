import { describe, expect, test } from 'vitest'
import { LINE_END, lastLineEnd } from './streamLines'

const bytes = (text: string) => new TextEncoder().encode(text)

/** The complete lines of a buffer, the way the transforms read them. */
function completeLines(text: string, final = false): string[] | null {
    const found = lastLineEnd(text, final)
    return found ? text.slice(0, found.termStart).split(LINE_END) : null
}

describe('lastLineEnd', () => {
    test('T29 LF, CRLF and bare CR are line ends', () => {
        expect(lastLineEnd('a\nb')).toEqual({ end: 2, termStart: 1 })
        expect(lastLineEnd('a\r\nb')).toEqual({ end: 3, termStart: 1 })
        expect(lastLineEnd('a\rb')).toEqual({ end: 2, termStart: 1 })
    })

    test('T29 a final CR is held back, and a line end at flush', () => {
        expect(lastLineEnd('a\r')).toBeNull()
        expect(lastLineEnd('a\r', true)).toEqual({ end: 2, termStart: 1 })
        expect(lastLineEnd('a\n\r')).toEqual({ end: 2, termStart: 1 })
        expect(lastLineEnd('a\r\r')).toEqual({ end: 2, termStart: 1 })
        expect(lastLineEnd('a\r\r', true)).toEqual({ end: 3, termStart: 2 })
    })

    test('T29 a CRLF counts once, also when it ends the buffer', () => {
        expect(lastLineEnd('a\r\n')).toEqual({ end: 3, termStart: 1 })
        expect(completeLines('a\r\nb\r\n')).toEqual(['a', 'b'])
        expect(completeLines('x\r\r\n')).toEqual(['x', ''])
    })

    test('T29 a leading line end leaves one blank line, an empty buffer none', () => {
        expect(lastLineEnd('\nx')).toEqual({ end: 1, termStart: 0 })
        expect(completeLines('\nx')).toEqual([''])
        expect(completeLines('\r\nx')).toEqual([''])
        expect(lastLineEnd('')).toBeNull()
        expect(lastLineEnd('', true)).toBeNull()
        expect(lastLineEnd('abc')).toBeNull()
    })

    test('T29 bytes and text give the same indices, also around multi-byte characters', () => {
        // ASCII-only texts, where a byte index equals a text index.
        for (const text of ['a\r\nb', 'x\n\r', '\r\r\n', 'ab', 'a\r']) {
            for (const final of [false, true]) {
                expect(lastLineEnd(bytes(text), final)).toEqual(lastLineEnd(text, final))
            }
        }
        const text = '한\r\n글'
        const byteEnd = lastLineEnd(bytes(text))
        expect(byteEnd).toEqual({ end: 5, termStart: 3 })
        expect(new TextDecoder().decode(bytes(text).subarray(0, byteEnd!.termStart))).toBe('한')
    })
})
