import { TOOL_LOOP_MAX_ROUNDS, TOOL_ROUNDS_MAX } from '../process/request/toolLoop'

/**
 * The limits of one Iris reply: the tool rounds it may spend and the suggestions that may wait for a decision at once.
 * The pure readers of `Database.irisToolRounds`, `Database.irisCardLimit`, `Database.irisHigherLimits`, `Database.irisPendingDeleteLimit` and `Database.irisPendingCreateLimit`; the setters live
 * in `irisLimitsSet.ts` so the session imports nothing that saves or reads the page's storage mode. An absent or non-numeric
 * number reads as its default; a finite number is cut to a whole number and clamped to the range, and above the default only
 * while `irisHigherLimits` is exactly `true`. Reads never write what is stored, so turning the toggle off keeps the saved numbers.
 */

/** The fewest rounds a reply may be given. */
export const IRIS_TOOL_ROUNDS_MIN = 4

export const IRIS_TOOL_ROUNDS_MAX = TOOL_ROUNDS_MAX

/** The rounds of a reply when nothing is saved or higher limits are off: the same constant the other tool loops keep. */
export const IRIS_TOOL_ROUNDS_DEFAULT = TOOL_LOOP_MAX_ROUNDS

export const IRIS_CARD_LIMIT_MIN = 1

export const IRIS_CARD_LIMIT_MAX = 10

/** The suggestions that may wait for a decision at once when nothing is saved or higher limits are off. */
export const IRIS_CARD_LIMIT_DEFAULT = 3

export const IRIS_PENDING_LIMIT_MIN = 1

export const IRIS_PENDING_LIMIT_MAX = 10

/** The deletes, and likewise the new characters, that may wait for a decision at once when nothing is saved or higher limits are off. */
export const IRIS_PENDING_LIMIT_DEFAULT = 1

export type IrisLimitsDb = {
    irisToolRounds?: unknown
    irisCardLimit?: unknown
    irisHigherLimits?: unknown
    irisPendingDeleteLimit?: unknown
    irisPendingCreateLimit?: unknown
}

/** Whether higher limits are on. Any value other than the boolean `true` counts as off. */
export function irisHigherLimitsOn(db: Pick<IrisLimitsDb, 'irisHigherLimits'> | undefined | null): boolean {
    return db?.irisHigherLimits === true
}

function readLimit(stored: unknown, min: number, max: number, fallback: number, higher: boolean): number {
    if (typeof stored !== 'number' || !Number.isFinite(stored)) {
        return fallback
    }
    return Math.min(Math.max(Math.trunc(stored), min), higher ? max : fallback)
}

/** The effective tool rounds of `db`. Never throws and never writes. */
export function readIrisToolRounds(db: IrisLimitsDb | undefined | null): number {
    return readLimit(db?.irisToolRounds, IRIS_TOOL_ROUNDS_MIN, IRIS_TOOL_ROUNDS_MAX, IRIS_TOOL_ROUNDS_DEFAULT, irisHigherLimitsOn(db))
}

/** The effective card limit of `db`. Never throws and never writes. */
export function readIrisCardLimit(db: IrisLimitsDb | undefined | null): number {
    return readLimit(db?.irisCardLimit, IRIS_CARD_LIMIT_MIN, IRIS_CARD_LIMIT_MAX, IRIS_CARD_LIMIT_DEFAULT, irisHigherLimitsOn(db))
}

/** The effective number of delete suggestions that may wait at once. Never throws and never writes. */
export function readIrisPendingDeleteLimit(db: IrisLimitsDb | undefined | null): number {
    return readLimit(db?.irisPendingDeleteLimit, IRIS_PENDING_LIMIT_MIN, IRIS_PENDING_LIMIT_MAX, IRIS_PENDING_LIMIT_DEFAULT, irisHigherLimitsOn(db))
}

/** The effective number of new-character suggestions that may wait at once. Never throws and never writes. */
export function readIrisPendingCreateLimit(db: IrisLimitsDb | undefined | null): number {
    return readLimit(db?.irisPendingCreateLimit, IRIS_PENDING_LIMIT_MIN, IRIS_PENDING_LIMIT_MAX, IRIS_PENDING_LIMIT_DEFAULT, irisHigherLimitsOn(db))
}
