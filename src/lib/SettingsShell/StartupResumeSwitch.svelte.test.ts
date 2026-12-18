// @vitest-environment jsdom

/**
 * T12 and A7 (iv): the startup resume switch with the real component, the real assistant store and the real mode rules.
 * It shows only where the resume can act (Hybrid visible on this page and a default assistant), follows each of those
 * after mount, toggles the device preference in localStorage, survives a remount and never writes `DBState`.
 *
 * MOCKED: `stores.svelte` (a `$state` DBState stand-in) and the desktop-transport probe.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../ts/storage/database.svelte'

const h = vi.hoisted(() => ({ desktop: true }))

vi.mock(import('../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state } as unknown as typeof import('../../ts/stores.svelte')
})
vi.mock('../../ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => h.desktop,
}))

import { language } from '../../lang'
import { clearDefaultAssistant, createAssistant, setDefaultAssistant } from '../../ts/process/utility/assistants/assistantStore'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../ts/storage/pageStorageMode'
import { DBState } from '../../ts/stores.svelte'
import { readStartupResume, STARTUP_RESUME_KEY } from '../Utility/startupResumePref'
import StartupResumeSwitch from './StartupResumeSwitch.svelte'

const mounted: Array<ReturnType<typeof mount>> = []

function setDb(extra: Record<string, unknown> = {}): void {
    DBState.db = { taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix.', model: 'gpt4o', persona: 'Voice.' }], ...extra } as unknown as Database
}

function makeDefault(): void {
    const made = createAssistant({ presetId: 'p1' })
    expect(made.ok).toBe(true)
    expect(setDefaultAssistant((made as { id: string }).id).ok).toBe(true)
    flushSync()
}

function show(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(StartupResumeSwitch, { target }))
    flushSync()
    return target
}

const toggle = (target: HTMLElement) => target.querySelector<HTMLButtonElement>('[data-part="settings-startup-resume-switch"]')
const section = (target: HTMLElement) => target.querySelector<HTMLElement>('[data-part="settings-startup-resume"]')

beforeEach(() => {
    h.desktop = true
    localStorage.clear()
    resetPageStorageModeForTests()
    setPageStorageMode({ kind: 'store2' })
    setDb()
})

afterEach(() => {
    for (const component of mounted.splice(0)) unmount(component)
    document.body.replaceChildren()
    localStorage.clear()
    resetPageStorageModeForTests()
})

describe('visibility', () => {
    test('no default assistant: nothing renders', () => {
        expect(section(show())).toBeNull()
    })

    test('a default assistant on a Hybrid-visible page: the switch, its label, help and device chip render', () => {
        makeDefault()
        const target = show()
        expect(toggle(target)).not.toBeNull()
        expect(target.textContent).toContain(language.settingsShellStartupResume)
        expect(target.textContent).toContain(language.settingsShellStartupResumeHelp)
        expect(target.querySelector('[data-part="settings-device-chip"]')?.textContent).toBe(language.chatShellOnThisDevice)
    })

    test('it appears when a default is set after mount and disappears when the default is cleared', () => {
        const target = show()
        expect(section(target)).toBeNull()
        makeDefault()
        expect(section(target)).not.toBeNull()
        clearDefaultAssistant()
        flushSync()
        expect(section(target)).toBeNull()
    })

    test('it follows the page storage mode (a read-only page hides it) and the visible modes (Hybrid hidden)', () => {
        makeDefault()
        const target = show()
        expect(section(target)).not.toBeNull()
        setPageStorageMode({ kind: 'read-only', reason: 'too-new', source: 'tree' } as never)
        flushSync()
        expect(section(target)).toBeNull()
        setPageStorageMode({ kind: 'store2' })
        flushSync()
        expect(section(target)).not.toBeNull()
        ;(DBState.db as unknown as Database).hideUnusedModes = true
        ;(DBState.db as unknown as Database).visibleModes = ['rp']
        flushSync()
        expect(section(target)).toBeNull()
    })

    test('a page with no Utility transport hides it', () => {
        h.desktop = false
        makeDefault()
        expect(section(show())).toBeNull()
    })
})

describe('the device preference', () => {
    test('a click writes on and a second click removes it; aria-checked follows', () => {
        makeDefault()
        const target = show()
        expect(toggle(target)!.getAttribute('aria-checked')).toBe('false')

        toggle(target)!.click()
        flushSync()
        expect(localStorage.getItem(STARTUP_RESUME_KEY)).toBe('on')
        expect(toggle(target)!.getAttribute('aria-checked')).toBe('true')

        toggle(target)!.click()
        flushSync()
        expect(readStartupResume()).toBe(false)
        expect(toggle(target)!.getAttribute('aria-checked')).toBe('false')
    })

    test('a stored on shows on at mount and survives a remount', () => {
        makeDefault()
        localStorage.setItem(STARTUP_RESUME_KEY, 'on')
        expect(toggle(show())!.getAttribute('aria-checked')).toBe('true')
        for (const component of mounted.splice(0)) unmount(component)
        document.body.replaceChildren()
        expect(toggle(show())!.getAttribute('aria-checked')).toBe('true')
    })

    test('toggling never touches DBState', () => {
        makeDefault()
        const before = JSON.stringify(DBState.db)
        const target = show()
        toggle(target)!.click()
        flushSync()
        expect(JSON.stringify(DBState.db)).toBe(before)
    })
})
