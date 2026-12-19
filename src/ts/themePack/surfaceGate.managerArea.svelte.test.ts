// @vitest-environment jsdom
/**
 * The manager's own declaration through the real gate with plain `style` probe elements: a mounted manager declares itself,
 * App's mask (`screenMasked`) hides its sheet while Settings or Studio sits over it, and the test reset drops the declaration.
 */
import { flushSync } from 'svelte'
import { afterEach, describe, expect, test } from 'vitest'
import {
    declareSurface,
    installThemePackGate,
    registerThemePackElement,
    resetThemePackGateForTests,
    screenMasked,
    shownScreen,
    syncThemePackMedia,
} from './surfaceGate.svelte'

const BASE = 'data-theme-pack-base'
const AREA = 'data-theme-pack-area'
const media = (element: HTMLElement): string | null => element.getAttribute('media')

function probe(area: string): HTMLStyleElement {
    const element = document.createElement('style')
    element.setAttribute('data-theme-pack', area)
    element.setAttribute('media', 'not all')
    document.head.appendChild(element)
    registerThemePackElement(element, area, null)
    return element
}

afterEach(() => {
    resetThemePackGateForTests()
    document.head.innerHTML = ''
})

describe('the manager surface', () => {
    test('TT.4i (guard): only the manager is declared, and Settings over it hides its sheet without Settings being declared', () => {
        const element = probe('manager')
        let open = { settingsOpen: false, studioOpen: false, managerOpen: true }
        installThemePackGate((area) => screenMasked(area, open))
        declareSurface('manager')
        syncThemePackMedia()
        expect(shownScreen()).toBe('manager')
        expect(media(element)).toBe('all')
        open = { settingsOpen: true, studioOpen: false, managerOpen: true }
        syncThemePackMedia()
        expect(shownScreen()).toBeNull()
        expect(media(element)).toBe('not all')
        open = { settingsOpen: false, studioOpen: true, managerOpen: true }
        syncThemePackMedia()
        expect(media(element)).toBe('not all')
    })

    test('a closed manager that is still mounted shows nothing', () => {
        const element = probe('manager')
        installThemePackGate((area) => screenMasked(area, { settingsOpen: false, studioOpen: false, managerOpen: false }))
        declareSurface('manager')
        syncThemePackMedia()
        expect(media(element)).toBe('not all')
    })

    test('the manager sheet wins over a chat sheet while it is the shown screen, and the chat sheet is masked under it', () => {
        const manager = probe('manager')
        const chat = probe('chat')
        installThemePackGate((area) => screenMasked(area, { settingsOpen: false, studioOpen: false, managerOpen: true }))
        declareSurface('chat')
        declareSurface('manager')
        syncThemePackMedia()
        expect(media(manager)).toBe('all')
        expect(media(chat)).toBe('not all')
    })

    test('GR-1 (guard): a reset drops the manager declaration, so a re-installed gate shows nothing without a new declaration', () => {
        probe('manager')
        installThemePackGate(() => false)
        declareSurface('manager')
        flushSync()
        expect(shownScreen()).toBe('manager')
        resetThemePackGateForTests()
        probe('manager')
        installThemePackGate((area) => screenMasked(area, { settingsOpen: false, studioOpen: false, managerOpen: true }))
        flushSync()
        expect(shownScreen()).toBeNull()
        expect(document.documentElement.hasAttribute(BASE)).toBe(false)
        expect(document.documentElement.hasAttribute(AREA)).toBe(false)
    })

    test('releasing the declaration (the screen unmounting) turns the sheet off', () => {
        const element = probe('manager')
        installThemePackGate(() => false)
        const release = declareSurface('manager')
        syncThemePackMedia()
        expect(media(element)).toBe('all')
        release()
        syncThemePackMedia()
        expect(media(element)).toBe('not all')
    })
})
