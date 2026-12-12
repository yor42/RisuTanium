/**
 * The route moves and the page-side budget of the production binary write path (#1709, S2b), through the
 * `androidStageFake` over the chunk and fs fakes: the hide and the latch at a boundary (B-7, B-7b..B-7g), the budget
 * (B-8, B-9, B-9b, B-10) and the seq-0 latch across several writers (B-13). These rows prove the page's wire and
 * ordering, not the native bridge or the Rust stage. Every test installs the fake's wire-order check in `afterEach`.
 *
 * Class: every row is a new-rule guard (no pre-fix claim); the evidence is the mutant each kills.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
    acquireSlot,
    binaryStageState,
    orphanSlot,
    releaseSlot,
    resetStageWriterForTests,
    SLOT_ORPHAN_HOLD_MS,
    STAGE_COMMIT_WAIT_MS,
    stageSlotStats,
    type StageCaps,
    type StageSlot,
} from 'src/ts/android/stageWriter'
import contract from 'src/ts/android/stageContract.json'
import { isAppStorageFull } from 'src/ts/storage/appStorageFull'
import { createManualClock, createVisibilityStub, patterned, settle } from 'src/ts/storage/tests/androidStageFake'

const h = await vi.hoisted(async () => {
    const fs = (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true })
    const chunk = (await import('src/ts/storage/tests/tauriChunkFake')).createChunkedInvoke(fs)
    // The clock and timers the fake's commit wait uses follow the test's manual clock through these indirections.
    const state: {
        now: () => number
        setTimer: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>
        clearTimer: (handle: ReturnType<typeof setTimeout>) => void
    } = {
        now: () => performance.now(),
        setTimer: (callback, ms) => setTimeout(callback, ms),
        clearTimer: (handle) => clearTimeout(handle),
    }
    const stage = (await import('src/ts/storage/tests/androidStageFake')).createAndroidStageFake({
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
import { writeAssetBatchB64 } from 'src/ts/storage/tauriAssetBatch'

const KEY = 'blocks/gen/c/6162'
const KEY_A = 'blocks/gen/c/6164'
const KEY_C = 'blocks/gen/c/6165'
const KEY_D = 'blocks/gen/c/6166'
const MIB = 1024 * 1024
const FRAME = 4 * MIB
const CHUNK = 8 * MIB
const ABORTED = 'the chunked write was aborted'
const DISK_FULL = 'failed to write blocks/gen/c/risu-write-x.tmp: No space left on device (os error 28)'

const visibility = createVisibilityStub()
let clock = createManualClock()

function useClock(caps?: Partial<StageCaps>): void {
    resetStageWriterForTests({ probe: 'on', now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, caps })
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
    resetStageWriterForTests({ probe: 'on' })
})

afterEach(() => {
    h.stage.assertWireOrder()
    h.stage.uninstall()
    visibility.restore()
})

function stored(key: string): Uint8Array | undefined {
    return h.fs.files.get(key)
}

function sameBytes(key: string, expected: Uint8Array): boolean {
    const file = stored(key)
    return file !== undefined && file.length === expected.length && Buffer.from(file).equals(Buffer.from(expected))
}

function leftoverTemps(): string[] {
    return Array.from(h.fs.files.keys()).filter((key) => /risu-write-[0-9a-f]{16}\.tmp$/.test(key))
}

function commitOffsets(): number[] {
    return h.stage.callsOf('stage_commit_chunk').map((call) => call.args.offset as number)
}

function writeChunkOffsets(): number[] {
    return h.stage.callsOf('write_chunk').map((call) => call.args.offset as number)
}

function heldOffsets(command: 'stage_commit_chunk' | 'write_chunk'): number[] {
    return h.stage.held(command).map((call) => call.args.offset as number)
}

function decodedLength(data: unknown): number {
    return Buffer.from(String(data), 'base64').length
}

/** Runs one whole write (`write` then `finish`) and resolves with its error, or null. */
function runWrite(key: string, data: Uint8Array): { writer: ReturnType<typeof createChunkedWriter>, outcome: Promise<unknown> } {
    const writer = createChunkedWriter(key, { durable: false })
    const outcome = (async (): Promise<unknown> => {
        try {
            await writer.write(data)
            await writer.finish()
            return null
        } catch (error) {
            return error
        }
    })()
    return { writer, outcome }
}

