import { encodeRisuSaveParts } from '../storage/risuSave'
import {
    GZIP_SINK_BLOCK_BYTES,
    GZIP_SINK_UNCOMPRESSED_LIMIT,
    createRisuSaveGzipSink,
    magicCompressedHeader,
    pushBatch,
    risuSaveTooLargeError,
    type StreamedRisuSave,
} from '../storage/risuSaveGzipSink'
import type { ExportCancelToken } from '../exportCancel'

/**
 * The page side of the export's gzip worker (`drive/exportGzipWorker.ts`): one job per `database.risudat`. The msgpack
 * encode stays one synchronous loop on the calling thread, so the tree cannot change between pieces. Each piece is
 * copied into an exactly sized batch that goes to the worker, and the page keeps its own exact copy of every batch until
 * the worker has answered. Without a worker (none available, a throwing constructor, a page hidden at the start) the
 * pieces are gzipped directly on the calling thread and nothing is kept; any failure after the spawn (an error event, a
 * malformed or error reply, a failed post, a timeout, a hidden page) gzips the kept copies on the calling thread. Both
 * use the same sink, so the bytes are the same as `encodeRisuSaveStreamed` gives, and the person sees nothing of it.
 *
 * Invariants: `startDatabaseGzip` has no await and every piece leaves the loop as a copy before the next piece is
 * requested. While the job is pending, `heldBytes()` equals the raw bytes encoded so far, and every posted buffer is
 * exactly sized, so a transferred buffer never keeps unused capacity alive in the worker. A settled job holds no kept
 * batch, live worker, timer or listener; the last partial batch buffer (at most one batch) and the terminated worker
 * object stay reachable until the job itself is dropped. The worker is terminated on every exit.
 */

/** Batches are at most this large; a piece larger than this travels as a batch of its own. */
const BATCH_BYTES = GZIP_SINK_BLOCK_BYTES

const MIB = 1024 * 1024

/** The only job id: a job owns its worker. */
const JOB_ID = 1

/**
 * The longest the worker may stay silent after the last batch: 30 s plus 250 ms per MiB of raw msgpack, about 3.7 times
 * the rate measured on the phone. A false timeout costs time, never bytes.
 */
export function gzipWorkerTimeoutMs(rawBytes: number): number {
    return 30_000 + 250 * Math.ceil(rawBytes / MIB)
}

/** Whether the page is frozen, and a way to hear about a change. A hidden Android page may be suspended with its worker. */
export interface GzipFreezeWatch {
    frozen(): boolean
    /** Calls `callback` when the state may have changed; returns the unsubscribe. */
    onChange(callback: () => void): () => void
}

export interface DatabaseGzipOptions {
    /** The knob that keeps the gzip on the calling thread. */
    disabled?: boolean
    freeze?: GzipFreezeWatch
    /** The uncompressed size at which the export fails; tests pass a small one, callers use the default. */
    limit?: number
    /** Replaces `gzipWorkerTimeoutMs(total)`. */
    timeoutMs?: number
    /** The msgpack producer. Test seam: production never passes it. */
    parts?: (data: object) => Iterable<Uint8Array>
}

export interface DatabaseGzipResult {
    data: StreamedRisuSave
    /** `worker` when the worker's bytes were used; `main` when the calling thread gzipped (inline or after a failure). */
    via: 'worker' | 'main'
    /** Why the calling thread gzipped; absent for `worker`. */
    reason?: string
    rawBytes: number
    batches: number
    /** Milliseconds from the end of the encode to the settle. */
    waitMs: number
}

export interface DatabaseGzipJob {
    /** The same promise on every call. It rejects when the fallback throws or the job is aborted. */
    result(): Promise<DatabaseGzipResult>
    /** True until the job settles or is aborted; an inline job is never pending. */
    pending(): boolean
    /** The bytes of the copies kept for the fallback: the raw total while pending, 0 once settled. */
    heldBytes(): number
    /** Terminates the worker and drops the copies at once; a no-op once settled. `result()` then rejects. */
    abort(): void
}

interface KeptBatch {
    bytes: Uint8Array
    lengths: number[]
}

const noop = () => undefined

/** An exactly sized copy that owns its buffer. Not slice(): a Node Buffer slices as a view, and a view's buffer must never be kept or transferred. */
function copyOf(bytes: Uint8Array): Uint8Array {
    return new Uint8Array(bytes)
}

