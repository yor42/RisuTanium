/**
 * Streaming writer for the `.rtb` v1 container (single-disk ZIP64).
 *
 * The sink cannot seek, so each entry is written in one of two forms:
 * - local-header form: a body of known size at or below `bufferLimit` is held
 *   whole, so the local header carries the exact CRC and sizes;
 * - descriptor form: every other entry (a larger body, or a generated one of
 *   unknown size). The local header declares the sentinels, the CRC and sizes
 *   follow the body in a data descriptor, and the central record carries the real
 *   values in a 24-byte ZIP64 extra.
 *
 * Every sink write is awaited before the next one starts. Central records are
 * kept in 1 MiB packed chunks, not as one object per entry, so a directory of
 * several hundred thousand entries stays compact.
 */
import { Deflate, deflateSync } from 'fflate'
import { CRC32_INIT, crc32Final, crc32Update, crc32UpdateFill } from './crc32Running'
import {
    buildCentralRecord,
    buildDescriptor,
    buildEndRecords,
    buildLocalHeader,
    CENTRAL_FIXED,
    DESCRIPTOR_SIZE,
    LOCAL_FIXED,
    dosStamp,
    needsZip64,
    type DosStamp,
    type EntryForm,
    type EntryRecord,
    type ZipMethod,
} from './zip64Format'

export type { ZipMethod } from './zip64Format'

export interface ZipSink {
    write(chunk: Uint8Array): Promise<void> | void
    /** Optional: a run of `length` copies of `byte`, for sinks that need not hold it. */
    writeFill?(length: number, byte: number): Promise<void> | void
}

/** A run of one repeated byte; it reaches the sink only through `writeFill`. */
export interface FillPiece {
    readonly fillByte: number
    readonly length: number
}

export type ZipPiece = Uint8Array | FillPiece

export function fillPiece(fillByte: number, length: number): FillPiece {
    if (!Number.isSafeInteger(length) || length < 0 || !Number.isInteger(fillByte) || fillByte < 0 || fillByte > 0xFF) {
        throw new RangeError('invalid fill piece')
    }
    return { fillByte, length }
}

export const DEFAULT_BUFFER_LIMIT = 16 * 1024 * 1024
const FILL_CHUNK = 1024 * 1024
const DIRECTORY_CHUNK = 1024 * 1024
/** The ZIP64 extra of a descriptor-form local header: tag, length and two u64 sizes. */
const DESCRIPTOR_EXTRA = 20

export type DeflateLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9

/**
 * Deflates a whole local-form body off the calling thread. It never detaches or changes `data` and resolves with bytes
 * equal to `deflateSync(data, { level })`; it rejects only to abort the write (a cancel), never to report a worker
 * failure, which the deflater absorbs by deflating on the calling thread.
 */
export type BlockDeflater = (data: Uint8Array, level: DeflateLevel) => Promise<Uint8Array>

/**
 * One descriptor-form method-8 entry's deflate stream. `push` and `finish` resolve with the compressed parts that
 * `new Deflate({ level })` would have produced for the same sequence of `push(piece)` calls and the closing
 * `push(empty, true)`; the writer emits those parts in order before it pulls the next piece. `close` ends the stream and
 * never throws; the writer calls it on every exit of the entry.
 */
export interface StreamDeflater {
    push(piece: Uint8Array): Promise<Uint8Array[]>
    finish(): Promise<Uint8Array[]>
    close(): void
}

/** Opens the deflate stream of one entry. */
export type StreamDeflaterFactory = (level: DeflateLevel) => StreamDeflater

/** The deflate stream of the calling thread: fflate's `Deflate`, one `push` per piece. */
export function mainStreamDeflater(level: DeflateLevel): StreamDeflater {
    let pending: Uint8Array[] = []
    const deflater = new Deflate({ level })
    deflater.ondata = (chunk) => {
        pending.push(chunk)
    }
    const take = (): Uint8Array[] => {
        const out = pending
        pending = []
        return out
    }
    return {
        push: async (piece) => {
            deflater.push(piece)
            return take()
        },
        finish: async () => {
            deflater.push(new Uint8Array(0), true)
            return take()
        },
        close: () => undefined,
    }
}