/** Answers every held commit until all `outcomes` settled. */
async function drainAll(outcomes: Promise<unknown>[]): Promise<void> {
    let finished = false
    void Promise.all(outcomes).then(() => { finished = true })
    for (let round = 0; round < 400 && !finished; round++) {
        h.stage.releaseAll('stage_commit_chunk')
        h.stage.releaseAll('write_chunk')
        await settle()
    }
}

describe('B-7 a hide at a boundary moves the rest of the write to write_chunk', () => {
    test('frames stop, the first write_chunk follows the commit, nothing is resent and a chunk held before the move goes by body after the show', async () => {
        const data = patterned(32 * MIB)
        h.stage.holdAcks()
        h.stage.hold('stage_commit_chunk')
        const writer = createChunkedWriter(KEY, { durable: false })
        const writing = writer.write(data.subarray(0, 16 * MIB))
        await settle()
        // I8: frame 1 is posted while commit 0 is unanswered, so both frames of chunk 0 are out before the hide.
        expect(h.stage.heldAcks()).toHaveLength(2)
        visibility.hide()
        h.stage.releaseAcks()
        await settle()
        expect(heldOffsets('stage_commit_chunk')).toEqual([0])
        expect(writeChunkOffsets()).toEqual([])
        h.stage.releaseNext('stage_commit_chunk')
        await settle()
        expect(heldOffsets('stage_commit_chunk')).toEqual([FRAME])
        h.stage.releaseNext('stage_commit_chunk')
        await settle()
        await writing
        expect(h.stage.frames()).toHaveLength(2)
        expect(commitOffsets()).toEqual([0, FRAME])
        expect(writeChunkOffsets()).toEqual([])
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })

        // p1 (chunk 1, framed f2 and f3 at its hold) is still pending: its first frame meets the hidden page, so
        // the writer moves to write_chunk there, and stays moved after the show.
        await writer.write(data.subarray(16 * MIB, 24 * MIB))
        visibility.show()
        await writer.write(data.subarray(24 * MIB))
        await writer.finish()
        expect(h.stage.frames()).toHaveLength(2)
        expect(commitOffsets()).toEqual([0, FRAME])
        // Chunk 2 was held (as frames) before chunk 1's first frame met the hidden page, so it converts frame by frame;
        // chunk 3 was held after the move and goes whole.
        expect(writeChunkOffsets()).toEqual([CHUNK, CHUNK + FRAME, 2 * CHUNK, 2 * CHUNK + FRAME, 3 * CHUNK])
        expect(h.stage.trace.indexOf(`answer stage_commit_chunk@${FRAME}`)).toBeLessThan(h.stage.trace.indexOf(`invoke write_chunk@${CHUNK}`))
        expect(sameBytes(KEY, data)).toBe(true)
        expect(leftoverTemps()).toEqual([])
        expect(stageSlotStats().entries).toBe(0)
    })
})

