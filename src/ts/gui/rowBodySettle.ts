/**
 * What chat message bodies are still waiting for, in two separate kinds. Rows of the legacy chat list wait for
 * their first rendered markup: a row's ChatBody reports once through `noteRowBodyRendered`, and a removed row is
 * dropped through `forgetRows`. Every ChatBody also holds an open run wait while its latest run has no result
 * (`takeRunWait`). Nothing here touches the document, so ChatBody can import it without adopting any sheet.
 */

interface RowWait {
    pending: Set<Element>
    settled: boolean
    onSettled: () => void
}

const waitsOf = new WeakMap<Element, Set<RowWait>>()
let openWaits = 0

function close(wait: RowWait): void {
    wait.settled = true
    openWaits--
    for (const row of wait.pending) {
        waitsOf.get(row)?.delete(wait)
    }
    wait.pending.clear()
}

function drop(row: Element): void {
    const waits = waitsOf.get(row)
    if (!waits) {
        return
    }
    waitsOf.delete(row)
    for (const wait of waits) {
        // The callback of an earlier wait can cancel this one.
        if (wait.settled) {
            continue
        }
        wait.pending.delete(row)
        if (wait.pending.size === 0) {
            close(wait)
            wait.onSettled()
        }
    }
}

/**
 * Waits until every row has reported or been forgotten, then calls `onSettled` once. `cancel` ends the wait without
 * calling it. A row can belong to several waits; its report counts for all of them. A call without rows settles at once.
 */
export function waitForRows(rows: readonly Element[], onSettled: () => void): { cancel(): void } {
    const wait: RowWait = { pending: new Set(rows), settled: false, onSettled }
    if (wait.pending.size === 0) {
        wait.settled = true
        onSettled()
        return { cancel() {} }
    }
    openWaits++
    for (const row of wait.pending) {
        const waits = waitsOf.get(row)
        if (waits) {
            waits.add(wait)
        } else {
            waitsOf.set(row, new Set([wait]))
        }
    }
    return {
        cancel() {
            if (!wait.settled) {
                close(wait)
            }
        },
    }
}

/** Called by a ChatBody once markup is in its document. A body outside a waiting row changes nothing. */
export function noteRowBodyRendered(bodyRoot: Element): void {
    if (openWaits === 0) {
        return
    }
    const row = bodyRoot.closest('.chat-message-container')
    if (row) {
        drop(row)
    }
}

/** A removed row stops counting. */
export function forgetRows(rows: Iterable<Element>): void {
    if (openWaits === 0) {
        return
    }
    for (const row of rows) {
        drop(row)
    }
}

const openRuns = new Set<symbol>()

/** Counts one body's latest run as unfinished until the returned function runs; calling it again does nothing. */
export function takeRunWait(): () => void {
    const run = Symbol()
    openRuns.add(run)
    return () => {
        openRuns.delete(run)
    }
}

/** True while any body's latest run has no result. */
export function anyRunWaiting(): boolean {
    return openRuns.size > 0
}
