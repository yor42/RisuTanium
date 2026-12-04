import { restoreInProgress } from '../../../drive/restoreInProgress'
import { requestSaveNow } from '../../../globalApi.svelte'
import type { Database } from '../../../storage/database.svelte'
import { getPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'

/**
 * The skill library's storage limits: the pure reader of `Database.utilityLibraryLimits` and the one setter. The stored
 * value is a plain object of per-key non-negative integers. An absent key is the default, `0` turns that limit off (its hard
 * ceiling still applies), a positive value is clamped to the key's floor and hard ceiling, and anything else (negative,
 * fractional, not a number) is the default. A container that is not a plain object is unreadable: it is enforced as the
 * defaults and left as it is. Reads never rewrite what is stored.
 */

export type LibraryLimitKey = 'fileBytes' | 'entryFiles' | 'entryBytes' | 'entries' | 'totalBytes'

export interface LibraryLimitRule {
    default: number
    floor: number
    /** The ceiling a limit that is off still meets; `null` when the key has none. */
    hard: number | null
}

const MIB = 1024 * 1024

export const LIBRARY_LIMIT_RULES: Readonly<Record<LibraryLimitKey, LibraryLimitRule>> = {
    fileBytes: { default: 1 * MIB, floor: 1024, hard: 100 * MIB },
    entryFiles: { default: 200, floor: 1, hard: 10000 },
    entryBytes: { default: 5 * MIB, floor: 1024, hard: 100 * MIB },
    entries: { default: 200, floor: 1, hard: 1000 },
    totalBytes: { default: 25 * MIB, floor: 1024, hard: null },
}

export const LIBRARY_LIMIT_KEYS: readonly LibraryLimitKey[] = ['fileBytes', 'entryFiles', 'entryBytes', 'entries', 'totalBytes']

/** The enforced value of each limit; `Infinity` is a limit that is off and has no hard ceiling. */
export type EffectiveLibraryLimits = Readonly<Record<LibraryLimitKey, number>>

export interface LibraryLimitsRead {
    limits: EffectiveLibraryLimits
    /** The stored container is present and not a plain object; the limits are then the defaults and the value is kept. */
    limitsUnreadable: boolean
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function ceilingOf(rule: LibraryLimitRule): number {
    return rule.hard ?? Number.POSITIVE_INFINITY
}

function effectiveOf(key: LibraryLimitKey, stored: unknown): number {
    const rule = LIBRARY_LIMIT_RULES[key]
    if (typeof stored !== 'number' || !Number.isInteger(stored) || stored < 0) {
        return rule.default
    }
    if (stored === 0) {
        return ceilingOf(rule)
    }
    return Math.min(Math.max(stored, rule.floor), ceilingOf(rule))
}

/** Reads the stored limits into the values the importer enforces. Never throws and never writes. */
export function readLibraryLimits(value: unknown): LibraryLimitsRead {
    if (value === undefined) {
        return { limits: defaultLimits(), limitsUnreadable: false }
    }
    if (!isPlainObject(value)) {
        return { limits: defaultLimits(), limitsUnreadable: true }
    }
    const stored: Record<string, unknown> = value
    const limits = {} as Record<LibraryLimitKey, number>
    for (const key of LIBRARY_LIMIT_KEYS) {
        limits[key] = effectiveOf(key, stored[key])
    }
    return { limits, limitsUnreadable: false }
}

function defaultLimits(): EffectiveLibraryLimits {
    const limits = {} as Record<LibraryLimitKey, number>
    for (const key of LIBRARY_LIMIT_KEYS) {
        limits[key] = LIBRARY_LIMIT_RULES[key].default
    }
    return limits
}

/** Whether the setter takes `value` for `key`: a non-negative integer that is `0` (off) or within the key's floor and hard ceiling. */
export function isLimitValueInRange(key: LibraryLimitKey, value: number): boolean {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
        return false
    }
    if (value === 0) {
        return true
    }
    const rule = LIBRARY_LIMIT_RULES[key]
    return value >= rule.floor && value <= ceilingOf(rule)
}

/**
 * Whether storing `value` for `key` loosens the limit: it is raised above the value enforced now, or set to `0` unless the
 * stored value of that key already is `0` (`storedValue`; absent or any other value, a hard ceiling included, is not `0`).
 * Lowering or keeping a value is never a loosening, so it never asks.
 */
export function isLoosening(current: EffectiveLibraryLimits, key: LibraryLimitKey, value: number, storedValue?: unknown): boolean {
    if (value === 0) {
        return storedValue !== 0
    }
    return value > current[key]
}

export type SetLimitRefusal = 'limit-out-of-range' | 'limitsUnreadable' | 'restoring' | 'read-only'
export type SetLimitResult = { ok: true } | { ok: false, reason: SetLimitRefusal }

/**
 * Stores one limit. Refuses a value outside the table, a restore in progress, a read-only page and a stored container that
 * is not a plain object (it is never replaced). The live value is read here, at the write, and spread into a new object so
 * keys this build does not know survive and the save sees the change. A caller that asked the person first calls this after
 * the answer, so the guards are checked against the page as it is then.
 */
export function setLibraryLimit(key: LibraryLimitKey, value: number): SetLimitResult {
    if (!isLimitValueInRange(key, value)) {
        return { ok: false, reason: 'limit-out-of-range' }
    }
    if (restoreInProgress()) {
        return { ok: false, reason: 'restoring' }
    }
    if (getPageStorageMode().kind === 'read-only') {
        return { ok: false, reason: 'read-only' }
    }
    const live: unknown = DBState.db.utilityLibraryLimits
    if (live !== undefined && !isPlainObject(live)) {
        return { ok: false, reason: 'limitsUnreadable' }
    }
    const next: NonNullable<Database['utilityLibraryLimits']> = { ...(live as Database['utilityLibraryLimits']), [key]: value }
    DBState.db.utilityLibraryLimits = next
    requestSaveNow()
    return { ok: true }
}
