import { language } from '../../../lang'
import { readNotificationStatus, requestNotifications } from '../../gui/notificationPermission'
import { isDesktopTransport } from '../../storage/tauriByteTransport'

// The system notice of a parked Utility question on the desktop app and on a secure Node page: silent, one per parked entry,
// closed when the entry leaves. Android keeps its own hidden-page notice and a page without a Notification API shows the badge
// and pill only.

// Each notice has its own tag: a shared tag would make the host replace the older notice, so one per parked question
// could not hold and closing one would remove the toast of questions still waiting.
// The native code of the Windows app reads the prefix `utility-waiting-` to group these notices; keep the two literals equal.
let posts = 0

const waiting = new Set<object>()
const shown = new Map<object, Notification>()
let requested = false

function post(key: object): void {
    if (!waiting.has(key) || shown.has(key)) {
        return
    }
    try {
        const notification = new Notification(language.utility.waitingNoticeTitle, { body: language.utility.waitingNoticeBody, silent: true, tag: `utility-waiting-${posts++}` })
        notification.onclick = () => {
            window.focus()
            void import('../../../lib/Utility/hybridEntry').then((entry) => entry.openWaitingQuestions())
        }
        shown.set(key, notification)
    } catch {
        // A host that refuses the constructor shows no system notice; the badge and pill still show.
    }
}

/** A Node server page that the browser lets use notifications. */
function secureNodePage(): boolean {
    return !!(globalThis as { __NODE__?: boolean }).__NODE__ && typeof isSecureContext !== 'undefined' && isSecureContext
}

/**
 * Marks `key` (a parked entry) as waiting and posts its notice when this is the desktop app or a secure Node page and
 * permission allows. Only the desktop app ever asks for the permission.
 */
export function openWaitingNotice(key: object): void {
    const desktop = isDesktopTransport()
    if (!desktop && !secureNodePage()) {
        return
    }
    waiting.add(key)
    const status = readNotificationStatus()
    if (status === 'granted') {
        post(key)
        return
    }
    if (desktop && status === 'default' && !requested) {
        // Asked once per session: a dismissed prompt leaves the status undecided, and asking again on every park would
        // invite the host to block the app's notifications.
        requested = true
        void requestNotifications().then((answer) => {
            if (answer === 'granted') {
                for (const pending of waiting) {
                    post(pending)
                }
            }
        })
    }
}

/** Closes the notice of `key` and forgets it; a no-op for a key that never had one. */
export function closeWaitingNotice(key: object): void {
    waiting.delete(key)
    const notification = shown.get(key)
    shown.delete(key)
    try {
        notification?.close()
    } catch {
        // A notice already gone needs no close.
    }
}
