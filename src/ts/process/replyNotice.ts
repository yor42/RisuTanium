import { language } from '../../lang'
import { fillLang } from '../../lang/fill'
import sendSound from '../../etc/send.mp3'
import type * as NotificationAvatarModule from '../android/notificationAvatar'
import { hasNativeArmHost, hasReplyStateHost, notifyReply, notifyReplyState, replyNotificationKey, state as replyNotificationState, type ReplyNoticeState } from '../android/replyNotifications.svelte'
import { buildNativeNoticeArm } from '../nativeReply/notice'
import { readNotificationStatus } from '../gui/notificationPermission'
import { isAndroidTransport } from '../storage/tauriByteTransport'
import { DBState } from '../stores.svelte'
import { DEFAULT_TOAST_CONFIG, postToast } from '../toast/toastHost.svelte'
import { readAt, type Origin } from './chatOrigin'
import { isPageVisible } from './chatOnScreen.svelte'
import type { ReplyAnnouncement, ReplyOutcome } from './replyMarks'

/**
 * The notice of an off-screen outcome (CHORE-685 R6, R12): one chip per outermost send, and for a finished reply one sound
 * and one system notification. A failed or stopped reply posts its chip only: no sound and no system notification.
 */

// The sends whose reply already sounded, keyed by the caller's signal, so the composer's own `playMessage` chime does not
// sound a second time for the same reply.
const chimedFor = new WeakSet<AbortSignal>()

/** Whether the notice already sounded for the send that was started with this signal. */
export function hasChimedFor(signal: AbortSignal | undefined): boolean {
    return signal !== undefined && chimedFor.has(signal)
}

// The sends that ended failed or stopped, keyed by the caller's signal: such a reply plays no sound at all, so the composer's
// own `playMessage` chime stays silent for it too.
const silencedFor = new WeakSet<AbortSignal>()

/** Whether the send that was started with this signal ended failed or stopped, so no sound may follow it. */
export function hasSilencedFor(signal: AbortSignal | undefined): boolean {
    return signal !== undefined && silencedFor.has(signal)
}

// The sends that ended failed, a subset of `silencedFor`: the composer plays the error cue for these and none for a stopped one.
const failedFor = new WeakSet<AbortSignal>()

/** Whether the send that was started with this signal ended failed (not stopped). */
export function hasFailedFor(signal: AbortSignal | undefined): boolean {
    return signal !== undefined && failedFor.has(signal)
}

/** Records how a send ended, on screen or off: a failed or stopped one silences the composer's chime, any other outcome does not. */
export function noteReplySound(signal: AbortSignal | undefined, outcome: ReplyOutcome): void {
    if (signal !== undefined && (outcome === 'failed' || outcome === 'stopped')) {
        silencedFor.add(signal)
        if (outcome === 'failed') {
            failedFor.add(signal)
        }
    }
}

/** What `sendChatMain` knows of one finished send. */
export interface ReplySoundFacts {
    completed: boolean
    threw: boolean
    aborted: boolean
    failed: boolean
    silenced: boolean
    chimed: boolean
    playMessage: boolean
}

/**
 * The one sound a send's end makes, from the composer. Stopped plays nothing; a throw or a failed outcome plays the error cue;
 * a reply the notice already sounded (or a silenced one) adds nothing; the `playMessage` chime wins over the receive cue, so one
 * reply never plays both.
 */
export function replySoundFor(facts: ReplySoundFacts): 'chime' | 'receive' | 'error' | null {
    if (facts.aborted) {
        return null
    }
    if (facts.threw || facts.failed) {
        return 'error'
    }
    if (facts.silenced || facts.chimed) {
        return null
    }
    if (facts.playMessage) {
        return 'chime'
    }
    return facts.completed ? 'receive' : null
}

// The avatar code reads the character database and the thumbnail store, so it is loaded where the page runs in the
// Android app rather than imported here: a static import would pull the thumbnail module and what it needs into every
// importer of this one, including a test that mocks only part of the app. Until it has loaded, a notice has no icon.
let avatarCode: typeof NotificationAvatarModule | null = null
let avatarCodeLoad: Promise<void> | null = null

