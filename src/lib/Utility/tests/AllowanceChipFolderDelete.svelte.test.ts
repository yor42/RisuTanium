// @vitest-environment jsdom

/**
 * The "allowed for this reply" chip names the folder delete permission in words (#2465). REAL: the chip and the language table.
 * MOCKED: the Utility run's allowance list. (RR) = regression reproducer; (CG) = guard.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { CapabilityClass } from 'src/ts/process/mcp/toolCapability'

const h = vi.hoisted(() => ({ classes: [] as string[] }))

vi.mock('src/ts/process/utility/utilityConversation.svelte', () => ({
    getUtilityAllowance: () => h.classes as CapabilityClass[],
    endUtilityAllowance: vi.fn(),
    utilityConversation: { mode: 'utility', conversationId: 'c1', assistantId: null },
}))
vi.mock('../AutoApproveChip.svelte', () => ({ default: () => {} }))

import { language } from 'src/lang'
import AllowanceChip from '../AllowanceChip.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(AllowanceChip, { target }), target })
    flushSync()
    return target
}

afterEach(() => {
    for (const { instance, target } of mounted.splice(0)) {
        void unmount(instance)
        target.remove()
    }
})

describe('T17 the chip word', () => {
    test('(RR) a folder delete permission reads "folder file deletes", apart from file changes and workspace deletes', () => {
        h.classes = ['folder-delete', 'folder-write', 'workspace-delete']

        const root = open()

        const label = root.querySelector('[data-testid="utility-allowance-text"]')?.textContent
        expect(label).toBe(language.utility.allowance.chip([
            language.utility.allowance.folderDeletes, language.utility.allowance.folderChanges, language.utility.allowance.deletes,
        ].join(', ')))
        expect(language.utility.allowance.folderDeletes).not.toBe(language.utility.allowance.folderChanges)
    })

    test('(CG) with no permission the chip is hidden', () => {
        h.classes = []

        expect(open().querySelector('[data-testid="utility-allowance"]')).toBeNull()
    })
})
