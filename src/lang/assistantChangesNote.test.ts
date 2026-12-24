/**
 * The approval note of a Node assistant folder says a change can be undone only while its Undo copy is kept:
 * a server's Undo limits can be lower than the changes one reply may make.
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

describe('the assistant changes note', () => {
    test('the English note says an undo needs the kept copy', () => {
        expect(languageEnglish.toolApprovalAssistantChangesNote(12)).toBe('Allowed changes run without asking, up to 12 per reply, and each can be undone from the steps while its Undo copy is kept. Runnable files, instruction files and changes without an Undo copy still ask. "Always" lasts until you turn it off in this assistant\'s settings or turn off its workspace folder.')
    })

    // The word for "kept" is the one the delete note of the same language already uses.
    test.each([
        ['ko', languageKorean, '보관'],
        ['cn', languageChinese, '保留'],
        ['zh-Hant', languageChineseTraditional, '保留'],
        ['vi', languageVietnamese, 'còn được giữ'],
        ['de', languageGerman, 'aufbewahrt'],
        ['es', languageSpanish, 'conserve'],
        ['ja', languageJapanese, '保持されて'],
    ])('the %s note says an undo needs the kept copy', (_name, locale, kept) => {
        expect(locale.toolApprovalFileDeletesNote(12)).toContain(kept)
        expect(locale.toolApprovalAssistantChangesNote(12)).toContain(kept)
        expect(locale.toolApprovalAssistantChangesNote(12)).toContain('12')
    })
})