/**
 * Loads the avatar code the reply notice reads. Idempotent: it runs when this module loads with the Android host present,
 * and again for every Android notice, so a notice never waits on it and a failed load is retried. Resolves when the code
 * is available or the load failed.
 */
export function prepareReplyNoticeAvatar(): Promise<void> {
    avatarCodeLoad ??= import('../android/notificationAvatar').then(
        (loaded) => {
            avatarCode = loaded
        },
        (error: unknown) => {
            avatarCodeLoad = null
            console.error('reply notice avatar code failed to load', error)
        },
    )
    return avatarCodeLoad
}

// The Android host injects its bridge before the page's own scripts run, so its presence at load says the avatar code
// is wanted. The transport check is not used here: this module may load inside the import cycle of a module that
// a test replaces, where calling it at load would read the replacement before it is set up.
if (typeof window !== 'undefined' && (window.__risuTaniumHost !== undefined || window.__risuTaniumReplyNotificationsHost !== undefined)) {
    void prepareReplyNoticeAvatar()
}

interface ChatNames {
    /** The character or group the chat belongs to. */
    owner: string
    /** The chat's own name, empty when it has none. */
    chat: string
    /** The owner's avatar location, empty when it has none. */
    ownerImage: string
}

function namesOf(origin: Origin): ChatNames | null {
    const found: { names: ChatNames | null } = { names: null }
    readAt(origin, (ctx) => {
        found.names = {
            owner: ctx.owner.name || language.settingsPage.unnamed,
            chat: ctx.chat.name || '',
            ownerImage: ctx.owner.image ?? '',
        }
    })
    return found.names
}

function playPageChime(): void {
    if (typeof Audio === 'undefined') {
        return
    }
    try {
        void new Audio(sendSound).play().catch(() => {})
    } catch {
        // A page that cannot play audio stays silent; the chip still shows.
    }
}

type ChatOpener = (chaId: string, chatId: string) => Promise<unknown>

let openChat: ChatOpener | null = null

/**
 * Sets what a click on the system notification of a character or group reply opens; until it is set the click only brings
 * the window forward. It is handed in and not imported: this module is in the import graph of `stores.svelte`, and an
 * import from here to the launch module would put the conversation engine into that graph.
 */
export function setReplyNoticeChatOpener(opener: ChatOpener | null): void {
    openChat = opener
}

/**
 * The web Notification of the existing opt-in: silent, because the page chime is the one sound. A click brings the window
 * forward and then runs `open`; a rejection of `open` is logged.
 */
function postWebNotification(title: string, body: string, open: () => Promise<unknown>): void {
    if (!DBState.db.notification || readNotificationStatus() !== 'granted') {
        return
    }
    try {
        const notification = new Notification(title, { body, silent: true })
        notification.onclick = () => {
            window.focus()
            open().catch((error: unknown) => console.error(error))
        }
    } catch {
        // A browser that refuses the constructor shows no system notification; the chip still shows.
    }
}

/** What a finished reply posts on a Windows or Node page. */
export interface FinishedNotice {
    title: string
    sub: string | undefined
    body: string
    /** What a click on the system notification opens. */
    open: () => Promise<unknown>
}

/** The page chime, one information chip and the system notification of the existing opt-in. Not for Android. */
export function announceFinished({ title, sub, body, open }: FinishedNotice): void {
    playPageChime()
    postToast({ kind: 'info', text: title, sub, cue: null })
    postWebNotification(title, body, open)
}

/**
 * The chip, the one sound and the system notification of a finished reply on Android. The page chime plays while the page is
 * visible or when the system notification will not sound; `post` is told whether its notification must be silent.
 */
export function announceFinishedOnAndroid(title: string, sub: string | undefined, post: (silent: boolean) => void): void {
    const visible = isPageVisible()
    const systemSounds = replyNotificationState.optedIn && replyNotificationState.enabled
    if (visible || !systemSounds) {
        playPageChime()
    }
    postToast({ kind: 'info', text: title, sub, cue: null })
    post(visible)
}