export interface Zip64WriterOptions {
    sink: ZipSink
    /** Export start in ms; the DOS stamp of every entry (information only). */
    createdAt: number
    /** Largest body held whole; below `0xFFFFFFFF` so a local-header entry never needs a local ZIP64 extra. */
    bufferLimit?: number
    /** M6 branch: write 0, not `0xFFFFFFFF`, in the local size fields of a descriptor entry. */
    m6ZeroLocalSizes?: boolean
    /** fflate level for method 8. Not part of the format. */
    deflateLevel?: DeflateLevel
    /**
     * Deflates local-form method-8 bodies instead of `deflateSync` on the calling thread. The write of an entry still
     * waits for the result, so entries are emitted one at a time in the same order. Descriptor-form bodies stream
     * through `Deflate` on the calling thread unless `streamDeflate` is given.
     */
    deflate?: BlockDeflater
    /**
     * Opens the deflate stream of each descriptor-form method-8 entry instead of `Deflate` on the calling thread. Its
     * parts equal the calling thread's, so the entry's bytes do not depend on it. The stream may keep references to the
     * pieces it was given until the entry ends, so a piece source must not change a yielded piece before then.
     */
    streamDeflate?: StreamDeflaterFactory
}

/** The finished central directory, in the order it will be written. */
export interface ZipDirectoryView {
    chunks: Uint8Array[]
    count: number
    directoryOffset: number
    directorySize: number
}

export interface FinishOptions {
    /** Name of the entry whose central record is written first; the others keep local order. */
    firstCentral?: string
    /** Called with the finished directory before any directory byte is written; throw to fail the export. */
    validate?: (directory: ZipDirectoryView) => void | Promise<void>
}

class PackedDirectory {
    readonly parts: { bytes: Uint8Array, used: number }[] = []
    size = 0
    count = 0

    add(record: Uint8Array): void {
        let part = this.parts[this.parts.length - 1]
        if (!part || part.bytes.length - part.used < record.length) {
            part = { bytes: new Uint8Array(Math.max(DIRECTORY_CHUNK, record.length)), used: 0 }
            this.parts.push(part)
        }
        part.bytes.set(record, part.used)
        part.used += record.length
        this.size += record.length
        this.count++
    }

    /** Chunk views in file order, the record named `first` (if any) moved to the front. */
    ordered(first: Uint8Array | null): Uint8Array[] {
        const views: Uint8Array[] = []
        let lead: Uint8Array | null = null
        for (const part of this.parts) {
            let at = 0
            let from = 0
            const dv = new DataView(part.bytes.buffer)
            while (first && !lead && at < part.used) {
                const nameLength = dv.getUint16(at + 28, true)
                const length = CENTRAL_FIXED + nameLength + dv.getUint16(at + 30, true) + dv.getUint16(at + 32, true)
                if (nameLength === first.length && sameBytes(part.bytes.subarray(at + CENTRAL_FIXED, at + CENTRAL_FIXED + nameLength), first)) {
                    lead = part.bytes.subarray(at, at + length)
                    if (at > from) {
                        views.push(part.bytes.subarray(from, at))
                    }
                    from = at + length
                    break
                }
                at += length
            }
            if (part.used > from) {
                views.push(part.bytes.subarray(from, part.used))
            }
        }
        if (first && !lead) {
            throw new Error('firstCentral names no entry')
        }
        return lead ? [lead, ...views] : views
    }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) {
        return false
    }
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) {
            return false
        }
    }
    return true
}

/**
 * A stored (method 0) entry whose bytes another writer already put into the file. `size` is both the compressed and the
 * uncompressed size, `offset` the position its local header was written at.
 */
export interface ForeignEntry {
    name: string
    form: EntryForm
    crc: number
    size: number
    offset: number
}

/** What a foreign-entry producer needs to read from the writer: where the next entry starts and how it must be framed. */
export interface ForeignView {
    readonly position: number
    readonly dos: DosStamp
    readonly bufferLimit: number
}

/** Bytes a stored entry takes in the file: local header, body and, in descriptor form, the data descriptor. */
export function foreignEntryLength(nameByteLength: number, form: EntryForm, size: number): number {
    return form === 'local'
        ? LOCAL_FIXED + nameByteLength + size
        : LOCAL_FIXED + nameByteLength + DESCRIPTOR_EXTRA + size + DESCRIPTOR_SIZE
}

/** How `addStreamedOrAbandon` ended: written, or abandoned because the piece source failed (`error` is its failure). */
export type EntryOutcome = { abandoned: false } | { abandoned: true, error: unknown }

