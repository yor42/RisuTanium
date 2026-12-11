import { invoke } from '@tauri-apps/api/core'
import { isTauri } from '../platform'
import { bridgeReplyBytes, bytesToBase64, randomWriteId, transportKind } from './tauriByteTransport'
import { encodeStageFrame } from '../android/stageFrame'
import {
    acquireSlot, binaryCandidate, binaryUsable, isStageFault, latchBinary, nextStageSeq, orphanSlot, postStageFrame,
    releaseSlot, stageObserver, type AckWait, type StageSlot,
} from '../android/stageWriter'
import { MEASURE } from '../process/memory/measureFlag'

/**
 * The page's side of the asset commands of the desktop and Android apps:
 * `put_assets_batch` (and `put_assets_batch_b64`, or on Android the binary stage
 * and `stage_commit_assets_batch`), `get_assets_batch` and
 * `list_assets_sized`. Every key is
 * a store key (`assets/<name>`), and the commands resolve it under the app data
 * directory themselves; no path is ever sent.
 *
 * Wire format of a write body: repeated frames
 * `[u32 LE keyLength][key UTF-8][u32 LE dataLength][data]`.
 * Wire format of a read response: one frame per requested key, in order,
 * `[u8 status][u32 LE length][bytes]`. Both parsers check every length against
 * the bytes that remain and require the whole response to be consumed.
 *
 * A file above `CHUNK_MAX` never travels in a batch: the read command answers
 * it `large` (decided from its metadata) and the page reads it with the ranged
 * reader. The read command also bounds one response to `CHUNK_MAX` of file
 * bytes: the first key that would not fit, and every key after it, answers
 * `deferred` and is asked for again in a later call.
 */

/** What one write frame came to: written, refused by the key rules, or failed. */
export type AssetPutResult =
    | { k: 'ok' }
    | { k: 'invalid'; reason: string }
    | { k: 'error'; message: string }

/** What one requested key came to in a batched read. */
export type AssetReadResult =
    | { status: 'ok'; bytes: Uint8Array }
    | { status: 'missing' }
    | { status: 'invalid'; reason: string }
    | { status: 'error'; message: string }
    /** The file alone exceeds `CHUNK_MAX`; no bytes came. Read it with the ranged reader. */
    | { status: 'large' }
    /** The response budget ran out before this key; no bytes came. Ask for it in a later call. */
    | { status: 'deferred' }

export interface AssetPutEntry {
    key: string
    data: Uint8Array
}

export interface SizedAssetKey {
    key: string
    size: number
}

/** The command refused the call because its body did not arrive as raw bytes; nothing was written. */
export class AssetBatchNotRawError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'AssetBatchNotRawError'
    }
}

const NOT_RAW_PREFIX = 'not-raw:'
const MAX_U32 = 0xFFFFFFFF

/** Set once a write command reports that raw bodies do not reach it; batching stays off for the rest of the page. */
let rawBodiesUnavailable = false

/** Turns the batch path off for the rest of the page. */
export function markAssetBatchUnavailable(): void {
    rawBodiesUnavailable = true
}

/** Test seam: forgets what `markAssetBatchUnavailable` recorded. */
export function resetAssetBatchAvailabilityForTests(): void {
    rawBodiesUnavailable = false
}

/** How a restore's asset writes reach the Rust side: raw frames (`raw`), base64 frames (`b64`), or not batched (`none`). */
export type AssetBatchWriteMode = 'raw' | 'b64' | 'none'

/**
 * The batched write command this page may use. The desktop app sends the frames
 * as a raw body; the Android bridge sends bytes as a JSON array, so there the
 * frames go as one binary frame where the stage is usable, else as base64 text.
 * Any other page, and any page after
 * `markAssetBatchUnavailable`, writes one asset at a time.
 */
export function assetBatchWriteMode(): AssetBatchWriteMode {
    if (!isTauri || rawBodiesUnavailable) {
        return 'none'
    }
    switch (transportKind()) {
        case 'desktop':
            return 'raw'
        case 'android':
            return 'b64'
        default:
            return 'none'
    }
}

/**
 * Whether the raw-body write command may be used: only inside the desktop app on
 * Windows, Linux or macOS, and only while raw bodies reach the commands. The
 * Android app is not included: its restore writes through `writeAssetBatchB64`.
 * It selects a restore's write mode; the export's reads use
 * `isAssetBatchReadAvailable`.
 */
export function isAssetBatchAvailable(): boolean {
    return assetBatchWriteMode() === 'raw'
}

