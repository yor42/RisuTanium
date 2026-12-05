/**
 * "Allow this server for the rest of this conversation" (MC-7197): the same grant for a Utility or Hybrid conversation,
 * held per (active conversation key, server url) and only for a run whose `toolLoop.conversation` carries that key. Module
 * memory only, so a restart clears it, and any change of the active conversation (New, leaving it, none) drops every grant.
 * Kept free of the stores and the database so the restore's clear can reach it without loading either.
 */
let activeConversationKey: string | null = null
let conversationUrls = new Set<string>()

/** Records which conversation is active (null for none). Any change drops every conversation server grant. */
export function noteActiveConversation(key: string | null): void {
    if (key !== activeConversationKey) {
        activeConversationKey = key
        conversationUrls = new Set<string>()
    }
}

/** Drops every conversation server grant and keeps the active conversation key (a restore ends them without leaving the conversation). */
export function clearServerConversationGrants(): void {
    conversationUrls = new Set<string>()
}

/** Whether a conversation server grant may be offered or honoured for `key`: it must be the active conversation now. */
export function isActiveConversation(key: string | null): key is string {
    return key !== null && key === activeConversationKey
}

export function hasServerConversationGrant(key: string | null, url: string): boolean {
    return isActiveConversation(key) && conversationUrls.has(url)
}

/** Grants `url` for the active conversation; false, with nothing recorded, when `key` is not the active conversation. */
export function addServerConversationGrant(key: string | null, url: string): boolean {
    if (!isActiveConversation(key)) {
        return false
    }
    conversationUrls.add(url)
    return true
}

export function resetServerConversationGrantsForTests(): void {
    activeConversationKey = null
    conversationUrls = new Set<string>()
}
