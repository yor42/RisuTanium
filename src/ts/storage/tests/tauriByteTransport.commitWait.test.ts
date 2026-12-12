/**
 * A streamed commit does not wait for its frame's own-seq ack (#1726): `stage_commit_chunk` carries `waitMs` and Rust's
 * commit waits for the frame itself. Through the `androidStageFake` over the chunk and fs fakes, so these rows prove the
 * page's wire, ordering, fault routing and slot rules, not the native bridge or the Rust wait (the RS tests in
 * `chunk_stage.rs` and the device rows do).
 *
 * F-R1 is the regression reproducer: it uses only what the pre-fix base already has (`holdAcks`, `createManualClock`,
 * `frameBytes`), and against that base it fails on the invoke count. Every other row is a new-rule guard, or says it is
 * a compatibility guard.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
    acquireSlot,
    binaryStageState,
    latchBinary,
    releaseSlot,
    resetStageWriterForTests,
    SLOT_ORPHAN_HOLD_MS,
    stageSlotStats,
    type StageSlot,
} from 'src/ts/android/stageWriter'
import contract from 'src/ts/android/stageContract.json'
import { isAppStorageFull } from 'src/ts/storage/appStorageFull'
import { createManualClock, createVisibilityStub, patterned, settle } from 'src/ts/storage/tests/androidStageFake'

const h = await vi.hoisted(async () => {
    const clockModule = await import('src/ts/storage/tests/androidStageFake')
    const fs = (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true })
    const chunk = (await import('src/ts/storage/tests/tauriChunkFake')).createChunkedInvoke(fs)
    // The fake's commit-wait timer and clock follow the test's manual clock through these indirections.
    const state: {
        now: () => number
        setTimer: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>
        clearTimer: (handle: ReturnType<typeof setTimeout>) => void
    } = {
        now: () => performance.now(),
        setTimer: (callback, ms) => setTimeout(callback, ms),
        clearTimer: (handle) => clearTimeout(handle),
    }
    const stage = clockModule.createAndroidStageFake({
        fs,
        chunk,
        now: () => state.now(),
        setTimer: (callback, ms) => state.setTimer(callback, ms),
        clearTimer: (handle) => state.clearTimer(handle),
    })
    return { fs, chunk, stage, state }
})

vi.mock('@tauri-apps/plugin-os', () => ({ type: () => 'android' }))
vi.mock('@tauri-apps/api/core', () => ({
    invoke: (command: string, args?: unknown) => h.stage.invoke(command, args),
}))

import { createChunkedWriter } from 'src/ts/storage/tauriByteTransport'

const KEY = 'blocks/gen/c/6162'
const FRAME = 1024
const COMMIT_WAIT_MS = 10000
const ACK_TIMEOUT_MS = 10000
const DISK_FULL = 'failed to write blocks/gen/c/risu-write-x.tmp: No space left on device (os error 28)'

const visibility = createVisibilityStub()
let clock = createManualClock()

/** The page and the fake share one manual clock; frames are `FRAME` bytes so a small write has several. */
function useClock(): void {
    resetStageWriterForTests({
        probe: 'on',
        frameBytes: FRAME,
        binaryMinBytes: 1,
        now: clock.now,
        setTimer: clock.setTimer,
        clearTimer: clock.clearTimer,
    })
}

beforeEach(() => {
    h.fs.reset()
    h.chunk.reset()
    h.stage.reset()
    visibility.install()
    h.stage.install()
    clock = createManualClock()
    h.state.now = clock.now
    h.state.setTimer = clock.setTimer
    h.state.clearTimer = clock.clearTimer
    useClock()
})

afterEach(() => {
    h.stage.assertWireOrder()
    h.stage.uninstall()
    visibility.restore()
})

function sameBytes(key: string, expected: Uint8Array): boolean {
    const file = h.fs.files.get(key)
    return file !== undefined && file.length === expected.length && Buffer.from(file).equals(Buffer.from(expected))
}

function commitOffsets(): number[] {
    return h.stage.callsOf('stage_commit_chunk').map((call) => call.args.offset as number)
}

function errorOf(promise: Promise<unknown>): Promise<unknown> {
    return promise.then(() => null, (error: unknown) => error)
}

