// @vitest-environment jsdom

/**
 * The startup resume switch inside the real SettingsShellPage: on the Display view, with Hybrid visible and a default
 * assistant, exactly one switch renders, and no other view renders it. A guard for the page wiring.
 *
 * MOCKED: `stores.svelte` (a `$state` DBState and plain writable stores), `alertBack`, the desktop-transport probe and
 * the legacy Settings pages (empty stubs).
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../ts/storage/database.svelte'

vi.mock(import('../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    const menu = $state([] as unknown[])
    return {
        DBState: state,
        additionalSettingsMenu: menu,
        easyPanelStore: { open: false },
        SettingsMenuIndex: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
    } as unknown as typeof import('../../ts/stores.svelte')
})
vi.mock('../../ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('../../ts/alertBack', () => ({ closeDialogForBack: vi.fn() }))
vi.mock('../Setting/Pages/UserSettings.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/BotSettings.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/OtherBotSettings.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/DisplaySettings.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/PluginSettings.svelte', () => ({ default: () => {} }))
vi.mock('./PluginsShellPage.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/AdvancedSettings.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/LanguageSettings.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/AccessibilitySettings.svelte', () => ({ default: () => {} }))
vi.mock('./PersonasShellPage.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/PromptSettings.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/Module/ModuleSettings.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/HotkeySettings.svelte', () => ({ default: () => {} }))
vi.mock('../Others/PluginDefinedIcon.svelte', () => ({ default: () => {} }))

import { resetBackHandlersForTests } from '../../ts/backHandlers'
import { createAssistant, setDefaultAssistant } from '../../ts/process/utility/assistants/assistantStore'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../ts/storage/pageStorageMode'
import { DBState } from '../../ts/stores.svelte'
import SettingsShellPage from './SettingsShellPage.svelte'

const mounted: Array<ReturnType<typeof mount>> = []

function show(index: number): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(SettingsShellPage, { target, props: { index, phone: false, scrollMemory: new Map<number, number>() } }))
    flushSync()
    return target
}

const switches = (target: HTMLElement) => target.querySelectorAll('[data-part="settings-startup-resume"]')

beforeEach(() => {
    resetBackHandlersForTests()
    localStorage.clear()
    resetPageStorageModeForTests()
    setPageStorageMode({ kind: 'store2' })
    DBState.db = {
        visibleModes: ['rp', 'hybrid', 'utility'],
        hideUnusedModes: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix.', model: 'gpt4o', persona: 'Voice.' }],
    } as unknown as Database
    const made = createAssistant({ presetId: 'p1' })
    expect(made.ok).toBe(true)
    expect(setDefaultAssistant((made as { id: string }).id).ok).toBe(true)
    flushSync()
})

afterEach(() => {
    for (const component of mounted.splice(0)) unmount(component)
    document.body.replaceChildren()
    localStorage.clear()
    resetPageStorageModeForTests()
    resetBackHandlersForTests()
})

describe('startup resume switch placement', () => {
    test('the Display view renders exactly one switch', () => {
        expect(switches(show(3))).toHaveLength(1)
    })

    test('no other view renders it', () => {
        for (const index of [0, 1, 2, 4, 6]) {
            expect(switches(show(index))).toHaveLength(0)
        }
    })
})
