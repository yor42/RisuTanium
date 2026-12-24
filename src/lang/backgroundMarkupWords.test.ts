// @vitest-environment node
/**
 * The background markup list scans raw proposed text, but the display chain joins locale text around a tool call and a
 * Thoughts block before it renders. A locale fragment that held a marker character could complete a marker the raw scan
 * cannot see, so the fragments are pinned to characters that belong to no listed marker. The eight tables are read
 * directly (never the merged `language`), and a locale without a key falls back to English at runtime.
 */
import { describe, expect, test } from 'vitest'
import { languageEnglish } from './en'
import { languageKorean } from './ko'
import { languageChinese } from './cn'
import { languageChineseTraditional } from './zh-Hant'
import { languageVietnamese } from './vi'
import { languageGerman } from './de'
import { languageSpanish } from './es'
import { languageJapanese } from './ja'

const TABLES: ReadonlyArray<readonly [string, Readonly<Record<string, unknown>>]> = [
    ['en', languageEnglish], ['ko', languageKorean], ['cn', languageChinese], ['zh-Hant', languageChineseTraditional],
    ['vi', languageVietnamese], ['de', languageGerman], ['es', languageSpanish], ['ja', languageJapanese],
]

// Characters that start or finish a listed marker or a CBS marker: tags, macros, blocks, addresses, references, escapes.
const MARKER_CHARACTERS = /[<>{}#\/\\:=&@]/

describe('G1 the locale text joined around tool calls and Thoughts blocks holds no marker character', () => {
    test('there are eight tables, and English carries both keys', () => {
        expect(TABLES).toHaveLength(8)
        expect(typeof languageEnglish.cot).toBe('string')
        expect(languageEnglish.toolCalled).toContain('{{tool}}')
    })

    for (const [name, table] of TABLES) {
        test(`${name}: cot has no angle bracket`, () => {
            const cot = table.cot
            if (cot === undefined) {
                return
            }
            expect(typeof cot).toBe('string')
            expect(cot as string).not.toMatch(/[<>]/)
        })

        test(`${name}: the toolCalled fragments around the tool name hold no marker character`, () => {
            const called = table.toolCalled
            if (called === undefined) {
                return
            }
            expect(typeof called).toBe('string')
            const parts = (called as string).split('{{tool}}')
            expect(parts).toHaveLength(2)
            for (const fragment of parts) {
                expect(fragment).not.toMatch(MARKER_CHARACTERS)
            }
        })
    }
})
