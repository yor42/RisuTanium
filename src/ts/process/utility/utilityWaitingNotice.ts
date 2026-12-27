import { language } from '../../../lang'
import { holdNeedsYou, releaseNeedsYou } from '../../android/needsYouNotice'
import { inTray, onMinimizedChange, onTrayChange, windowMinimized } from '../../desktopShell/trayState.svelte'
import { readNotificationStatus, requestNotifications } from '../../gui/notificationPermission'
import { isAndroidTransport, isDesktopTransport } from '../../storage/tauriByteTransport'

// The system notice of a parked Utility question on the desktop app and on a secure Node page: silent, one per parked entry,
// closed when the entry leaves. A run or a waiting dialog posts one as well while nobody can see the app; on Android only a
// dialog does, through the shared needs-you notice, and a run keeps its keep-alive's own. A page without a Notification API
// shows the badge and pill only.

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
        // A dialog can belong to a roleplay chat, which is not a run.
        const dialogOnly = key === unseenKey && waits.run === 0
        const title = dialogOnly ? language.utilityNeedsYouTitle : language.utility.waitingNoticeTitle
        const body = dialogOnly ? language.utilityNeedsYouBody : language.utility.waitingNoticeBody
        const notification = new Notification(title, { body, silent: true, tag: `utility-waiting-${posts++}` })
        notification.onclick = () => {
            window.focus()
            // A dialog is already on screen; the sheet holds only the questions of runs.
            if (key === unseenKey && waits.run === 0) {
                return
            }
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

/** The one notice for all the waits on the person that nobody can see. */
const unseenKey = {}
/** The holder of the Android needs-you notice for the waiting dialogs. */
const dialogOwner = {}
const waits = { run: 0, dialog: 0 }
let stopFollowing: (() => void) | null = null

function documentHidden(): boolean {
    return typeof document !== 'undefined' && document.visibilityState === 'hidden'
}

function nobodySees(): boolean {
    return inTray() || windowMinimized() || documentHidden()
}

/** A parked question's own notice already announces a run's wait, but must not silence a dialog, which it does not describe. */
function parkedCovers(): boolean {
    return waits.dialog === 0 && [...waiting].some((key) => key !== unseenKey)
}

function updateUnseenNotice(): void {
    if (waits.run + waits.dialog === 0) {
        return
    }
    if (!nobodySees()) {
        closeWaitingNotice(unseenKey)
        releaseNeedsYou(dialogOwner)
        return
    }
    if (waits.dialog > 0 && isAndroidTransport()) {
        holdNeedsYou(dialogOwner)
    }
    if (!parkedCovers()) {
        openWaitingNotice(unseenKey)
    }
}

/** Follows everything that changes whether the app can be seen. */
function followSight(): () => void {
    const offTray = onTrayChange(updateUnseenNotice)
    const offMinimized = onMinimizedChange(updateUnseenNotice)
    const page = typeof document === 'undefined' ? null : document
    page?.addEventListener('visibilitychange', updateUnseenNotice)
    return () => {
        offTray()
        offMinimized()
        page?.removeEventListener('visibilitychange', updateUnseenNotice)
    }
}

/**
 * Marks one wait on the person, of a run or of an open dialog. While nobody can see the app one system notice stands for
 * all open waits; it closes when the app is seen or the last wait ends. The returned function ends the wait and is
 * idempotent.
 */
export function waitUnseen(kind: 'run' | 'dialog'): () => void {
    waits[kind] += 1
    if (waits.run + waits.dialog === 1) {
        stopFollowing = followSight()
    }
    // The question of a run's wait parks, and posts its own notice, before this runs.
    queueMicrotask(updateUnseenNotice)
    let ended = false
    return () => {
        if (ended) {
            return
        }
        ended = true
        waits[kind] -= 1
        if (waits.dialog === 0) {
            releaseNeedsYou(dialogOwner)
        }
        if (waits.run + waits.dialog === 0) {
            stopFollowing?.()
            stopFollowing = null
            closeWaitingNotice(unseenKey)
        }
        else if (kind === 'dialog' && parkedCovers()) {
            closeWaitingNotice(unseenKey)
        }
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
