// One lazily imported module behind a synchronous peek. A load that fails is forgotten, so the next load imports again.
export interface ChunkLoader<M> {
    // Resolves to the module. `report` runs at most once per failed attempt, for the first waiting caller that passed one.
    load(report?: (error: unknown) => void): Promise<M>
    // The module once an attempt succeeded, otherwise null.
    peek(): M | null
}

interface Attempt<M> {
    promise: Promise<M>
    reported: boolean
}

// A rejection reason as an Error, for alertError.
export function asError(reason: unknown): Error {
    return reason instanceof Error ? reason : new Error(String(reason))
}

export function createChunkLoader<M>(thunk: () => Promise<M>): ChunkLoader<M> {
    let loaded: M | null = null
    let attempt: Attempt<M> | null = null
    return {
        peek: () => loaded,
        load(report) {
            if (loaded !== null) return Promise.resolve(loaded)
            let current = attempt
            if (!current) {
                const created: Attempt<M> = {
                    // A thunk that throws synchronously is a rejected attempt too.
                    promise: new Promise<M>((resolve) => resolve(thunk())).then(
                        (module) => {
                            loaded = module
                            attempt = null
                            return module
                        },
                        (error: unknown) => {
                            if (attempt === created) attempt = null
                            throw error
                        },
                    ),
                    reported: false,
                }
                attempt = created
                current = created
            }
            if (!report) return current.promise
            const owner = current
            return owner.promise.catch((error: unknown) => {
                if (!owner.reported) {
                    owner.reported = true
                    report(error)
                }
                throw error
            })
        },
    }
}
