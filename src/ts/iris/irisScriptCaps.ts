/**
 * Every size cap of an Iris script proposal in one module, so a device measurement can tune them without rewriting a
 * test. The text caps reuse the Iris dialogue cap.
 */
import { IRIS_MAX_CHARS } from './irisDialogue'

export { IRIS_MAX_CHARS }

/** The one size check of a change's pretty-printed new text; snapshot and Apply both use it so a shown card can always apply. */
export function afterTextTooLong(afterText: string): boolean {
    return afterText.length > IRIS_MAX_CHARS
}

/** Operations on one card: the Lua code, edits, adds and deletes together. */
export const SCRIPT_OPS_MAX = 5
/** The edit distance past which the line diff gives up and shows the whole changed middle. */
export const DIFF_MAX_EDITS = 400
/** The lines of the changed middle, before or after, past which the line diff gives up. */
export const DIFF_MAX_MIDDLE_LINES = 4000
/** The most view lines the default display of one change holds. */
export const SHOWN_LINES_MAX = 40
/** The most characters the default display of one change holds. */
export const SHOWN_CHARS_MAX = 3000
/** The most elements one conditions or effect array of a proposed row holds. */
export const ELEMENTS_MAX = 1000
/** The longest comment a proposed row may carry as a new value. */
export const COMMENT_MAX = 200
/** The most row summaries one read of the trigger list returns. */
export const READ_ROWS_MAX = 200
