import { untrack } from 'svelte'
import { DBState } from 'src/ts/stores.svelte'
import { normalizeLastHomeMode, type HomeMode } from 'src/ts/storage/homeModes'

/**
 * The mode Home was asked to show, unclamped: `resolveHomeMode` decides what is actually shown.
 * Module state outlives a shell, so every Home creation calls `beginHomeMode` to read it afresh.
 */
export const homeMode: { selected: HomeMode | undefined } = $state({ selected: undefined })

/**
 * Reads the remembered mode once, untracked, and writes nothing: an absent, unknown or
 * non-string stored value leaves the stored field exactly as it was.
 */
export function beginHomeMode(): void {
    homeMode.selected = untrack(() => normalizeLastHomeMode(DBState.db.lastHomeMode))
}

/** A user-initiated switch: the only writer of the stored field, and only when the value changes. */
export function switchHomeMode(mode: HomeMode): void {
    homeMode.selected = mode
    if (DBState.db.lastHomeMode !== mode) {
        DBState.db.lastHomeMode = mode
    }
}
