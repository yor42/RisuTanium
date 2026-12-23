import { readAssistantBinding, readImportedFrom, readOnlyReason, readSideChatKey, sameSideChatKey, type Conversation, type ImportedFromRead, type SideChatKey, type SideChatRead } from './conversationModel'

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
    | { kind: 'group', id: string, removed: boolean }
    | { kind: 'general' }
    | { kind: 'unreadable' }

/**
 * What a side chat is about, for display only; null when `read` is not a side chat. `removed` is true when no slot,
 * trashed or not, holds the chaId (character) or the group id (group).
 */
export function sideChatSubjectOfKey(read: SideChatRead, slots: readonly (SideChatSlot | null | undefined)[]): SideChatSubject | null {
    if (read.kind === 'none') {
        return null
    }
    if (read.kind === 'unreadable') {
        return { kind: 'unreadable' }
    }
    if (read.key.k === 'general') {
        return { kind: 'general' }
    }
    const id = read.key.id
    const removed = !slots.some(slot => slot?.chaId === id)
    return read.key.k === 'group' ? { kind: 'group', id, removed } : { kind: 'character', chaId: id, removed }
}

/** What a side chat record is about, for display only; null for a record that is not a side chat. */
export function sideChatSubjectOf(conversation: Conversation, slots: readonly (SideChatSlot | null | undefined)[]): SideChatSubject | null {
    return sideChatSubjectOfKey(readSideChatKey(conversation.record), slots)
}

export type RecordTarget = { kind: 'rule' } | { kind: 'none' } | { kind: 'character', chaId: string }

/**
 * Which character a send's app-data reads are aimed at, from the record alone: a side-chat key decides first (a character
 * key names its character, a group, general or unreadable key names none). Otherwise an Iris-history import of a
 * character's bucket names that character, and a general or unreadable import names none. Only a record that is neither
 * a side chat nor imported follows the selection rule. A character that is a group, trashed or gone resolves to no
 * target where the target is read (`appDataTargetOfChaId`). `targetCleared` (the user's clear of the open side chat's
 * reading) turns a character key into none; every other branch ignores it, so imports and the selection rule are never
 * affected.
 */
export function recordTargetOf(read: SideChatRead, imported: ImportedFromRead, targetCleared: boolean): RecordTarget {
    if (read.kind === 'key') {
        return read.key.k === 'character' && !targetCleared ? { kind: 'character', chaId: read.key.id } : { kind: 'none' }
    }
    if (read.kind === 'unreadable') {
        return { kind: 'none' }
    }
    if (imported.kind === 'entry') {
        return { kind: 'character', chaId: imported.id }
    }
    return imported.kind === 'none' ? { kind: 'rule' } : { kind: 'none' }
}

/** What an Iris history import is about, for display only; the display belongs to the History screen. */
export type IrisHistoryClass =
    | { kind: 'general' }
    | { kind: 'group', id: string }
    | { kind: 'character', chaId: string }
    | { kind: 'removed', chaId: string }
    | { kind: 'unreadable' }

/**
 * The display class of an imported conversation, or null when the record is not an import. A holder slot of type `group`
 * makes a group; `removed` is true when no slot, trashed or not, holds the id (the `sideChatSubjectOf` rule).
 */
export function irisHistoryClassOf(conversation: Conversation, slots: readonly (SideChatSlot | null | undefined)[]): IrisHistoryClass | null {
    const read = readImportedFrom(conversation.record)
    if (read.kind === 'none') {
        return null
    }
    if (read.kind === 'unreadable') {
        return { kind: 'unreadable' }
    }
    if (read.kind === 'general') {
        return { kind: 'general' }
    }
    const holder = slots.find(slot => slot?.chaId === read.id)
    if (holder === undefined || holder === null) {
        return { kind: 'removed', chaId: read.id }
    }
    return holder.type === 'group' ? { kind: 'group', id: read.id } : { kind: 'character', chaId: read.id }
}
