/**
 * The RapidCBS switch row on the legacy Advanced list and the Advanced page shell: a check bound to
 * `rapidCbsEngine`, shown only while `useExperimental` is exactly true, placed once in `adv.experimental`, and the help
 * text of every locale links the third-party notices file.
 *
 * MOCKED: the platform module (the Advanced list reads it for its conditions). The data is real.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

import { languageEnglish } from 'src/lang/en'
import { languageKorean } from 'src/lang/ko'
import { languageChinese } from 'src/lang/cn'
import { languageChineseTraditional } from 'src/lang/zh-Hant'
import { languageVietnamese } from 'src/lang/vi'
import { languageGerman } from 'src/lang/de'
import { languageSpanish } from 'src/lang/es'
import { languageJapanese } from 'src/lang/ja'
import type { Database } from 'src/ts/storage/database.svelte'
import { advancedSettingsItems } from './advancedSettingsData'
import { advancedSectionOfRow, advancedShellItems, advancedShellRowIds } from './advancedShellSettingsData'
import type { SettingContext } from './types'

const ROW_ID = 'adv.exp.rapidCbs'
const NOTICES_LINK = '](https://github.com/yor42/RisuTanium/blob/main/THIRD_PARTY_NOTICES.md)'

function ctxWith(db: Partial<Database>): SettingContext {
    return { db: db as Database, modelInfo: {} as SettingContext['modelInfo'], subModelInfo: {} as SettingContext['subModelInfo'] }
}

const LOCALES: readonly [string, unknown][] = [
    ['en', languageEnglish], ['ko', languageKorean], ['cn', languageChinese], ['zh-Hant', languageChineseTraditional],
    ['vi', languageVietnamese], ['de', languageGerman], ['es', languageSpanish], ['ja', languageJapanese],
]

describe('the RapidCBS switch row', () => {
    test('reproducer: a check bound to the field, gated on useExperimental === true, once on each page, in adv.experimental', () => {
        const legacyRows = advancedSettingsItems.filter((item) => item.id === ROW_ID)
        expect(legacyRows).toHaveLength(1)
        const row = legacyRows[0]
        expect(row.type).toBe('check')
        if (row.type !== 'check') throw new Error('not a check row')
        expect(row.bindKey).toBe('rapidCbsEngine')
        expect(row.setValue).toBeUndefined()
        expect(row.condition?.(ctxWith({}))).toBe(false)
        expect(row.condition?.(ctxWith({ useExperimental: false }))).toBe(false)
        expect(row.condition?.(ctxWith({ useExperimental: 'true' as unknown as boolean }))).toBe(false)
        expect(row.condition?.(ctxWith({ useExperimental: true }))).toBe(true)

        expect(advancedShellRowIds().filter((id) => id === ROW_ID)).toHaveLength(1)
        expect(advancedSectionOfRow(ROW_ID)).toBe('adv.experimental')
        expect(advancedShellItems.find((item) => item.id === ROW_ID)).toBe(row)
    })

    test.each(LOCALES)('reproducer: the %s label names RapidCBS and its help links the notices file', (_name, locale) => {
        const strings = locale as { rapidCbsEngine?: string, help: { rapidCbsEngine?: string } }
        expect(strings.rapidCbsEngine).toContain('RapidCBS')
        expect(strings.help.rapidCbsEngine).toContain(NOTICES_LINK)
    })

    test('the English label says experimental', () => {
        expect(languageEnglish.rapidCbsEngine).toMatch(/experimental/i)
    })
})
