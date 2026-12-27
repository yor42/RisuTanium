import { restoreInProgress } from '../../drive/restoreInProgress'
import { requestSaveNow } from '../../globalApi.svelte'
import { getPageStorageMode } from '../../storage/pageStorageMode'
import { DBState } from '../../stores.svelte'
import { TOOL_LOOP_MAX_ROUNDS, TOOL_ROUNDS_MAX } from '../request/toolLoop'

/**
 * The tool rounds one reply may spend in a chat, Utility, Hybrid or a scheduled run: the pure reader of `Database.utilityToolRounds` and its one setter.
 * An absent or non-numeric value reads as the default; a finite number is cut to a whole number and clamped to the range, so
 * a stored value from a later build or a hand edit never removes the brake or blocks every round. Reads never write what is
 * stored; only the setter replaces it, and only with a value inside the range.
 */

/** The fewest rounds a reply may be given: a sub-task needs a delegating round, a child round, a wind-down round and the parent's reserved round. */
export const TOOL_ROUNDS_MIN = 4

export { TOOL_ROUNDS_MAX }

/** The limit of a reply when nothing is saved: the same constant the other tool loops keep. */
export const TOOL_ROUNDS_DEFAULT = TOOL_LOOP_MAX_ROUNDS

/** The effective tool rounds of `db`. Never throws and never writes. */
export function readToolRounds(db: { utilityToolRounds?: unknown } | undefined | null): number {
    const stored: unknown = db?.utilityToolRounds
    if (typeof stored !== 'number' || !Number.isFinite(stored)) {
        return TOOL_ROUNDS_DEFAULT
    }
    return Math.min(Math.max(Math.trunc(stored), TOOL_ROUNDS_MIN), TOOL_ROUNDS_MAX)
}

export type SetToolRoundsRefusal = 'out-of-range' | 'restoring' | 'read-only'
export type SetToolRoundsResult = { ok: true } | { ok: false, reason: SetToolRoundsRefusal }

/**
 * Stores the tool rounds and requests a save. A value that is not a whole number inside the range, a restore in progress and
 * a read-only page are refused, and a refusal changes nothing.
 */
export function setToolRounds(value: number): SetToolRoundsResult {
    if (!Number.isSafeInteger(value) || value < TOOL_ROUNDS_MIN || value > TOOL_ROUNDS_MAX) {
        return { ok: false, reason: 'out-of-range' }
    }
    if (restoreInProgress()) {
        return { ok: false, reason: 'restoring' }
    }
    if (getPageStorageMode().kind === 'read-only') {
        return { ok: false, reason: 'read-only' }
    }
    DBState.db.utilityToolRounds = value
    requestSaveNow()
    return { ok: true }
}
