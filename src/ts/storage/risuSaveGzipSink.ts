import * as fflate from "fflate";

/**
 * The gzip sink of the streamed `database.risudat` encoding. It imports only fflate, so the export's gzip worker can load
 * it without the database, the stores or the measurement code; `risuSave.ts` re-exports the sink for the page.
 */

/** The 11-byte header of a compressed save: the magic, then the compression flag. */
export const magicCompressedHeader = new Uint8Array([0, 82, 73, 83, 85, 83, 65, 86, 69, 0, 8]);

/** The uncompressed msgpack size at which the gzip trailer's 32-bit ISIZE field wraps; an export this large fails, as `packr.encode` does at 4 GiB. */
export const GZIP_SINK_UNCOMPRESSED_LIMIT = 2 ** 32

/** Largest slice handed to fflate in one push. fflate grows its internal input buffer only when the pushed chunk plus the bytes already buffered exceeds 163840, and keeps that size until the final push; slices of at most 65536 bytes keep it from ever growing. */
export const GZIP_SINK_SLICE_BYTES = 65536

/** Compressed output is gathered into blocks of this many bytes (the last may be smaller), so a writer receives few large pieces. */
export const GZIP_SINK_BLOCK_BYTES = 1024 * 1024

/**
 * The compressed `database.risudat` data as pieces to write in order, `pieces[0]` being the 11-byte header. `length` is
 * the sum of the piece lengths, the value the entry's length field holds.
 */
export type StreamedRisuSave = {
    length: number
    pieces: Uint8Array[]
}

export interface RisuSaveGzipSink {
    push(piece: Uint8Array): void
    finish(): StreamedRisuSave
}

/** The error of an encoding that reaches `limit` uncompressed bytes; every producer of the size check throws this text. */
export function risuSaveTooLargeError(limit: number): Error {
    return new Error(`The database (database.risudat) is too large to export: its uncompressed size reaches the limit of ${limit} bytes.`)
}

/**
 * A sink that compresses msgpack pieces into one gzip member and holds only the compressed output. `push` reads a piece
 * before returning, so a piece that is a view of the packr's buffer may be overwritten right after. `finish` makes the
 * final push and returns the header piece followed by the compressed blocks, none of which the sink writes to again.
 * Compressed bytes come out of fflate as a fresh array per call, so they are copied once, into the block being gathered.
 *
 * Contract of the producer: it owns the consistency of the tree it is reading between pushes (a producer that awaits
 * must re-establish what `encodeDatabaseWithLateColdStorage` relies on), and it owns the refusal to encode a tree that
 * holds a module stub (`encodeRisuSaveStreamed` gets it from the parts encoder's wrapper; any other producer must do the
 * same before its first push). The sink checks only the size.
 *
 * `limit` is a parameter so a test can reach the oversize error with a small input; callers use the default.
 */
export function createRisuSaveGzipSink(limit: number = GZIP_SINK_UNCOMPRESSED_LIMIT): RisuSaveGzipSink {
    const blocks: Uint8Array[] = []
    let staging = new Uint8Array(GZIP_SINK_BLOCK_BYTES)
    let used = 0
    let total = 0
    let finished = false
    const gzip = new fflate.Gzip({ mtime: 0 }, (chunk) => {
        let offset = 0
        while(offset < chunk.length){
            const take = Math.min(chunk.length - offset, staging.length - used)
            staging.set(chunk.subarray(offset, offset + take), used)
            used += take
            offset += take
            if(used === staging.length){
                // A full block leaves the sink here; the next bytes go to a new buffer.
                blocks.push(staging)
                staging = new Uint8Array(GZIP_SINK_BLOCK_BYTES)
                used = 0
            }
        }
    })
    return {
        push(piece){
            if(finished){
                throw new Error('database.risudat sink already finished')
            }
            total += piece.length
            if(total >= limit){
                throw risuSaveTooLargeError(limit)
            }
            for(let offset = 0; offset < piece.length; offset += GZIP_SINK_SLICE_BYTES){
                gzip.push(piece.subarray(offset, offset + GZIP_SINK_SLICE_BYTES))
            }
        },
        finish(){
            if(finished){
                throw new Error('database.risudat sink already finished')
            }
            finished = true
            gzip.push(new Uint8Array(0), true)
            if(used > 0){
                blocks.push(staging.slice(0, used))
            }
            // A fresh copy, so no piece handed out aliases the module constant.
            const pieces = [Uint8Array.from(magicCompressedHeader), ...blocks]
            let length = 0
            for(const piece of pieces){
                length += piece.length
            }
            return { length, pieces }
        },
    }
}

/**
 * Pushes `bytes` into `sink` as consecutive pieces of the given lengths. A batch carries its piece boundaries because
 * the 65536-byte slicing restarts at each piece start, and the compressed bytes depend on where pushes begin and end.
 */
export function pushBatch(sink: RisuSaveGzipSink, bytes: Uint8Array, lengths: readonly number[]): void {
    let offset = 0
    for(const length of lengths){
        sink.push(bytes.subarray(offset, offset + length))
        offset += length
    }
}