/** Carries an iterator failure through the unchanged descriptor-form writer so it is not mistaken for a sink failure. */
class SourceFailure extends Error {
    readonly reason: unknown
    constructor(reason: unknown) {
        super('the entry source failed')
        this.reason = reason
    }
}

async function* singleChunk(bytes: Uint8Array): AsyncGenerator<ZipPiece> {
    yield bytes
}

export class Zip64Writer {
    private readonly sink: ZipSink
    private readonly dos: DosStamp
    private readonly bufferLimit: number
    private readonly m6ZeroLocalSizes: boolean
    private readonly deflateLevel: DeflateLevel
    private readonly deflater: BlockDeflater | null
    private readonly streamDeflate: StreamDeflaterFactory
    private readonly directory = new PackedDirectory()
    private readonly encoder = new TextEncoder()
    private offset = 0
    private busy = false
    private failure: Error | null = null
    private finished = false

    constructor(options: Zip64WriterOptions) {
        const limit = options.bufferLimit ?? DEFAULT_BUFFER_LIMIT
        if (!Number.isSafeInteger(limit) || limit < 0 || needsZip64(limit)) {
            throw new RangeError('bufferLimit must be below 0xFFFFFFFF')
        }
        this.sink = options.sink
        this.dos = dosStamp(options.createdAt)
        this.bufferLimit = limit
        this.m6ZeroLocalSizes = options.m6ZeroLocalSizes ?? false
        this.deflateLevel = options.deflateLevel ?? 1
        this.deflater = options.deflate ?? null
        this.streamDeflate = options.streamDeflate ?? mainStreamDeflater
    }

    /** Bytes written to the sink so far. */
    get position(): number {
        return this.offset
    }

    /** The DOS stamp every entry carries. */
    get entryStamp(): DosStamp {
        return this.dos
    }

    /** Largest body held whole: a body at or below it takes the local-header form. */
    get localFormLimit(): number {
        return this.bufferLimit
    }

    /**
     * Records an entry whose header, body and descriptor another writer already put into the file. The record is built
     * exactly as `addStreamed` builds it for the same name, form, CRC and size, and the position advances by the bytes
     * that entry occupies. It checks the offset the caller expects and that `form` is the one `bufferLimit` selects, so a
     * disagreement fails the export instead of describing bytes that are not where the directory says.
     */
    addForeign(entry: ForeignEntry): Promise<void> {
        return this.run(async () => {
            if (this.m6ZeroLocalSizes) {
                throw new Error('foreign entries cannot follow the M6 local-size branch')
            }
            if (entry.offset !== this.offset) {
                throw new RangeError(`${entry.name}: expected at offset ${entry.offset}, the file is at ${this.offset}`)
            }
            if (!Number.isSafeInteger(entry.size) || entry.size < 0 || !Number.isInteger(entry.crc) || entry.crc < 0 || entry.crc > 0xFFFFFFFF) {
                throw new RangeError(`${entry.name}: the foreign entry has an invalid size or CRC`)
            }
            if ((entry.form === 'local') !== (entry.size <= this.bufferLimit)) {
                throw new RangeError(`${entry.name}: ${entry.size} bytes cannot be in ${entry.form} form at buffer limit ${this.bufferLimit}`)
            }
            const record: EntryRecord = {
                nameBytes: this.encoder.encode(entry.name),
                method: 0,
                form: entry.form,
                offset: this.offset,
                dos: this.dos,
                crc: entry.crc,
                compressedSize: entry.size,
                uncompressedSize: entry.size,
            }
            // The local header is built only to validate the name and sizes; its bytes are already in the file.
            buildLocalHeader(record, false)
            this.directory.add(buildCentralRecord(record))
            this.offset += foreignEntryLength(record.nameBytes.length, entry.form, entry.size)
        })
    }

    /** An entry whose body is already in memory. `knownSize` must equal `bytes.length`. */
    addBuffered(name: string, method: ZipMethod, bytes: Uint8Array, knownSize: number): Promise<void> {
        return this.run(async () => {
            if (bytes.length !== knownSize) {
                throw new RangeError(`${name}: body is ${bytes.length} bytes, declared ${knownSize}`)
            }
            const nameBytes = this.encoder.encode(name)
            if (knownSize <= this.bufferLimit) {
                await this.writeLocalForm(nameBytes, method, bytes)
            } else {
                await this.writeDescriptorForm(nameBytes, method, singleChunk(bytes), knownSize, name)
            }
        })
    }

