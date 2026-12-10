/**
 * The hand-off between a card export and one entry of a ZIP being written. The card export writes through `writer`
 * as it would to a file; the ZIP writer reads the same bytes from `pieces`. One chunk is in flight at a time: `write`
 * settles when the consumer has taken the chunk, so a slow sink slows the card export instead of buffering it.
 *
 * Endings: `close` ends the entry normally; `abort` makes `pieces` throw (the entry is abandoned) and rejects the writer's
 * pending and later calls; a consumer that stops reading (its `return`) rejects them too. The first ending wins.
 */

export interface ZipEntryChannel {
    /** What the card export writes to. */
    readonly writer: {
        write(data: Uint8Array): Promise<void>
        close(): Promise<void>
        abort(reason?: unknown): Promise<void>
    }
    /** What the ZIP writer reads; it can be iterated once. */
    readonly pieces: AsyncIterable<Uint8Array>
    /** True once `close` ended the entry. */
    readonly closed: boolean
    /** True once an abort or a stopped consumer ended the entry. */
    readonly failed: boolean
    /** Ends the entry as failed unless it has already ended; never throws. */
    abort(reason?: unknown): void
}

export class ZipEntryConsumerStoppedError extends Error {
    constructor() {
        super('The ZIP entry is no longer being read')
        this.name = 'ZipEntryConsumerStoppedError'
    }
}

export function createZipEntryChannel(): ZipEntryChannel {
    type Ending = { kind: 'open' } | { kind: 'closed' } | { kind: 'failed', reason: unknown }
    let ending: Ending = { kind: 'open' }
    // The chunk waiting for the consumer, and the write call that waits on it.
    let held: { data: Uint8Array, settle: { resolve: () => void, reject: (reason: unknown) => void } } | null = null
    // The consumer's next() call waiting for a chunk or an ending.
    let waiting: { resolve: (result: IteratorResult<Uint8Array>) => void, reject: (reason: unknown) => void } | null = null
    let lastWrite: Promise<void> = Promise.resolve()

    const fail = (reason: unknown): void => {
        if (ending.kind !== 'open') {
            return
        }
        ending = { kind: 'failed', reason }
        const pendingWrite = held
        held = null
        pendingWrite?.settle.reject(reason)
        const pendingRead = waiting
        waiting = null
        pendingRead?.reject(reason)
    }

    const put = (data: Uint8Array): Promise<void> => {
        if (ending.kind === 'failed') {
            return Promise.reject(ending.reason)
        }
        if (ending.kind === 'closed') {
            return Promise.reject(new Error('The ZIP entry is already closed'))
        }
        return new Promise<void>((resolve, reject) => {
            if (waiting !== null) {
                const reader = waiting
                waiting = null
                reader.resolve({ done: false, value: data })
                resolve()
                return
            }
            held = { data, settle: { resolve, reject } }
        })
    }

    const channel: ZipEntryChannel = {
        writer: {
            write(data) {
                // A second write waits for the first to be taken, so one chunk is in flight.
                const next = lastWrite.then(() => put(data))
                lastWrite = next.catch(() => undefined)
                return next
            },
            async close() {
                await lastWrite
                if (ending.kind === 'failed') {
                    throw ending.reason
                }
                if (ending.kind === 'closed') {
                    return
                }
                ending = { kind: 'closed' }
                const pendingRead = waiting
                waiting = null
                pendingRead?.resolve({ done: true, value: undefined })
            },
            async abort(reason) {
                fail(reason ?? new Error('The ZIP entry was aborted'))
            },
        },
        pieces: {
            [Symbol.asyncIterator]() {
                return {
                    next(): Promise<IteratorResult<Uint8Array>> {
                        if (held !== null) {
                            const taken = held
                            held = null
                            taken.settle.resolve()
                            return Promise.resolve({ done: false, value: taken.data })
                        }
                        if (ending.kind === 'failed') {
                            return Promise.reject(ending.reason)
                        }
                        if (ending.kind === 'closed') {
                            return Promise.resolve({ done: true, value: undefined })
                        }
                        return new Promise((resolve, reject) => {
                            waiting = { resolve, reject }
                        })
                    },
                    async return(): Promise<IteratorResult<Uint8Array>> {
                        // A consumer that stops before the entry ended: a pending or later write must not wait for it.
                        fail(new ZipEntryConsumerStoppedError())
                        return { done: true, value: undefined }
                    },
                }
            },
        },
        get closed() {
            return ending.kind === 'closed'
        },
        get failed() {
            return ending.kind === 'failed'
        },
        abort(reason) {
            fail(reason ?? new Error('The ZIP entry was aborted'))
        },
    }
    return channel
}
