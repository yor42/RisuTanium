import type { Component } from 'svelte'

/**
 * Loads the first-run Welcome flow chunk, which is off the eager graph. The flow replaces the whole screen and there is
 * nothing to close back to, so a chunk that cannot load (offline, rotated after a deploy) only reports the error and
 * rethrows; the caller keeps a retry control on screen so a new user is never left on a blank page.
 */
export async function loadWelcomeFlow(load: () => Promise<{ default: Component }>): Promise<Component> {
    try {
        return (await load()).default
    } catch (error) {
        const { alertError } = await import('../../ts/alert')
        alertError(error instanceof Error ? error : String(error))
        throw error
    }
}