/**
 * Whether the batched read and the sized listing (`get_assets_batch`,
 * `list_assets_sized`) may be used: inside the desktop and Android apps, and off
 * outside Tauri and, for the rest of the page, after `markAssetBatchUnavailable`
 * (a desktop page whose raw bodies did not arrive keeps reading one asset at a
 * time). It is the write-mode test, so the reads follow the writes' availability.
 */
export function isAssetBatchReadAvailable(): boolean {
    return assetBatchWriteMode() !== 'none'
}

function errorText(error: unknown): string {
    if (typeof error === 'string') {
        return error
    }
    const message = (error as { message?: unknown } | null | undefined)?.message
    return typeof message === 'string' ? message : String(error)
}

/** Whether `error` is the refusal of a body that did not arrive as raw bytes. */
export function isAssetBatchNotRawError(error: unknown): boolean {
    return error instanceof AssetBatchNotRawError || errorText(error).startsWith(NOT_RAW_PREFIX)
}

/** Records the refusal and rethrows it as the typed error; any other failure passes through. */
function rethrowCommandError(error: unknown): never {
    if (isAssetBatchNotRawError(error)) {
        markAssetBatchUnavailable()
        throw error instanceof AssetBatchNotRawError ? error : new AssetBatchNotRawError(errorText(error))
    }
    throw error
}

/** The most bytes of frames (keys, lengths and entries) one `put_assets_batch_b64` body may hold: `MAX_B64_BODY_BYTES` in `asset_batch.rs`. */
export const B64_BATCH_BODY_MAX_BYTES = 8 * 1024 * 1024

/**
 * Builds the body of a `put_assets_batch` call. With `maxEntryBytes`, a list
 * whose entries together hold more bytes than that rejects before anything is
 * built, so a caller that passes `CHUNK_MAX` can never send a larger call.
 */
export function encodePutFrames(entries: readonly AssetPutEntry[], maxEntryBytes?: number): Uint8Array {
    const encoder = new TextEncoder()
    const keys = entries.map((entry) => encoder.encode(entry.key))
    let total = 0
    let entryBytes = 0
    for (let i = 0; i < entries.length; i++) {
        if (keys[i].length > MAX_U32 || entries[i].data.length > MAX_U32) {
            throw new RangeError('an asset frame is limited to 4 GiB')
        }
        total += 8 + keys[i].length + entries[i].data.length
        entryBytes += entries[i].data.length
    }
    if (maxEntryBytes !== undefined && entryBytes > maxEntryBytes) {
        throw new RangeError(`an asset batch is limited to ${maxEntryBytes} bytes of entries`)
    }
    const body = new Uint8Array(total)
    const view = new DataView(body.buffer)
    let offset = 0
    for (let i = 0; i < entries.length; i++) {
        view.setUint32(offset, keys[i].length, true)
        offset += 4
        body.set(keys[i], offset)
        offset += keys[i].length
        view.setUint32(offset, entries[i].data.length, true)
        offset += 4
        body.set(entries[i].data, offset)
        offset += entries[i].data.length
    }
    return body
}

function parsePutResult(value: unknown): AssetPutResult {
    if (typeof value === 'object' && value !== null) {
        const item = value as { k?: unknown; reason?: unknown; message?: unknown }
        if (item.k === 'ok') {
            return { k: 'ok' }
        }
        if (item.k === 'invalid' && typeof item.reason === 'string') {
            return { k: 'invalid', reason: item.reason }
        }
        if (item.k === 'error' && typeof item.message === 'string') {
            return { k: 'error', message: item.message }
        }
    }
    throw new Error('put_assets_batch returned an unreadable result')
}

/** Reads a batch response: one result per frame sent, in order. */
export function parsePutResults(value: unknown, expected: number): AssetPutResult[] {
    if (!Array.isArray(value) || value.length !== expected) {
        throw new Error('put_assets_batch returned a result list of the wrong length')
    }
    return value.map(parsePutResult)
}

/**
 * Writes the entries in one call; the result list is in entry order. With
 * `maxEntryBytes` (see `encodePutFrames`) an over-large list rejects before the
 * call.
 */
export async function writeAssetBatch(entries: readonly AssetPutEntry[], maxEntryBytes?: number): Promise<AssetPutResult[]> {
    const body = encodePutFrames(entries, maxEntryBytes)
    try {
        return parsePutResults(await invoke<unknown>('put_assets_batch', body), entries.length)
    } catch (error) {
        return rethrowCommandError(error)
    }
}