describe('B-7b..B-7f the move needs no free slot', () => {
    test('B-7b a hide while frame 1 waits in acquire on a full budget: no frame after it, the switch comes before the blocking slot frees', async () => {
        useClock({ maxEntries: 2 })
        const blocker = await acquireSlot(1)
        expect(blocker).not.toBe('switch')
        const data = patterned(12 * MIB)
        h.stage.hold('stage_commit_chunk')
        const { outcome } = runWrite(KEY, data)
        await settle()
        expect(h.stage.frames()).toHaveLength(1)
        expect(stageSlotStats().queued).toBe(1)
        expect(heldOffsets('stage_commit_chunk')).toEqual([0])

        visibility.hide()
        await settle()
        expect(stageSlotStats().queued).toBe(0)
        expect(h.stage.frames()).toHaveLength(1)
        expect(stageSlotStats().entries).toBe(2)
        await drainAll([outcome])
        expect(await outcome).toBeNull()
        releaseSlot(blocker as StageSlot)
        expect(h.stage.frames()).toHaveLength(1)
        expect(commitOffsets()).toEqual([0])
        expect(writeChunkOffsets()).toEqual([FRAME, CHUNK])
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(sameBytes(KEY, data)).toBe(true)
        expect(stageSlotStats()).toMatchObject({ entries: 0, queued: 0 })
    })

    test('B-7c a latch by writer A moves writer B at its next boundary, nothing is resent', async () => {
        useClock()
        const dataB = patterned(16 * MIB)
        h.stage.hold('stage_commit_chunk')
        const b = runWrite(KEY, dataB)
        await settle()
        expect(h.stage.frames()).toHaveLength(2)
        const idB = h.stage.frames()[0].id
        expect(heldOffsets('stage_commit_chunk')).toEqual([0])
        h.stage.frameFault((frame) => (frame.id !== idB ? { ack: -21 } : undefined))
        const a = runWrite(KEY_A, patterned(2 * MIB))
        await settle()
        // A's commit was invoked before its refusal arrived (T-1), so the refusal reaches A when that commit's wait ends.
        expect(binaryStageState().latched).toBe(true)
        clock.advance(STAGE_COMMIT_WAIT_MS)
        const errorA = await a.outcome
        expect((errorA as Error).message).toBe('the write could not be handed to the app (status -21)')
        await drainAll([b.outcome])
        expect(await b.outcome).toBeNull()
        expect(h.stage.frames()).toHaveLength(3)
        expect(h.stage.frames().filter((frame) => frame.id === idB)).toHaveLength(2)
        expect(h.stage.callsOf('stage_commit_chunk').filter((call) => call.args.id === idB).map((call) => call.args.offset)).toEqual([0, FRAME])
        expect(writeChunkOffsets()).toEqual([CHUNK, CHUNK + FRAME])
        expect(sameBytes(KEY, dataB)).toBe(true)
        expect(stored(KEY_A)).toBeUndefined()
    })

    test('B-7d a latch while writer B waits in acquire switches B before the blocking slot frees', async () => {
        useClock({ maxEntries: 2 })
        const blocker = await acquireSlot(1)
        const data = patterned(12 * MIB)
        h.stage.hold('stage_commit_chunk')
        const { outcome } = runWrite(KEY, data)
        await settle()
        expect(stageSlotStats().queued).toBe(1)
        expect(h.stage.frames()).toHaveLength(1)

        h.stage.sendAck(0, -21)
        await settle()
        expect(binaryStageState().latched).toBe(true)
        expect(stageSlotStats().queued).toBe(0)
        expect(h.stage.frames()).toHaveLength(1)
        expect(stageSlotStats().entries).toBe(2)
        await drainAll([outcome])
        expect(await outcome).toBeNull()
        releaseSlot(blocker as StageSlot)
        expect(h.stage.frames()).toHaveLength(1)
        expect(writeChunkOffsets()).toEqual([FRAME, CHUNK])
        expect(sameBytes(KEY, data)).toBe(true)
    })

    test('B-7e the budget full of orphans and one live commit: the move needs no release, B resolves before any orphan expires', async () => {
        useClock({ maxTotalBytes: 9 * MIB })
        // Two frames of writers that failed with no commit to take them over: orphans (an ack timeout no longer makes
        // one, MC-11231), held to their expiry.
        for (let orphan = 0; orphan < 2; orphan++) {
            const slot = await acquireSlot(FRAME)
            expect(slot).not.toBe('switch')
            orphanSlot(slot as StageSlot)
        }
        h.stage.hold('stage_commit_chunk')
        const dataB = Uint8Array.from([...patterned(MIB), ...patterned(FRAME)])
        const b = createChunkedWriter(KEY, { durable: false })
        await b.write(dataB.subarray(0, MIB))
        await b.write(dataB.subarray(MIB))
        await settle()
        expect(heldOffsets('stage_commit_chunk')).toEqual([0])
        expect(stageSlotStats()).toMatchObject({ entries: 3, bytes: 9 * MIB })

        h.stage.sendAck(0, -21)
        await settle()
        expect(binaryStageState().latched).toBe(true)

        const finishing = b.finish()
        await settle()
        expect(stageSlotStats().queued).toBe(0)
        h.stage.releaseNext('stage_commit_chunk')
        await finishing
        expect(clock.now()).toBeLessThan(SLOT_ORPHAN_HOLD_MS)
        expect(writeChunkOffsets()).toEqual([MIB])
        expect(commitOffsets()).toEqual([0])
        expect(h.stage.frames()).toHaveLength(1)
        expect(sameBytes(KEY, dataB)).toBe(true)
        expect(stageSlotStats()).toMatchObject({ entries: 2, queued: 0 })
        clock.advance(SLOT_ORPHAN_HOLD_MS)
        await acquireSlot(1)
        expect(stageSlotStats().entries).toBe(0)
    })

    test('B-7f the budget full of live commits and a hide while B awaits commit 0: B switches before any commit is released', async () => {
        useClock({ maxTotalBytes: 9 * MIB })
        h.stage.hold('stage_commit_chunk')
        const c = runWrite(KEY_C, patterned(FRAME))
        const d = runWrite(KEY_D, patterned(FRAME))
        await settle()
        expect(heldOffsets('stage_commit_chunk')).toEqual([0, 0])
        const dataB = Uint8Array.from([...patterned(MIB), ...patterned(FRAME)])
        const b = createChunkedWriter(KEY, { durable: false })
        await b.write(dataB.subarray(0, MIB))
        await b.write(dataB.subarray(MIB))
        await settle()
        expect(heldOffsets('stage_commit_chunk')).toEqual([0, 0, 0])
        const finishing = b.finish()
        await settle()
        expect(stageSlotStats()).toMatchObject({ entries: 3, queued: 1 })

        visibility.hide()
        await settle()
        expect(stageSlotStats().queued).toBe(0)
        expect(h.stage.held('stage_commit_chunk')).toHaveLength(3)
        expect(h.stage.frames()).toHaveLength(3)
        const outcomeB = finishing.then(() => null, (error: unknown) => error)
        await drainAll([c.outcome, d.outcome, outcomeB])
        expect(await outcomeB).toBeNull()
        expect(await c.outcome).toBeNull()
        expect(await d.outcome).toBeNull()
        expect(h.stage.frames()).toHaveLength(3)
        expect(commitOffsets().filter((offset) => offset > 0)).toEqual([])
        expect(writeChunkOffsets()).toEqual([MIB])
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(sameBytes(KEY, dataB)).toBe(true)
        expect(stageSlotStats().entries).toBe(0)
    })
})

