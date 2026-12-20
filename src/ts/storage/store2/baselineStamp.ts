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

/** What this page's boot named, kept apart from the live lineage: an intake blob's stamp is judged against the stamp the boot opened. */
let bootStamp: BaselineStamp = { known: false }

/** Records the baseline the boot opened: a manifest named by a commit key is known, any other seed is {known:false}. */
export function recordBootBaseline(base: { stamp: string | null } | 'unknown'): void {
    bootStamp = base === 'unknown' ? { known: false } : { known: true, stamp: base.stamp }
}

/** The stamp of the baseline the boot opened. {known:false} until openStored records one (a read-only legacy page never does; a stop inside openStored may already have recorded one, and the scheduled-run boot starts only after a completed boot). */
export function bootBaselineStamp(): BaselineStamp {
    return bootStamp
}

/** Forgets the boot's stamp between tests. */
export function resetBootBaselineForTests(): void {
    bootStamp = { known: false }
}