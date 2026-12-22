/**
 * Heads of the sync folder (#410 S3, DESIGN 2.3): which snapshot roots are tips, and whether a push may publish on top of
 * the base. History is decided by the ids a root names, never by clocks.
 *
 * Rule (a): `Named` is the union over the ok roots of `lineage U supersedes`, as sets of ids (roots that are absent now
 * included). A tip is an ok root that is not in `Named`. A damaged root is never a tip and a newer root is never read.
 *
 * Roots this PC's own failed verify left behind (`verifyFailed`) are ignored before anything else: they never count as a
 * tip and never as an existing root, whether they read as ok or damaged (N1). Every use (the two publish preconditions,
 * recovery and the case classification) takes its roots from `ignoredRoots`.
 */

export interface TipRoot {
    snapId: string
    status: 'ok' | 'damaged' | 'newer'
    /** Of an ok root only. */
    lineage: readonly string[]
    /** Of an ok root only. */
    supersedes: readonly string[]
}

export interface RootSplit<T extends { snapId: string }> {
    /** The roots left after this PC's own verify-failed roots are removed. */
    kept: T[]
    ignored: T[]
}

/** Splits `roots` by this PC's `verifyFailed` snapIds, matched by the root's name. */
export function ignoredRoots<T extends { snapId: string }>(roots: readonly T[], verifyFailed: readonly string[]): RootSplit<T> {
    const failed = new Set(verifyFailed)
    const split: RootSplit<T> = { kept: [], ignored: [] }
    for (const root of roots) {
        (failed.has(root.snapId) ? split.ignored : split.kept).push(root)
    }
    return split
}

/** Rule (a) over exactly the roots given: the ok roots no ok root names. */
export function tipsOf(roots: readonly TipRoot[]): TipRoot[] {
    const named = new Set<string>()
    for (const root of roots) {
        if (root.status !== 'ok') {
            continue
        }
        for (const id of root.lineage) {
            named.add(id)
        }
        for (const id of root.supersedes) {
            named.add(id)
        }
    }
    return roots.filter(root => root.status === 'ok' && !named.has(root.snapId))
}

export type PublishCheck =
    | { readonly ok: true }
    | { readonly ok: false, readonly reason: 'not-fast-forward' }

/**
 * Precondition 2 of a push. (a) With no base: no ok, damaged or newer root exists other than this PC's own verify-failed
 * roots. (b) With a base: the tips of the ok roots, own verify-failed roots removed first, are exactly the base.
 */
export function publishCheck(base: string | null, roots: readonly TipRoot[], verifyFailed: readonly string[]): PublishCheck {
    const { kept } = ignoredRoots(roots, verifyFailed)
    if (base === null) {
        return kept.length === 0 ? { ok: true } : { ok: false, reason: 'not-fast-forward' }
    }
    const tips = tipsOf(kept)
    return tips.length === 1 && tips[0].snapId === base ? { ok: true } : { ok: false, reason: 'not-fast-forward' }
}