describe('B-7g a commit rejection met at the switch', () => {
    test('the writer rejects with the original text, sends no write_chunk, aborts after the settlement and keeps the channel', async () => {
        const data = patterned(12 * MIB)
        h.stage.holdAcks()
        h.stage.hold('stage_commit_chunk')
        const writer = createChunkedWriter(KEY, { durable: false })
        const writing = writer.write(data)
        const outcome = writing.then(() => null, (error: unknown) => error)
        await settle()
        // I8: frame 1 is posted while commit 0 is unanswered; both acks arrive before the rejection, so frame 1 is
        // released, not orphaned, by the cleanup.
        expect(h.stage.heldAcks()).toHaveLength(2)
        visibility.hide()
        h.stage.releaseAcks()
        await settle()
        expect(heldOffsets('stage_commit_chunk')).toEqual([0])
        expect(h.stage.callsOf('write_chunk')).toEqual([])
        h.stage.rejectNext('stage_commit_chunk', DISK_FULL)
        const error = await outcome
        expect((error as Error).message).toBe(DISK_FULL)
        expect(h.stage.callsOf('write_chunk')).toEqual([])
        expect(h.stage.callsOf('abort_chunked')).toHaveLength(1)
        expect(h.stage.trace.indexOf('answer stage_commit_chunk@0')).toBeLessThan(h.stage.trace.indexOf('invoke abort_chunked@-'))
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(stageSlotStats().entries).toBe(0)
        expect(isAppStorageFull(error)).toBe(true)
        expect(leftoverTemps()).toEqual([])
        expect(stored(KEY)).toBeUndefined()
    })
})

