/**
 * The taps on a stored suggestion card: Apply and Discard. These are the only writers of a suggestion's character, and each
 * runs from a person's tap. Apply classifies the target, rebuilds the card (it applies only a `live` one), applies that same
 * cached object through the sheet's applier, and decides the stored item with the outcome. A decision no person made does
 * not exist: a run that goes live, a peer replacing the item or a wrong character leaves the item pending. Loaded only by
 * dynamic import.
 */
import { getSavedConversation, writeIrisCardOutcome } from '../process/utility/conversations/conversationStore'
import { decidedItem, readIrisCardShapes, type IrisDecision, type PendingIrisItem } from '../process/utility/conversations/irisCards'
import { utilityRunLive } from '../process/utility/utilityRuns.svelte'
import type { IrisApplyDeps, IrisApplyOutcome } from './irisApply'
import { evictIrisCards, holderOf, readIrisCard, storedItemJson } from './irisCardLive'

export type HybridApplyResult =
    | { kind: 'ignored' }
    | { kind: 'not-open' }
    | { kind: 'decided', decision: IrisDecision, outcome: IrisApplyOutcome | null }

export type HybridCardDeps = Partial<IrisApplyDeps> & { requestSave?: () => void, now?: () => number }

/** The cards whose Apply is in flight, by `conversationId|turnId|n`; a second tap on one does nothing. */
const applying = new Set<string>()

function keyOf(conversationId: string, turnId: string, n: number): string {
    return `${conversationId}|${turnId}|${n}`
}

/** Whether Apply of this card is in flight (the card shows busy and cannot be discarded). */
export function isApplyingHybridCard(conversationId: string, turnId: string, n: number): boolean {
    return applying.has(keyOf(conversationId, turnId, n))
}

/** Asks the save loop for a save; it loads on use so this module stays out of the save loop's import graph. */
function requestSaveLater(): void {
    void import('../globalApi.svelte').then((api) => { api.requestSaveNow() }).catch((error: unknown) => {
        console.error('Iris: A save could not be requested:', error)
    })
}

function pendingOf(conversationId: string, turnId: string, n: number): PendingIrisItem | null {
    const turn = getSavedConversation(conversationId)?.turns.find((candidate) => candidate.id === turnId && candidate.role === 'assistant')
    const read = turn === undefined ? null : readIrisCardShapes(turn)
    const shape = read !== null && read.kind === 'items' ? read.items.find((candidate) => candidate.n === n) : undefined
    return shape !== undefined && shape.kind === 'pending' ? shape.item : null
}

/** Writes the decision of one pending item, evicts its cached card and asks for a save. */
function decide(conversationId: string, turnId: string, pending: PendingIrisItem, decision: IrisDecision, expected: string, deps?: HybridCardDeps): boolean {
    const written = writeIrisCardOutcome(conversationId, turnId, pending.n, decidedItem(pending, decision, (deps?.now ?? Date.now)()), expected)
    if (written.ok) {
        evictIrisCards(conversationId, turnId, pending.n)
        ;(deps?.requestSave ?? requestSaveLater)()
    }
    return written.ok
}

/** The decision an applier outcome is stored as; null leaves the item pending (nothing was decided by the person's tap). */
function decisionOf(outcome: IrisApplyOutcome | null): IrisDecision | null {
    if (outcome === null) {
        return 'failed'
    }
    switch (outcome.kind) {
        case 'applied': return 'applied'
        case 'partial': return 'partial'
        case 'stale': return 'stale'
        case 'failed': return 'failed'
        case 'discarded':
        case 'wrong-character':
            return null
    }
}

/**
 * Applies card `n` of a stored turn after the person's tap. Refused as a no-op while this card's Apply is in flight, while a
 * run of the conversation is live, or when the item is not pending. The target is classified first: a gone, trashed, twin or
 * group target settles `unusable`; a holder that is not the selected character answers `not-open` and the card stays pending.
 * Then the card is rebuilt, and only a `live` card is applied, as that same object. `isLive` re-checks the key, the run and the
 * stored item after the applier's awaits, in its synchronous block before the first write.
 */
export async function applyHybridCard(conversationId: string, turnId: string, n: number, deps?: HybridCardDeps): Promise<HybridApplyResult> {
    const key = keyOf(conversationId, turnId, n)
    if (applying.has(key) || utilityRunLive(conversationId)) {
        return { kind: 'ignored' }
    }
    const pending = pendingOf(conversationId, turnId, n)
    const expected = storedItemJson(conversationId, turnId, n)
    if (pending === null || expected === null) {
        return { kind: 'ignored' }
    }
    const holder = holderOf(pending.target.id)
    if (holder.kind === 'gone') {
        return decide(conversationId, turnId, pending, 'unusable', expected, deps) ? { kind: 'decided', decision: 'unusable', outcome: null } : { kind: 'ignored' }
    }
    if (!holder.selected) {
        return { kind: 'not-open' }
    }
    applying.add(key)
    const isLive = (): boolean => applying.has(key) && !utilityRunLive(conversationId) && storedItemJson(conversationId, turnId, n) === expected
    try {
        const read = await readIrisCard(conversationId, turnId, n)
        if (read.kind === 'unusable') {
            return decide(conversationId, turnId, pending, 'unusable', expected, deps) ? { kind: 'decided', decision: 'unusable', outcome: null } : { kind: 'ignored' }
        }
        if (read.kind === 'not-resident') {
            return { kind: 'not-open' }
        }
        if (read.kind !== 'live') {
            return { kind: 'ignored' }
        }
        // A card that needs the person's review is applied only when that same object is ticked: an untick or a rebuilt
        // object (a reload) is refused with the card left pending, never decided.
        const review = await import('./irisReview.svelte')
        if (review.needsReview(read.proposal) && !review.reviewReady(read.proposal)) {
            return { kind: 'ignored' }
        }
        let outcome: IrisApplyOutcome | null = null
        try {
            const { applyIrisProposal } = await import('./irisApply')
            outcome = await applyIrisProposal(read.proposal, isLive, deps?.loadService === undefined ? undefined : { loadService: deps.loadService })
        } catch {
            outcome = null
        }
        if (outcome !== null && outcome.kind === 'wrong-character') {
            return { kind: 'not-open' }
        }
        const decision = decisionOf(outcome)
        if (decision === null) {
            return { kind: 'ignored' }
        }
        return decide(conversationId, turnId, pending, decision, expected, deps) ? { kind: 'decided', decision, outcome } : { kind: 'ignored' }
    } finally {
        applying.delete(key)
    }
}

/**
 * The person's Discard of card `n`: a no-op while that card's Apply is in flight. A card that reads `changed` is decided
 * `stale`, one that reads `unusable` is decided `unusable`, any other `discarded`. No character is touched.
 */
export async function discardHybridCard(conversationId: string, turnId: string, n: number, deps?: HybridCardDeps): Promise<HybridApplyResult> {
    const key = keyOf(conversationId, turnId, n)
    if (applying.has(key)) {
        return { kind: 'ignored' }
    }
    const pending = pendingOf(conversationId, turnId, n)
    const expected = storedItemJson(conversationId, turnId, n)
    if (pending === null || expected === null) {
        return { kind: 'ignored' }
    }
    const read = await readIrisCard(conversationId, turnId, n)
    const decision: IrisDecision = read.kind === 'changed' ? 'stale' : read.kind === 'unusable' ? 'unusable' : 'discarded'
    if (applying.has(key)) {
        return { kind: 'ignored' }
    }
    return decide(conversationId, turnId, pending, decision, expected, deps) ? { kind: 'decided', decision, outcome: null } : { kind: 'ignored' }
}
