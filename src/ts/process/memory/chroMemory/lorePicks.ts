/** The entries Lore Plus recalls per message when the owner sets no cap. */
export const LORE_PICKS_DEFAULT = 3

/** The accepted cap range, both ends included. */
export const LORE_PICKS_RANGE = { min: 1, max: 8 } as const

/**
 * A typed cap as a whole number inside the range, or null when it is not a finite number. The read side
 * (`lorePicksOf`) applies this to whatever a stored character holds, so no editor is the enforcement point.
 */
export function clampLorePicks(raw: unknown): number | null {
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return null
    return Math.min(LORE_PICKS_RANGE.max, Math.max(LORE_PICKS_RANGE.min, Math.round(raw)))
}

/** The effective cap of an owner (a character or a group): its clamped `loreMaxPicks`, else the default. */
export function lorePicksOf(owner: { loreMaxPicks?: unknown } | null | undefined): number {
    return clampLorePicks(owner?.loreMaxPicks) ?? LORE_PICKS_DEFAULT
}