describe('B-8 the budget under many writers and batch-size requests', () => {
    test('6 writers of 8 MiB and 4 batch-size requests against the real caps: no refusal, the budget returns to 0', async () => {
        h.stage.hold('stage_commit_chunk')
        const keys = ['a', 'b', 'c', 'd', 'e', 'f'].map((suffix) => `blocks/gen/c/62${suffix}0`)
        const datas = keys.map((_key, index) => patterned(8 * MIB + index))
        const tasks = keys.map((key, index) => runWrite(key, datas[index]))
        const batch = [0, 1, 2, 3].map(async () => {
            const slot = await acquireSlot(8 * MIB)
            if (slot !== 'switch') {
                releaseSlot(slot)
            }
            return slot
        })
        await settle()
        await drainAll([...tasks.map((task) => task.outcome), ...batch])
        for (const task of tasks) {
            expect(await task.outcome).toBeNull()
        }
        for (const answer of await Promise.all(batch)) {
            expect(answer).not.toBe('switch')
        }
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(h.stage.callsOf('write_chunk')).toEqual([])
        expect(h.stage.frames().every((frame) => frame.status === 0)).toBe(true)
        keys.forEach((key, index) => expect(sameBytes(key, datas[index])).toBe(true))
        expect(stageSlotStats()).toMatchObject({ entries: 0, bytes: 0, queued: 0 })
        expect(h.stage.staged()).toEqual({ entries: 0, bytes: 0 })
    })
})

describe('B-8b mid-size writes and batches share the budget and queue at maxEntries', () => {
    test('16 writes of about 300 KiB and 4 batches of 2 x 300 KiB with every commit held: frames only, 12 slots held, the rest queued, nothing latches', async () => {
        h.stage.hold('stage_commit_chunk')
        h.stage.hold('stage_commit_assets_batch')
        const cap = contract.caps.maxEntries
        const keys = Array.from({ length: 16 }, (_, i) => `blocks/gen/c/63${i.toString(16).padStart(2, '0')}`)
        const datas = keys.map((_key, i) => patterned(300 * 1024 + i))
        const tasks = keys.map((key, i) => runWrite(key, datas[i]))
        const batches = Array.from({ length: 4 }, (_, i) => writeAssetBatchB64(
            [0, 1].map((n) => ({ key: `assets/b${i}-${n}`, data: patterned(300 * 1024 + n) })),
            8 * MIB - 256 * 1024,
        ))
        await settle()
        expect(stageSlotStats()).toMatchObject({ entries: cap, queued: 20 - cap })
        expect(h.stage.frames()).toHaveLength(cap)
        expect(h.stage.frames().every((frame) => frame.status === 0)).toBe(true)
        let finished = false
        void Promise.all([...tasks.map((task) => task.outcome), ...batches]).then(() => { finished = true })
        for (let round = 0; round < 400 && !finished; round++) {
            h.stage.releaseAll('stage_commit_chunk')
            h.stage.releaseAll('stage_commit_assets_batch')
            await settle()
        }
        for (const task of tasks) {
            expect(await task.outcome).toBeNull()
        }
        for (const results of await Promise.all(batches)) {
            expect(results).toEqual([{ k: 'ok' }, { k: 'ok' }])
        }
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(h.stage.callsOf('write_chunk')).toEqual([])
        expect(h.stage.callsOf('put_assets_batch_b64')).toEqual([])
        expect(h.stage.frames().every((frame) => frame.status === 0)).toBe(true)
        keys.forEach((key, i) => expect(sameBytes(key, datas[i])).toBe(true))
        expect(stageSlotStats()).toMatchObject({ entries: 0, bytes: 0, queued: 0 })
        expect(h.stage.staged()).toEqual({ entries: 0, bytes: 0 })
    })
})

