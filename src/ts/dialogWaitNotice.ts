/**
 * Ties the dialogs that wait for an answer to the system notice of an unseen wait: one wait runs from the first open
 * dialog to the last, whoever asked, so a tool approval or a card's question announces itself while nobody can see the
 * app.
 */
import { unsettledPrompts } from './alertPrompts'
import { waitUnseen } from './process/utility/utilityWaitingNotice'

let stop: (() => void) | null = null

/** Installed once per page; a second call returns the same stop. */
export function installDialogWaitNotice(): () => void {
    if (stop !== null) {
        return stop
    }
    let end: (() => void) | null = null
    const unsubscribe = unsettledPrompts.subscribe((count) => {
        if (count > 0) {
            end ??= waitUnseen('dialog')
        }
        else {
            end?.()
            end = null
        }
    })
    stop = () => {
        unsubscribe()
        end?.()
        end = null
        stop = null
    }
    return stop
}
