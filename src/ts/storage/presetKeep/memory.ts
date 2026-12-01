import type { BackendPlan, KeepBackend, RunOpts } from './adapter'

export interface MemoryKeepBackend extends KeepBackend {
    /** The stored bytes, keyed exactly as the real store keys them. */
    readonly data: Map<string, string>
    /** The options of every `run` call, in call order (undefined when a run passed none). */
    readonly runs: (RunOpts | undefined)[]
    /**
     * Holds the next run before its planner executes, between the store call
     * and the delivery of its reads, until `release` is called. Runs queue
     * FIFO behind it.
     */
    holdNext(): { release(): void }
}

/**
 * A memory double with the same run semantics as the IndexedDB backend:
 * serialized runs, and writes applied only when the planner returns.
 */
export function createMemoryBackend(): MemoryKeepBackend {
    const data = new Map<string, string>()
    const holds: Promise<void>[] = []
    const runs: (RunOpts | undefined)[] = []
    let tail: Promise<unknown> = Promise.resolve()
    return {
        data,
        runs,
        holdNext() {
            let release = (): void => {}
            holds.push(new Promise<void>((resolve) => (release = resolve)))
            return { release }
        },
        run<T>(
            readKeys: readonly string[],
            plan: (values: Map<string, string | undefined>) => BackendPlan<T>,
            opts?: RunOpts,
            follow?: (values: ReadonlyMap<string, string | undefined>) => readonly string[],
        ): Promise<T> {
            runs.push(opts)
            const hold = holds.shift()
            const job = tail.then(async () => {
                if (hold) {
                    await hold
                }
                const values = new Map<string, string | undefined>()
                for (const key of readKeys) {
                    values.set(key, data.get(key))
                }
                if (follow) {
                    for (const key of follow(values)) {
                        values.set(key, data.get(key))
                    }
                }
                const planned = plan(values)
                for (const key of planned.deletes) {
                    data.delete(key)
                }
                for (const [key, value] of planned.puts) {
                    data.set(key, value)
                }
                return planned.result
            })
            tail = job.catch(() => undefined)
            return job
        },
        async read(keys) {
            const values = new Map<string, string | undefined>()
            for (const key of keys) {
                values.set(key, data.get(key))
            }
            return values
        },
    }
}
