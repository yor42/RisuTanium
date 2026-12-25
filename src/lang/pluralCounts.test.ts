/**
 * Count-branching strings (#1091): at a count of 1 English must not read "1 summaries",
 * "1 presets" or "1 custom models", and every locale must still render the count at 0 and many.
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

type Lang = typeof languageEnglish

interface Case {
    name: string
    call: (l: Lang, n: number) => string
    /** English text at a count of 1, and a fragment the plural form must contain at 5. */
    one: string
    five: string
    /** The string reads a count of 0 as a word ("No notes"), so the digit checks skip 0 for this case only. */
    zeroWord?: boolean
    /** The string reads a count of 1 as a word ("A scheduled run"), so the digit check skips 1 for this case only. */
    oneWord?: boolean
}

const cases: Case[] = [
    { name: 'chroMemorySearched', call: (l, n) => l.chroMemorySearched(n, n), one: 'Searched 1 older message (1 piece)', five: 'Searched 5 older messages (5 pieces)' },
    { name: 'chroMemoryMadeRoom', call: (l, n) => l.chroMemoryMadeRoom(n, n), one: 'Left out 1 more message (1 token) to make room', five: 'Left out 5 more messages (5 tokens) to make room' },
    { name: 'chroMemoryItemsDropped', call: (l, n) => l.chroMemoryItemsDropped(n), one: '1 found item did not fit', five: '5 found items did not fit' },
    { name: 'chroMemoryLoreRemoved', call: (l, n) => l.chroMemoryLoreRemoved(n), one: '1 recalled lorebook entry left out to make room', five: '5 recalled lorebook entries left out to make room' },
    { name: 'connectionsUsedByPresets', call: (l, n) => l.connectionsUsedByPresets(n), one: 'Used by 1 preset', five: 'Used by 5 presets' },
    { name: 'connectionsUsedByModels', call: (l, n) => l.connectionsUsedByModels(n), one: 'Used by 1 custom model', five: 'Used by 5 custom models' },
    { name: 'presetTrashEmptyConfirm', call: (l, n) => l.presetTrashEmptyConfirm(n), one: 'Permanently delete 1 preset and its restore points?', five: 'Permanently delete 5 presets and their restore points?' },
    { name: 'hypaV3Modal.bulkApplyConfirm', call: (l, n) => l.hypaV3Modal.bulkApplyConfirm(n + 1, n), one: 'Merge the 2 selected summaries into one? This removes 1 of them. This cannot be undone.', five: 'Merge the 6 selected summaries into one? This removes 5 of them. This cannot be undone.' },
    { name: 'hypaV3Modal.exportToLorebookConfirm', call: (l, n) => l.hypaV3Modal.exportToLorebookConfirm(n), one: 'Add 1 summary to this chat\'s lorebook as a new entry?', five: 'Add 5 summaries to this chat\'s lorebook as new entries?' },
    { name: 'hypaV3Modal.importFromLorebookConfirm', call: (l, n) => l.hypaV3Modal.importFromLorebookConfirm(n), one: 'Add 1 entry from this chat\'s lorebook as a new summary,', five: 'Add 5 entries from this chat\'s lorebook as new summaries,' },
    { name: 'hypaV3Modal.lorebookTransferSkippedNote', call: (l, n) => l.hypaV3Modal.lorebookTransferSkippedNote(n), one: '1 already present will be skipped.', five: '5 already present will be skipped.' },
    { name: 'hypaV3Modal.exportToLorebookDone', call: (l, n) => l.hypaV3Modal.exportToLorebookDone(n), one: 'Added 1 entry to this chat\'s lorebook.', five: 'Added 5 entries to this chat\'s lorebook.' },
    { name: 'hypaV3Modal.importFromLorebookDone', call: (l, n) => l.hypaV3Modal.importFromLorebookDone(n), one: 'Added 1 summary.', five: 'Added 5 summaries.' },
    { name: 'scheduledRuns.runChangedFilesAtLeast', call: (l, n) => l.scheduledRuns.runChangedFilesAtLeast(n), one: 'A scheduled run stopped after changing at least 1 file', five: 'A scheduled run stopped after changing at least 5 files' },
    { name: 'scheduledRuns.runsChangedNotice', call: (l, n) => l.scheduledRuns.runsChangedNotice(n), one: 'A scheduled run changed files', five: '5 scheduled runs changed files', oneWord: true },
    { name: 'scheduledRuns.runsNotListed', call: (l, n) => l.scheduledRuns.runsNotListed(n), one: '1 more run changed files.', five: '5 more runs changed files.' },
    { name: 'scheduledRuns.runsChangedAnnounce', call: (l, n) => l.scheduledRuns.runsChangedAnnounce(n), one: "A scheduled run changed files. You can also undo this later in the assistant's settings, under Recent folder changes.", five: "5 scheduled runs changed files. You can also undo these later in each assistant's settings, under Recent folder changes.", oneWord: true },
    { name: 'utility.memory.summaryNotes', call: (l, n) => l.utility.memory.summaryNotes(n), one: '1 note', five: '5 notes', zeroWord: true },
    { name: 'utility.memory.notesUnreadable', call: (l, n) => l.utility.memory.notesUnreadable(n), one: '1 note was saved by a newer version of the app and isn\'t shown.', five: '5 notes were saved by a newer version of the app and aren\'t shown.' },
    { name: 'utility.memory.clearCount', call: (l, n) => l.utility.memory.clearCount(n), one: '1 note will be deleted permanently.', five: '5 notes will be deleted permanently.' },
    { name: 'utility.memory.clearKeepsNewer', call: (l, n) => l.utility.memory.clearKeepsNewer(n), one: '1 note saved by a newer version of the app will be kept.', five: '5 notes saved by a newer version of the app will be kept.' },
]

