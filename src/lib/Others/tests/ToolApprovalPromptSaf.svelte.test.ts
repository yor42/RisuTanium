// @vitest-environment happy-dom

/**
 * The phone folder card (#2591, S3b): the in-place line of a create or replace and the tier sentence that follows the
 * file-changes note of a folder-write offer. REAL: the component and the language table; every string renders as text.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test } from 'vitest'
import type { ToolApprovalFolderCard, ToolApprovalView } from 'src/ts/alert'
import { language } from 'src/lang'
import ToolApprovalPrompt from '../ToolApprovalPrompt.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

const base: ToolApprovalFolderCard = { action: { kind: 'replace', path: 'a.txt' }, diff: null, size: null, undo: 'available' }

function open(card: ToolApprovalFolderCard, over: Partial<ToolApprovalView> = {}): HTMLElement {
    const view: ToolApprovalView = { server: 'internal:folder', action: [], summary: 'folder_write({})', instructionTarget: false, offerAlways: false, replacement: null, folder: card, ...over }
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(ToolApprovalPrompt, { target, props: { view, messageId: 'm1', onanswer: () => { } } })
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

describe('T-S3-P7 the phone folder card', () => {
    test('an in-place card shows the in-place line under the undo line', () => {
        const root = open({ ...base, inPlace: true, inPlaceTier: true })

        const undo = root.querySelector('[data-tool-approval-folder-undo]')
        const line = root.querySelector('[data-tool-approval-folder-in-place]')
        expect(line?.textContent).toBe(language.toolApprovalInPlaceWrite)
        expect(undo?.nextElementSibling).toBe(line)
    })

    test('a folder-write offer on a phone folder follows the file-changes note with the tier sentence', () => {
        const root = open({ ...base, inPlace: true, inPlaceTier: true }, { offerRun: true, runClass: 'folder-write', offerAlways: true, changeLimit: 12 })

        const note = root.querySelector('[data-tool-approval-file-changes-note]')
        const tier = root.querySelector('[data-tool-approval-in-place-tier]')
        expect(tier?.textContent).toBe(language.toolApprovalFileChangesInPlaceNote)
        expect(note?.nextElementSibling).toBe(tier)
    })

    test('a move card on a phone folder has no in-place line but still carries the tier sentence of its offer', () => {
        const root = open({ ...base, action: { kind: 'move', from: 'a', to: 'b' }, inPlaceTier: true }, { offerRun: true, runClass: 'folder-write', offerAlways: true, changeLimit: 12 })

        expect(root.querySelector('[data-tool-approval-folder-in-place]')).toBeNull()
        expect(root.querySelector('[data-tool-approval-in-place-tier]')).not.toBeNull()
    })

    test('a desktop card and a delete offer show neither the in-place line nor the tier sentence (compatibility guard)', () => {
        const desktop = open(base, { offerRun: true, runClass: 'folder-write', offerAlways: true, changeLimit: 12 })
        expect(desktop.querySelector('[data-tool-approval-folder-in-place]')).toBeNull()
        expect(desktop.querySelector('[data-tool-approval-in-place-tier]')).toBeNull()

        const remove = open({ ...base, action: { kind: 'delete', path: 'a.txt' }, inPlaceTier: true }, { offerRun: true, runClass: 'folder-delete', offerAlways: true, changeLimit: 12 })
        expect(remove.querySelector('[data-tool-approval-in-place-tier]')).toBeNull()
    })
})
