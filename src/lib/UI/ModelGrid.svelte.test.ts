// @vitest-environment jsdom

/**
 * `ModelGrid.svelte` selected-model label order and pinned selection: a set value shows the label override, else the
 * pinned or list match, else the fallback label, else the id; no value shows a dash; clicking a pinned entry reports
 * its display name like a list entry does.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { ModelGridItem, ModelGridPinnedItem } from 'src/ts/model/modelGrid'
import ModelGrid from './ModelGrid.svelte'

const ITEM: ModelGridItem = {
    id: 'vendor/model-a', displayName: 'Model A', providerName: 'Vendor', description: '', context_length: 0, sortPrice: 1, prices: [],
}
const PINNED: ModelGridPinnedItem[] = [{ id: 'risu/free', displayName: 'Free Auto', providerName: 'Risu' }]

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

type GridProps = {
    value?: string
    items?: ModelGridItem[]
    pinnedItems?: ModelGridPinnedItem[]
    loading?: boolean
    showSubBadge?: boolean
    fallbackLabel?: string
    labelOverride?: string
    onselect?: (id: string, displayName: string) => void
}

function mountGrid(props: GridProps): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(ModelGrid, { target, props }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    return target
}

function selectedLabel(target: HTMLElement): string | undefined {
    return target.querySelector('p span.font-semibold')?.textContent ?? undefined
}

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

describe('the selected label', () => {
    test('regression reproducer: an id outside the list shows the fallback label', () => {
        expect(selectedLabel(mountGrid({ value: 'gone/model', items: [ITEM], fallbackLabel: 'Nice' }))).toBe('Nice')
    })

    test('compatibility guard: a list match beats the fallback label', () => {
        expect(selectedLabel(mountGrid({ value: ITEM.id, items: [ITEM], fallbackLabel: 'Nice' }))).toBe('Vendor / Model A')
    })

    test('compatibility guard: a pinned match beats the fallback label', () => {
        expect(selectedLabel(mountGrid({ value: 'risu/free', pinnedItems: PINNED, fallbackLabel: 'Nice' }))).toBe('Risu / Free Auto')
    })

    test('compatibility guard: the id shows without a fallback and a dash without a value', () => {
        expect(selectedLabel(mountGrid({ value: 'gone/model', items: [ITEM] }))).toBe('gone/model')
        expect(selectedLabel(mountGrid({ value: '', items: [ITEM], fallbackLabel: 'Nice' }))).toBe('–')
    })

    test('the label override beats a match, and only applies to a set value', () => {
        expect(selectedLabel(mountGrid({ value: ITEM.id, items: [ITEM], fallbackLabel: 'Nice', labelOverride: 'Custom' }))).toBe('Custom')
        expect(selectedLabel(mountGrid({ value: '', labelOverride: 'Custom' }))).toBe('–')
    })

    test('the subscription badge is appended to every kind of label', () => {
        expect(selectedLabel(mountGrid({ value: ITEM.id, items: [ITEM], showSubBadge: true }))).toBe('Vendor / Model A [SUB]')
        expect(selectedLabel(mountGrid({ value: 'gone/model', fallbackLabel: 'Nice', showSubBadge: true }))).toBe('Nice [SUB]')
        expect(selectedLabel(mountGrid({ value: ITEM.id, items: [ITEM], labelOverride: 'Custom', showSubBadge: true }))).toBe('Custom [SUB]')
    })
})

describe('selecting an entry', () => {
    test('regression reproducer: a pinned click reports its id and display name', () => {
        const onselect = vi.fn()
        const target = mountGrid({ value: '', items: [ITEM], pinnedItems: PINNED, onselect })
        const pinnedButton = Array.from(target.querySelectorAll('button')).find((b) => b.textContent?.includes('Free Auto'))
        pinnedButton!.click()
        flushSync()
        expect(onselect).toHaveBeenCalledExactlyOnceWith('risu/free', 'Free Auto')
        expect(selectedLabel(target)).toBe('Risu / Free Auto')
    })

    test('compatibility guard: a list click reports its id and display name', () => {
        const onselect = vi.fn()
        const target = mountGrid({ value: '', items: [ITEM], onselect })
        const itemButton = Array.from(target.querySelectorAll('button')).find((b) => b.textContent?.includes('Model A'))
        itemButton!.click()
        flushSync()
        expect(onselect).toHaveBeenCalledExactlyOnceWith('vendor/model-a', 'Model A')
    })
})
