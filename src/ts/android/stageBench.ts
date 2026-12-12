/**
 * The page side of the measurement-only bench of the binary stage (#1696). It exists only in a measurement build: `bootstrap.ts`
 * calls `installStageBench` only under `if (MEASURE)`, so a normal build folds the call away and drops this module and the global name with it.
 *
 * `globalThis.__risuStageBench` exposes the steps of one binary write as separate primitives, so a device script can
 * place a kill or a reload between any two of them, and `writeStaged`, built only from those primitives:
 *
 * - `stage(id, offset, piece, ackTimeoutMs)` posts one frame on the host channel and waits for the ack with its seq;
 *   the ack means the bytes are in memory, never on disk.
 * - `commit(key, id, offset, length, last, durable, finalKey?, waitMs?)` writes the staged piece through `stage_commit_chunk`;
 *   with `waitMs` Rust's commit waits that long for a frame that has not arrived. Success of a write is only the answer of its last commit.
 * - `holdAcks(on)`, `releaseAcks()` and `heldAckSeqs()` delay every own-seq ack of the page, so a production write can be measured with acks late.
 * - `commitBatch(id, length)` commits an asset batch staged at (id, 0) through `stage_commit_assets_batch`;
 *   `commitStore2Batch(id, length)` does the same for a store2 unit batch through `stage_commit_store2_units`.
 * - `abort(key, id)`, `stageStatus()`, `putStatus()`, `putReset()` and the frame sampler `rafStart()` / `rafStop()`.
 * - `writeProduction`, `writeAssetBatch` and `writeStore2Batch` (one asset or store2 batch through the page's own route), `store2PutStats`, `binaryStageState`, `forceBase64ForMeasure` (the latch, for controls) and `observe`, which reach the
 *   production writer in `stageWriter.ts`.
 *
 * The bench shares the page's ack listener, sequence counter and slot budget with the production writer
 * (`stageWriter.ts`), and needs the probe `on`: `stage` throws when binary is off or the page is hidden. A failure
 * aborts the write and rethrows; there is no fallback to base64.
 */
import { invoke } from '@tauri-apps/api/core'
import { createChunkedWriter } from '../storage/tauriByteTransport'
import { writeAssetBatchB64, type AssetPutEntry, type AssetPutResult } from '../storage/tauriAssetBatch'
import { peekStore2PutBatchStats, writeStore2UnitBatch, type Store2PutBatchStats } from '../storage/tauriStore2Batch'
import type { UnitBatchEntry, UnitBatchOutcome } from '../storage/store/contract'
import { encodeStageFrame, STAGE_MAX_BODY_BYTES } from './stageFrame'
import {
    acquireSlot,
    binaryStageState,
    binaryUsable,
    forceBase64ForMeasure,
    heldAckSeqsForMeasure,
    holdAcksForMeasure,
    listenForAcks,
    nextStageSeq,
    orphanSlot,
    postStageFrame,
    releaseAcksForMeasure,
    releaseSlot,
    setStageObserver,
    type BinaryHostChannel,
    type StageObserver,
    type StageSlot,
} from './stageWriter'

export type { BinaryHostChannel } from './stageWriter'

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

const DEFAULT_CHUNK_BYTES = STAGE_MAX_BODY_BYTES

/** The slots of frames staged and waiting for a manual commit, by write id and offset. */
const benchSlots = new Map<string, StageSlot>()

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