/**
 * `writeAssetBatch` for a page that cannot send a raw body: the same frames,
 * as one binary frame where the stage is usable (an Android batch of at least
 * 1 MiB on a probed, visible, unlatched page), else as base64 text.
 * `maxEntryBytes` is required, so no call can outgrow the pipeline that built
 * it. Both commands take no path and answer like the raw one.
 */
export async function writeAssetBatchB64(entries: readonly AssetPutEntry[], maxEntryBytes: number): Promise<AssetPutResult[]> {
    const frames = encodePutFrames(entries, maxEntryBytes)
    if (frames.length > B64_BATCH_BODY_MAX_BYTES) {
        // The command refuses a larger body after the whole text crossed the bridge; fail before it is encoded.
        throw new RangeError(`an asset batch body of ${frames.length} bytes is above the ${B64_BATCH_BODY_MAX_BYTES} the command accepts`)
    }
    if (transportKind() === 'android' && binaryCandidate(frames.length)) {
        return writeAssetBatchStaged(frames, entries.length)
    }
    return sendB64(frames, entries.length)
}

/** The base64 call. It sends `frames` only, never the stage frame, which carries a header. */
async function sendB64(frames: Uint8Array, count: number): Promise<AssetPutResult[]> {
    const body = bytesToBase64(frames)
    return parsePutResults(await invoke<unknown>('put_assets_batch_b64', { body }), count)
}

/** What posting a batch's stage frame came to: posted (with its id and ack wait), not posted at all, or refused by the channel. */
type BatchPost =
    | { kind: 'posted', id: string, seq: number, wait: AckWait }
    | { kind: 'unposted' }
    | { kind: 'postThrew' }

/**
 * Encodes the stage frame of a batch and posts it, synchronously, so no await separates the slot's grant from the
 * post. The frame is a local of this function and is never returned or captured, so it is unreachable once the post
 * returns and a later base64 resend never holds it beside the base64 text. A throw before the post (an allocation
 * failure) frees the slot, since nothing was handed over; a throw from the post orphans it, since the channel may have
 * taken the frame.
 */
function postBatchFrame(slot: StageSlot, frames: Uint8Array): BatchPost {
    let id: string
    let seq: number
    let frame: ArrayBuffer
    try {
        id = randomWriteId()
        seq = nextStageSeq()
        frame = encodeStageFrame(seq, id, 0, frames)
    } catch {
        releaseSlot(slot)
        return { kind: 'unposted' }
    }
    try {
        const wait = postStageFrame(slot, frame, seq)
        return { kind: 'posted', id, seq, wait }
    } catch {
        orphanSlot(slot)
        return { kind: 'postThrew' }
    }
}

/**
 * One batch as one stage frame, committed by `stage_commit_assets_batch`. Rust takes the frame first and then runs the
 * routine `put_assets_batch_b64` runs after decoding, so the files and the outcomes are those of the base64 path.
 *
 * The same `frames` go as base64 text, never the stage frame, only when no commit was sent (a prepare or encode throw,
 * a post throw, an ack timeout or a refused ack) or when the commit answered with one of the `stageContract.json`
 * faults, which arise before anything is written. A post throw, a timeout, a refused ack and a fault latch binary off
 * for the page; a prepare or encode throw does not. Any other rejection reaches the caller untouched, because the
 * commit may have written. The granted slot is released or orphaned on every path: the commit's settlement frees it.
 */
