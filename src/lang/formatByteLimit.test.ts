import { describe, expect, test } from 'vitest'
import { formatByteLimit, formatDecimalSize, limitInMegabytes } from './formatByteLimit'
import { languageEnglish as en } from './en'
import { languageSpanish as es } from './es'
import { languageVietnamese as vi } from './vi'
import { languageJapanese as ja } from './ja'
import { languageChinese as cn } from './cn'
import { languageChineseTraditional as zhHant } from './zh-Hant'

describe('size strings use decimal megabytes', () => {
    test('the figure is true for the MB unit word', () => {
        expect(limitInMegabytes(100 * 1024 * 1024)).toBe(104)
        expect(limitInMegabytes(1024 * 1024)).toBe(1)
        expect(limitInMegabytes(999_999)).toBe(0)
    })

    test('formatByteLimit prints MB below 1 GB and GB from 1 GB up', () => {
        expect(formatByteLimit(100 * 1024 * 1024)).toBe('104 MB')
        expect(formatByteLimit(200 * 1024 * 1024)).toBe('209 MB')
        expect(formatByteLimit(1024 * 1024 * 1024)).toBe('1.07 GB')
        expect(formatByteLimit(2_000_000_000)).toBe('2 GB')
    })
})

describe('joined-fragment glitches', () => {
    test('vi and es keep the product name intact in the toggle label', () => {
        expect(`${vi.enable} ${vi.HypaMemory}`).toMatch(/ HypaMemory$/)
        expect(`${es.enable} ${es.HypaMemory}`).toMatch(/ HypaMemory$/)
    })

    test('the floating-button label uses each locale\'s own comma', () => {
        const label = (l: { chatShellJumpLatest: string, chatShellNewCount: (count: number) => string, chatShellJumpLatestWithNew: (jump: string, newCount: string) => string }) => l.chatShellJumpLatestWithNew(l.chatShellJumpLatest, l.chatShellNewCount(3))
        expect(label(en)).toBe('Jump to latest, 3 new')
        expect(label(cn)).toContain('，')
        expect(label(zhHant)).toContain('，')
        expect(label(ja)).toContain(', ')
        expect(label(ja)).not.toContain('、')
    })
})

describe('formatDecimalSize', () => {
    test.each([
        [0, '0 B'],
        [999, '999 B'],
        [1000, '1 KB'],
        [1536, '1.5 KB'],
        [999_999, '999.9 KB'],
        [1_000_000, '1 MB'],
        [1_000_000_000, '1 GB'],
        [5 * 1024 * 1024, '5 MB'],
        [100 * 1024 * 1024, '104 MB'],
        [3 * 1024 * 1024 * 1024, '3.2 GB'],
    ])('%d bytes read as %s', (bytes, text) => {
        expect(formatDecimalSize(bytes)).toBe(text)
    })
})
