/**
 * The slow-plugin toast and its "Stop for this session" action, on the real toast host.
 *
 * Labels: R = regression reproducer (the action does not exist on the base), G = guard.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { language } from 'src/lang'
import { resetToastHostForTests, toastHost } from 'src/ts/toast/toastHost.svelte'
import { dismissSlowPluginNotice, pluginHealthNotifier, slowPluginWarning } from './pluginHealthNotice'
import { WARNING_COOLDOWN_MS } from './pluginWatchdog'

beforeEach(() => {
    resetToastHostForTests()
})

const slow = { state: 'slow' as const, rttMs: null }

describe('slow-plugin toast', () => {
    test('R6: the toast offers to stop the plugin, and pressing it stops it and says so', async () => {
        const stop = vi.fn(async () => {})
        pluginHealthNotifier('Demo', stop)(slow)

        const [toast] = toastHost.visible
        expect(toast.text).toBe(slowPluginWarning('Demo'))
        expect(toast.actionLabel).toBe(language.pluginsPage.slowStop)
        expect(stop).not.toHaveBeenCalled()

        await toastHost.activate(toast.id)

        expect(stop).toHaveBeenCalledTimes(1)
        expect(toastHost.visible.map((entry) => entry.text)).toEqual([language.pluginsPage.slowStopped.replace('{name}', 'Demo')])
    })

    test('R6: a stop that fails says it could not stop the plugin', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        pluginHealthNotifier('Demo', async () => { throw new Error('refused') })(slow)

        await toastHost.activate(toastHost.visible[0].id)

        expect(toastHost.visible.map((entry) => entry.text)).toEqual([language.pluginsPage.slowStopFailed])
    })

    test('R6: a later warning replaces the earlier one, and dismissing removes it', () => {
        let t = 0
        const notify = pluginHealthNotifier('Demo', async () => {}, () => t)
        notify(slow)
        t += WARNING_COOLDOWN_MS
        notify(slow)
        expect(toastHost.visible).toHaveLength(1)

        dismissSlowPluginNotice('Other')
        expect(toastHost.visible).toHaveLength(1)
        dismissSlowPluginNotice('Demo')
        expect(toastHost.visible).toHaveLength(0)
    })
})
