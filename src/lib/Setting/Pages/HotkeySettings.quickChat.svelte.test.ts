// @vitest-environment jsdom

/**
 * V6 and V7: the Shortcuts page carries the Quick Chat section on the desktop app only. The real page and section
 * mount; `tauriDesktop` is switched per test. MOCKED: the same stores, platform and file modules as the page's own
 * test, and the desktop flag. V6 (no section off the desktop app) passes with or without the feature.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const desktop = vi.hoisted(() => ({ value: false }))

vi.mock('src/ts/tauriDesktop', () => ({
    get isTauriDesktop() {
        return desktop.value
    },
}))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/alert'), () => ({
    alertNormal: vi.fn(),
    alertError: vi.fn(),
    alertConfirm: vi.fn(async () => true),
}) as unknown as typeof import('src/ts/alert'))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: { hotkeys: [], botPresets: [] } as unknown as Record<string, unknown> })
    return {
        DBState: state,
        SafeModeStore: writable(false),
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        settingsOpen: writable(true),
        alertStore: writable({ type: 'none', msg: '' }),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock('src/ts/desktopShell/desktopShellNative', () => ({
    getShellPrefs: vi.fn(async () => ({ closeToTray: false, trayPresent: false })),
    setShellPrefs: vi.fn(),
    getLoginLaunch: vi.fn(async () => ({ supported: false, enabled: false })),
    setLoginLaunch: vi.fn(),
}))

vi.mock('src/ts/alertBack', () => ({ closeDialogForBack: vi.fn() }))

import { tick } from 'svelte'
import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import HotkeySettings from './HotkeySettings.svelte'

const mounted: Array<ReturnType<typeof mount>> = []

function show(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(HotkeySettings, { target }))
    flushSync()
    return target
}

beforeEach(() => {
    resetBackHandlersForTests()
})

afterEach(async () => {
    for (const app of mounted.splice(0)) {
        await unmount(app)
    }
    document.body.replaceChildren()
    desktop.value = false
})

describe('the Quick Chat section on the Shortcuts page', () => {
    test('V6 (guard): off the desktop app the page renders no section', () => {
        desktop.value = false
        const target = show()
        expect(target.querySelector('[data-part="settings-hotkey-page"]')).not.toBeNull()
        expect(target.querySelector('[data-part="settings-quickchat-shortcut"]')).toBeNull()
    })

    test('V7: on the desktop app the page renders the section after the fixed shortcuts', () => {
        desktop.value = true
        const target = show()
        const section = target.querySelector('[data-part="settings-quickchat-shortcut"]')
        expect(section).not.toBeNull()
        const fixed = target.querySelector('[data-hotkey-fixed]')!.closest('section')!
        expect(fixed.compareDocumentPosition(section!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    test('V8: the Window and tray section follows the same desktop gate', async () => {
        desktop.value = false
        const off = show()
        await tick()
        expect(off.querySelector('[data-part="settings-desktop-shell"]')).toBeNull()
        desktop.value = true
        const on = show()
        await tick()
        await Promise.resolve()
        flushSync()
        expect(on.querySelector('[data-part="settings-desktop-shell"]')).not.toBeNull()
    })
})
