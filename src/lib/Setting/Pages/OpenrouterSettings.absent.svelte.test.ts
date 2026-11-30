// @vitest-environment jsdom

/**
 * `OpenrouterSettings.svelte` add and remove on a database whose `openrouterProvider` container is absent.
 * Mounts the REAL page over a real `$state` database; the provider picker and chat format panel are stubs.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/alert'), () => {
    const stub: Record<string, unknown> = { alertStore: writable({ type: 'none', msg: '' }) }
    return new Proxy(stub, {
        get: (t, k) => (k in t ? t[k as string] : k === 'then' ? undefined : vi.fn()),
        has: () => true,
    }) as unknown as typeof import('src/ts/alert')
})

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/model/openrouter'), () => ({
    getOpenRouterProviders: vi.fn(async () => [{ name: 'Alpha', slug: 'alpha' }]),
}) as unknown as typeof import('src/ts/model/openrouter'))

vi.mock('src/lib/UI/OpenrouterProviderList.svelte', () => ({ default: () => {} }))
vi.mock('./ChatFormatSettings.svelte', () => ({ default: () => {} }))

import { language } from 'src/lang'
import { controlName, exposedIcons, paletteClasses, unnamedControls } from 'src/lib/a11yNames.test-helpers'
import { DBState } from 'src/ts/stores.svelte'
import OpenrouterSettings from './OpenrouterSettings.svelte'

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

async function render(provider: Database['openrouterProvider'] | undefined): Promise<HTMLElement> {
    DBState.db = {
        openrouterFallback: false,
        openrouterMiddleOut: false,
        useInstructPrompt: false,
        ...(provider ? { openrouterProvider: provider } : {}),
    } as unknown as Database
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(OpenrouterSettings, { target, props: {} }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    const open = (text: string) => {
        const found = Array.from(target.querySelectorAll('button')).find((b) => b.textContent?.includes(text))
        if (!found) throw new Error('no accordion header ' + text)
        found.click()
        flushSync()
    }
    open('OpenRouter ' + language.settings)
    await new Promise((resolve) => setTimeout(resolve, 20))
    flushSync()
    for (const name of [language.openRouterProviderOrder, language.openRouterProviderOnly, language.openRouterProviderIgnore]) open(name)
    return target
}

function button(target: HTMLElement, label: string, row: number): HTMLButtonElement {
    const found = target.querySelectorAll('div.flex.gap-2')[row]?.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
    if (!found) throw new Error('no button ' + label)
    return found
}

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

describe('OpenrouterSettings with the openrouterProvider container absent', () => {
    test('regression reproducer: Add creates the container and appends one empty entry to that list only', async () => {
        const target = await render(undefined)
        button(target, language.add, 1).click()
        flushSync()
        expect(DBState.db.openrouterProvider).toEqual({ order: [], only: [''], ignore: [] })
    })

    test('regression reproducer: Remove on the absent container leaves empty lists and does not throw', async () => {
        const target = await render(undefined)
        button(target, language.remove, 0).click()
        flushSync()
        expect(DBState.db.openrouterProvider).toEqual({ order: [], only: [], ignore: [] })
    })

    test('guard: Add and Remove on a present container still edit the chosen list (passes before and after)', async () => {
        const target = await render({ order: ['a'], only: [], ignore: ['c'] })
        button(target, language.add, 0).click()
        button(target, language.remove, 2).click()
        flushSync()
        expect(DBState.db.openrouterProvider).toEqual({ order: ['a', ''], only: [], ignore: [] })
    })
})