function inlineJob(pieces: Iterable<Uint8Array>, limit: number, reason: string): DatabaseGzipJob {
    const sink = createRisuSaveGzipSink(limit)
    let rawBytes = 0
    for (const piece of pieces) {
        rawBytes += piece.length
        sink.push(piece)
    }
    const promise = Promise.resolve<DatabaseGzipResult>({ data: sink.finish(), via: 'main', reason, rawBytes, batches: 0, waitMs: 0 })
    return {
        result: () => promise,
        pending: () => false,
        heldBytes: () => 0,
        abort: noop,
    }
}

/** A reply that names this job and carries a complete gzip member, or null. */
function parseReply(data: unknown, total: number): (StreamedRisuSave & { input: number }) | null {
    if (typeof data !== 'object' || data === null) {
        return null
    }
    const candidate = data as { id?: unknown, length?: unknown, pieces?: unknown, input?: unknown, error?: unknown }
    if (candidate.id !== JOB_ID || candidate.error !== undefined || candidate.input !== total) {
        return null
    }
    const pieces = candidate.pieces
    if (typeof candidate.length !== 'number' || !Array.isArray(pieces) || pieces.length === 0) {
        return null
    }
    let sum = 0
    for (const piece of pieces) {
        if (!(piece instanceof Uint8Array)) {
            return null
        }
        sum += piece.length
    }
    const header = pieces[0] as Uint8Array
    if (sum !== candidate.length || header.length !== magicCompressedHeader.length || magicCompressedHeader.some((byte, index) => header[index] !== byte)) {
        return null
    }
    return { length: candidate.length, pieces: pieces as Uint8Array[], input: total }
}

/**
 * Starts the gzip of `data`'s streamed msgpack encoding. Synchronous: when it returns, the whole tree has been encoded
 * and copied, so the caller may change it. Errors of the encode (the module stub refusal, the size limit) throw here, as
 * `encodeRisuSaveStreamed` throws, and leave no worker behind.
 */
