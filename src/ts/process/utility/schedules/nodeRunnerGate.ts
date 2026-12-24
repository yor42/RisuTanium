/**
 * The holder of the Node schedule gate: whether the server this page loaded from has a paired schedule runner. It imports
 * nothing, so every reader may import it statically and `bootstrap.ts` settles it from the server's caps before the store2 boot
 * can set the page mode.
 *
 * The answer is read once per page life. The first settle wins; a pairing change shows at the next page load. A reader that
 * rejects settles the gate closed, so an unreachable or older server never opens it.
 */

let settled = false
let loading: Promise<void> | null = null
let testOverride: boolean | null = null

/** Whether the gate is open: the test seam when set, else the settled answer. Closed until `loadNodeRunnerGate` settles open. */
export function nodeRunnerGateOpen(): boolean {
    return testOverride ?? settled
}

/**
 * Settles the gate once from `read`. Later calls return the same promise and never read again. It never rejects: a failing
 * reader leaves the gate closed.
 */
export function loadNodeRunnerGate(read: () => Promise<{ scheduleRunner: boolean }>): Promise<void> {
    loading ??= Promise.resolve().then(read).then((caps) => {
        settled = caps.scheduleRunner === true
    }, () => {
        settled = false
    })
    return loading
}

/** Test seam: forces the answer (`null` restores the settled one). */
export function setNodeRunnerGateForTests(open: boolean | null): void {
    testOverride = open
}

/** Test seam: forgets the settled answer and the override so the next `loadNodeRunnerGate` reads again. */
export function resetNodeRunnerGateForTests(): void {
    settled = false
    loading = null
    testOverride = null
}
