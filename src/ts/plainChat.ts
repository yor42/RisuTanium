import { withdrawChatQuestion, setPlainChatTarget } from './chatOpeningState.svelte'
import { bookmarkListOpen, hypaV3ModalOpen, selectedCharID } from './stores.svelte'

/**
 * Selects no character. The memory dialog reads the selected chat unguarded and the bookmark list would stay
 * over Home, so both close in the same stretch, before the selection moves.
 */
export function selectNothing(): void {
    hypaV3ModalOpen.set(false)
    bookmarkListOpen.set(false)
    selectedCharID.set(-1)
}

/** Makes the chat the plain view's target. It writes nothing to the database. */
export function openPlainChat(chaId: string, chatId: string): void {
    withdrawChatQuestion()
    selectNothing()
    setPlainChatTarget({ chaId, chatId })
}
