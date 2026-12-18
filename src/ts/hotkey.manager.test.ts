/**
 * What Escape does while the presets manager is open (T1.6, unit diagnostic): it answers like Back, once, from the page body
 * or a focused button, and yields to every inner layer that took the key.
 *
 * Drives the REAL document keydown listener that `initHotkey()` (`hotkey.ts`) registers, with real KeyboardEvents, the real
 * Back stack (`registerBackHandler`/`dispatchBack`), the real manager flag and the real alert escape table. A window capture
 * listener that marks the event handled stands in for PatternDialog's own capture listener.
 *
 * Invariants pinned here:
 *  - Escape at the body or at a button gives one Back press;
 *  - a key an inner layer already handled (`defaultPrevented`) gives none;
 *  - an Escape that closed an alert gives none, and a repeated or composing key gives none;
 *  - with Settings or Studio open, or the compact layer shown, the manager is not answered.
 */
import { writable } from 'svelte/store'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from './storage/database.svelte'
import 'src/ts/polyfill'

//#region module mocks

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock(import('./platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('./platform'))

vi.mock(import('./stores.svelte'), () => ({
    DBState: { db: {} as unknown as Database },
    alertStore: writable({ type: 'none', msg: '' }),
    loadoutModalStore: { open: false },
    MobileGUI: writable(false),
    MobileGUIStack: writable(0),
    MobileSideBar: writable(0),
    openPersonaList: writable(false),
    openPresetList: writable(false),
    OpenRealmStore: writable(false),
    PlaygroundStore: writable(0),
    QuickSettings: { open: false, index: 0 },
    SafeModeStore: writable(false),
    selectedCharID: writable(-1),
    SettingsMenuIndex: writable(-1),
    settingsOpen: writable(false),
}) as unknown as typeof import('./stores.svelte'))

vi.mock(import('./storage/database.svelte'), async () => {
    const { DBState: liveDBState } = await import('./stores.svelte')
    return {
        getDatabase: vi.fn(() => liveDBState.db),
        changeToPreset: vi.fn(),
        getCurrentCharacter: vi.fn(() => ({ name: 'Bob' })),
    } as unknown as typeof import('./storage/database.svelte')
})

vi.mock(import('./gui/colorscheme'), () => ({
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('./gui/colorscheme'))

vi.mock(import('./characters'), () => ({
    changeChar: vi.fn(),
}) as unknown as typeof import('./characters'))

vi.mock(import('./process/index.svelte'), () => ({
    doingChat: writable(false),
    sendChat: vi.fn(),
}) as unknown as typeof import('./process/index.svelte'))

//#endregion

import { registerBackHandler, resetBackHandlersForTests } from './backHandlers'
import { initHotkey } from './hotkey'
import { closeManager, managerOpen } from './manager/managerOpen'
import { setCompactLayerShown } from './quickChat/compactLayer'
import { alertStore, DBState, settingsOpen } from './stores.svelte'
import { studioOpen } from './studio/studioOpen'

//#region helpers

function escapeKey(init: KeyboardEventInit = {}): KeyboardEvent {
    return new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...init })
}

let backPresses = 0
let unregister: () => void = () => {}

//#endregion

beforeAll(() => {
    initHotkey()
})

beforeEach(() => {
    DBState.db = { botPresets: [], characters: [] } as unknown as Database
    backPresses = 0
    unregister = registerBackHandler(() => { backPresses += 1; return true })
    managerOpen.set(true)
})

afterEach(() => {
    unregister()
    document.body.replaceChildren()
    closeManager()
    settingsOpen.set(false)
    studioOpen.set(false)
    setCompactLayerShown(false)
    alertStore.set({ type: 'none', msg: '' })
})

afterAll(() => {
    resetBackHandlersForTests()
})

describe('chat shortcuts under the manager', () => {
    /** A chat button a shortcut clicks, with a spy on its click. */
    function chatButton(className: string): () => number {
        const button = document.createElement('button')
        button.className = className
        const onClick = vi.fn()
        button.addEventListener('click', onClick)
        document.body.append(button)
        return () => onClick.mock.calls.length
    }

    const reroll = () => new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, altKey: true, bubbles: true, cancelable: true })

    test('T1.10: a chat shortcut is consumed but reaches nothing in the hidden chat', () => {
        const reached = chatButton('button-icon-reroll')
        const ev = reroll()

        document.body.dispatchEvent(ev)

        expect(reached()).toBe(0)
        expect(ev.defaultPrevented).toBe(true)
    })

    test('guard: with the manager closed the same shortcut acts once', () => {
        managerOpen.set(false)
        const reached = chatButton('button-icon-reroll')

        document.body.dispatchEvent(reroll())

        expect(reached()).toBe(1)
    })
})

describe('Escape with the manager open', () => {
    test('T1.6: Escape at the page body is one Back press', () => {
        const ev = escapeKey()
        document.body.dispatchEvent(ev)

        expect(backPresses).toBe(1)
        expect(ev.defaultPrevented).toBe(true)
    })

    test('T1.6: Escape at a focused manager button is one Back press', () => {
        const button = document.createElement('button')
        document.body.append(button)
        button.focus()

        button.dispatchEvent(escapeKey())

        expect(backPresses).toBe(1)
    })

    test('T1.6: a key an inner layer already handled (a dialog capture listener) gives no Back press', () => {
        const capture = (event: KeyboardEvent) => { event.preventDefault() }
        window.addEventListener('keydown', capture, true)
        try {
            document.body.dispatchEvent(escapeKey())
        } finally {
            window.removeEventListener('keydown', capture, true)
        }

        expect(backPresses).toBe(0)
    })

    test('T1.6: an Escape that closed an alert gives no Back press', () => {
        alertStore.set({ type: 'normal', msg: 'something happened' })

        document.body.dispatchEvent(escapeKey())

        expect(backPresses).toBe(0)
    })

    test('a held key and an IME key give no Back press', () => {
        document.body.dispatchEvent(escapeKey({ repeat: true }))
        document.body.dispatchEvent(escapeKey({ isComposing: true }))
        document.body.dispatchEvent(escapeKey({ keyCode: 229 }))

        expect(backPresses).toBe(0)
    })

    test('with Settings open the press is the Settings one, not the manager one', () => {
        settingsOpen.set(true)

        document.body.dispatchEvent(escapeKey())

        expect(backPresses).toBe(0)
    })

    test('with Studio open, or the compact layer shown, the manager is not answered', () => {
        studioOpen.set(true)
        document.body.dispatchEvent(escapeKey())
        studioOpen.set(false)
        setCompactLayerShown(true)
        document.body.dispatchEvent(escapeKey())

        expect(backPresses).toBe(0)
    })

    test('guard: with the manager closed Escape presses no Back', () => {
        managerOpen.set(false)

        document.body.dispatchEvent(escapeKey())

        expect(backPresses).toBe(0)
    })
})
