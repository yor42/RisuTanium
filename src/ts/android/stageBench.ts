/**
 * The page side of the measurement-only bench of the binary stage (#1696). It exists only in a measurement build: `bootstrap.ts`
 * calls `installStageBench` only under `if (MEASURE)`, so a normal build folds the call away and drops this module and the global name with it.
 *
 * `globalThis.__risuStageBench` exposes the steps of one binary write as separate primitives, so a device script can
 * place a kill or a reload between any two of them, and `writeStaged`, built only from those primitives:
 *
 * - `stage(id, offset, piece, ackTimeoutMs)` posts one frame on the host channel and waits for the ack with its seq;
 *   the ack means the bytes are in memory, never on disk.
 * - `commit(key, id, offset, length, last, durable, finalKey?)` writes the staged piece through `stage_commit_chunk`.
 *   Success of a write is only the answer of its last commit.
 * - `abort(key, id)`, `stageStatus()`, `putStatus()`, `putReset()` and the frame sampler `rafStart()` / `rafStop()`.
 *
 * Acks arrive through `addEventListener('message')` only. Assigning `onmessage` would replace the handler of
 * `hostBridge.ts` on the same channel. A failure aborts the write and rethrows; there is no fallback to base64.
 */
import { invoke } from '@tauri-apps/api/core'
import { encodeStageFrame, parseStageAck, STAGE_MAX_BODY_BYTES } from './stageFrame'

interface BinaryHostMessageEvent {
    data: unknown
}

type BinaryHostListener = (event: BinaryHostMessageEvent) => void

/** The host channel as this bench uses it: frames out as `ArrayBuffer`, acks in as strings. */
export interface BinaryHostChannel {
    postMessage(message: string | ArrayBuffer): void
    addEventListener?(type: 'message', listener: BinaryHostListener): void
    removeEventListener?(type: 'message', listener: BinaryHostListener): void
}

/** The status a timed-out `stage` throws with; the host never answers it. */
export const STAGE_ACK_TIMEOUT_STATUS = -1000

export class StageRefused extends Error {
    readonly status: number

    constructor(status: number) {
        super(`stage refused: status ${status}`)
        this.name = 'StageRefused'
        this.status = status
    }
}

export interface StageResult {
    seq: number
    holdUs: number
    postToAckMs: number
}

export interface CommitResult {
    flushed: boolean
    commitMs: number
}

export interface WriteStagedOptions {
    durable: boolean
    chunkBytes?: number
    depth: 1 | 2
    finalKey?: string
    ackTimeoutMs: number
}

export interface WriteStagedResult {
    flushed: boolean
    /** Taken before the first frame is encoded. */
    startMs: number
    /** Taken when the last commit answered. */
    endMs: number
    bytes: number
    chunks: Array<{ offset: number, length: number, postToAckMs: number, holdUs: number, commitMs: number }>
}

export interface FrameSample {
    maxGapMs: number
    frames: number
}

interface PendingAck {
    resolve(ack: { seq: number, status: number, holdUs: number }): void
    reject(error: Error): void
}

const DEFAULT_CHUNK_BYTES = STAGE_MAX_BODY_BYTES

let nextSeq = 1
const pending = new Map<number, PendingAck>()
let listeningOn: BinaryHostChannel | null = null

function hostChannel(): BinaryHostChannel {
    const channel = (window as unknown as { __risuTaniumHost?: BinaryHostChannel }).__risuTaniumHost
    if (channel === undefined) {
        throw new Error('stage bench: the host channel is absent')
    }
    if (typeof channel.addEventListener !== 'function') {
        throw new Error('stage bench: the host channel has no addEventListener')
    }
    return channel
}

function onAck(event: BinaryHostMessageEvent): void {
    const ack = parseStageAck(event.data)
    if (ack === null) {
        return
    }
    const waiter = pending.get(ack.seq)
    if (waiter !== undefined) {
        pending.delete(ack.seq)
        waiter.resolve(ack)
        return
    }
    // The host answers seq 0 when it could not read the frame's header; at most one ack is awaited, so it is that one's.
    if (ack.seq === 0 && ack.status !== 0 && pending.size === 1) {
        const [seq, only] = [...pending.entries()][0]
        pending.delete(seq)
        only.resolve(ack)
    }
}

function listen(channel: BinaryHostChannel): void {
    if (listeningOn === channel) {
        return
    }
    channel.addEventListener?.('message', onAck)
    listeningOn = channel
}

/** 16 lowercase hex digits, the shape `write_chunk` accepts for a write id. */
export function newWriteId(): string {
    const random = crypto.getRandomValues(new Uint8Array(8))
    let id = ''
    for (const byte of random) {
        id += byte.toString(16).padStart(2, '0')
    }
    return id
}

