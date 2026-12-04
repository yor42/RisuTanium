import { requestSaveNow } from '../../../globalApi.svelte'
import { DBState } from '../../../stores.svelte'
import { HARD_SUMMARY_BYTES, HARD_TURN_BYTES } from './conversationModel'

/**
 * The limits of the saved-conversation history (MC-7204): one config-root field `utilityHistoryLimits`, an object of
 * whole numbers, one per key, no version. An absent key reads as its default, 0 turns that limit off, and a key this
 * build does not know is carried. `readUtilityLimits` is the only reader and never writes.
 */

const KIB = 1024
const MIB = 1024 * KIB

export const LIMIT_KEYS = ['count', 'turnBytes', 'summaryBytes', 'conversationBytes', 'totalBytes'] as const
export type LimitKey = typeof LIMIT_KEYS[number]

/** The effective limits; 0 means the limit is off. */
export type UtilityLimits = Record<LimitKey, number>

export const LIMIT_DEFAULTS: Readonly<UtilityLimits> = {
    count: 200,
    turnBytes: 256 * KIB,
    summaryBytes: 64 * KIB,
    conversationBytes: 4 * MIB,
    totalBytes: 100 * MIB,
}

export const LIMIT_MIN: Readonly<UtilityLimits> = {
    count: 1,
    turnBytes: 16 * KIB,
    summaryBytes: 1 * KIB,
    conversationBytes: 64 * KIB,
    totalBytes: 1 * MIB,
}

export const LIMIT_MAX: Readonly<UtilityLimits> = {
    count: 100000,
    turnBytes: HARD_TURN_BYTES,
    summaryBytes: HARD_SUMMARY_BYTES,
    conversationBytes: Number.MAX_SAFE_INTEGER,
    totalBytes: Number.MAX_SAFE_INTEGER,
}

/** The stored shape: any key may be absent, and keys of a newer build travel. */
export interface UtilityHistoryLimits {
    count?: number
    turnBytes?: number
    summaryBytes?: number
    conversationBytes?: number
    totalBytes?: number
    [extra: string]: unknown
}

/**
 * The effective limits of `db`. An absent or non-object field reads as all defaults. A value that is not a finite whole
 * number, or is negative, reads as the key's default; 0 is off; a positive value is clamped to [MIN, MAX].
 */
export function readUtilityLimits(db: { utilityHistoryLimits?: unknown } | undefined | null): UtilityLimits {
    const stored: unknown = db?.utilityHistoryLimits
    const out: UtilityLimits = { ...LIMIT_DEFAULTS }
    if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) {
        return out
    }
    const fields = stored as Record<string, unknown>
    for (const key of LIMIT_KEYS) {
        const value = fields[key]
        if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
            continue
        }
        out[key] = value === 0 ? 0 : Math.min(Math.max(value, LIMIT_MIN[key]), LIMIT_MAX[key])
    }
    return out
}

export type WriteLimitResult = { ok: true } | { ok: false, reason: 'limit-out-of-range' }

/**
 * Sets one limit. A value that is not a whole number, or is outside [MIN, MAX] and not 0, is refused with
 * `limit-out-of-range` and changes nothing. Otherwise the stored object is spread with that one key replaced (unknown keys
 * stay), assigned as a new value of `DBState.db.utilityHistoryLimits`, and a save is requested. Lowering or turning on a
 * limit deletes and rewrites no conversation.
 */
export function writeUtilityLimit(key: LimitKey, value: number): WriteLimitResult {
    if (!Number.isSafeInteger(value) || (value !== 0 && (value < LIMIT_MIN[key] || value > LIMIT_MAX[key]))) {
        return { ok: false, reason: 'limit-out-of-range' }
    }
    const stored: unknown = DBState.db.utilityHistoryLimits
    const held = typeof stored === 'object' && stored !== null && !Array.isArray(stored) ? stored as UtilityHistoryLimits : {}
    DBState.db.utilityHistoryLimits = { ...held, [key]: value }
    requestSaveNow()
    return { ok: true }
}
