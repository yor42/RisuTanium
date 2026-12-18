/**
 * The manager's open state. T1.9 and T1.13 are unit (diagnostic) tests of a new module: the entry is refused on every page
 * that offers no Utility, and a page that stops offering it closes the manager with nothing said.
 *
 * REAL: the open state, the page-mode store, the drawer rows, the alert store. MOCKED: the desktop-transport probe (the app
 * shell is what makes a page Utility-capable), `stores.svelte` reduced to what the drawer rows read.
 */
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ desktop: true, alerts: [] as unknown[] }))

vi.mock('../storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../storage/tauriByteTransport')>()),
    isDesktopTransport: () => h.desktop,
    isAndroidTransport: () => false,
}))
vi.mock(import('../stores.svelte'), () => {
    const alertStore = writable({ type: 'none', msg: '' })
    alertStore.subscribe((value) => { if (value.type !== 'none') h.alerts.push(value) })
    return {
        DBState: { db: {} },
        PlaygroundStore: writable(0),
        additionalHamburgerMenu: [],
        selectedCharID: writable(-1),
        settingsOpen: writable(false),
        alertStore,
    } as unknown as typeof import('../stores.svelte')
})
vi.mock('../../lib/UI/Home/homeView.svelte', () => ({ openHomeLibrary: () => {} }))

import { homeDrawerItems } from '../../lib/UI/Home/homeDrawerItems'
import { resetPageStorageModeForTests, setPageStorageMode } from '../storage/pageStorageMode'
import { closeManager, managerOpen, openManager, takeManagerRequest, watchManagerVisibility } from './managerOpen'

beforeEach(() => {
    h.desktop = true
    h.alerts.length = 0
    resetPageStorageModeForTests()
    closeManager()
})

afterEach(() => {
    closeManager()
    resetPageStorageModeForTests()
})

describe('openManager', () => {
    test('opens on a writable store2 page and hands its request to the screen once', () => {
        setPageStorageMode({ kind: 'store2' })

        expect(openManager({ tab: 'presets', mode: 'hybrid', newPreset: true })).toBe(true)

        expect(get(managerOpen)).toBe(true)
        expect(takeManagerRequest()).toEqual({ tab: 'presets', mode: 'hybrid', newPreset: true })
        expect(takeManagerRequest()).toEqual({})
    })

    test('T1.9: it is refused, and the flag stays down, on a read-only page, an undecided page and a page without the app shell', () => {
        setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })
        expect(openManager({})).toBe(false)
        expect(get(managerOpen)).toBe(false)

        resetPageStorageModeForTests()
        expect(openManager({})).toBe(false)

        setPageStorageMode({ kind: 'store2' })
        h.desktop = false
        expect(openManager({})).toBe(false)
        expect(get(managerOpen)).toBe(false)
        expect(takeManagerRequest()).toEqual({})
    })

    test('T1.9: the drawer has a manager row only where Utility is offered', () => {
        setPageStorageMode({ kind: 'store2' })
        expect(homeDrawerItems().map((item) => item.id)).toContain('manager')

        setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })
        expect(homeDrawerItems().map((item) => item.id)).not.toContain('manager')

        setPageStorageMode({ kind: 'store2' })
        h.desktop = false
        expect(homeDrawerItems().map((item) => item.id)).not.toContain('manager')
    })

    test('the drawer row opens the manager on the presets tab', () => {
        setPageStorageMode({ kind: 'store2' })

        homeDrawerItems().find((item) => item.id === 'manager')!.run()

        expect(get(managerOpen)).toBe(true)
        expect(takeManagerRequest()).toEqual({ tab: 'presets' })
    })
})

describe('watchManagerVisibility', () => {
    test('T1.13: a page that stops offering Utility closes the manager, with no alert', () => {
        setPageStorageMode({ kind: 'store2' })
        const stop = watchManagerVisibility()
        expect(openManager({})).toBe(true)

        setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })

        expect(get(managerOpen)).toBe(false)
        expect(h.alerts).toEqual([])
        stop()
    })

    test('while the page keeps offering Utility an unrelated mode write leaves the manager open', () => {
        setPageStorageMode({ kind: 'store2' })
        const stop = watchManagerVisibility()
        openManager({})

        setPageStorageMode({ kind: 'store2' })

        expect(get(managerOpen)).toBe(true)
        stop()
    })

    test('a stopped watch no longer closes it', () => {
        setPageStorageMode({ kind: 'store2' })
        const stop = watchManagerVisibility()
        openManager({})
        stop()

        setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })

        expect(get(managerOpen)).toBe(true)
    })
})