async function writeAssetBatchStaged(frames: Uint8Array, count: number): Promise<AssetPutResult[]> {
    const answer = await acquireSlot(frames.length)
    if (answer === 'switch') {
        return sendB64(frames, count)
    }
    const slot = answer
    if (!binaryUsable()) {
        releaseSlot(slot)
        return sendB64(frames, count)
    }
    const post = postBatchFrame(slot, frames)
    if (post.kind === 'unposted') {
        return sendB64(frames, count)
    }
    if (post.kind === 'postThrew') {
        latchBinary()
        return sendB64(frames, count)
    }
    const info = { id: post.id, offset: 0, length: frames.length }
    const watcher = MEASURE ? stageObserver() : null
    let resend = false
    try {
        if (watcher !== null) {
            await watcher.afterFramePost?.(info)
        }
        const result = await post.wait.done
        if (result.kind === 'timeout') {
            // The frame may still arrive: the slot is held until Rust's age limit has passed.
            latchBinary()
            orphanSlot(slot)
            resend = true
        } else if (result.status !== 0) {
            // A refused frame staged nothing.
            latchBinary()
            releaseSlot(slot)
            resend = true
        } else if (watcher !== null) {
            await watcher.onFrameAcked?.(info)
            await watcher.beforeCommit?.(info)
        }
    } catch (error) {
        // Only a measurement hook throws here, and it does so before any commit was sent: the frame may be staged, so
        // the slot is orphaned and nothing is resent.
        post.wait.cancel()
        orphanSlot(slot)
        throw error
    }
    if (resend) {
        return sendB64(frames, count)
    }
    const settled = invoke<unknown>('stage_commit_assets_batch', { id: post.id, length: frames.length }).then(
        (value) => {
            releaseSlot(slot)
            return { ok: true as const, value }
        },
        (error: unknown) => {
            releaseSlot(slot)
            return { ok: false as const, error }
        },
    )
    const outcome = await settled
    if (watcher !== null) {
        await watcher.onCommitAnswered?.(info)
    }
    if (outcome.ok === true) {
        return parsePutResults(outcome.value, count)
    }
    if (isStageFault(errorText(outcome.error))) {
        latchBinary()
        return sendB64(frames, count)
    }
    throw outcome.error
}

const READ_STATUSES = ['ok', 'missing', 'invalid', 'error', 'large', 'deferred'] as const

/** Reads a `get_assets_batch` response for `count` keys; throws unless every frame is whole and nothing is left over. */
export function parseReadFrames(response: unknown, count: number): AssetReadResult[] {
    const bytes = bridgeReplyBytes(response)
    if (bytes === null) {
        throw new Error('get_assets_batch returned something other than bytes')
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const results: AssetReadResult[] = []
    let offset = 0
    for (let i = 0; i < count; i++) {
        if (bytes.length - offset < 5) {
            throw new Error('get_assets_batch response ends inside a frame header')
        }
        const status = bytes[offset]
        const length = view.getUint32(offset + 1, true)
        offset += 5
        if (status >= READ_STATUSES.length) {
            throw new Error('get_assets_batch response has an unknown status')
        }
        if (length > bytes.length - offset) {
            throw new Error('get_assets_batch response ends inside a frame body')
        }
        const body = bytes.subarray(offset, offset + length)
        offset += length
        switch (READ_STATUSES[status]) {
            case 'ok':
                results.push({ status: 'ok', bytes: body })
                break
            case 'missing':
                if (length !== 0) {
                    throw new Error('get_assets_batch response gives a missing key a body')
                }
                results.push({ status: 'missing' })
                break
            case 'invalid':
                results.push({ status: 'invalid', reason: new TextDecoder().decode(body) })
                break
            case 'error':
                results.push({ status: 'error', message: new TextDecoder().decode(body) })
                break
            case 'large':
                if (length !== 0) {
                    throw new Error('get_assets_batch response gives a large key a body')
                }
                results.push({ status: 'large' })
                break
            case 'deferred':
                if (length !== 0) {
                    throw new Error('get_assets_batch response gives a deferred key a body')
                }
                results.push({ status: 'deferred' })
                break
        }
    }
    if (offset !== bytes.length) {
        throw new Error('get_assets_batch response has bytes after its last frame')
    }
    return results
}

/**
 * Reads the keys in one call; the result list is in key order. `onReply`, when
 * given, hears whether the reply arrived as a number array (the bridge's slow
 * form) before it is parsed; it exists for measurement and decides nothing.
 */
export async function readAssetBatch(keys: readonly string[], onReply?: (asNumberArray: boolean) => void): Promise<AssetReadResult[]> {
    const reply = await invoke<unknown>('get_assets_batch', { keys })
    onReply?.(Array.isArray(reply))
    return parseReadFrames(reply, keys.length)
}

/** The keys under `assets/` with their sizes, in the order the store lists them. */
export async function listAssetsSized(): Promise<SizedAssetKey[]> {
    const listing = await invoke<unknown>('list_assets_sized')
    if (!Array.isArray(listing)) {
        throw new Error('list_assets_sized returned something other than a list')
    }
    return listing.map((item): SizedAssetKey => {
        if (!Array.isArray(item) || item.length !== 2 || typeof item[0] !== 'string'
                || typeof item[1] !== 'number' || !Number.isSafeInteger(item[1]) || item[1] < 0) {
            throw new Error('list_assets_sized returned an unreadable item')
        }
        return { key: item[0], size: item[1] }
    })
}
