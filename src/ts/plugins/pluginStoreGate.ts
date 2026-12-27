/**
 * One gate for every write to a plugin's own storage (both plugin storage APIs). Reads never pass through it. A run that
 * replaces that storage closes it: a write made while it is closed waits, so a value a plugin read before the run cannot
 * overwrite what the run brought in. A write that waits when the page restarts is dropped with the page, and the plugin's
 * call never answers, so the plugin is never told it was saved.
 *
 * Only the plugin storage APIs may call `writePluginStore`, each from a call the plugin bridge counts as a
 * `pluginBridge` write in flight: a write that waits gives that count back (`pauseChokePoint`), and a caller that is not
 * counted would give back another call's.
 */
import { pauseChokePoint } from '../process/memory/busyActions'

let closed = false
/** The waiting writes, oldest first. Each takes its count back, starts, and answers its caller. */
const waiting: (() => Promise<unknown>)[] = []
let draining = false
/** The writes that have started and not finished. Entries never reject. */
const started = new Set<Promise<void>>()

function start<T>(write: () => T | PromiseLike<T>): Promise<T> {
    // The executor runs now, so an open gate writes in the caller's own task and a synchronous throw rejects.
    const done = new Promise<T>((resolve) => { resolve(write()) })
    const settled: Promise<void> = done.then(() => { }, () => { }).then(() => { started.delete(settled) })
    started.add(settled)
    return done
}

/**
 * Runs `write`, or keeps it until the gate opens. Writes kept waiting run one at a time in the order they came, and a
 * write made while some still wait goes behind them. `write` is one write: it must not call `writePluginStore` itself.
 */
export function writePluginStore<T>(write: () => T | PromiseLike<T>): Promise<T> {
    if (!closed && !draining) {
        return start(write)
    }
    const resume = pauseChokePoint('pluginBridge')
    return new Promise<T>((resolve, reject) => {
        waiting.push(() => {
            resume()
            const done = start(write)
            done.then(resolve, reject)
            return done
        })
    })
}

/** Closes the gate and resolves when the writes that had already started are done. A second close changes nothing. */
export async function closePluginStore(): Promise<void> {
    closed = true
    await Promise.all(started)
}

/** Opens the gate. The waiting writes run in their order; one that fails does not stop those behind it. */
export function openPluginStore(): void {
    closed = false
    if (!draining && waiting.length > 0) {
        void drain()
    }
}

async function drain(): Promise<void> {
    draining = true
    // A close while a write runs stops here, and the rest go on waiting.
    while (!closed) {
        const next = waiting.shift()
        if (next === undefined) {
            break
        }
        // The caller has the failure.
        await next().catch(() => { })
    }
    draining = false
}

export function resetPluginStoreGateForTest(): void {
    closed = false
    draining = false
    waiting.length = 0
    started.clear()
}
