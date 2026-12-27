/**
 * The notice of a finished Hybrid or Utility reply: the chip, chime and system notification of a finished character reply,
 * posted when the conversation is not on screen. On Android the notification goes away when the conversation is on screen
 * again, also one that an earlier process posted.
 *
 * Invariants:
 * - Whether the conversation is on screen is read and the notice posted in the same tick as the reply's end: a hidden page
 *   may load no module, so nothing here waits or imports on demand before the notice.
 * - No static import reaches the conversation engine; the end event carries what is read from it.
 */
import { language } from '../../../lang'
import { fillLang } from '../../../lang/fill'
import { cancelReplyNotification, conversationNotificationKey, notifyReplyState } from '../../android/replyNotifications.svelte'
import { isAndroidTransport } from '../../storage/tauriByteTransport'
import { announceFinished, announceFinishedOnAndroid } from '../replyNotice'
import { assistantLabel, findAssistant } from './assistants/assistantModel'
import { getSavedConversation } from './conversations/conversationStore'
import { conversationTitle } from './conversations/conversationTitle'
import { openReplyConversation } from './schedules/conversationOpen'
import { openConversationShowing, watchShownConversation } from './utilityOnScreen.svelte'
import { onUtilityReplyEnd, type UtilityReplyEnd } from './utilityReplyEnd'

/** Whether the reply's conversation is on screen: it is the open conversation, and that one can be seen. */
function conversationOnScreen(end: UtilityReplyEnd): boolean {
    return openConversationShowing() && end.openConversationId() === end.conversationId
}

/** The assistant's name, or the mode's when the conversation has none that can be read. */
function speakerOf(end: UtilityReplyEnd): string {
    const assistant = end.assistantId === null ? undefined : findAssistant(end.assistantId)
    if (assistant !== undefined) {
        return assistantLabel(assistant)
    }
    return end.mode === 'hybrid' ? language.utility.titleHybrid : language.utility.title
}

function onReplyEnd(end: UtilityReplyEnd): void {
    if (conversationOnScreen(end)) {
        return
    }
    const saved = getSavedConversation(end.conversationId)
    const conversation = (saved === undefined ? '' : conversationTitle(saved)) || language.utility.history.untitled
    const conversationId = end.conversationId
    const name = speakerOf(end)
    const title = fillLang(language.replyFinishedElsewhere, { name })
    if (isAndroidTransport()) {
        // The notification never carries the conversation's title: it is made from what the person wrote.
        announceFinishedOnAndroid(title, conversation, (silent) => notifyReplyState({
            v: 2,
            key: conversationNotificationKey(conversationId),
            name,
            text: language.replyNoticeText,
            publicTitle: language.replyNoticePublicTitle,
            conversationId,
            avatar: null,
            silent,
        }))
        return
    }
    announceFinished({
        title,
        sub: conversation,
        body: conversation,
        open: () => openReplyConversation(conversationId),
    })
}

let remove: (() => void) | null = null

/** Starts posting the notices. Idempotent; the returned function stops them. */
export function installUtilityReplyNotices(): () => void {
    if (remove !== null) {
        return remove
    }
    const stopListening = onUtilityReplyEnd(onReplyEnd)
    const stopWatching = isAndroidTransport()
        ? watchShownConversation((conversationId) => cancelReplyNotification(conversationNotificationKey(conversationId)))
        : () => { }
    const stop = (): void => {
        stopListening()
        stopWatching()
        remove = null
    }
    remove = stop
    return stop
}
