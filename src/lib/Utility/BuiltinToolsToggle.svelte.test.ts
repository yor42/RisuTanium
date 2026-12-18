// @vitest-environment jsdom

/**
 * The Utility screen switch for the built-in chat tools: it shows this device's stored choice, writes it through the
 * prefs module only, and never touches the profile database. Each test names the defect it guards.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../ts/stores.svelte', () => ({ DBState: { db: { language: 'en', taskPresets: [{ id: 'p1' }] } }, selIdState: { selId: -1 } }))

import { language } from 'src/lang'
import { DBState } from 'src/ts/stores.svelte'
import { BUILTIN_TOOLS_KEY, builtinToolsEnabled, reloadBuiltinToolsPref, setBuiltinToolsEnabled } from 'src/ts/process/utility/builtinToolsPref.svelte'
import BuiltinToolsToggle from './BuiltinToolsToggle.svelte'

let instances: unknown[] = []

function render(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    instances.push(mount(BuiltinToolsToggle, { target }))
    flushSync()
    return target
}

const boxOf = (root: HTMLElement): HTMLInputElement => root.querySelector('input[type="checkbox"]') as HTMLInputElement

function flip(box: HTMLInputElement, to: boolean): void {
    box.checked = to
    box.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}

beforeEach(() => {
    localStorage.clear()
    reloadBuiltinToolsPref()
})

afterEach(async () => {
    for (const inst of instances.splice(0)) await unmount(inst as never).catch(() => {})
    document.body.innerHTML = ''
})

describe('BuiltinToolsToggle', () => {
    // Guards: a fresh device showing the switch off (an absent key means on), and a missing label, chip or help line.
    test('is on by default, named, explained and marked as this device only', () => {
        const root = render()
        expect(boxOf(root).checked).toBe(true)
        expect(boxOf(root).getAttribute('aria-label')).toBe(language.utility.builtinTools)
        expect(root.querySelector('[data-testid="builtin-tools-chip"]')!.textContent).toBe(language.chatShellOnThisDevice)
        expect(root.querySelector('[data-testid="builtin-tools-help"]')!.textContent).toBe(language.utility.builtinToolsHelp)
    })

    // Guards: the switch ignoring a stored "off" at mount.
    test('shows a stored off choice', () => {
        localStorage.setItem(BUILTIN_TOOLS_KEY, '0')
        reloadBuiltinToolsPref()
        expect(boxOf(render()).checked).toBe(false)
    })

    // Guards: the switch not calling the prefs module, or writing the profile: the device key is the only change.
    test('toggling writes the device key only and leaves the database unchanged', () => {
        const before = JSON.stringify(DBState.db)
        const root = render()

        flip(boxOf(root), false)
        expect(builtinToolsEnabled()).toBe(false)
        expect(localStorage.getItem(BUILTIN_TOOLS_KEY)).toBe('0')
        flip(boxOf(root), true)
        expect(builtinToolsEnabled()).toBe(true)
        expect(localStorage.getItem(BUILTIN_TOOLS_KEY)).toBeNull()

        expect(JSON.stringify(DBState.db)).toBe(before)
    })

    // Guards: the box going stale when the choice changes elsewhere.
    test('follows the stored choice when it changes elsewhere', () => {
        const root = render()
        setBuiltinToolsEnabled(false)
        flushSync()
        expect(boxOf(root).checked).toBe(false)
    })
})
