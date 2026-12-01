// @vitest-environment jsdom

/**
 * `HomeModeSwitcher.svelte`: a labelled group of native radios. Roleplay is current and enabled;
 * held modes are disabled and tagged "coming later"; the component never writes the mode fields and
 * follows `DBState.db`.
 *
 * MOCKED: `src/ts/stores.svelte` is reduced to a `$state` `DBState`.
 */

import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import { controlDescription, controlName, controls } from 'src/lib/a11yNames.test-helpers'

type ModeFields = { visibleModes: string[]; hideUnusedModes: boolean }

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({
        db: { visibleModes: ['rp', 'hybrid', 'utility'], hideUnusedModes: false } as ModeFields,
    })
    return { DBState: state } as unknown as typeof import('src/ts/stores.svelte')
})

import { DBState } from 'src/ts/stores.svelte'
import HomeModeSwitcher from './HomeModeSwitcher.svelte'

const mountedInstances: unknown[] = []

function mountSwitcher(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mountedInstances.push(mount(HomeModeSwitcher, { target }))
    flushSync()
    return target
}

function radio(root: HTMLElement, mode: string): HTMLInputElement {
    const found = root.querySelector<HTMLInputElement>(`input[type="radio"][value="${mode}"]`)
    if (!found) {
        throw new Error(`radio ${mode} not found`)
    }
    return found
}

const db = (): ModeFields => DBState.db as unknown as ModeFields

beforeEach(() => {
    db().visibleModes = ['rp', 'hybrid', 'utility']
    db().hideUnusedModes = false
})

