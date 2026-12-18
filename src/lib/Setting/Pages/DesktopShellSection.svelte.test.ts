// @vitest-environment jsdom
/**
 * T-V5: the Window and tray section with the real component; only the native read and write are injected.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import type { DesktopShellPrefs } from 'src/ts/desktopShell/desktopShellNative'
import DesktopShellSection from './DesktopShellSection.svelte'

const mounted: Array<ReturnType<typeof mount>> = []

afterEach(() => {
    while (mounted.length > 0) {
        unmount(mounted.pop()!)
    }
    document.body.innerHTML = ''
})

async function settle(): Promise<void> {
    for (let round = 0; round < 4; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

async function show(read: () => Promise<DesktopShellPrefs>, write: (value: boolean) => Promise<DesktopShellPrefs> = async () => { throw new Error('unused') }): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(DesktopShellSection, { target, props: { read, write } }))
    await settle()
    return target
}

const toggleOf = (target: HTMLElement) => target.querySelector<HTMLInputElement>('[data-desktop-shell-toggle]')!

describe('the Window and tray section', () => {
    test('shows the stored choice and no note while the tray is on or the choice is off', async () => {
        const off = await show(async () => ({ closeToTray: false, trayPresent: false }))
        expect(toggleOf(off).checked).toBe(false)
        expect(off.querySelector('[data-desktop-shell-unavailable]')).toBeNull()
        const on = await show(async () => ({ closeToTray: true, trayPresent: true }))
        expect(toggleOf(on).checked).toBe(true)
        expect(on.querySelector('[data-desktop-shell-unavailable]')).toBeNull()
    })

    test('the choice is on but no tray could be built: the note says so', async () => {
        const target = await show(async () => ({ closeToTray: true, trayPresent: false }))
        expect(target.querySelector('[data-desktop-shell-unavailable]')!.textContent).toBe(language.desktopShellTrayUnavailable)
    })

    test('toggling writes the new value and follows the answer, including a tray that could not be built', async () => {
        const write = vi.fn(async (value: boolean) => ({ closeToTray: value, trayPresent: false }))
        const target = await show(async () => ({ closeToTray: false, trayPresent: false }), write)
        const toggle = toggleOf(target)
        toggle.checked = true
        toggle.dispatchEvent(new Event('change', { bubbles: true }))
        await settle()
        expect(write).toHaveBeenCalledWith(true)
        expect(toggleOf(target).checked).toBe(true)
        expect(target.querySelector('[data-desktop-shell-unavailable]')).not.toBeNull()
    })

    test('a refused change shows the failure and puts the box back', async () => {
        const failures = vi.spyOn(console, 'error').mockImplementation(() => {})
        const target = await show(async () => ({ closeToTray: false, trayPresent: false }), async () => { throw new Error('disk') })
        const toggle = toggleOf(target)
        toggle.checked = true
        toggle.dispatchEvent(new Event('change', { bubbles: true }))
        await settle()
        expect(toggleOf(target).checked).toBe(false)
        expect(target.querySelector('[data-desktop-shell-failed]')!.textContent).toBe(language.desktopShellFailed)
        failures.mockRestore()
    })

    test('renders nothing when the native side does not answer', async () => {
        const failures = vi.spyOn(console, 'error').mockImplementation(() => {})
        const target = await show(async () => { throw new Error('unavailable') })
        expect(target.querySelector('[data-part="settings-desktop-shell"]')).toBeNull()
        failures.mockRestore()
    })
})
