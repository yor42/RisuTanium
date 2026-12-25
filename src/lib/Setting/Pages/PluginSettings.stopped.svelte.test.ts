// @vitest-environment happy-dom

/**
 * The "stopped" line of the older Plugins page: shown while a plugin is switched on and stopped for this session with
 * the same script. The page is real; the plugin runtime, the alert functions and the stores are mocked.
 *
 * R = regression reproducer (the line does not exist on the base).
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { describe, test, expect, vi, afterEach } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { RisuPlugin } from 'src/ts/plugins/plugins.svelte'

//#region module mocks

vi.mock(import('src/ts/alert'), () => {
    const stub: Record<string, unknown> = { alertStore: writable({ type: 'none', msg: '' }) }
    return new Proxy(stub, {
        get: (t, k) => (k in t ? t[k as string] : k === 'then' ? undefined : vi.fn()),
        has: () => true,
    }) as unknown as typeof import('src/ts/alert')
})

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
        hotReloading: [] as string[],
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/plugins/plugins.svelte'), () => ({
    checkPluginUpdate: vi.fn(async () => undefined),
    createBlankPlugin: vi.fn(),
    importPlugin: vi.fn(),
    loadPlugins: vi.fn(),
    togglePluginEnabled: vi.fn(),
    updatePlugin: vi.fn(),
}) as unknown as typeof import('src/ts/plugins/plugins.svelte'))

vi.mock(import('src/ts/plugins/apiV3/developMode'), () => ({
    hotReloadPluginFiles: vi.fn(),
}) as unknown as typeof import('src/ts/plugins/apiV3/developMode'))

vi.mock('src/lib/UI/GUI/TextAreaInput.svelte', () => ({ default: () => {} }))

//#endregion

import { DBState } from 'src/ts/stores.svelte'
import { language } from 'src/lang'
import { markPluginStopped, resetStoppedPluginsForTest } from 'src/ts/plugins/pluginSessionStop'
import PluginSettings from './PluginSettings.svelte'

let mounted: { target: HTMLElement, app: Record<string, unknown> }[] = []

function render(over: Partial<RisuPlugin> = {}): HTMLElement {
    const entry = {
        name: 'p', displayName: 'p', script: 'code', version: '3.0', arguments: {}, realArg: {}, customLink: [], argMeta: {}, enabled: true, ...over,
    } as unknown as RisuPlugin
    DBState.db = { plugins: [entry], currentPluginProvider: '' } as unknown as Database
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ target, app: mount(PluginSettings, { target, props: {} }) as unknown as Record<string, unknown> })
    flushSync()
    return target
}

afterEach(async () => {
    for (const entry of mounted) {
        await unmount(entry.app as never)
        entry.target.remove()
    }
    mounted = []
    resetStoppedPluginsForTest()
})

const shows = (target: HTMLElement) => target.textContent?.includes(language.pluginsPage.stoppedRow) === true

describe('the stopped line of the older Plugins page', () => {
    test('R13: appears when the running plugin is stopped', () => {
        const target = render()
        expect(shows(target)).toBe(false)

        markPluginStopped('p', 'code')
        flushSync()

        expect(shows(target)).toBe(true)
    })

    test('R13: is not shown for a switched-off plugin or another script', () => {
        markPluginStopped('p', 'code')

        expect(shows(render({ enabled: false }))).toBe(false)
        expect(shows(render({ script: 'edited' }))).toBe(false)
    })
})
