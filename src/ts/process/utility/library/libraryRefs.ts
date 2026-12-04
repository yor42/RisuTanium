// The reserved name of a skill library entry's file in the asset store, and the walk that names every asset the library
// keeps. A leaf: it imports nothing, so the keep-list collectors, the `.bin` export and import and the native import plan
// can all share it.

/** A library file's basename in the asset store: `sk-` + sha256 hex + one lower-case extension. */
export const LIBRARY_ASSET_NAME = /^sk-[0-9a-f]{64}\.[a-z0-9]{1,16}$/

/** The key form of one library entry: its zip archive. */
export const LIBRARY_ASSET_KEY = /^assets\/sk-[0-9a-f]{64}\.risuskill$/

/**
 * True when the basename of `nameOrKey` (after the last `/` or `\`), lower-cased, matches `LIBRARY_ASSET_NAME`. Case is
 * folded because a desktop file system that ignores case would let a differently spelled name replace a library file.
 */
export function isLibraryAssetName(nameOrKey: string): boolean {
    const cut = Math.max(nameOrKey.lastIndexOf('/'), nameOrKey.lastIndexOf('\\'))
    return LIBRARY_ASSET_NAME.test(nameOrKey.slice(cut + 1).toLowerCase())
}

/**
 * Adds every string that starts with `assets/` found anywhere in `utilityLibrary`, whatever the record's version or shape
 * (a record this build cannot read still keeps its file, and so does a container that is not an array). Iterative, so no
 * depth limit applies; a node already seen is not walked again, so a cyclic value ends. A value that is not an object or
 * an array adds nothing and never throws.
 */
export function collectLibraryAssetRefs(utilityLibrary: unknown, add: (name: string) => void): void {
    if (typeof utilityLibrary !== 'object' || utilityLibrary === null) {
        return
    }
    const visited = new Set<object>()
    const pending: object[] = [utilityLibrary]
    while (pending.length > 0) {
        const node = pending.pop() as object
        if (visited.has(node)) {
            continue
        }
        visited.add(node)
        const children: unknown[] = Array.isArray(node) ? node : Object.values(node)
        for (const child of children) {
            if (typeof child === 'string') {
                if (child.startsWith('assets/')) {
                    add(child)
                }
            } else if (typeof child === 'object' && child !== null) {
                pending.push(child)
            }
        }
    }
}
