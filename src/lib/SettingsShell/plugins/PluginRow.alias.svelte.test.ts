// @vitest-environment happy-dom

/**
 * The title of one plugin row: the alias when one is stored, else the plugin's own display name, else its name, with the
 * real name on a second line whenever the title differs from it. A stored value this version cannot read means no aliases.
 *
 * MOCKED: the plugin runtime, the alert functions, `stores.svelte` (a real `$state` database) and the toast host.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../ts/storage/database.svelte'
import type { RisuPlugin } from '../../../ts/plugins/plugins.svelte'

const mocks = vi.hoisted(() => ({
    input: vi.fn(async (_message: string, _datalist?: unknown, _value?: string, _options?: { cancel?: string }): Promise<string> => ''),
}))

vi.mock(import('../../../ts/alert'), () => ({
    alertConfirm: vi.fn(async () => true),
    alertSelect: vi.fn(async () => '2'),
    alertError: vi.fn(),
    alertNormal: vi.fn(),
    alertInput: mocks.input,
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
import PluginRow from './PluginRow.svelte'

function plugin(name: string, over: Partial<RisuPlugin> = {}): RisuPlugin {
    return { name, script: '', version: '3.0', arguments: {}, realArg: {}, customLink: [], argMeta: {}, enabled: true, ...over }
}

let mounted: { target: HTMLElement, app: Record<string, unknown> }[] = []

function render(entry: RisuPlugin, meta?: unknown): HTMLElement {
    DBState.db = { plugins: [entry], currentPluginProvider: '', risutaniumPluginMeta: meta } as unknown as Database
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
})

const title = (target: HTMLElement) => target.querySelector('[data-part="settings-plugin-name"]')!.textContent
const realName = (target: HTMLElement) => target.querySelector('[data-part="settings-plugin-real-name"]')?.textContent ?? null

describe('the title of a plugin row', () => {
    test('behaviour: a stored alias is the title and the real name is on the second line', () => {
        const target = render(plugin('real-name', { displayName: 'Own Display' }), { v: 1, aliases: [{ name: 'real-name', alias: 'Mine' }] })
        expect(title(target)).toBe('Mine')
        expect(realName(target)).toBe('real-name')
        expect(target.querySelector('[role="switch"]')!.getAttribute('aria-label')).toBe('Mine')
    })

    test('behaviour: clearing the alias returns the title to the plugin display name, then to its name', async () => {
        const entry = plugin('real-name', { displayName: 'Own Display' })
        const target = render(entry, { v: 1, aliases: [{ name: 'real-name', alias: 'Mine' }] })

        DBState.db.risutaniumPluginMeta = { v: 1, aliases: [] }
        flushSync()
        expect(title(target)).toBe('Own Display')
        expect(realName(target)).toBe('real-name')

        DBState.db.plugins[0].displayName = undefined
        flushSync()
        expect(title(target)).toBe('real-name')
        expect(realName(target)).toBeNull()
    })

    test('behaviour: an alias for another plugin does not title this row', () => {
        const target = render(plugin('p'), { v: 1, aliases: [{ name: 'other', alias: 'Mine' }] })
        expect(title(target)).toBe('p')
        expect(realName(target)).toBeNull()
    })

    test('behaviour: a value this version cannot read gives no aliases, and the stored value is not touched', () => {
        const stored = { v: 1, aliases: [{ name: 'p', alias: ' padded ' }] }
        const before = JSON.stringify(stored)
        const target = render(plugin('p', { displayName: 'Own' }), stored)
        expect(title(target)).toBe('Own')
        expect(JSON.stringify(DBState.db.risutaniumPluginMeta)).toBe(before)
    })

    test('behaviour: Rename is hidden when the plugin name is not a usable name', () => {
        const target = render(plugin('', { displayName: 'Nameless' }))
        expect(target.querySelector('[data-part="settings-plugin-rename"]')).toBeNull()
    })
})
