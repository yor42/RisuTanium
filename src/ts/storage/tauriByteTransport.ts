import { invoke } from '@tauri-apps/api/core'
import { type as osType } from '@tauri-apps/plugin-os'
import type { NativeFillRequest, NativeFillResult, NativeFillTimings } from './store/contract'
import { StoreInvalidKeyError } from './store/errors'
import { tauriAddressableViolation, tauriCreatableViolation } from './store/keyRules'
import { MEASURE } from '../process/memory/measureFlag'
import { encodeStageFrame, STAGE_HEADER_BYTES } from '../android/stageFrame'
import {
    acquireSlot,
    binaryCandidate,
    binaryUsable,
    isStageFault,
    kickProbeIfUnknown,
    latchBinary,
    nextStageSeq,
    orphanSlot,
    postStageFrame,
    releaseSlot,
    stageError,
    stageFrameBytes,
    stageObserver,
    STAGE_COMMIT_WAIT_MS,
    STAGE_POST_STATUS,
    type AckResult,
    type AckWait,
    type StageEventInfo,
    type StageObserver,
    type StageSlot,
} from '../android/stageWriter'

/**
 * Byte transport between the page and the Rust side for files that do not fit
 * one safe IPC call. The Rust side is `src-tauri/src/chunked_io.rs` (the
 * `write_chunk`, `abort_chunked` and `read_range` commands) and the raw-body
 * chunk command `write_chunk_raw`.
 *
 * Two platforms use it, for two different reasons:
 *
 * - Android: the bridge carries a `Uint8Array` argument as a JSON number array
 *   (about 3.6 characters per byte), so a file is sent as base64 chunks of
 *   `WRITE_CHUNK_BYTES` and read in pieces of `READ_PIECE_BYTES`.
 * - Desktop (Windows, Linux, macOS): the web view allocates one contiguous
 *   buffer per call, several times the body size, so a call that carries a whole
 *   large file can take the whole application down. No call carries more than
 *   `CHUNK_MAX` bytes of file payload in either direction: chunks go as raw
 *   bodies (base64 `write_chunk` only after the command refuses a non-raw
 *   body), and a read is a series of `read_range` pieces of `CHUNK_MAX`.
 *
 * Everywhere else the existing whole-file calls stay: `transportKind` is the
 * single switch, and it answers `'other'` wherever the operating-system plugin
 * is missing.
 */

export const WRITE_CHUNK_COMMAND = 'write_chunk'
export const WRITE_CHUNK_RAW_COMMAND = 'write_chunk_raw'
export const ABORT_CHUNKED_COMMAND = 'abort_chunked'
export const READ_RANGE_COMMAND = 'read_range'
/** The same read as `read_range` with the reply as one base64 string; see `requestPiece`. */
export const READ_RANGE_TEXT_COMMAND = 'read_range_text'

/** Most file bytes one text read carries (also clamped by the command); a bigger piece goes over `read_range`. */
export const TEXT_RANGE_MAX_BYTES = 64 * 1024

/** Most file bytes one desktop IPC call carries, in either direction. */
export const CHUNK_MAX = 4 * 1024 * 1024

/**
 * The bytes one Android write chunk carries before base64: the command's own cap (`MAX_CHUNK_BYTES` in
 * `chunked_io.rs`), so a chunk of exactly this size is accepted. Each chunk is encoded and decoded on its own, and
 * the chunks of one file stay serial (the command appends only at the temp file's current length).
 */
export const WRITE_CHUNK_BYTES = 8 * 1024 * 1024

/** The bytes one Android read piece asks for. A file this size or smaller costs one call. */
export const READ_PIECE_BYTES = 8 * 1024 * 1024

/** Bytes after a piece in a ranged-read response: seven little-endian u64 words, the file's size first, then its identity. */
export const RANGE_TRAILER_BYTES = 56

/** Request headers of `write_chunk_raw`; the command reads the same names. */
export const CHUNK_KEY_HEADER = 'x-risu-key'
export const CHUNK_ID_HEADER = 'x-risu-id'
export const CHUNK_OFFSET_HEADER = 'x-risu-offset'
export const CHUNK_LAST_HEADER = 'x-risu-last'
export const CHUNK_DURABLE_HEADER = 'x-risu-durable'
/** Only on the last chunk: the percent-encoded key the finished file takes instead of `x-risu-key`. */
export const CHUNK_FINAL_KEY_HEADER = 'x-risu-final-key'

/** A read is retried from the start this many times when the file changes between pieces. */
const READ_RETRIES = 2

/** What `write_chunk_raw` answers with when its body did not arrive as raw bytes; nothing was written. */
const NOT_RAW_PREFIX = 'not-raw:'

/**
 * A rejection that names a missing file: `(os error 2)`, or `(os error 3)` for
 * a directory that does not exist on Windows, at the very end of the message.
 * The text before the code is localized, so only the suffix is read.
 */
export const MISSING_FILE_ERROR = /\(os error (2|3)\)\s*$/

export type TransportKind = 'android' | 'desktop' | 'other'

/**
 * Which transport this page uses. Evaluated on each call and never at module
 * load: the operating-system plugin reads an object the Tauri shell injects,
 * which the web build, the Node server page and the test runner lack.
 */
export function transportKind(): TransportKind {
    try {
        const os = osType()
        if (os === 'android') {
            return 'android'
        }
        if (os === 'windows' || os === 'linux' || os === 'macos') {
            return 'desktop'
        }
    } catch {
        // No operating-system plugin: not a Tauri shell.
    }
    return 'other'
}

/** Whether this page runs in the Android app. */
export function isAndroidTransport(): boolean {
    return transportKind() === 'android'
}

/** Whether this page runs in the desktop app (Windows, Linux or macOS). */
export function isDesktopTransport(): boolean {
    return transportKind() === 'desktop'
}

/** The bytes one read piece asks for on this platform. */
export function readPieceBytes(): number {
    return isAndroidTransport() ? READ_PIECE_BYTES : CHUNK_MAX
}

/**
 * Whether a write of `length` bytes goes through the chunk commands: always on
 * Android, above `CHUNK_MAX` on desktop (a smaller write keeps its one call),
 * never elsewhere.
 */
export function shouldChunkWrite(length: number): boolean {
    const kind = transportKind()
    return kind === 'android' || (kind === 'desktop' && length > CHUNK_MAX)
}

function errorText(error: unknown): string {
    if (typeof error === 'string') {
        return error
    }
    return String((error as { message?: unknown } | null | undefined)?.message ?? error)
}

/** Set once `write_chunk_raw` refuses a body that did not arrive raw; chunks go as base64 `write_chunk` for the rest of the page. */
let rawChunksUnavailable = false

