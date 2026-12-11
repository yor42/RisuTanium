import type { SwitcherEntry } from './homeSwitcher'

/**
 * Pure helpers for the Home switcher's sliding pill. No DOM, no timers: the component feeds in
 * measured centres and pointer coordinates, and applies the results.
 */

/** Index of the centre nearest `x`; ties go to the lower index; -1 when there are no centres. */
export function nearestIndex(x: number, centres: readonly number[]): number {
    if (centres.length === 0) {
        return -1
    }
    let best = 0
    let bestDistance = Math.abs(x - centres[0])
    for (let i = 1; i < centres.length; i++) {
        const distance = Math.abs(x - centres[i])
        if (distance < bestDistance) {
            best = i
            bestDistance = distance
        }
    }
    return best
}

/** `x` limited to the span between the first and last centre; unchanged when there are none. */
export function clampCentre(x: number, centres: readonly number[]): number {
    if (centres.length === 0) {
        return x
    }
    const low = Math.min(...centres)
    const high = Math.max(...centres)
    return Math.min(Math.max(x, low), high)
}

/** A horizontal drag begins only past the slop and while horizontal movement dominates. */
export function dragStarted(dx: number, dy: number, slop: number): boolean {
    return Math.abs(dx) > slop && Math.abs(dx) > Math.abs(dy)
}

/** Roving-focus target: arrows wrap, Home and End jump; any other key keeps `from`. */
export function nextFocusIndex(count: number, from: number, key: string): number {
    if (count <= 0) {
        return from
    }
    switch (key) {
        case 'ArrowLeft':
            return (from - 1 + count) % count
        case 'ArrowRight':
            return (from + 1) % count
        case 'Home':
            return 0
        case 'End':
            return count - 1
        default:
            return from
    }
}

/** A CSS time such as `400ms` or `0.4s` in milliseconds; `fallback` when it is not one. */
export function parseCssTime(text: string, fallback: number): number {
    const match = /^(-?\d*\.?\d+)(ms|s)$/.exec(text.trim())
    if (!match) {
        return fallback
    }
    const value = Number(match[1])
    if (!Number.isFinite(value)) {
        return fallback
    }
    return match[2] === 's' ? value * 1000 : value
}

/** A CSS pixel length such as `10px`; `fallback` when it is not one. */
export function parseCssPx(text: string, fallback: number): number {
    const match = /^(-?\d*\.?\d+)px$/.exec(text.trim())
    if (!match) {
        return fallback
    }
    const value = Number(match[1])
    return Number.isFinite(value) ? value : fallback
}

export type PillGestureResult = { kind: 'tap' | 'release'; x: number }

export type PillGesture = {
    down(id: number, type: string, x: number, y: number, stale?: boolean): boolean
    move(id: number, x: number, y: number): 'dragStart' | 'drag' | null
    up(id: number, x: number): PillGestureResult | null
    cancel(id?: number): void
    readonly active: boolean
}

/**
 * One touch gesture at a time. A `stale` down replaces a leftover session whose pointer is no
 * longer down, so it cannot block a fresh pointer.
 */
export function createPillGesture(options: { slop: number }): PillGesture {
    const { slop } = options
    let session: { id: number; startX: number; startY: number; dragging: boolean } | null = null
    return {
        down(id, type, x, y, stale = false) {
            if (type !== 'touch') {
                return false
            }
            if (session) {
                if (!stale) {
                    return false
                }
                session = null
            }
            session = { id, startX: x, startY: y, dragging: false }
            return true
        },
        move(id, x, y) {
            if (!session || session.id !== id) {
                return null
            }
            if (session.dragging) {
                return 'drag'
            }
            if (dragStarted(x - session.startX, y - session.startY, slop)) {
                session.dragging = true
                return 'dragStart'
            }
            return null
        },
        up(id, x) {
            if (!session || session.id !== id) {
                return null
            }
            const kind = session.dragging ? 'release' : 'tap'
            session = null
            return { kind, x }
        },
        cancel(id) {
            if (session && (id === undefined || id === session.id)) {
                session = null
            }
        },
        get active() {
            return session !== null
        },
    }
}

/**
 * What activating an entry does: nothing (the current one), open its own screen, the held (inert)
 * response, or switch Home to that built mode.
 */
export function activationOf(entry: SwitcherEntry): 'none' | 'open' | 'held' | 'switch' {
    if (entry.current) {
        return 'none'
    }
    if (entry.navigable) {
        return 'open'
    }
    return entry.held ? 'held' : 'switch'
}
