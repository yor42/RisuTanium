/**
 * The production binary write path of `createChunkedWriter` on Android (#1709, S2b): routing, frame sizes, commit
 * order, faults, abort, the hide rule and the caller's buffer. The commands are the `androidStageFake` over the
 * chunk and fs fakes, so these rows prove the page's wire and ordering, not the native bridge or the Rust stage. Every
 * test installs the fake's wire-order check in `afterEach`.
 *
 * Classes: B-1 is a compatibility guard by behaviour (the writer before S2b never frames; this file cannot run at that base),
 * except the probe-kick assertion and its last case, which are new-rule guards; B-2..B-6b and
 * B-A3 are new-rule guards, whose evidence is the mutant each kills.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
    acquireSlot,
    binaryStageState,
    latchBinary,
    releaseSlot,
    resetStageWriterForTests,
    SLOT_ORPHAN_HOLD_MS,
    STAGE_ACK_TIMEOUT_MS,
    STAGE_COMMIT_WAIT_MS,
    stageSlotStats,
    type StageSlot,
} from 'src/ts/android/stageWriter'
import contract from 'src/ts/android/stageContract.json'
import { isAppStorageFull } from 'src/ts/storage/appStorageFull'
import { createVisibilityStub, createManualClock, patterned, settle } from 'src/ts/storage/tests/androidStageFake'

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

const KEY = 'blocks/gen/c/6162'
const FINAL_KEY = 'blocks/gen/c/6163'
const MIB = 1024 * 1024
const FRAME = 4 * MIB
const CHUNK = 8 * MIB
const ABORTED = 'the chunked write was aborted'

const visibility = createVisibilityStub()
let clock = createManualClock()

function useClock(options?: { caps?: { maxEntries?: number } }): void {
    resetStageWriterForTests({ probe: 'on', now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, ...options })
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

function frameShape(): { offset: number, length: number }[] {
    return h.stage.frames().map((frame) => ({ offset: frame.offset, length: frame.length }))
}

/** The frames a write of `total` bytes in one `write()` produces: 4 MiB frames inside 8 MiB chunks. */
function expectedFrames(total: number): { offset: number, length: number }[] {
    const out: { offset: number, length: number }[] = []
    for (let chunkStart = 0; chunkStart < total; chunkStart += CHUNK) {
        const chunkEnd = Math.min(chunkStart + CHUNK, total)
        for (let start = chunkStart; start < chunkEnd; start += FRAME) {
            out.push({ offset: start, length: Math.min(FRAME, chunkEnd - start) })
        }
    }
    return out
}

function decodedLength(data: unknown): number {
    return Buffer.from(String(data), 'base64').length
}

function concat(...parts: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
    let at = 0
    for (const part of parts) {
        out.set(part, at)
        at += part.length
    }
    return out
}

/** Answers every held call of `command` until `done` settles. */
async function drain(command: 'stage_commit_chunk' | 'write_chunk', done: Promise<unknown>): Promise<void> {
    let finished = false
    void done.then(() => { finished = true }, () => { finished = true })
    for (let round = 0; round < 60 && !finished; round++) {
        h.stage.releaseAll(command)
        await settle()
    }
}

async function writeAll(data: Uint8Array, key = KEY): Promise<void> {
    const writer = createChunkedWriter(key, { durable: false })
    await writer.write(data)
    await writer.finish()
}

function expectFramesOnly(data: Uint8Array, key = KEY): void {
    expect(h.stage.callsOf('write_chunk')).toEqual([])
    expect(sameBytes(key, data)).toBe(true)
    expect(leftoverTemps()).toEqual([])
}

