/**
 * #1266 S2: the English conversation strings (T34). A confirm that removes a saved conversation says backup files already made are not
 * changed; the footer names the unreadable count; no conversation string uses the word "empty"; the device-only
 * notes name the .rtb backup. (G) = guard for a new rule: it fails when a scratch mutant removes the rule, but it is not
 * a reproducer of an old defect.
 */
import { describe, expect, test } from 'vitest'
import { language } from 'src/lang'

type Leaf = string | ((...args: never[]) => string)

function flatten(value: unknown, path: string, out: Array<{ path: string, text: string }>): void {
    if (typeof value === 'string') {
        out.push({ path, text: value })
    }
    else if (typeof value === 'function') {
        const call = value as (...args: unknown[]) => string
        for (const args of [[1, 'Title', 'date'], [2, 'Title', 'date'], [5, 20]]) {
            out.push({ path, text: call(...args) })
        }
    }
    else if (typeof value === 'object' && value !== null) {
        for (const [key, inner] of Object.entries(value)) {
            flatten(inner, `${path}.${key}`, out)
        }
    }
}

const utility = language.utility
const KEYS: Array<[string, Leaf | object]> = [
    ['history', utility.history],
    ['limits', utility.limits],
    ['unsavedWhy', utility.unsavedWhy],
    ['interruptedMarker', utility.interruptedMarker],
    ['readOnlyNewer', utility.readOnlyNewer],
    ['readOnlyWorkspaceGone', utility.readOnlyWorkspaceGone],
    ['readOnlyAssistantGone', utility.readOnlyAssistantGone],
    ['assistantDeleteConfirm', utility.assistantDeleteConfirm],
    ['assistantDeleteDefault', utility.assistantDeleteDefault],
    ['assistantDeleteHistory', utility.assistantDeleteHistory],
    ['assistantDeleteRunning', utility.assistantDeleteRunning],
    ['notSavedNote', utility.notSavedNote],
    ['newConversationConfirm', utility.newConversationConfirm],
    ['deleteOldestConfirm', utility.deleteOldestConfirm],
    ['deleteOldestConfirmMany', utility.deleteOldestConfirmMany],
    ['turnUnreadable', utility.turnUnreadable],
    ['refusalTurnTooLong', utility.refusalTurnTooLong],
    ['refusalTurnOverLimit', utility.refusalTurnOverLimit],
    ['refusalConversationFull', utility.refusalConversationFull],
    ['refusalEntryFull', utility.refusalEntryFull],
    ['refusalStorageFull', utility.refusalStorageFull],
    ['refusalReadOnly', utility.refusalReadOnly],
]

describe('English conversation strings (T34)', () => {
    test('(G) the delete confirms carry the backup sentence', () => {
        expect(utility.history.deleteConfirm('Plan')).toBe('Delete "Plan"? It is removed from this device\'s history. Backup files you already made are not changed.')
        expect(utility.history.deleteAllConfirm(3)).toContain('3 saved conversations')
        expect(utility.history.deleteAllConfirm(3)).toContain('Backup files you made earlier are not changed')
        expect(utility.history.deleteAllLeavesUnreadable).toContain('could not be read')
        expect(utility.history.stopsReply.trim()).toBe('This stops the reply in progress.')
    })

    test('(G) the footer names the unreadable count and says they are kept', () => {
        expect(utility.history.unreadableFooter(3)).toBe('3 saved conversations could not be read and are kept')
        expect(utility.history.unreadableFooter(1)).toBe('1 saved conversation could not be read and is kept')
        expect(utility.history.untitled).toBe('Untitled conversation')
    })

    test('(G) the conversation strings never say "empty"', () => {
        const strings: Array<{ path: string, text: string }> = []
        for (const [path, value] of KEYS) {
            flatten(value, path, strings)
        }
        expect(strings.length).toBeGreaterThan(40)
        expect(strings.filter((entry) => /empty/i.test(entry.text)).map((entry) => entry.path)).toEqual([])
    })

    test('(G) Q7: the device-only notes name the full .rtb backup and say .bin leaves them out', () => {
        expect(utility.editor.deviceOnlyNote).toBe('Task presets are saved on this device and in full .rtb backups. .bin backups leave them out.')
        expect(utility.workspaces.intro.endsWith('Workspaces are saved on this device and in full .rtb backups; .bin backups leave them out.')).toBe(true)
    })

    test('(G) F3: the New confirm does not claim the conversation is not saved anywhere', () => {
        expect(utility.newConversationConfirm).not.toContain('not saved anywhere')
        expect(utility.newConversationConfirm).toContain('stops any reply in progress')
    })
})