describe('B-9 releases of the page-side budget', () => {
    test.each([
        ['answered', (): void => h.stage.releaseNext('stage_commit_chunk')],
        ['rejected', (): void => h.stage.rejectNext('stage_commit_chunk', 'the commit failed (os error 5)')],
    ])('a committed frame is freed at its settlement, %s, before abort_chunked is answered', async (_label, settleCommit) => {
        h.stage.hold('stage_commit_chunk')
        h.stage.hold('abort_chunked')
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(patterned(2 * MIB))
        const finishing = writer.finish()
        const outcome = expect(finishing).rejects.toThrow(ABORTED)
        await settle()
        expect(heldOffsets('stage_commit_chunk')).toEqual([0])
        expect(stageSlotStats().entries).toBe(1)
        const aborting = writer.abort()
        await settle()
        expect(h.stage.callsOf('abort_chunked')).toEqual([])
        settleCommit()
        await settle()
        expect(h.stage.held('abort_chunked')).toHaveLength(1)
        expect(stageSlotStats().entries).toBe(0)
        h.stage.releaseAll('abort_chunked')
        await aborting
        await outcome
    })

    test('a non-zero own-seq ack frees the slot at once', async () => {
        useClock()
        h.stage.frameFault(() => ({ ack: -9 }))
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(patterned(2 * MIB))
        const finishing = writer.finish()
        const outcome = expect(finishing).rejects.toThrow('(status -9)')
        await settle()
        // The commit is already waiting for the refused frame; the slot is free before it answers.
        expect(stageSlotStats().entries).toBe(0)
        clock.advance(STAGE_COMMIT_WAIT_MS)
        await outcome
        expect(stageSlotStats().entries).toBe(0)
    })

    test.each([
        ['resolves', undefined, 0],
        ['rejects', 'the drop failed', 1],
    ])('an acked uncommitted frame is freed when the drop %s: freed now, or held to its expiry', async (_label, dropFault, entriesAfter) => {
        useClock()
        h.stage.hold('stage_commit_chunk')
        h.stage.failInvoke((call) => (call.command === 'abort_chunked' ? dropFault : undefined))
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(patterned(CHUNK))
        const finishing = writer.finish()
        const outcome = expect(finishing).rejects.toThrow(ABORTED)
        await settle()
        expect(h.stage.frames()).toHaveLength(2)
        expect(stageSlotStats().entries).toBe(2)
        const aborting = writer.abort()
        await settle()
        h.stage.releaseNext('stage_commit_chunk')
        await aborting
        await outcome
        expect(stageSlotStats().entries).toBe(entriesAfter)
        if (entriesAfter > 0) {
            clock.advance(SLOT_ORPHAN_HOLD_MS)
            // The page is still usable, so this request is granted: the expired orphan is gone and only it remains.
            const probe = await acquireSlot(1)
            expect(stageSlotStats().entries).toBe(1)
            releaseSlot(probe as StageSlot)
            expect(stageSlotStats().entries).toBe(0)
        }
        expect(commitOffsets()).toEqual([0])
    })
})

describe('B-9b a rejected drop frees a blocked request at the orphan expiry', () => {
    test('a request queued behind a live frame is granted at the expiry when the writer fails and its drop rejects', async () => {
        useClock({ maxTotalBytes: 9 * MIB })
        h.stage.hold('stage_commit_chunk')
        h.stage.failInvoke((call) => (call.command === 'abort_chunked' ? 'the drop failed' : undefined))
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(patterned(CHUNK))
        const finishing = writer.finish()
        const outcome = expect(finishing).rejects.toThrow(ABORTED)
        await settle()
        expect(stageSlotStats()).toMatchObject({ entries: 2, bytes: 8 * MIB })
        let granted: unknown = null
        const request = acquireSlot(6 * MIB).then((slot) => { granted = slot })
        await settle()
        expect(stageSlotStats().queued).toBe(1)

        const aborting = writer.abort()
        await settle()
        h.stage.releaseNext('stage_commit_chunk')
        await aborting
        await outcome
        await settle()
        expect(granted).toBeNull()
        expect(stageSlotStats()).toMatchObject({ entries: 1, queued: 1, timerArmed: true })
        clock.advance(SLOT_ORPHAN_HOLD_MS)
        await request
        expect(granted).not.toBe('switch')
        expect(stageSlotStats()).toMatchObject({ entries: 1, bytes: 6 * MIB, queued: 0 })
        releaseSlot(granted as StageSlot)
        expect(stageSlotStats().entries).toBe(0)
    })
})

