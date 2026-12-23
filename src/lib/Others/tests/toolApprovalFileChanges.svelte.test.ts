// @vitest-environment happy-dom

/**
 * The file-changes answers of a folder card (#2411): the this-reply and always buttons worded for file changes, the note that
 * says what they cover and the line that says why a card asks once the reply's count is spent. REAL: the component and the
 * language table. No sanitizer is involved: every string renders as text. (RR) = regression reproducer; (CG) = guard.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test } from 'vitest'
import type { ToolApprovalView } from 'src/ts/alert'
import { language } from 'src/lang'
import ToolApprovalPrompt from '../ToolApprovalPrompt.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

const card = { action: { kind: 'create' as const, path: 'a.txt' }, diff: null, size: null, undo: 'available' as const }

function viewOf(over: Partial<ToolApprovalView>): ToolApprovalView {
    return { server: 'internal:folder', action: [], summary: 'folder_write({})', instructionTarget: false, offerAlways: false, replacement: null, folder: card, ...over }
}

function open(view: ToolApprovalView, answers: string[] = []): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(ToolApprovalPrompt, { target, props: { view, messageId: 'm1', onanswer: (answer) => { answers.push(answer) } } })
    mounted.push({ instance, target })
    flushSync()
    return target
}

afterEach(() => {
    for (const { instance, target } of mounted.splice(0)) {
        void unmount(instance)
        target.remove()
    }
})

describe('T18 the folder card', () => {
    test('(RR) an eligible change offers this reply and always, worded for file changes, with the note naming the limit and the scope', () => {
        const answers: string[] = []
        const root = open(viewOf({ offerRun: true, runClass: 'folder-write', offerAlways: true, changeLimit: 12 }), answers)

        const run = root.querySelector<HTMLElement>('[data-tool-approval-allow-run]')
        const always = root.querySelector<HTMLElement>('[data-tool-approval-always]')
        expect(run?.textContent).toBe(language.toolApprovalAllowRunFileChanges)
        expect(always?.textContent).toBe(language.toolApprovalAllowAlwaysFileChanges)
        const note = root.querySelector('[data-tool-approval-file-changes-note]')
        expect(note?.textContent).toBe(language.toolApprovalFileChangesNote(12))
        expect(note?.textContent).toContain('12')
        expect(note?.textContent).toContain('folder')
        expect(root.querySelector('[data-tool-approval-cap-reached]')).toBeNull()
        run?.click()
        always?.click()
        expect(answers).toEqual(['run', 'always'])
    })

    test('(RR) a card that asks because the count is spent says so and offers neither answer', () => {
        const root = open(viewOf({ capReached: 7 }))

        expect(root.querySelector('[data-tool-approval-cap-reached]')?.textContent).toBe(language.toolApprovalFileChangesLimitReached(7))
        expect(root.querySelector('[data-tool-approval-allow-run]')).toBeNull()
        expect(root.querySelector('[data-tool-approval-always]')).toBeNull()
        expect(root.querySelector('[data-tool-approval-file-changes-note]')).toBeNull()
        expect(root.querySelector('[data-tool-approval-once]')).not.toBeNull()
        expect(root.querySelector('[data-tool-approval-deny]')).not.toBeNull()
    })

    test('(CG) a plain folder card, such as a runnable or a delete, shows no note and no widening button', () => {
        const root = open(viewOf({}))

        expect(root.querySelector('[data-tool-approval-allow-run]')).toBeNull()
        expect(root.querySelector('[data-tool-approval-always]')).toBeNull()
        expect(root.querySelector('[data-tool-approval-file-changes-note]')).toBeNull()
        expect(root.querySelector('[data-tool-approval-cap-reached]')).toBeNull()
    })

    test('(CG) a workspace write card keeps its own wording', () => {
        const root = open(viewOf({ folder: undefined, offerRun: true, runClass: 'workspace-write', offerAlways: true }))

        expect(root.querySelector('[data-tool-approval-allow-run]')?.textContent).toBe(language.toolApprovalAllowRunWrites)
        expect(root.querySelector('[data-tool-approval-always]')?.textContent).toBe(language.toolApprovalAllowAlways)
    })
})

describe('E-T6c card_reason_line_per_variant: the line of a new-file card that asks under an armed assistant folder', () => {
    const line = (root: HTMLElement) => root.querySelector('[data-tool-approval-auto-reason]')

    test.each([
        ['exists', {}, language.toolApprovalAutoCreateExists],
        ['runnable', {}, language.toolApprovalAutoCreateRunnable],
        ['no-undo', {}, language.toolApprovalAutoCreateNoUndo],
        ['spent', { autoLimit: 2 }, language.toolApprovalAutoCreateSpent(2)],
    ] as const)('(NR) %s shows its one sentence as a note after the Undo line', (reason, extra, expected) => {
        const root = open(viewOf({ grantFolder: 'Notes', autoReason: reason, ...extra }))

        expect(line(root)?.textContent).toBe(expected)
        expect(line(root)?.getAttribute('role')).toBe('note')
        const undo = root.querySelector('[data-tool-approval-folder-undo]')
        expect(undo?.nextElementSibling).toBe(line(root))
    })

    test('(NR) the spent line names the allowance in the singular and the plural', () => {
        expect(language.toolApprovalAutoCreateSpent(1)).toContain('1 allowance ')
        expect(language.toolApprovalAutoCreateSpent(3)).toContain('3 allowances ')
    })

    test('(CG) a card with no reason, or a spent reason without its limit, shows no line', () => {
        expect(line(open(viewOf({ grantFolder: 'Notes' })))).toBeNull()
        expect(line(open(viewOf({ grantFolder: 'Notes', autoReason: 'spent' })))).toBeNull()
    })
})

describe('D-T9 grant_card_names_alias_and_assistant: the file-changes card of an assistant folder grant', () => {
    const offering = { offerRun: true, runClass: 'folder-write' as const, offerAlways: true, changeLimit: 12 }

    test('(NR) a Remembered grant card names the folder and words its answers and note for the folder and the assistant, with no Session line', () => {
        const answers: string[] = []
        const root = open(viewOf({ ...offering, grantFolder: 'Notes' }), answers)

        expect(root.querySelector('[data-tool-approval-grant-folder]')?.textContent).toBe(`${language.toolApprovalGrantFolder} Notes`)
        expect(root.querySelector('[data-tool-approval-grant-folder] bdi')?.textContent).toBe('Notes')
        const run = root.querySelector<HTMLElement>('[data-tool-approval-allow-run]')
        const always = root.querySelector<HTMLElement>('[data-tool-approval-always]')
        expect(run?.textContent).toBe(language.toolApprovalAllowRunGrantChanges)
        expect(always?.textContent).toBe(language.toolApprovalAllowAlwaysGrantChanges)
        expect(root.querySelector('[data-tool-approval-file-changes-note]')?.textContent).toBe(language.toolApprovalGrantChangesNote(12))
        expect(root.querySelector('[data-tool-approval-grant-session]')).toBeNull()
        run?.click()
        always?.click()
        expect(answers).toEqual(['run', 'always'])
    })

    test('(NR) a Session grant card that offers "always" adds the Session line', () => {
        const root = open(viewOf({ ...offering, grantFolder: 'Notes', grantSession: true }))

        expect(root.querySelector('[data-tool-approval-grant-session]')?.textContent).toBe(language.toolApprovalGrantSessionNote)
        expect(root.querySelector('[data-tool-approval-always]')?.textContent).toBe(language.toolApprovalAllowAlwaysGrantChanges)
    })

    test('(NR) a grant card with no offers shows only the folder line', () => {
        const root = open(viewOf({ grantFolder: 'Notes' }))

        expect(root.querySelector('[data-tool-approval-grant-folder]')?.textContent).toBe(`${language.toolApprovalGrantFolder} Notes`)
        expect(root.querySelector('[data-tool-approval-allow-run]')).toBeNull()
        expect(root.querySelector('[data-tool-approval-always]')).toBeNull()
        expect(root.querySelector('[data-tool-approval-file-changes-note]')).toBeNull()
        expect(root.querySelector('[data-tool-approval-grant-session]')).toBeNull()
    })

    test('(CG) without a grant folder the workspace texts and run label stay, and no folder line shows', () => {
        const root = open(viewOf(offering))

        expect(root.querySelector('[data-tool-approval-grant-folder]')).toBeNull()
        expect(root.querySelector('[data-tool-approval-allow-run]')?.textContent).toBe(language.toolApprovalAllowRunFileChanges)
        expect(root.querySelector('[data-tool-approval-always]')?.textContent).toBe(language.toolApprovalAllowAlwaysFileChanges)
        expect(root.querySelector('[data-tool-approval-file-changes-note]')?.textContent).toBe(language.toolApprovalFileChangesNote(12))
    })
})

describe('T3b-33 the file-changes card of an assistant workspace folder', () => {
    const offering = { offerRun: true, runClass: 'folder-write' as const, offerAlways: true, changeLimit: 12 }

    test('(NR) an assistantFolder card words always for the assistant and states the assistant note, and answers as before', () => {
        const answers: string[] = []
        const root = open(viewOf({ ...offering, assistantFolder: true }), answers)

        const run = root.querySelector<HTMLElement>('[data-tool-approval-allow-run]')
        const always = root.querySelector<HTMLElement>('[data-tool-approval-always]')
        expect(always?.textContent).toBe(language.toolApprovalAllowAlwaysAssistantChanges)
        expect(always?.textContent).toBe('Always for this assistant')
        expect(run?.textContent).toBe(language.toolApprovalAllowRunFileChanges)
        expect(root.querySelector('[data-tool-approval-file-changes-note]')?.textContent).toBe(language.toolApprovalAssistantChangesNote(12))
        run?.click()
        always?.click()
        expect(answers).toEqual(['run', 'always'])
    })

    test('(CG) the desktop folder card, a grant card and the delete card keep their wording although the flag is set or absent', () => {
        const desktop = open(viewOf(offering))
        expect(desktop.querySelector('[data-tool-approval-always]')?.textContent).toBe(language.toolApprovalAllowAlwaysFileChanges)
        expect(desktop.querySelector('[data-tool-approval-file-changes-note]')?.textContent).toBe(language.toolApprovalFileChangesNote(12))

        const grant = open(viewOf({ ...offering, grantFolder: 'Notes', assistantFolder: true }))
        expect(grant.querySelector('[data-tool-approval-always]')?.textContent).toBe(language.toolApprovalAllowAlwaysGrantChanges)
        expect(grant.querySelector('[data-tool-approval-file-changes-note]')?.textContent).toBe(language.toolApprovalGrantChangesNote(12))

        const deletes = open(viewOf({ offerRun: true, runClass: 'folder-delete', offerAlways: true, changeLimit: 12, assistantFolder: true }))
        expect(deletes.querySelector('[data-tool-approval-always]')?.textContent).toBe(language.toolApprovalAllowAlwaysFileDeletes)
        expect(deletes.querySelector('[data-tool-approval-file-changes-note]')?.textContent).toBe(language.toolApprovalFileDeletesNote(12))
    })
})
