import { language } from 'src/lang'
import { DBState } from 'src/ts/stores.svelte'
import type { UndoAction } from 'src/ts/toast/toastHost.svelte'
import { sameModuleSet } from './modulePresets'

let undoCounter = 0

/**
 * The Undo for one manual preset apply. It holds copies of the enabled set before and after the apply, and writes a new
 * copy of "before" only while the live set is still set-equal to "after": a later toggle, apply or import is never
 * overwritten, and the note says the modules changed since. A second run refuses, because the live set is then "before".
 */
export function modulePresetUndoAction(before: readonly string[], after: readonly string[]): UndoAction {
    const was = [...before]
    const left = [...after]
    return {
        id: 'module-preset:' + (++undoCounter),
        failedText: language.modulePresetUndoFailed,
        run() {
            const live = DBState.db.enabledModules
            if (!Array.isArray(live) || !sameModuleSet(live, left)) {
                return { ok: false, text: language.modulePresetUndoRefused }
            }
            DBState.db.enabledModules = [...was]
            return { ok: true, text: language.modulePresetUndone }
        },
    }
}
