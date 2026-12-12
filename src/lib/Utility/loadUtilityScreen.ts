import type { Component } from 'svelte'
import { utilityOpen } from './utilityGate'

/**
 * Loads the Utility screen chunk, which is off the eager graph. A chunk that cannot load (offline, rotated after a deploy)
 * closes the screen and reports the error, so Home stays usable instead of a blank surface.
 */
export async function loadUtilityScreen(load: () => Promise<{ default: Component }>): Promise<Component> {
    try {
        return (await load()).default
    } catch (error) {
        utilityOpen.set(false)
        const { alertError } = await import('../../ts/alert')
        alertError(error instanceof Error ? error : String(error))
        throw error
    }
}
