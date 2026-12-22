import { untrack } from 'svelte'
import type { loreBook } from '../storage/database.svelte'
// A runes module cannot import `svelte/internal/client`; the symbol is re-exported by `svelteStatePatch.ts`, the one
// module that does.
import { STATE_REF } from '../storage/svelteStatePatch'

/**
 * One scan's read of a lorebook list: a frozen plain copy equal to `safeStructuredClone(list)`, never the live list.
 * A list the scan holds stays valid after the scan's own awaits, because a copy is never written afterwards.
 */
export type LoreView = (list: loreBook[]) => loreBook[]

/** A holder that no scan has used in this many scans is evicted, so memory follows the recently scanned lorebooks. */
export const KEEP_SCANS = 4

interface Holder {
    /** The cached copy. Reading it re-validates it against the lorebook's write versions. */
    read: () => loreBook[]
    /** Set by the holder root's teardown: a destroyed root no longer re-validates, so the holder is replaced. */
    dead: boolean
    lastUsed: number
    destroy: () => void
}

const holders = new Map<object, Holder>()
let generation = 0

/** Test seam: how many lorebook copies are held. Not for application code. */
export function loreViewHolderCount(): number {
    return holders.size
}

/**
 * The state proxy test: the patched runtime's proxy answers `STATE_REF` with itself. A plain value, a null-prototype
 * value, a frozen value and an object inheriting from a proxy answer something else. The read registers no dependency
 * and creates no state source. `value` must be an object.
 */
function isStateProxy(value: object): boolean {
    return Reflect.get(value, STATE_REF) === value
}

/** Freezes plain arrays and plain objects, recursively. Any other object is neither frozen nor traversed. */
function deepFreeze<T>(value: T): T {
    if (typeof value !== 'object' || value === null) {
        return value
    }
    const proto = Object.getPrototypeOf(value)
    if (proto === Array.prototype && Array.isArray(value)) {
        for (const item of value) {
            deepFreeze(item)
        }
    }
    else if (proto === Object.prototype) {
        for (const item of Object.values(value)) {
            deepFreeze(item)
        }
    }
    else {
        return value
    }
    return Object.freeze(value)
}

function copyOf(list: loreBook[]): loreBook[] {
    return deepFreeze(safeStructuredClone(list))
}

/** The view of a scan that bypasses the cache: a plain copy through the proxies, made in the caller's own context. */
const uncachedView: LoreView = (list) => {
    const value: unknown = list
    if (typeof value !== 'object' || value === null) {
        return list
    }
    return copyOf(list)
}

function holderOf(list: loreBook[]): Holder {
    const existing = holders.get(list)
    if (existing && !existing.dead) {
        return existing
    }
    const created: Holder = { read: () => list, dead: false, lastUsed: generation, destroy: () => {} }
    untrack(() => {
        // The root is parented to the active effect, which a passing per-scan check shows is live. It outlives that
        // effect (a root child is detached on teardown, never destroyed with it), so only `sweep` ends it.
        created.destroy = $effect.root(() => {
            const copy = $derived(copyOf(list))
            created.read = () => copy
            return () => {
                created.dead = true
            }
        })
    })
    holders.set(list, created)
    return created
}

const view: LoreView = (list) => {
    const value: unknown = list
    if (typeof value !== 'object' || value === null) {
        return list
    }
    if (!isStateProxy(value as object)) {
        return copyOf(list)
    }
    const holder = holderOf(list)
    holder.lastUsed = generation
    return untrack(holder.read)
}

function sweep(): void {
    for (const [list, holder] of holders) {
        if (holder.dead || generation - holder.lastUsed >= KEEP_SCANS) {
            holders.delete(list)
            holder.destroy()
        }
    }
}

/**
 * Runs `build` with a `view` that serves each lorebook list as a frozen plain copy, cached per lorebook while the
 * lorebook is unchanged. A view result is a copy: the caller may read it after any await, and must replace an entry
 * rather than write into it.
 *
 * `build` must be synchronous: the per-scan check below holds only for the synchronous turn that runs it. Start scans
 * from event handlers or async code, never synchronously from component initialisation, effect bodies or
 * `$effect.root` bodies.
 *
 * An untracked read of a cached copy re-validates it against its dependencies. That is sound only in a context that
 * answers a read after a write from the new value, and not inside a batch that is replaying another batch's values.
 * The per-scan check detects a context that answers from the old value (an inert or destroyed parent). An effect
 * teardown is not such a context on svelte 5.58 and later: a teardown scan is cached like any other, it ages and sweeps
 * holders, and it returns the lists as the teardown itself reads them, which for a teardown caused by a lorebook write
 * is the same content an uncached copy made there returns. When the check fails, or when the caller
 * is tracking, the whole scan copies every list uncached, in the caller's context, as a scan without a cache would:
 * it reads, creates and ages no cached copy, so a tracking caller registers the same dependencies as an uncached scan.
 * A scan started untracked during a multi-batch asynchronous flush (an explicit `untrack`, a component script, a block
 * branch or an `$effect.root` body) is not detected.
 */
export function withLoreViews<R>(build: (view: LoreView) => R): R {
    // The first read executes the fresh derived and must see 0; the read after the write must see 1. An inert
    // parent or a destroyed parent answers the second read from the old value (a teardown no longer does on svelte
    // 5.58 and later). The order of the steps is the test.
    const cacheable = !$effect.tracking() && untrack(() => {
        let t = $state(0)
        const a = $derived(t)
        // svelte-ignore state_referenced_locally
        const first = a
        t = 1
        // svelte-ignore state_referenced_locally
        return first === 0 && a === 1
    })
    if (!cacheable) {
        return build(uncachedView)
    }
    generation++
    try {
        return build(view)
    }
    finally {
        sweep()
    }
}