/** Test seam: forgets that raw chunk bodies were refused. */
export function resetByteTransportForTests(): void {
    rawChunksUnavailable = false
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** The alphabet as character codes, so a group of three bytes becomes four codes with no string work. */
const BASE64_CODES = Uint8Array.from(BASE64_ALPHABET, (char) => char.charCodeAt(0))

/** Input bytes per table-encoder step; a multiple of three, so padding can only fall in the final tail. */
const TABLE_STEP_BYTES = 3 * 0x4000

/**
 * Standard base64 (RFC 4648 alphabet, `=` padding) of exactly the elements of
 * `bytes`, identical to `btoa` of the same bytes as a binary string; a view
 * encodes only its own range. One table path serves every runtime: the page
 * installs a `Uint8Array.prototype.toBase64` polyfill where the native method is
 * missing, and that polyfill concatenates per character, so dispatching on the
 * method's presence would run the slow path on exactly the WebViews that need
 * the speed. Output is built from ASCII code steps decoded and joined once.
 */
export function bytesToBase64(bytes: Uint8Array): string {
    const length = bytes.length
    const whole = length - (length % 3)
    const parts: string[] = []
    if (whole > 0) {
        const codes = BASE64_CODES
        const out = new Uint8Array((TABLE_STEP_BYTES / 3) * 4)
        const decoder = new TextDecoder()
        for (let start = 0; start < whole; start += TABLE_STEP_BYTES) {
            const end = Math.min(start + TABLE_STEP_BYTES, whole)
            let o = 0
            for (let i = start; i < end; i += 3) {
                const group = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2]
                out[o++] = codes[group >> 18]
                out[o++] = codes[(group >> 12) & 63]
                out[o++] = codes[(group >> 6) & 63]
                out[o++] = codes[group & 63]
            }
            parts.push(decoder.decode(out.subarray(0, o)))
        }
    }
    const rest = length - whole
    if (rest === 1) {
        const a = bytes[whole]
        parts.push(BASE64_ALPHABET[a >> 2] + BASE64_ALPHABET[(a & 3) << 4] + '==')
    } else if (rest === 2) {
        const a = bytes[whole]
        const b = bytes[whole + 1]
        parts.push(BASE64_ALPHABET[a >> 2] + BASE64_ALPHABET[((a & 3) << 4) | (b >> 4)] + BASE64_ALPHABET[(b & 15) << 2] + '=')
    }
    return parts.join('')
}

export function randomWriteId(): string {
    const random = crypto.getRandomValues(new Uint8Array(8))
    let id = ''
    for (const byte of random) {
        id += byte.toString(16).padStart(2, '0')
    }
    return id
}

/** The key rules of the strictest platform; the command applies the same set. */
function creatableRefusal(key: string): string | null {
    return tauriCreatableViolation(key) ?? tauriAddressableViolation(key, 'windows')
}

/**
 * The directory-flush status a write command answered: `{ flushed: boolean }`,
 * or the `flushed` of an `ok` outcome. `undefined` when the answer carries none
 * (a command of an older shape answers nothing), never `true`.
 */
export function readFlushed(answer: unknown): boolean | undefined {
    if (typeof answer === 'object' && answer !== null) {
        const flushed = (answer as { flushed?: unknown }).flushed
        if (typeof flushed === 'boolean') {
            return flushed
        }
    }
    return undefined
}

/** Turns the structured answer of `write_chunk_raw` into its flush status or a throw. */
function settleRawOutcome(key: string, outcome: unknown): boolean | undefined {
    if (typeof outcome === 'object' && outcome !== null) {
        const item = outcome as { k?: unknown; reason?: unknown; message?: unknown }
        if (item.k === 'ok') {
            return readFlushed(outcome)
        }
        if (item.k === 'invalid' && typeof item.reason === 'string') {
            throw new StoreInvalidKeyError(key, item.reason)
        }
        if (item.k === 'error' && typeof item.message === 'string') {
            throw new Error(item.message)
        }
    }
    throw new Error('write_chunk_raw returned an unreadable result')
}

/**
 * Writes one file as a series of chunks into a temp file next to the target and
 * replaces the target when the last chunk lands. A rejection anywhere means the
 * key holds its previous content, or stays absent.
 *
 * Calls must be awaited one at a time. `write` accepts bytes of any length and
 * sends them in chunks of at most the transport's chunk size; it keeps the
 * newest chunk back so that `finish` can mark the final one, so the caller must
 * not change a passed array afterwards. Nothing becomes visible at the key
 * before `finish` resolves.
 */
export interface ChunkedWriter {
    /** Queues the bytes. Rejects with the failure of an earlier chunk or of one sent now; the temp file is already removed then. */
    write(data: Uint8Array): Promise<void>
    /**
     * Sends the final chunk (an empty one when nothing was written). A resolved
     * call means the key holds every byte written. With `finalKey`, a key in the
     * folder of `key` that the final chunk carries, the temp file becomes
     * `finalKey` instead and `key` is never created; when `finalKey` already
     * holds a file the temp file is removed, that file is kept and the call
     * resolves. A `finalKey` the command refuses rejects and removes the temp file.
     */
    finish(finalKey?: string): Promise<void>
    /** Removes the temp file of an unfinished write. Never rejects; a no-op after `finish` resolved or after a failure already did so. */
    abort(): Promise<void>
    /**
     * After `finish` resolved on a durable write: `true` when every chunk's
     * command reported that all of its directory flushes succeeded, `false` when
     * any reported a failure or, with `finalKey`, kept an existing file (no flush
     * happened for it). The bytes are written either way. `undefined` before
     * `finish`, on a non-durable write, and when a command answered no status
     * (an older shape); it is never `true` on a missing answer.
     */
    readonly flushed?: boolean | undefined
    /**
     * Android only. Fills the temp from a native source: sends an empty non-last chunk 0, then asks
     * `native_asset_fill` to append the source's bytes to that temp. Must be the writer's first call: after a
     * `write`, after an earlier fill (finished, failed or still running), on a closed writer and on a non-Android
     * transport it throws before any command is sent and leaves any temp a running fill holds alone.
     *
     * It returns instead of throwing for everything the command can answer. `kind: 'ok'` moves the writer's offset to
     * the reported length, so the next `finish` sends an empty last chunk there (the command's append rule rejects
     * it unless the temp holds exactly that many bytes). Any other answer, an unreadable one or a rejected call
     * (`status` `invoke`, `malformed`) aborts the temp and fails the writer: its next `write` or `finish` throws.
     * A failure of chunk 0 throws that chunk's error (the command removes a temp it created itself).
     */
    fillFromNative?(request: NativeFillRequest): Promise<NativeFillResult>
}

export const NATIVE_ASSET_FILL_COMMAND = 'native_asset_fill'

const NATIVE_DIGEST = /^[0-9a-f]{64}$/

