import { invoke } from '@tauri-apps/api/core'
import { MEASURE } from '../process/memory/measureFlag'
import { binaryUsable } from '../android/stageWriter'
import { bridgeReplyBytes, bytesToBase64, shouldBypassFrozenPagePaths, transportKind, type TransportKind } from './tauriByteTransport'
import { commitStagedBatch } from './stagedBatch'
import type { UnitBatchEntry, UnitBatchOutcome } from './store/contract'
import { PUT_UNITS_MAX } from './store2/backend/types'

/**
 * The page's side of `read_store2_units` (`src-tauri/src/store2_batch.rs`): the store2 unit files of one `readUnits`
 * call in one raw reply, framed like `get_assets_batch` (`[u8 status][u32 LE length][bytes]`, one frame per key).
 *
 * The batch may only supply `ok` bytes. Every other outcome (missing, invalid, error, large, and any key this
 * function leaves out) is the caller's to read per key, so the result of a read is the one a per-key read gives:
 * the batch never decides `null` or a failure. A reply that is malformed in any way is discarded whole and no frame
 * of it is trusted. A `deferred` frame (the response budget ran out before it) is asked for again in the next call.
 */

/** The transports that read store2 units in batches. The single platform switch: nothing else tests the platform. */
export const STORE2_BATCH_TRANSPORTS: readonly TransportKind[] = ['android', 'desktop']

export function store2BatchTransport(kind: TransportKind): boolean {
    return STORE2_BATCH_TRANSPORTS.includes(kind)
}

const COMMAND = 'read_store2_units'
/** `STORE2_BATCH_MAX_KEYS` of `store2_batch.rs`. */
const MAX_KEYS = 256
/** Measurement builds only: `off` makes every read go per key, read on every call, so one APK serves both arms. */
const KNOB_KEY = 'risu-measure-store2-batch'

/** The batch calls since the last `takeStore2BatchStats`, as a measurement build counts them. */
export interface Store2BatchStats {
    /** `read_store2_units` invokes made, whatever they came to. */
    calls: number
    /** Keys of a batch that was taken and that ended up read per key. */
    fallbackKeys: number
    /** The invokes' own milliseconds added up. */
    ms: number
    /** Reads the knob turned off. */
    offCalls: number
}

function emptyStats(): Store2BatchStats {
    return { calls: 0, fallbackKeys: 0, ms: 0, offCalls: 0 }
}

let stats: Store2BatchStats = emptyStats()

/**
 * Measurement builds only (`MEASURE`): the counts since the last take, which clears them; `null` otherwise. The export
 * takes once at its start, so its phase note covers that export only.
 */
export function takeStore2BatchStats(): Store2BatchStats | null {
    if (!MEASURE) {
        return null
    }
    const taken = stats
    stats = emptyStats()
    return taken
}

/** What the batch needs of a frame: the bytes of an `ok` one, whether the key was deferred; any other status is left to the per-key read. */
export type Store2BatchFrame = { status: 'ok', bytes: Uint8Array } | { status: 'deferred' } | { status: 'other' }

/** The status bytes of `get_assets_batch`: ok, missing, invalid, error, large, deferred. A body is allowed on ok, invalid and error only. */
const STATUS_OK = 0
const STATUS_DEFERRED = 5
const STATUS_COUNT = 6
const BODILESS = new Set([1, 4, 5])

/**
 * Reads a `read_store2_units` reply for `count` keys, strictly as `parseReadFrames` reads a `get_assets_batch` reply
 * (it lives in a module that needs `window`, which the store layer does not): throws unless the reply is bytes, every
 * frame is whole, a bodiless status has no body, and nothing is left over. The bytes of an `ok` frame are a view of the reply.
 */