    /**
     * An entry whose body arrives in pieces. With `knownSize` at or below the
     * buffer limit the body is held whole (local-header form); otherwise it is
     * streamed (descriptor form) and, when `knownSize` is given, still length-checked.
     */
    addStreamed(name: string, method: ZipMethod, pieces: AsyncIterable<ZipPiece>, knownSize: number | null): Promise<void> {
        return this.run(async () => {
            const nameBytes = this.encoder.encode(name)
            if (knownSize !== null && knownSize <= this.bufferLimit) {
                await this.writeLocalForm(nameBytes, method, await this.collect(name, pieces, knownSize))
            } else {
                await this.writeDescriptorForm(nameBytes, method, pieces, knownSize, name)
            }
        })
    }

    /**
     * A streamed entry in descriptor form that survives its own source failing: an error thrown by the iterator's
     * `next()` ends the entry as `abandoned` and the writer stays usable. The bytes already written stay in the file
     * as an unnamed region (no central record is added, and `position` counts them), so a reader of the central
     * directory never sees the entry; a reader that walks local headers in sequence stops at it. A sink error, a length
     * error or any other failure is fatal, as in `addStreamed`.
     */
    addStreamedOrAbandon(name: string, method: ZipMethod, pieces: AsyncIterable<ZipPiece>, knownSize: number | null): Promise<EntryOutcome> {
        let sourceFailure: SourceFailure | null = null
        const guarded: AsyncIterable<ZipPiece> = {
            [Symbol.asyncIterator]() {
                const inner = pieces[Symbol.asyncIterator]()
                return {
                    async next() {
                        try {
                            return await inner.next()
                        } catch (error) {
                            sourceFailure = new SourceFailure(error)
                            throw sourceFailure
                        }
                    },
                    async return(value?: unknown) {
                        if (inner.return) {
                            return await inner.return(value)
                        }
                        return { done: true as const, value: undefined }
                    },
                }
            },
        }
        let outcome: EntryOutcome = { abandoned: false }
        return this.run(async () => {
            const nameBytes = this.encoder.encode(name)
            try {
                await this.writeDescriptorForm(nameBytes, method, guarded, knownSize, name)
            } catch (error) {
                if (error instanceof SourceFailure && error === sourceFailure) {
                    outcome = { abandoned: true, error: error.reason }
                    return
                }
                throw error
            }
        }).then(() => outcome)
    }

    /** Writes the central directory and the end records. The writer is closed afterwards. */
    finish(options: FinishOptions = {}): Promise<void> {
        return this.run(async () => {
            const first = options.firstCentral === undefined ? null : this.encoder.encode(options.firstCentral)
            const chunks = this.directory.ordered(first)
            const directoryOffset = this.offset
            if (options.validate) {
                await options.validate({
                    chunks,
                    count: this.directory.count,
                    directoryOffset,
                    directorySize: this.directory.size,
                })
            }
            for (const chunk of chunks) {
                await this.emit(chunk)
            }
            await this.emit(buildEndRecords(this.directory.count, this.directory.size, directoryOffset, this.offset))
            this.finished = true
        })
    }

    private async run(work: () => Promise<void>): Promise<void> {
        if (this.failure) {
            throw this.failure
        }
        if (this.finished) {
            throw new Error('the writer is finished')
        }
        if (this.busy) {
            throw new Error('the writer is already writing an entry')
        }
        this.busy = true
        try {
            await work()
        } catch (error) {
            this.failure = error instanceof Error ? error : new Error(String(error))
            throw error
        } finally {
            this.busy = false
        }
    }

    private async emit(chunk: Uint8Array): Promise<void> {
        if (chunk.length === 0) {
            return
        }
        await this.sink.write(chunk)
        this.offset += chunk.length
    }

    private async emitFill(fillByte: number, length: number): Promise<void> {
        if (length === 0) {
            return
        }
        if (this.sink.writeFill) {
            await this.sink.writeFill(length, fillByte)
            this.offset += length
            return
        }
        const chunk = new Uint8Array(Math.min(length, FILL_CHUNK)).fill(fillByte)
        let left = length
        while (left > 0) {
            await this.emit(left >= chunk.length ? chunk : chunk.subarray(0, left))
            left -= Math.min(left, chunk.length)
        }
    }

