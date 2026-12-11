import { createRisuSaveGzipSink, pushBatch, type StreamedRisuSave } from '../storage/risuSaveGzipSink'

/**
 * The gzip worker of the `.bin` export's `database.risudat` (`drive/exportGzipClient.ts` is its page side). It imports
 * only fflate (through the sink module), so it carries no database, store or measurement code. It runs the same sink as
 * `encodeRisuSaveStreamed`, pushing each piece of a batch with the piece boundaries the page recorded, so the compressed
 * bytes it returns are exactly those the main thread gives.
 */

/** One batch of consecutive msgpack pieces; `lengths` are the piece lengths, in order, and sum to `batch.length`. */
export interface GzipBatchMessage {
    id: number
    batch: Uint8Array
    lengths: number[]
}

/** The end of the job: `total` is the number of msgpack bytes the page posted. */
export interface GzipEndMessage {
    id: number
    end: true
    total: number
}

export type GzipJobMessage = GzipBatchMessage | GzipEndMessage

export type GzipJobReply = ({ id: number, input: number } & StreamedRisuSave) | { id: number, error: string }

function idOf(data: unknown): number {
    return typeof data === 'object' && data !== null && typeof (data as { id?: unknown }).id === 'number' ? (data as { id: number }).id : -1
}

function isNonNegativeInteger(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function parseMessage(data: unknown): GzipJobMessage | null {
    if (typeof data !== 'object' || data === null) {
        return null
    }
    const candidate = data as { id?: unknown, batch?: unknown, lengths?: unknown, end?: unknown, total?: unknown }
    if (typeof candidate.id !== 'number' || !Number.isInteger(candidate.id)) {
        return null
    }
    if (candidate.end === true) {
        return isNonNegativeInteger(candidate.total) ? { id: candidate.id, end: true, total: candidate.total } : null
    }
    if (candidate.batch instanceof Uint8Array && Array.isArray(candidate.lengths) && candidate.lengths.every(isNonNegativeInteger)) {
        return { id: candidate.id, batch: candidate.batch, lengths: candidate.lengths }
    }
    return null
}

/**
 * The state of one gzip job. `handle` returns the reply to one message: `null` for a batch (no reply), the compressed
 * data for the end message, or `{ id, error }` once for the first violation (a malformed message, a length mismatch, a
 * foreign id, a throw). After an error or after the end, every message gets `null`, so a job is answered exactly once.
 */
export function createGzipJobHandler(): (data: unknown) => GzipJobReply | null {
    const sink = createRisuSaveGzipSink()
    let jobId: number | null = null
    let received = 0
    let closed = false

    const fail = (id: number, reason: string): GzipJobReply => {
        closed = true
        return { id, error: reason }
    }

    return (data) => {
        if (closed) {
            return null
        }
        const message = parseMessage(data)
        if (message === null) {
            return fail(idOf(data), 'malformed gzip message')
        }
        if (jobId === null) {
            jobId = message.id
        } else if (message.id !== jobId) {
            return fail(message.id, 'gzip message for another job')
        }
        try {
            if ('end' in message) {
                if (message.total !== received) {
                    return fail(message.id, 'gzip total does not match the bytes received')
                }
                const finished = sink.finish()
                closed = true
                return { id: message.id, length: finished.length, pieces: finished.pieces, input: received }
            }
            let sum = 0
            for (const length of message.lengths) {
                sum += length
            }
            if (sum !== message.batch.length) {
                return fail(message.id, 'gzip piece lengths do not match the batch')
            }
            pushBatch(sink, message.batch, message.lengths)
            received += message.batch.length
            return null
        } catch (error) {
            return fail(message.id, error instanceof Error ? error.message : 'the database could not be compressed')
        }
    }
}

/** The buffers a reply moves back by transfer: every compressed piece owns an exactly sized buffer. */
export function gzipReplyTransfer(reply: GzipJobReply): ArrayBuffer[] {
    return 'pieces' in reply ? reply.pieces.map((piece) => piece.buffer as ArrayBuffer) : []
}

// Wires the handler only inside a worker; a page or a test that imports this module for the handler is untouched.
if (typeof document === 'undefined' && typeof self !== 'undefined' && typeof self.postMessage === 'function') {
    const handle = createGzipJobHandler()
    self.onmessage = (event: MessageEvent<unknown>) => {
        const reply = handle(event.data)
        if (reply !== null) {
            self.postMessage(reply, { transfer: gzipReplyTransfer(reply) })
        }
    }
}