describe('B-1 every base64 case goes through write_chunk with zero frames (compatibility guard)', () => {
    function expectBase64(data: Uint8Array, key = KEY): void {
        expect(h.stage.frames()).toEqual([])
        expect(h.stage.callsOf('stage_commit_chunk')).toEqual([])
        expect(h.stage.callsOf('write_chunk').length).toBeGreaterThan(0)
        expect(sameBytes(key, data)).toBe(true)
    }

    test('a first piece one byte below the 256 KiB floor', async () => {
        const data = patterned(256 * 1024 - 1)
        await writeAll(data)
        expectBase64(data)
    })

    test('the probe is unknown: it is kicked, and the write is base64', async () => {
        resetStageWriterForTests({ probe: 'unknown' })
        const data = patterned(2 * MIB)
        await writeAll(data)
        expectBase64(data)
        expect(h.stage.posted.filter((message) => message.probe)).toHaveLength(1)
    })

    test.each(['probing', 'off'] as const)('the probe is %s', async (probe) => {
        resetStageWriterForTests({ probe })
        const data = patterned(2 * MIB)
        await writeAll(data)
        expectBase64(data)
    })

    test('the page is hidden at the first hold', async () => {
        visibility.hide()
        const data = patterned(2 * MIB)
        await writeAll(data)
        expectBase64(data)
    })

    test('a native fill', async () => {
        const source = patterned(2 * MIB)
        h.chunk.nativeSources.set('content://source', source)
        const key = 'assets/ab/cd'
        const writer = createChunkedWriter(key, { durable: false })
        const result = await writer.fillFromNative({ uri: 'content://source', size: source.length, windows: [] })
        expect(result.kind).toBe('ok')
        await writer.finish()
        expect(h.stage.frames()).toEqual([])
        expect(h.stage.callsOf('stage_commit_chunk')).toEqual([])
        expect(sameBytes(key, source)).toBe(true)
    })

    test('an empty write', async () => {
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.finish()
        expect(h.stage.frames()).toEqual([])
        expect(h.stage.callsOf('stage_commit_chunk')).toEqual([])
        expect(h.stage.callsOf('write_chunk')).toHaveLength(1)
        expect(stored(KEY)?.length).toBe(0)
    })

    // New-rule guard (MP46): the form is fixed at the first hold, so a later large piece is never framed.
    test('a first piece below the floor then a second at or above it posts zero frames', async () => {
        const first = patterned(100 * 1024)
        const second = patterned(4 * MIB)
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(first)
        await writer.write(second)
        await writer.finish()
        expectBase64(concat(first, second))
    })
})

describe('B-2 byte identity and frame sizes', () => {
    test.each([
        ['256 KiB', 256 * 1024],
        ['512 KiB', 512 * 1024],
        ['1 MiB', MIB],
        ['4 MiB - 1', FRAME - 1],
        ['4 MiB', FRAME],
        ['4 MiB + 1', FRAME + 1],
        ['8 MiB + 1', CHUNK + 1],
        ['12 MiB', 12 * MIB],
    ])('%s as one write() sends frames only', async (_label, size) => {
        const data = patterned(size)
        await writeAll(data)
        expectFramesOnly(data)
        expect(frameShape()).toEqual(expectedFrames(size))
        expect(commitOffsets()).toEqual(expectedFrames(size).map((frame) => frame.offset))
        expect(stageSlotStats().entries).toBe(0)
    })

    test('(a) 8 MiB + 1 with commit f1 held until f2 is posted and acked', async () => {
        const data = patterned(CHUNK + 1)
        h.stage.hold('stage_commit_chunk')
        const writer = createChunkedWriter(KEY, { durable: false })
        const writing = writer.write(data)
        await settle()
        expect(heldOffsets('stage_commit_chunk')).toEqual([0])
        h.stage.releaseNext('stage_commit_chunk')
        await settle()
        await writing
        expect(heldOffsets('stage_commit_chunk')).toEqual([FRAME])

        const finishing = writer.finish()
        await settle()
        expect(frameShape()).toEqual(expectedFrames(CHUNK + 1))
        expect(heldOffsets('stage_commit_chunk')).toEqual([FRAME])
        h.stage.releaseNext('stage_commit_chunk')
        await settle()
        expect(heldOffsets('stage_commit_chunk')).toEqual([CHUNK])
        h.stage.releaseNext('stage_commit_chunk')
        await finishing
        expect(commitOffsets()).toEqual([0, FRAME, CHUNK])
        expectFramesOnly(data)
    })

    test.each([
        ['(a2) 300 KiB, then 100 KiB (a first piece just above the production floor)', 300 * 1024],
        ['(b) 2 MiB, then 100 KiB', 2 * MIB],
        ['(c) 4 MiB, then 100 KiB', FRAME],
    ])('%s: the small piece is a small frame sent while the previous commit is held', async (_label, firstSize) => {
        const first = patterned(firstSize)
        const second = patterned(100 * 1024)
        h.stage.hold('stage_commit_chunk')
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(first)
        const writing = writer.write(second)
        await settle()
        await writing
        expect(heldOffsets('stage_commit_chunk')).toEqual([0])
        const finishing = writer.finish()
        await settle()
        expect(frameShape()).toEqual([{ offset: 0, length: firstSize }, { offset: firstSize, length: 100 * 1024 }])
        expect(heldOffsets('stage_commit_chunk')).toEqual([0])
        await drain('stage_commit_chunk', finishing)
        await finishing
        expect(commitOffsets()).toEqual([0, firstSize])
        expectFramesOnly(concat(first, second))
    })
})

