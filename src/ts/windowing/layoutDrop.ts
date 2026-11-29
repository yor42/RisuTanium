import type { Layout } from '../../lib/SideBars/railLayout'

/**
 * Drop geometry of one windowed segment, computed from a layout and never from mounted rows, so a drop
 * position is the same whichever rows the window currently mounts. Slot heights in a layout include the
 * row gap; a row's rendered middle is therefore `offsets[i] + (heights[i] - gap) / 2`. Coordinates are
 * segment-local (0 is the top of the segment's first row).
 */

function middleOf(layout: Layout, index: number, gap: number): number {
    return layout.offsets[index] + (layout.heights[index] - gap) / 2
}

/** The number of rows whose middle lies strictly above `localY`. Middles grow with the index. */
function rowsAbove(layout: Layout, localY: number, gap: number): number {
    let lo = 0
    let hi = layout.items.length
    while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (middleOf(layout, mid, gap) < localY) {
            lo = mid + 1
        } else {
            hi = mid
        }
    }
    return lo
}

/**
 * The post-removal index row `from` takes when dropped at `localY`: the number of other rows whose middle
 * lies strictly above the pointer. A count over the other rows, so it always lies in `0..n-1` for a
 * `from` inside the layout.
 */
export function dropIndexAt(layout: Layout, localY: number, from: number, gap: number): number {
    const n = layout.items.length
    if (n === 0) {
        return 0
    }
    const above = rowsAbove(layout, localY, gap)
    const fromAbove = from >= 0 && from < n && middleOf(layout, from, gap) < localY
    return fromAbove ? above - 1 : above
}

/**
 * The slot under a segment-local y and where in the row it lies. `index` is 0 above the list and `n` below the last
 * slot; `fraction` is the position within the row's rendered height (the slot less its gap), clamped to 0..1, so the gap
 * counts as the row's end. Binary search over the layout, so rows that are not mounted count.
 */
export function rowAtY(layout: Layout, localY: number, gap: number): { index: number; fraction: number } {
    const n = layout.items.length
    if (n === 0 || localY < layout.offsets[0]) {
        return { index: 0, fraction: 0 }
    }
    if (localY >= layout.offsets[n]) {
        return { index: n, fraction: 0 }
    }
    let lo = 0
    let hi = n - 1
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (layout.offsets[mid] <= localY) {
            lo = mid
        } else {
            hi = mid - 1
        }
    }
    const body = layout.heights[lo] - gap
    const fraction = body > 0 ? Math.min(1, Math.max(0, (localY - layout.offsets[lo]) / body)) : 0
    return { index: lo, fraction }
}

/**
 * The segment-local y of the boundary row `from` takes when it lands at post-removal index `to`, centred
 * in the gap: above row `to` when moving up, below it when moving down. Null when nothing moves.
 */
export function dropLineAt(layout: Layout, from: number, to: number, gap: number): number | null {
    const n = layout.items.length
    if (to === from || to < 0 || to >= n) {
        return null
    }
    if (to < from) {
        return Math.max(0, layout.offsets[to] - gap / 2)
    }
    return layout.offsets[to] + layout.heights[to] - gap / 2
}
