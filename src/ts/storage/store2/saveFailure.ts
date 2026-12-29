import { derived, writable } from 'svelte/store'

/** The kind of failure a save pass ended in, as `describeSaveFailure` tells them apart. */
export type SaveFailureClass = 'storage-full' | 'not-flushed' | 'commit-refused' | 'module-edited' | 'other'

/**
 * What the save status button says while saves fail: the Node server can't be reached (`unreachable`), or saves keep
 * failing for another reason after the error was shown once (`failing`).
 */
export type SaveFailureNotice = 'unreachable' | 'failing'

/**
 * The save pass that is failing now. `attempts` counts the failed passes in a row. Only a save pass writes this:
 * a failure of the peer hand-off handler, or one after a commit landed, is not a counted pass and is never recorded.
 */
export interface SaveFailureState {
    class: SaveFailureClass
    attempts: number
    /** Absent when the failure has no lasting notice; only a page of the Node server sets it. */
    notice?: SaveFailureNotice
}

/**
 * Null until a failed save pass is reported; set by every reported failed pass (the quiet retries before the first
 * report are not recorded) and cleared by the next pass that saves. If a commit lands and its bookkeeping then
 * throws, that pass is not a saved one for this purpose, so the earlier record stands until the next saved pass.
 */
export const saveFailureStore = writable<SaveFailureState | null>(null)

/** The notice of the failing pass, null when there is none. */
export const saveFailureNoticeStore = derived(saveFailureStore, (state): SaveFailureNotice | null => state?.notice ?? null)
