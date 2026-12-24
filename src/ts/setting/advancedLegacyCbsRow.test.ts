/**
 * The "Use legacy CBS parser" row on the legacy Advanced list and the Advanced page shell: one check bound to
 * `useLegacyCBS`, placed once in `adv.trouble`, whose help text links the third-party notices file in every locale
 * (the licence notice for the default RapidCBS engine).
 *
 * MOCKED: the platform module (the Advanced list reads it for its conditions) and the page's stores (a plain
 * `DBState`). The data and `setSettingValue` are real.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: {} },
    selIdState: { selId: -1 },
}) as unknown as typeof import('src/ts/stores.svelte'))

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
import { advancedSectionOfRow, advancedShellItems, advancedShellRowIds, unplacedLegacyAdvancedIds } from './advancedShellSettingsData'
import type { SettingContext } from './types'
import { setSettingValue } from './utils'
import { DBState } from 'src/ts/stores.svelte'

const ROW_ID = 'adv.legacyCBS'
const NOTICES_LINK = '](https://github.com/yor42/RisuTanium/blob/main/THIRD_PARTY_NOTICES.md)'

const LOCALES: readonly [string, unknown][] = [
    ['en', languageEnglish], ['ko', languageKorean], ['cn', languageChinese], ['zh-Hant', languageChineseTraditional],
    ['vi', languageVietnamese], ['de', languageGerman], ['es', languageSpanish], ['ja', languageJapanese],
]

describe('the legacy CBS parser row', () => {
    // Regression reproducer: the row does not exist on the pre-fix base.
    test('reproducer: one unconditional check bound to useLegacyCBS with a help key', () => {
        const rows = advancedSettingsItems.filter((item) => item.id === ROW_ID)
        expect(rows).toHaveLength(1)
        const row = rows[0]
        expect(row.type).toBe('check')
        if (row.type !== 'check') throw new Error('not a check row')
        expect(row.bindKey).toBe('useLegacyCBS')
        expect(row.condition).toBeUndefined()
        expect(row.helpKey).toBe('useLegacyCBS')
    })

    // The page shell reuses the same item, so it shares the help; a copy without helpKey would lose the notices link.
    test('reproducer: the shell places the same item once, in adv.trouble, with its help', () => {
        const row = advancedSettingsItems.find((item) => item.id === ROW_ID)
        expect(advancedShellItems.find((item) => item.id === ROW_ID)).toBe(row)
        expect(advancedShellRowIds().filter((id) => id === ROW_ID)).toHaveLength(1)
        expect(advancedSectionOfRow(ROW_ID)).toBe('adv.trouble')
        expect(unplacedLegacyAdvancedIds()).toEqual([])
        expect(advancedShellItems.find((item) => item.id === ROW_ID)?.helpKey).toBe('useLegacyCBS')
    })

    test.each(LOCALES)('reproducer: the %s label is set and its help links the notices file', (_name, locale) => {
        const strings = locale as { useLegacyCBS?: string, help: { useLegacyCBS?: string } }
        expect(strings.useLegacyCBS ?? '').not.toBe('')
        expect(strings.help.useLegacyCBS).toContain(NOTICES_LINK)
        expect(strings.help.useLegacyCBS).toContain('RapidCBS')
        expect(strings.help.useLegacyCBS).toContain('GPL-3.0-or-later')
    })

    describe('toggling', () => {
        beforeEach(() => {
            DBState.db = {} as Database
        })

        test('setSettingValue writes db.useLegacyCBS', () => {
            const row = advancedSettingsItems.find((item) => item.id === ROW_ID)
            if (!row) throw new Error('no row')
            const ctx: SettingContext = { db: DBState.db, modelInfo: {} as SettingContext['modelInfo'], subModelInfo: {} as SettingContext['subModelInfo'] }
            setSettingValue(row, true, ctx)
            expect(DBState.db.useLegacyCBS).toBe(true)
            setSettingValue(row, false, ctx)
            expect(DBState.db.useLegacyCBS).toBe(false)
        })
    })
})
