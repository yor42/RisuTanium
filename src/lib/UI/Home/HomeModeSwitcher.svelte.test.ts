// @vitest-environment jsdom

/**
 * `HomeModeSwitcher.svelte`: a radiogroup of `button[role=radio]` options with a decorative thumb.
 * Roleplay is current; while Utility is available Hybrid switches Home to Hybrid and Utility opens the Utility
 * screen (navigable); both answer with a silent toast while held. The component writes only the remembered mode,
 * through a switch, and follows `DBState.db`.
 *
 * Classes (plan "Required tests"): S = specification of the new structure, G = compatibility guard that may pass
 * on the base, R = regression reproducer of a base defect (the base has separate disabled radios and no settle).
 * jsdom has no layout and no pointer capture, so nothing here proves geometry, motion or touch behaviour; the
 * drag stage and the device rows own those.
 *
 * MOCKED: `src/ts/stores.svelte` is reduced to a `$state` `DBState`; `hybridEntry.openUtilityEntry` is a spy.
 * REAL: the toast host (reset per test) and the visibility rule `utilityVisible`.
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'

type ModeFields = { visibleModes: string[]; hideUnusedModes: boolean; lastHomeMode?: string }

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({
        db: { visibleModes: ['rp', 'hybrid', 'utility'], hideUnusedModes: false } as ModeFields,
    })
    return { DBState: state } as unknown as typeof import('src/ts/stores.svelte')
})

const h = vi.hoisted(() => ({ desktop: true, built: ['rp', 'hybrid'] as string[] }))

// Utility is built as Home content, so its tap switches. These tests pin the open path of a navigable mode that is not
// built, so the built list is faked to Roleplay and Hybrid (the real list is pinned in homeSwitcher.test.ts).
vi.mock('./homeSwitcher', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./homeSwitcher')>()),
    get BUILT_HOME_MODES() {
        return h.built as import('src/ts/storage/homeModes').HomeMode[]
    },
}))

// Hybrid and Utility need Utility to be available; the page mode stays unset in every other case, so both stay held.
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
import { resetToastHostForTests, setToastSoundSink, toastHost } from 'src/ts/toast/toastHost.svelte'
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

function option(root: ParentNode, mode: string): HTMLButtonElement {
    const found = root.querySelector<HTMLButtonElement>(`[data-part="home-mode-option"][data-mode="${mode}"]`)
    if (!found) {
        throw new Error(`option ${mode} not found`)
    }
    return found
}

const optionsOf = (root: ParentNode) => Array.from(root.querySelectorAll<HTMLButtonElement>('[data-part="home-mode-option"]'))
const trackOf = (root: ParentNode) => root.querySelector<HTMLElement>('[data-part="home-mode-switch"]')!
const click = (el: HTMLElement) => { el.click(); flushSync() }
const modeNames: Record<string, string> = {
    rp: language.settingsShellModesNameRp,
    hybrid: language.settingsShellModesNameHybrid,
    utility: language.settingsShellModesNameUtility,
}

/** Makes Hybrid and Utility navigable: a store2 page on a desktop transport. */
function makeUtilityAvailable(): void {
    h.desktop = true
    setPageStorageMode({ kind: 'store2' })
}

/** Lets the pending `openUtilityEntry` promise settle so the re-entry guard does not mask the settle window. */
const settleMicrotasks = () => vi.advanceTimersByTimeAsync(0)

const db = (): ModeFields => DBState.db as unknown as ModeFields

beforeEach(() => {
    db().visibleModes = ['rp', 'hybrid', 'utility']
    db().hideUnusedModes = false
    delete db().lastHomeMode
    homeMode.selected = undefined
    h.desktop = true
    vi.mocked(openUtilityEntry).mockClear()
    resetToastHostForTests()
})

