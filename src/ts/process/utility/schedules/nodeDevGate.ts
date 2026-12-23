/**
 * The holder of the development override's answer, for readers that cannot await an import. This module imports nothing, so
 * every reader and `main.ts` may import it statically. The override module itself is reached only through the dynamic import
 * below, inside the branch that tests the build variable; a build without the variable folds the branch away and holds no
 * trace of that module.
 *
 * `main.ts` starts the load before the first request. The async readers await `loadNodeDevGate()`. The synchronous readers
 * (`nodeCommandsOpen`, `utilityAvailable`) may read before the load settles only in a build that has the variable set; they
 * then read "off" for that moment, which only delays a development-only feature.
 */

let on = false
let loading: Promise<void> | null = null

/** Whether the override is on. `false` until `loadNodeDevGate()` has settled with the override on. */
export function nodeDevGateOn(): boolean {
    return on
}

/** Loads the override once. Resolves immediately, and never loads anything, in a build without the variable. */
export function loadNodeDevGate(): Promise<void> {
    if (import.meta.env.VITE_RISU_NODE_SCHEDULE_OVERRIDE === '1') {
        loading ??= import('./nodeDevOverride').then((module) => {
            on = module.nodeDevOverrideOn()
        }, () => {
            on = false
        })
        return loading
    }
    return Promise.resolve()
}

/** Test seam: forgets the loaded answer so the next `loadNodeDevGate()` reads again. */
export function resetNodeDevGateForTests(): void {
    on = false
    loading = null
}
