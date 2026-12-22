// @vitest-environment jsdom

/**
 * `modal-header.svelte` on a narrow screen: the class contract that keeps the close button inside the
 * modal. jsdom has no layout, so this pins the classes (wrap, shrink guard, title may shrink) and the
 * DOM position of the close button; the rendered result is a visual check, not a unit assertion.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/stores.svelte'), () => ({
    hypaV3ModalOpen: writable(true),
    settingsOpen: writable(false),
    SettingsMenuIndex: writable(0),
}) as unknown as typeof import('src/ts/stores.svelte'))

import ModalHeader from './modal-header.svelte'

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

function mountHeader(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const props = {
        searchState: null,
        filterImportant: false,
        dropdownOpen: false,
        filterSelected: false,
        bulkEditState: { isEnabled: false, selectedSummaries: new Set<number>(), selectedCategory: '', bulkSelectInput: '' },
        categoryManagerState: { isOpen: false, editingCategory: null, selectedCategoryFilter: 'all' },
        filterState: { showImportantOnly: false, selectedCategoryFilter: 'all', isManualImportantToggle: false },
        uiState: { collapsedSummaries: new Set<number>(), dropdownOpen: false },
        hypaV3Data: { summaries: [] },
        onResetData: async () => {},
        onToggleBulkEditMode: () => {},
        onOpenCategoryManager: () => {},
        onExportToLorebook: async () => {},
        onImportFromLorebook: async () => {},
    }
    const app = mount(ModalHeader, { target, props } as never) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    return target
}

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

const part = (target: HTMLElement, name: string) => target.querySelector(`[data-part="${name}"]`) as HTMLElement

describe('modal-header narrow-screen layout contract', () => {
    test('the header row and the controls row wrap instead of pushing the close button out', () => {
        const target = mountHeader()
        expect(part(target, 'modal-header').classList.contains('flex-wrap')).toBe(true)
        expect(part(target, 'modal-controls').classList.contains('flex-wrap')).toBe(true)
        expect(part(target, 'modal-controls').classList.contains('min-w-0')).toBe(true)
    })

    test('the title may shrink and the close button never does', () => {
        const target = mountHeader()
        expect(part(target, 'modal-title').classList.contains('min-w-0')).toBe(true)
        expect(part(target, 'modal-close').classList.contains('shrink-0')).toBe(true)
    })

    test('guard (passes before and after): the close button stays the last child of the controls row inside the header', () => {
        const target = mountHeader()
        const controls = part(target, 'modal-controls')
        const close = part(target, 'modal-close')
        expect(close.parentElement).toBe(controls)
        expect(controls.lastElementChild).toBe(close)
        expect(controls.parentElement).toBe(part(target, 'modal-header'))
    })
})
