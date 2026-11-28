// @vitest-environment jsdom

/**
 * The state attribute of `TreeRow.svelte` (#654 V-4): a selected row carries `data-selected="true"` beside `aria-selected`, an
 * unselected row and a `more` row carry none, and the ARIA is unchanged. The row is mounted alone with real props.
 *
 * Labels: "reproducer" fails on the markup before V-4 (no attribute exists), "guard" passes before and after.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test } from 'vitest'
import TreeRow, { type RowKind } from './TreeRow.svelte'

let mounted: { target: HTMLElement, app: Record<string, unknown> }[] = []

function mountRow(rowKind: RowKind, selected: boolean): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(TreeRow, {
        target,
        props: { id: 'r1', rowKind, level: 1, setSize: 1, posInSet: 1, expandable: false, expanded: false, selected, tabbable: true, label: 'Row', onactivate: () => {}, onfocus: () => {} },
    }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    return target.querySelector<HTMLElement>('[data-part="studio-row"]')!
}

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

describe('studio-row state attribute', () => {
    test('reproducer: a selected item row carries data-selected="true" and matches the pack selector, with its ARIA unchanged', () => {
        const row = mountRow('item', true)
        expect(row.getAttribute('data-selected')).toBe('true')
        expect(row.matches('[data-part="studio-row"][data-selected]')).toBe(true)
        expect(row.hasAttribute('data-current')).toBe(false)
        expect(row.getAttribute('aria-selected')).toBe('true')
    })

    test('guard: an unselected row carries no state attribute, and aria-selected stays "false"', () => {
        const row = mountRow('item', false)
        expect(row.hasAttribute('data-selected')).toBe(false)
        expect(row.hasAttribute('data-current')).toBe(false)
        expect(row.getAttribute('aria-selected')).toBe('false')
    })

    test('guard: a more row carries no state attribute and no aria-selected, even when selected', () => {
        const row = mountRow('more', true)
        expect(row.hasAttribute('data-selected')).toBe(false)
        expect(row.hasAttribute('aria-selected')).toBe(false)
    })
})
