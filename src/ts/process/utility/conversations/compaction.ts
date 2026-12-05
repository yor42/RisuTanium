import { HARD_SUMMARY_BYTES } from './conversationModel'
import type { UtilityLimits } from './conversationLimits'

/**
 * The pure rules of conversation compaction (MC-7202, MC-7205c, MC-7206, MC-7207a). Nothing here reads the database or calls
 * a model: the engine feeds these functions and acts on their answers.
 */

/** A summary is started automatically when the prompt reaches this share of the model's context window. */
export const AUTO_COMPACT_RATIO = 0.8
/** The most tokens a summary request may ask for. */
export const SUMMARY_MAX_TOKENS = 8192
/** Compact now needs at least this many turns after the current compaction point. */
export const COMPACT_NOW_MIN_TURNS = 4

const encoder = new TextEncoder()

/** The byte limit a stored summary must fit: the setting, or the hard ceiling when the setting is off (0). */
export function effectiveSummaryBytes(limits: UtilityLimits): number {
    return limits.summaryBytes > 0 ? Math.min(limits.summaryBytes, HARD_SUMMARY_BYTES) : HARD_SUMMARY_BYTES
}

/** The token budget of a summary request: the preset's, never above the fixed maximum, and small enough to fit the byte limit (4 bytes a token). */
export function summaryMaxTokens(presetMaxTokens: number | undefined, summaryBytes: number): number {
    return Math.min(presetMaxTokens ?? SUMMARY_MAX_TOKENS, SUMMARY_MAX_TOKENS, Math.floor(summaryBytes / 4))
}

export interface CompactionTarget {
    /** The id of the last covered turn: the turn just before the newest user turn. */
    through: string
    /** Index of the first newly covered turn. */
    coveredFrom: number
    /** Index of the last covered turn. */
    coveredTo: number
}

/**
 * What a compaction would cover, for both the automatic one and Compact now. `through` is the turn just before the NEWEST
 * user turn, so the newest user message is never covered. Null when there is no such turn, or when it is not after
 * `currentThrough` (nothing new to cover).
 */
export function compactionTarget(turnIds: readonly string[], roles: readonly ('user' | 'assistant')[], currentThrough: string | null): CompactionTarget | null {
    let newestUser = -1
    for (let index = roles.length - 1; index >= 0; index--) {
        if (roles[index] === 'user') {
            newestUser = index
            break
        }
    }
    const coveredTo = newestUser - 1
    if (coveredTo < 0 || coveredTo >= turnIds.length) {
        return null
    }
    const current = currentThrough === null ? -1 : turnIds.indexOf(currentThrough)
    if (coveredTo <= current) {
        return null
    }
    return { through: turnIds[coveredTo], coveredFrom: current + 1, coveredTo }
}

/** How many turns lie after `currentThrough`; all of them when it is null or names no turn. */
export function uncoveredCount(turnIds: readonly string[], currentThrough: string | null): number {
    const current = currentThrough === null ? -1 : turnIds.indexOf(currentThrough)
    return turnIds.length - (current + 1)
}

/** Whether the prompt has reached the automatic threshold. An unknown or non-positive window never triggers. */
export function shouldAutoCompact(promptTokens: number, window: number | undefined): boolean {
    return window !== undefined && window > 0 && promptTokens >= AUTO_COMPACT_RATIO * window
}

/** Whether the prompt fills the whole window. Unknown windows are never over. */
export function overWindow(promptTokens: number, window: number | undefined): boolean {
    return window !== undefined && window > 0 && promptTokens >= window
}

export type SummaryCheck = { ok: true, summary: string } | { ok: false, reason: 'empty' | 'over-limit' }

/** A summary over its byte limit is a failure; it is never cut. */
export function checkSummary(text: string, summaryBytes: number): SummaryCheck {
    if (text.trim() === '') {
        return { ok: false, reason: 'empty' }
    }
    if (encoder.encode(text).length > summaryBytes) {
        return { ok: false, reason: 'over-limit' }
    }
    return { ok: true, summary: text }
}