/** The timings of an `ok` answer, or `null` when any phase is missing or not a finite non-negative number. */
function readFillTimings(value: unknown): NativeFillTimings | null {
    if (typeof value !== 'object' || value === null) {
        return null
    }
    const item = value as Record<string, unknown>
    const out: number[] = []
    for (const name of ['open', 'read', 'hash', 'write', 'total']) {
        const phase = item[name]
        if (typeof phase !== 'number' || !Number.isFinite(phase) || phase < 0) {
            return null
        }
        out.push(phase)
    }
    return { open: out[0], read: out[1], hash: out[2], write: out[3], total: out[4] }
}

/** Classifies the answer of `native_asset_fill`; anything of another shape is `malformed`. */
function readFillAnswer(answer: unknown): NativeFillResult {
    if (typeof answer === 'object' && answer !== null) {
        const item = answer as { status?: unknown, length?: unknown, digest?: unknown, timings?: unknown, detail?: unknown }
        if (item.status === 'ok') {
            const timings = readFillTimings(item.timings)
            if (typeof item.length === 'number' && Number.isSafeInteger(item.length) && item.length >= 0
                && typeof item.digest === 'string' && NATIVE_DIGEST.test(item.digest) && timings !== null) {
                return { kind: 'ok', length: item.length, digest: item.digest, timings }
            }
        } else if (typeof item.status === 'string' && item.status !== '') {
            return { kind: 'failed', status: item.status, detail: typeof item.detail === 'string' ? item.detail : '' }
        }
    }
    return { kind: 'failed', status: 'malformed', detail: 'native_asset_fill returned an unreadable result' }
}

export interface ChunkedWriterOptions {
    /** Asks for the flushes of `writeFileDurable`. */
    durable: boolean
    /** Bytes per chunk; defaults to the platform's chunk size. */
    chunkBytes?: number
}

/** One chunk waiting to be sent: its bytes, or (base64 path) its encoding with the bytes let go, or (binary path) its frames. */
interface HeldChunk {
    length: number
    piece: Uint8Array | null
    encoded: string | null
    /** A framed chunk: every frame is encoded at hold, as a copy of the caller's bytes. */
    frames: HeldFrame[] | null
}

/** One frame of a framed chunk: the encoded frame (header and body) and where its body lands in the file. */
interface HeldFrame {
    seq: number
    offset: number
    length: number
    buffer: ArrayBuffer
}

/**
 * How an Android writer sends. `form` is fixed at the first hold. `transport` starts as `binary` for a framed writer
 * and moves to `base64` at most once, only in the post step; a plain writer is on `base64` for good.
 */
interface WriterRoute {
    form: 'framed' | 'plain'
    transport: 'binary' | 'base64'
}

/**
 * A posted frame that no commit has taken over yet: its slot follows the orphan rule if the writer fails. `acked` is set
 * by an ack of 0; `refused` holds the status of a non-zero ack, which has already latched the page and freed the slot.
 */
interface UncommittedFrame {
    slot: StageSlot
    acked: boolean
    refused: number | null
}

/**
 * Starts a chunked write of `key` (relative to AppData, without any `./`
 * prefix). Outside Android a key the store would refuse throws
 * `StoreInvalidKeyError` here, before any call and so before chunk 0, whichever
 * way the chunks travel.
 *
 * A failure of chunk 0 aborts nothing: the command removes a temp file it
 * created itself, and a temp file that already existed is not this write's.
 * A later failure asks the command to remove the temp file; that request's own
 * failure never replaces the original error. The exception is a write that
 * staged a frame on the Android binary channel: it sends the abort even when
 * chunk 0 failed, because the abort is what drops its staged entries; with a
 * random 64-bit id the temp file is this write's.
 */
