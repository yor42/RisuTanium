/**
 * Raised by each Undo of a card. An Undo writes no conversation, so a card list reads this to look at the live values again.
 */
let raised = $state(0)

export function irisUndoSignal(): number {
    return raised
}

export function raiseIrisUndoSignal(): void {
    raised += 1
}
