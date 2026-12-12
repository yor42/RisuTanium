import { decompressSync, Deflate, deflateSync, Gunzip, Inflate } from 'fflate'

/**
 * The block worker of the `.rtb` writer and reader (`drive/rtbBlockClient.ts` is its page side). It imports only fflate, so it
 * carries no database, store or measurement code. Every message names an operation in `op`; the handler answers each
 * message with exactly one reply, and a message it does not know with an error reply, so a page that is newer than its
 * worker fails over to the calling thread instead of waiting.
 *
 * `deflate` runs `deflateSync` at the level the page names, so the compressed bytes are those the calling thread gives.
 * `inflate` feeds a body to one `Inflate` per session in 16 KiB slices, as the page's own reader does, and caps the
 * output at the entry's declared size. It judges nothing about the entry: the page checks size and CRC and redoes any
 * entry the worker could not complete, so every finding comes from the page's reader.
 * `gunzip` feeds each request's bytes to one `Gunzip` per session in a single push, so the stream's state changes exactly
 * as the page's own would; the reply states only facts (the output parts, whether a further gzip member began, whether
 * the output ended) and never a verdict. `decompress` runs `decompressSync` on one whole body.
 * `deflateStream` keeps one `Deflate` per session and pushes each cut of a request on its own, in the page's order, then
 * a final empty push when the request ends the stream, so the parts are those of the page's own piece-by-piece stream.
 */

export type BlockDeflateLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9

/** One whole body to deflate. `bytes` is a copy the page posted; the worker owns it. */
export interface BlockDeflateRequest {
    op: 'deflate'
    id: number
    bytes: Uint8Array
    level: BlockDeflateLevel
}

/**
 * One read of a deflated body. The worker keeps one `Inflate` per `session`, created by its first request. `final` is
 * set by the page on the read that carries the entry's last compressed byte and applies only to the last slice of that
 * read; `declared` is the entry's uncompressed size, which the output never passes.
 */
export interface BlockInflateRequest {
    op: 'inflate'
    id: number
    session: number
    declared: number
    bytes: Uint8Array
    final: boolean
}

/**
 * One push of a gzip stream. The worker keeps one `Gunzip` per `session`, created by its first request, and pushes
 * `bytes` into it once, whole. `final` is passed to that push as given.
 */
export interface BlockGunzipRequest {
    op: 'gunzip'
    id: number
    session: number
    bytes: Uint8Array
    final: boolean
}

/** One whole zlib, gzip or raw deflate body to inflate with `decompressSync`. `bytes` is a copy the page posted. */
export interface BlockDecompressRequest {
    op: 'decompress'
    id: number
    bytes: Uint8Array
}

/**
 * One batch of a deflate stream. The worker keeps one `Deflate` per `session`, created by its first request at `level`.
 * `bytes` is the concatenation of the page's pieces and `cuts` their lengths, which sum to `bytes.length`; each cut is
 * pushed on its own, empty ones included. `end` adds the closing push and drops the session.
 */
export interface BlockDeflateStreamRequest {
    op: 'deflateStream'
    id: number
    session: number
    level: BlockDeflateLevel
    bytes: Uint8Array
    cuts: number[]
    end: boolean
}

/** Drops a session's state; the handler gives no reply. */
export interface BlockEndRequest {
    op: 'end'
    session: number
}

/** Every operation the worker knows. */
export type BlockRequest = BlockDeflateRequest | BlockInflateRequest | BlockGunzipRequest | BlockDecompressRequest | BlockDeflateStreamRequest | BlockEndRequest

export type BlockReply =
    | { id: number, packed: Uint8Array }
    | { id: number, parts: Uint8Array[], overflow: boolean }
    /**
     * The facts of one gunzip push: its output, whether a further gzip member began during it and whether the output
     * ended during it. `overflow` is always false; it keeps the shape of an inflate reply's parts.
     */
    | { id: number, parts: Uint8Array[], overflow: false, member: boolean, final: boolean }
    /** The whole body inflated, in a buffer of exactly its size. */
    | { id: number, inflated: Uint8Array }
    /** fflate refused the stream; the session state is dropped. */
    | { id: number, inflateError: string }
    /**
     * The compressed parts of one deflate stream batch; `ended` repeats the request's `end`. `overflow` is always false; it keeps the
     * shape of an inflate reply's parts.
     */
    | { id: number, parts: Uint8Array[], overflow: false, ended: boolean }
    | { id: number, error: string }

/** Bytes fed to `Inflate` per push, so output stays in bounded parts. */
const INFLATE_FEED = 16 * 1024

function idOf(data: unknown): number {
    return typeof data === 'object' && data !== null && typeof (data as { id?: unknown }).id === 'number' ? (data as { id: number }).id : -1
}

function isLevel(value: unknown): value is BlockDeflateLevel {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 9
}

