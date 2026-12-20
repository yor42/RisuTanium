import type { PageStorageMode } from '../storage/pageStorageMode'
import type { AssetList } from '../storage/store2/format'
import { AssetRefCollector, collectCharacterAssets, collectConfigAssets, collectModuleAssets } from '../storage/store2/lists/assetList'
import { AssetKeySet } from '../storage/store2/sweep/assetKey'
import { isModuleStub } from '../storage/moduleStub'
import type { SizedAssetKey } from '../storage/tauriAssetBatch'

/**
 * Which `assets/` keys a full `.bin` export writes. On a store2 page the file carries only the keys the written data
 * references, derived from the content with the same collectors the store2 asset lists use (`lists/assetList.ts`) and
 * compared with `AssetKeySet`, so a name is classed exactly as the sweep classes it. Anything this seam cannot judge
 * (an unread stub, a module stub, a collector failure, a page that is not store2) selects every key, which is what the
 * export wrote before. Over-inclusion is the safe direction: a key left out of the file is lost from the file, never
 * from the device, because the export deletes nothing.
 *
 * A `.bin` carries no assistant record (the export leaves `utilityAssistants` out), so a key only an assistant names is
 * not selected; a key another collector names stays held. The select-all fallbacks still write every listed key.
 */

export type SelectAllReason = 'page-not-store2' | 'character-unread' | 'module-stub' | 'selection-error'

export type BinAssetSelection =
    | { mode: 'all', reason: SelectAllReason }
    /** `holds` is `AssetKeySet.holds`: a stored name this build cannot compare is held. `size` counts the distinct keys named. */
    | { mode: 'filter', holds: (key: string) => boolean, size: number }

/** The asset list of a stub slot (a character whose `coldstorage` is set), or `null` when it cannot be known. */
export type StubAssetList = (slot: object) => AssetList | null

/** The fields of the database the selection reads; the config collectors read the rest of it by name. */
export interface BinSelectionDb {
    characters?: unknown
    modules?: unknown
    characterOrder?: unknown
    loadouts?: unknown
}

export interface BinAssetSelectionInput {
    pageMode: PageStorageMode['kind']
    db: BinSelectionDb
    /** The module list the export writes (its snapshot); `null` falls back to `db.modules` when that is a list. */
    modules: readonly unknown[] | null
    stubList: StubAssetList
}

function everything(reason: SelectAllReason): BinAssetSelection {
    return { mode: 'all', reason }
}

export function selectBinAssets(input: BinAssetSelectionInput): BinAssetSelection {
    if (input.pageMode !== 'store2') {
        return everything('page-not-store2')
    }
    try {
        const collector = new AssetRefCollector()
        const stubs = new AssetKeySet()
        const characters = input.db.characters
        if (Array.isArray(characters)) {
            for (const slot of characters as unknown[]) {
                if (typeof slot !== 'object' || slot === null) {
                    continue
                }
                collectCharacterAssets(collector, slot)
                if ((slot as { coldstorage?: unknown }).coldstorage) {
                    const list = input.stubList(slot)
                    if (list === null) {
                        return everything('character-unread')
                    }
                    stubs.addList(list)
                }
            }
        }
        const modules: readonly unknown[] = input.modules ?? (Array.isArray(input.db.modules) ? input.db.modules as unknown[] : [])
        for (const module of modules) {
            if (typeof module !== 'object' || module === null) {
                continue
            }
            if (isModuleStub(module)) {
                return everything('module-stub')
            }
            collectModuleAssets(collector, module)
        }
        collectConfigAssets(collector, input.db, input.db.characterOrder, input.db.loadouts, 'without-assistants')
        stubs.addList(collector.toList())
        return { mode: 'filter', holds: (key) => stubs.holds(key), size: stubs.size }
    } catch {
        return everything('selection-error')
    }
}

export interface AssetListing {
    keys: string[]
    /** Index-aligned with `keys`, or null when the store listing was used. */
    sized: SizedAssetKey[] | null
}

/**
 * `listing` without the keys `holds` does not hold, in one step that keeps `keys` and `sized` index-aligned: the batch
 * reader of the export finds an asset by its index in the sized list.
 */
export function filterAssetListing(listing: AssetListing, holds: (key: string) => boolean): AssetListing {
    const keep = listing.keys.map((key) => holds(key))
    return {
        keys: listing.keys.filter((_, index) => keep[index]),
        sized: listing.sized === null ? null : listing.sized.filter((_, index) => keep[index]),
    }
}

/** What the encode-time top-up needs of the early selection. */
export interface AssetTopUp {
    early: BinAssetSelection
    /** The listing before the early filter (and before the oversize steps), without pack and library files. */
    fullListing: AssetListing
    /** Keys of this size or more are not carried; the export names them in its finished report instead. */
    limitBytes: number
}

export interface LateAssets {
    /** Listed keys the early selection dropped and the encoded data references; disjoint from the early listing. */
    lateKeys: string[]
    /** Late keys at or over `limitBytes`: neither written nor pushed, and reported as missing. */
    lateTooLarge: string[]
}

export const NO_LATE_ASSETS: LateAssets = { lateKeys: [], lateTooLarge: [] }

/**
 * The keys the encoded data references that the early filter dropped, from the selection `encoded` made over the very
 * tree that is encoded. Empty unless the early selection filtered: with an early `all` every key is already listed.
 */
export function lateAssetsOf(topUp: AssetTopUp, encoded: BinAssetSelection): LateAssets {
    const { early, fullListing, limitBytes } = topUp
    if (early.mode !== 'filter') {
        return NO_LATE_ASSETS
    }
    const sizes = new Map<string, number>((fullListing.sized ?? []).map((item) => [item.key, item.size]))
    const lateKeys: string[] = []
    const lateTooLarge: string[] = []
    for (const key of fullListing.keys) {
        if (early.holds(key) || (encoded.mode === 'filter' && !encoded.holds(key))) {
            continue
        }
        const size = sizes.get(key)
        if (size !== undefined && size >= limitBytes) {
            lateTooLarge.push(key)
        } else {
            lateKeys.push(key)
        }
    }
    return { lateKeys, lateTooLarge }
}
