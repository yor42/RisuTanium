/**
 * What the user did with one card that needs review (a script card, or a field card that changes the background
 * embedding): which long changes were opened in full and whether the confirmation box is ticked. The record is keyed by
 * the frozen proposal and only the card's own controls write it. Apply reads and consumes it, so nothing outside this
 * module can assert a confirmation and a proposal object is applied at most once. The record lives in page memory only.
 */
import { escapeForApproval } from '../process/mcp/risuaccess/writeApproval'
import { IRIS_CARD_COLLAPSE_OVER } from './irisCardClip'
import { isListProposal } from './irisListKind'
import type { IrisAnyProposal } from './irisProposal'
import { isScriptProposal } from './irisScriptKind'

type ReviewRecord = { opened: Record<string, true>, ticked: boolean }

const BACKGROUND_PATH = 'backgroundHTML'

const records = new WeakMap<IrisAnyProposal, ReviewRecord>()

/** Whether `p` must be reviewed before it applies: every script, and every field proposal that changes the background embedding. */
export function needsReview(p: IrisAnyProposal): boolean {
    if (isScriptProposal(p)) {
        return true
    }
    return !isListProposal(p) && p.changes.some((change) => change.path === BACKGROUND_PATH)
}

/** Every change whose default display leaves something out must have been opened in full. */
function unlocked(p: IrisAnyProposal, record: ReviewRecord): boolean {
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
export function createReview(p: IrisAnyProposal): void {
    if (needsReview(p) && !records.has(p)) {
        const record: ReviewRecord = $state({ opened: {}, ticked: false })
        records.set(p, record)
    }
}

/** Marks the change `id` of `p` (a script change id, or the field path) as opened in full. The mark stays. */
export function markFullOpened(p: IrisAnyProposal, id: string): void {
    const record = records.get(p)
    if (record === undefined) {
        return
    }
    let known = false
    if (isScriptProposal(p)) {
        known = p.changes.some((change) => change.id === id)
    } else if (!isListProposal(p)) {
        known = p.changes.some((change) => change.path === id)
    }
    if (known) {
        record.opened[id] = true
    }
}

/** Sets the confirmation box. Ticking is refused while a long change is unopened; unticking is always allowed. */
export function setTicked(p: IrisAnyProposal, on: boolean): boolean {
    const record = records.get(p)
    if (record === undefined || (on && !unlocked(p, record))) {
        return false
    }
    record.ticked = on
    return true
}

/** Whether the confirmation box can be ticked now. Read-only; it never creates a record. */
export function reviewUnlocked(p: IrisAnyProposal): boolean {
    const record = records.get(p)
    return record !== undefined && unlocked(p, record)
}

/** Whether the box is ticked and unlocked. Read-only and tracking; it never creates a record. */
export function reviewReady(p: IrisAnyProposal): boolean {
    const record = records.get(p)
    return record !== undefined && record.ticked && unlocked(p, record)
}

/** Whether the box is ticked, for the card's checkbox. Read-only and tracking. */
export function reviewTicked(p: IrisAnyProposal): boolean {
    return records.get(p)?.ticked === true
}

/** Whether `id` was opened in full, for the card. Read-only and tracking. */
export function changeOpened(p: IrisAnyProposal, id: string): boolean {
    return records.get(p)?.opened[id] === true
}

/** Reads and removes the record of `p`: true only when it was ticked and unlocked. A second call is false. */
export function takeReviewConfirmation(p: IrisAnyProposal): boolean {
    const record = records.get(p)
    records.delete(p)
    return record !== undefined && record.ticked && unlocked(p, record)
}
