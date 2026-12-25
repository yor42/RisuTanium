// @vitest-environment jsdom

/**
 * The tool-step list of the Utility screen. (R) = regression reproducer; (G) = guard.
 *
 * REAL: the component and the language table. Nothing is mocked: the list only renders the steps it is given.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test } from 'vitest'
import { language } from 'src/lang'
import type { ToolStep } from 'src/ts/process/request/toolLoop'
import ToolStepList from '../ToolStepList.svelte'

const RLO = String.fromCharCode(0x202E)
const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(steps: ToolStep[]): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(ToolStepList, { target, props: { steps } })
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

const all = (root: HTMLElement, id: string) => [...root.querySelectorAll(`[data-testid="${id}"]`)]

describe('ToolStepList', () => {
    test('(G) a run without steps renders nothing', () => {
        expect(open([]).querySelector('[data-testid="tool-step-list"]')).toBeNull()
    })

    test('(G) each step shows its tool, its outcome in words and its target', () => {
        const root = open([
            { name: 'read_file', summary: 'notes/a.md', redacted: '', outcome: 'ran' },
            { name: 'delete_file', summary: 'b.md', redacted: '', outcome: 'denied' },
            { name: 'write_file', summary: 'c.md', redacted: '', outcome: 'refused' },
            { name: 'edit_file', summary: 'd.md', redacted: '', outcome: 'error' },
            { name: 'move_file', summary: 'e.md -> f.md', redacted: '', outcome: 'stopped' },
        ])

        expect(all(root, 'tool-step-name').map(node => node.textContent)).toEqual(['read_file', 'delete_file', 'write_file', 'edit_file', 'move_file'])
        expect(all(root, 'tool-step-outcome').map(node => node.textContent)).toEqual(
            ['ran', 'denied', 'refused', 'error', 'stopped'].map(key => language.utility.steps.outcome[key as keyof typeof language.utility.steps.outcome]),
        )
        expect(all(root, 'tool-step-target').map(node => node.textContent)).toEqual(['notes/a.md', 'b.md', 'c.md', 'd.md', 'e.md -> f.md'])
    })

    test('(R) a deny-list refusal shows the workspace rule text; other refusals keep the generic word', () => {
        const root = open([
            { name: 'write_file', summary: 'a.md', redacted: '', outcome: 'refused', reason: 'deny-list' },
            { name: 'write_file', summary: 'b.md', redacted: '', outcome: 'refused' },
            { name: 'write_file', summary: 'c.md', redacted: '', outcome: 'refused', reason: 'no-folder' },
            { name: 'write_file', summary: 'd.md', redacted: '', outcome: 'denied' },
        ])

        expect(all(root, 'tool-step-outcome').map(node => node.textContent)).toEqual([
            language.utility.steps.blockedByRule,
            language.utility.steps.outcome.refused,
            language.utility.steps.outcome.refused,
            language.utility.steps.outcome.denied,
        ])
        expect(language.utility.steps.blockedByRule).toBe('blocked by workspace rule')
    })

    test('(R) a hook refusal says it was blocked by a hook, while a deny-list refusal keeps the workspace rule text', () => {
        const root = open([
            { name: 'write_file', summary: 'a.md', redacted: '', outcome: 'refused', reason: 'hook' },
            { name: 'write_file', summary: 'b.md', redacted: '', outcome: 'refused', reason: 'deny-list' },
        ])

        expect(all(root, 'tool-step-outcome').map(node => node.textContent)).toEqual([
            language.utility.steps.blockedByHook,
            language.utility.steps.blockedByRule,
        ])
        expect(language.utility.steps.blockedByHook).not.toBe(language.utility.steps.blockedByRule)
        expect(language.utility.steps.blockedByHook).toBe('blocked by hook')
    })

    test('(R) a server-changed refusal says "server changed"; the other refusals keep their own words', () => {
        const root = open([
            { name: 'lookup', summary: '', redacted: '', outcome: 'refused', reason: 'server-changed' },
            { name: 'write_file', summary: 'a.md', redacted: '', outcome: 'refused', reason: 'deny-list' },
            { name: 'write_file', summary: 'b.md', redacted: '', outcome: 'refused', reason: 'hook' },
            { name: 'write_file', summary: 'c.md', redacted: '', outcome: 'refused' },
            { name: 'lookup', summary: '', redacted: '', outcome: 'refused', reason: 'unadvertised' },
        ])

        expect(all(root, 'tool-step-outcome').map(node => node.textContent)).toEqual([
            language.utility.steps.serverChanged,
            language.utility.steps.blockedByRule,
            language.utility.steps.blockedByHook,
            language.utility.steps.outcome.refused,
            language.utility.steps.outcome.refused,
        ])
        expect(language.utility.steps.serverChanged).toBe('server changed')
        expect(all(root, 'tool-step-outcome')[0].className).toContain('text-draculared')
    })

    test('(R) F11b a floor refusal says "blocked by safety rule", a missing folder says "folder unavailable", no-folder stays generic', () => {
        const root = open([
            { name: 'folder_read', summary: '.env', redacted: '', outcome: 'refused', reason: 'floor' },
            { name: 'folder_read', summary: 'a.md', redacted: '', outcome: 'refused', reason: 'folder-missing' },
            { name: 'folder_read', summary: 'b.md', redacted: '', outcome: 'refused', reason: 'no-folder' },
        ])

        expect(all(root, 'tool-step-outcome').map(node => node.textContent)).toEqual([
            language.utility.steps.blockedBySafetyRule,
            language.utility.steps.folderMissing,
            language.utility.steps.outcome.refused,
        ])
        expect(language.utility.steps.blockedBySafetyRule).toBe('blocked by safety rule')
        expect(language.utility.steps.folderMissing).toBe('folder unavailable')
    })

    test('(R) A-T9L step_list_says_folder_access_changed: a refusal for changed folder access says so, apart from no-folder', () => {
        const root = open([
            { name: 'folder_read', summary: 'a.md', redacted: '', outcome: 'refused', reason: 'folder-changed' },
            { name: 'folder_read', summary: 'b.md', redacted: '', outcome: 'refused', reason: 'no-folder' },
        ])

        expect(all(root, 'tool-step-outcome').map(node => node.textContent)).toEqual([
            language.utility.steps.folderAccessChanged,
            language.utility.steps.outcome.refused,
        ])
        expect(language.utility.steps.folderAccessChanged).toBe('folder access changed')
    })

    test('(R) a saved approval, this reply and a server allowance show one short label; a dialog answer and no via show none', () => {
        const root = open([
            { name: 'write_file', summary: 'a.md', redacted: '', outcome: 'ran', via: 'grant' },
            { name: 'write_file', summary: 'b.md', redacted: '', outcome: 'ran', via: 'run' },
            { name: 'remote', summary: '', redacted: '', outcome: 'ran', via: 'server' },
            { name: 'write_file', summary: 'c.md', redacted: '', outcome: 'ran', via: 'dialog' },
            { name: 'read_file', summary: 'd.md', redacted: '', outcome: 'ran' },
        ])

        expect(all(root, 'tool-step-via').map(node => node.textContent)).toEqual([
            language.utility.steps.via.grant,
            language.utility.steps.via.run,
            language.utility.steps.via.server,
        ])
        expect(language.utility.steps.via.run).toBe('allowed for this reply')
    })

    test('(R) E-T6d step_list_labels_auto_create: a new file added without asking shows its own label', () => {
        const root = open([
            { name: 'folder_write', summary: 'a.md', redacted: '', outcome: 'ran', via: 'auto-create' },
            { name: 'folder_write', summary: 'b.md', redacted: '', outcome: 'ran', via: 'dialog' },
        ])

        expect(all(root, 'tool-step-via').map(node => node.textContent)).toEqual([language.utility.steps.via['auto-create']])
        expect(language.utility.steps.via['auto-create']).toBe('added without asking')
    })

    test('(R) a hostile path and tool name render as text, never as markup', () => {
        const hostile = `<img src=x onerror="window.pwned=1"><b>bold</b>${RLO}evil.md`
        const root = open([{ name: '<script>alert(1)</script>', summary: hostile, redacted: '', outcome: 'ran' }])

        expect(root.querySelector('img')).toBeNull()
        expect(root.querySelector('b')).toBeNull()
        expect(root.querySelector('script')).toBeNull()
        expect(all(root, 'tool-step-target')[0].textContent).toBe(hostile)
        expect(all(root, 'tool-step-name')[0].textContent).toBe('<script>alert(1)</script>')
    })

    test('(G) the model-supplied texts sit in bidi isolation elements', () => {
        const root = open([{ name: 'read_file', summary: `a${RLO}b.md`, redacted: '', outcome: 'ran' }])

        expect(all(root, 'tool-step-target')[0].tagName).toBe('BDI')
        expect(all(root, 'tool-step-name')[0].tagName).toBe('BDI')
    })
})
