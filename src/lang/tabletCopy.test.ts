/**
 * Tablet polish copy (#1610): the Library count in the trash tab reads as a plural noun phrase
 * in every locale, and the Persona note placeholder is one line, because its input is single-line
 * and a newline would collapse and truncate it.
 */
import { describe, test, expect } from 'vitest'
import { languageEnglish } from './en'
import { languageKorean } from './ko'
import { languageChinese } from './cn'
import { languageChineseTraditional } from './zh-Hant'
import { languageVietnamese } from './vi'
import { languageGerman } from './de'
import { languageSpanish } from './es'
import { languageJapanese } from './ja'

const locales = [languageEnglish, languageKorean, languageChinese, languageChineseTraditional, languageVietnamese, languageGerman, languageSpanish, languageJapanese]

describe('libraryCharacterCount', () => {
    test('English reads 0 characters, 1 character, 5 characters', () => {
        expect(languageEnglish.libraryCharacterCount(0)).toBe('0 characters')
        expect(languageEnglish.libraryCharacterCount(1)).toBe('1 character')
        expect(languageEnglish.libraryCharacterCount(5)).toBe('5 characters')
    })
    test.each(locales.map((l, i) => [i, l] as const))('locale %i renders the count', (_i, l) => {
        for (const n of [0, 1, 5]) expect(l.libraryCharacterCount(n)).toContain(String(n))
    })
})

describe('personaNotePlaceholder', () => {
    test.each(locales.map((l, i) => [i, l] as const))('locale %i is a single line', (_i, l) => {
        expect(l.settingsPage.personaNotePlaceholder).not.toMatch(/[\r\n]/)
    })
})

describe('trashDesc', () => {
    test('does not repeat "Deleted characters"', () => {
        expect(languageEnglish.trashDesc.match(/characters/gi)?.length).toBe(1)
    })
})
