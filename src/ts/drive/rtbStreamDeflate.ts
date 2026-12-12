import type { ExportCancelToken } from '../exportCancel'
import { CRC32_INIT, crc32Update } from './rtb/crc32Running'
import { mainStreamDeflater, type StreamDeflater, type StreamDeflaterFactory } from './rtb/zip64Writer'
import type { BlockClientCore } from './rtbBlockClient'

/**
 * The deflate stream of one descriptor-form `.rtb` entry over the block worker.
 *
 * The page collects the pieces the writer hands over into batches of about `batchBytes` and posts each batch with the
 * piece lengths. The worker pushes every piece on its own into one `Deflate`, so the parts it returns are those of the
 * calling thread's piece-by-piece stream. A batch is posted only when the next piece arrives or the entry ends, so a
 * body held whole is one round trip.
 *
 * The page keeps every piece the worker answered until the entry ends. When the worker fails, `toMain` is the one
 * transition to the calling thread: it re-deflates the answered pieces and discards that output after checking its
 * length and CRC against the parts already written (a mismatch throws, so the export fails), then deflates the
 * unanswered pieces. From then on every piece of the entry goes straight to the calling thread's deflater, and nothing
 * is appended to a batch.
 */

/** Bytes of pieces collected before a batch is posted. */
export const STREAM_BATCH_BYTES = 1024 * 1024

/** The part of the block client a stream needs; tests build it over a stub. */
export type StreamCore = Pick<BlockClientCore, 'openDeflateStream' | 'deflateStream' | 'endSession'>

export interface StreamDeflaterOptions {
    /** Checked before every piece and again before any deflate on the calling thread that follows a worker attempt. */
    cancel?: Pick<ExportCancelToken, 'throwIfCancelled'>
    /** Replaces `STREAM_BATCH_BYTES`. */
    batchBytes?: number
    /** Called once per entry as it finishes, with whether the worker ended it. */
    onEntry?: (inWorker: boolean) => void
}

export function createStreamDeflater(core: StreamCore, options: StreamDeflaterOptions = {}): StreamDeflaterFactory {
    const threshold = options.batchBytes ?? STREAM_BATCH_BYTES
    return (level) => {
        let session: number | null = null
        let ended = false
        let main: StreamDeflater | null = null
        // Batches the worker answered, kept until the entry ends so a failure can replay them.
        let answered: Uint8Array[][] = []
        let batch: Uint8Array[] = []
        let batchBytes = 0
        let emittedLength = 0
        let emittedCrc = CRC32_INIT

        // Read through a function so a check made before an await is not narrowed past the send that may switch it.
        const current = (): StreamDeflater | null => main

        const toMain = async (unanswered: Uint8Array[], end: boolean): Promise<Uint8Array[]> => {
            options.cancel?.throwIfCancelled()
            const fresh = mainStreamDeflater(level)
            let replayLength = 0
            let replayCrc = CRC32_INIT
            for (const group of answered) {
                for (const piece of group) {
                    for (const part of await fresh.push(piece)) {
                        replayLength += part.length
                        replayCrc = crc32Update(replayCrc, part)
                    }
                }
            }
            if (replayLength !== emittedLength || replayCrc !== emittedCrc) {
                throw new Error('the deflate stream replay differs from the written bytes')
            }
            answered = []
            main = fresh
            const out: Uint8Array[] = []
            for (const piece of unanswered) {
                for (const part of await fresh.push(piece)) {
                    out.push(part)
                }
            }
            if (end) {
                for (const part of await fresh.finish()) {
                    out.push(part)
                }
            }
            return out
        }

        const send = async (end: boolean): Promise<Uint8Array[]> => {
            // The batch belongs to this send whatever its outcome, so nothing can post or replay it twice.
            const pieces = batch
            const bytes = batchBytes
            batch = []
            batchBytes = 0
            if (session === null) {
                session = core.openDeflateStream(bytes)
                if (session === null) {
                    return toMain(pieces, end)
                }
            }
            const parts = await core.deflateStream(session, level, pieces, end)
            if (parts === null) {
                return toMain(pieces, end)
            }
            answered.push(pieces)
            for (const part of parts) {
                emittedLength += part.length
                emittedCrc = crc32Update(emittedCrc, part)
            }
            ended = end
            return parts
        }

        return {
            push: async (piece) => {
                options.cancel?.throwIfCancelled()
                const active = current()
                if (active !== null) {
                    return active.push(piece)
                }
                let out: Uint8Array[] = []
                if (batchBytes >= threshold) {
                    out = await send(false)
                }
                const switched = current()
                if (switched !== null) {
                    return [...out, ...(await switched.push(piece))]
                }
                batch.push(piece)
                batchBytes += piece.length
                return out
            },
            finish: async () => {
                options.cancel?.throwIfCancelled()
                const active = current()
                const parts = active !== null ? await active.finish() : await send(true)
                options.onEntry?.(current() === null)
                return parts
            },
            close: () => {
                try {
                    if (session !== null && main === null && !ended) {
                        core.endSession(session)
                    }
                } catch {
                    // The worker is already gone.
                }
                batch = []
                answered = []
                main = null
            },
        }
    }
}
