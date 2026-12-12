/**
 * Name resolution for chat images whose `src` is a bare asset name. The lowercase copy, the exact map and the fuzzy
 * results are built once per asset set and reused by every row; the result of a lookup is the same as scanning the
 * tuples afresh, because a set is reused only while its names and paths are unchanged.
 */

export type AssetTuple = readonly [string, string, ...string[]]

interface NormalizedAsset {
    name: string
    path: string
}

export interface AssetNameIndex {
    readonly normalized: readonly NormalizedAsset[]
    readonly exact: ReadonlyMap<string, string>
    /** The best fuzzy match per looked-up name, kept with its distance so a changed tolerance needs no new scan. */
    readonly fuzzy: Map<string, { distance: number, path: string }>
}

export type AssetResolution =
    | { kind: 'exact', path: string }
    | { kind: 'fuzzy', path: string }
    | { kind: 'none' }

const NO_DISTANCE = 1000

export function buildAssetNameIndex(assets: readonly AssetTuple[]): AssetNameIndex {
    const normalized = assets.map((asset) => ({
        name: asset[0].toLocaleLowerCase(),
        path: asset[1],
    }))
    return {
        normalized,
        exact: new Map(normalized.map((asset) => [asset.name, asset.path])),
        fuzzy: new Map(),
    }
}

/**
 * The resolution of an already lowercased `src`. `distance` is the Levenshtein function; the first asset with the
 * smallest distance wins among the names that start with the part before the last dot.
 */
export function resolveAssetName(
    index: AssetNameIndex,
    name: string,
    maxDifference: number,
    distance: (a: string, b: string) => number,
): AssetResolution {
    const exact = index.exact.get(name)
    if (exact) {
        return { kind: 'exact', path: exact }
    }
    if (name.length < 3) {
        return { kind: 'none' }
    }
    let best = index.fuzzy.get(name)
    if (!best) {
        const prefixLoc = name.lastIndexOf('.')
        const prefix = prefixLoc > 0 ? name.substring(0, prefixLoc) : ''
        best = { distance: NO_DISTANCE, path: '' }
        for (const asset of index.normalized) {
            if (!asset.name.startsWith(prefix)) {
                continue
            }
            const d = distance(name, asset.name)
            if (d < best.distance) {
                best = { distance: d, path: asset.path }
            }
        }
        index.fuzzy.set(name, best)
    }
    if (best.distance > maxDifference || !best.path) {
        return { kind: 'none' }
    }
    return { kind: 'fuzzy', path: best.path }
}

/**
 * A holder that returns the same index while the module asset array is the same object (or equal) and the character's
 * tuples still carry the same names and paths. The comparison reads strings only, so an in-place rename is seen.
 */
export function createAssetNameIndexCache() {
    let moduleAssets: readonly AssetTuple[] | undefined
    let moduleLength = -1
    let own: { name: string, path: string }[] = []
    let current: AssetNameIndex | undefined

    const sameOwn = (extra: readonly AssetTuple[]) => {
        if (own.length !== extra.length) {
            return false
        }
        for (let i = 0; i < extra.length; i++) {
            if (own[i].name !== extra[i][0] || own[i].path !== extra[i][1]) {
                return false
            }
        }
        return true
    }

    return (modules: readonly AssetTuple[], extra: readonly AssetTuple[]): AssetNameIndex => {
        // A shared module array is never mutated by its owner, so identity and length are enough for it.
        if (current && modules === moduleAssets && modules.length === moduleLength && sameOwn(extra)) {
            return current
        }
        const all = modules.concat(extra)
        // A rebuilt array with the same tuples (an unmemoized module list) still reuses the index.
        if (current && sameEntries(current, all)) {
            moduleAssets = modules
            moduleLength = modules.length
            own = extra.map((asset) => ({ name: asset[0], path: asset[1] }))
            return current
        }
        current = buildAssetNameIndex(all)
        moduleAssets = modules
        moduleLength = modules.length
        own = extra.map((asset) => ({ name: asset[0], path: asset[1] }))
        return current
    }
}

function sameEntries(index: AssetNameIndex, assets: readonly AssetTuple[]): boolean {
    if (index.normalized.length !== assets.length) {
        return false
    }
    for (let i = 0; i < assets.length; i++) {
        const entry = index.normalized[i]
        if (entry.path !== assets[i][1] || entry.name !== assets[i][0].toLocaleLowerCase()) {
            return false
        }
    }
    return true
}

/** The index every chat row shares, so the first row builds it and the rest reuse it. */
export const assetNameIndexFor = createAssetNameIndexCache()
