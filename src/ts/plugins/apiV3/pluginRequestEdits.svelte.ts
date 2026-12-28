import { isRunnerPage } from 'src/ts/process/utility/schedules/runnerPage'
import { createPluginScriptList } from './pluginScriptList.svelte'
import { runnerPluginEdits } from './runnerPluginConsent.svelte'

// Which plugins may read and change the guarded requests: Hybrid, workspace and assistant requests, scheduled replies
// included. A changed script loses it. Only the checkbox in the plugin list writes it. The server runner answers from the
// plugins allowed on the server instead.

export const PLUGIN_REQUEST_EDITS_KEY = 'risutanium.pluginRequestEdits'

const list = createPluginScriptList(PLUGIN_REQUEST_EDITS_KEY)
const listeners = new Set<() => void>()

/** Whether the plugin with this script hash may edit guarded requests; an interceptor without a hash never may. Reactive. */
export function mayEditGuardedRequests(scriptHash: string | undefined): boolean {
    if (scriptHash === undefined) {
        return false
    }
    return isRunnerPage() ? runnerPluginEdits(scriptHash) : list.has(scriptHash)
}

export function setMayEditGuardedRequests(scriptHash: string, allowed: boolean): void {
    list.set(scriptHash, allowed)
    interceptorsChanged()
}

export const reloadPluginRequestEdits = (): void => list.reload()

/** Tells the listeners that other interceptors run now: the choice changed, or a plugin registered or removed one. */
export function interceptorsChanged(): void {
    for (const listener of [...listeners]) {
        try {
            listener()
        } catch (error) {
            console.error(error)
        }
    }
}

/** Calls `listener` after every such change; returns its removal. A reply prepared ahead of time depends on it. */
export function onInterceptorsChanged(listener: () => void): () => void {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
}
