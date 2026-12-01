import { untrack } from 'svelte'
import { recordCaughtError } from '../../caughtErrors'
import { DBState } from '../../stores.svelte'
import type { botPreset } from '../database.svelte'
import { setBeforeActiveSlotOverwrite } from '../presetOverwriteHook'
import { noteActiveSlotOverwrite, takeVisitFirstChange } from '../presetSlotSync.svelte'
import { registerAutoCapture } from './autoCapture'
import { liveIdSet, type CaptureEntry } from './core'
import { keepStoreWithin } from './deleteFlow'
import { isBeingDeleted } from './deleting'
import type { PointKind } from './layout'

/** The capture entry of a plain preset copy: the point is keyed by the id the copy holds and named as the copy is. */
export function pointEntry(kind: PointKind, slot: botPreset): CaptureEntry {
    return { pid: slot.id as string, kind, name: slot.name, slot }
}

/**
 * Runs inside `saveCurrentPreset`, right before the active slot is replaced. The slot still holds the visit-start state
 * here, so the first overwrite of a visit that follows a change keeps it as a first-change point. The point is not
 * awaited: the in-memory overwrite goes ahead, and a failed capture leaves the flag taken (a second overwrite takes
 * nothing). A preset that is being deleted keeps its copy in its marker instead.
 */
export function presetKeepBeforeOverwrite(id: string): void {
    untrack(() => {
        noteActiveSlotOverwrite(id)
        if (isBeingDeleted(id)) {
            return
        }
        const take = takeVisitFirstChange(id)
        if (take === null) {
            return
        }
        const now = Date.now()
        void keepStoreWithin()
            .then((store) =>
                store
                    ? store.capture([{ ...pointEntry('firstChange', take.copy), skipIfSame: true }], {
                        now,
                        liveIds: liveIdSet(DBState.db.botPresets) ?? new Set<string>(),
                        protect: [],
                    })
                    : null,
            )
            .catch((error) => recordCaughtError('presetKeep.firstChange', error))
    })
}

/** Registers the keep store's handlers on the save path, the Studio adapter and the preset switch. Call once at boot, beside the slot-sync watcher. */
export function registerPresetKeepHooks(): void {
    setBeforeActiveSlotOverwrite(presetKeepBeforeOverwrite)
    registerAutoCapture()
}
