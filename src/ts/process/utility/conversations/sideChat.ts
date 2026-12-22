import { readAssistantBinding, readOnlyReason, readSideChatKey, sameSideChatKey, type Conversation, type SideChatKey, type SideChatRead } from './conversationModel'

/**
 * Pure side-chat rules over conversation lists. No DBState and no writes: the callers pass the list and the slots.
 * A record is a side chat when its key member is present (`isSideChatRecord`); readability only decides which side chat
 * it is. A record whose key cannot be read is never found, never "earlier" and has no target.
 */

/** A character slot as far as the display facts look at it: a trashed or purged holder still keeps the record listed. */
export interface SideChatSlot {
    type?: string
    chaId?: string
}

/**
 * The side chat of (`key`, `assistantId`) that opens: the newest by list position among the records with a readable
 * equal key, bound to `assistantId` and runnable. `createdAt` is never compared.
 */
export function findSideChatIn(list: readonly Conversation[], key: SideChatKey, assistantId: string): Conversation | undefined {
    let found: Conversation | undefined
    for (const conversation of list) {
        const read = readSideChatKey(conversation.record)
        if (read.kind !== 'key' || !sameSideChatKey(read.key, key)) {
            continue
        }
        const binding = readAssistantBinding(conversation.record)
        if (binding.kind !== 'bound' || binding.id !== assistantId || readOnlyReason(conversation) !== null) {
            continue
        }
        found = conversation
    }
    return found
}

/** The ids of the readable-keyed side chats that are not the one `findSideChatIn` returns for their (key, assistant) pair. */
export function earlierSideChatIds(list: readonly Conversation[]): string[] {
    const earlier: string[] = []
    for (const conversation of list) {
        const read = readSideChatKey(conversation.record)
        if (read.kind !== 'key') {
            continue
        }
        const binding = readAssistantBinding(conversation.record)
        const current = binding.kind === 'bound' ? findSideChatIn(list, read.key, binding.id) : undefined
        if (current?.id !== conversation.id) {
            earlier.push(conversation.id)
        }
    }
    return earlier
}

export type SideChatSubject =
    | { kind: 'character', chaId: string, removed: boolean }
    | { kind: 'group', id: string }
    | { kind: 'general' }
    | { kind: 'unreadable' }

/** What a side chat is about, for display only; null for a record that is not a side chat. `removed` is true when no slot, trashed or not, holds the chaId. */
export function sideChatSubjectOf(conversation: Conversation, slots: readonly (SideChatSlot | null | undefined)[]): SideChatSubject | null {
    const read = readSideChatKey(conversation.record)
    if (read.kind === 'none') {
        return null
    }
    if (read.kind === 'unreadable') {
        return { kind: 'unreadable' }
    }
    if (read.key.k === 'general') {
        return { kind: 'general' }
    }
    if (read.key.k === 'group') {
        return { kind: 'group', id: read.key.id }
    }
    const chaId = read.key.id
    return { kind: 'character', chaId, removed: !slots.some(slot => slot?.chaId === chaId) }
}

export type RecordTarget = { kind: 'rule' } | { kind: 'none' } | { kind: 'character', chaId: string }

/**
 * Which character a send's app-data reads are aimed at, from the record alone: a character key names its character, a
 * group, general or unreadable key names none, and an Iris-history record names none either. Only a record that is
 * neither a side chat nor imported follows the selection rule.
 */
export function recordTargetOf(read: SideChatRead, importedFromPresent: boolean): RecordTarget {
    if (read.kind === 'key') {
        return read.key.k === 'character' ? { kind: 'character', chaId: read.key.id } : { kind: 'none' }
    }
    if (read.kind === 'unreadable' || importedFromPresent) {
        return { kind: 'none' }
    }
    return { kind: 'rule' }
}
