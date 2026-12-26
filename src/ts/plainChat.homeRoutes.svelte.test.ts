// @vitest-environment jsdom

/**
 * The tray menu's Home entry and the Home hotkey end the plain view of a chat. With the view up nothing is
 * selected, so their writes change no store and the view has to be ended by the route itself.
 *
 * Drives the real `pageTrayNavigationDeps` and the real keydown listener of `initHotkey`.
 */
import { get, writable } from 'svelte/store'
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import 'src/ts/polyfill'

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: {} })
    return {
        DBState: state,
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        CharEmotion: writable({}),
        CustomGUISettingMenuStore: writable(false),
        hypaV3ModalOpen: writable(false),
        bookmarkListOpen: writable(false),
        loadoutModalStore: { open: false },
        openPersonaList: writable(false),
        openPresetList: writable(false),
        OpenRealmStore: writable(false),
        PlaygroundStore: writable(0),
        QuickSettings: { open: false, index: 0 },
        SafeModeStore: writable(false),
        selectedCharID: writable(-1),
        settingsOpen: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/storage/database.svelte'), async () => {
    const { DBState } = await import('src/ts/stores.svelte')
    return {
        getDatabase: vi.fn(() => DBState.db),
        changeToPreset: vi.fn(),
        getCurrentCharacter: vi.fn(() => undefined),
    } as unknown as typeof import('src/ts/storage/database.svelte')
})

vi.mock(import('src/ts/gui/colorscheme'), () => ({
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('src/ts/gui/colorscheme'))

vi.mock(import('src/ts/characters'), () => ({
    changeChar: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/process/index.svelte'), () => ({
    doingChat: writable(false),
    sendChat: vi.fn(),
}) as unknown as typeof import('src/ts/process/index.svelte'))

vi.mock('src/ts/chatShell/switchTarget.svelte', () => ({ abandonPendingSwitch: vi.fn() }))

import { plainChatTarget } from 'src/ts/chatOpeningState.svelte'
import { navigateFromTray, pageTrayNavigationDeps } from 'src/ts/desktopShell/trayNavigation'
import { initHotkey } from 'src/ts/hotkey'
import { closePlainChat, openPlainChat } from 'src/ts/plainChat'
import { DBState, selectedCharID } from 'src/ts/stores.svelte'
import { HOME_MODES } from 'src/ts/storage/homeModes'

function pressHome(): void {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', ctrlKey: true, bubbles: true, cancelable: true }))
}

beforeAll(() => {
    initHotkey()
})

beforeEach(() => {
    closePlainChat()
    selectedCharID.set(-1)
    DBState.db = {
        botPresets: [], characters: [], visibleModes: [...HOME_MODES], hideUnusedModes: false, didFirstSetup: true, lastHomeMode: 'rp',
    } as unknown as Database
})

describe('R: a Home route ends the plain view of a chat', () => {
    test('the tray menu', () => {
        openPlainChat('a', 'c')

        expect(navigateFromTray('home:rp', pageTrayNavigationDeps())).toBe('navigated')

        expect(plainChatTarget()).toBeNull()
    })

    test('the Home hotkey', () => {
        openPlainChat('a', 'c')

        pressHome()

        expect(plainChatTarget()).toBeNull()
    })
})

describe('G: with no plain view, the routes still leave an open chat', () => {
    test('the tray menu', () => {
        selectedCharID.set(2)

        expect(navigateFromTray('home:rp', pageTrayNavigationDeps())).toBe('navigated')

        expect(get(selectedCharID)).toBe(-1)
        expect(plainChatTarget()).toBeNull()
    })

    test('the Home hotkey', () => {
        selectedCharID.set(2)

        pressHome()

        expect(get(selectedCharID)).toBe(-1)
        expect(plainChatTarget()).toBeNull()
    })
})
