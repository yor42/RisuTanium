// @vitest-environment jsdom
/**
 * T-V5: the Window and tray section with the real component; only the native read and write are injected.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import type { DesktopShellPrefs, LoginLaunchState } from 'src/ts/desktopShell/desktopShellNative'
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

const noLogin = async (): Promise<LoginLaunchState> => ({ supported: false, enabled: false })

async function show(
    read: () => Promise<DesktopShellPrefs>,
    write: (value: boolean) => Promise<DesktopShellPrefs> = async () => { throw new Error('unused') },
    readLogin: () => Promise<LoginLaunchState> = noLogin,
    writeLogin: (enabled: boolean) => Promise<LoginLaunchState> = async () => { throw new Error('unused') },
): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(DesktopShellSection, { target, props: { read, write, readLogin, writeLogin } }))
    await settle()
    return target
}

const toggleOf = (target: HTMLElement) => target.querySelector<HTMLInputElement>('[data-desktop-shell-toggle]')!
const loginOf = (target: HTMLElement) => target.querySelector<HTMLInputElement>('[data-desktop-login-toggle]')
const prefsOff = async (): Promise<DesktopShellPrefs> => ({ closeToTray: false, trayPresent: true })

function flip(box: HTMLInputElement, checked: boolean): void {
    box.checked = checked
    box.dispatchEvent(new Event('change', { bubbles: true }))
}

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

describe('the launch-at-login row (T-V7)', () => {
    test('an unsupported system shows no box', async () => {
        const target = await show(prefsOff, undefined, async () => ({ supported: false, enabled: false }))
        expect(loginOf(target)).toBeNull()
        expect(toggleOf(target)).not.toBeNull()
    })

    test('the box reflects what the read says', async () => {
        const on = await show(prefsOff, undefined, async () => ({ supported: true, enabled: true }))
        expect(loginOf(on)!.checked).toBe(true)
        const off = await show(prefsOff, undefined, async () => ({ supported: true, enabled: false }))
        expect(loginOf(off)!.checked).toBe(false)
    })

    test('toggling writes and shows the read-back value', async () => {
        const writeLogin = vi.fn(async (enabled: boolean) => ({ supported: true, enabled }))
        const target = await show(prefsOff, undefined, async () => ({ supported: true, enabled: false }), writeLogin)
        flip(loginOf(target)!, true)
        await settle()
        expect(writeLogin).toHaveBeenCalledWith(true)
        expect(loginOf(target)!.checked).toBe(true)
        expect(target.querySelector('[data-desktop-login-failed]')).toBeNull()
    })

    test('a rejected write shows the failure, re-reads and restores the box', async () => {
        const failures = vi.spyOn(console, 'error').mockImplementation(() => {})
        const readLogin = vi.fn(async () => ({ supported: true, enabled: false }))
        const target = await show(prefsOff, undefined, readLogin, async () => { throw new Error('registry') })
        expect(readLogin).toHaveBeenCalledTimes(1)
        flip(loginOf(target)!, true)
        await settle()
        expect(readLogin).toHaveBeenCalledTimes(2)
        expect(loginOf(target)!.checked).toBe(false)
        expect(target.querySelector('[data-desktop-login-failed]')!.textContent).toBe(language.desktopShellFailed)
        failures.mockRestore()
    })

    test('a rejected write followed by a failed re-read keeps the last known value', async () => {
        const failures = vi.spyOn(console, 'error').mockImplementation(() => {})
        let reads = 0
        const readLogin = async (): Promise<LoginLaunchState> => {
            reads += 1
            if (reads > 1) throw new Error('gone')
            return { supported: true, enabled: false }
        }
        const target = await show(prefsOff, undefined, readLogin, async () => { throw new Error('registry') })
        flip(loginOf(target)!, true)
        await settle()
        expect(loginOf(target)!.checked).toBe(false)
        expect(target.querySelector('[data-desktop-login-failed]')).not.toBeNull()
        failures.mockRestore()
    })

    test('a read-back that differs from the request shows the failure with the box at the read-back', async () => {
        const target = await show(prefsOff, undefined, async () => ({ supported: true, enabled: false }), async () => ({ supported: true, enabled: false }))
        flip(loginOf(target)!, true)
        await settle()
        expect(loginOf(target)!.checked).toBe(false)
        expect(target.querySelector('[data-desktop-login-failed]')!.textContent).toBe(language.desktopShellFailed)
    })

    test('a failed read hides the login row and leaves the close-to-tray row', async () => {
        const failures = vi.spyOn(console, 'error').mockImplementation(() => {})
        const target = await show(prefsOff, undefined, async () => { throw new Error('unavailable') })
        expect(loginOf(target)).toBeNull()
        expect(toggleOf(target)).not.toBeNull()
        expect(failures).toHaveBeenCalled()
        failures.mockRestore()
    })
})
