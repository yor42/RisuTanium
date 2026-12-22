// @vitest-environment jsdom
/**
 * The menu push: labels come from the language table, the modes from Home's own offered set, and a change of either
 * pushes again. The native call is injected.
 */
import { flushSync } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { changeLanguage, language, loadLocale } from 'src/lang'
import type { TrayMenuSpec } from './desktopShellNative'

vi.mock(import('src/ts/stores.svelte'), async () => {
    const state = $state({ db: { visibleModes: ['rp', 'hybrid', 'utility'], hideUnusedModes: false } })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})

import { DBState } from 'src/ts/stores.svelte'
import { startTrayMenuSync, trayMenuSpec } from './trayMenu.svelte'

const stops: Array<() => void> = []

afterEach(() => {
    while (stops.length > 0) {
        stops.pop()?.()
    }
})

describe('trayMenuSpec', () => {
    test('carries the localized labels and one entry per mode', () => {
        const spec = trayMenuSpec(['rp', 'utility'])
        expect(spec).toEqual({
            open: language.desktopShellTrayOpen,
            settings: language.settings,
            home: language.home,
            quit: language.desktopShellTrayQuit,
            modes: [
                { id: 'rp', label: language.settingsShellModesNameRp },
                { id: 'utility', label: language.settingsShellModesNameUtility },
            ],
            quickChat: null,
        })
    })

    test('offers Quick chat only while Home offers Hybrid', () => {
        expect(trayMenuSpec(['rp', 'hybrid']).quickChat).toBe(language.quickChatCompactLabel)
        expect(trayMenuSpec(['hybrid']).quickChat).toBe(language.quickChatCompactLabel)
        expect(trayMenuSpec(['rp', 'utility']).quickChat).toBeNull()
        expect(trayMenuSpec([]).quickChat).toBeNull()
    })
})

describe('startTrayMenuSync', () => {
    test('pushes at start and again when the offered modes change', async () => {
        const pushed: TrayMenuSpec[] = []
        stops.push(startTrayMenuSync(async (spec) => { pushed.push(spec) }))
        flushSync()
        expect(pushed.length).toBe(1)
        const first = pushed[0].modes.map((mode) => mode.id)
        expect(first).toContain('rp')
        ;(DBState.db as { hideUnusedModes: boolean, visibleModes: string[] }).hideUnusedModes = true
        ;(DBState.db as { visibleModes: string[] }).visibleModes = ['rp']
        flushSync()
        expect(pushed.length).toBe(2)
        expect(pushed[1].modes.map((mode) => mode.id)).toEqual(['rp'])
    })

    test('a change of language pushes again with the new table', async () => {
        expect(await loadLocale('de')).toBe(true)
        const pushed: TrayMenuSpec[] = []
        changeLanguage('en')
        stops.push(startTrayMenuSync(async (spec) => { pushed.push(spec) }))
        flushSync()
        const before = pushed.length
        changeLanguage('de')
        flushSync()
        expect(pushed.length).toBe(before + 1)
        expect(pushed.at(-1)!.quit).toBe(language.desktopShellTrayQuit)
        expect(pushed.at(-1)!.quit).not.toBe(pushed[0].quit)
        changeLanguage('en')
    })

    test('a failed push is reported and does not stop later pushes', async () => {
        const failures = vi.spyOn(console, 'error').mockImplementation(() => {})
        let calls = 0
        stops.push(startTrayMenuSync(async () => {
            calls++
            throw new Error('no bridge')
        }))
        flushSync()
        await Promise.resolve()
        await Promise.resolve()
        expect(calls).toBe(1)
        expect(failures).toHaveBeenCalled()
        failures.mockRestore()
    })
})