/** Cut lengths that are non-negative safe integers summing to exactly `total`. */
function isCuts(value: unknown, total: number): value is number[] {
    if (!Array.isArray(value)) {
        return false
    }
    let sum = 0
    for (const cut of value) {
        if (typeof cut !== 'number' || !Number.isSafeInteger(cut) || cut < 0) {
            return false
        }
        sum += cut
        if (sum > total) {
            return false
        }
    }
    return sum === total
}

function parseRequest(data: unknown): BlockRequest | null {
    if (typeof data !== 'object' || data === null) {
        return null
    }
    const candidate = data as {
        op?: unknown, id?: unknown, bytes?: unknown, level?: unknown, session?: unknown, declared?: unknown, final?: unknown,
        cuts?: unknown, end?: unknown,
    }
    if (candidate.op === 'end') {
        return typeof candidate.session === 'number' && Number.isInteger(candidate.session) ? { op: 'end', session: candidate.session } : null
    }
    if (typeof candidate.id !== 'number' || !Number.isInteger(candidate.id)) {
        return null
    }
    if (candidate.op === 'deflate' && candidate.bytes instanceof Uint8Array && isLevel(candidate.level)) {
        return { op: 'deflate', id: candidate.id, bytes: candidate.bytes, level: candidate.level }
    }
    if (candidate.op === 'decompress' && candidate.bytes instanceof Uint8Array) {
        return { op: 'decompress', id: candidate.id, bytes: candidate.bytes }
    }
    if (
        candidate.op === 'deflateStream' && candidate.bytes instanceof Uint8Array && isLevel(candidate.level) && typeof candidate.end === 'boolean'
        && typeof candidate.session === 'number' && Number.isInteger(candidate.session) && isCuts(candidate.cuts, candidate.bytes.length)
    ) {
        return { op: 'deflateStream', id: candidate.id, session: candidate.session, level: candidate.level, bytes: candidate.bytes, cuts: candidate.cuts, end: candidate.end }
    }
    if (
        candidate.op === 'gunzip' && candidate.bytes instanceof Uint8Array && typeof candidate.final === 'boolean'
        && typeof candidate.session === 'number' && Number.isInteger(candidate.session)
    ) {
        return { op: 'gunzip', id: candidate.id, session: candidate.session, bytes: candidate.bytes, final: candidate.final }
    }
    if (
        candidate.op === 'inflate' && candidate.bytes instanceof Uint8Array && typeof candidate.final === 'boolean'
        && typeof candidate.session === 'number' && Number.isInteger(candidate.session)
        && typeof candidate.declared === 'number' && Number.isSafeInteger(candidate.declared) && candidate.declared >= 0
    ) {
        return { op: 'inflate', id: candidate.id, session: candidate.session, declared: candidate.declared, bytes: candidate.bytes, final: candidate.final }
    }
    return null
}

/** What the worker keeps of one body between its reads. */
interface InflateState {
    inflater: Inflate
    declared: number
    produced: number
    overflow: boolean
    /** Output of the push in progress; the handler hands it out and empties it after each read. */
    parts: Uint8Array[]
}

function startSession(declared: number): InflateState {
    const state: InflateState = {
        inflater: new Inflate((chunk) => {
            if (state.overflow) {
                return
            }
            const room = state.declared - state.produced
            if (chunk.length > room) {
                if (room > 0) {
                    state.parts.push(chunk.subarray(0, room))
                }
                state.produced += room
                state.overflow = true
            } else {
                state.parts.push(chunk)
                state.produced += chunk.length
            }
        }),
        declared,
        produced: 0,
        overflow: false,
        parts: [],
    }
    return state
}

/** What the worker keeps of one gzip stream between its pushes; the flags describe the push in progress. */
interface GunzipState {
    gunzip: Gunzip
    parts: Uint8Array[]
    member: boolean
    final: boolean
}

function startGunzip(): GunzipState {
    const state: GunzipState = {
        gunzip: new Gunzip((chunk, final) => {
            state.parts.push(chunk)
            if (final) {
                state.final = true
            }
        }),
        parts: [],
        member: false,
        final: false,
    }
    state.gunzip.onmember = () => {
        state.member = true
    }
    return state
}

/** What the worker keeps of one deflate stream between its batches; `parts` is the output of the batch in progress. */
interface DeflateStreamState {
    deflater: Deflate
    level: BlockDeflateLevel
    parts: Uint8Array[]
}

function startDeflateStream(level: BlockDeflateLevel): DeflateStreamState {
    const state: DeflateStreamState = {
        deflater: new Deflate({ level }),
        level,
        parts: [],
    }
    state.deflater.ondata = (chunk) => {
        state.parts.push(chunk)
    }
    return state
}

