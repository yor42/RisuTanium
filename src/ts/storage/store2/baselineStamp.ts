import { getActiveStore2Save } from './saveActive'

/**
 * The replacement stamp of the store2 baseline this page holds: only an import, a restore or an install stamp a commit key, so
 * the stamp stays the same through this browser's own saves and changes when another writer replaces the tree.
 * `{known:false}` is the fail-closed answer: no save context, a context with no lineage (only a Node page carries one) or a
 * baseline the boot could not name. `stamp:null` is a known baseline that no replacing write has stamped.
 */
export type BaselineStamp = { known: false } | { known: true, stamp: string | null }

/** The page's current baseline stamp. Synchronous and read-only. */
export function currentBaselineStamp(): BaselineStamp {
    const base = getActiveStore2Save()?.lineage?.base
    if (base === undefined || base === 'unknown') {
        return { known: false }
    }
    return { known: true, stamp: base.stamp }
}
