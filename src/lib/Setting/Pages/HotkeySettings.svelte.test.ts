// @vitest-environment jsdom

/**
 * The Shortcuts page with the real component, the real toast host and the real `hotkeys` merge. The profile is built
 * through the real `setDatabase` (MC-329), so the rows are the ones a fresh install holds; a custom row goes through
 * the same merge as `overrides.hotkeys`.
 *
 * MOCKED: `stores.svelte` (a `$state` DBState and plain writable stores), the platform, file and click-handler
 * modules that `setDatabase` imports, and `alert` (its confirm answers are set per test).
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { lintAreaPack } from 'src/ts/themePack'

//#region module mocks

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/util'), () => ({
    checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
    decryptBuffer: vi.fn(async (d: unknown) => d),
    encryptBuffer: vi.fn(async (d: unknown) => d),
    selectSingleFile: vi.fn(async () => null),
    BufferToText: (buf: Uint8Array) => new TextDecoder().decode(buf),
    changeFullscreen: vi.fn(),
    sleep: vi.fn(async () => {}),
    selectFileByDom: vi.fn(),
}) as unknown as typeof import('src/ts/util'))

vi.mock(import('src/ts/alert'), () => ({
    alertNormal: vi.fn(),
    alertError: vi.fn(),
    alertConfirm: vi.fn(async () => true),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/gui/animation'), () => ({
    updateAnimationSpeed: vi.fn(),
}) as unknown as typeof import('src/ts/gui/animation'))

vi.mock(import('src/ts/process/memory/hypav3'), () => ({
    createHypaV3Preset: vi.fn((name: string, settings: unknown) => ({ name, settings })),
}) as unknown as typeof import('src/ts/process/memory/hypav3'))

vi.mock(import('src/ts/translator/presets'), () => ({
    normalizeTranslatorPresetState: vi.fn(),
}) as unknown as typeof import('src/ts/translator/presets'))

vi.mock(import('src/ts/polyfill'), () => ({
    safeStructuredClone: vi.fn((v: unknown) => JSON.parse(JSON.stringify(v))),
}) as unknown as typeof import('src/ts/polyfill'))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(async () => {}),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(async () => {}),
    readFile: vi.fn(async () => new Uint8Array()),
    BaseDirectory: { AppData: 0 },
}))

vi.mock('src/ts/rpack/rpack_js.js', () => ({
    encodeRPack: vi.fn(async (data: Uint8Array) => data),
    decodeRPack: vi.fn(async (data: Uint8Array) => data),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Record<string, unknown> })
    return {
        DBState: state,
        SafeModeStore: writable(false),
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        settingsOpen: writable(true),
        alertStore: writable({ type: 'none', msg: '' }),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock('src/ts/alertBack', () => ({ closeDialogForBack: vi.fn() }))

//#endregion

import { language } from 'src/lang'
import { alertConfirm } from 'src/ts/alert'
import { dispatchBack, resetBackHandlersForTests } from 'src/ts/backHandlers'
import { setDatabase, type Database } from 'src/ts/storage/database.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { resetToastHostForTests, toastHost } from 'src/ts/toast/toastHost.svelte'
import HotkeySettings from './HotkeySettings.svelte'

const mounted: Array<ReturnType<typeof mount>> = []
const originalWidth = window.innerWidth

async function settle(): Promise<void> {
    for (let round = 0; round < 3; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

function freshProfile(overrides: Partial<Record<keyof Database, unknown>> = {}): Database {
    const profile = { pluginCustomStorage: {}, ...overrides } as Database
    setDatabase(profile)
    return profile
}

function show(props: { apple?: boolean } = {}): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(HotkeySettings, { target, props }))
    flushSync()
    return target
}

function chordButton(target: HTMLElement, action: string): HTMLButtonElement {
    const found = target.querySelector<HTMLButtonElement>(`[data-hotkey-action="${action}"]`)
    if (!found) throw new Error(`no chord button ${action}`)
    return found
}

function rowOf(target: HTMLElement, action: string): HTMLElement | null {
    return target.querySelector<HTMLElement>(`[data-hotkey-row="${action}"]`)
}

function press(el: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    el.dispatchEvent(ev)
    flushSync()
    return ev
}

function startRecording(target: HTMLElement, action: string): HTMLButtonElement {
    const button = chordButton(target, action)
    button.focus()
    button.click()
    flushSync()
    return button
}

function stored(action: string) {
    return DBState.db.hotkeys.find((row) => row.action === action)!
}

function setWidth(width: number): void {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })
}

beforeEach(() => {
    resetBackHandlersForTests()
    freshProfile()
})

afterEach(async () => {
    for (const app of mounted.splice(0)) {
        await unmount(app)
    }
    document.body.replaceChildren()
    resetToastHostForTests()
    setWidth(originalWidth)
    delete (window as { matchMedia?: unknown }).matchMedia
    vi.mocked(alertConfirm).mockClear()
})

describe('page title (#1611)', () => {
    test('the page opens with an h2 carrying the name of its menu entry', () => {
        const target = show()
        const heading = target.querySelector('h2')
        expect(heading?.textContent).toBe(language.hotkey)
        expect(target.querySelector('[data-part="settings-hotkey-page"]')?.firstElementChild).toBe(heading)
    })
})

describe('recording a chord (A1, A10)', () => {
    test('a valid chord is saved, undoable, stays away from global shortcuts and focus returns to the chord', async () => {
        const target = show()
        const documentSpy = vi.fn()
        document.addEventListener('keydown', documentSpy)
        const button = startRecording(target, 'home')
        expect(button.getAttribute('aria-pressed')).toBe('true')
        expect(target.querySelector('[data-hotkey-status]')!.textContent).toBe(language.settingsShellHkRecPrompt)

        const ev = press(button, 'y', { ctrlKey: true, altKey: true })
        document.removeEventListener('keydown', documentSpy)
        expect(documentSpy).not.toHaveBeenCalled()
        expect(ev.defaultPrevented).toBe(true)
        expect(stored('home')).toMatchObject({ key: 'y', ctrl: true, alt: true, shift: false })
        expect(toastHost.visible).toHaveLength(1)
        expect(toastHost.visible[0].text).toBe(language.settingsShellHkSet)
        expect(toastHost.visible[0].kind).toBe('undo')
        await settle()
        expect(document.activeElement).toBe(chordButton(target, 'home'))

        await toastHost.activate(toastHost.visible[0].id)
        expect(stored('home')).toMatchObject({ key: 'h', ctrl: true })
    })

    test('recording the row\'s own chord ends recording with no write and no toast', async () => {
        const target = show()
        const button = startRecording(target, 'home')
        press(button, 'h', { ctrlKey: true })
        expect(toastHost.visible).toHaveLength(0)
        expect(button.getAttribute('aria-pressed')).toBe('false')
    })
})

describe('the status line after recording ends (A10)', () => {
    test('recording the row\'s own chord clears the Press a key text and writes nothing', () => {
        const target = show()
        const status = target.querySelector('[data-hotkey-status]')!
        const button = startRecording(target, 'home')
        expect(status.textContent).toBe(language.settingsShellHkRecPrompt)
        press(button, 'h', { ctrlKey: true })
        expect(status.textContent).toBe('')
        expect(toastHost.visible).toHaveLength(0)
        expect(stored('home')).toMatchObject({ key: 'h', ctrl: true })
    })

    test('Back, blur and a toggle click clear the Press a key text too', () => {
        const target = show()
        const status = target.querySelector('[data-hotkey-status]')!
        startRecording(target, 'home')
        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(status.textContent).toBe('')

        const button = startRecording(target, 'home')
        expect(status.textContent).toBe(language.settingsShellHkRecPrompt)
        button.blur()
        flushSync()
        expect(status.textContent).toBe('')

        startRecording(target, 'home')
        chordButton(target, 'home').click()
        flushSync()
        expect(status.textContent).toBe('')
    })
})

describe('refusals and leaving (A2, A10)', () => {
    test('Tab leaves unprevented, Escape cancels without reaching the document, bare R is refused and recording goes on', async () => {
        const target = show()
        const documentSpy = vi.fn()
        let button = startRecording(target, 'home')
        press(button, 'r')
        expect(target.querySelector('[data-part="settings-hotkey-recording"]')!.textContent).toBe(language.settingsShellHkBare)
        expect(button.getAttribute('aria-pressed')).toBe('true')

        const tab = press(button, 'Tab')
        expect(tab.defaultPrevented).toBe(false)
        expect(button.getAttribute('aria-pressed')).toBe('false')

        button = startRecording(target, 'home')
        document.addEventListener('keydown', documentSpy)
        const esc = press(button, 'Escape')
        document.removeEventListener('keydown', documentSpy)
        expect(esc.defaultPrevented).toBe(true)
        expect(documentSpy).not.toHaveBeenCalled()
        expect(button.getAttribute('aria-pressed')).toBe('false')
        await settle()
        expect(document.activeElement).toBe(button)
    })

    test('blur ends recording and Back cancels it', async () => {
        const target = show()
        const button = startRecording(target, 'home')
        button.blur()
        flushSync()
        expect(button.getAttribute('aria-pressed')).toBe('false')

        startRecording(target, 'home')
        expect(chordButton(target, 'home').getAttribute('aria-pressed')).toBe('true')
        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(chordButton(target, 'home').getAttribute('aria-pressed')).toBe('false')
    })

    test('on Apple the caps use the command symbol and the Control key is refused', () => {
        const target = show({ apple: true })
        expect(chordButton(target, 'home').textContent).toContain('⌘')
        const button = startRecording(target, 'home')
        press(button, 's', { ctrlKey: true })
        expect(target.querySelector('[data-part="settings-hotkey-recording"]')!.textContent).toBe(language.settingsShellHkMacCtrl)
    })
})

describe('conflicts (A3)', () => {
    test('Swap gives each action the other\'s chord and posts the swapped toast', () => {
        const target = show()
        const button = startRecording(target, 'home')
        press(button, 'p', { ctrlKey: true })
        const block = target.querySelector('[data-part="settings-hotkey-conflict"]')!
        expect(block.textContent).toContain(language.settingsShellHkConflict(language.settingsShellHkActions.presets))
        expect(block.textContent).toContain(language.settingsShellHkSwapOutcome(language.settingsShellHkActions.presets, 'Ctrl+H'))
        target.querySelector<HTMLElement>('[data-hotkey-swap]')!.click()
        flushSync()
        expect(stored('home')).toMatchObject({ key: 'p', ctrl: true })
        expect(stored('presets')).toMatchObject({ key: 'h', ctrl: true })
        expect(toastHost.visible[0].text).toBe(language.settingsShellHkSwapped)
    })

    test('Cancel leaves both rows unchanged', () => {
        const target = show()
        const button = startRecording(target, 'home')
        press(button, 'p', { ctrlKey: true })
        target.querySelector<HTMLElement>('[data-hotkey-cancel]')!.click()
        flushSync()
        expect(stored('home')).toMatchObject({ key: 'h', ctrl: true })
        expect(stored('presets')).toMatchObject({ key: 'p', ctrl: true })
        expect(target.querySelector('[data-part="settings-hotkey-conflict"]')).toBeNull()
    })

    test('Ctrl+1 is the ordinary chord of preset slot 1: it conflicts as an action and swaps', () => {
        const target = show()
        const button = startRecording(target, 'home')
        press(button, '1', { ctrlKey: true })
        const block = target.querySelector('[data-part="settings-hotkey-conflict"]')!
        expect(block.textContent).toContain(language.settingsShellHkConflict(language.settingsShellHkPresetSlot(1)))
        expect(block.textContent).not.toContain(language.settingsShellHkFixed('Ctrl+1'))
        target.querySelector<HTMLElement>('[data-hotkey-swap]')!.click()
        flushSync()
        expect(stored('home')).toMatchObject({ key: '1', ctrl: true })
        expect(stored('presetSlot1')).toMatchObject({ key: 'h', ctrl: true })
    })
})

describe('preset slot rows (B9, B10, B11)', () => {
    function threePresets(): void {
        freshProfile({ botPresets: [{ name: 'Alpha' }, { name: 'Beta' }, { name: 'Gamma' }] })
    }

    function slotSelect(target: HTMLElement, n: number): HTMLSelectElement {
        const found = target.querySelector<HTMLSelectElement>(`[data-hotkey-slot-select="presetSlot${n}"]`)
        if (!found) throw new Error(`no slot select ${n}`)
        return found
    }

    function choose(select: HTMLSelectElement, value: string): void {
        select.value = value
        select.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
    }

    const slots = () => DBState.db.botPresets.map((preset) => preset.slot)

    test('B9 the nine slot rows are listed under their own group, labelled and holding the migrated presets', () => {
        threePresets()
        const target = show()
        expect(Array.from(target.querySelectorAll('h3')).map((h) => h.textContent)).toContain(language.settingsShellHkGroupSlots)
        for (let n = 1; n <= 9; n++) {
            expect(rowOf(target, `presetSlot${n}`)!.textContent).toContain(language.settingsShellHkPresetSlot(n))
        }
        expect(slotSelect(target, 1).value).toBe('0')
        expect(slotSelect(target, 3).value).toBe('2')
        expect(slotSelect(target, 4).value).toBe('')
        expect(Array.from(slotSelect(target, 4).options).map((option) => option.textContent)).toEqual([language.settingsShellHkSlotNone, 'Alpha', 'Beta', 'Gamma'])
    })

    test('B10 a free slot is assigned at once with an undo that restores the old slot', async () => {
        threePresets()
        const target = show()
        choose(slotSelect(target, 4), '2')
        expect(slots()).toEqual([1, 2, 4])
        expect(toastHost.visible[0].text).toBe(language.settingsShellHkSlotSet)
        expect(toastHost.visible[0].kind).toBe('undo')
        await toastHost.activate(toastHost.visible[0].id)
        expect(slots()).toEqual([1, 2, 3])
    })

    test('B10 a slot another preset holds asks first, writes nothing on Cancel, and swaps on confirm', () => {
        threePresets()
        const target = show()
        choose(slotSelect(target, 1), '1')
        const block = target.querySelector('[data-part="settings-hotkey-slot-conflict"]')!
        expect(block.textContent).toContain(language.settingsShellHkConflict('Alpha'))
        expect(block.textContent).toContain(language.settingsShellHkSwapOutcome('Alpha', language.settingsShellHkPresetSlot(2)))
        expect(slots()).toEqual([1, 2, 3])
        expect(slotSelect(target, 1).value).toBe('0')

        target.querySelector<HTMLElement>('[data-hotkey-slot-cancel]')!.click()
        flushSync()
        expect(slots()).toEqual([1, 2, 3])
        expect(target.querySelector('[data-part="settings-hotkey-slot-conflict"]')).toBeNull()

        choose(slotSelect(target, 1), '1')
        target.querySelector<HTMLElement>('[data-hotkey-slot-swap]')!.click()
        flushSync()
        expect(slots()).toEqual([2, 1, 3])
        expect(slotSelect(target, 1).value).toBe('1')
        expect(toastHost.visible[0].text).toBe(language.settingsShellHkSlotSet)
    })

    test('B10 a reorder while the swap confirm is open still gives the slot to the preset that was picked', () => {
        threePresets()
        const target = show()
        choose(slotSelect(target, 1), '1')
        const presets = DBState.db.botPresets
        const [beta, gamma] = [presets[1], presets[2]]
        presets[1] = gamma
        presets[2] = beta
        flushSync()
        target.querySelector<HTMLElement>('[data-hotkey-slot-swap]')!.click()
        flushSync()
        const slotByName = Object.fromEntries(DBState.db.botPresets.map((preset) => [preset.name, preset.slot]))
        expect(slotByName).toEqual({ Alpha: 2, Beta: 1, Gamma: 3 })
    })

    test('B10 a picked preset deleted while the swap confirm is open closes the confirm and writes nothing', () => {
        threePresets()
        const target = show()
        choose(slotSelect(target, 1), '1')
        DBState.db.botPresets.splice(1, 1)
        flushSync()
        target.querySelector<HTMLElement>('[data-hotkey-slot-swap]')!.click()
        flushSync()
        expect(slots()).toEqual([1, 3])
        expect(target.querySelector('[data-part="settings-hotkey-slot-conflict"]')).toBeNull()
    })

    test('B10 None clears the slot for its holder, and Undo brings it back', async () => {
        threePresets()
        const target = show()
        choose(slotSelect(target, 2), '')
        expect(slots()).toEqual([1, undefined, 3])
        await toastHost.activate(toastHost.visible[0].id)
        expect(slots()).toEqual([1, 2, 3])
    })

    test('B11 read-only: the slot rows name the assigned preset and carry no select', () => {
        threePresets()
        setWidth(412)
        const target = show()
        expect(target.querySelector('[data-hotkey-slot-select]')).toBeNull()
        expect(rowOf(target, 'presetSlot2')!.querySelector('[data-hotkey-slot-name]')!.textContent).toBe('Beta')
        expect(rowOf(target, 'presetSlot5')!.querySelector('[data-hotkey-slot-name]')!.textContent).toBe(language.settingsShellHkSlotNone)
        expect(rowOf(target, 'home')!.querySelector('[data-hotkey-slot-name]')).toBeNull()
    })
})

describe('unbound rows (A5)', () => {
    test('guard: an unbound row survives the real merge once and shows Not set', () => {
        freshProfile({ hotkeys: [{ key: '', action: 'home' }] })
        const target = show()
        expect(DBState.db.hotkeys.filter((row) => row.action === 'home')).toHaveLength(1)
        expect(stored('home').key).toBe('')
        expect(rowOf(target, 'home')!.textContent).toContain(language.settingsShellHkUnbound)
    })
})

describe('menu, resets, duplicates and notes (A6, A7, A9)', () => {
    test('Remove unbinds the row and posts the removed toast', () => {
        const target = show()
        target.querySelector<HTMLElement>('[data-hotkey-menu="home"]')!.click()
        flushSync()
        target.querySelector<HTMLElement>('[data-hotkey-menu-clear]')!.click()
        flushSync()
        expect(stored('home').key).toBe('')
        expect(toastHost.visible[0].text).toBe(language.settingsShellHkCleared)
    })

    test('Reset all confirms with the count, restores both rows and posts the done toast', async () => {
        const target = show()
        stored('home').key = 'j'
        stored('presets').key = 'k'
        flushSync()
        target.querySelector<HTMLElement>('[data-hotkey-reset-all]')!.click()
        await settle()
        expect(vi.mocked(alertConfirm).mock.calls[0][0]).toContain(language.settingsShellHkResetAllQ(2))
        expect(stored('home').key).toBe('h')
        expect(stored('presets').key).toBe('p')
        expect(toastHost.visible[0].text).toBe(language.settingsShellHkResetAllDone(2))
    })

    test('Reset all with nothing changed asks nothing and says so', async () => {
        const target = show()
        target.querySelector<HTMLElement>('[data-hotkey-reset-all]')!.click()
        await settle()
        expect(alertConfirm).not.toHaveBeenCalled()
        expect(toastHost.visible[0].text).toBe(language.settingsShellHkResetNone)
    })

    test('duplicates on load show the banner and warn both rows, with nothing fixed', () => {
        freshProfile({ hotkeys: [{ key: 'h', ctrl: true, action: 'presets' }] })
        const target = show()
        expect(target.querySelector('[data-hotkey-dup-banner]')!.textContent).toBe(language.settingsShellHkDupBanner(1))
        expect(rowOf(target, 'home')!.textContent).toContain(language.settingsShellHkAlso(language.settingsShellHkActions.presets))
        expect(rowOf(target, 'presets')!.textContent).toContain(language.settingsShellHkAlso(language.settingsShellHkActions.home))
        expect(stored('home')).toMatchObject({ key: 'h', ctrl: true })
        expect(stored('presets')).toMatchObject({ key: 'h', ctrl: true })
    })

    test('the duplicate warning is a part a pack cannot hide (MC-3249: a warning is restyled, never hidden)', () => {
        freshProfile({ hotkeys: [{ key: 'h', ctrl: true, action: 'presets' }] })
        const target = show()
        const part = target.querySelector('[data-hotkey-dup-banner]')!.getAttribute('data-part')!
        expect(part).toBe('settings-hotkey-dup-warning')
        const verdict = lintAreaPack('settings', `[data-part="${part}"]{display:none}`)
        expect(verdict.ok).toBe(false)
        expect(verdict.errors.length).toBeGreaterThan(0)
    })

    test('dead actions are hidden and the log row carries the browser note', () => {
        const target = show()
        expect(rowOf(target, 'toggleVoice')).toBeNull()
        expect(rowOf(target, 'webcam')).toBeNull()
        expect(rowOf(target, 'modelSelect')).toBeNull()
        expect(rowOf(target, 'toggleLog')!.textContent).toContain(language.settingsShellHkNoteBrowser)
    })
})

describe('phones (A8)', () => {
    test('at 412 px with no fine pointer the list is read-only until a Ctrl keydown', () => {
        setWidth(412)
        const target = show()
        expect(target.querySelector('[data-part="settings-hotkey-readonly-note"]')!.textContent).toBe(language.settingsShellHkPhone)
        expect(rowOf(target, 'home')!.textContent).toContain('H')
        expect(target.querySelector('[data-part="settings-hotkey-chord"]')).toBeNull()
        expect(target.querySelector('[data-hotkey-reset-all]')).toBeNull()
        expect(target.querySelector('[data-hotkey-menu]')).toBeNull()

        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }))
        flushSync()
        expect(target.querySelector('[data-part="settings-hotkey-chord"]')).not.toBeNull()
    })

    test('a narrow window with a fine pointer is editable', () => {
        setWidth(412)
        ;(window as { matchMedia?: unknown }).matchMedia = () => ({ matches: true })
        const target = show()
        expect(target.querySelector('[data-part="settings-hotkey-chord"]')).not.toBeNull()
    })
})