function heldOffsets(command: 'stage_commit_chunk' | 'write_chunk'): number[] {
    return h.stage.held(command).map((call) => call.args.offset as number)
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
}

/** A write of `frames` frames in one chunk, started and left running: `write()` resolved, `finish()` pending. */
async function startWrite(frames: number): Promise<{ data: Uint8Array, writer: ReturnType<typeof createChunkedWriter>, finishing: Promise<void>, outcome: Promise<unknown> }> {
    const data = patterned(frames * FRAME)
    const writer = createChunkedWriter(KEY, { durable: false })
    await writer.write(data)
    const finishing = writer.finish()
    return { data, writer, finishing, outcome: errorOf(finishing) }
}

describe('F-R1 a commit does not wait for its frame ack', () => {
    test('with every ack held and the clock never advanced, a 3-frame write commits all frames with waitMs and finishes byte-exact', async () => {
        const data = patterned(3 * FRAME)
        h.stage.holdAcks()
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(data)
        const finishing = writer.finish()
        await settle()
        await settle()
        const commits = h.stage.callsOf('stage_commit_chunk')
        expect(commits.length, `expected 3 stage_commit_chunk invokes while acks are held, got ${commits.length}`).toBe(3)
        await finishing
        expect(commits.map((call) => call.args.waitMs)).toEqual([COMMIT_WAIT_MS, COMMIT_WAIT_MS, COMMIT_WAIT_MS])
        expect(sameBytes(KEY, data)).toBe(true)
        expect(h.stage.callsOf('write_chunk')).toHaveLength(0)
    })
})

describe('F-1 a commit may be invoked before its frame is staged', () => {
    test('commit 1 waits in Rust for frame 1 and takes it when it arrives; commit 1 is invoked only after commit 0 answered', async () => {
        h.stage.holdFrames()
        const { data, finishing } = await startWrite(2)
        await settle()
        expect(h.stage.heldFrames()).toHaveLength(2)
        expect(commitOffsets()).toEqual([0])
        expect(h.stage.waiting()).toBe(1)

        h.stage.releaseFrame()
        await settle()
        expect(commitOffsets()).toEqual([0, FRAME])
        expect(h.stage.waiting()).toBe(1)
        expect(h.stage.staged().entries).toBe(0)

        h.stage.releaseFrame()
        await finishing
        expect(h.stage.trace.indexOf('answer stage_commit_chunk@0')).toBeLessThan(h.stage.trace.indexOf(`invoke stage_commit_chunk@${FRAME}`))
        expect(sameBytes(KEY, data)).toBe(true)
        expect(h.stage.callsOf('stage_commit_chunk').map((call) => call.args.waitMs)).toEqual([COMMIT_WAIT_MS, COMMIT_WAIT_MS])
    })
})

describe('F-2 the window and the order of a streamed write', () => {
    test('while commit 0 is held exactly frames 0 and 1 are posted; frame 2 follows its answer; no frame is refused and no commit overlaps', async () => {
        h.stage.hold('stage_commit_chunk')
        const { data, finishing } = await startWrite(4)
        await settle()
        expect(h.stage.frames()).toHaveLength(2)
        expect(heldOffsets('stage_commit_chunk')).toEqual([0])
        expect(h.stage.violations).toEqual([])

        h.stage.releaseNext('stage_commit_chunk')
        await settle()
        expect(h.stage.frames()).toHaveLength(3)
        expect(heldOffsets('stage_commit_chunk')).toEqual([FRAME])
        expect(h.stage.violations).toEqual([])

        for (let round = 0; round < 20 && h.stage.callsOf('stage_commit_chunk').length < 4; round++) {
            h.stage.releaseAll('stage_commit_chunk')
            await settle()
        }
        h.stage.releaseAll('stage_commit_chunk')
        await finishing
        expect(h.stage.frames().every((frame) => frame.status === 0)).toBe(true)
        expect(commitOffsets()).toEqual([0, FRAME, 2 * FRAME, 3 * FRAME])
        expect(sameBytes(KEY, data)).toBe(true)
    })
})

