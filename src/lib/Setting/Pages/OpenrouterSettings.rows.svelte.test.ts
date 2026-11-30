// @vitest-environment happy-dom

/**
 * The three provider lists of `OpenrouterSettings.svelte`: the accordion names and help keys in order, the entries each
 * list shows, the values the provider pickers receive and write back, what the add and remove buttons do, and the
 * loading text while the provider fetch is pending. Compatibility guard: it passes on the page as it was before its
 * lists were rendered from the shared rows in `providerPlacement.ts` and after, and fails if the extraction changes the
 * rows, their order, their labels or what a button does.
 *
 * MOCKED: the page store, the provider fetch (released by the test), the provider picker (records its props) and the
 * accordion (records name and help, renders its children open) and chat format block.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

interface PickerProps { value: string, options: Array<{ name: string, slug: string }> }

const h = vi.hoisted(() => ({
    release: [] as Array<() => void>,
    accordions: [] as Array<{ name: string, help: string }>,
    pickers: [] as PickerProps[],
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/model/openrouter'), () => ({
    getOpenRouterProviders: vi.fn(() => new Promise((resolve) => {
        h.release.push(() => resolve([{ name: 'Alpha', slug: 'alpha' }]))
    })),
}) as unknown as typeof import('src/ts/model/openrouter'))
vi.mock('src/lib/UI/OpenrouterProviderList.svelte', () => ({
    default: (_anchor: unknown, props: PickerProps) => { h.pickers.push(props) },
}))
vi.mock('src/lib/UI/Accordion.svelte', () => ({
    default: (anchor: unknown, props: { name?: string, help?: string, children?: (anchor: unknown) => void }) => {
        h.accordions.push({ name: props.name ?? '', help: props.help ?? '' })
        props.children?.(anchor)
    },
}))
vi.mock('./ChatFormatSettings.svelte', () => ({ default: () => {} }))

import { language } from 'src/lang'
import { DBState } from 'src/ts/stores.svelte'
import OpenrouterSettings from './OpenrouterSettings.svelte'

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

function mountBlock(provider: { order: string[], only: string[], ignore: string[] }): HTMLElement {
    h.release = []
    h.accordions = []
    h.pickers = []
    DBState.db = {
        useInstructPrompt: false,
        openrouterFallback: false,
        openrouterMiddleOut: false,
        openrouterProvider: provider,
    } as unknown as Database
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(OpenrouterSettings, { target, props: {} }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    return target
}

async function settle(): Promise<void> {
    h.accordions = []
    h.pickers = []
    for (const release of h.release) release()
    await new Promise((resolve) => setTimeout(resolve, 10))
    flushSync()
}

function buttonRows(target: HTMLElement): HTMLElement[] {
    return Array.from(target.querySelectorAll<HTMLElement>('div.flex.gap-2'))
}

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

const NAMES_AND_HELP = [
    { name: language.openRouterProviderOrder, help: 'openRouterProviderOrder' },
    { name: language.openRouterProviderOnly, help: 'openRouterProviderOnly' },
    { name: language.openRouterProviderIgnore, help: 'openRouterProviderIgnore' },
]

describe('OpenrouterSettings provider lists', () => {
    test('while the provider fetch is pending the three accordions show the loading text, in order', () => {
        const target = mountBlock({ order: ['a'], only: [], ignore: [] })
        expect(h.accordions.slice(1)).toEqual(NAMES_AND_HELP)
        expect(Array.from(target.querySelectorAll('p')).map((p) => p.textContent)).toEqual([
            language.loading + '...',
            language.loading + '...',
            language.loading + '...',
        ])
        expect(h.pickers).toEqual([])
        expect(buttonRows(target)).toHaveLength(0)
    })

    test('once loaded the accordions keep their names, help keys and order, and each list shows its own entries', async () => {
        const target = mountBlock({ order: ['a', 'b'], only: [], ignore: ['c'] })
        await settle()
        expect(h.accordions).toEqual(NAMES_AND_HELP)
        expect(h.pickers.map((picker) => picker.value)).toEqual(['a', 'b', 'c'])
        for (const picker of h.pickers) {
            expect(picker.options).toEqual([{ name: 'Alpha', slug: 'alpha' }])
        }
        const labels = Array.from(target.querySelectorAll('span.text-textcolor')).map((span) => span.textContent?.replace(/\s+/g, ' ').trim())
        expect(labels).toEqual([
            `${language.provider} 1`,
            `${language.provider} 2`,
            `${language.provider} 1`,
        ])
        const rows = buttonRows(target)
        expect(rows).toHaveLength(3)
        for (const row of rows) {
            expect(Array.from(row.querySelectorAll('button')).map((button) => button.getAttribute('aria-label'))).toEqual([language.add, language.remove])
        }
    })

    test('a picker writes its value back into its own list entry', async () => {
        mountBlock({ order: ['a', 'b'], only: [], ignore: ['c'] })
        await settle()
        h.pickers[1].value = 'z'
        h.pickers[2].value = 'y'
        flushSync()
        expect(DBState.db.openrouterProvider).toEqual({ order: ['a', 'z'], only: [], ignore: ['y'] })
    })

    test('add pushes an empty entry onto its own list; remove pops the last entry of its own list', async () => {
        const target = mountBlock({ order: ['a', 'b'], only: ['p'], ignore: [] })
        await settle()
        const rowAt = (index: number) => Array.from(buttonRows(target)[index].querySelectorAll('button'))
        rowAt(0)[0].click()
        flushSync()
        expect(DBState.db.openrouterProvider).toEqual({ order: ['a', 'b', ''], only: ['p'], ignore: [] })
        rowAt(1)[0].click()
        flushSync()
        expect(DBState.db.openrouterProvider).toEqual({ order: ['a', 'b', ''], only: ['p', ''], ignore: [] })
        rowAt(0)[1].click()
        rowAt(0)[1].click()
        flushSync()
        expect(DBState.db.openrouterProvider).toEqual({ order: ['a'], only: ['p', ''], ignore: [] })
        rowAt(2)[1].click()
        rowAt(2)[0].click()
        flushSync()
        expect(DBState.db.openrouterProvider).toEqual({ order: ['a'], only: ['p', ''], ignore: [''] })
        const labels = Array.from(target.querySelectorAll('span.text-textcolor')).map((span) => span.textContent?.replace(/\s+/g, ' ').trim())
        expect(labels).toEqual([`${language.provider} 1`, `${language.provider} 1`, `${language.provider} 2`, `${language.provider} 1`])
    })
})
