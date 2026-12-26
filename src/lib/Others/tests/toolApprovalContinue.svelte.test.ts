// @vitest-environment jsdom

/**
 * The note under "always" of a card that brings its own words for it, as the window of a scheduled question does, against
 * the card of the chat, which keeps the app's. REAL: the card component.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))

import { language } from 'src/lang'
import type { ToolApprovalView } from 'src/ts/alert'
import ToolApprovalPrompt from '../ToolApprovalPrompt.svelte'

const mounted: Array<Record<string, unknown>> = []

afterEach(() => {
    for (const instance of mounted.splice(0)) {
        unmount(instance)
    }
    document.body.innerHTML = ''
})

function note(view: ToolApprovalView): string | undefined {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(ToolApprovalPrompt, { target, props: { view, messageId: 'm1', onanswer: () => { } } }))
    flushSync()
    return target.querySelector('[data-tool-approval-file-changes-note]')?.textContent
}

const view = (extra: Partial<ToolApprovalView> = {}): ToolApprovalView => ({
    server: 'internal:folder', action: [], summary: 'write a.txt', instructionTarget: false, replacement: null,
    offerAlways: true, assistantFolder: true, runClass: 'folder-write', changeLimit: 12, ...extra,
})

describe('T43 the note under "always"', () => {
    test('the window of a scheduled question shows its own words', () => {
        const own = language.scheduledRuns.pauseAlwaysNote(12)

        expect(note(view({ changesNote: own }))).toBe(own)
        expect(own).toContain('up to 12 per run or reply')
    })

    test('the chat window shows the same words as before', () => {
        expect(note(view())).toBe(language.toolApprovalAssistantChangesNote(12))
    })
})