    private async collect(name: string, pieces: AsyncIterable<ZipPiece>, knownSize: number): Promise<Uint8Array> {
        const body = new Uint8Array(knownSize)
        let at = 0
        for await (const piece of pieces) {
            const length = piece.length
            if (at + length > knownSize) {
                throw new RangeError(`${name}: body is longer than the declared ${knownSize} bytes`)
            }
            if (piece instanceof Uint8Array) {
                body.set(piece, at)
            } else {
                body.fill(piece.fillByte, at, at + length)
            }
            at += length
        }
        if (at < knownSize) {
            throw new RangeError(`${name}: body is ${at} bytes, declared ${knownSize}`)
        }
        return body
    }

    private async writeLocalForm(nameBytes: Uint8Array, method: ZipMethod, data: Uint8Array): Promise<void> {
        let body: Uint8Array
        let crc: number
        if (method === 8 && this.deflater !== null) {
            // The CRC runs on the calling thread while the deflater works; the offset is read only after the wait,
            // with `busy` held, so no other entry can move it.
            const job = this.deflater(data, this.deflateLevel)
            try {
                crc = crc32Final(crc32Update(CRC32_INIT, data))
            } catch (error) {
                job.catch(() => undefined)
                throw error
            }
            body = await job
        } else {
            body = method === 8 ? deflateSync(data, { level: this.deflateLevel }) : data
            crc = crc32Final(crc32Update(CRC32_INIT, data))
        }
        const record: EntryRecord = {
            nameBytes,
            method,
            form: 'local',
            offset: this.offset,
            dos: this.dos,
            crc,
            compressedSize: body.length,
            uncompressedSize: data.length,
        }
        await this.emit(buildLocalHeader(record, false))
        await this.emit(body)
        this.directory.add(buildCentralRecord(record))
    }

    private async writeDescriptorForm(
        nameBytes: Uint8Array,
        method: ZipMethod,
        pieces: AsyncIterable<ZipPiece>,
        knownSize: number | null,
        name: string,
    ): Promise<void> {
        const offset = this.offset
        const open: EntryRecord = {
            nameBytes, method, form: 'descriptor', offset, dos: this.dos, crc: 0, compressedSize: 0, uncompressedSize: 0,
        }
        await this.emit(buildLocalHeader(open, this.m6ZeroLocalSizes))

        let crc = CRC32_INIT
        let uncompressed = 0
        let compressed = 0
        const stream = method === 8 ? this.streamDeflate(this.deflateLevel) : null
        const drain = async (parts: Uint8Array[]) => {
            for (const chunk of parts) {
                await this.emit(chunk)
                compressed += chunk.length
            }
        }

        try {
            for await (const piece of pieces) {
                const length = piece.length
                if (knownSize !== null && uncompressed + length > knownSize) {
                    throw new RangeError(`${name}: body is longer than the declared ${knownSize} bytes`)
                }
                if (piece instanceof Uint8Array) {
                    crc = crc32Update(crc, piece)
                    if (stream) {
                        await drain(await stream.push(piece))
                    } else {
                        await this.emit(piece)
                        compressed += length
                    }
                } else if (stream) {
                    const chunk = new Uint8Array(Math.min(length, FILL_CHUNK)).fill(piece.fillByte)
                    let left = length
                    while (left > 0) {
                        const part = left >= chunk.length ? chunk : chunk.subarray(0, left)
                        crc = crc32Update(crc, part)
                        await drain(await stream.push(part))
                        left -= part.length
                    }
                } else {
                    crc = crc32UpdateFill(crc, piece.fillByte, length)
                    await this.emitFill(piece.fillByte, length)
                    compressed += length
                }
                uncompressed += length
            }
            if (stream) {
                await drain(await stream.finish())
            }
        } finally {
            stream?.close()
        }
        if (knownSize !== null && uncompressed < knownSize) {
            throw new RangeError(`${name}: body is ${uncompressed} bytes, declared ${knownSize}`)
        }
        const finalCrc = crc32Final(crc)
        await this.emit(buildDescriptor(finalCrc, compressed, uncompressed))
        this.directory.add(buildCentralRecord({ ...open, crc: finalCrc, compressedSize: compressed, uncompressedSize: uncompressed }))
    }
}
