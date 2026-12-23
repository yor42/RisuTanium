import { language } from '../../lang'
import { compactLayerShown } from '../../ts/quickChat/compactLayer'
import type { SideChatKey } from '../../ts/process/utility/conversations/conversationModel'
import { showSideChatLayer } from './sideChatLayerState.svelte'

/** What an entry answers: the layer is shown, the discard ask was declined, or nothing could be opened. */
export type SideChatEntryResult = 'opened' | 'declined' | 'refused'

/** A character slot as far as an entry looks at it. */
export interface SideChatEntrySlot {
    type?: string
    chaId?: string
}

/** The key of the side chat an open chat slot names: a group slot a group key, any other slot with an id a character key, else null. */
export function sideChatKeyOfEntry(entry: SideChatEntrySlot | null | undefined): SideChatKey | null {
    if (entry === undefined || entry === null || typeof entry.chaId !== 'string' || entry.chaId === '') {
        return null
    }
    return entry.type === 'group' ? { k: 'group', id: entry.chaId } : { k: 'character', id: entry.chaId }
}

// The engine and the assistant model load on the tap: the app shell, the chat button and Home import this leaf eagerly.
async function loadEngine() {
    return import('../../ts/process/utility/utilityConversation.svelte')
}

/**
 * Opens the side chat of `key` with the side-chat assistant and shows the layer. Never writes the selection. A side chat
 * that is already open for the key and that assistant is only shown: no engine call, so an earlier or read-only record the
 * user opened, a parked send and the reading clear all stay. Anything else goes through the engine with its discard ask.
 */
export async function openSideChatEntry(key: SideChatKey): Promise<SideChatEntryResult> {
    if (compactLayerShown()) {
        return 'refused'
    }
    const { alertNormal, alertConfirm } = await import('../../ts/alert')
    const { sideChatAssistant } = await import('../../ts/process/utility/assistants/assistantModel')
    const assistant = sideChatAssistant()
    if (assistant === undefined) {
        alertNormal(language.utility.sideChatNoAssistant)
        return 'refused'
    }
    const engine = await loadEngine()
    const { sameSideChatKey } = await import('../../ts/process/utility/conversations/conversationModel')
    const open = engine.getUtilitySideChat()
    if (open.kind === 'key' && sameSideChatKey(open.key, key) && engine.utilityConversation.assistantId === assistant.id) {
        showSideChatLayer()
        return 'opened'
    }
    const result = await engine.openSideChat(key, assistant.id, () => alertConfirm(language.utility.history.leaveConfirm))
    if (result === 'opened') {
        showSideChatLayer()
    } else if (result === 'refused' && !engine.utilityConversation.preparing) {
        alertNormal(language.utility.sideChatNoAssistant)
    }
    return result
}

/** The chat button: the side chat of the open character or group. Nothing opens when no chat slot is open. */
export async function openChatSideChat(): Promise<SideChatEntryResult> {
    const { DBState, selIdState } = await import('../../ts/stores.svelte')
    const key = sideChatKeyOfEntry(DBState.db.characters?.[selIdState.selId])
    return key === null ? 'refused' : openSideChatEntry(key)
}

/** The Home button: the general side chat. */
export function openGeneralSideChat(): Promise<SideChatEntryResult> {
    return openSideChatEntry({ k: 'general' })
}

/** History: opens the saved side chat record `id` and shows the layer on success. */
export async function openSideChatRecord(id: string): Promise<'opened' | 'declined' | 'unavailable'> {
    const engine = await loadEngine()
    const { alertConfirm } = await import('../../ts/alert')
    const result = await engine.openUtilityConversation(id, () => alertConfirm(language.utility.history.leaveConfirm))
    if (result === 'opened') {
        showSideChatLayer()
    }
    return result
}
