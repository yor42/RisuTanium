// @vitest-environment happy-dom

/**
 * The "stopped" line of one plugin row: shown while the plugin is switched on and stopped for this session with the
 * same script.
 *
 * MOCKED: the plugin runtime, the alert functions, `stores.svelte` (a real `$state` database) and the toast host.
 *
 * R = regression reproducer (the line does not exist on the base).
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { language } from '../../../lang'
import type { Database } from '../../../ts/storage/database.svelte'
import type { RisuPlugin } from '../../../ts/plugins/plugins.svelte'

vi.mock(import('../../../ts/alert'), () => ({
    alertConfirm: vi.fn(async () => true),
    alertSelect: vi.fn(async () => '2'),
    alertError: vi.fn(),
    alertNormal: vi.fn(),
    alertInput: vi.fn(async () => ''),
    alertStore: writable({ type: 'none', msg: '' }),
}) as unknown as typeof import('../../../ts/alert'))

vi.mock(import('../../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
        hotReloading: [] as string[],
    } as unknown as typeof import('../../../ts/stores.svelte')
})

vi.mock(import('../../../ts/plugins/plugins.svelte'), () => ({
    importPlugin: vi.fn(),
    loadPlugins: vi.fn(async () => { }),
    togglePluginEnabled: vi.fn(async () => { }),
    updatePlugin: vi.fn(async () => true),
}) as unknown as typeof import('../../../ts/plugins/plugins.svelte'))

vi.mock(import('../../../ts/toast/toastHost.svelte'), () => ({
    postUndoToast: vi.fn(),
    postToast: vi.fn(),
}) as unknown as typeof import('../../../ts/toast/toastHost.svelte'))

import { DBState } from '../../../ts/stores.svelte'
import { markPluginStopped, resetStoppedPluginsForTest } from '../../../ts/plugins/pluginSessionStop'
import PluginRow from './PluginRow.svelte'

let mounted: { target: HTMLElement, app: Record<string, unknown> }[] = []

function render(over: Partial<RisuPlugin> = {}): HTMLElement {
    const entry: RisuPlugin = { name: 'p', script: 'code', version: '3.0', arguments: {}, realArg: {}, customLink: [], argMeta: {}, enabled: true, ...over }
    DBState.db = { plugins: [entry], currentPluginProvider: '' } as unknown as Database
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ target, app: mount(PluginRow, { target, props: { plugin: DBState.db.plugins[0], updateVersion: null } }) as unknown as Record<string, unknown> })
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

const line = (target: HTMLElement) => target.querySelector('[data-part="settings-plugin-stopped"]')?.textContent ?? null

describe('the stopped line of a plugin row', () => {
    test('R7: appears when the running plugin is stopped', () => {
        const target = render()
        expect(line(target)).toBeNull()

        markPluginStopped('p', 'code')
        flushSync()

        expect(line(target)).toBe(language.pluginsPage.stoppedRow)
    })

    test('R7: is not shown for a switched-off plugin', () => {
        markPluginStopped('p', 'code')
        expect(line(render({ enabled: false }))).toBeNull()
    })

    test('R7: is not shown for a plugin with another script', () => {
        markPluginStopped('p', 'code')
        expect(line(render({ script: 'edited' }))).toBeNull()
    })
})
