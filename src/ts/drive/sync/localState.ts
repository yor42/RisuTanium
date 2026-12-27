import { buildBuckets, bucketOids, type BucketItem } from './buckets'
import { stateDigest, stateText } from './stateDigest'
import { unreadableSideOid } from './syncSides'

/**
 * The local state values of the sync folder (#410 S3, DESIGN 0.4). Two digests use the same form:
 *
 *  - `localState`: what this PC holds now, items at the oids this run built for them. Equal to `base.state`, the PC is as it
 *    last agreed with the folder; unequal, it may still differ only in what opening does (`onlyOpened`).
 *  - `baseState`: the value recorded before a push's effect and adopted as `base.state` after it: the digest of the
 *    entries the root carries, plus each permanently omitted item at the local oid this push built for it.
 *
 * Permanent items are a hash-named asset whose bytes disagree with its name (taken at its name-derived oid, never the
 * oid of its bytes), an item over the size limit, and an unreadable side, which counts at the sentinel whether the root
 * carried the parent's entry for it or left it out. Items the root carried from the parent (an unreadable side apart) and
 * items omitted as `changed` are not added back: they keep `localState != base.state`, so the new value goes up at the
 * next Sync. Without the permanent items a corrupted asset or an unreadable side would make every run push again.
 */

export interface CarriedState {
    manifestOid: Uint8Array
    /** The asset entries the root carries (a carried parent entry at the parent's oid). */
    assets: readonly BucketItem[]
    inlays: readonly BucketItem[]
    /** The side entries the root carries, id to oid (the parent's oid for a carried one). */
    sides: ReadonlyMap<string, Uint8Array>
}

export interface PermanentOmissions {
    /** Left out for good, at the local oid this push built: a hash-named asset at its name-derived oid. */
    assets: readonly BucketItem[]
    inlays: readonly BucketItem[]
    /** Synced sides whose store could not be read, carried or omitted alike. */
    unreadableSides: readonly string[]
    /** Sides left out for size, at the oid this push built for them. */
    sides?: ReadonlyMap<string, Uint8Array>
}

function digestOf(kId: Uint8Array, state: CarriedState, extra: PermanentOmissions | null): Uint8Array {
    const assets = new Map<string, BucketItem>()
    const inlays = new Map<string, BucketItem>()
    for (const item of state.assets) {
        assets.set(item.key, item)
    }
    for (const item of state.inlays) {
        inlays.set(item.key, item)
    }
    const sides = new Map(state.sides)
    if (extra !== null) {
        for (const item of extra.assets) {
            assets.set(item.key, item)
        }
        for (const item of extra.inlays) {
            inlays.set(item.key, item)
        }
        for (const [id, oid] of extra.sides ?? []) {
            sides.set(id, oid)
        }
        for (const id of extra.unreadableSides) {
            sides.set(id, unreadableSideOid())
        }
    }
    return stateDigest(kId, {
        manifestOid: state.manifestOid,
        assetBuckets: bucketOids(buildBuckets(kId, 'assets', [...assets.values()])),
        inlayBuckets: bucketOids(buildBuckets(kId, 'inlays', [...inlays.values()])),
        sides,
    })
}

/** The digest text of the state this PC holds, over every item at its local oid. */
export function localState(kId: Uint8Array, held: CarriedState): string {
    return stateText(digestOf(kId, held, null))
}

/** The `pending.baseState` text of a push: the carried entries plus the permanent omissions. */
export function baseState(kId: Uint8Array, carried: CarriedState, permanent: PermanentOmissions): string {
    return stateText(digestOf(kId, carried, permanent))
}