/** Posts one frame and resolves with its ack when the host staged it. A refusal or a timeout throws `StageRefused`. */
export async function stage(id: string, offset: number, piece: Uint8Array, ackTimeoutMs: number): Promise<StageResult> {
    const channel = hostChannel()
    listen(channel)
    const seq = nextSeq++
    const frame = encodeStageFrame(seq, id, offset, piece)
    const sentAt = performance.now()
    let timer: ReturnType<typeof setTimeout> | undefined
    const acked = new Promise<{ seq: number, status: number, holdUs: number }>((resolve, reject) => {
        pending.set(seq, { resolve, reject })
        timer = setTimeout(() => {
            if (pending.delete(seq)) {
                reject(new StageRefused(STAGE_ACK_TIMEOUT_STATUS))
            }
        }, ackTimeoutMs)
    })
    let ack: { seq: number, status: number, holdUs: number }
    try {
        channel.postMessage(frame)
        ack = await acked
    } finally {
        clearTimeout(timer)
        pending.delete(seq)
    }
    if (ack.status !== 0) {
        throw new StageRefused(ack.status)
    }
    return { seq, holdUs: ack.holdUs, postToAckMs: performance.now() - sentAt }
}

/** Commits the piece staged for (id, offset). `length` must equal the staged length. */
export async function commit(
    key: string,
    id: string,
    offset: number,
    length: number,
    last: boolean,
    durable: boolean,
    finalKey?: string,
): Promise<CommitResult> {
    const startedAt = performance.now()
    const answer = await invoke<unknown>('stage_commit_chunk', {
        key, id, offset, length, last, durable,
        ...(last && finalKey !== undefined ? { finalKey } : {}),
    })
    const commitMs = performance.now() - startedAt
    const flushed = typeof answer === 'object' && answer !== null && (answer as { flushed?: unknown }).flushed === true
    return { flushed, commitMs }
}

export async function abort(key: string, id: string): Promise<void> {
    await invoke('abort_chunked', { key, id })
}

export async function stageStatus(): Promise<unknown> {
    return invoke('measure_stage_status')
}

export async function putStatus(): Promise<unknown> {
    return invoke('measure_put_status')
}

export async function putReset(): Promise<void> {
    await invoke('measure_put_reset')
}

let sampler: { last: number, maxGapMs: number, frames: number, handle: number } | null = null

/** Starts one frame-gap sampler; the base64 arm scripts use it too. */
export function rafStart(): void {
    rafStop()
    const state = { last: performance.now(), maxGapMs: 0, frames: 0, handle: 0 }
    const tick = (now: number): void => {
        state.maxGapMs = Math.max(state.maxGapMs, now - state.last)
        state.last = now
        state.frames++
        state.handle = requestAnimationFrame(tick)
    }
    state.handle = requestAnimationFrame(tick)
    sampler = state
}

/** Stops the sampler and returns the largest gap between two frames and the frame count. */
export function rafStop(): FrameSample {
    if (sampler === null) {
        return { maxGapMs: 0, frames: 0 }
    }
    cancelAnimationFrame(sampler.handle)
    const result = { maxGapMs: sampler.maxGapMs, frames: sampler.frames }
    sampler = null
    return result
}

/**
 * One whole write: each chunk is a `stage` and a `commit`. At depth 2 the next chunk is staged while the previous commit
 * runs; at most one ack is pending and one commit in flight, and a commit waits for the commit before it. Any failure
 * aborts the write and rethrows. It never touches the database.
 */
export async function writeStaged(key: string, bytes: Uint8Array, options: WriteStagedOptions): Promise<WriteStagedResult> {
    const chunkBytes = options.chunkBytes ?? DEFAULT_CHUNK_BYTES
    const startMs = performance.now()
    const id = newWriteId()
    const chunks: WriteStagedResult['chunks'] = []
    let flushed = true
    const running: { commit: Promise<CommitResult> | null, chunk: number } = { commit: null, chunk: -1 }
    const settle = async (): Promise<void> => {
        if (running.commit === null) {
            return
        }
        const result = await running.commit
        running.commit = null
        flushed = flushed && result.flushed
        chunks[running.chunk].commitMs = result.commitMs
    }
    try {
        let offset = 0
        do {
            const length = Math.min(chunkBytes, bytes.byteLength - offset)
            const staged = await stage(id, offset, bytes.subarray(offset, offset + length), options.ackTimeoutMs)
            await settle()
            const index = chunks.length
            chunks.push({ offset, length, postToAckMs: staged.postToAckMs, holdUs: staged.holdUs, commitMs: 0 })
            const last = offset + length >= bytes.byteLength
            const committing = commit(key, id, offset, length, last, options.durable, options.finalKey)
            if (options.depth === 2 && !last) {
                running.commit = committing
                running.chunk = index
            } else {
                const result = await committing
                flushed = flushed && result.flushed
                chunks[index].commitMs = result.commitMs
            }
            offset += length
        } while (offset < bytes.byteLength)
    } catch (error) {
        await running.commit?.catch(() => undefined)
        await abort(key, id).catch(() => undefined)
        throw error
    }
    return { flushed, startMs, endMs: performance.now(), bytes: bytes.byteLength, chunks }
}

const handle = {
    newWriteId, stage, commit, abort, stageStatus, putStatus, putReset, rafStart, rafStop, writeStaged,
}

export type StageBenchHandle = typeof handle

export function installStageBench(target: object = globalThis): StageBenchHandle {
    ;(target as { __risuStageBench?: StageBenchHandle }).__risuStageBench = handle
    return handle
}
