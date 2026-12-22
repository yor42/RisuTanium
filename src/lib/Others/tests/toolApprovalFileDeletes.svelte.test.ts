// @vitest-environment happy-dom

/**
 * The delete answers of a folder card (#2465): the this-reply and always buttons worded for file deletes and the note that says
 * deletes are permanent, what the count covers and what still asks. REAL: the component and the language table. No sanitizer is
 * involved: every string renders as text. (RR) = regression reproducer; (CG) = guard.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test } from 'vitest'
import type { ToolApprovalView } from 'src/ts/alert'
import { language } from 'src/lang'
import ToolApprovalPrompt from '../ToolApprovalPrompt.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

const card = { action: { kind: 'delete' as const, path: 'a.txt' }, diff: null, size: '1 KB', undo: 'available' as const }

function viewOf(over: Partial<ToolApprovalView>): ToolApprovalView {
    return { server: 'internal:folder', action: [], summary: 'folder_delete({})', instructionTarget: false, offerAlways: false, replacement: null, folder: card, ...over }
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

describe('T17 the delete card', () => {
    test('(RR) an eligible delete offers this reply and always, worded for deletes, with the permanence note naming the limit', () => {
        const answers: string[] = []
        const root = open(viewOf({ offerRun: true, runClass: 'folder-delete', offerAlways: true, changeLimit: 12 }), answers)

        const run = root.querySelector<HTMLElement>('[data-tool-approval-allow-run]')
        const always = root.querySelector<HTMLElement>('[data-tool-approval-always]')
        expect(run?.textContent).toBe(language.toolApprovalAllowRunDeletes)
        expect(always?.textContent).toBe(language.toolApprovalAllowAlwaysFileDeletes)
        const note = root.querySelector('[data-tool-approval-file-changes-note]')
        expect(note?.textContent).toBe(language.toolApprovalFileDeletesNote(12))
        expect(note?.textContent).toContain('permanent')
        expect(note?.textContent).toContain('12')
        expect(note?.textContent).not.toBe(language.toolApprovalFileChangesNote(12))
        run?.click()
        always?.click()
        expect(answers).toEqual(['run', 'always'])
    })

    test('(CG) a file-changes card keeps its own labels and note', () => {
        const root = open(viewOf({ offerRun: true, runClass: 'folder-write', offerAlways: true, changeLimit: 12 }))

        expect(root.querySelector('[data-tool-approval-allow-run]')?.textContent).toBe(language.toolApprovalAllowRunFileChanges)
        expect(root.querySelector('[data-tool-approval-always]')?.textContent).toBe(language.toolApprovalAllowAlwaysFileChanges)
        expect(root.querySelector('[data-tool-approval-file-changes-note]')?.textContent).toBe(language.toolApprovalFileChangesNote(12))
    })

    test('(CG) a delete card that asks with no offers shows no note and no widening button, and one whose count is spent says so', () => {
        const plain = open(viewOf({}))
        expect(plain.querySelector('[data-tool-approval-allow-run]')).toBeNull()
        expect(plain.querySelector('[data-tool-approval-always]')).toBeNull()
        expect(plain.querySelector('[data-tool-approval-file-changes-note]')).toBeNull()

        const spent = open(viewOf({ capReached: 3 }))
        expect(spent.querySelector('[data-tool-approval-cap-reached]')?.textContent).toBe(language.toolApprovalFileChangesLimitReached(3))
    })

    test('(CG) the workspace delete card keeps its own run label', () => {
        const root = open(viewOf({ folder: undefined, offerRun: true, runClass: 'workspace-delete', offerAlways: true }))

        expect(root.querySelector('[data-tool-approval-allow-run]')?.textContent).toBe(language.toolApprovalAllowRunDeletes)
        expect(root.querySelector('[data-tool-approval-always]')?.textContent).toBe(language.toolApprovalAllowAlways)
    })
})

describe('D-T9 grant_card_names_alias_and_assistant: the delete card of an assistant folder grant', () => {
    const offering = { offerRun: true, runClass: 'folder-delete' as const, offerAlways: true, changeLimit: 12 }

    test('(NR) a Remembered grant card names the folder and words its answers and note for the folder and the assistant, with no Session line', () => {
        const root = open(viewOf({ ...offering, grantFolder: 'Notes' }))

        expect(root.querySelector('[data-tool-approval-grant-folder]')?.textContent).toBe(`${language.toolApprovalGrantFolder} Notes`)
        expect(root.querySelector('[data-tool-approval-allow-run]')?.textContent).toBe(language.toolApprovalAllowRunGrantDeletes)
        expect(root.querySelector('[data-tool-approval-always]')?.textContent).toBe(language.toolApprovalAllowAlwaysGrantDeletes)
        const note = root.querySelector('[data-tool-approval-file-changes-note]')?.textContent
        expect(note).toBe(language.toolApprovalGrantDeletesNote(12))
        expect(note).toContain('Runnable files')
        expect(root.querySelector('[data-tool-approval-grant-session]')).toBeNull()
    })

    test('(NR) a Session grant card that offers "always" adds the Session line', () => {
        const root = open(viewOf({ ...offering, grantFolder: 'Notes', grantSession: true }))

        expect(root.querySelector('[data-tool-approval-grant-session]')?.textContent).toBe(language.toolApprovalGrantSessionNote)
    })

    test('(CG) without a grant folder the workspace folder delete texts stay', () => {
        const root = open(viewOf(offering))

        expect(root.querySelector('[data-tool-approval-grant-folder]')).toBeNull()
        expect(root.querySelector('[data-tool-approval-allow-run]')?.textContent).toBe(language.toolApprovalAllowRunDeletes)
        expect(root.querySelector('[data-tool-approval-always]')?.textContent).toBe(language.toolApprovalAllowAlwaysFileDeletes)
        expect(root.querySelector('[data-tool-approval-file-changes-note]')?.textContent).toBe(language.toolApprovalFileDeletesNote(12))
    })
})
