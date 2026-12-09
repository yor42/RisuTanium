import { writeLiveCharacter } from '../liveCharacterWrite'
import type { Chat } from '../storage/database.svelte'
import { isArchivedChat } from './chatListModel'

/**
 * Binding one persona to several chats of one character at once (the sidebar's select mode).
 *
 * An archived chat is a placeholder whose messages are not loaded: it is never read for its binding and never written, so
 * it is neither counted nor changed. `personaId === ''` is the default persona, which is stored as an empty binding exactly
 * as the single-chat picker stores it.
 */

export type BulkPersonaMode = 'replace' | 'keep'

export interface BulkPersonaPlan {
    /** The chats that can take a binding: not archived. */
    eligible: Chat[]
    /** Picked chats left out because they are archived. */
    archived: number
    /** Eligible chats bound to a persona other than the target; the number the replace question names. */
    other: number
}

function otherBinding(chat: Chat, personaId: string): boolean {
    return !!chat.bindedPersona && chat.bindedPersona !== personaId
}

export function planBulkPersona(chats: readonly Chat[], personaId: string): BulkPersonaPlan {
    const eligible: Chat[] = []
    let archived = 0
    let other = 0
    for (const chat of chats) {
        if (isArchivedChat(chat)) {
            archived++
            continue
        }
        eligible.push(chat)
        if (otherBinding(chat, personaId)) {
            other++
        }
    }
    return { eligible, archived, other }
}

export interface BulkPersonaResult {
    /** Chats whose binding changed. */
    bound: number
    /** Chats with another persona that `keep` left as they were. */
    kept: number
    /** Picked chats left out because they are archived. */
    archived: number
}

function liveChat(chats: Chat[], picked: Chat): Chat | undefined {
    if (chats.includes(picked)) {
        return picked
    }
    if (!picked.id) {
        return undefined
    }
    const sharing = chats.filter((chat) => chat?.id === picked.id)
    return sharing.length === 1 ? sharing[0] : undefined
}

/**
 * Applies the binding to the live chats of the character `chaId`, looked up again now, and marks the character once.
 * `replace` rebinds every eligible chat; `keep` binds only chats with no binding. Marks the character even when nothing changed (a
 * write that lands is always marked); returns null, writing and marking nothing, when the character is gone or archived.
 */
export function applyBulkPersona(chaId: string, chats: readonly Chat[], personaId: string, mode: BulkPersonaMode): BulkPersonaResult | null {
    const result: BulkPersonaResult = { bound: 0, kept: 0, archived: 0 }
    const landed = writeLiveCharacter(chaId, (owner) => {
        if (!Array.isArray(owner.chats)) {
            return
        }
        for (const picked of chats) {
            const live = liveChat(owner.chats, picked)
            if (!live || isArchivedChat(live)) {
                result.archived++
                continue
            }
            if ((live.bindedPersona ?? '') === personaId) {
                continue
            }
            if (mode === 'keep' && otherBinding(live, personaId)) {
                result.kept++
                continue
            }
            live.bindedPersona = personaId
            result.bound++
        }
    })
    return landed ? result : null
}
