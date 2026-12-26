/**
 * The reads another page switched off that this page has not applied yet: pairs of assistant and reads epoch. While this
 * page waits to take a peer's tree, a pair that is ended gives no new run app data, stops the running ones and drops the
 * conversation permissions made under it. The pairs are a set replaced on each comparison and emptied once the store's
 * tree is this page's own again; the count of each pair is never lowered, so a run or permission made before an end does
 * not come back when the set is emptied. Kept in this page's memory only.
 */
import { readAssistants } from '../../utility/assistants/assistantRead'
import { retainConversationGrants } from './appDataSessionGrants'

let ended = new Set<string>()
const counts = new Map<string, number>()

const pairKey = (assistantId: string, readsEpoch: string): string => JSON.stringify([assistantId, readsEpoch])

/** The reads epoch of every assistant of `stored` that is readable and reading; an unreadable list gives none. */
function readingOf(stored: unknown): Map<string, string> {
    const reading = new Map<string, string>()
    for (const view of readAssistants(stored)) {
        if (view.readable && view.readsAppData && view.id !== null && view.readsEpoch !== null) {
            reading.set(view.id, view.readsEpoch)
        }
    }
    return reading
}

/**
 * Compares the stored assistant list this page acknowledged with the peer's: a pair the base holds as reading and the peer
 * does not hold as reading under the same epoch is ended. A pair new to the set raises its count and drops the
 * conversation permissions made under it.
 */
export function notePeerReads(base: unknown, peer: unknown): void {
    const peerReading = readingOf(peer)
    const next = new Set<string>()
    for (const [assistantId, readsEpoch] of readingOf(base)) {
        if (peerReading.get(assistantId) === readsEpoch) {
            continue
        }
        const key = pairKey(assistantId, readsEpoch)
        next.add(key)
        if (!ended.has(key)) {
            counts.set(key, (counts.get(key) ?? 0) + 1)
            retainConversationGrants((id, epoch) => id !== assistantId || epoch !== readsEpoch)
        }
    }
    ended = next
}

/** Whether a peer's waiting change ends the reading of `assistantId` under `readsEpoch`. */
export function readsEndedByPeer(assistantId: string, readsEpoch: string | null): boolean {
    return readsEpoch !== null && ended.has(pairKey(assistantId, readsEpoch))
}

/** How often a peer's change ended the pair on this page; never lowered. */
export function readsEndCount(assistantId: string, readsEpoch: string): number {
    return counts.get(pairKey(assistantId, readsEpoch)) ?? 0
}

/** The store's tree is this page's own again: no pair is ended. */
export function peerReadsSettled(): void {
    ended = new Set()
}

/** Forgets the pairs and their counts between tests. */
export function resetPeerReadsForTests(): void {
    ended = new Set()
    counts.clear()
}
