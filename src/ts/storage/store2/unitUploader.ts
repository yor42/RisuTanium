import { Store2BackendError, Store2BackendFailureError } from './backend/errors'
import { PUT_UNITS_MAX, PUT_UNITS_MAX_BYTES, type Store2Backend, type UnitPutOutcome, type UnitWrite } from './backend/types'

/** Why an upload stopped: the unit's backend error, or a unit that was written but not reported flushed. */
export type UploadStop =
    | { key: string, kind: 'failed', cause: Store2BackendError }
    | { key: string, kind: 'unflushed' }

export interface UnitUploader {
    /** Whether units are queued into `putUnits` calls; false means every `add` is one awaited `putUnit`. */
    readonly batching: boolean
    /**
     * Takes ownership of the unit and resolves with the stop that ended the upload, or null. A queued unit may resolve
     * before it is durable: its failure surfaces at a later `add` or at `flush`. A rejection that is not a backend
     * error is rethrown by every later call.
     */
    add(unit: UnitWrite): Promise<UploadStop | null>
    /** The barrier: sends what is queued, waits for every send and resolves with the stop or null. */
    flush(): Promise<UploadStop | null>
    /**
     * Drops what is queued, closes the uploader (a later `add` throws, no send that has not started is made) and waits
     * for the send already in flight, so a caller that writes after it writes after the last unit write.
     */
    discard(): Promise<void>
}

/** The outcome of one unit written alone, or the error that is not a backend error. */
async function putAlone(backend: Pick<Store2Backend, 'putUnit'>, unit: UnitWrite): Promise<UploadStop | null> {
    let flushed: boolean | undefined
    try {
        flushed = (await backend.putUnit(unit.key, unit.bytes)).flushed
    } catch (error) {
        if (error instanceof Store2BackendError) {
            return { key: unit.key, kind: 'failed', cause: error }
        }
        throw error
    }
    // A unit that may not survive power loss must not be named by the final write.
    return flushed === false ? { key: unit.key, kind: 'unflushed' } : null
}

/**
 * Uploads units in order and stops at the first one that is not written and flushed. Over a backend without `putUnits`
 * each `add` is one awaited `putUnit`. Over one with it, units queue into calls of at most `PUT_UNITS_MAX` units and
 * `PUT_UNITS_MAX_BYTES` bytes, a unit above the byte cap goes alone through `putUnit`, and sends run one at a time
 * behind a sticky stop.
 */
export function createUnitUploader(backend: Pick<Store2Backend, 'putUnit' | 'putUnits'>): UnitUploader {
    const putUnits = backend.putUnits === undefined ? undefined : backend.putUnits.bind(backend)
    let stopped: UploadStop | null = null
    let fatal: { error: unknown } | null = null
    let closed = false
    let queue: UnitWrite[] = []
    let queuedBytes = 0
    let tail: Promise<void> = Promise.resolve()

    /** What a turn that must not call the backend answers, or undefined when the turn may run. */
    function answerWithoutBackend(): UploadStop | null | undefined {
        if (fatal !== null) {
            throw fatal.error
        }
        if (stopped !== null) {
            return stopped
        }
        return closed ? null : undefined
    }

    async function settle(task: () => Promise<UploadStop | null>): Promise<UploadStop | null> {
        const answer = answerWithoutBackend()
        if (answer !== undefined) {
            return answer
        }
        try {
            const stop = await task()
            if (stop !== null) {
                stopped = stop
            }
            return stop
        } catch (error) {
            fatal = { error }
            throw error
        }
    }

    function chain(task: () => Promise<UploadStop | null>): Promise<UploadStop | null> {
        const turn = tail.then(() => settle(task))
        tail = turn.then(() => undefined, () => undefined)
        return turn
    }

    async function sendBatch(batch: readonly UnitWrite[], send: NonNullable<typeof putUnits>): Promise<UploadStop | null> {
        let outcomes: UnitPutOutcome[]
        try {
            outcomes = await send(batch)
        } catch (error) {
            if (error instanceof Store2BackendError) {
                return { key: batch[0].key, kind: 'failed', cause: error }
            }
            throw error
        }
        for (let i = 0; i < batch.length; i++) {
            const outcome = outcomes[i]
            if (outcome === undefined || outcome.status === 'skipped') {
                return { key: batch[i].key, kind: 'failed', cause: new Store2BackendFailureError(`The unit ${batch[i].key} was not attempted.`) }
            }
            if (outcome.status === 'failed') {
                return { key: batch[i].key, kind: 'failed', cause: outcome.error }
            }
            if (outcome.flushed !== true) {
                return { key: batch[i].key, kind: 'unflushed' }
            }
        }
        return null
    }

    /** Swaps the queue out at once and chains its send; the caller awaits it. */
    function sendQueue(send: NonNullable<typeof putUnits>): Promise<UploadStop | null> {
        const batch = queue
        queue = []
        queuedBytes = 0
        return chain(() => sendBatch(batch, send))
    }

    async function addBatched(unit: UnitWrite, send: NonNullable<typeof putUnits>): Promise<UploadStop | null> {
        if (closed) {
            throw new Error('The unit uploader was discarded.')
        }
        const answer = answerWithoutBackend()
        if (answer !== undefined) {
            return answer
        }
        const size = unit.bytes.byteLength
        const owned: UnitWrite = { key: unit.key, bytes: new Uint8Array(unit.bytes) }
        if (size > PUT_UNITS_MAX_BYTES) {
            if (queue.length > 0) {
                const stop = await sendQueue(send)
                if (stop !== null) {
                    return stop
                }
            }
            return chain(() => putAlone(backend, owned))
        }
        while (queue.length > 0 && queuedBytes + size > PUT_UNITS_MAX_BYTES) {
            const stop = await sendQueue(send)
            if (stop !== null) {
                return stop
            }
        }
        if (closed) {
            throw new Error('The unit uploader was discarded.')
        }
        queue.push(owned)
        queuedBytes += size
        return queue.length >= PUT_UNITS_MAX ? sendQueue(send) : null
    }

    if (putUnits === undefined) {
        return {
            batching: false,
            async add(unit) {
                return settle(() => putAlone(backend, unit))
            },
            async flush() {
                return answerWithoutBackend() ?? null
            },
            async discard() {},
        }
    }

    const send = putUnits
    return {
        batching: true,
        add: unit => addBatched(unit, send),
        async flush() {
            if (queue.length > 0 && !closed) {
                return sendQueue(send)
            }
            await tail
            return answerWithoutBackend() ?? null
        },
        async discard() {
            closed = true
            queue = []
            queuedBytes = 0
            await tail
        },
    }
}
