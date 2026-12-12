/**
 * Holds the display write of chat rows during the opening batch of a warm chat switch and releases the held rows later,
 * newest first, a few per task. A row's parse, its cache record and its `shown` string stay at commit time; only the write
 * that drives sanitize, `{@html}` and style work waits here. Outside the opening batch every submit releases at once.
 */
import { flushSync } from 'svelte'
import { createYieldBudget, yieldByMessage } from '../storage/saveYield'

export type RowReleaseOptions = {
    now: () => number
    /** Resolves in a later task, never in a microtask. */
    yieldTask: () => Promise<void>
    /** Commits the DOM writes the releases made. */
    flush: () => void
    budgetMs?: number
}

export type RowSubmit = {
    /** The row index: a larger value drains first. */
    priority: number
    /** True releases at once even inside the opening batch. */
    immediate: boolean
    /** False once the row is superseded or gone; such an entry is never released. */
    alive: () => boolean
    release: () => void
}

export type RowHandle = { cancel(): void }

export type RowRelease = {
    /** Opens a batch that the next task closes; the task then starts the drain if rows are queued. Keeps queued rows. */
    arm(): void
    submit(entry: RowSubmit): RowHandle
    /** Closes any open batch and releases every live queued row synchronously, without a flush. */
    releaseAll(): void
    /** The number of queued rows. */
    size(): number
    /** Test seam: closes the batch, clears the queue and makes any drain or close task from before do nothing. */
    reset(): void
}

const NO_HANDLE: RowHandle = { cancel() {} }

export function createRowRelease(opts: RowReleaseOptions): RowRelease {
    const budgetMs = opts.budgetMs ?? 40
    let generation = 0
    let armCount = 0
    let open = false
    let draining = false
    let queue: RowSubmit[] = []

    // The highest priority first; equal priorities by arrival.
    function takeNext(): RowSubmit | null {
        let best = -1
        for (let i = 0; i < queue.length; i++) {
            if (best < 0 || queue[i].priority > queue[best].priority) best = i
        }
        return best < 0 ? null : queue.splice(best, 1)[0]
    }

    async function drain(gen: number): Promise<void> {
        draining = true
        try {
            const budget = createYieldBudget({ budgetMs, now: opts.now, yieldFn: opts.yieldTask })
            while (gen === generation) {
                const entry = takeNext()
                if (entry === null) break
                if (!entry.alive()) continue
                entry.release()
                opts.flush()
                await budget.maybeYield()
            }
        } finally {
            if (gen === generation) draining = false
        }
    }

    return {
        arm() {
            const gen = generation
            const mine = ++armCount
            open = true
            void opts.yieldTask().then(() => {
                if (gen !== generation || mine !== armCount) return
                open = false
                if (queue.length > 0 && !draining) void drain(gen)
            })
        },
        submit(entry) {
            if (!open || entry.immediate) {
                entry.release()
                return NO_HANDLE
            }
            const held: RowSubmit = { ...entry }
            queue.push(held)
            return {
                cancel() {
                    const at = queue.indexOf(held)
                    if (at >= 0) queue.splice(at, 1)
                },
            }
        },
        releaseAll() {
            open = false
            const rows = queue
            queue = []
            for (const row of rows) {
                if (row.alive()) row.release()
            }
        },
        size() {
            return queue.length
        },
        reset() {
            generation++
            open = false
            draining = false
            queue = []
        },
    }
}

export const rowRelease: RowRelease = createRowRelease({
    now: () => performance.now(),
    yieldTask: yieldByMessage,
    flush: flushSync,
})