describe('B-3 commit order, one commit in flight, last and final key, flushed', () => {
    test('three commits, each invoked after the previous one answered; last and finalKey only on the final one', async () => {
        const data = patterned(12 * MIB)
        const writer = createChunkedWriter(KEY, { durable: true })
        await writer.write(data)
        await writer.finish(FINAL_KEY)
        expect(h.stage.trace.filter((entry) => entry.includes('stage_commit_chunk'))).toEqual([
            'invoke stage_commit_chunk@0',
            'answer stage_commit_chunk@0',
            `invoke stage_commit_chunk@${FRAME}`,
            `answer stage_commit_chunk@${FRAME}`,
            `invoke stage_commit_chunk@${CHUNK}`,
            `answer stage_commit_chunk@${CHUNK}`,
        ])
        const commits = h.stage.callsOf('stage_commit_chunk').map((call) => call.args)
        expect(commits.map((args) => args.last)).toEqual([false, false, true])
        expect(commits.map((args) => args.finalKey)).toEqual([undefined, undefined, FINAL_KEY])
        expect(commits.map((args) => args.durable)).toEqual([true, true, true])
        expect(h.stage.callsOf('write_chunk')).toEqual([])
        expect(sameBytes(FINAL_KEY, data)).toBe(true)
        expect(stored(KEY)).toBeUndefined()
        expect(leftoverTemps()).toEqual([])
    })

    test.each([
        ['every answer flushed', () => undefined, true],
        ['one answer not flushed', () => h.chunk.failFlushes((call) => call.offset === FRAME), false],
    ])('flushed is the AND of the answers: %s', async (_label, setup, expected) => {
        h.chunk.reportFlushes()
        setup()
        const writer = createChunkedWriter(KEY, { durable: true })
        await writer.write(patterned(9 * MIB))
        await writer.finish()
        expect(writer.flushed).toBe(expected)
    })

    test('a command that reports nothing leaves flushed unknown', async () => {
        const writer = createChunkedWriter(KEY, { durable: true })
        await writer.write(patterned(9 * MIB))
        await writer.finish()
        expect(writer.flushed).toBeUndefined()
    })
})