export function createChunkedWriter(key: string, options: ChunkedWriterOptions): ChunkedWriter {
    const kind = transportKind()
    if (kind !== 'android') {
        const reason = creatableRefusal(key)
        if (reason !== null) {
            throw new StoreInvalidKeyError(key, reason)
        }
    }
    const { durable } = options
    const chunkBytes = options.chunkBytes ?? (kind === 'android' ? WRITE_CHUNK_BYTES : CHUNK_MAX)
    if (!Number.isSafeInteger(chunkBytes) || chunkBytes < 1) {
        throw new RangeError('a chunk holds at least one byte')
    }
    const id = randomWriteId()
    let offset = 0
    let started = false
    let pending: HeldChunk | null = null
    let failure: { error: unknown } | null = null
    let cleaned = false
    let completed = false
    let fillBegun = false
    let anyUnflushed = false
    let anyUnreported = false
    // Android route state. `route` is null until the first hold decides it, and stays null on desktop and Node.
    let route: WriterRoute | null = null
    let holdCursor = 0
    let stagedAny = false
    const frameSignal = new AbortController()
    // Framed writers only: the settlement of the latest unanswered disk command, and the first rejection of any.
    let lastDiskPending: Promise<void> | null = null
    let lastDiskError: { error: unknown } | null = null
    const uncommitted: UncommittedFrame[] = []
    let framedCleanup: Promise<void> | null = null

    /** The flush status the command answered for one chunk; `undefined` when it answered none. */
    async function sendChunk(held: HeldChunk, last: boolean, finalKey: string | undefined): Promise<boolean | undefined> {
        if (held.frames !== null) {
            return await sendFramed(held, last, finalKey)
        }
        if (route !== null && route.form === 'framed' && route.transport === 'binary') {
            throw new Error('a held chunk lost its frames')
        }
        if (kind === 'desktop' && !rawChunksUnavailable) {
            const piece = held.piece
            if (piece === null) {
                throw new Error('a raw chunk lost its bytes')
            }
            let outcome: unknown
            try {
                outcome = await invoke<unknown>(WRITE_CHUNK_RAW_COMMAND, piece, {
                    headers: {
                        [CHUNK_KEY_HEADER]: encodeURIComponent(key),
                        [CHUNK_ID_HEADER]: id,
                        [CHUNK_OFFSET_HEADER]: String(offset),
                        [CHUNK_LAST_HEADER]: last ? '1' : '0',
                        [CHUNK_DURABLE_HEADER]: durable ? '1' : '0',
                        ...(last && finalKey !== undefined ? { [CHUNK_FINAL_KEY_HEADER]: encodeURIComponent(finalKey) } : {}),
                    },
                })
            } catch (error) {
                if (!errorText(error).startsWith(NOT_RAW_PREFIX)) {
                    throw error
                }
                // Refused before any disk access: the same chunk goes again as base64.
                rawChunksUnavailable = true
                return await sendBase64(held, last, finalKey)
            }
            return settleRawOutcome(key, outcome)
        }
        return await sendBase64(held, last, finalKey)
    }

    async function sendBase64(held: HeldChunk, last: boolean, finalKey: string | undefined): Promise<boolean | undefined> {
        const data = held.encoded ?? (held.piece === null ? '' : bytesToBase64(held.piece))
        return await sendWriteChunk(data, offset, last, finalKey)
    }

    /**
     * The one `write_chunk` sender: the base64 chunks of every writer, the desktop fallback and the converted frames of
     * a framed writer. A framed writer's disk commands are serial (see `gateDisk`); every other writer invokes in this
     * function's synchronous prefix, exactly where the call was always made, so `flushPending` still issues it before
     * it holds the next chunk.
     */
    async function sendWriteChunk(data: string, at: number, last: boolean, finalKey: string | undefined): Promise<boolean | undefined> {
        const framed = route !== null && route.form === 'framed'
        if (framed) {
            gateDisk()
            while (lastDiskPending !== null) {
                await lastDiskPending
                gateDisk()
            }
        }
        const call = invoke<unknown>(WRITE_CHUNK_COMMAND, {
            key, id, offset: at, data, last, durable,
            ...(last && finalKey !== undefined ? { finalKey } : {}),
        })
        if (!framed) {
            return readFlushed(await call)
        }
        await trackDisk(call)
        return finishSend()
    }

    /**
     * A framed writer's send ends with the writer's first error: a failure (a caller abort, or an error already
     * thrown) wins over whatever the awaited command answered, and a rejection of any command is rethrown unchanged.
     */
    function gateDisk(): void {
        if (route !== null && route.form === 'framed' && failure !== null) {
            throw failure.error
        }
        if (lastDiskError !== null) {
            throw lastDiskError.error
        }
    }

    /** After an await inside a framed send: throws the first error when there is one, else the send is neutral. */
    function finishSend(): true {
        gateDisk()
        return true
    }

    /**
     * Attaches the settlement handler of one disk command of a framed writer, when the command is created. An answer
     * sets `started` and folds its flush status; a rejection is recorded once and latches binary iff its text is one
     * of the stage faults. `settled` never rejects, unless a MEASURE observer hook throws, and is the writer's `lastDiskPending` until it settles.
     */
    function trackDisk(call: Promise<unknown>, onSettled?: () => void | Promise<void>): Promise<void> {
        const settled: Promise<void> = call.then(
            (answer) => {
                started = true
                const status = readFlushed(answer)
                if (status === false) {
                    anyUnflushed = true
                } else if (status === undefined) {
                    anyUnreported = true
                }
            },
            (error: unknown) => {
                lastDiskError ??= { error }
                if (isStageFault(errorText(error))) {
                    latchBinary()
                }
            },
        ).then(onSettled).then(() => {
            if (lastDiskPending === settled) {
                lastDiskPending = null
            }
        })
        lastDiskPending = settled
        return settled
    }

    /** The classified answer of `native_asset_fill` for this writer's temp; a rejected call is `invoke`. */
    async function callNativeFill(request: NativeFillRequest): Promise<NativeFillResult> {
        try {
            return readFillAnswer(await invoke<unknown>(NATIVE_ASSET_FILL_COMMAND, {
                key, id, uri: request.uri, size: request.size, windows: request.windows,
            }))
        } catch (error) {
            return { kind: 'failed', status: 'invoke', detail: errorText(error) }
        }
    }

    async function removeTemp(): Promise<void> {
        // A writer that never held (route null) and a plain writer take the plain path: nothing was staged.
        if (route !== null && route.form === 'framed') {
            framedCleanup ??= runFramedCleanup()
            return framedCleanup
        }
        if (!started || cleaned) {
            return
        }
        cleaned = true
        try {
            await invoke<void>(ABORT_CHUNKED_COMMAND, { key, id })
        } catch {
            // The leftover temp is removed by the boot sweep.
        }
    }

    /**
     * The failure path of a framed writer, run once. The caller has set `failure`; the signal ends a queued `acquire`.
     * It waits for the writer's last disk command, whatever it answered, and only then sends `abort_chunked`, which
     * also drops this write's staged entries. It is sent when a frame was posted or a disk command answered. Posted
     * frames no commit took over go to the orphan rule: a frame whose ack of 0 had arrived before the abort was sent is
     * freed once the drop call resolved (Rust drops at the command's arrival, so that frame was staged before the
     * drop); any other waits for its expiry, because it may still arrive and stay staged.
     */
    async function runFramedCleanup(): Promise<void> {
        cleaned = true
        frameSignal.abort()
        while (lastDiskPending !== null) {
            await lastDiskPending
        }
        let dropped = false
        // Sampled in the same synchronous step as the abort invoke: an ack that lands later says nothing about
        // whether the frame was staged before Rust dropped the write's entries.
        const ackedBeforeAbort = new Set(uncommitted.filter((entry) => entry.acked))
        if (stagedAny || started) {
            try {
                await invoke<void>(ABORT_CHUNKED_COMMAND, { key, id })
                dropped = true
            } catch {
                // The leftover temp is removed by the boot sweep; the staged entries expire.
            }
        }
        for (const entry of uncommitted.splice(0)) {
            if (dropped && ackedBeforeAbort.has(entry)) {
                releaseSlot(entry.slot)
            } else {
                orphanSlot(entry.slot)
            }
        }
    }

    /**
     * Decides the route at the first hold of an Android writer: `framed` iff the page may use the binary channel for a
     * piece of this size and no native fill has begun; otherwise `plain`. A visible first hold while the probe is
     * unknown starts the probe and is plain. The form never changes afterwards.
     */
    function decideRoute(length: number): WriterRoute {
        let form: WriterRoute['form'] = 'plain'
        if (!fillBegun) {
            if (binaryCandidate(length)) {
                form = 'framed'
            } else {
                kickProbeIfUnknown()
            }
        }
        if (MEASURE) {
            stageObserver()?.onFirstHold?.(length, form)
        }
        return { form, transport: form === 'framed' ? 'binary' : 'base64' }
    }

    /**
     * Holds one chunk for sending. Where the chunk travels as base64 the text is
     * made now and the bytes are let go, so the held chunk and the one in flight
     * are two encodings and no raw copy; where it travels raw the bytes stay.
     * A framed chunk on the binary transport is encoded now as frames of at most one frame size, each a copy: the
     * caller may reuse its array after `write()` returns. Later holds read only the writer's route and cursor, never
     * the page state.
     */
    function hold(piece: Uint8Array): HeldChunk {
        if (kind === 'desktop' && !rawChunksUnavailable) {
            return { length: piece.length, piece, encoded: null, frames: null }
        }
        if (kind === 'android') {
            route ??= decideRoute(piece.length)
            const cursor = holdCursor
            holdCursor += piece.length
            if (route.form === 'framed' && route.transport === 'binary') {
                const frameBytes = stageFrameBytes()
                const frames: HeldFrame[] = []
                let start = 0
                do {
                    const end = Math.min(start + frameBytes, piece.length)
                    const seq = nextStageSeq()
                    frames.push({ seq, offset: cursor + start, length: end - start, buffer: encodeStageFrame(seq, id, cursor + start, piece.subarray(start, end)) })
                    start = end
                } while (start < piece.length)
                return { length: piece.length, piece: null, encoded: null, frames }
            }
        }
        return { length: piece.length, piece: null, encoded: bytesToBase64(piece), frames: null }
    }

    /**
     * Sends a framed chunk. On the binary transport each frame goes through the post step and its commit; the commit
     * does not wait for the frame's own-seq ack, Rust's commit waits for the frame itself, so a frame is posted as soon
     * as the previous commit was invoked (at most two frames of a write are posted and unsettled). An ack only routes a
     * refusal (`classifyAck`); an ack that never comes raises no fault, and a frame that never arrives is the commit's
     * missing-stage answer. A frame the post step refuses moves the writer to the base64 transport, and that frame and
     * every later unposted one go as `write_chunk` of the frame's body at the frame's offset. A chunk met by the
     * base64 transport goes that way from its first frame. A send on the binary transport ends right after its last
     * frame's commit is invoked (the commit stays unanswered), except for the last chunk, which awaits it.
     */
    async function sendFramed(held: HeldChunk, last: boolean, finalKey: string | undefined): Promise<true> {
        const frames = held.frames
        if (frames === null || route === null || route.form !== 'framed') {
            throw new Error('a framed send needs a framed route')
        }
        const watcher = MEASURE ? stageObserver() : null
        let index = 0
        if (route.transport === 'binary') {
            for (; index < frames.length; index++) {
                const frame = frames[index]
                const finalFrame = index === frames.length - 1
                const info = { id, offset: frame.offset, length: frame.length }
                const answer = await acquireSlot(frame.length, frameSignal.signal)
                // From here to the post there is no await: the checks and the post see one page state.
                if (failure !== null) {
                    if (answer !== 'switch') {
                        releaseSlot(answer)
                    }
                    throw failure.error
                }
                if (answer === 'switch' || !binaryUsable()) {
                    if (answer !== 'switch') {
                        releaseSlot(answer)
                    }
                    route.transport = 'base64'
                    if (watcher !== null) {
                        await watcher.onRouteSwitch?.({ id })
                    }
                    break
                }
                stagedAny = true
                let wait: AckWait
                try {
                    wait = postStageFrame(answer, frame.buffer, frame.seq)
                } catch {
                    latchBinary()
                    orphanSlot(answer)
                    throw stageError(STAGE_POST_STATUS)
                }
                const entry: UncommittedFrame = { slot: answer, acked: false, refused: null }
                uncommitted.push(entry)
                void wait.done.then((result) => classifyAck(entry, result, info, watcher))
                if (watcher !== null) {
                    await watcher.afterFramePost?.(info)
                    await watcher.beforeCommit?.(info)
                }
                await sendCommit(frame, entry, last && finalFrame, finalKey, watcher)
            }
        }
        for (; index < frames.length; index++) {
            const frame = frames[index]
            const finalBody = last && index === frames.length - 1
            await sendWriteChunk(bytesToBase64(new Uint8Array(frame.buffer, STAGE_HEADER_BYTES)), frame.offset, finalBody, finalKey)
        }
        return true
    }

    /**
     * Routes one frame's own-seq ack, not awaited by the send. A non-zero status latches binary, takes the entry out of
     * `uncommitted` when no commit has taken it over, frees its slot and marks the entry refused, so its commit is not
     * invoked (or, when it already was, answers the refusal's status). A status of 0 marks the entry acked. A timeout
     * does nothing: the commit's bounded wait is the only authority on a frame that never arrived.
     */
    function classifyAck(entry: UncommittedFrame, result: AckResult, info: StageEventInfo, watcher: StageObserver | null): void {
        if (result.kind === 'timeout') {
            return
        }
        if (result.status !== 0) {
            latchBinary()
            const at = uncommitted.indexOf(entry)
            if (at >= 0) {
                uncommitted.splice(at, 1)
            }
            releaseSlot(entry.slot)
            entry.refused = result.status
            return
        }
        entry.acked = true
        if (watcher !== null) {
            // Observers never move the ordering: neither a throw nor a rejection of this hook reaches the writer.
            try {
                void Promise.resolve(watcher.onFrameAcked?.(info)).catch(() => undefined)
            } catch {
                // A synchronous throw of an observer is ignored.
            }
        }
    }

    /**
     * Invokes `stage_commit_chunk` for one posted frame, which Rust's commit waits for (`waitMs`). The slot is freed
     * at the commit's settlement, answered or rejected: the command takes the staged entry before any other step, so at
     * any answer Rust holds nothing for that frame. A frame that arrives after a wait ended stays staged until a reload
     * or age eviction; that answer is a stage fault, which latches, so no later put of this page meets it. The last frame of the last chunk (`lastFrame`) awaits its commit;
     * every other commit stays unanswered when the send returns, and the next disk command waits for it. A frame whose
     * ack was refused invokes nothing; one refused after the invoke turns the commit's missing-stage rejection into the
     * refusal's status.
     */
    async function sendCommit(
        frame: HeldFrame,
        entry: UncommittedFrame,
        lastFrame: boolean,
        finalKey: string | undefined,
        watcher: ReturnType<typeof stageObserver>,
    ): Promise<void> {
        gateDisk()
        while (lastDiskPending !== null) {
            await lastDiskPending
            gateDisk()
        }
        if (entry.refused !== null) {
            throw stageError(entry.refused)
        }
        const at = uncommitted.indexOf(entry)
        if (at >= 0) {
            uncommitted.splice(at, 1)
        }
        const info = { id, offset: frame.offset, length: frame.length }
        const call = invoke<unknown>('stage_commit_chunk', {
            key, id, offset: frame.offset, length: frame.length, last: lastFrame, durable, waitMs: STAGE_COMMIT_WAIT_MS,
            ...(lastFrame && finalKey !== undefined ? { finalKey } : {}),
        }).catch((error: unknown) => {
            if (entry.refused !== null && isStageFault(errorText(error))) {
                throw stageError(entry.refused)
            }
            throw error
        })
        const settled = trackDisk(call, async () => {
            releaseSlot(entry.slot)
            if (watcher !== null) {
                await watcher.onCommitAnswered?.(info)
            }
        })
        if (lastFrame) {
            await settled
            finishSend()
        }
    }

    /**
     * Sends the held chunk and, while its call is pending, holds `next` (the
     * encode of the following chunk overlaps the call). Chunks stay strictly
     * serial on the wire: the next one goes only after this call settles. The
     * call's own failure wins over a failure of the encode; an encode that
     * fails after a successful call fails the write.
     */
    async function flushPending(last: boolean, finalKey?: string, next?: Uint8Array): Promise<HeldChunk | null> {
        const held = pending
        pending = null
        if (held === null) {
            return null
        }
        const sending = sendChunk(held, last, finalKey)
        let heldNext: HeldChunk | null = null
        let encodeFailure: { error: unknown } | null = null
        if (next !== undefined) {
            try {
                heldNext = hold(next)
            } catch (error) {
                encodeFailure = { error }
            }
        }
        let status: boolean | undefined
        try {
            status = await sending
        } catch (error) {
            failure = { error }
            await removeTemp()
            throw error
        }
        if (status === false) {
            anyUnflushed = true
        } else if (status === undefined) {
            anyUnreported = true
        }
        started = true
        offset += held.length
        if (encodeFailure !== null) {
            failure = encodeFailure
            await removeTemp()
            throw encodeFailure.error
        }
        return heldNext
    }

    function assertOpen(): void {
        if (failure !== null) {
            throw failure.error
        }
        if (completed || cleaned) {
            throw new Error('the chunked write is already closed')
        }
    }

    return {
        get flushed(): boolean | undefined {
            if (!durable || !completed) {
                return undefined
            }
            // One failed flush decides the answer; a chunk that reported nothing leaves it unknown.
            return anyUnflushed ? false : anyUnreported ? undefined : true
        },

        async fillFromNative(request: NativeFillRequest): Promise<NativeFillResult> {
            if (kind !== 'android') {
                throw new Error('a native fill needs the Android transport')
            }
            assertOpen()
            // No invoke and no abort on a refusal: an earlier fill may still hold the temp.
            if (fillBegun || started || pending !== null || offset !== 0) {
                throw new Error('a native fill must be the first and only call that fills the writer')
            }
            fillBegun = true
            // Chunk 0 creates the empty temp the command appends to; a failure here throws and aborts nothing.
            pending = hold(new Uint8Array(0))
            await flushPending(false)
            const result = await callNativeFill(request)
            if (result.kind === 'ok') {
                offset = result.length
                return result
            }
            failure = { error: new Error(`the native fill failed: ${result.status}`) }
            await removeTemp()
            return result
        },

        async write(data: Uint8Array): Promise<void> {
            assertOpen()
            if (fillBegun) {
                throw new Error('the chunked write was filled natively and takes no more bytes')
            }
            for (let start = 0; start < data.length; start += chunkBytes) {
                assertOpen()
                const piece = data.subarray(start, Math.min(start + chunkBytes, data.length))
                if (pending !== null) {
                    const next = await flushPending(false, undefined, piece)
                    if (failure === null) {
                        pending = next
                    }
                } else {
                    try {
                        pending = hold(piece)
                    } catch (error) {
                        failure = { error }
                        await removeTemp()
                        throw error
                    }
                }
            }
        },

        async finish(finalKey?: string): Promise<void> {
            assertOpen()
            if (finalKey !== undefined && kind !== 'android') {
                // The command applies the same rules; refusing here keeps a bad name from costing the last chunk.
                const reason = creatableRefusal(finalKey)
                if (reason !== null) {
                    const error = new StoreInvalidKeyError(finalKey, reason)
                    failure = { error }
                    await removeTemp()
                    throw error
                }
            }
            if (pending === null) {
                pending = { length: 0, piece: new Uint8Array(0), encoded: null, frames: null }
                if (kind === 'android') {
                    // A finish with nothing held is plain: the empty last chunk is one base64 call.
                    route ??= { form: 'plain', transport: 'base64' }
                }
            }
            await flushPending(true, finalKey)
            completed = true
        },

        async abort(): Promise<void> {
            pending = null
            if (completed) {
                return
            }
            failure ??= { error: new Error('the chunked write was aborted') }
            await removeTemp()
        },
    }
}