export function startDatabaseGzip(data: object, options: DatabaseGzipOptions = {}): DatabaseGzipJob {
    const limit = options.limit ?? GZIP_SINK_UNCOMPRESSED_LIMIT
    const freeze = options.freeze
    // Called before any worker exists, so a refusal of the encoder spawns nothing.
    const pieces = (options.parts ?? encodeRisuSaveParts)(data)
    if (options.disabled === true) {
        return inlineJob(pieces, limit, 'disabled')
    }
    if (typeof Worker === 'undefined') {
        return inlineJob(pieces, limit, 'no-worker')
    }
    if (freeze !== undefined && freeze.frozen()) {
        return inlineJob(pieces, limit, 'hidden')
    }
    let spawned: Worker
    try {
        spawned = new Worker(new URL('./exportGzipWorker.ts', import.meta.url), { type: 'module' })
    } catch {
        return inlineJob(pieces, limit, 'spawn')
    }

    let worker: Worker | null = spawned
    let settled = false
    let postFailed = false
    let total = 0
    let batchCount = 0
    let endedAt = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    let unsubscribe: () => void = noop
    const kept: KeptBatch[] = []
    let resolveJob: (result: DatabaseGzipResult) => void = noop
    let rejectJob: (error: unknown) => void = noop
    const promise = new Promise<DatabaseGzipResult>((resolve, reject) => {
        resolveJob = resolve
        rejectJob = reject
    })
    // An early rejection (abort, a throwing fallback) is reported through `result()`, never as an unhandled rejection.
    promise.catch(noop)

    const terminateWorker = () => {
        const ended = worker
        worker = null
        if (ended !== null) {
            try {
                ended.terminate()
            } catch {
                // The worker is already gone.
            }
        }
    }

    // Everything a settled job must not keep, except the kept copies, which the fallback still needs.
    const release = () => {
        settled = true
        if (timer !== null) {
            clearTimeout(timer)
            timer = null
        }
        unsubscribe()
        unsubscribe = noop
        terminateWorker()
    }

    const fallback = (reason: string) => {
        if (settled) {
            return
        }
        release()
        try {
            const sink = createRisuSaveGzipSink(limit)
            for (const batch of kept) {
                pushBatch(sink, batch.bytes, batch.lengths)
            }
            const result: DatabaseGzipResult = { data: sink.finish(), via: 'main', reason, rawBytes: total, batches: batchCount, waitMs: Date.now() - endedAt }
            kept.length = 0
            resolveJob(result)
        } catch (error) {
            kept.length = 0
            rejectJob(error)
        }
    }

    const succeed = (reply: StreamedRisuSave & { input: number }) => {
        release()
        kept.length = 0
        // The reply itself is the data: the writer drains its `pieces`, and the job keeps no second array.
        resolveJob({ data: reply, via: 'worker', rawBytes: total, batches: batchCount, waitMs: Date.now() - endedAt })
    }

    spawned.onmessage = (event: MessageEvent<unknown>) => {
        if (worker !== spawned || settled) {
            return
        }
        const reply = parseReply(event.data, total)
        if (reply === null) {
            fallback('reply')
            return
        }
        succeed(reply)
    }
    spawned.onerror = () => {
        if (worker === spawned) {
            fallback('error')
        }
    }
    spawned.onmessageerror = () => {
        if (worker === spawned) {
            fallback('messageerror')
        }
    }
    if (freeze !== undefined) {
        unsubscribe = freeze.onChange(() => {
            if (freeze.frozen()) {
                fallback('hidden')
            }
        })
    }

    // A failed post ends the worker and stops posting; the copies are still kept, so the fallback has every batch.
    const post = (message: object, transfer: ArrayBuffer[]) => {
        if (postFailed || worker === null) {
            return
        }
        try {
            worker.postMessage(message, transfer)
        } catch {
            postFailed = true
            terminateWorker()
        }
    }

    let cur: Uint8Array | null = null
    let used = 0
    let lengths: number[] = []

    // Keeps an exact copy and posts a second exact copy (the full batch posts its own buffer), so a buffer that is
    // transferred away never is the one the page keeps.
    const flush = () => {
        if (used === 0) {
            lengths = []
            return
        }
        const scratch = cur as Uint8Array
        const batchLengths = lengths
        batchCount += 1
        if (used === BATCH_BYTES) {
            kept.push({ bytes: scratch.slice(), lengths: batchLengths })
            post({ id: JOB_ID, batch: scratch, lengths: [...batchLengths] }, [scratch.buffer as ArrayBuffer])
            cur = null
        } else {
            kept.push({ bytes: scratch.slice(0, used), lengths: batchLengths })
            if (!postFailed) {
                const copy = scratch.slice(0, used)
                post({ id: JOB_ID, batch: copy, lengths: [...batchLengths] }, [copy.buffer as ArrayBuffer])
            }
        }
        used = 0
        lengths = []
    }

    const place = (piece: Uint8Array) => {
        const length = piece.length
        if (length > BATCH_BYTES) {
            flush()
            batchCount += 1
            kept.push({ bytes: copyOf(piece), lengths: [length] })
            if (!postFailed) {
                const copy = copyOf(piece)
                post({ id: JOB_ID, batch: copy, lengths: [length] }, [copy.buffer as ArrayBuffer])
            }
            return
        }
        if (used + length > BATCH_BYTES) {
            flush()
        }
        if (cur === null) {
            cur = new Uint8Array(BATCH_BYTES)
        }
        cur.set(piece, used)
        used += length
        lengths.push(length)
        if (used === BATCH_BYTES) {
            flush()
        }
    }

    try {
        for (const piece of pieces) {
            total += piece.length
            if (total >= limit) {
                throw risuSaveTooLargeError(limit)
            }
            place(piece)
        }
        flush()
        post({ id: JOB_ID, end: true, total }, [])
        endedAt = Date.now()
        if (postFailed) {
            fallback('post')
        } else {
            timer = setTimeout(() => fallback('timeout'), options.timeoutMs ?? gzipWorkerTimeoutMs(total))
        }
    } catch (error) {
        release()
        kept.length = 0
        throw error
    }

    return {
        result: () => promise,
        pending: () => !settled,
        heldBytes: () => kept.reduce((sum, batch) => sum + batch.bytes.buffer.byteLength, 0),
        abort() {
            if (settled) {
                return
            }
            release()
            kept.length = 0
            rejectJob(new Error('The database gzip was aborted'))
        },
    }
}

/**
 * Waits for the job under the export's cancel token. `onPendingWait` is called once, only while the job is still
 * pending, so a caller can show its progress text for the residual wait and an inline job changes nothing.
 */
export async function awaitDatabaseGzip(job: DatabaseGzipJob, cancel: ExportCancelToken, onPendingWait?: () => void): Promise<StreamedRisuSave> {
    if (onPendingWait && job.pending()) {
        onPendingWait()
    }
    return (await cancel.race(job.result())).data
}
