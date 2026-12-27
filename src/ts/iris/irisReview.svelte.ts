/**
 * What the user did with one card that needs review (a script card, or a field card that changes the background
 * embedding): which long changes were opened in full and whether the confirmation box is ticked. The record is keyed by
 * the frozen proposal and only the card's own controls, or the user's auto-approve choice, write it. Apply reads and consumes it, so nothing outside this
 * module can assert a confirmation and a proposal object is applied at most once. The record lives in page memory only.
 */
import { escapeForApproval } from '../process/mcp/risuaccess/writeApproval'
import { IRIS_CARD_COLLAPSE_OVER } from './irisCardClip'
import { isListProposal } from './irisListKind'
import type { IrisOwnedProposal } from './irisOwnedKind'
import type { IrisAnyProposal } from './irisProposal'
import { isScriptProposal } from './irisScriptKind'

/** What a review record can be kept for: a character's proposal, or an owned one (a module card that changes the background embedding). */
type Reviewed = IrisAnyProposal | IrisOwnedProposal

/** `auto`: the user's "auto-approve everything" stands in for the review, so nothing has to be opened. */
type ReviewRecord = { opened: Record<string, true>, ticked: boolean, auto?: true }

const BACKGROUND_PATH = 'backgroundHTML'

/** The Studio field path of a module's background embedding; the review is opened and checked under it. */
export const MODULE_BACKGROUND_PATH = 'backgroundEmbedding'

const records = new WeakMap<Reviewed, ReviewRecord>()

/** An owned proposal owns an `owner`; no character proposal does. */
function isOwned(p: Reviewed): p is IrisOwnedProposal {
    return 'owner' in p
}

/** The texts an owned proposal sets as the module's background embedding. */
function backgroundTexts(p: IrisOwnedProposal): string[] {
    const found: string[] = []
    for (const change of p.changes) {
        if (change.kind === 'field' && change.path === MODULE_BACKGROUND_PATH) {
            found.push(String(change.after))
        }
    }
    return found
}

/** Whether `p` must be reviewed before it applies: every script, and every field or module proposal that changes the background embedding. */
export function needsReview(p: Reviewed): boolean {
    if (isOwned(p)) {
        return backgroundTexts(p).length > 0
    }
    if (isScriptProposal(p)) {
        return true
    }
    return !isListProposal(p) && p.changes.some((change) => change.path === BACKGROUND_PATH)
}

/** Every change whose default display leaves something out must have been opened in full. */
function unlocked(p: Reviewed, record: ReviewRecord): boolean {
    if (record.auto === true) {
        return true
    }
    if (isOwned(p)) {
        return backgroundTexts(p).every((text) => escapeForApproval(text, { singleLine: false }).length <= IRIS_CARD_COLLAPSE_OVER || record.opened[MODULE_BACKGROUND_PATH] === true)
    }
    if (isScriptProposal(p)) {
        return p.changes.every((change) => !change.view.long || record.opened[change.id] === true)
    }
    if (isListProposal(p)) {
        return true
    }
    return p.changes.every((change) =>
        change.path !== BACKGROUND_PATH
        || escapeForApproval(change.after, { singleLine: false }).length <= IRIS_CARD_COLLAPSE_OVER
        || record.opened[BACKGROUND_PATH] === true)
}

/** Creates the record of `p` when it needs review and has none. Call it from a component's script, never from a template or a derived. */
export function createReview(p: Reviewed): void {
    if (needsReview(p) && !records.has(p)) {
        const record: ReviewRecord = $state({ opened: {}, ticked: false })
        records.set(p, record)
    }
}

/** Stands in for the review of `p`. Called only while a card is applied under the user's "auto-approve everything" (MC-17073). */
export function approveReview(p: Reviewed): void {
    if (needsReview(p)) {
        records.set(p, { opened: {}, ticked: true, auto: true })
    }
}

/** Marks the change `id` of `p` (a script change id, or the field path) as opened in full. The mark stays. */
export function markFullOpened(p: Reviewed, id: string): void {
    const record = records.get(p)
    if (record === undefined) {
        return
    }
    let known = false
    if (isOwned(p)) {
        known = id === MODULE_BACKGROUND_PATH && backgroundTexts(p).length > 0
    } else if (isScriptProposal(p)) {
        known = p.changes.some((change) => change.id === id)
    } else if (!isListProposal(p)) {
        known = p.changes.some((change) => change.path === id)
    }
    if (known) {
        record.opened[id] = true
    }
}

/** Sets the confirmation box. Ticking is refused while a long change is unopened; unticking is always allowed. */
export function setTicked(p: Reviewed, on: boolean): boolean {
    const record = records.get(p)
    if (record === undefined || (on && !unlocked(p, record))) {
        return false
    }
    record.ticked = on
    return true
}

/** Whether the confirmation box can be ticked now. Read-only; it never creates a record. */
export function reviewUnlocked(p: Reviewed): boolean {
    const record = records.get(p)
    return record !== undefined && unlocked(p, record)
}

/** Whether the box is ticked and unlocked. Read-only and tracking; it never creates a record. */
export function reviewReady(p: Reviewed): boolean {
    const record = records.get(p)
    return record !== undefined && record.ticked && unlocked(p, record)
}

/** Whether the box is ticked, for the card's checkbox. Read-only and tracking. */
export function reviewTicked(p: Reviewed): boolean {
    return records.get(p)?.ticked === true
}

/** Whether `id` was opened in full, for the card. Read-only and tracking. */
export function changeOpened(p: Reviewed, id: string): boolean {
    return records.get(p)?.opened[id] === true
}

/** Reads and removes the record of `p`: true only when it was ticked and unlocked. A second call is false. */
export function takeReviewConfirmation(p: Reviewed): boolean {
    const record = records.get(p)
    records.delete(p)
    return record !== undefined && record.ticked && unlocked(p, record)
}
