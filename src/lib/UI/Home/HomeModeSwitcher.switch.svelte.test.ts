// @vitest-environment jsdom

/**
 * `HomeModeSwitcher.svelte` with a second built mode: tapping a built, non-current mode switches Home to it. The
 * thumb follows, the stored field is written once per change, the Utility screen is not opened and no toast is posted.
 * A navigable mode that is not built still opens its own screen and leaves the thumb where it was.
 *
 * Classes: R = regression reproducer (the base answers a built non-current tap with nothing, so the thumb stays and the
 * field is never set), S = specification of the new switch that needs it to set up, G = compatibility guard that holds with and
 * without the change.
 * jsdom has no layout, so nothing here proves geometry or touch behaviour.
 *
 * MOCKED: `src/ts/stores.svelte` is reduced to a `$state` `DBState`; `BUILT_HOME_MODES` is read through a getter over a
 * hoisted box so one file can build a second mode; `hybridEntry.openUtilityEntry` is a spy.
 * REAL: `homeMode.svelte`, the toast host (reset per test) and the visibility rule `utilityVisible`.
 */

import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { HomeMode } from 'src/ts/storage/homeModes'

type ModeFields = { visibleModes: string[]; hideUnusedModes: boolean; lastHomeMode?: string }

const box = vi.hoisted(() => ({ built: ['rp', 'hybrid'] as string[], last: undefined as string | undefined, writes: 0 }))

// The reactive fields live in a `$state` object; the stored mode is an accessor that counts every assignment, which a
// `$state` proxy would refuse to hold.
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

vi.mock('./homeSwitcher', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./homeSwitcher')>()),
    get BUILT_HOME_MODES() {
        return box.built as HomeMode[]
    },
}))

vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))

vi.mock('src/lib/Utility/hybridEntry', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/lib/Utility/hybridEntry')>()),
    openUtilityEntry: vi.fn(async () => false),
    openHybridEntry: vi.fn(async () => false),
}))

import { DBState } from 'src/ts/stores.svelte'
import { openUtilityEntry } from 'src/lib/Utility/hybridEntry'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { resetToastHostForTests, toastHost } from 'src/ts/toast/toastHost.svelte'
import HomeModeSwitcher from './HomeModeSwitcher.svelte'
import { beginHomeMode, homeMode } from './homeMode.svelte'

const mountedInstances: unknown[] = []

function mountSwitcher(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mountedInstances.push(mount(HomeModeSwitcher, { target }))
    flushSync()
    return target
}

function option(root: ParentNode, mode: string): HTMLButtonElement {
    const found = root.querySelector<HTMLButtonElement>(`[data-part="home-mode-option"][data-mode="${mode}"]`)
    if (!found) {
        throw new Error(`option ${mode} not found`)
    }
    return found
}

const trackOf = (root: ParentNode) => root.querySelector<HTMLElement>('[data-part="home-mode-switch"]')!
const click = (el: HTMLElement) => { el.click(); flushSync() }
const checked = (root: ParentNode) => ['rp', 'hybrid', 'utility'].filter((mode) => option(root, mode).getAttribute('aria-checked') === 'true')
const thumbIndex = (root: ParentNode) => trackOf(root).style.getPropertyValue('--pill-i')
const db = (): ModeFields => DBState.db as unknown as ModeFields

/** Counts the assignments of the stored field since this call. */
function watchWrites(): { count: () => number } {
    const start = box.writes
    return { count: () => box.writes - start }
}

beforeEach(() => {
    box.built = ['rp', 'hybrid']
    db().visibleModes = ['rp', 'hybrid', 'utility']
    db().hideUnusedModes = false
    box.last = undefined
    box.writes = 0
    homeMode.selected = undefined
    vi.mocked(openUtilityEntry).mockClear()
    resetToastHostForTests()
})