describe('B-4 stage faults', () => {
    function expectFaulted(): void {
        expect(binaryStageState().latched).toBe(true)
        expect(h.stage.callsOf('write_chunk')).toEqual([])
        expect(h.stage.callsOf('abort_chunked')).toHaveLength(1)
        expect(leftoverTemps()).toEqual([])
    }

    // F-8, MC-11231: an ack timeout is no fault of its own; the frame is staged, so its commit takes it and succeeds.
    test('an ack that never comes neither fails the write nor latches: the commit takes the staged frame', async () => {
        useClock()
        h.stage.frameFault(() => 'silent')
        const data = patterned(2 * MIB)
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(data)
        await writer.finish()
        clock.advance(STAGE_ACK_TIMEOUT_MS)
        await settle()
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(h.stage.callsOf('stage_commit_chunk')).toHaveLength(1)
        expect(h.stage.callsOf('abort_chunked')).toEqual([])
        expect(sameBytes(KEY, data)).toBe(true)
        expect(stageSlotStats().entries).toBe(0)
    })

    // I9 and MC-11231: the frame was refused, its commit was already invoked and waits for a frame that never staged,
    // so the refusal reaches the caller when the wait ends; the ack has latched and freed the slot by then.
    test.each([-9, -21])('an own-seq ack of %i fails the write with that status, latches and frees the slot at once', async (status) => {
        useClock()
        h.stage.frameFault(() => ({ ack: status }))
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(patterned(2 * MIB))
        const finishing = writer.finish()
        const outcome = expect(finishing).rejects.toThrow(`the write could not be handed to the app (status ${status})`)
        await settle()
        expect(binaryStageState().latched).toBe(true)
        expect(stageSlotStats().entries).toBe(0)
        clock.advance(STAGE_COMMIT_WAIT_MS)
        await outcome
        expectFaulted()
        expect(h.stage.callsOf('stage_commit_chunk')).toHaveLength(1)
        expect(stageSlotStats().entries).toBe(0)
    })

    // MC-11231: a seq-0 ack latches and fails no writer; a frame already staged still commits and the write succeeds.
    test('a seq-0 ack latches at once and fails nobody; the write whose frame is staged still succeeds', async () => {
        useClock()
        h.stage.holdAcks()
        h.stage.hold('stage_commit_chunk')
        const data = patterned(2 * MIB)
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(data)
        let settled = false
        const finishing = writer.finish()
        void finishing.then(() => { settled = true }, () => { settled = true })
        await settle()
        expect(h.stage.frames()).toHaveLength(1)
        expect(heldOffsets('stage_commit_chunk')).toEqual([0])
        h.stage.sendAck(0, -21)
        await settle()
        expect(binaryStageState().latched).toBe(true)
        expect(settled).toBe(false)
        h.stage.releaseNext('stage_commit_chunk')
        await finishing
        expect(h.stage.callsOf('abort_chunked')).toEqual([])
        expect(sameBytes(KEY, data)).toBe(true)
        expect(stageSlotStats().entries).toBe(0)
    })

    test('a commit rejected with a stage fault text is rethrown unchanged, latches and aborts', async () => {
        h.stage.failInvoke((call) => (call.command === 'stage_commit_chunk' ? contract.faults[0] : undefined))
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(patterned(2 * MIB))
        await expect(writer.finish()).rejects.toThrow(contract.faults[0])
        expectFaulted()
        expect(h.stage.staged().entries).toBe(0)
    })

    test('a disk-full commit rejection is rethrown as it is, does not latch, and stays a storage-full error', async () => {
        const text = 'failed to write blocks/gen/c/risu-write-x.tmp: No space left on device (os error 28)'
        h.stage.failInvoke((call) => (call.command === 'stage_commit_chunk' ? text : undefined))
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(patterned(2 * MIB))
        const error: unknown = await writer.finish().then(() => null, (reason: unknown) => reason)
        expect(error).toBeInstanceOf(Error)
        expect((error as Error).message).toBe(text)
        expect(isAppStorageFull(error)).toBe(true)
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(h.stage.callsOf('write_chunk')).toEqual([])
    })

    // N4: the slot's orphan expiry counts from the moment before the post, so a throwing post still has one.
    test('a post that throws fails with status -31, latches, and the slot is freed once the clock passes its expiry', async () => {
        useClock()
        h.stage.postFault((frame) => {
            if (frame.index === 1) {
                clock.advance(5000)
                return new Error('the channel refused the frame')
            }
            return undefined
        })
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(patterned(CHUNK))
        await expect(writer.finish()).rejects.toThrow('the write could not be handed to the app (status -31)')
        expect(binaryStageState().latched).toBe(true)
        expect(h.stage.callsOf('abort_chunked')).toHaveLength(1)
        expect(h.stage.callsOf('write_chunk')).toEqual([])
        expect(stageSlotStats().entries).toBe(1)
        clock.advance(SLOT_ORPHAN_HOLD_MS - 5000 - 1)
        await acquireSlot(1)
        expect(stageSlotStats().entries).toBe(1)
        clock.advance(1)
        await acquireSlot(1)
        expect(stageSlotStats().entries).toBe(0)
    })

    // E-5: the first frame counts as staged before its post, so a post that throws still gets its drop.
    test('a post that throws on the first frame rejects and sends exactly one abort_chunked after the rejection', async () => {
        h.stage.postFault((frame) => (frame.index === 0 ? new Error('the channel refused the frame') : undefined))
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(patterned(CHUNK))
        await expect(writer.finish()).rejects.toThrow('the write could not be handed to the app (status -31)')
        expect(h.stage.callsOf('abort_chunked')).toHaveLength(1)
        expect(h.stage.callsOf('write_chunk')).toEqual([])
    })
})