afterEach(async () => {
    for (const instance of mountedInstances.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    document.body.replaceChildren()
})

describe('HomeModeSwitcher', () => {
    test('is a group labelled with the switcher label', () => {
        const root = mountSwitcher()
        const group = root.querySelector('fieldset')
        expect(group).not.toBeNull()
        expect(group!.querySelector('legend')!.textContent).toBe(language.homeModeSwitcherLabel)
        expect(root.querySelectorAll('input[type="radio"]').length).toBe(3)
    })

    test('Roleplay is checked and enabled; the held modes are disabled with the coming-later tag', () => {
        const root = mountSwitcher()
        const rp = radio(root, 'rp')
        expect(rp.checked).toBe(true)
        expect(rp.disabled).toBe(false)
        expect(rp.getAttribute('aria-disabled')).toBeNull()

        for (const held of ['hybrid', 'utility']) {
            const input = radio(root, held)
            expect(input.disabled).toBe(true)
            expect(input.checked).toBe(false)
            expect(input.getAttribute('aria-disabled')).toBe('true')
            expect(input.closest('label')!.textContent).toContain(language.homeModeComingLater)
        }
        expect(rp.closest('label')!.textContent).not.toContain(language.homeModeComingLater)
    })

    test('uses the existing mode names', () => {
        const root = mountSwitcher()
        expect(radio(root, 'rp').closest('label')!.textContent).toContain(language.settingsShellModesNameRp)
        expect(radio(root, 'hybrid').closest('label')!.textContent).toContain(language.settingsShellModesNameHybrid)
        expect(radio(root, 'utility').closest('label')!.textContent).toContain(language.settingsShellModesNameUtility)
    })

    test('activating a held entry keeps Roleplay current and leaves the mode fields unchanged', () => {
        db().visibleModes = ['rp', 'utility']
        db().hideUnusedModes = true
        const before = JSON.stringify(DBState.db)
        const root = mountSwitcher()

        radio(root, 'utility').click()
        radio(root, 'utility').closest('label')!.click()
        flushSync()

        expect(radio(root, 'rp').checked).toBe(true)
        expect(radio(root, 'utility').checked).toBe(false)
        expect(JSON.stringify(DBState.db)).toBe(before)
    })

    test('activating the enabled Roleplay entry leaves the mode fields unchanged', () => {
        db().visibleModes = ['rp', 'utility']
        db().hideUnusedModes = true
        const before = JSON.stringify(DBState.db)
        const root = mountSwitcher()
        const rp = radio(root, 'rp')

        rp.click()
        rp.closest('label')!.click()
        rp.dispatchEvent(new Event('input', { bubbles: true }))
        rp.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()

        expect(rp.checked).toBe(true)
        expect(db().visibleModes).toEqual(['rp', 'utility'])
        expect(db().hideUnusedModes).toBe(true)
        expect(JSON.stringify(DBState.db)).toBe(before)
    })

    test('renders nothing when shownModes has one entry', () => {
        db().visibleModes = ['rp']
        db().hideUnusedModes = true
        const root = mountSwitcher()
        expect(root.querySelector('fieldset')).toBeNull()
    })

    test('keeps Roleplay while it is the only built mode, even when hidden', () => {
        db().visibleModes = ['hybrid', 'utility']
        db().hideUnusedModes = true
        const root = mountSwitcher()
        expect(radio(root, 'rp').checked).toBe(true)
        expect(radio(root, 'rp').disabled).toBe(false)
    })

    test('follows a DBState.db swap', () => {
        const root = mountSwitcher()
        expect(root.querySelectorAll('input[type="radio"]').length).toBe(3)

        DBState.db = { visibleModes: ['rp', 'utility'], hideUnusedModes: true } as unknown as typeof DBState.db
        flushSync()
        expect(root.querySelectorAll('input[type="radio"]').length).toBe(2)
        expect(root.querySelector('input[value="hybrid"]')).toBeNull()

        DBState.db = { visibleModes: ['rp'], hideUnusedModes: true } as unknown as typeof DBState.db
        flushSync()
        expect(root.querySelector('fieldset')).toBeNull()
    })

    // Class guard: on the phone band the switcher tightens gap and horizontal padding and hides the tag visually so three entries fit one row while keeping 44 px targets.
    test('uses tighter phone-band spacing while keeping the 44 px target floor', () => {
        const root = mountSwitcher()
        const group = root.querySelector('fieldset')!
        expect(group.classList.contains('max-[767.98px]:gap-1.5')).toBe(true)
        const labels = Array.from(group.querySelectorAll('label'))
        expect(labels).toHaveLength(3)
        for (const label of labels) {
            expect(label.classList.contains('min-h-11')).toBe(true)
            expect(label.classList.contains('max-[767.98px]:px-2.5')).toBe(true)
            expect(label.classList.contains('max-[767.98px]:gap-1.5')).toBe(true)
        }
        const tags = Array.from(group.querySelectorAll('span[id$="-held"]'))
        expect(tags).toHaveLength(2)
        for (const tag of tags) {
            expect(tag.classList.contains('max-[767.98px]:sr-only')).toBe(true)
        }
    })
})

/**
 * Name-level reproducers only: they read the attributes a screen reader computes from, not what
 * Android TalkBack speaks. The Note 9 rows N3 (radios) and the hand check on the final APK are the
 * acceptance. Radios are named by `aria-label` equal to the visible mode name, because TalkBack
 * speaks `aria-label` in the control's own stop and does not speak the wrapping label.
 */
describe('HomeModeSwitcher accessible names', () => {
    const modeNames: Record<string, string> = {
        rp: language.settingsShellModesNameRp,
        hybrid: language.settingsShellModesNameHybrid,
        utility: language.settingsShellModesNameUtility,
    }

    test('regression reproducer: every radio, enabled or held, is named by its mode name', () => {
        const root = mountSwitcher()
        const radios = controls(root)
        expect(radios).toHaveLength(3)
        for (const mode of Object.keys(modeNames)) {
            const input = radio(root, mode)
            expect(controlName(input)).toBe(modeNames[mode])
            expect(input.getAttribute('aria-label')).toBe(modeNames[mode])
            expect(input.hasAttribute('aria-labelledby')).toBe(false)
        }
    })

    test('regression reproducer: held radios are described as coming later and the enabled one is not', () => {
        const root = mountSwitcher()
        expect(controlDescription(radio(root, 'rp'))).toBe('')
        expect(radio(root, 'rp').hasAttribute('aria-describedby')).toBe(false)
        for (const held of ['hybrid', 'utility']) {
            expect(controlDescription(radio(root, held))).toBe(language.homeModeComingLater)
        }
    })

    test('regression reproducer: two mounted switchers share no description id', () => {
        const first = mountSwitcher()
        const second = mountSwitcher()
        const idsOf = (root: HTMLElement) => Array.from(root.querySelectorAll('input[aria-describedby]'))
            .flatMap((input) => (input.getAttribute('aria-describedby') ?? '').split(/\s+/))
        const firstIds = idsOf(first)
        const secondIds = idsOf(second)
        expect(firstIds).toHaveLength(2)
        expect(secondIds).toHaveLength(2)
        expect(new Set([...firstIds, ...secondIds]).size).toBe(4)
        expect(controlDescription(radio(second, 'hybrid'))).toBe(language.homeModeComingLater)
    })
})
