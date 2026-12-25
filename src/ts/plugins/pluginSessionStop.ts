import { SvelteMap } from 'svelte/reactivity'
import type { RisuPlugin } from './plugins.svelte'

/**
 * Plugins stopped until the app restarts, held in memory only: plugin name to the script that was running. A plugin
 * with a new script is a different one and is not stopped.
 */
const stopped = new SvelteMap<string, string>()

type PluginIdentity = Pick<RisuPlugin, 'name' | 'script'>

export function markPluginStopped(name: string, script: string): void {
    stopped.set(name, script)
}

export function isPluginStopped(plugin: PluginIdentity): boolean {
    return stopped.get(plugin.name) === plugin.script
}

/** Drops every mark whose plugin is not in the list with the same script, so switching it off and on starts it again. */
export function keepStoppedOnly(plugins: readonly PluginIdentity[]): void {
    for (const [name, script] of [...stopped]) {
        if (!plugins.some((plugin) => plugin.name === name && plugin.script === script)) {
            stopped.delete(name)
        }
    }
}

export function resetStoppedPluginsForTest(): void {
    stopped.clear()
}