describe('B-5 write-path rejections and caller abort', () => {
    test('a disk-full commit and a refused final key keep the channel on and return the budget to 0', async () => {
        h.stage.failInvoke((call) => (call.command === 'stage_commit_chunk' && call.nth === 0 ? 'failed to write x: (os error 28)' : undefined))
        const first = createChunkedWriter(KEY, { durable: false })
        await first.write(patterned(2 * MIB))
        await expect(first.finish()).rejects.toThrow('(os error 28)')
        h.stage.failInvoke(undefined)
        const second = createChunkedWriter(KEY, { durable: false })
        await second.write(patterned(2 * MIB))
        await expect(second.finish('other/folder/x')).rejects.toThrow('refused final key')
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(stageSlotStats().entries).toBe(0)
        expect(leftoverTemps()).toEqual([])
    })

    test('a caller abort keeps the channel on', async () => {
        h.stage.hold('stage_commit_chunk')
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(patterned(2 * MIB))
        const finishing = writer.finish()
        const outcome = expect(finishing).rejects.toThrow(ABORTED)
        await settle()
        const aborting = writer.abort()
        await settle()
        h.stage.releaseAll('stage_commit_chunk')
        await aborting
        await outcome
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(stageSlotStats().entries).toBe(0)
    })

    test('(a) an abort while commit 0 is unanswered and frame 1 is posted: no commit after it, and abort_chunked comes after the commit settled', async () => {
        h.stage.holdAcks()
        h.stage.hold('stage_commit_chunk')
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(patterned(CHUNK))
        const finishing = writer.finish()
        const outcome = expect(finishing).rejects.toThrow(ABORTED)
        await settle()
        h.stage.releaseAck()
        await settle()
        expect(heldOffsets('stage_commit_chunk')).toEqual([0])
        expect(h.stage.frames()).toHaveLength(2)

        const aborting = writer.abort()
        await settle()
        expect(h.stage.callsOf('abort_chunked')).toEqual([])
        h.stage.releaseAck()
        await settle()
        expect(h.stage.callsOf('abort_chunked')).toEqual([])
        h.stage.releaseNext('stage_commit_chunk')
        await aborting
        await outcome
        expect(commitOffsets()).toEqual([0])
        const names = h.stage.calls.map((call) => call.command)
        expect(names[names.length - 1]).toBe('abort_chunked')
        expect(h.stage.trace.indexOf('answer stage_commit_chunk@0')).toBeLessThan(h.stage.trace.indexOf('invoke abort_chunked@-'))
        expect(stageSlotStats().entries).toBe(0)
        expect(leftoverTemps()).toEqual([])
    })

    test('(b) an abort in the same turn as a slot grant posts nothing and releases the slot', async () => {
        useClock({ caps: { maxEntries: 1 } })
        const blocker = await acquireSlot(1)
        expect(blocker).not.toBe('switch')
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(patterned(2 * MIB))
        const finishing = writer.finish()
        const outcome = expect(finishing).rejects.toThrow(ABORTED)
        await settle()
        expect(stageSlotStats().queued).toBe(1)
        // The release grants the queued frame; the abort runs before its continuation does.
        releaseSlot(blocker as StageSlot)
        const aborting = writer.abort()
        await aborting
        await outcome
        expect(h.stage.frames()).toEqual([])
        expect(stageSlotStats()).toMatchObject({ entries: 0, queued: 0 })
        expect(binaryStageState().latched).toBe(false)
    })

    // I8: frames 0 and 1 of chunk 0 are both posted before the hide, so chunk 0 stays on commits and the converted body
    // is the first frame of chunk 1.
    test('(c) after the move, an abort while a converted write_chunk is unanswered sends abort_chunked after that answer and no further body', async () => {
        h.stage.holdAcks()
        h.stage.hold('stage_commit_chunk')
        h.stage.hold('write_chunk')
        const writer = createChunkedWriter(KEY, { durable: false })
        const writing = writer.write(patterned(12 * MIB))
        await settle()
        expect(h.stage.heldAcks()).toHaveLength(2)
        visibility.hide()
        h.stage.releaseAcks()
        await settle()
        expect(heldOffsets('stage_commit_chunk')).toEqual([0])
        h.stage.releaseNext('stage_commit_chunk')
        await settle()
        expect(heldOffsets('stage_commit_chunk')).toEqual([FRAME])
        await writing
        const finishing = writer.finish()
        const outcome = expect(finishing).rejects.toThrow(ABORTED)
        await settle()
        h.stage.releaseNext('stage_commit_chunk')
        await settle()
        expect(heldOffsets('write_chunk')).toEqual([CHUNK])

        const aborting = writer.abort()
        await settle()
        expect(h.stage.callsOf('abort_chunked')).toEqual([])
        h.stage.releaseNext('write_chunk')
        await aborting
        await outcome
        expect(writeChunkOffsets()).toEqual([CHUNK])
        const names = h.stage.calls.map((call) => call.command)
        expect(names[names.length - 1]).toBe('abort_chunked')
        expect(leftoverTemps()).toEqual([])
        expect(stageSlotStats().entries).toBe(0)
    })

    // MC-11231: the commit that waits for a frame that never arrives is the only fault authority, so the latch comes
    // from its missing-stage answer, after the abort.
    test('(d) an abort while the commit waits for a lost frame, then the wait ending: the abort error stays the first error and the channel latches', async () => {
        useClock()
        h.stage.frameFault(() => 'lost')
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(patterned(2 * MIB))
        const finishing = writer.finish()
        const outcome = finishing.then(() => null, (reason: unknown) => reason)
        await settle()
        expect(h.stage.waiting()).toBe(1)
        const aborting = writer.abort()
        await settle()
        expect(h.stage.callsOf('abort_chunked')).toEqual([])
        clock.advance(STAGE_COMMIT_WAIT_MS)
        const error = await outcome
        await aborting
        expect((error as Error).message).toBe(ABORTED)
        expect(binaryStageState().latched).toBe(true)
        await expect(writer.write(patterned(4))).rejects.toThrow(ABORTED)
        await expect(writer.finish()).rejects.toThrow(ABORTED)
    })
})

