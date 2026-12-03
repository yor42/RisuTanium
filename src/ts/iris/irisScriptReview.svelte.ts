/**
 * What the user did with one script card: which long changes were opened in full and whether the confirmation box is
 * ticked. The record is keyed by the frozen proposal and only the card's own controls write it. Apply reads and
 * consumes it, so nothing outside this module can assert a confirmation and a proposal object is applied at most once.
 */
import type { IrisScriptProposal } from './irisScriptKind'

type ReviewRecord = { opened: Record<string, true>, ticked: boolean }

const records = new WeakMap<IrisScriptProposal, ReviewRecord>()

/** Every change whose default display leaves something out must have been opened in full. */
function unlocked(p: IrisScriptProposal, record: ReviewRecord): boolean {
    return p.changes.every((change) => !change.view.long || record.opened[change.id] === true)
}

/** Creates the record of `p` when it has none. Call it from a component's script, never from a template or a derived. */
export function createScriptReview(p: IrisScriptProposal): void {
    if (!records.has(p)) {
        const record: ReviewRecord = $state({ opened: {}, ticked: false })
        records.set(p, record)
    }
}

/** Marks the change `changeId` of `p` as opened in full. The mark stays. */
export function markFullOpened(p: IrisScriptProposal, changeId: string): void {
    const record = records.get(p)
    if (record !== undefined && p.changes.some((change) => change.id === changeId)) {
        record.opened[changeId] = true
    }
}

/** Sets the confirmation box. Ticking is refused while a long change is unopened; unticking is always allowed. */
export function setTicked(p: IrisScriptProposal, on: boolean): boolean {
    const record = records.get(p)
    if (record === undefined || (on && !unlocked(p, record))) {
        return false
    }
    record.ticked = on
    return true
}

/** Whether the confirmation box can be ticked now. Read-only; it never creates a record. */
export function scriptReviewUnlocked(p: IrisScriptProposal): boolean {
    const record = records.get(p)
    return record !== undefined && unlocked(p, record)
}

/** Whether the box is ticked and unlocked. Read-only and tracking; it never creates a record. */
export function scriptReviewReady(p: IrisScriptProposal): boolean {
    const record = records.get(p)
    return record !== undefined && record.ticked && unlocked(p, record)
}

/** Whether the box is ticked, for the card's checkbox. Read-only and tracking. */
export function scriptReviewTicked(p: IrisScriptProposal): boolean {
    return records.get(p)?.ticked === true
}

/** Whether `changeId` was opened in full, for the card. Read-only and tracking. */
export function scriptChangeOpened(p: IrisScriptProposal, changeId: string): boolean {
    return records.get(p)?.opened[changeId] === true
}

/** Reads and removes the record of `p`: true only when it was ticked and unlocked. A second call is false. */
export function takeScriptConfirmation(p: IrisScriptProposal): boolean {
    const record = records.get(p)
    records.delete(p)
    return record !== undefined && record.ticked && unlocked(p, record)
}
