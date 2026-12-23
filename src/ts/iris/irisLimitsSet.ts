import { restoreInProgress } from '../drive/restoreInProgress'
import { requestSaveNow } from '../globalApi.svelte'
import { getPageStorageMode } from '../storage/pageStorageMode'
import { DBState } from '../stores.svelte'
import {
    IRIS_CARD_LIMIT_DEFAULT,
    IRIS_CARD_LIMIT_MAX,
    IRIS_CARD_LIMIT_MIN,
    IRIS_PENDING_LIMIT_DEFAULT,
    IRIS_PENDING_LIMIT_MAX,
    IRIS_PENDING_LIMIT_MIN,
    IRIS_TOOL_ROUNDS_DEFAULT,
    IRIS_TOOL_ROUNDS_MAX,
    IRIS_TOOL_ROUNDS_MIN,
    irisHigherLimitsOn,
} from './irisLimits'

/**
 * The two setters of the Iris limits, kept apart from the pure readers in `irisLimits.ts`. Only a setter replaces a stored
 * number, and only with a valid one; the higher-limits toggle is a plain checkbox row with no setter.
 */

export type SetIrisLimitRefusal = 'out-of-range' | 'needs-opt-in' | 'restoring' | 'read-only'
export type SetIrisLimitResult = { ok: true } | { ok: false, reason: SetIrisLimitRefusal }

function refusalOf(value: number, min: number, max: number, fallback: number): SetIrisLimitRefusal | null {
    if (!Number.isSafeInteger(value) || value < min || value > max) {
        return 'out-of-range'
    }
    if (value > fallback && !irisHigherLimitsOn(DBState.db)) {
        return 'needs-opt-in'
    }
    if (restoreInProgress()) {
        return 'restoring'
    }
    if (getPageStorageMode().kind === 'read-only') {
        return 'read-only'
    }
    return null
}

/**
 * Stores the tool rounds and requests a save. A value that is not a whole number inside the range, a value above the
 * default while higher limits are off, a restore in progress and a read-only page are refused, in that order, and a refusal
 * changes nothing.
 */
export function setIrisToolRounds(value: number): SetIrisLimitResult {
    const refusal = refusalOf(value, IRIS_TOOL_ROUNDS_MIN, IRIS_TOOL_ROUNDS_MAX, IRIS_TOOL_ROUNDS_DEFAULT)
    if (refusal) {
        return { ok: false, reason: refusal }
    }
    DBState.db.irisToolRounds = value
    requestSaveNow()
    return { ok: true }
}

/** Stores the card limit under the same refusals as `setIrisToolRounds`. */
export function setIrisCardLimit(value: number): SetIrisLimitResult {
    const refusal = refusalOf(value, IRIS_CARD_LIMIT_MIN, IRIS_CARD_LIMIT_MAX, IRIS_CARD_LIMIT_DEFAULT)
    if (refusal) {
        return { ok: false, reason: refusal }
    }
    DBState.db.irisCardLimit = value
    requestSaveNow()
    return { ok: true }
}

/** Stores the pending-delete limit under the same refusals as `setIrisToolRounds`. */
export function setIrisPendingDeleteLimit(value: number): SetIrisLimitResult {
    const refusal = refusalOf(value, IRIS_PENDING_LIMIT_MIN, IRIS_PENDING_LIMIT_MAX, IRIS_PENDING_LIMIT_DEFAULT)
    if (refusal) {
        return { ok: false, reason: refusal }
    }
    DBState.db.irisPendingDeleteLimit = value
    requestSaveNow()
    return { ok: true }
}

/** Stores the pending-create limit under the same refusals as `setIrisToolRounds`. */
export function setIrisPendingCreateLimit(value: number): SetIrisLimitResult {
    const refusal = refusalOf(value, IRIS_PENDING_LIMIT_MIN, IRIS_PENDING_LIMIT_MAX, IRIS_PENDING_LIMIT_DEFAULT)
    if (refusal) {
        return { ok: false, reason: refusal }
    }
    DBState.db.irisPendingCreateLimit = value
    requestSaveNow()
    return { ok: true }
}