describe('B-6 a hide or a latch before the first post', () => {
    test('a hide between the hold and finish posts no frame and the bytes go through write_chunk bodies at their offsets', async () => {
        const data = patterned(6 * MIB)
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(data)
        visibility.hide()
        await writer.finish()
        expect(h.stage.frames()).toEqual([])
        expect(h.stage.callsOf('stage_commit_chunk')).toEqual([])
        expect(writeChunkOffsets()).toEqual([0, FRAME])
        expect(h.stage.callsOf('write_chunk').map((call) => decodedLength(call.args.data))).toEqual([FRAME, 2 * MIB])
        expect(h.stage.callsOf('write_chunk').map((call) => call.args.last)).toEqual([false, true])
        expect(sameBytes(KEY, data)).toBe(true)
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
    })

    test('a latch by another writer before the first post posts no frame', async () => {
        const data = patterned(2 * MIB)
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(data)
        latchBinary()
        await writer.finish()
        expect(h.stage.frames()).toEqual([])
        expect(h.stage.callsOf('stage_commit_chunk')).toEqual([])
        expect(writeChunkOffsets()).toEqual([0])
        expect(sameBytes(KEY, data)).toBe(true)
        expect(stageSlotStats().entries).toBe(0)
    })
})

describe('B-6b the converted bodies mark the write started one body at a time', () => {
    test('body 0 answered and body 1 rejected before the file is touched: the write rejects, abort_chunked is sent, the temp is gone', async () => {
        h.stage.failInvoke((call) => (call.command === 'write_chunk' && call.nth === 1 ? 'the bridge dropped the call' : undefined))
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(patterned(CHUNK))
        visibility.hide()
        await expect(writer.finish()).rejects.toThrow('the bridge dropped the call')
        expect(writeChunkOffsets()).toEqual([0, FRAME])
        expect(h.stage.callsOf('abort_chunked')).toHaveLength(1)
        expect(leftoverTemps()).toEqual([])
        expect(stored(KEY)).toBeUndefined()
    })
})

describe('B-A3 the caller may reuse its array once write() resolves', () => {
    test('overwriting the array after write() does not change the file', async () => {
        const original = patterned(6 * MIB)
        const data = Uint8Array.from(original)
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(data)
        data.fill(0xAA)
        await writer.finish()
        expectFramesOnly(original)
    })

    test('also when the budget is full at write(): the frames were copied at hold, not after the slot is granted', async () => {
        useClock({ caps: { maxEntries: 1 } })
        const blocker = await acquireSlot(1)
        const original = patterned(3 * MIB)
        const data = Uint8Array.from(original)
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(data)
        data.fill(0xAA)
        const finishing = writer.finish()
        await settle()
        expect(stageSlotStats().queued).toBe(1)
        releaseSlot(blocker as StageSlot)
        await finishing
        expectFramesOnly(original)
    })
})

