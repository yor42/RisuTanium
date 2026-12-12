import { invoke } from '@tauri-apps/api/core'
import { randomWriteId } from './tauriByteTransport'
import { encodeStageFrame } from '../android/stageFrame'
import {
    acquireSlot, binaryUsable, isStageFault, latchBinary, nextStageSeq, orphanSlot, postStageFrame,
    releaseSlot, stageObserver, type AckWait, type StageSlot,
} from '../android/stageWriter'
import { MEASURE } from '../process/memory/measureFlag'

/**
 * One batch of frames as one binary stage frame, committed by a command that
 * takes `{ id, length }`. The asset batch (`stage_commit_assets_batch`) and the
 * store2 unit batch (`stage_commit_store2_units`) share this routine, so the
 * resend rule, the slot rules and the copy rule below hold for both.
 */

/** How one staged route differs from the other: its command, its base64 call and its reply reader. */
export interface StagedBatchRoute<T> {
    /** The Tauri command that commits the staged frame. */
    command: string
    /** The base64 call for the same frames. It sends the frames only, never the stage frame, which carries a header. */
    sendB64: () => Promise<T>
    /** Reads the commit's reply. */
    parse: (value: unknown) => T
}

function errorText(error: unknown): string {
    if (typeof error === 'string') {
        return error
    }
    const message = (error as { message?: unknown } | null | undefined)?.message
    return typeof message === 'string' ? message : String(error)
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
 * One batch as one stage frame, committed by `route.command`. Rust takes the frame first and then runs the routine the
 * base64 command runs after decoding, so the files and the outcomes are those of the base64 path.
 *
 * The same `frames` go as base64 text (`route.sendB64`), never the stage frame, only when no commit was sent (a prepare
 * or encode throw, a post throw, an ack timeout or a refused ack) or when the commit answered with one of the
 * `stageContract.json` faults, which arise before anything is written. A post throw, a timeout, a refused ack and a
 * fault latch binary off for the page; a prepare or encode throw does not. Any other rejection reaches the caller
 * untouched, because the commit may have written. The granted slot is released or orphaned on every path: the commit's
 * settlement frees it.
 */
export async function commitStagedBatch<T>(frames: Uint8Array, route: StagedBatchRoute<T>): Promise<T> {
    const answer = await acquireSlot(frames.length)
    if (answer === 'switch') {
        return route.sendB64()
    }
    const slot = answer
    if (!binaryUsable()) {
        releaseSlot(slot)
        return route.sendB64()
    }
    const post = postBatchFrame(slot, frames)
    if (post.kind === 'unposted') {
        return route.sendB64()
    }
    if (post.kind === 'postThrew') {
        latchBinary()
        return route.sendB64()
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
        return route.sendB64()
    }
    const settled = invoke<unknown>(route.command, { id: post.id, length: frames.length }).then(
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
        return route.parse(outcome.value)
    }
    if (isStageFault(errorText(outcome.error))) {
        latchBinary()
        return route.sendB64()
    }
    throw outcome.error
}