/**
 * Writes `bytes` to `key` (relative to AppData, without any `./` prefix) in
 * chunks, and replaces the file when the last chunk lands. A rejection means the
 * key holds its previous content, or stays absent. Resolves with the writer's
 * `flushed` status: `false` when any chunk answered `false` (even if another
 * answered nothing), otherwise `undefined` when the write is not durable or
 * at least one chunk answered nothing, otherwise `true`.
 */
export async function writeChunked(
    key: string,
    bytes: Uint8Array,
    durable: boolean,
    chunkBytes?: number,
): Promise<boolean | undefined> {
    const writer = createChunkedWriter(key, { durable, chunkBytes })
    await writer.write(bytes)
    await writer.finish()
    return writer.flushed
}

/** The file changed, vanished or answered short between two pieces of one read. */
export class RangeReadChangedError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'RangeReadChangedError'
    }
}

export interface RangePiece {
    bytes: Uint8Array
    total: number
    identity: string
}

/** One piece of a ranged read, with what the trailer said about the file at that moment. */
export interface RangedPiece {
    bytes: Uint8Array
    /** Where the piece starts in the file. */
    offset: number
    /** The file's size as the trailer reported it; equal on every piece of one read. */
    total: number
    /** The file's identity as the trailer reported it; equal on every piece of one read. */
    identity: string
}

