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
    const from = plugins.indexOf(target)
    const to = from + step
    if (from === -1 || to < 0 || to >= plugins.length) {
        return 'unchanged'
    }
    const next = [...plugins]
    next[from] = plugins[to]
    next[to] = plugins[from]
    DBState.db.plugins = next
    return 'moved'
}