describe('F-3 a refused or silent ack', () => {
    test('(a) acks held, a finished write, the ack timeout passing: no latch and the budget is 0', async () => {
        h.stage.holdAcks()
        const { data, finishing } = await startWrite(3)
        await finishing
        clock.advance(ACK_TIMEOUT_MS)
        await settle()
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(stageSlotStats().entries).toBe(0)
        expect(sameBytes(KEY, data)).toBe(true)
    })

    // Compatibility guard (passes before and after): a refusal that arrives before the commit stops the write.
    test('(b) a refusal of frame 1 before its commit is invoked: no commit 1, the write rejects with that status, the page is latched and the budget is 0', async () => {
        h.stage.hold('stage_commit_chunk')
        h.stage.frameFault((frame) => (frame.offset === FRAME ? { ack: -9 } : undefined))
        const { outcome } = await startWrite(3)
        await settle()
        expect(heldOffsets('stage_commit_chunk')).toEqual([0])
        expect(binaryStageState().latched).toBe(true)
        h.stage.releaseNext('stage_commit_chunk')
        await settle()
        expect(commitOffsets()).toEqual([0])
        expect(messageOf(await outcome)).toBe('the write could not be handed to the app (status -9)')
        expect(stageSlotStats().entries).toBe(0)
    })

    test('(c) a refusal of frame 0 arrives after its commit was invoked: the write rejects with the refusal status, not the missing-stage text, and latches', async () => {
        h.stage.frameFault((frame) => (frame.offset === 0 ? { ack: -9 } : undefined))
        const { outcome } = await startWrite(1)
        await settle()
        expect(commitOffsets()).toEqual([0])
        expect(binaryStageState().latched).toBe(true)
        clock.advance(COMMIT_WAIT_MS)
        const message = messageOf(await outcome)
        expect(message).toBe('the write could not be handed to the app (status -9)')
        expect(stageSlotStats().entries).toBe(0)
    })

    test('(d) a refusal of frame 0 after its commit took the entry over leaves frame 1 in the cleanup: it is orphaned, then freed at its expiry', async () => {
        h.stage.holdAcks()
        h.stage.frameFault((frame) => (frame.offset === 0 ? { ack: -9 } : undefined))
        const { outcome } = await startWrite(2)
        await settle()
        expect(commitOffsets()).toEqual([0])
        expect(h.stage.frames()).toHaveLength(2)
        h.stage.releaseAck()
        await settle()
        expect(binaryStageState().latched).toBe(true)
        clock.advance(COMMIT_WAIT_MS)
        expect(messageOf(await outcome)).toBe('the write could not be handed to the app (status -9)')
        expect(commitOffsets()).toEqual([0])
        expect(stageSlotStats().entries).toBe(1)
        clock.advance(SLOT_ORPHAN_HOLD_MS)
        await acquireSlot(1)
        expect(stageSlotStats().entries).toBe(0)
    })
})

describe('F-4 a missing frame and a disk fault', () => {
    test('(a) a lost frame fails the write with the missing-stage text at the commit wait, latches, and abort_chunked follows that answer', async () => {
        h.stage.frameFault((frame) => (frame.offset === FRAME ? 'lost' : undefined))
        const { outcome } = await startWrite(3)
        await settle()
        expect(commitOffsets()).toEqual([0, FRAME])
        expect(h.stage.waiting()).toBe(1)
        expect(binaryStageState().latched).toBe(false)
        clock.advance(COMMIT_WAIT_MS)
        expect(messageOf(await outcome)).toBe(contract.faults[0])
        expect(binaryStageState().latched).toBe(true)
        expect(commitOffsets()).toEqual([0, FRAME])
        expect(h.stage.callsOf('abort_chunked')).toHaveLength(1)
        expect(h.stage.trace.indexOf(`answer stage_commit_chunk@${FRAME}`)).toBeLessThan(h.stage.trace.indexOf('invoke abort_chunked@-'))
    })

    // Compatibility guard (passes before and after): a write-path error does not latch and stops the next commit.
    test('(b) commit 1 rejected for a full disk while frame 2 is already posted: no commit 2, a storage-full error, the page is not latched', async () => {
        h.stage.hold('stage_commit_chunk')
        const { outcome } = await startWrite(3)
        await settle()
        h.stage.releaseNext('stage_commit_chunk')
        await settle()
        expect(heldOffsets('stage_commit_chunk')).toEqual([FRAME])
        expect(h.stage.frames()).toHaveLength(3)
        h.stage.rejectNext('stage_commit_chunk', DISK_FULL)
        const error = await outcome
        expect(messageOf(error)).toBe(DISK_FULL)
        expect(isAppStorageFull(error)).toBe(true)
        expect(commitOffsets()).toEqual([0, FRAME])
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
    })
})

