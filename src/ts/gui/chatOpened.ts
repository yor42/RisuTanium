import { get } from 'svelte/store'
import { chatSurface } from '../../lib/ChatScreens/chatSurface.svelte'
import { isColdChat } from '../process/coldstorageData'
import { getDatabase } from '../storage/database.svelte'
import { selectedCharID } from '../stores.svelte'
import { anyRunWaiting } from './rowBodySettle'

/** The message lists of the classic screen and of the shell. */
const MESSAGE_LIST_SELECTOR = '[data-part="chat-messages"], [data-part="chat-message-list"]'

/** True once the selected chat shows its messages and no message body is still waiting for a result. */
export function chatOpened(): boolean {
    if (anyRunWaiting()) {
        return false
    }
    if (document.querySelector(MESSAGE_LIST_SELECTOR) === null || chatSurface.hidden) {
        return false
    }
    const character = getDatabase().characters?.[get(selectedCharID)]
    return !!character && !isColdChat(character.chats?.[character.chatPage])
}
