/**
 * The development override that opens the Node schedule commands and Utility on a Node store2 page, for soak runs of the
 * runner supervisor. This module imports nothing. It is loaded only by the dynamic import inside the branch that tests
 * `VITE_RISU_NODE_SCHEDULE_OVERRIDE === '1'`, and application source must never import it statically: a build without the
 * variable then holds no chunk, no sourcemap entry and no key of it. The key is defined here and nowhere else in the
 * application source, and `util/checkReleaseDist.mjs` fails a scanned build that holds it.
 */

/** The localStorage key whose value `'1'` turns the override on. */
const NODE_DEV_KEY = 'risu-dev-node-schedules'

/** True only when the key holds exactly `'1'`. A missing or throwing localStorage reads as off. It never writes the key. */
export function nodeDevOverrideOn(): boolean {
    try {
        return typeof localStorage !== 'undefined' && localStorage.getItem(NODE_DEV_KEY) === '1'
    } catch {
        return false
    }
}