describe('F-5 a hide or a latch with frames posted', () => {
    test.each([['hide'], ['latch']] as const)('a %s while commit 0 is held: the next frame moves to write_chunk only after commit 1 answered; the posted frames stay on commits', async (event) => {
        h.stage.holdAcks()
        h.stage.hold('stage_commit_chunk')
        const { data, finishing } = await startWrite(3)
        await settle()
        expect(h.stage.frames()).toHaveLength(2)
        if (event === 'hide') {
            visibility.hide()
        } else {
            latchBinary()
        }
        h.stage.releaseNext('stage_commit_chunk')
        await settle()
        expect(heldOffsets('stage_commit_chunk')).toEqual([FRAME])
        expect(h.stage.callsOf('write_chunk')).toEqual([])
        h.stage.releaseNext('stage_commit_chunk')
        await finishing
        expect(h.stage.callsOf('write_chunk').map((call) => call.args.offset)).toEqual([2 * FRAME])
        expect(h.stage.frames()).toHaveLength(2)
        expect(sameBytes(KEY, data)).toBe(true)
        expect(binaryStageState().latched).toBe(event === 'latch')
        expect(stageSlotStats().entries).toBe(0)
    })
})

describe('F-6 a caller abort while a commit waits', () => {
    test('no commit follows the abort and abort_chunked is sent only after the waiting commit settled', async () => {
        h.stage.holdFrames()
        const { writer, outcome } = await startWrite(3)
        await settle()
        h.stage.releaseFrame()
        await settle()
        expect(commitOffsets()).toEqual([0, FRAME])
        expect(h.stage.waiting()).toBe(1)

        const aborting = writer.abort()
        await settle()
        expect(h.stage.callsOf('abort_chunked')).toEqual([])
        h.stage.releaseFrame()
        await aborting
        expect(messageOf(await outcome)).toBe('the chunked write was aborted')
        expect(commitOffsets()).toEqual([0, FRAME])
        expect(h.stage.callsOf('abort_chunked')).toHaveLength(1)
        expect(h.stage.trace.indexOf(`answer stage_commit_chunk@${FRAME}`)).toBeLessThan(h.stage.trace.indexOf('invoke abort_chunked@-'))
    })
})

describe('F-7 the release or orphan of an uncommitted frame follows the ack state before the abort was sent', () => {
    test('a frame that arrives and is acked while abort_chunked is in flight is orphaned, not released: it stays staged in Rust', async () => {
        h.stage.holdAcks()
        h.stage.holdFrames()
        h.stage.hold('stage_commit_chunk')
        h.stage.hold('abort_chunked')
        const { writer, outcome } = await startWrite(2)
        await settle()
        h.stage.releaseFrame()
        await settle()
        expect(heldOffsets('stage_commit_chunk')).toEqual([0])
        expect(h.stage.heldFrames()).toHaveLength(1)

        const aborting = writer.abort()
        await settle()
        h.stage.releaseNext('stage_commit_chunk')
        await settle()
        expect(h.stage.held('abort_chunked')).toHaveLength(1)

        // Frame 1 arrives after Rust dropped the write's entries, and its ack of 0 reaches the page before the abort answers.
        const lateSeq = h.stage.frames()[1].seq
        h.stage.releaseFrame()
        h.stage.releaseAck(lateSeq)
        await settle()
        expect(h.stage.staged().entries).toBe(1)
        h.stage.releaseAll('abort_chunked')
        await aborting
        expect(messageOf(await outcome)).toBe('the chunked write was aborted')
        expect(stageSlotStats().entries).toBe(1)
        expect(h.stage.staged().entries).toBe(1)

        clock.advance(SLOT_ORPHAN_HOLD_MS)
        const probe = await acquireSlot(1)
        releaseSlot(probe as StageSlot)
        expect(stageSlotStats().entries).toBe(0)
    })
})
