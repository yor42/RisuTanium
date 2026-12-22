import { language } from '../../lang'
import { alertToast } from '../alert'
import { nativeRestoreJobActive } from '../drive/nativeRestoreFlag'

/**
 * Admission points that start new user work refuse while the native restore copy runs, so the copy's notification is
 * not covered by a reply or reading notification. Only a start is refused: a reply or reading that began earlier keeps
 * running, and its automatic read-aloud never asks here. The flag is cleared when the job ends or the reload follower
 * gives up, so the refusal cannot outlive the job.
 */

/** The existing restore-running line; no string of its own. */
export function restoreSendRefusalText(): string {
    return language.reminders.failSealed
}

/** True while a new send, run or read-aloud press must be refused. Silent: for paths with no screen of their own. */
export function nativeRestoreRefusesStart(): boolean {
    return nativeRestoreJobActive()
}

/** The refusal of a start the person made by hand: true, with the line as a toast, while the copy runs. */
export function refuseStartWhileNativeRestore(): boolean {
    if (!nativeRestoreJobActive()) {
        return false
    }
    alertToast(restoreSendRefusalText())
    return true
}
