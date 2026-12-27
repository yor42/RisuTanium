/**
 * The notice of a finished Hybrid or Utility reply on Windows and Node pages: the chip, chime and system notification of a
 * finished character reply, posted when the conversation is not on screen. Android posts none.
 *
 * Invariants:
 * - Whether the conversation is on screen is read and the notice posted in the same tick as the reply's end: a hidden page
 *   may load no module, so nothing here waits or imports on demand before the notice.
 * - No static import reaches the conversation engine; the end event carries what is read from it.
 */
import { get } from 'svelte/store'
import { language } from '../../../lang'
import { fillLang } from '../../../lang/fill'
import { sideChatLayer } from '../../../lib/SideChat/sideChatLayerState.svelte'
import { utilityOpen, utilityScreenMounts } from '../../../lib/Utility/utilityGate'
import { quickChatCompact } from '../../quickChat/compactController.svelte'
import { pageStorageModeStore } from '../../storage/pageStorageMode'
import { isAndroidTransport } from '../../storage/tauriByteTransport'
import { PlaygroundStore, selectedCharID } from '../../stores.svelte'
import { chatViewShowing, isPageVisible } from '../chatOnScreen.svelte'
import { announceFinished } from '../replyNotice'
import { assistantLabel, findAssistant } from './assistants/assistantModel'
import { getSavedConversation } from './conversations/conversationStore'
import { conversationTitle } from './conversations/conversationTitle'
import { openReplyConversation } from './schedules/conversationOpen'
import { onUtilityReplyEnd, type UtilityReplyEnd } from './utilityReplyEnd'

/**
 * Whether the reply's conversation is on screen: the page is visible, it is the open conversation, and the Quick Chat
 * compact layer, the side-chat layer or the uncovered Utility screen shows it.
 */
function conversationOnScreen(end: UtilityReplyEnd): boolean {
    if (!isPageVisible() || end.openConversationId() !== end.conversationId) {
        return false
    }
    if (quickChatCompact.view.shown || sideChatLayer.shown) {
        return true
    }
    return chatViewShowing() && utilityScreenMounts({
        selectedCharID: get(selectedCharID),
        playground: get(PlaygroundStore),
        utilityOpen: get(utilityOpen),
        pageMode: get(pageStorageModeStore),
    })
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
    if (isAndroidTransport() || conversationOnScreen(end)) {
        return
    }
    const saved = getSavedConversation(end.conversationId)
    const conversation = (saved === undefined ? '' : conversationTitle(saved)) || language.utility.history.untitled
    const conversationId = end.conversationId
    announceFinished({
        title: fillLang(language.replyFinishedElsewhere, { name: speakerOf(end) }),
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
    const stop = (): void => {
        stopListening()
        remove = null
    }
    remove = stop
    return stop
}