const locales: Array<[string, Lang]> = [
    ['ko', languageKorean as unknown as Lang],
    ['cn', languageChinese as unknown as Lang],
    ['zh-Hant', languageChineseTraditional as unknown as Lang],
    ['vi', languageVietnamese as unknown as Lang],
    ['de', languageGerman as unknown as Lang],
    ['es', languageSpanish as unknown as Lang],
    ['ja', languageJapanese as unknown as Lang],
]

describe('English count-branching strings', () => {
    test.each(cases)('$name: 1 is singular, 5 is plural', ({ call, one, five }) => {
        expect(call(languageEnglish, 1)).toContain(one)
        expect(call(languageEnglish, 5)).toContain(five)
    })

    test.each(cases.filter(c => c.name !== 'hypaV3Modal.bulkApplyConfirm' && c.zeroWord !== true))('$name: 0 keeps the plural form', ({ call, five }) => {
        const zero = call(languageEnglish, 0)
        expect(zero).toContain(five.replace(/5/g, '0'))
    })

    test('a count that reads 0 as a word says so, and 1 and 5 still carry their digit', () => {
        expect(languageEnglish.utility.memory.summaryNotes(0)).toBe('No notes')
        expect(cases.filter(c => c.zeroWord === true).map(c => c.name)).toEqual(['utility.memory.summaryNotes'])
    })
})

describe('every locale renders the count', () => {
    for (const [code, lang] of locales) {
        test.each(cases)(`${code} $name`, ({ name, call, zeroWord, oneWord }) => {
            for (const n of [0, 1, 5]) {
                const text = call(lang, n)
                expect(typeof text).toBe('string')
                // bulkApplyConfirm shows the merged count (n + 1); its removed count may read as a word at 1.
                // A zero-word case may read 0 as a word, and a one-word case 1, so only that count skips the digit check.
                if (!(zeroWord === true && n === 0) && !(oneWord === true && n === 1)) expect(text).toContain(String(name === 'hypaV3Modal.bulkApplyConfirm' ? n + 1 : n))
                expect(text).not.toMatch(/undefined|NaN|\{\w+\}/)
            }
        })
    }
})

// The notice names the settings section by its heading, so a renamed heading must not strand it.
describe('the scheduled-run notice names the Recent folder changes heading', () => {
    const all: Array<[string, Lang]> = [['en', languageEnglish], ...locales]
    test.each(all)('%s', (_code, lang) => {
        const heading = lang.utility.workspaces.folderRecentChanges
        for (const n of [1, 5]) {
            const ends = lang.scheduledRuns.runsChangedEnds(n)
            expect(ends).toContain(heading)
            expect(lang.scheduledRuns.runsNotListed(n)).toContain(heading)
            expect(lang.scheduledRuns.runsChangedAnnounce(n)).toContain(ends)
        }
    })
})

describe('German and Spanish singular forms', () => {
    test('Studio counts use the singular only for one item', () => {
        expect(languageGerman.studioItemCount(1)).toBe('1 Element')
        expect(languageSpanish.studioItemCount(1)).toBe('1 elemento')
        for (const count of [0, 2]) {
            expect(languageGerman.studioItemCount(count)).toBe(`${count} Elemente`)
            expect(languageSpanish.studioItemCount(count)).toBe(`${count} elementos`)
        }
    })

    test('de reads 1 as singular', () => {
        expect(languageGerman.connectionsUsedByPresets(1)).toBe('Von 1 Voreinstellung verwendet')
        expect(languageGerman.chroMemoryItemsDropped(1)).toBe('1 gefundener Eintrag passte nicht')
        expect(languageGerman.hypaV3Modal.importFromLorebookDone(1)).toBe('1 Zusammenfassung wurde hinzugefügt.')
        expect(languageGerman.hypaV3Modal.bulkApplyConfirm(2, 1)).toContain('Die übrige Zusammenfassung wird entfernt.')
    })
    test('es reads 1 as singular', () => {
        expect(languageSpanish.connectionsUsedByModels(1)).toBe('Usada por 1 modelo personalizado')
        expect(languageSpanish.chroMemoryItemsDropped(1)).toBe('1 elemento encontrado no cupo')
        expect(languageSpanish.hypaV3Modal.importFromLorebookDone(1)).toBe('Se añadió 1 resumen.')
        expect(languageSpanish.hypaV3Modal.bulkApplyConfirm(2, 1)).toContain('El otro resumen se eliminará.')
    })
})