export interface RangedReadOptions {
    /**
     * The key is small and a pass that must finish while the page is hidden reads it: while
     * `shouldBypassFrozenPagePaths()` holds, its pieces of at most `TEXT_RANGE_MAX_BYTES` go over
     * `read_range_text`. Other keys, other platforms and a visible page keep `read_range`.
     */
    frozenSafe?: boolean
}

type RangeResponse = ArrayBuffer | ArrayBufferView | readonly number[]

/**
 * The bytes of a command reply that carries raw bytes, or `null` when the reply
 * is not bytes. The bridge delivers an `ArrayBuffer`, a view, or (after its
 * fast channel fails) a plain number array; a view is read through its own
 * `byteOffset` and `byteLength`, and every element of an array must be a byte.
 */
export function bridgeReplyBytes(response: unknown): Uint8Array | null {
    if (response instanceof ArrayBuffer) {
        return new Uint8Array(response)
    }
    if (ArrayBuffer.isView(response)) {
        return new Uint8Array(response.buffer, response.byteOffset, response.byteLength)
    }
    if (Array.isArray(response)) {
        const bytes = new Uint8Array(response.length)
        for (let i = 0; i < response.length; i++) {
            const value: unknown = response[i]
            if (typeof value !== 'number' || (value & 255) !== value) {
                return null
            }
            bytes[i] = value
        }
        return bytes
    }
    return null
}

function responseBytes(response: RangeResponse): Uint8Array {
    const bytes = bridgeReplyBytes(response)
    if (bytes === null) {
        throw new Error('the range read answered something other than bytes')
    }
    return bytes
}

/**
 * The `read_range` and `read_range_text` invokes since the last `takeRangeReadStats`, as a measurement build counts them.
 * Size probes (`statStoredSize`) are left out of every field: they are not in `reads`, `ms`, `wallMs` or `maxInFlight`.
 */
