// @vitest-environment jsdom

/**
 * TT.5 (reproducer; the probe stays `not all` at the base): the real ManagerScreen declares the manager surface while mounted, so a registered
 * manager sheet is on while the manager is open and off once the screen unmounts. The mock set is the one of ManagerCover.svelte.test.ts.
 */
import { flushSync, mount, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 }, settingsOpen: writable(false), alertStore: writable({ type: 'none', msg: '' }) } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertError: vi.fn() }))
vi.mock('../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))

import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { closeManager, managerOpen, openManager } from 'src/ts/manager/managerOpen'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import { installThemePackGate, registerThemePackElement, resetThemePackGateForTests, screenMasked, shownScreen, syncThemePackMedia } from 'src/ts/themePack/surfaceGate.svelte'
import ManagerCover from './ManagerCover.svelte'

class ResizeObserverStub {
    constructor(_callback: unknown) {}
    observe() {}
    unobserve() {}
    disconnect() {}
}

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function mountCover(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(ManagerCover, { target, props: {} }), target })
    flushSync()
    return target
}

// The cover loads the screen with a dynamic import; the first transform of its tree is slow, so it is paid once up front.
beforeAll(async () => {
    await import('./ManagerScreen.svelte')
}, 120_000)

beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    resetPageStorageModeForTests()
    setPageStorageMode({ kind: 'store2' })
    closeManager()
    DBState.db = { taskPresets: [{ id: 'a', name: 'one', instructions: 'x', model: 'gpt4o' }] } as never
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    closeManager()
    resetBackHandlersForTests()
    resetPageStorageModeForTests()
    resetThemePackGateForTests()
    document.head.innerHTML = ''
    vi.unstubAllGlobals()
})

describe('the manager screen declares its theme-pack surface', () => {
    test('TT.5: a registered manager sheet is on while the screen is mounted and open, and off after it unmounts', async () => {
        const probe = document.createElement('style')
        probe.setAttribute('media', 'not all')
        document.head.appendChild(probe)
        registerThemePackElement(probe, 'manager', null)
        installThemePackGate((area) => screenMasked(area, { settingsOpen: false, studioOpen: false, managerOpen: get(managerOpen) }))
        const root = mountCover()
        expect(openManager({})).toBe(true)
        await vi.waitFor(() => expect(root.querySelector('[data-testid="manager-screen"]')).not.toBeNull(), { timeout: 5000 })
        flushSync()
        syncThemePackMedia()
        expect(shownScreen()).toBe('manager')
        expect(probe.getAttribute('media')).toBe('all')
        closeManager()
        flushSync()
        await vi.waitFor(() => expect(root.querySelector('[data-testid="manager-screen"]')).toBeNull(), { timeout: 5000 })
        syncThemePackMedia()
        expect(shownScreen()).toBeNull()
        expect(probe.getAttribute('media')).toBe('not all')
    })
})
