import { nativeRestoreJobActive } from '../drive/nativeRestoreFlag'

/**
 * Admission points that start new user work refuse while the native restore copy runs, so the copy's notification is
 * not covered by a reply or reading notification. Only a start is refused: a reply or reading that began earlier keeps
 * running, and its automatic read-aloud never asks here. The flag is cleared when the job ends or the reload follower
 * gives up, so the refusal cannot outlive the job.
 *
 * This module imports only the flag, because the chat send path and its tests load it without a DOM; the toast and its
 * text load only when a start is refused.
 */

/** True while a new send, run or read-aloud press must be refused. Silent: for paths with no screen of their own. */
export function nativeRestoreRefusesStart(): boolean {
    return nativeRestoreJobActive()
}

/** The refusal of a start the person made by hand: true, with the existing restore-running line as a toast, while the copy runs. */
export function refuseStartWhileNativeRestore(): boolean {
    if (!nativeRestoreJobActive()) {
        return false
    }
    void Promise.all([import('../../lang'), import('../alert')]).then(([{ language }, { alertToast }]) => {
        alertToast(language.reminders.failSealed)
    }).catch((error) => {
        console.warn('The restore refusal could not be shown', error)
    })
    return true
}