/**
 * The v2 notice of a finished reply. The v2 notice names the owner and says nothing of the chat. The avatar is only what
 * the thumbnail memo already holds (undefined, not yet looked up, is no icon): nothing is looked up or waited for here.
 */
function doneNoticeOf(origin: Origin, names: ChatNames, silent: boolean): ReplyNoticeState {
    return {
        v: 2,
        key: replyNotificationKey(origin),
        name: names.owner,
        text: language.replyNoticeText,
        publicTitle: language.replyNoticePublicTitle,
        chaId: origin.chaId,
        chatId: origin.chatId,
        avatar: avatarCode?.notificationAvatarOf(names.ownerImage) ?? null,
        silent,
    }
}

/**
 * The arm payload of the notice native may post for a reply of this chat, as the page would post it itself. Null off
 * Android, on a host that cannot arm, or when the chat's names cannot be read: the send then arms nothing and the page
 * posts as before. The names are read now, so a rename while the request runs shows the old name.
 */
export function nativeNoticeArmOf(origin: Origin): string | null {
    if (!isAndroidTransport() || !hasNativeArmHost()) {
        return null
    }
    void prepareReplyNoticeAvatar()
    const names = namesOf(origin)
    return names === null ? null : buildNativeNoticeArm(doneNoticeOf(origin, names, true))
}

/**
 * Announces how an off-screen send ended. Called once per outermost send, after its registration has ended, so the chat no
 * longer reads as writing when the chip appears. `callerSignal` is the signal the send was started with.
 *
 * One sound per finished reply: the page chime plays while the page is visible, or when the system notification will not
 * sound; otherwise the notification's own channel sound is the one. Either way the signal is recorded, so a `playMessage`
 * chime of the composer adds none.
 *
 * `nativeAnnounced` says the native side already posted the notice of a finished reply (its stamp, result or listing
 * reached this page): the page then posts no system notification and plays no chime of its own, and the signal is
 * recorded as chimed so the composer adds none either. The chip still shows. A failed or stopped outcome is unchanged.
 */
export function announceReply(announcement: ReplyAnnouncement | null, callerSignal: AbortSignal | undefined, nativeAnnounced = false): void {
    if (announcement === null) {
        if (nativeAnnounced && callerSignal !== undefined) {
            chimedFor.add(callerSignal)
        }
        return
    }
    noteReplySound(callerSignal, announcement.outcome)
    const names = namesOf(announcement.origin)
    if (names === null) {
        return
    }
    const sub = names.chat || undefined
    if (announcement.outcome === 'failed') {
        // The error dialog already tells the person, with the detail; a second, untimed toast would only linger behind it.
        if (announcement.dialogRaised) {
            return
        }
        postToast({ kind: 'error', text: fillLang(language.replyFailedElsewhere, { name: names.owner }), sub, cue: null })
        return
    }
    if (announcement.outcome === 'stopped') {
        postToast({ kind: 'warning', text: fillLang(language.replyStoppedElsewhere, { name: names.owner }), sub, cue: null, durationMs: DEFAULT_TOAST_CONFIG.infoMs })
        return
    }
    const title = fillLang(language.replyFinishedElsewhere, { name: names.owner })
    if (nativeAnnounced) {
        postToast({ kind: 'info', text: title, sub, cue: null })
        if (callerSignal !== undefined) {
            chimedFor.add(callerSignal)
        }
        return
    }
    const body = names.chat || names.owner
    if (isAndroidTransport()) {
        void prepareReplyNoticeAvatar()
        announceFinishedOnAndroid(title, sub, (silent) => {
            if (hasReplyStateHost()) {
                notifyReplyState(doneNoticeOf(announcement.origin, names, silent))
            } else {
                notifyReply(replyNotificationKey(announcement.origin), title, body, silent)
            }
        })
    } else {
        const { chaId, chatId } = announcement.origin
        announceFinished({
            title,
            sub,
            body,
            open: async () => { await openChat?.(chaId, chatId) },
        })
    }
    if (callerSignal !== undefined) {
        chimedFor.add(callerSignal)
    }
}