/** The bytes in a buffer of their own size, so the reply moves exactly the bytes it carries. */
function exactlySized(bytes: Uint8Array): Uint8Array {
    return bytes.byteOffset === 0 && bytes.buffer.byteLength === bytes.length ? bytes : bytes.slice()
}

/** The handler of one worker: a reply for every message, an error reply for a malformed one or a throw. */
export function createBlockHandler(): (data: unknown) => BlockReply | null {
    const sessions = new Map<number, InflateState>()
    const gunzips = new Map<number, GunzipState>()
    const streams = new Map<number, DeflateStreamState>()
    const deflateStream = (request: BlockDeflateStreamRequest): BlockReply => {
        let state = streams.get(request.session)
        if (state !== undefined && state.level !== request.level) {
            streams.delete(request.session)
            return { id: request.id, error: 'the deflate stream changed level' }
        }
        if (state === undefined) {
            state = startDeflateStream(request.level)
            streams.set(request.session, state)
        }
        try {
            let at = 0
            for (const cut of request.cuts) {
                state.deflater.push(request.bytes.subarray(at, at + cut))
                at += cut
            }
            if (request.end) {
                state.deflater.push(new Uint8Array(0), true)
                streams.delete(request.session)
            }
        } catch (error) {
            streams.delete(request.session)
            return { id: request.id, error: error instanceof Error ? error.message : 'the block could not be processed' }
        }
        const parts = state.parts
        state.parts = []
        return { id: request.id, parts, overflow: false, ended: request.end }
    }
    const gunzip = (request: BlockGunzipRequest): BlockReply => {
        let state = gunzips.get(request.session)
        if (state === undefined) {
            state = startGunzip()
            gunzips.set(request.session, state)
        }
        try {
            state.gunzip.push(request.bytes, request.final)
        } catch (error) {
            gunzips.delete(request.session)
            return { id: request.id, inflateError: error instanceof Error ? error.message : String(error) }
        }
        const { parts, member, final } = state
        state.parts = []
        state.member = false
        state.final = false
        return { id: request.id, parts, overflow: false, member, final }
    }
    const inflate = (request: BlockInflateRequest): BlockReply => {
        let state = sessions.get(request.session)
        if (state === undefined) {
            state = startSession(request.declared)
            sessions.set(request.session, state)
        }
        const { bytes, final } = request
        for (let s = 0; s < bytes.length && !state.overflow; s += INFLATE_FEED) {
            const slice = bytes.subarray(s, Math.min(s + INFLATE_FEED, bytes.length))
            try {
                // `final` reaches only the last slice of the read, so the stream's end is checked on the entry's last byte.
                state.inflater.push(slice, final && s + slice.length === bytes.length)
            } catch (error) {
                sessions.delete(request.session)
                return { id: request.id, inflateError: error instanceof Error ? error.message : String(error) }
            }
        }
        const parts = state.parts
        state.parts = []
        return { id: request.id, parts, overflow: state.overflow }
    }
    return (data) => {
        const request = parseRequest(data)
        if (request === null) {
            return { id: idOf(data), error: 'malformed block message' }
        }
        if (request.op === 'end') {
            sessions.delete(request.session)
            gunzips.delete(request.session)
            streams.delete(request.session)
            return null
        }
        try {
            if (request.op === 'deflateStream') {
                return deflateStream(request)
            }
            if (request.op === 'inflate') {
                return inflate(request)
            }
            if (request.op === 'gunzip') {
                return gunzip(request)
            }
            if (request.op === 'decompress') {
                try {
                    return { id: request.id, inflated: exactlySized(decompressSync(request.bytes)) }
                } catch (error) {
                    return { id: request.id, inflateError: error instanceof Error ? error.message : String(error) }
                }
            }
            return { id: request.id, packed: exactlySized(deflateSync(request.bytes, { level: request.level })) }
        } catch (error) {
            return { id: request.id, error: error instanceof Error ? error.message : 'the block could not be processed' }
        }
    }
}

/** The buffers a reply moves back by transfer. */
export function blockReplyTransfer(reply: BlockReply): ArrayBuffer[] {
    if ('packed' in reply) {
        return [reply.packed.buffer as ArrayBuffer]
    }
    if ('parts' in reply) {
        return [...new Set(reply.parts.map((part) => part.buffer as ArrayBuffer))]
    }
    if ('inflated' in reply) {
        return [reply.inflated.buffer as ArrayBuffer]
    }
    return []
}

// Wires the handler only inside a worker; a page or a test that imports this module for the handler is untouched.
if (typeof document === 'undefined' && typeof self !== 'undefined' && typeof self.postMessage === 'function') {
    const handle = createBlockHandler()
    self.onmessage = (event: MessageEvent<unknown>) => {
        const reply = handle(event.data)
        if (reply !== null) {
            self.postMessage(reply, { transfer: blockReplyTransfer(reply) })
        }
    }
}