describe('B-10 the slots a writer keeps and the writers waiting for one', () => {
    test('at most one slot per writer is held after write() returns', async () => {
        const writers = [KEY, KEY_A, KEY_C].map((key) => createChunkedWriter(key, { durable: false }))
        for (const writer of writers) {
            await writer.write(patterned(12 * MIB))
            expect(stageSlotStats().entries).toBeLessThanOrEqual(1)
        }
        for (const writer of writers) {
            await writer.finish()
        }
        expect(stageSlotStats().entries).toBe(0)
    })

    test('failing writers waiting in acquire on a full budget all reject and the queue empties', async () => {
        useClock({ maxEntries: 1 })
        const blocker = await acquireSlot(1)
        const runs = [KEY, KEY_A, KEY_C].map((key) => runWrite(key, patterned(2 * MIB)))
        await settle()
        expect(stageSlotStats().queued).toBe(3)
        await Promise.all(runs.map((run) => run.writer.abort()))
        for (const run of runs) {
            expect(((await run.outcome) as Error).message).toBe(ABORTED)
        }
        expect(stageSlotStats()).toMatchObject({ entries: 1, queued: 0 })
        expect(h.stage.frames()).toEqual([])
        releaseSlot(blocker as StageSlot)
        expect(stageSlotStats().entries).toBe(0)
        expect(binaryStageState().latched).toBe(false)
    })
})

describe('B-13 a seq-0 ack across three writers with one frame pending each', () => {
    // MC-11231: the first frame of W3 never arrives; W3 is the only writer that fails, at the wait of its commit.
    test('it latches at once and fails nobody; W1 and W2 switch at their next boundary, W3 rejects at its own commit wait', async () => {
        useClock()
        h.stage.holdAcks()
        h.stage.hold('stage_commit_chunk')
        const ids: string[] = []
        h.stage.frameFault((frame) => {
            if (!ids.includes(frame.id)) {
                ids.push(frame.id)
            }
            return ids.indexOf(frame.id) === 2 && frame.offset === 0 ? 'lost' : undefined
        })
        const keys = [KEY, KEY_A, KEY_C]
        const datas = keys.map((_key, index) => patterned(12 * MIB + index))
        const runs = keys.map((key, index) => runWrite(key, datas[index]))
        const settled = [false, false, false]
        runs.forEach((run, index) => { void run.outcome.then(() => { settled[index] = true }) })
        await settle()
        // Two frames of each writer are posted (I8); the lost frame has no ack.
        expect(h.stage.heldAcks()).toHaveLength(5)
        expect(h.stage.frames()).toHaveLength(6)
        expect(h.stage.waiting()).toBe(1)

        h.stage.sendAck(0, -21)
        await settle()
        expect(binaryStageState().latched).toBe(true)
        expect(settled).toEqual([false, false, false])

        await drainAll([runs[0].outcome, runs[1].outcome])
        expect(await runs[0].outcome).toBeNull()
        expect(await runs[1].outcome).toBeNull()
        expect(settled).toEqual([true, true, false])
        expect(sameBytes(keys[0], datas[0])).toBe(true)
        expect(sameBytes(keys[1], datas[1])).toBe(true)
        expect(h.stage.frames()).toHaveLength(6)

        clock.advance(STAGE_COMMIT_WAIT_MS)
        expect(((await runs[2].outcome) as Error).message).toBe(contract.faults[0])
        expect(h.stage.callsOf('abort_chunked')).toHaveLength(1)
        expect(stored(keys[2])).toBeUndefined()
        expect(leftoverTemps()).toEqual([])
        expect(stageSlotStats().entries).toBe(1)
        expect(clock.now()).toBeLessThan(SLOT_ORPHAN_HOLD_MS)
        clock.advance(SLOT_ORPHAN_HOLD_MS)
        await acquireSlot(1)
        expect(stageSlotStats().entries).toBe(0)
        const lengths = h.stage.callsOf('write_chunk').map((call) => decodedLength(call.args.data))
        expect(lengths.every((length) => length <= FRAME)).toBe(true)
    })
})
