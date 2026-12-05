import { describe, expect, test } from 'vitest'
import { joinDataLine } from './dataLine'

describe('joinDataLine', () => {
    test('a line without a stop and a reason become two sentences', () => {
        expect(joinDataLine("Your data wasn't changed", 'The file could not be read.')).toBe("Your data wasn't changed. The file could not be read.")
    })
    test('a line that ends in a stop is joined with a space only, in Latin and CJK', () => {
        expect(joinDataLine('Saved.', 'Why.')).toBe('Saved. Why.')
        expect(joinDataLine('変更しませんでした。', 'x')).toBe('変更しませんでした。 x')
    })
    test('no reason leaves the line alone', () => {
        expect(joinDataLine('Same', undefined)).toBe('Same')
        expect(joinDataLine('Same', '')).toBe('Same')
    })
})
