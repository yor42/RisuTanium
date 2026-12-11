// @vitest-environment jsdom

/**
 * `HomeModeSwitcher.svelte` with the real built list, where Utility is built as Home content: tapping Utility switches Home
 * to it, stores it and opens no screen. RR = regression reproducer (the base opens the Utility entry on that tap).
 *
 * REAL: the switcher, `homeSwitcher`, `homeMode`, the page-mode store. MOCKED: the stores module (a `$state` object whose
 * stored mode is a counting accessor), the desktop transport flag and the Utility entry actions (spies).
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const box = vi.hoisted(() => ({ last: undefined as string | undefined, writes: 0 }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const fields = $state({ visibleModes: ['rp', 'hybrid', 'utility'], hideUnusedModes: false })
    const db = {
        get visibleModes() { return fields.visibleModes },
        set visibleModes(value: string[]) { fields.visibleModes = value },
        get hideUnusedModes() { return fields.hideUnusedModes },
        set hideUnusedModes(value: boolean) { fields.hideUnusedModes = value },
        get lastHomeMode() { return box.last },
        set lastHomeMode(value: string | undefined) { box.writes++; box.last = value },
    }
    return { DBState: { db } } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))

vi.mock('src/lib/Utility/hybridEntry', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/lib/Utility/hybridEntry')>()),
    openUtilityEntry: vi.fn(async () => false),
    openHybridEntry: vi.fn(async () => false),
}))

import { openUtilityEntry } from 'src/lib/Utility/hybridEntry'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { resetToastHostForTests, toastHost } from 'src/ts/toast/toastHost.svelte'
import HomeModeSwitcher from './HomeModeSwitcher.svelte'
import { homeMode } from './homeMode.svelte'

const mountedInstances: unknown[] = []

function mountSwitcher(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mountedInstances.push(mount(HomeModeSwitcher, { target }))
    flushSync()
    return target
}

const option = (root: ParentNode, mode: string) => root.querySelector<HTMLButtonElement>(`[data-part="home-mode-option"][data-mode="${mode}"]`)!
const trackOf = (root: ParentNode) => root.querySelector<HTMLElement>('[data-part="home-mode-switch"]')!
const checked = (root: ParentNode) => ['rp', 'hybrid', 'utility'].filter((mode) => option(root, mode).getAttribute('aria-checked') === 'true')

beforeEach(() => {
    box.last = undefined
    box.writes = 0
    homeMode.selected = undefined
    vi.mocked(openUtilityEntry).mockClear()
    resetToastHostForTests()
    setPageStorageMode({ kind: 'store2' })
})

afterEach(async () => {
    for (const instance of mountedInstances.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    document.body.replaceChildren()
    resetPageStorageModeForTests()
    resetToastHostForTests()
})

describe('the pill with Utility built', () => {
    test('P1 RR: tapping Utility from Roleplay moves the thumb and the checked radio, stores utility once and opens nothing', () => {
        const root = mountSwitcher()
        expect(checked(root)).toEqual(['rp'])

        option(root, 'utility').click()
        flushSync()

        expect(checked(root)).toEqual(['utility'])
        expect(trackOf(root).style.getPropertyValue('--pill-i')).toBe('2')
        expect(box.last).toBe('utility')
        expect(box.writes).toBe(1)
        expect(homeMode.selected).toBe('utility')
        expect(openUtilityEntry).not.toHaveBeenCalled()
        expect(toastHost.visible).toHaveLength(0)
    })
})