function benchSlotKey(id: string, offset: number): string {
    return `${id}:${offset}`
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

/**
 * Posts one frame and resolves with its ack when the host staged it. It takes a slot of the shared budget like a
 * production write and needs the channel usable: when binary is off or the page is hidden it throws, measures nothing
 * and latches nothing. A refusal or a timeout throws `StageRefused`. A staged frame keeps its slot until its commit
 * settles, a drop call resolves, or the orphan expiry.
 */
export async function stage(id: string, offset: number, piece: Uint8Array, ackTimeoutMs: number): Promise<StageResult> {
    const channel = hostChannel()
    listenForAcks(channel)
    const seq = nextStageSeq()
    const frame = encodeStageFrame(seq, id, offset, piece)
    const slot = await acquireSlot(piece.byteLength)
    if (slot === 'switch' || !binaryUsable()) {
        if (slot !== 'switch') {
            releaseSlot(slot)
        }
        throw new Error('the bench stage is unavailable: binary is off or the page is hidden')
    }
    const sentAt = performance.now()
    let wait: ReturnType<typeof postStageFrame>
    try {
        wait = postStageFrame(slot, frame, seq, ackTimeoutMs)
    } catch (error) {
        orphanSlot(slot)
        throw error
    }
    const ack = await wait.done
    if (ack.kind === 'timeout') {
        orphanSlot(slot)
        throw new StageRefused(STAGE_ACK_TIMEOUT_STATUS)
    }
    if (ack.status !== 0) {
        releaseSlot(slot)
        throw new StageRefused(ack.status)
    }
    orphanSlot(slot)
    benchSlots.set(benchSlotKey(id, offset), slot)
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
    waitMs?: number,
): Promise<CommitResult> {
    const startedAt = performance.now()
    let answer: unknown
    try {
        answer = await invoke<unknown>('stage_commit_chunk', {
            key, id, offset, length, last, durable,
            ...(last && finalKey !== undefined ? { finalKey } : {}),
            ...(waitMs !== undefined ? { waitMs } : {}),
        })
    } finally {
        // The command takes the staged entry before any other step, so its slot is free at any answer.
        freeBenchSlot(id, offset)
    }
    const commitMs = performance.now() - startedAt
    const flushed = typeof answer === 'object' && answer !== null && (answer as { flushed?: unknown }).flushed === true
    return { flushed, commitMs }
}

function freeBenchSlot(id: string, offset: number): void {
    const name = benchSlotKey(id, offset)
    const slot = benchSlots.get(name)
    if (slot !== undefined) {
        benchSlots.delete(name)
        releaseSlot(slot)
    }
}

export interface CommitBatchResult {
    /** The command's answer: one outcome per frame of the staged batch. */
    outcomes: unknown
    commitMs: number
}

/**
 * Commits the asset batch staged at (id, 0) through `stage_commit_assets_batch`. `length` must equal the staged length.
 * It is the late-commit primitive: a call for an id that no longer has a staged entry rejects with the first stage fault.
 */
export async function commitBatch(id: string, length: number): Promise<CommitBatchResult> {
    const startedAt = performance.now()
    let outcomes: unknown
    try {
        outcomes = await invoke<unknown>('stage_commit_assets_batch', { id, length })
    } finally {
        // The command takes the staged entry before any other step, so its slot is free at any answer.
        freeBenchSlot(id, 0)
    }
    return { outcomes, commitMs: performance.now() - startedAt }
}

/**
 * One store2 unit batch through the page's own route, so the route (one binary frame or base64 text) is the page's decision.
 * The checker refuses keys outside `store2/`; Rust refuses the same keys again.
 */
export async function writeStore2Batch(units: readonly UnitBatchEntry[]): Promise<UnitBatchOutcome[]> {
    return writeStore2UnitBatch(units, (key) => {
        if (!key.startsWith('store2/')) {
            throw new Error(`the bench writes store2 units only: ${key}`)
        }
    })
}

/**
 * Commits the store2 batch staged at (id, 0) through `stage_commit_store2_units`. `length` must equal the staged length.
 * It is the late-commit primitive: a call for an id that no longer has a staged entry rejects with the first stage fault.
 */
export async function commitStore2Batch(id: string, length: number): Promise<CommitBatchResult> {
    const startedAt = performance.now()
    let outcomes: unknown
    try {
        outcomes = await invoke<unknown>('stage_commit_store2_units', { id, length })
    } finally {
        // The command takes the staged entry before any other step, so its slot is free at any answer.
        freeBenchSlot(id, 0)
    }
    return { outcomes, commitMs: performance.now() - startedAt }
}

/** The store2 put counts so far (measurement builds), left in place. */
export function store2PutStats(): Store2PutBatchStats | null {
    return peekStore2PutBatchStats()
}

export async function abort(key: string, id: string): Promise<void> {
    await invoke('abort_chunked', { key, id })
    // The drop call resolved, so every frame staged for this id is gone; a rejected call leaves the orphan expiry.
    for (const name of [...benchSlots.keys()]) {
        if (name.startsWith(`${id}:`)) {
            const slot = benchSlots.get(name)
            benchSlots.delete(name)
            if (slot !== undefined) {
                releaseSlot(slot)
            }
        }
    }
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

export interface WriteProductionOptions {
    durable: boolean
    chunkBytes?: number
    finalKey?: string
}

export interface WriteProductionResult {
    startMs: number
    endMs: number
    bytes: number
    flushed: boolean | undefined
}

/** One whole write through the production writer, so the route (binary or base64) is the page's own decision. */
export async function writeProduction(key: string, bytes: Uint8Array, options: WriteProductionOptions): Promise<WriteProductionResult> {
    const startMs = performance.now()
    const writer = createChunkedWriter(key, { durable: options.durable, chunkBytes: options.chunkBytes })
    await writer.write(bytes)
    await writer.finish(options.finalKey)
    return { startMs, endMs: performance.now(), bytes: bytes.byteLength, flushed: writer.flushed }
}

/** One whole asset batch through the production writer, so the route (one binary frame or base64 text) is the page's own decision. */
export async function writeAssetBatch(entries: readonly AssetPutEntry[], maxEntryBytes: number): Promise<AssetPutResult[]> {
    return writeAssetBatchB64(entries, maxEntryBytes)
}

/** Installs (or with null removes) the hooks a measurement run places between the steps of a production write. */
export function observe(observer: StageObserver | null): void {
    setStageObserver(observer)
}

/** Holds back every own-seq ack the page receives (a seq-0 ack still latches), so a production write runs with acks late. */
export function holdAcks(on: boolean): void {
    holdAcksForMeasure(on)
}

/** Ends the hold and delivers the held acks in arrival order; it returns their seqs. */
export function releaseAcks(): number[] {
    return releaseAcksForMeasure()
}

/** The seqs of the acks the hold keeps back; a seq no production frame carries is another route's frame. */
export function heldAckSeqs(): number[] {
    return heldAckSeqsForMeasure()
}

const handle = {
    newWriteId, stage, commit, commitBatch, commitStore2Batch, abort, stageStatus, putStatus, putReset, rafStart, rafStop, writeStaged,
    writeProduction, writeAssetBatch, writeStore2Batch, store2PutStats, binaryStageState, forceBase64ForMeasure, observe,
    holdAcks, releaseAcks, heldAckSeqs,
}

export type StageBenchHandle = typeof handle

export function installStageBench(target: object = globalThis): StageBenchHandle {
    ;(target as { __risuStageBench?: StageBenchHandle }).__risuStageBench = handle
    return handle
}