export interface RangeReadStats {
    /** Invokes made by any reader on the page, so an upper bound for one export's reads. */
    reads: number
    /** The invokes' own milliseconds added up; invokes run at once, so this exceeds the wall time. */
    ms: number
    /** Milliseconds during which at least one invoke was in flight. */
    wallMs: number
    /** The share of `reads` and `ms` that named a `store2/` key. */
    store2Reads: number
    store2Ms: number
    /** The most invokes in flight at once since the last take; a take starts it at the count in flight then. */
    maxInFlight: number
}

interface RangeReadMark {
    startedAt: number
    store2: boolean
    text: boolean
}

function emptyRangeStats(): RangeReadStats {
    return { reads: 0, ms: 0, wallMs: 0, store2Reads: 0, store2Ms: 0, maxInFlight: 0 }
}

let rangeStats: RangeReadStats = emptyRangeStats()
let rangeInFlight = 0
let rangeBusySince = 0
let rangeClock: () => number = () => performance.now()

/** Test seam: replaces the clock the counter reads and forgets the counts; `null` restores the clock. */
export function setRangeReadClockForTest(clock: (() => number) | null): void {
    rangeClock = clock ?? (() => performance.now())
    rangeStats = emptyRangeStats()
    rangeInFlight = 0
    rangeBusySince = 0
    textReadCount = 0
}

/**
 * Measurement builds only (`MEASURE`): the `read_range` invokes counted since the last take, which also clears the
 * counts; `null` otherwise. An invoke still in flight counts its wall time up to now and carries on from now.
 */
export function takeRangeReadStats(): RangeReadStats | null {
    if (!MEASURE) {
        return null
    }
    const stats = rangeStats
    rangeStats = emptyRangeStats()
    // Invokes still in flight belong to the next window's peak too.
    rangeStats.maxInFlight = rangeInFlight
    if (rangeInFlight > 0) {
        try {
            const now = rangeClock()
            stats.wallMs += now - rangeBusySince
            rangeBusySince = now
        } catch {
            // A failing clock loses this window's wall time and nothing else.
        }
    }
    return stats
}

/** The `read_range_text` invokes that ended since the page started (measurement builds only); no take clears it. */
let textReadCount = 0

/** Measurement builds only: the `read_range_text` invokes counted so far, so a run can show the hidden-page path was taken; `null` otherwise. */
export function peekTextReadCount(): number | null {
    return MEASURE ? textReadCount : null
}

function beginRangeRead(key: string, text: boolean): RangeReadMark | null {
    try {
        const startedAt = rangeClock()
        if (rangeInFlight === 0) {
            rangeBusySince = startedAt
        }
        rangeInFlight += 1
        if (rangeInFlight > rangeStats.maxInFlight) {
            rangeStats.maxInFlight = rangeInFlight
        }
        return { startedAt, store2: key.startsWith('store2/'), text }
    } catch {
        return null
    }
}

function endRangeRead(mark: RangeReadMark): void {
    rangeInFlight -= 1
    try {
        const now = rangeClock()
        const ms = now - mark.startedAt
        rangeStats.reads += 1
        rangeStats.ms += ms
        if (mark.text) {
            textReadCount += 1
        }
        if (mark.store2) {
            rangeStats.store2Reads += 1
            rangeStats.store2Ms += ms
        }
        if (rangeInFlight === 0) {
            rangeStats.wallMs += now - rangeBusySince
        }
    } catch {
        // A failing clock loses this invoke's record and nothing else.
    }
}

const BASE64_REVERSE = (() => {
    const table = new Int16Array(256).fill(-1)
    for (let i = 0; i < BASE64_CODES.length; i++) {
        table[BASE64_CODES[i]] = i
    }
    return table
})()

/** The 6-bit value of a base64 character code, or -1 for anything outside the alphabet (`=` included). */
function sextet(code: number): number {
    return code < 256 ? BASE64_REVERSE[code] : -1
}

/**
 * Strict standard base64 (RFC 4648 alphabet, `=` padding, no whitespace) to bytes.
 * The output is allocated once at its exact size and filled in one pass; any other
 * character, a length that is not a multiple of four or padding anywhere but the end throws.
 */
export function base64ToBytes(text: string): Uint8Array {
    const length = text.length
    if (length % 4 !== 0) {
        throw new Error('the base64 reply has a length that is not a multiple of four')
    }
    if (length === 0) {
        return new Uint8Array(0)
    }
    let padding = 0
    if (text.charCodeAt(length - 1) === 61) {
        padding = text.charCodeAt(length - 2) === 61 ? 2 : 1
    }
    const out = new Uint8Array((length / 4) * 3 - padding)
    const fullEnd = padding === 0 ? length : length - 4
    let o = 0
    for (let i = 0; i < fullEnd; i += 4) {
        const a = sextet(text.charCodeAt(i))
        const b = sextet(text.charCodeAt(i + 1))
        const c = sextet(text.charCodeAt(i + 2))
        const d = sextet(text.charCodeAt(i + 3))
        if ((a | b | c | d) < 0) {
            throw new Error('the base64 reply has an invalid character')
        }
        const group = (a << 18) | (b << 12) | (c << 6) | d
        out[o++] = group >> 16
        out[o++] = (group >> 8) & 255
        out[o++] = group & 255
    }
    if (padding > 0) {
        const i = fullEnd
        const a = sextet(text.charCodeAt(i))
        const b = sextet(text.charCodeAt(i + 1))
        const c = padding === 1 ? sextet(text.charCodeAt(i + 2)) : 0
        if ((a | b | c) < 0) {
            throw new Error('the base64 reply has an invalid character')
        }
        const group = (a << 18) | (b << 12) | (c << 6)
        out[o++] = group >> 16
        if (padding === 1) {
            out[o++] = (group >> 8) & 255
        }
    }
    return out
}

/**
 * Whether this page may be frozen with work pending: the Android app with its page
 * hidden. The system freezes a hidden WebView's event loop after a while, and a
 * frozen page delivers no timer, message or large raw reply, so work that must
 * finish while hidden avoids all three. Safe where `document` does not exist.
 */
export function shouldBypassFrozenPagePaths(): boolean {
    return isAndroidTransport() && typeof document !== 'undefined' && document.visibilityState === 'hidden'
}

/** Whether a read of `len` bytes of a frozen-safe key goes over the text command now. */
function usesTextRead(frozenSafe: boolean, len: number): boolean {
    return frozenSafe && len <= TEXT_RANGE_MAX_BYTES && shouldBypassFrozenPagePaths()
}

