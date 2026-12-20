import { tick } from 'svelte'
import {
    afterNextSaveCommit,
    getCommittedSaveMarkCount,
    getSaveMarkCount,
    isSavingStopped,
    onSavingStopped,
    requestSaveNow,
} from '../globalApi.svelte'
import type { CommitDeps } from '../studio/assets/assetClipboard.svelte'
import { ACK_BOUND_MS, ACK_CEILING_MS } from '../studio/edit/saveAck.svelte'

/**
 * Waiting for the save loop on behalf of the plugin import. Every wait ends on the first of: a commit, a save stop, the
 * run's abort signal, or a ceiling. A stopped or parked loop never commits and `requestSaveNow` does nothing on a
 * read-only page, so a wait without those exits could hold the run for the page's life.
 */

/** The save loop and the clock, as the waits see them; tests supply fakes. */
export interface RunCommitDeps extends CommitDeps {
    setTimer(callback: () => void, ms: number): number
    clearTimer(handle: number): void
    now(): number
}

export function productionRunCommitDeps(): RunCommitDeps {
    return {
        getMarkCount: getSaveMarkCount,
        getCommittedMarkCount: getCommittedSaveMarkCount,
        afterNextCommit: afterNextSaveCommit,
        requestSaveNow,
        isStopped: isSavingStopped,
        onStopped: onSavingStopped,
        setTimer: (callback, ms) => window.setTimeout(callback, ms),
        clearTimer: (handle) => window.clearTimeout(handle),
        now: () => Date.now(),
    }
}

export type WaitExit = 'commit' | 'stopped' | 'cancelled' | 'timeout'

/**
 * Resolves with the first exit. It settles once, and on every outcome it unsubscribes the stop listener, clears the
 * timer and removes the abort listener. The commit callback has no removal in the save API, so a closure can stay
 * registered until the next commit; it finds the promise settled and does nothing.
 */
export function nextCommitOrExit(deps: RunCommitDeps, signal: AbortSignal, ceilingMs: number): Promise<WaitExit> {
    // The stop store calls a new subscriber at once, so the state is read before subscribing.
    if (deps.isStopped()) {
        return Promise.resolve('stopped')
    }
    if (signal.aborted) {
        return Promise.resolve('cancelled')
    }
    if (ceilingMs <= 0) {
        return Promise.resolve('timeout')
    }
    return new Promise<WaitExit>((resolve) => {
        let settled = false
        let unsubscribe: (() => void) | null = null
        let timer: number | null = null
        const onAbort = (): void => finish('cancelled')
        function finish(exit: WaitExit): void {
            if (settled) {
                return
            }
            settled = true
            unsubscribe?.()
            if (timer !== null) {
                deps.clearTimer(timer)
            }
            signal.removeEventListener('abort', onAbort)
            resolve(exit)
        }
        signal.addEventListener('abort', onAbort)
        timer = deps.setTimer(() => finish('timeout'), ceilingMs)
        deps.afterNextCommit(() => finish('commit'))
        unsubscribe = deps.onStopped(() => finish('stopped'))
        if (settled) {
            unsubscribe()
        }
    })
}

export type SaveWaitResult = 'covered' | 'stopped' | 'no-mark' | 'timeout' | 'cancelled'

/**
 * Waits until a commit covers the write the caller made after taking `before` (`getMarkCount()` read in the write's own
 * synchronous stretch, before the write). Order: let the change effects run, request the save, read the mark count, then
 * wait. `no-mark` means the request added no mark, which only a save loop that is not live does. `ceilingMs` is a total
 * deadline for the whole wait, not a per-commit bound.
 */
export async function saveAndWait(
    deps: RunCommitDeps,
    before: number,
    signal: AbortSignal,
    ceilingMs: number = ACK_CEILING_MS,
): Promise<SaveWaitResult> {
    const deadline = deps.now() + ceilingMs
    await tick()
    deps.requestSaveNow()
    const mark = deps.getMarkCount()
    if (deps.isStopped()) {
        return 'stopped'
    }
    if (mark <= before) {
        return 'no-mark'
    }
    for (;;) {
        if (deps.getCommittedMarkCount() >= mark) {
            return 'covered'
        }
        const exit = await nextCommitOrExit(deps, signal, deadline - deps.now())
        if (exit !== 'commit') {
            return exit
        }
    }
}

export type RoundsResult = 'settled' | 'pending' | 'stopped' | 'cancelled'

/**
 * Waits up to `rounds` commits for `settled()` to turn true, requesting a save in each round. A round ends on a commit
 * or on its own ceiling and counts either way; a save stop or an abort ends the wait at once. After the last round
 * `settled()` is checked once more, else the answer is `pending`.
 */
export async function waitRounds(
    deps: RunCommitDeps,
    rounds: number,
    settled: () => boolean,
    signal: AbortSignal,
    roundCeilingMs: number = ACK_BOUND_MS,
): Promise<RoundsResult> {
    for (let round = 0; round < rounds; round++) {
        if (settled()) {
            return 'settled'
        }
        if (deps.isStopped()) {
            return 'stopped'
        }
        if (signal.aborted) {
            return 'cancelled'
        }
        deps.requestSaveNow()
        const exit = await nextCommitOrExit(deps, signal, roundCeilingMs)
        if (exit === 'stopped' || exit === 'cancelled') {
            return exit
        }
    }
    return settled() ? 'settled' : 'pending'
}
