import { DBState } from '../stores.svelte'
import type { RisuPlugin } from './plugins.svelte'

// The plugin list order is the `db.plugins` array order. It is the stored order and the start order; it never decides the
// order hooks run in (hooks run in the order their registrations reach the app). A reorder moves the same entry objects: it
// never clones, drops or edits an entry, and it never reloads the plugins, so running plugins and a reply in progress are not
// interrupted. The new order applies at the next start.

/**
 * Moves `target` one place up (-1) or down (1). The entry is re-found by reference when this runs, so no index and no
 * neighbour position crosses a render: a list change between the render and the click moves the plugin the user aimed at, and
 * an entry that is gone or already at that end is 'unchanged'. The list is reassigned through the database proxy so the
 * plugins block is marked changed.
 */
export function movePlugin(target: RisuPlugin, step: -1 | 1): 'moved' | 'unchanged' {
    const plugins = DBState.db.plugins
    if (!Array.isArray(plugins)) {
        return 'unchanged'
    }
    return place(plugins, target, plugins.indexOf(target) + step)
}

/**
 * Moves `target` to the line before row `gap` (0 is above the first row, the list length is below the last), re-found by
 * reference like `movePlugin`. A gap directly above or below the entry, outside the list or not a whole number, and an
 * entry that is gone, are 'unchanged': nothing is written.
 */
export function movePluginTo(target: RisuPlugin, gap: number): 'moved' | 'unchanged' {
    const plugins = DBState.db.plugins
    if (!Array.isArray(plugins)) {
        return 'unchanged'
    }
    const from = plugins.indexOf(target)
    if (from === -1 || !Number.isInteger(gap) || gap < 0 || gap > plugins.length || gap === from || gap === from + 1) {
        return 'unchanged'
    }
    return place(plugins, target, gap > from ? gap - 1 : gap)
}

// The one write both moves share: the same entry objects in a new array, assigned through the database proxy so the
// plugins block is marked changed.
function place(plugins: RisuPlugin[], target: RisuPlugin, to: number): 'moved' | 'unchanged' {
    const from = plugins.indexOf(target)
    if (from === -1 || to < 0 || to >= plugins.length || to === from) {
        return 'unchanged'
    }
    const next = plugins.filter((entry) => entry !== target)
    next.splice(to, 0, target)
    DBState.db.plugins = next
    return 'moved'
}
