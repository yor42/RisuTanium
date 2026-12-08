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

const h = vi.hoisted(() => ({ desktop: true }))

// The Hybrid button needs Utility to be available; the page mode stays unset in every other case, so the held tile shows.
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => h.desktop,
}))

// Keeps the real visibility rule and stubs only the tap action, which loads the conversation engine on demand.
vi.mock('src/lib/Utility/hybridEntry', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/lib/Utility/hybridEntry')>()),
    openUtilityEntry: vi.fn(async () => false),
    openHybridEntry: vi.fn(async () => false),
}))

import { DBState } from 'src/ts/stores.svelte'
import { openUtilityEntry } from 'src/lib/Utility/hybridEntry'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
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

describe('HomeModeSwitcher Hybrid button (U10)', () => {
    afterEach(() => {
        resetPageStorageModeForTests()
        h.desktop = true
    })

    for (const [name, toggleOn, utilityAvailable] of [
        ['toggle on, Utility available', true, true],
        ['toggle off, Utility available', false, true],
        ['toggle on, Utility unavailable', true, false],
        ['toggle off, Utility unavailable', false, false],
    ] as const) {
        test(`${name}: the Hybrid button is ${toggleOn && utilityAvailable ? 'shown' : 'not shown'}`, () => {
            db().visibleModes = toggleOn ? ['rp', 'hybrid', 'utility'] : ['rp', 'utility']
            db().hideUnusedModes = !toggleOn
            h.desktop = utilityAvailable
            setPageStorageMode({ kind: 'store2' })
            const root = mountSwitcher()
            const button = root.querySelector<HTMLButtonElement>('[data-testid="home-mode-hybrid"]')

            if (toggleOn && utilityAvailable) {
                expect(button).not.toBeNull()
                expect(button!.textContent).toBe(language.settingsShellModesNameHybrid)
                expect(button!.classList.contains('min-h-11')).toBe(true)
                // Outside the radio group: not a radio, not inside a label, and no Hybrid radio is left beside it.
                expect(button!.tagName).toBe('BUTTON')
                expect(button!.closest('label')).toBeNull()
                expect(root.querySelector('input[type="radio"][value="hybrid"]')).toBeNull()
                expect(root.querySelectorAll('input[type="radio"]')).toHaveLength(1)
            } else {
                expect(button).toBeNull()
                // CG: with the toggle on and Utility unavailable the Hybrid tile stays held.
                if (toggleOn) {
                    expect(radio(root, 'hybrid').disabled).toBe(true)
                    expect(radio(root, 'hybrid').closest('label')!.textContent).toContain(language.homeModeComingLater)
                }
            }
        })
    }

    test('RR: the Utility entry is a button beside the Hybrid one, and Roleplay stays the current radio', () => {
        setPageStorageMode({ kind: 'store2' })
        const root = mountSwitcher()

        expect(radio(root, 'rp').checked).toBe(true)
        expect(radio(root, 'rp').disabled).toBe(false)
        const button = root.querySelector<HTMLButtonElement>('[data-testid="home-mode-utility"]')
        expect(button).not.toBeNull()
        expect(button!.textContent).toBe(language.settingsShellModesNameUtility)
        expect(button!.closest('label')).toBeNull()
        expect(root.querySelector('input[type="radio"][value="utility"]')).toBeNull()
        expect(root.textContent).not.toContain(language.homeModeComingLater)
    })

    test('RR: the Utility button follows the Utility toggle and availability; unavailable it stays held', () => {
        setPageStorageMode({ kind: 'store2' })
        db().visibleModes = ['rp', 'hybrid']
        db().hideUnusedModes = true
        expect(mountSwitcher().querySelector('[data-testid="home-mode-utility"]')).toBeNull()

        db().visibleModes = ['rp', 'hybrid', 'utility']
        h.desktop = false
        const root = mountSwitcher()
        expect(root.querySelector('[data-testid="home-mode-utility"]')).toBeNull()
        expect(radio(root, 'utility').disabled).toBe(true)
        expect(radio(root, 'utility').closest('label')!.textContent).toContain(language.homeModeComingLater)
    })

    test('RR: tapping the Utility button opens the Utility entry in utility mode and writes no mode field', () => {
        vi.mocked(openUtilityEntry).mockClear()
        setPageStorageMode({ kind: 'store2' })
        const before = JSON.stringify(DBState.db)
        const root = mountSwitcher()

        root.querySelector<HTMLButtonElement>('[data-testid="home-mode-utility"]')!.click()
        flushSync()

        expect(openUtilityEntry).toHaveBeenCalledExactlyOnceWith('utility')
        expect(JSON.stringify(DBState.db)).toBe(before)
    })

    test('RR: tapping the Hybrid button opens the Utility entry in hybrid mode and writes no mode field', () => {
        vi.mocked(openUtilityEntry).mockClear()
        setPageStorageMode({ kind: 'store2' })
        const before = JSON.stringify(DBState.db)
        const root = mountSwitcher()

        root.querySelector<HTMLButtonElement>('[data-testid="home-mode-hybrid"]')!.click()
        flushSync()

        expect(openUtilityEntry).toHaveBeenCalledExactlyOnceWith('hybrid')
        expect(JSON.stringify(DBState.db)).toBe(before)
        expect(radio(root, 'rp').checked).toBe(true)
    })

    test('RR: the Hybrid button follows the page mode after mount and writes no mode field', () => {
        const before = JSON.stringify(DBState.db)
        const root = mountSwitcher()
        expect(root.querySelector('[data-testid="home-mode-hybrid"]')).toBeNull()

        setPageStorageMode({ kind: 'store2' })
        flushSync()
        expect(root.querySelector('[data-testid="home-mode-hybrid"]')).not.toBeNull()
        expect(JSON.stringify(DBState.db)).toBe(before)
    })
})
