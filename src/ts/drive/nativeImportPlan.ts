/**
 * The routing of a `.bin` import's entries, in file order: which entry is an inlay part, left out for size, skipped,
 * dropped as a theme pack's or skill library's file, or an asset, and for an asset the key it lands under, whether the held store may be
 * compared against it, and its fold group. The module is pure: the held judge and the note for the startup sweep arrive
 * as injected functions. The JS import loop calls it, and so will the native copy's plan, so both routes decide the
 * same way for the same names.
 */
import { isPackAssetName } from '../themePack/packRefs'
import { isLibraryAssetName } from '../process/utility/library/libraryRefs'
import { getColdStorageBackupKey } from '../process/coldstorageData'
import { foldAssetKey } from './assetBatchPipeline'
import type { HeldAssetJudge } from './binAssetHeld'
import { parseInlayEntryName } from './inlayBackupCodec'

/** What the entry's name makes of it before any asset rule applies. */
export type EntryClass =
    | { kind: 'inlay', hash: string, index: number }
    | { kind: 'tooLarge' }
    /** The database and the cold-storage entries: read from the file on demand, never stored by this pass. */
    | { kind: 'skip' }
    /** A theme pack's file: never installed by a backup, not reported as skipped. */
    | { kind: 'pack' }
    /** A skill library entry's file: never installed by a backup, not reported as skipped. */
    | { kind: 'library' }
    | { kind: 'asset' }

export interface PlannedAsset {
    /** The store key, `assets/` plus the entry's name. */
    key: string
    /** Whether the exact key was listed and no earlier entry of its fold was seen (`observe`). */
    observed: boolean
    /** `observed` and the listed length equals the entry's length: the only entries whose bytes are compared with the store's. */
    compare: boolean
    /** A dense id in plan order, shared by every key of one fold (`foldAssetKey`); 0 when groups are off. */
    group: number
}

export type PlannedEntry = Exclude<EntryClass, { kind: 'asset' }> | ({ kind: 'asset' } & PlannedAsset)

export interface NativeImportPlannerDeps {
    /** `null` when the page has no judge: every `compare` is false and nothing is skipped as held. */
    judge: Pick<HeldAssetJudge, 'observe' | 'listedSize'> | null
    /** Called with every asset key, before it is observed, so the startup sweep keeps it. */
    noteWritten: (key: string) => void
    /** Assign fold groups. The JS import loop leaves this off: it never reads `group`. */
    withGroups?: boolean
}

export interface NativeImportPlanner {
    /** The class of an entry from its name. Pure; `tooLarge` is the page's own size decision for this entry. */
    classify(name: string, tooLarge: boolean): EntryClass
    /** Notes, observes and groups an asset entry. Call once per asset entry, in file order. */
    planAsset(name: string, dataLength: number): PlannedAsset
    /** `classify`, then `planAsset` for an asset. */
    route(name: string, dataLength: number, tooLarge: boolean): PlannedEntry
}

export function createNativeImportPlanner(deps: NativeImportPlannerDeps): NativeImportPlanner {
    const groups = new Map<string, number>()

    function groupOf(key: string): number {
        if (deps.withGroups !== true) {
            return 0
        }
        const fold = foldAssetKey(key)
        let group = groups.get(fold)
        if (group === undefined) {
            group = groups.size
            groups.set(fold, group)
        }
        return group
    }

    function classify(name: string, tooLarge: boolean): EntryClass {
        // An inlay part is routed ahead of the size rule and of every asset path, whatever its size.
        const inlayPart = parseInlayEntryName(name)
        if (inlayPart !== null) {
            return { kind: 'inlay', hash: inlayPart.hash, index: inlayPart.index }
        }
        if (tooLarge) {
            return { kind: 'tooLarge' }
        }
        if (name === 'database.risudat' || getColdStorageBackupKey(name)) {
            return { kind: 'skip' }
        }
        if (isPackAssetName(name)) {
            return { kind: 'pack' }
        }
        if (isLibraryAssetName(name)) {
            return { kind: 'library' }
        }
        return { kind: 'asset' }
    }

    function planAsset(name: string, dataLength: number): PlannedAsset {
        const key = 'assets/' + name
        deps.noteWritten(key)
        // Every asset entry is observed in file order before any test, so a later entry of a fold is never judged
        // against what an earlier one left in the store.
        const judge = deps.judge
        const observed = judge !== null && judge.observe(key)
        const compare = judge !== null && observed && judge.listedSize(key) === dataLength
        return { key, observed, compare, group: groupOf(key) }
    }

    return {
        classify,
        planAsset,
        route(name, dataLength, tooLarge) {
            const cls = classify(name, tooLarge)
            return cls.kind === 'asset' ? { kind: 'asset', ...planAsset(name, dataLength) } : cls
        },
    }
}