afterEach(async () => {
    vi.useRealTimers()
    setToastSoundSink(null)
    for (const instance of mountedInstances.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    document.body.replaceChildren()
    resetPageStorageModeForTests()
    resetToastHostForTests()
})

describe('HomeModeSwitcher structure', () => {
    // A-1, class S.
    test('A-1: a radiogroup labelled with the switcher label holds one radio button per entry', () => {
        const root = mountSwitcher()
        const group = root.querySelector('[role="radiogroup"]')
        expect(group).not.toBeNull()
        expect(group!.getAttribute('aria-label')).toBe(language.homeModeSwitcherLabel)
        expect(root.querySelector('fieldset')).toBeNull()
        expect(root.querySelector('legend')).toBeNull()
        const options = optionsOf(root)
        expect(options).toHaveLength(3)
        expect(options.map((o) => o.dataset.mode)).toEqual(['rp', 'hybrid', 'utility'])
        for (const o of options) {
            expect(o.tagName).toBe('BUTTON')
            expect(o.getAttribute('type')).toBe('button')
            expect(o.getAttribute('role')).toBe('radio')
        }
        expect(root.querySelectorAll('input[type="radio"]')).toHaveLength(0)
    })

    // A-2, class S: held options carry the description as screen-reader text only.
    test('A-2: only Roleplay is checked; held options are aria-disabled, described by sr-only "Coming later" and show no tag', () => {
        const root = mountSwitcher()
        const rp = option(root, 'rp')
        expect(rp.getAttribute('aria-checked')).toBe('true')
        expect(rp.hasAttribute('aria-disabled')).toBe(false)
        expect(rp.hasAttribute('aria-describedby')).toBe(false)
        expect(rp.disabled).toBe(false)

        for (const held of ['hybrid', 'utility']) {
            const el = option(root, held)
            expect(el.getAttribute('aria-checked')).toBe('false')
            expect(el.getAttribute('aria-disabled')).toBe('true')
            // Held options stay focusable and clickable (not natively disabled) so the toast can run.
            expect(el.disabled).toBe(false)
            const describedby = el.getAttribute('aria-describedby')
            expect(describedby).toBeTruthy()
            const description = root.querySelector<HTMLElement>(`[id="${describedby}"]`)
            expect(description).not.toBeNull()
            expect(description!.textContent).toBe(language.homeModeComingLater)
            expect(description!.classList.contains('sr-only')).toBe(true)
            expect(description!.className).not.toMatch(/max-\[|min-\[|md:|lg:/)
        }
        // No visible tag on any band: every element carrying the text is sr-only.
        const carriers = Array.from(root.querySelectorAll<HTMLElement>('*')).filter((el) => el.children.length === 0 && el.textContent === language.homeModeComingLater)
        expect(carriers).toHaveLength(2)
        for (const carrier of carriers) {
            expect(carrier.classList.contains('sr-only')).toBe(true)
        }
    })

    test('A-2: navigable Hybrid and Utility are plain unchecked radios with no held markup', () => {
        makeUtilityAvailable()
        const root = mountSwitcher()
        for (const mode of ['hybrid', 'utility']) {
            const el = option(root, mode)
            expect(el.getAttribute('aria-checked')).toBe('false')
            expect(el.hasAttribute('aria-disabled')).toBe(false)
            expect(el.hasAttribute('aria-describedby')).toBe(false)
        }
        expect(root.textContent).not.toContain(language.homeModeComingLater)
    })

    // A-3, class G: #287 name level; a direct query because `controlName` special-cases only `input[type=radio]`.
    test('A-3: every radio is named by an aria-label equal to its mode name and has no aria-labelledby', () => {
        const root = mountSwitcher()
        const radios = Array.from(root.querySelectorAll<HTMLElement>('[role="radio"]'))
        expect(radios).toHaveLength(3)
        for (const el of radios) {
            const mode = el.dataset.mode!
            expect(el.getAttribute('aria-label')).toBe(modeNames[mode])
            expect(el.getAttribute('aria-label')).toBeTruthy()
            expect(el.hasAttribute('aria-labelledby')).toBe(false)
        }
    })

    // A-5, class G: two instances never share a description id.
    test('A-5: two mounted switchers share no description id and each id resolves in its own switcher', () => {
        const first = mountSwitcher()
        const second = mountSwitcher()
        const idsOf = (root: HTMLElement) => Array.from(root.querySelectorAll('[aria-describedby]'))
            .flatMap((el) => (el.getAttribute('aria-describedby') ?? '').split(/\s+/))
        const firstIds = idsOf(first)
        const secondIds = idsOf(second)
        expect(firstIds).toHaveLength(2)
        expect(secondIds).toHaveLength(2)
        expect(new Set([...firstIds, ...secondIds]).size).toBe(4)
        for (const id of firstIds) expect(first.querySelector(`[id="${id}"]`)).not.toBeNull()
        for (const id of secondIds) expect(second.querySelector(`[id="${id}"]`)).not.toBeNull()
        expect(document.getElementById(secondIds[0])!.textContent).toBe(language.homeModeComingLater)
    })

    // A-12, class S.
    test('A-12: the switch, one option per entry and an aria-hidden thumb carry the part names, with the thumb vars set', () => {
        const root = mountSwitcher()
        const track = trackOf(root)
        expect(track.getAttribute('data-part')).toBe('home-mode-switch')
        const thumb = track.querySelector<HTMLElement>('[data-part="home-mode-thumb"]')
        expect(thumb).not.toBeNull()
        expect(track.firstElementChild).toBe(thumb)
        expect(thumb!.getAttribute('aria-hidden')).toBe('true')
        expect(optionsOf(root)).toHaveLength(3)
        expect(track.style.getPropertyValue('--pill-n')).toBe('3')
        expect(track.style.getPropertyValue('--pill-i')).toBe('0')
        expect(track.style.getPropertyValue('--pill-drag')).toBe('')
        expect(thumb!.hasAttribute('data-dragging')).toBe(false)

        db().visibleModes = ['rp', 'utility']
        db().hideUnusedModes = true
        flushSync()
        expect(track.style.getPropertyValue('--pill-n')).toBe('2')
        expect(optionsOf(root)).toHaveLength(2)
    })

    // Class guard: the 44 px floor and the phone-band padding live on the options; the names may wrap.
    test('every option keeps the 44 px floor, the focus ring and no truncation', () => {
        const root = mountSwitcher()
        for (const o of optionsOf(root)) {
            expect(o.classList.contains('min-h-11')).toBe(true)
            expect(o.classList.contains('risu-focus-ring')).toBe(true)
            expect(o.classList.contains('truncate')).toBe(false)
            expect(o.classList.contains('max-[767.98px]:px-1')).toBe(true)
        }
        expect(trackOf(root).classList.contains('mt-2')).toBe(false)
    })
})

describe('HomeModeSwitcher mode rules (A-6)', () => {
    test('renders nothing when shownModes has one entry', () => {
        db().visibleModes = ['rp']
        db().hideUnusedModes = true
        const root = mountSwitcher()
        expect(root.querySelector('[data-part="home-mode-switch"]')).toBeNull()
        expect(root.querySelector('[role="radiogroup"]')).toBeNull()
    })

    test('keeps Roleplay while it is the only built mode, even when hidden', () => {
        db().visibleModes = ['hybrid', 'utility']
        db().hideUnusedModes = true
        const root = mountSwitcher()
        expect(optionsOf(root).map((o) => o.dataset.mode)).toEqual(['rp', 'hybrid', 'utility'])
        expect(option(root, 'rp').getAttribute('aria-checked')).toBe('true')
        expect(option(root, 'rp').hasAttribute('aria-disabled')).toBe(false)
    })

    test('two shown modes give two options', () => {
        db().visibleModes = ['rp', 'utility']
        db().hideUnusedModes = true
        const root = mountSwitcher()
        expect(optionsOf(root).map((o) => o.dataset.mode)).toEqual(['rp', 'utility'])
    })

    test('follows a DBState.db swap', () => {
        const root = mountSwitcher()
        expect(optionsOf(root)).toHaveLength(3)

        DBState.db = { visibleModes: ['rp', 'utility'], hideUnusedModes: true } as unknown as typeof DBState.db
        flushSync()
        expect(optionsOf(root)).toHaveLength(2)
        expect(root.querySelector('[data-mode="hybrid"]')).toBeNull()

        DBState.db = { visibleModes: ['rp'], hideUnusedModes: true } as unknown as typeof DBState.db
        flushSync()
        expect(root.querySelector('[data-part="home-mode-switch"]')).toBeNull()
    })

    test('the Hybrid and Utility options follow the page mode after mount and write no mode field', () => {
        const before = JSON.stringify(DBState.db)
        const root = mountSwitcher()
        expect(option(root, 'hybrid').getAttribute('aria-disabled')).toBe('true')

        setPageStorageMode({ kind: 'store2' })
        flushSync()
        expect(option(root, 'hybrid').hasAttribute('aria-disabled')).toBe(false)
        expect(JSON.stringify(DBState.db)).toBe(before)
    })

    for (const [name, toggleOn, utilityAvailable] of [
        ['toggle on, Utility available', true, true],
        ['toggle off, Utility available', false, true],
        ['toggle on, Utility unavailable', true, false],
        ['toggle off, Utility unavailable', false, false],
    ] as const) {
        test(`${name}: Hybrid is ${toggleOn ? (utilityAvailable ? 'navigable' : 'held') : 'absent'}`, () => {
            db().visibleModes = toggleOn ? ['rp', 'hybrid', 'utility'] : ['rp', 'utility']
            db().hideUnusedModes = !toggleOn
            h.desktop = utilityAvailable
            setPageStorageMode({ kind: 'store2' })
            const root = mountSwitcher()
            const hybrid = root.querySelector<HTMLButtonElement>('[data-testid="home-mode-hybrid"]')

            if (!toggleOn) {
                expect(hybrid).toBeNull()
                return
            }
            expect(hybrid).not.toBeNull()
            expect(hybrid!.getAttribute('role')).toBe('radio')
            expect(hybrid!.textContent).toContain(language.settingsShellModesNameHybrid)
            expect(hybrid!.classList.contains('min-h-11')).toBe(true)
            if (utilityAvailable) {
                expect(hybrid!.hasAttribute('aria-disabled')).toBe(false)
                expect(hybrid!.textContent).toBe(language.settingsShellModesNameHybrid)
            } else {
                expect(hybrid!.getAttribute('aria-disabled')).toBe('true')
                expect(root.querySelector(`[id="${hybrid!.getAttribute('aria-describedby')}"]`)!.textContent).toBe(language.homeModeComingLater)
            }
        })
    }

    test('the Utility option follows the Utility toggle and availability; unavailable it stays held', () => {
        setPageStorageMode({ kind: 'store2' })
        db().visibleModes = ['rp', 'hybrid']
        db().hideUnusedModes = true
        expect(mountSwitcher().querySelector('[data-testid="home-mode-utility"]')).toBeNull()

        db().visibleModes = ['rp', 'hybrid', 'utility']
        h.desktop = false
        const root = mountSwitcher()
        expect(option(root, 'utility').getAttribute('aria-disabled')).toBe('true')
        expect(root.textContent).toContain(language.homeModeComingLater)
    })
})

describe('HomeModeSwitcher keyboard and tab stop (A-4)', () => {
    const press = (el: HTMLElement, key: string) => {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
        el.dispatchEvent(event)
        flushSync()
        return event
    }

    // Class S: no roving or key handler exists on the base.
    test('A-4: one tab stop on the current option; arrows and Home/End move focus over every option, held included, and activate nothing', () => {
        makeUtilityAvailable()
        db().visibleModes = ['rp', 'hybrid', 'utility']
        const root = mountSwitcher()
        const tabIndexes = () => optionsOf(root).map((o) => o.getAttribute('tabindex'))
        expect(tabIndexes()).toEqual(['0', '-1', '-1'])

        option(root, 'rp').focus()
        flushSync()
        const checkedBefore = optionsOf(root).map((o) => o.getAttribute('aria-checked'))
        expect(press(option(root, 'rp'), 'ArrowRight').defaultPrevented).toBe(true)
        expect(document.activeElement).toBe(option(root, 'hybrid'))
        expect(tabIndexes()).toEqual(['-1', '0', '-1'])
        press(option(root, 'hybrid'), 'ArrowRight')
        expect(document.activeElement).toBe(option(root, 'utility'))
        press(option(root, 'utility'), 'ArrowRight')
        expect(document.activeElement).toBe(option(root, 'rp'))
        press(option(root, 'rp'), 'ArrowLeft')
        expect(document.activeElement).toBe(option(root, 'utility'))
        press(option(root, 'utility'), 'Home')
        expect(document.activeElement).toBe(option(root, 'rp'))
        press(option(root, 'rp'), 'End')
        expect(document.activeElement).toBe(option(root, 'utility'))
        press(option(root, 'utility'), 'Escape')
        expect(document.activeElement).toBe(option(root, 'utility'))

        expect(optionsOf(root).map((o) => o.getAttribute('aria-checked'))).toEqual(checkedBefore)
        expect(openUtilityEntry).not.toHaveBeenCalled()
        expect(toastHost.visible).toHaveLength(0)
    })

    test('A-4: arrows reach held options too, and focus leaving the group resets the tab stop to the current option', () => {
        const root = mountSwitcher()
        option(root, 'rp').focus()
        press(option(root, 'rp'), 'ArrowRight')
        expect(document.activeElement).toBe(option(root, 'hybrid'))
        expect(option(root, 'hybrid').getAttribute('aria-disabled')).toBe('true')
        expect(optionsOf(root).map((o) => o.getAttribute('tabindex'))).toEqual(['-1', '0', '-1'])

        ;(document.activeElement as HTMLElement).blur()
        flushSync()
        expect(optionsOf(root).map((o) => o.getAttribute('tabindex'))).toEqual(['0', '-1', '-1'])
    })

    test('A-4: Enter-style activation is a native click on the focused option: Hybrid switches, Utility opens', async () => {
        vi.useFakeTimers()
        makeUtilityAvailable()
        const root = mountSwitcher()
        option(root, 'hybrid').focus()
        click(option(root, 'hybrid'))
        expect(openUtilityEntry).not.toHaveBeenCalled()
        expect(db().lastHomeMode).toBe('hybrid')

        vi.advanceTimersByTime(500)
        option(root, 'utility').focus()
        click(option(root, 'utility'))
        expect(openUtilityEntry).toHaveBeenCalledExactlyOnceWith('utility')
        await settleMicrotasks()
    })
})

describe('HomeModeSwitcher activation', () => {
    // A-7, class G.
    test('A-7: clicking the current option calls nothing and writes no mode field', () => {
        db().visibleModes = ['rp', 'utility']
        db().hideUnusedModes = true
        const before = JSON.stringify(DBState.db)
        const root = mountSwitcher()
        const rp = option(root, 'rp')

        click(rp)
        rp.dispatchEvent(new Event('input', { bubbles: true }))
        rp.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()

        expect(rp.getAttribute('aria-checked')).toBe('true')
        expect(openUtilityEntry).not.toHaveBeenCalled()
        expect(toastHost.visible).toHaveLength(0)
        expect(JSON.stringify(DBState.db)).toBe(before)
    })

    // A-8, class G for Utility (the U10 button keeps opening in the radio markup); the Hybrid half is T3 below.
    test('A-8: clicking Utility opens the Utility entry, Roleplay stays checked and no field is written', async () => {
        vi.useFakeTimers()
        makeUtilityAvailable()
        const before = JSON.stringify(DBState.db)
        const root = mountSwitcher()

        click(option(root, 'utility'))
        expect(openUtilityEntry).toHaveBeenCalledExactlyOnceWith('utility')
        await settleMicrotasks()

        expect(option(root, 'rp').getAttribute('aria-checked')).toBe('true')
        expect(option(root, 'hybrid').getAttribute('aria-checked')).toBe('false')
        expect(option(root, 'utility').getAttribute('aria-checked')).toBe('false')
        expect(JSON.stringify(DBState.db)).toBe(before)
    })

    // T3, class R: the base opens the Utility entry for Hybrid and never stores it.
    test('T3: with Utility available, tapping Hybrid switches Home: stored hybrid, thumb on Hybrid, no Utility entry opened', () => {
        makeUtilityAvailable()
        const root = mountSwitcher()
        expect(trackOf(root).style.getPropertyValue('--pill-i')).toBe('0')

        click(option(root, 'hybrid'))

        expect(openUtilityEntry).not.toHaveBeenCalled()
        expect(db().lastHomeMode).toBe('hybrid')
        expect(homeMode.selected).toBe('hybrid')
        expect(trackOf(root).style.getPropertyValue('--pill-i')).toBe('1')
        expect(option(root, 'hybrid').getAttribute('aria-checked')).toBe('true')
        expect(option(root, 'rp').getAttribute('aria-checked')).toBe('false')
        expect(toastHost.visible).toHaveLength(0)
    })

    // T5, class R: the base lists Hybrid as navigable once store2 is decided, so a tap opens the screen.
    test('T5: Hybrid is held while the page mode is unset and becomes switchable once store2 is decided, without a remount', () => {
        vi.useFakeTimers()
        const root = mountSwitcher()

        click(option(root, 'hybrid'))
        expect(toastHost.visible).toHaveLength(1)
        expect(db().lastHomeMode).toBeUndefined()
        vi.advanceTimersByTime(500)

        setPageStorageMode({ kind: 'store2' })
        flushSync()
        click(option(root, 'hybrid'))

        expect(openUtilityEntry).not.toHaveBeenCalled()
        expect(db().lastHomeMode).toBe('hybrid')
        expect(option(root, 'hybrid').getAttribute('aria-checked')).toBe('true')
    })

    // A-9, class S (the base had disabled radios and no toast, so it is not a reproducer of one defect).
    test('A-9: clicking a held option opens nothing and posts one silent info toast naming the mode, announced politely', () => {
        const sound = vi.fn()
        setToastSoundSink(sound)
        const before = JSON.stringify(DBState.db)
        const root = mountSwitcher()

        click(option(root, 'hybrid'))

        expect(openUtilityEntry).not.toHaveBeenCalled()
        const text = language.homeModeHeldToast(language.settingsShellModesNameHybrid)
        expect(toastHost.visible).toHaveLength(1)
        expect(toastHost.visible[0].text).toBe(text)
        expect(toastHost.visible[0].kind).toBe('info')
        expect(toastHost.polite.text).toBe(text)
        expect(toastHost.assertive.text).toBe('')
        expect(sound).not.toHaveBeenCalled()
        expect(option(root, 'rp').getAttribute('aria-checked')).toBe('true')
        expect(option(root, 'hybrid').getAttribute('aria-checked')).toBe('false')
        expect(JSON.stringify(DBState.db)).toBe(before)
    })

    test('A-9: held Utility names Utility in its toast', () => {
        const root = mountSwitcher()
        click(option(root, 'utility'))
        expect(toastHost.visible.map((t) => t.text)).toEqual([language.homeModeHeldToast(language.settingsShellModesNameUtility)])
    })

    // A-10, class R: the base opened on every click; the settle (400 ms) lets one activation through.
    test('A-10: two activations inside 400 ms open once and ignore the Hybrid switch; one after 400 ms acts again; an ignored click does not extend the window', async () => {
        vi.useFakeTimers()
        makeUtilityAvailable()
        const root = mountSwitcher()

        click(option(root, 'utility'))
        await settleMicrotasks()
        vi.advanceTimersByTime(200)
        click(option(root, 'utility'))
        click(option(root, 'hybrid'))
        await settleMicrotasks()
        expect(openUtilityEntry).toHaveBeenCalledExactlyOnceWith('utility')
        expect(db().lastHomeMode).toBeUndefined()

        // 450 ms after the first activation, 250 ms after the ignored ones: the window ran from the first.
        vi.advanceTimersByTime(250)
        click(option(root, 'utility'))
        expect(openUtilityEntry).toHaveBeenCalledTimes(2)
        expect(openUtilityEntry).toHaveBeenLastCalledWith('utility')
    })

    // A-11, class R: no toast on the base.
    test('A-11: a second held tap after the settle replaces the first toast', () => {
        vi.useFakeTimers()
        const root = mountSwitcher()

        click(option(root, 'hybrid'))
        expect(toastHost.visible).toHaveLength(1)
        vi.advanceTimersByTime(500)
        click(option(root, 'utility'))
        flushSync()

        expect(toastHost.visible).toHaveLength(1)
        expect(toastHost.visible[0].text).toBe(language.homeModeHeldToast(language.settingsShellModesNameUtility))
    })

    // A-11b, class R (MC-9686): the settle also covers held activations.
    test('A-11b: a second held tap inside 400 ms is ignored and shows no second toast', () => {
        vi.useFakeTimers()
        const root = mountSwitcher()

        click(option(root, 'hybrid'))
        vi.advanceTimersByTime(300)
        click(option(root, 'utility'))

        expect(toastHost.visible).toHaveLength(1)
        expect(toastHost.visible[0].text).toBe(language.homeModeHeldToast(language.settingsShellModesNameHybrid))
    })

    // A-14, class G: the R3 rule that a tap on the current option never starts the settle.
    test('A-14: tapping Roleplay and then Hybrid 100 ms later still switches to Hybrid once', async () => {
        vi.useFakeTimers()
        makeUtilityAvailable()
        const root = mountSwitcher()

        click(option(root, 'rp'))
        vi.advanceTimersByTime(100)
        click(option(root, 'hybrid'))
        await settleMicrotasks()

        expect(db().lastHomeMode).toBe('hybrid')
        expect(openUtilityEntry).not.toHaveBeenCalled()
    })

    test('A-14: tapping the current Roleplay and then Utility 100 ms later still opens Utility once', async () => {
        vi.useFakeTimers()
        makeUtilityAvailable()
        const root = mountSwitcher()

        click(option(root, 'rp'))
        vi.advanceTimersByTime(100)
        click(option(root, 'utility'))
        await settleMicrotasks()

        expect(openUtilityEntry).toHaveBeenCalledExactlyOnceWith('utility')
        expect(db().lastHomeMode).toBeUndefined()
    })

    test('A-14: a held tap then Roleplay then a held tap after the settle keeps working', () => {
        vi.useFakeTimers()
        const root = mountSwitcher()
        click(option(root, 'hybrid'))
        vi.advanceTimersByTime(450)
        click(option(root, 'rp'))
        click(option(root, 'utility'))
        expect(toastHost.visible.map((t) => t.text)).toEqual([language.homeModeHeldToast(language.settingsShellModesNameUtility)])
    })

    // A-13: only the settle half is testable before the drag stage; the slop half belongs to the drag tests.
    // Spec tests (class S): they prove the value is read from the track element, not that the base lacked it.
    test('A-13: --home-mode-settle read from the track: 0ms lets two quick clicks through', async () => {
        vi.useFakeTimers()
        makeUtilityAvailable()
        const root = mountSwitcher()
        trackOf(root).style.setProperty('--home-mode-settle', '0ms')

        click(option(root, 'utility'))
        await settleMicrotasks()
        click(option(root, 'hybrid'))

        expect(openUtilityEntry).toHaveBeenCalledExactlyOnceWith('utility')
        expect(db().lastHomeMode).toBe('hybrid')
    })

    test('A-13: --home-mode-settle read from the track: 2s ignores a click at 1000 ms', async () => {
        vi.useFakeTimers()
        makeUtilityAvailable()
        const root = mountSwitcher()
        trackOf(root).style.setProperty('--home-mode-settle', '2s')

        click(option(root, 'utility'))
        await settleMicrotasks()
        vi.advanceTimersByTime(1000)
        click(option(root, 'hybrid'))
        expect(db().lastHomeMode).toBeUndefined()
        expect(openUtilityEntry).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(1100)
        click(option(root, 'hybrid'))
        expect(db().lastHomeMode).toBe('hybrid')
        expect(openUtilityEntry).toHaveBeenCalledTimes(1)
    })
})

// A-15, class G: a weak text scan of the component source, labelled so. It cannot prove CSS behaviour; the device
// rows (reduced motion D-8) are the real check.
describe('HomeModeSwitcher source guard (A-15)', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/lib/UI/Home/HomeModeSwitcher.svelte'), 'utf8')
    const style = source.slice(source.indexOf('<style>'))

    test('the style block holds the four reduced-motion selector forms for the thumb', () => {
        expect(style).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*:global\(html:not\(\.rm-off\)\)[^{]*\[data-part="home-mode-thumb"\]\s*\{\s*transition: none;/)
        expect(style).toMatch(/:global\(html\.rm\)\s+\[data-part="home-mode-thumb"\]/)
        expect(style).toMatch(/:global\(html\[data-low-power\]\)\s+\[data-part="home-mode-thumb"\]/)
        expect(style).toMatch(/:global\(html\.nexus-low-power\)\s+\[data-part="home-mode-thumb"\]/)
    })

    test('the track keeps touch-action: pan-y', () => {
        expect(style).toMatch(/touch-action:\s*pan-y/)
    })

    test('no option is truncated', () => {
        expect(source).not.toMatch(/\btruncate\b/)
        expect(source).not.toMatch(/text-ellipsis/)
    })

    test('no style write goes through setProperty or cssText', () => {
        expect(source).not.toMatch(/setProperty\(/)
        expect(source).not.toMatch(/\.cssText/)
        expect(source).toContain('style:--pill-drag')
    })
})