export function parseStore2BatchFrames(response: unknown, count: number): Store2BatchFrame[] {
    const bytes = bridgeReplyBytes(response)
    if (bytes === null) {
        throw new Error('read_store2_units returned something other than bytes')
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const frames: Store2BatchFrame[] = []
    let offset = 0
    for (let i = 0; i < count; i++) {
        if (bytes.length - offset < 5) {
            throw new Error('read_store2_units response ends inside a frame header')
        }
        const status = bytes[offset]
        const length = view.getUint32(offset + 1, true)
        offset += 5
        if (status >= STATUS_COUNT) {
            throw new Error('read_store2_units response has an unknown status')
        }
        if (length > bytes.length - offset) {
            throw new Error('read_store2_units response ends inside a frame body')
        }
        if (length !== 0 && BODILESS.has(status)) {
            throw new Error('read_store2_units response gives a bodiless status a body')
        }
        if (status === STATUS_OK) {
            frames.push({ status: 'ok', bytes: bytes.subarray(offset, offset + length) })
        } else {
            frames.push({ status: status === STATUS_DEFERRED ? 'deferred' : 'other' })
        }
        offset += length
    }
    if (offset !== bytes.length) {
        throw new Error('read_store2_units response has bytes after its last frame')
    }
    return frames
}

/** Read on every call and never cached, so a change of the knob takes effect on the next read. */
function store2BatchKnobOff(): boolean {
    try {
        return typeof localStorage !== 'undefined' && localStorage.getItem(KNOB_KEY) === 'off'
    } catch {
        return false
    }
}

/**
 * Reads the units of `keys` in as few `read_store2_units` calls as the budget allows and answers the keys whose bytes it
 * read whole, each with its own buffer, or `null` when the batch is not taken (another transport, a hidden Android
 * page, the knob off). A key it leaves out is read per key by the caller. `checkAddressable` throws for a key the
 * store refuses; such a key is never sent, so its per-key read throws the store's own error.
 */
export async function readStore2UnitBatch(keys: readonly string[], checkAddressable: (key: string) => void): Promise<Map<string, Uint8Array> | null> {
    if (!store2BatchTransport(transportKind()) || shouldBypassFrozenPagePaths()) {
        return null
    }
    if (MEASURE && store2BatchKnobOff()) {
        stats.offCalls += 1
        return null
    }
    const sendable: string[] = []
    for (const key of keys) {
        try {
            checkAddressable(key)
            sendable.push(key)
        } catch {
            // Left for the per-key read, which throws the store's own error.
        }
    }
    const out = new Map<string, Uint8Array>()
    let pending = sendable
    let attempted = false
    // Each call that continues the loop answers at least one key, so the key count bounds the calls.
    for (let round = 0; round < sendable.length && pending.length > 0; round++) {
        if (round > 0 && shouldBypassFrozenPagePaths()) {
            break
        }
        const sent = pending.slice(0, MAX_KEYS)
        attempted = true
        const started = MEASURE ? performance.now() : 0
        if (MEASURE) {
            stats.calls += 1
        }
        let results: Store2BatchFrame[]
        try {
            results = parseStore2BatchFrames(await invoke<unknown>(COMMAND, { keys: sent }), sent.length)
        } catch {
            break
        } finally {
            if (MEASURE) {
                stats.ms += performance.now() - started
            }
        }
        const deferred: string[] = []
        let answered = false
        for (let i = 0; i < sent.length; i++) {
            const result = results[i]
            if (result.status === 'ok') {
                out.set(sent[i], new Uint8Array(result.bytes))
                answered = true
            } else if (result.status === 'deferred') {
                deferred.push(sent[i])
            } else {
                answered = true
            }
        }
        if (!answered) {
            break
        }
        pending = [...deferred, ...pending.slice(MAX_KEYS)]
    }
    if (MEASURE && attempted) {
        stats.fallbackKeys += sendable.length - out.size
    }
    return out
}

/**
 * The write side: `put_store2_units_b64` (`src-tauri/src/store2_put_batch.rs`) writes the framed units of one call
 * in order, each through the single-file durable routine, and stops at the first unit that is not written and flushed.
 */

/** The transports that write store2 units in batches. Beside the read switch, the only platform test for writes. */
export const STORE2_PUT_BATCH_TRANSPORTS: readonly TransportKind[] = ['android', 'desktop']

/** Measurement builds only: `off` at the time a backend is created keeps that backend on the per-unit write. */
export const PUT_KNOB_KEY = 'risu-measure-store2-put-batch'

const PUT_COMMAND = 'put_store2_units_b64'
/** The command that commits a store2 batch the page staged as one binary frame. */
const PUT_STAGED_COMMAND = 'stage_commit_store2_units'
/** `MAX_B64_BODY_BYTES` of `asset_batch.rs`: the most decoded bytes of frames one call carries. */
const PUT_BODY_MAX_BYTES = 8 * 1024 * 1024
const MAX_U32 = 0xffffffff

/** The put calls since the last take, as a measurement build counts them. */
export interface Store2PutBatchStats {
    /** `writeStore2UnitBatch` calls that reached a route (staged, base64, or staged and then resent on base64), whatever they came to. A resend does not count twice. */
    calls: number
    /** Units those calls carried. */
    units: number
    /** Calls that took the staged route and were not resent on base64 (a measurement hook that throws before the commit counts here). */
    staged: number
    /** Milliseconds spent building the frames, plus the base64 text on the direct base64 route. */
    encodeMs: number
    /** Milliseconds from the start of the route to its settlement; a resend's base64 text and invoke fall inside it. */
    invokeMs: number
}

function emptyPutStats(): Store2PutBatchStats {
    return { calls: 0, units: 0, staged: 0, encodeMs: 0, invokeMs: 0 }
}

let putStats: Store2PutBatchStats = emptyPutStats()

/** Measurement builds only: the put counts since the last take, which clears them; `null` otherwise. */
export function takeStore2PutBatchStats(): Store2PutBatchStats | null {
    if (!MEASURE) {
        return null
    }
    const taken = putStats
    putStats = emptyPutStats()
    return taken
}

/** Measurement builds only: the put counts so far, left in place; `null` otherwise. */
export function peekStore2PutBatchStats(): Store2PutBatchStats | null {
    return MEASURE ? { ...putStats } : null
}

/** Whether the knob says off. Read where a backend is created, never per call. */
function putKnobOff(): boolean {
    try {
        return typeof localStorage !== 'undefined' && localStorage.getItem(PUT_KNOB_KEY) === 'off'
    } catch {
        return false
    }
}

/**
 * Whether a store on this page writes units in batches: the transport is listed and, in a measurement build, the knob is
 * not off. The backend asks once, when it is created; a later change of the knob does not reach a backend in use.
 */
export function store2PutBatchAvailable(): boolean {
    return STORE2_PUT_BATCH_TRANSPORTS.includes(transportKind()) && !(MEASURE && putKnobOff())
}

/** The frames `[u32 LE keyLen][key][u32 LE dataLen][data]` of `put_assets_batch`, one per unit, as one buffer. */
export function encodeStore2PutFrames(units: readonly UnitBatchEntry[]): Uint8Array {
    const encoder = new TextEncoder()
    const keys = units.map((unit) => encoder.encode(unit.key))
    let total = 0
    for (let i = 0; i < units.length; i++) {
        if (keys[i].length > MAX_U32 || units[i].bytes.length > MAX_U32) {
            throw new RangeError('a store2 frame is limited to 4 GiB')
        }
        total += 8 + keys[i].length + units[i].bytes.length
    }
    if (total > PUT_BODY_MAX_BYTES) {
        throw new RangeError(`a store2 put batch of ${total} bytes is above the ${PUT_BODY_MAX_BYTES} the command accepts`)
    }
    const body = new Uint8Array(total)
    const view = new DataView(body.buffer)
    let offset = 0
    for (let i = 0; i < units.length; i++) {
        view.setUint32(offset, keys[i].length, true)
        offset += 4
        body.set(keys[i], offset)
        offset += keys[i].length
        view.setUint32(offset, units[i].bytes.length, true)
        offset += 4
        body.set(units[i].bytes, offset)
        offset += units[i].bytes.length
    }
    return body
}

/**
 * Reads a `put_store2_units_b64` reply for `count` units. Throws unless it is an array of exactly `count` entries of a
 * known kind, in this order: any number of `ok` entries (flushed or not), then any number of `exists` or `error` entries
 * (the held routine reports every unit of a batch it abandoned before its renames as `error`, and the plain routine
 * reports one), then only `skipped`. A unit whose directory flush failed is answered `ok` with `flushed: false` after every rename, so an unflushed
 * `ok` may be followed by further `ok` entries and by the terminal entry; the caller stops at the first entry that is not
 * `ok` with `flushed: true`. The per-file routine stops at an unflushed unit instead, so `skipped` may also follow an
 * unflushed `ok`. `skipped` with no earlier terminal or unflushed entry, an `ok` after any `exists` or `error`, and any
 * non-`skipped` entry after a `skipped`, is refused. An `ok` without a boolean `flushed` is not flushed.
 */
export function parseStore2PutReply(value: unknown, count: number): UnitBatchOutcome[] {
    if (!Array.isArray(value) || value.length !== count) {
        throw new Error('the store2 put batch returned a result list of the wrong length')
    }
    const outcomes: UnitBatchOutcome[] = []
    let stopped = false
    let skipped = false
    let unflushed = false
    for (const entry of value as unknown[]) {
        const item = typeof entry === 'object' && entry !== null ? entry as { k?: unknown, flushed?: unknown, message?: unknown } : {}
        let outcome: UnitBatchOutcome
        switch (item.k) {
            case 'ok':
                outcome = { k: 'ok', flushed: item.flushed === true }
                break
            case 'exists':
                outcome = { k: 'exists' }
                break
            case 'error':
                outcome = { k: 'error', message: typeof item.message === 'string' ? item.message : 'the unit was not written' }
                break
            case 'skipped':
                outcome = { k: 'skipped' }
                break
            default:
                throw new Error('the store2 put batch returned an unreadable result')
        }
        if ((stopped && outcome.k === 'ok') || (skipped && outcome.k !== 'skipped')) {
            throw new Error('the store2 put batch answered a unit after a stop')
        }
        if (outcome.k === 'skipped' && !stopped && !unflushed) {
            throw new Error('the store2 put batch skipped a unit before any stop')
        }
        if (outcome.k === 'skipped' || outcome.k === 'exists' || outcome.k === 'error') {
            stopped = true
            skipped = skipped || outcome.k === 'skipped'
        } else if (!outcome.flushed) {
            unflushed = true
        }
        outcomes.push(outcome)
    }
    return outcomes
}

/**
 * Writes `units` in one call and answers one outcome per unit. `checkKey` throws for a key the store refuses
 * (`StoreInvalidKeyError`), before anything is sent. A call over the caps (`PUT_UNITS_MAX` units or the command's body
 * size) is a `RangeError`, also before anything is sent. On a visible, probed, unlatched Android page the frames are
 * committed through the binary stage (`stage_commit_store2_units`) and fall back to one `put_store2_units_b64` call under
 * the shared resend rule of `commitStagedBatch`; any other page sends base64. The batch knob was decided when the
 * backend was created. Any rejection after the commit or the invoke started may follow written units.
 */
export async function writeStore2UnitBatch(units: readonly UnitBatchEntry[], checkKey: (key: string) => void): Promise<UnitBatchOutcome[]> {
    for (const unit of units) {
        checkKey(unit.key)
    }
    if (units.length > PUT_UNITS_MAX) {
        throw new RangeError(`A put batch holds at most ${PUT_UNITS_MAX} units.`)
    }
    if (units.length === 0) {
        return []
    }
    const encodeStart = MEASURE ? performance.now() : 0
    const frames = encodeStore2PutFrames(units)
    if (MEASURE) {
        putStats.encodeMs += performance.now() - encodeStart
    }
    const count = units.length
    if (transportKind() === 'android' && binaryUsable()) {
        const invokeStart = MEASURE ? performance.now() : 0
        let resent = false
        try {
            return await commitStagedBatch(frames, {
                command: PUT_STAGED_COMMAND,
                sendB64: () => {
                    resent = true
                    return sendStore2B64(frames, count)
                },
                parse: (value) => parseStore2PutReply(value, count),
            })
        } finally {
            if (MEASURE) {
                putStats.calls += 1
                putStats.units += count
                putStats.staged += resent ? 0 : 1
                putStats.invokeMs += performance.now() - invokeStart
            }
        }
    }
    const textStart = MEASURE ? performance.now() : 0
    const body = bytesToBase64(frames)
    const invokeStart = MEASURE ? performance.now() : 0
    if (MEASURE) {
        putStats.encodeMs += invokeStart - textStart
    }
    try {
        return parseStore2PutReply(await invoke<unknown>(PUT_COMMAND, { body }), count)
    } finally {
        if (MEASURE) {
            putStats.calls += 1
            putStats.units += count
            putStats.invokeMs += performance.now() - invokeStart
        }
    }
}

/** The base64 call. It sends `frames` only, never the stage frame, which carries a header. */
async function sendStore2B64(frames: Uint8Array, count: number): Promise<UnitBatchOutcome[]> {
    const body = bytesToBase64(frames)
    return parseStore2PutReply(await invoke<unknown>(PUT_COMMAND, { body }), count)
}
