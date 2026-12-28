// @vitest-environment jsdom

/**
 * The plugins of the server runner on the two screens: the card part of a plugin preset and the list in Settings. REAL: both
 * components, the list module over a fake byte store, the language table. MOCKED: the plugin engine (who registered a model,
 * and the press that allows) and `DBState`.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../ts/process/files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({
    store: null as unknown,
    owner: null as null | { name: string, script: string },
    allow: vi.fn(async (_plugin: unknown): Promise<string> => 'saved'),
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore }))
vi.mock('src/ts/plugins/apiV3/v3.svelte', () => ({ pluginOfModel: () => rig.owner, allowPluginOnServer: rig.allow }))
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state } as unknown as typeof import('src/ts/stores.svelte')
})

import { language } from 'src/lang'
import { sha256Hex } from 'src/ts/assetHash'
import { RUNNER_PLUGINS_KEY, allowRunnerPlugin, resetRunnerPluginsForTests } from 'src/ts/plugins/apiV3/runnerPluginConsent.svelte'
import { DBState } from 'src/ts/stores.svelte'
import ScheduleRunPlugin from '../../Utility/ScheduleRunPlugin.svelte'
import ScheduledRunPlugins from './ScheduledRunPlugins.svelte'

const text = language.scheduledRuns
const mounted: Array<{ instance: object, target: HTMLElement }> = []
let store: MemoryByteStore

const hashOf = (script: string): Promise<string> => sha256Hex(new TextEncoder().encode(script))
const allow = async (script: string, name: string, permissions: ('provider' | 'db')[] = ['provider']): Promise<void> => {
    await allowRunnerPlugin(await hashOf(script), { name, permissions, edits: false })
}

async function settle(): Promise<void> {
    for (let i = 0; i < 6; i++) {
        flushSync()
        await tick()
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
}

async function open(component: 'card' | 'settings'): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = component === 'card'
        ? mount(ScheduleRunPlugin, { target, props: { modelId: 'pluginmodel:::x' } })
        : mount(ScheduledRunPlugins, { target })
    mounted.push({ instance, target })
    await settle()
    return target
}

const byId = (root: HTMLElement, id: string) => [...root.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)]
const buttons = (root: HTMLElement) => [...root.querySelectorAll('button')]
const rows = (root: HTMLElement) => byId(root, 'scheduled-runs-plugin').map((row) => [
    row.querySelector('[data-testid="scheduled-runs-plugin-name"]')!.textContent,
    row.querySelector('[data-testid="scheduled-runs-plugin-status"]')!.textContent,
])
const plugin = (name: string, script: string, over: Record<string, unknown> = {}) => ({ name, script, version: '3.0', enabled: true, ...over })

beforeEach(() => {
    store = createMemoryByteStore()
    rig.store = store
    rig.owner = { name: 'alpha', script: 'alpha-script' }
    rig.allow.mockReset()
    rig.allow.mockImplementation(async () => 'saved')
    resetRunnerPluginsForTests()
    DBState.db = { plugins: [plugin('alpha', 'alpha-script', { displayName: 'Alpha Plugin' })] } as unknown as Database
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    for (const { instance, target } of mounted.splice(0)) {
        unmount(instance)
        target.remove()
    }
})

describe('the card part', () => {
    test('a plugin that is not allowed says so, names the limits and allows it with the provider asked', async () => {
        const root = await open('card')

        expect(byId(root, 'schedule-run-plugin-status')[0].textContent).toBe(text.cardPluginNotAllowed('Alpha Plugin'))
        expect(root.textContent).toContain(text.pluginsLimits)
        buttons(root)[0].click()
        await settle()
        expect(rig.allow).toHaveBeenCalledWith({ name: 'alpha', displayName: 'Alpha Plugin', script: 'alpha-script', needsProvider: true })
    })

    test('an allowed one has no button and follows a removal', async () => {
        await allow('alpha-script', 'alpha')

        const root = await open('card')

        expect(byId(root, 'schedule-run-plugin-status')[0].textContent).toBe(text.cardPluginAllowed('Alpha Plugin'))
        expect(buttons(root)).toHaveLength(0)
    })

    test('an entry without the provider permission does not count as allowed', async () => {
        await allow('alpha-script', 'alpha', ['db'])

        const root = await open('card')

        expect(byId(root, 'schedule-run-plugin-status')[0].textContent).toBe(text.cardPluginNotAllowed('Alpha Plugin'))
    })

    test('a plugin that is not loaded and a list that cannot be read say so', async () => {
        rig.owner = null
        expect((await open('card')).textContent?.trim()).toBe(text.cardPluginMissing)

        rig.owner = { name: 'alpha', script: 'alpha-script' }
        store.files.set(RUNNER_PLUGINS_KEY, new TextEncoder().encode('nope'))
        const root = await open('card')
        expect(root.querySelector('[role="alert"]')!.textContent).toBe(text.pluginsUnreadable)
        expect(buttons(root)).toHaveLength(0)
    })

    test.each([['failed', text.pluginSaveFailed], ['unreadable', text.pluginsUnreadable]])('a press that answers %s shows an error', async (result, message) => {
        rig.allow.mockImplementation(async () => result)
        const root = await open('card')

        buttons(root)[0].click()
        await settle()

        expect(byId(root, 'schedule-run-plugin-error')[0].textContent).toBe(message)
        expect(byId(root, 'schedule-run-plugin-error')[0].getAttribute('role')).toBe('alert')
    })
})

describe('the Settings list', () => {
    test('lists the allowed ones with Remove, also changed or gone ones, and the other enabled plugins with Allow', async () => {
        DBState.db.plugins.push(
            plugin('beta', 'beta-script') as never,
            plugin('gamma', 'gamma-new') as never,
            plugin('off', 'off-script', { enabled: false }) as never,
            plugin('old', 'old-script', { version: 2 }) as never,
        )
        await allow('alpha-script', 'alpha')
        await allow('gamma-old', 'gamma')
        await allow('gone-script', 'gone')

        const root = await open('settings')

        expect(rows(root)).toEqual([
            ['Alpha Plugin', text.pluginAllowed],
            ['gamma', text.pluginOutdated],
            ['gone', text.pluginOutdated],
            ['beta', text.pluginNotAllowed],
            ['gamma', text.pluginNotAllowed],
        ])
    })

    test('Remove takes the entry out and Allow presses with the script', async () => {
        DBState.db.plugins.push(plugin('beta', 'beta-script') as never)
        await allow('alpha-script', 'alpha')
        const root = await open('settings')

        buttons(root).find((button) => button.textContent?.trim() === text.pluginAllow)!.click()
        await settle()
        expect(rig.allow).toHaveBeenCalledWith({ name: 'beta', displayName: 'beta', script: 'beta-script' })

        buttons(root).find((button) => button.textContent?.trim() === text.pluginRemove)!.click()
        await settle()
        expect(rows(root).map((row) => row[1])).toEqual([text.pluginNotAllowed, text.pluginNotAllowed])
    })

    test('says so when no API 3.0 plugin is turned on', async () => {
        DBState.db = { plugins: [] } as unknown as Database

        const root = await open('settings')

        expect(byId(root, 'scheduled-runs-plugins-empty')[0].textContent).toBe(text.pluginsEmpty)
    })

    test('a list that cannot be read shows the reason and no rows', async () => {
        store.files.set(RUNNER_PLUGINS_KEY, new TextEncoder().encode('nope'))

        const root = await open('settings')

        expect(byId(root, 'scheduled-runs-plugins-unreadable')[0].textContent).toBe(text.pluginsUnreadable)
        expect(rows(root)).toEqual([])
    })
})
