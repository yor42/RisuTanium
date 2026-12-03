// @vitest-environment node
/**
 * The Studio-off outcome texts name the Settings page that holds the Studio switch (Accessibility), in every locale, and never the
 * Display page. Reproducer: the texts named the Display page before. The locale objects are imported directly, as the locale parity test does.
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

type Locale = { accessibility: string, display: string, iris: Record<string, string> }

const LOCALES: Array<[string, unknown]> = [
    ['en', languageEnglish], ['ko', languageKorean], ['cn', languageChinese], ['zh-Hant', languageChineseTraditional],
    ['vi', languageVietnamese], ['de', languageGerman], ['es', languageSpanish], ['ja', languageJapanese],
]
const KEYS = ['proposalAppliedStudioOff', 'proposalPartialStudioOff']

describe('S5 the Studio-off texts name the Accessibility page in all 8 locales', () => {
    test('there are 8 locales', () => {
        expect(LOCALES).toHaveLength(8)
    })

    describe.each(LOCALES)('%s', (_name, module) => {
        const locale = module as Locale
        test.each(KEYS)('%s contains the accessibility page name and not the display page name', (key) => {
            const text = locale.iris[key]
            expect(typeof text).toBe('string')
            expect(locale.accessibility.length).toBeGreaterThan(0)
            expect(locale.display.length).toBeGreaterThan(0)
            expect(text).toContain(locale.accessibility)
            expect(text).not.toContain(locale.display)
        })
    })

    test('the English texts name the switch by its label', () => {
        for (const key of KEYS) expect(languageEnglish.iris[key as 'proposalAppliedStudioOff']).toContain('Studio (preview)')
    })
})