describe('Survivor kills: cleanup waits for the commit, not the ack (MP14 superseded, I9), final key on the last frame (MP19), a fill does not kick the probe (MP21), abort before the move (MP59)', () => {
    // I9: the cleanup waits for the writer's last disk command only; the held ack of a frame that commit took over does
    // not delay the abort, and the commit's settlement frees the slot.
    test('an abort while a frame ack is held and its commit is unanswered: abort_chunked waits for the commit, not the ack, then drops and frees the slot', async () => {
        h.stage.holdAcks()
        h.stage.hold('stage_commit_chunk')
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(patterned(2 * MIB))
        const finishing = writer.finish()
        const outcome = expect(finishing).rejects.toThrow(ABORTED)
        await settle()
        expect(h.stage.heldAcks()).toHaveLength(1)
        expect(heldOffsets('stage_commit_chunk')).toEqual([0])

        const aborting = writer.abort()
        await settle()
        expect(h.stage.callsOf('abort_chunked')).toEqual([])
        expect(stageSlotStats().entries).toBe(1)
        h.stage.releaseNext('stage_commit_chunk')
        await aborting
        await outcome
        expect(h.stage.heldAcks()).toHaveLength(1)
        expect(h.stage.callsOf('stage_commit_chunk')).toHaveLength(1)
        expect(h.stage.callsOf('abort_chunked')).toHaveLength(1)
        expect(h.stage.callsOf('write_chunk')).toEqual([])
        expect(stageSlotStats().entries).toBe(0)
        expect(h.stage.staged().entries).toBe(0)
    })

    test('the final key goes only with the commit of the last frame of the last chunk, whatever the frame count of that chunk', async () => {
        const data = patterned(CHUNK)
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.write(data)
        await writer.finish(FINAL_KEY)
        const commits = h.stage.callsOf('stage_commit_chunk').map((call) => call.args)
        expect(commits.map((args) => args.offset)).toEqual([0, FRAME])
        expect(commits.map((args) => args.last)).toEqual([false, true])
        expect(commits.map((args) => args.finalKey)).toEqual([undefined, FINAL_KEY])
        expect(sameBytes(FINAL_KEY, data)).toBe(true)
    })

    test('a native fill does not kick the probe: the state stays unknown and no probe is posted', async () => {
        resetStageWriterForTests({ probe: 'unknown' })
        const source = patterned(2 * MIB)
        h.chunk.nativeSources.set('content://source', source)
        const key = 'assets/ab/cd'
        const writer = createChunkedWriter(key, { durable: false })
        const result = await writer.fillFromNative({ uri: 'content://source', size: source.length, windows: [] })
        expect(result.kind).toBe('ok')
        await writer.finish()
        expect(binaryStageState().probe).toBe('unknown')
        expect(h.stage.posted).toEqual([])
        expect(sameBytes(key, source)).toBe(true)
    })

    test('an abort while the commit before the move to write_chunk is unanswered: no write_chunk is invoked and the write rejects', async () => {
        h.stage.holdAcks()
        h.stage.hold('stage_commit_chunk')
        const writer = createChunkedWriter(KEY, { durable: false })
        const writing = writer.write(patterned(12 * MIB))
        const outcome = expect(writing).rejects.toThrow(ABORTED)
        await settle()
        // I8: frame 1 is posted while commit 0 is unanswered.
        expect(h.stage.heldAcks()).toHaveLength(2)
        visibility.hide()
        h.stage.releaseAcks()
        await settle()
        expect(heldOffsets('stage_commit_chunk')).toEqual([0])
        expect(h.stage.callsOf('write_chunk')).toEqual([])

        const aborting = writer.abort()
        await settle()
        h.stage.releaseNext('stage_commit_chunk')
        await settle()
        expect(h.stage.callsOf('write_chunk')).toEqual([])
        await aborting
        await outcome
        expect(h.stage.callsOf('write_chunk')).toEqual([])
        expect(h.stage.callsOf('abort_chunked')).toHaveLength(1)
        expect(leftoverTemps()).toEqual([])
        expect(stageSlotStats().entries).toBe(0)
    })
})
