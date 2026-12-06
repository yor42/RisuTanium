import { showHypaV2Alert } from '../../alert'
import type { Chat, character, groupChat } from '../../storage/database.svelte'
import { DBState, hypaV3ModalOpen } from '../../stores.svelte'
import { chroMemoryOn, legacyEngineFields } from './memoryEngine'

/**
 * Opens the memory panel of the active memory engine for the chat on screen: the ChroMemory or HypaV3 modal, or the
 * HypaV2 alert. The panels read the selected chat, so the caller must have checked that `chat` is the one shown. False
 * when the engine has no panel (none, SupaMemory, Hanurai) and nothing opened.
 */
export function openMemoryPanel(_owner: character | groupChat, chat: Chat): boolean {
    if (chroMemoryOn(DBState.db)) {
        hypaV3ModalOpen.set(true)
        return true
    }
    const legacy = legacyEngineFields(DBState.db)
    if (legacy.hypav2) {
        chat.hypaV2Data ??= { lastMainChunkID: 0, mainChunks: [], chunks: [] }
        showHypaV2Alert()
        return true
    }
    if (legacy.hypaV3) {
        hypaV3ModalOpen.set(true)
        return true
    }
    return false
}
