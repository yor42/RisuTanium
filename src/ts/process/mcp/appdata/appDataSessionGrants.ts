/**
 * The characters the user let an assistant read for the whole of one conversation, kept in this page's memory only: no
 * persisted member, so a reload empties it. A grant is read only under the assistant and the reads epoch it was made under
 * (the token of the assistant record's last write of its app-data switch); an entry that names another assistant or epoch
 * counts as empty. It also counts the removals of one character's remembered permission, so a yes for this reply given
 * before a removal stops counting. This module imports nothing, so every store may clear it without widening its graph.
 */
interface ConversationGrants {
    readonly assistantId: string
    readonly readsEpoch: string
    readonly chaIds: Set<string>
}

const grants = new Map<string, ConversationGrants>()

/** Records `chaId` for the conversation under `assistantId` and `readsEpoch`; an entry that names another assistant or epoch is replaced, never merged. */
export function recordConversationGrant(conversationId: string, assistantId: string, chaId: string, readsEpoch: string): void {
    if (conversationId === '' || assistantId === '' || chaId === '') {
        return
    }
    const held = grants.get(conversationId)
    if (held !== undefined && held.assistantId === assistantId && held.readsEpoch === readsEpoch) {
        held.chaIds.add(chaId)
        return
    }
    grants.set(conversationId, { assistantId, readsEpoch, chaIds: new Set([chaId]) })
}

/** A copy of the characters granted for the conversation under `assistantId` and `readsEpoch`; empty when there is none or it names another assistant or epoch. */
export function conversationGrantsOf(conversationId: string, assistantId: string, readsEpoch: string): ReadonlySet<string> {
    const held = grants.get(conversationId)
    return held !== undefined && held.assistantId === assistantId && held.readsEpoch === readsEpoch ? new Set(held.chaIds) : new Set()
}

/** How often a removal ended the pair of assistant and character on this page. */
const characterEnds = new Map<string, number>()

const pairKey = (assistantId: string, chaId: string): string => JSON.stringify([assistantId, chaId])

/** The count a permission given now for the pair is made under; a later removal raises it. Never lowered. */
export function characterEndCount(assistantId: string, chaId: string): number {
    return characterEnds.get(pairKey(assistantId, chaId)) ?? 0
}

/** Ends the permissions this page holds for one assistant and character: every conversation's, and every yes made before. */
export function endCharacterGrants(assistantId: string, chaId: string): void {
    characterEnds.set(pairKey(assistantId, chaId), characterEndCount(assistantId, chaId) + 1)
    for (const [conversationId, held] of [...grants]) {
        if (held.assistantId === assistantId) {
            held.chaIds.delete(chaId)
            if (held.chaIds.size === 0) {
                grants.delete(conversationId)
            }
        }
    }
}

/** Ends the grants of one conversation. */
export function clearConversationGrants(conversationId: string): void {
    grants.delete(conversationId)
}

/** Ends the grants of every conversation whose assistant and epoch `keep` does not accept. Only deletes; a `keep` that throws ends that entry's grants. */
export function retainConversationGrants(keep: (assistantId: string, readsEpoch: string) => boolean): void {
    for (const [conversationId, held] of [...grants]) {
        let kept = false
        try {
            kept = keep(held.assistantId, held.readsEpoch)
        } catch {
            kept = false
        }
        if (!kept) {
            grants.delete(conversationId)
        }
    }
}

/** Ends the grants of every conversation made under `assistantId`. */
export function clearAssistantConversationGrants(assistantId: string): void {
    for (const [conversationId, held] of [...grants]) {
        if (held.assistantId === assistantId) {
            grants.delete(conversationId)
        }
    }
}