async function requestPiece(key: string, offset: number, len: number, text = false, counted = true): Promise<RangePiece> {
    const mark = MEASURE && counted ? beginRangeRead(key, text) : null
    let response: Uint8Array
    try {
        if (text) {
            // Fork-local command (`read_range_text` in src-tauri/src/lib.rs). A frozen page still receives a
            // reply that Tauri delivers by evaluating script, which is every JSON reply that does not start
            // with `{` or `[` and every error; a Raw reply of 1 KiB or more instead goes through a fetch the
            // frozen page never answers. The base64 string is such a reply. This holds for Tauri 2.12.1;
            // re-check it against the `ipc/protocol.rs` reply path and `ipc/channel.rs` thresholds whenever Tauri is updated.
            const reply = await invoke<string>(READ_RANGE_TEXT_COMMAND, { key, offset, len })
            if (typeof reply !== 'string') {
                throw new Error('the text range read answered something other than a string')
            }
            response = base64ToBytes(reply)
        } else {
            response = responseBytes(await invoke<RangeResponse>(READ_RANGE_COMMAND, { key, offset, len }))
        }
    } finally {
        if (mark !== null) {
            endRangeRead(mark)
        }
    }
    return splitRangeReply(response, key)
}

/**
 * Splits one range reply into the piece and what its fixed trailer says (the file's size, first word, and its identity).
 * `label` names the read in an error. A reply of any other shape than piece plus trailer throws.
 */
export function splitRangeReply(response: Uint8Array, label: string): RangePiece {
    if (response.length < RANGE_TRAILER_BYTES) {
        throw new Error(`the range read of ${label} answered ${response.length} bytes, fewer than its trailer`)
    }
    const pieceLength = response.length - RANGE_TRAILER_BYTES
    const trailer = response.subarray(pieceLength)
    const words = new DataView(trailer.buffer, trailer.byteOffset, trailer.byteLength)
    const total = Number(words.getBigUint64(0, true))
    if (!Number.isSafeInteger(total)) {
        throw new Error(`the range read of ${label} reported the size ${total}`)
    }
    let identity = ''
    for (const byte of trailer) {
        identity += byte.toString(16).padStart(2, '0')
    }
    return { bytes: response.subarray(0, pieceLength), total, identity }
}

/**
 * The stored size of the file at `key` in bytes, from a zero-length `read_range`
 * whose reply is only the trailer, so no file body crosses the bridge. A missing
 * file rejects with the command's own error, which `MISSING_FILE_ERROR` matches.
 * Measurement builds do not count this invoke as a range read.
 */
export async function statStoredSize(key: string): Promise<number> {
    const piece = await requestPiece(key, 0, 0, false, false)
    return piece.total
}

/**
 * Reads the file at `key` (relative to AppData, without any `./` prefix) piece
 * by piece, in order, and yields each piece with the size and identity the
 * trailer reported. The first piece is always yielded, empty for an empty file;
 * its `total` is the size every later piece is checked against.
 *
 * A missing file on the first piece rejects with the command's own error, which
 * ends in `(os error 2)`. After the first piece the read never continues over
 * a change: a file that vanishes, changes size or identity, or answers nothing
 * before the end rejects with `RangeReadChangedError`, and one that answers
 * more than it holds rejects with an `Error`. No restart happens here; the
 * caller decides what a change means. The pieces are views into the responses,
 * so a caller that keeps one past the next `next()` keeps its whole response.
 */
export async function* readRangedPieces(key: string, pieceBytes: number = readPieceBytes(), options: RangedReadOptions = {}): AsyncGenerator<RangedPiece, void, undefined> {
    const frozenSafe = options.frozenSafe === true
    // A frozen-safe key asks for at most the text cap while the page may freeze; the rest, if any, is continued.
    const firstLength = frozenSafe && shouldBypassFrozenPagePaths() ? Math.min(pieceBytes, TEXT_RANGE_MAX_BYTES) : pieceBytes
    // An error here is the caller's: a missing file is how an absent key shows.
    const first = await requestPiece(key, 0, firstLength, usesTextRead(frozenSafe, firstLength))
    if (first.bytes.length > first.total) {
        throw new Error(`the range read of ${key} returned ${first.bytes.length} bytes of a ${first.total}-byte file`)
    }
    if (first.bytes.length === 0 && first.total > 0) {
        throw new RangeReadChangedError(`the range read of ${key} returned nothing at 0 of ${first.total} bytes`)
    }
    yield { bytes: first.bytes, offset: 0, total: first.total, identity: first.identity }
    let filled = first.bytes.length
    while (filled < first.total) {
        let piece: RangePiece
        try {
            const length = Math.min(pieceBytes, first.total - filled)
            piece = await requestPiece(key, filled, length, usesTextRead(frozenSafe, length))
        } catch (error) {
            // A file that vanishes between pieces was replaced or deleted mid-read; it is not an absent key.
            if (MISSING_FILE_ERROR.test(errorText(error))) {
                throw new RangeReadChangedError(`${key} went missing while it was read`)
            }
            throw error
        }
        if (piece.total !== first.total || piece.identity !== first.identity) {
            throw new RangeReadChangedError(`${key} changed while it was read`)
        }
        if (piece.bytes.length === 0) {
            throw new RangeReadChangedError(`the range read of ${key} returned nothing at ${filled} of ${first.total} bytes`)
        }
        if (filled + piece.bytes.length > first.total) {
            throw new Error(`the range read of ${key} returned more than the ${first.total} bytes of the file`)
        }
        yield { bytes: piece.bytes, offset: filled, total: first.total, identity: first.identity }
        filled += piece.bytes.length
    }
}

async function readPieces(key: string, pieceBytes: number, options: RangedReadOptions): Promise<Uint8Array> {
    let out: Uint8Array | null = null
    for await (const piece of readRangedPieces(key, pieceBytes, options)) {
        if (piece.offset === 0) {
            if (piece.bytes.length === piece.total) {
                return piece.bytes
            }
            out = new Uint8Array(piece.total)
        }
        out?.set(piece.bytes, piece.offset)
    }
    return out ?? new Uint8Array(0)
}

/**
 * Reads the whole file at `key` (relative to AppData, without any `./` prefix)
 * in pieces and returns exactly its bytes. A file of `pieceBytes` or fewer
 * costs one call. A short piece is continued from where it stopped. A piece
 * that returns nothing before the end, or a file that changes or goes missing
 * between pieces, restarts the read at most twice and then rejects; the result is never
 * padded or mixed from two files. A missing file on the first piece rejects
 * with the command's own error, which ends in `(os error 2)`.
 */
export async function readRanged(key: string, pieceBytes: number = readPieceBytes(), options: RangedReadOptions = {}): Promise<Uint8Array> {
    for (let attempt = 0; ; attempt++) {
        try {
            return await readPieces(key, pieceBytes, options)
        } catch (error) {
            if (!(error instanceof RangeReadChangedError) || attempt >= READ_RETRIES) {
                throw error
            }
        }
    }
}
