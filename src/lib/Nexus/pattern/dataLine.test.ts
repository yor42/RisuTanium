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
    test('a Chinese or Japanese line without a stop takes the full-width stop and no space; Korean keeps the Latin stop', () => {
        expect(joinDataLine('您的数据未被更改', 'x')).toBe('您的数据未被更改。x')
        expect(joinDataLine('データは変更されていません', 'x')).toBe('データは変更されていません。x')
        expect(joinDataLine('데이터는 변경되지 않았습니다', 'x')).toBe('데이터는 변경되지 않았습니다. x')
    })
    test('no reason leaves the line alone', () => {
        expect(joinDataLine('Same', undefined)).toBe('Same')
        expect(joinDataLine('Same', '')).toBe('Same')
    })
})
