import { type as osType } from '@tauri-apps/plugin-os'
import { isAndroidPage, remindPhase, remindReply } from 'src/ts/android/remindHost'
import { readNotificationStatus, type NotificationStatus } from 'src/ts/gui/notificationPermission'
import { isMobile, isNodeServer } from 'src/ts/platform'
import { currentBaselineStamp } from 'src/ts/storage/store2/baselineStamp'
import { isSaveLoopTreeReplaced } from 'src/ts/storage/store2/saveLoop'
import { transportKind } from 'src/ts/storage/tauriByteTransport'
import type { RemindCanNotify, RemindListedReason, RemindPhase } from './remindDue'

/**
 * Whether this page can show a reminder notification now, and when it cannot, why the reminder is only listed. It gates the
 * tool, the page timer, the derived states and the can't-notify note: where it answers `ok:false` no timer runs and nothing is
 * posted. `denied` rides `ok:true`: the reminder is Upcoming with the notifications-off reason, and a page that is hidden at
 * the due time records a miss. In the Android app the host posts, and the answer rests on the last finished round with it.
 *
 * Windows desktop follows the permission status like the other desktops. The constant below is the one gate on that: with it
 * off a Windows desktop page answers `app`, so a notification the OS swallows never reads as delivered.
 */
export const WINDOWS_PC4_PASSED = true

/** The English fallback of each listed-only reason (the settings page resolves its own localized copy). */
export const LISTED_REASON_TEXT: Readonly<Record<RemindListedReason, string>> = {
    host: 'this host can\'t notify',
    app: 'this app can\'t show notifications here',
}

/** What the answer rests on, so a test supplies each fact instead of a global. */
export type CanNotifyFacts = {
    kind: 'android' | 'tauri' | 'node' | 'none'
    /** The last finished round with the host (Android). */
    phase: RemindPhase
    /** Whether the host's last good reply allowed notifications (Android). */
    allowed: boolean
    windows: boolean
    status: NotificationStatus
    /** A notification constructor threw earlier in this page life. */
    threw: boolean
    secure: boolean
    mobile: boolean
    baselineKnown: boolean
    treeReplaced: boolean
}

export function canNotifyFrom(facts: CanNotifyFacts): RemindCanNotify {
    switch (facts.kind) {
        case 'android':
            if (facts.phase === 'none' || facts.phase === 'failed') {
                return { ok: false, reason: 'app' }
            }
            return facts.phase === 'ok' && !facts.allowed ? { ok: true, denied: true } : { ok: true }
        case 'tauri':
            if (facts.status === 'unsupported' || facts.threw || (facts.windows && !WINDOWS_PC4_PASSED)) {
                return { ok: false, reason: 'app' }
            }
            return facts.status === 'denied' ? { ok: true, denied: true } : { ok: true }
        case 'node':
            if (!facts.secure || facts.mobile || facts.status !== 'granted' || facts.threw || !facts.baselineKnown || facts.treeReplaced) {
                return { ok: false, reason: 'host' }
            }
            return { ok: true }
        default:
            return { ok: false, reason: 'host' }
    }
}

let constructorThrew = false

/** Records that `new Notification` threw: the page cannot notify for the rest of this page life. */
export function markNotificationThrew(): void {
    constructorThrew = true
}

export function resetCanNotifyForTests(): void {
    constructorThrew = false
}

function onWindows(): boolean {
    try {
        return osType() === 'windows'
    } catch {
        return false
    }
}

function pageKind(): CanNotifyFacts['kind'] {
    const transport = transportKind()
    if (transport === 'android') {
        return 'android'
    }
    if (transport === 'desktop') {
        return 'tauri'
    }
    return isNodeServer ? 'node' : 'none'
}

/** Whether this page posts reminders and tool notices itself: it can notify and is not the Android app. */
export function pagePostsHere(): boolean {
    return !isAndroidPage() && canNotify().ok
}

/** The page's answer now, read from the real platform. Synchronous; never throws. */
export function canNotify(): RemindCanNotify {
    try {
        return canNotifyFrom({
            kind: pageKind(),
            phase: remindPhase(),
            allowed: remindReply()?.allowed ?? true,
            windows: onWindows(),
            status: readNotificationStatus(),
            threw: constructorThrew,
            secure: typeof isSecureContext !== 'undefined' && isSecureContext,
            mobile: isMobile,
            baselineKnown: currentBaselineStamp().known,
            treeReplaced: isSaveLoopTreeReplaced(),
        })
    } catch {
        return { ok: false, reason: 'host' }
    }
}