afterEach(async () => {
    vi.useRealTimers()
    for (const instance of mountedInstances.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    document.body.replaceChildren()
    resetPageStorageModeForTests()
    resetToastHostForTests()
})

describe('a built mode other than the current one', () => {
    // Hybrid is built only while Utility is available, which needs a decided store2 page on this desktop transport.
    beforeEach(() => {
        setPageStorageMode({ kind: 'store2' })
    })

    test('R: tapping Hybrid moves the thumb and the checked radio to Hybrid and stores it, without opening or toasting', () => {
        const root = mountSwitcher()
        expect(checked(root)).toEqual(['rp'])
        expect(thumbIndex(root)).toBe('0')

        click(option(root, 'hybrid'))

        expect(checked(root)).toEqual(['hybrid'])
        expect(thumbIndex(root)).toBe('1')
        expect(db().lastHomeMode).toBe('hybrid')
        expect(homeMode.selected).toBe('hybrid')
        expect(openUtilityEntry).not.toHaveBeenCalled()
        expect(toastHost.visible).toHaveLength(0)
    })

    test('R: tapping back to Roleplay after the settle moves the thumb back and stores rp', () => {
        vi.useFakeTimers()
        const root = mountSwitcher()
        click(option(root, 'hybrid'))
        vi.advanceTimersByTime(500)
        click(option(root, 'rp'))

        expect(checked(root)).toEqual(['rp'])
        expect(thumbIndex(root)).toBe('0')
        expect(db().lastHomeMode).toBe('rp')
    })

    test('R: a second tap inside the settle window is ignored, so only the first switch writes', () => {
        vi.useFakeTimers()
        const root = mountSwitcher()
        const writes = watchWrites()
        click(option(root, 'hybrid'))
        vi.advanceTimersByTime(100)
        click(option(root, 'rp'))

        expect(checked(root)).toEqual(['hybrid'])
        expect(db().lastHomeMode).toBe('hybrid')
        expect(writes.count()).toBe(1)
    })

    test('S: tapping the current mode again writes nothing and leaves the thumb', () => {
        vi.useFakeTimers()
        const root = mountSwitcher()
        click(option(root, 'hybrid'))
        vi.advanceTimersByTime(500)
        const writes = watchWrites()
        click(option(root, 'hybrid'))

        expect(checked(root)).toEqual(['hybrid'])
        expect(writes.count()).toBe(0)
    })

    test('R: a stored Hybrid read by beginHomeMode puts the thumb on Hybrid with no write', () => {
        db().lastHomeMode = 'hybrid'
        const writes = watchWrites()
        beginHomeMode()
        const root = mountSwitcher()

        expect(checked(root)).toEqual(['hybrid'])
        expect(writes.count()).toBe(0)
    })

    test('G: a stored token this build does not know leaves the thumb on Roleplay and the field as stored', () => {
        db().lastHomeMode = 'future-mode'
        const writes = watchWrites()
        beginHomeMode()
        const root = mountSwitcher()

        expect(checked(root)).toEqual(['rp'])
        expect(db().lastHomeMode).toBe('future-mode')
        expect(writes.count()).toBe(0)
    })
})

describe('a navigable mode that is not built', () => {
    beforeEach(() => {
        setPageStorageMode({ kind: 'store2' })
    })

    test('G: Utility still opens its own screen, the thumb stays and nothing is written', async () => {
        vi.useFakeTimers()
        const root = mountSwitcher()
        const writes = watchWrites()

        click(option(root, 'utility'))

        expect(openUtilityEntry).toHaveBeenCalledExactlyOnceWith('utility')
        expect(checked(root)).toEqual(['rp'])
        expect(writes.count()).toBe(0)
        await vi.advanceTimersByTimeAsync(0)
    })

    test('S: after a switch to Hybrid, opening Utility leaves the thumb on Hybrid', async () => {
        vi.useFakeTimers()
        const root = mountSwitcher()
        click(option(root, 'hybrid'))
        vi.advanceTimersByTime(500)
        click(option(root, 'utility'))

        expect(openUtilityEntry).toHaveBeenCalledExactlyOnceWith('utility')
        expect(checked(root)).toEqual(['hybrid'])
        await vi.advanceTimersByTimeAsync(0)
    })
})

describe('with Roleplay the only built mode', () => {
    test('G: a held tap posts the toast and writes nothing; a stored Hybrid does not move the thumb', () => {
        box.built = ['rp']
        db().lastHomeMode = 'hybrid'
        const writes = watchWrites()
        beginHomeMode()
        const root = mountSwitcher()
        expect(checked(root)).toEqual(['rp'])

        click(option(root, 'hybrid'))

        expect(toastHost.visible).toHaveLength(1)
        expect(writes.count()).toBe(0)
        expect(checked(root)).toEqual(['rp'])
    })
})
