/**
 * #1271 S2: the English copy that names Hybrid. RR = regression reproducer (red on the pre-change base by assertion: the
 * old strings name only Utility conversations and no persona), CG = guard that a string keeps its shape.
 *
 * Saved conversations of both modes live in the one store, and a task preset can carry a Hybrid persona; every backup,
 * leave-out and label string that names either says so.
 */
import { describe, expect, test } from 'vitest'
import { language } from 'src/lang'

const CONVERSATION_STRINGS: Array<[string, string]> = [
    ['settingsShellDataScopeFullRtbHint', language.settingsShellDataScopeFullRtbHint],
    ['settingsShellDataKindConversations', language.settingsShellDataKindConversations],
    ['settingsShellDataLeaveOutConversations(2,1,true)', language.settingsShellDataLeaveOutConversations(2, 1, true)],
    ['settingsShellDataLeaveOutConversations(1,0,false)', language.settingsShellDataLeaveOutConversations(1, 0, false)],
    ['settingsShellDataLeaveOutConversations(0,1,false)', language.settingsShellDataLeaveOutConversations(0, 1, false)],
    ['backupConversationsConfirm', language.backupConversationsConfirm('2 saved Utility and Hybrid conversations')],
    ['rtbExportConversationsLeftOut(1)', language.rtbExportConversationsLeftOut(1)],
    ['rtbExportConversationsLeftOut(3)', language.rtbExportConversationsLeftOut(3)],
    ['rtbExportConversationsConfirm(1)', language.rtbExportConversationsConfirm(1, ['A'])],
    ['rtbExportConversationsConfirm(4)', language.rtbExportConversationsConfirm(4, ['A', 'B'])],
    ['saveItemConversationLabel', language.saveItemConversationLabel('Notes')],
]

describe('U13 (RR): the Hybrid copy', () => {
    test('RR: the Hybrid mode description is the ruled text', () => {
        expect(language.settingsShellModesDescHybrid).toBe('Work on writing or code with an assistant that speaks in a persona you set')
    })

    test('RR: every conversation string names both modes, in the plural "Utility and Hybrid" or the singular "Utility or Hybrid"', () => {
        for (const [name, text] of CONVERSATION_STRINGS) {
            expect(text, name).toMatch(/Utility (and|or) Hybrid/)
        }
        expect(language.settingsShellDataLeaveOutConversations(2, 0, false)).toContain('Utility and Hybrid conversations')
        expect(language.settingsShellDataLeaveOutConversations(1, 0, false)).toContain('Utility or Hybrid conversation')
        expect(language.settingsShellDataKindConversations).toContain('Utility and Hybrid conversations')
        expect(language.saveItemConversationLabel('Notes')).toContain('Utility or Hybrid conversation')
    })

    test('RR: no conversation string still names Utility conversations alone', () => {
        for (const [name, text] of CONVERSATION_STRINGS) {
            expect(text, name).not.toMatch(/Utility conversations?\b/)
        }
    })

    test('RR: the task-preset leave-out and backup strings say a preset can carry a Hybrid persona, for one and for several', () => {
        const texts = [
            language.settingsShellDataLeaveOutTaskPresets(1),
            language.settingsShellDataLeaveOutTaskPresets(2),
            language.backupTaskPresetsConfirm(1, ['Fixer']),
            language.backupTaskPresetsConfirm(2, ['Fixer', 'Other']),
        ]
        for (const text of texts) {
            expect(text).toContain('Hybrid persona')
        }
    })

    test('CG: the singular and plural task-preset leave-out strings keep their counts', () => {
        expect(language.settingsShellDataLeaveOutTaskPresets(1)).toContain('1 task preset')
        expect(language.settingsShellDataLeaveOutTaskPresets(2)).toContain('2 task presets')
    })
})
