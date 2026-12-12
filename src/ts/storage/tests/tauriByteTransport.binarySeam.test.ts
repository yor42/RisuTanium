/**
 * The route seam of the production binary write path (#1709, S2b): a hide or a latch injected at every await point of a
 * framed writer, for every short sequence of writes. The stage fake runs in step mode (every ack and every disk answer
 * is held until the driver releases it), and the sizes are scaled through `resetStageWriterForTests` and the writer's
 * `chunkBytes` (frame 4 KiB, chunk 8 KiB, minimum 1 KiB). Every case installs the fake's wire-order check.
 *
 * Classes: B-15 and B-15m are new-rule guards (table-driven, deterministic): their evidence is the mutant each kills.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { binaryStageState, listenForAcks, resetStageWriterForTests, stageSlotStats } from 'src/ts/android/stageWriter'
import { createVisibilityStub, patterned } from 'src/ts/storage/tests/androidStageFake'

const h = await vi.hoisted(async () => {
    const fs = (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true })
    const chunk = (await import('src/ts/storage/tests/tauriChunkFake')).createChunkedInvoke(fs)
    const stage = (await import('src/ts/storage/tests/androidStageFake')).createAndroidStageFake({ fs, chunk })
    return { fs, chunk, stage }
})

vi.mock('@tauri-apps/plugin-os', () => ({ type: () => 'android' }))
vi.mock('@tauri-apps/api/core', () => ({
    invoke: (command: string, args?: unknown) => h.stage.invoke(command, args),
}))

import { createChunkedWriter } from 'src/ts/storage/tauriByteTransport'

const KEY = 'blocks/gen/c/6162'
const FRAME = 4096
const CHUNK = 8192
const MIN = 1024
const visibility = createVisibilityStub()

type EventKind = 'hide' | 'latch'

interface ChunkSpan {
    start: number
    end: number
}

interface CaseResult {
    points: number
    event: { kind: EventKind, index: number, framesBefore: number } | null
    chunks: ChunkSpan[]
}

beforeEach(() => {
    visibility.install()
})

afterEach(() => {
    h.stage.uninstall()
    visibility.restore()
})

/** Lets every promise chain that can progress without a timer run to its next held point. */
async function flush(): Promise<void> {
    for (let i = 0; i < 120; i++) {
        await Promise.resolve()
    }
}

function decodedLength(data: unknown): number {
    return Buffer.from(String(data), 'base64').length
}

function chunkSpans(sizes: number[]): ChunkSpan[] {
    const spans: ChunkSpan[] = []
    let base = 0
    for (const size of sizes) {
        for (let start = 0; start < size; start += CHUNK) {
            spans.push({ start: base + start, end: base + Math.min(start + CHUNK, size) })
        }
        base += size
    }
    return spans
}

function resetCase(): void {
    h.fs.reset()
    h.chunk.reset()
    h.stage.reset()
    visibility.install()
    h.stage.install()
    resetStageWriterForTests({ probe: 'on', frameBytes: FRAME, binaryMinBytes: MIN })
    // The probe binds the ack listener on a real page; the shortcut `probe: 'on'` skips it.
    listenForAcks(h.stage.host)
    h.stage.holdAcks()
    h.stage.hold('stage_commit_chunk')
    h.stage.hold('write_chunk')
}

function hasHeld(): boolean {
    return h.stage.heldAcks().length > 0 || h.stage.held('stage_commit_chunk').length > 0 || h.stage.held('write_chunk').length > 0
}

/** Releases the oldest held ack, else the oldest held commit, else the oldest held write_chunk; false when none. */
function releaseOne(): boolean {
    if (h.stage.heldAcks().length > 0) {
        h.stage.releaseAck()
        return true
    }
    for (const command of ['stage_commit_chunk', 'write_chunk'] as const) {
        if (h.stage.held(command).length > 0) {
            h.stage.releaseNext(command)
            return true
        }
    }
    return false
}

/**
 * Runs `write(sizes[0])`, ..., `finish()` against the step-mode fake. `decide(index)` is asked at every await point
 * (before each call, right after each call starts, and before each release) and may inject one event.
 */
async function runCase(sizes: number[], decide: (index: number) => EventKind | null): Promise<CaseResult> {
    resetCase()
    const total = sizes.reduce((sum, size) => sum + size, 0)
    const data = patterned(total)
    const writer = createChunkedWriter(KEY, { durable: false, chunkBytes: CHUNK })
    let index = 0
    let event: CaseResult['event'] = null
    const point = (): void => {
        const kind = decide(index)
        if (kind !== null && event === null) {
            event = { kind, index, framesBefore: h.stage.frames().length }
            if (kind === 'hide') {
                visibility.hide()
            } else {
                h.stage.sendAck(0, -21)
            }
        }
        index++
    }
    let base = 0
    const calls: (() => Promise<void>)[] = sizes.map((size) => {
        const from = base
        base += size
        return () => writer.write(data.subarray(from, from + size))
    })
    calls.push(() => writer.finish())
    for (const call of calls) {
        point()
        let done = false
        let failed: { error: unknown } | null = null
        const running = call().then(() => { done = true }, (error: unknown) => { done = true; failed = { error } })
        point()
        let idle = 0
        while (!done) {
            await flush()
            if (done) {
                break
            }
            if (!hasHeld()) {
                if (++idle > 5) {
                    throw new Error(`the writer is stuck: ${h.stage.trace.slice(-8).join(' | ')}`)
                }
                continue
            }
            idle = 0
            point()
            releaseOne()
        }
        await running
        if (failed !== null) {
            throw (failed as { error: unknown }).error
        }
    }
    return { points: index, event, chunks: chunkSpans(sizes) }
}

function writeChunks(): { offset: number, length: number, last: boolean }[] {
    return h.stage.callsOf('write_chunk').map((call) => ({
        offset: call.args.offset as number,
        length: decodedLength(call.args.data),
        last: call.args.last === true,
    }))
}

function expectFile(sizes: number[]): void {
    const expected = patterned(sizes.reduce((sum, size) => sum + size, 0))
    const file = h.fs.files.get(KEY)
    expect(file).toBeDefined()
    expect(Buffer.from(file as Uint8Array).equals(Buffer.from(expected))).toBe(true)
    expect(Array.from(h.fs.files.keys()).filter((key) => /risu-write-[0-9a-f]{16}\.tmp$/.test(key))).toEqual([])
}

/** Chunks m and m+1 go one frame body per write_chunk; every other write_chunk carries its whole chunk. */
function expectGranularity(result: CaseResult, framedAtFirstHold: boolean): void {
    const sent = writeChunks()
    if (sent.length === 0) {
        return
    }
    const { chunks } = result
    const spanAt = (offset: number): number => chunks.findIndex((span) => offset >= span.start && offset < span.end)
    const m = framedAtFirstHold ? spanAt(sent[0].offset) : -1
    for (const call of sent) {
        const at = spanAt(call.offset)
        const span = chunks[at]
        if (framedAtFirstHold && (at === m || at === m + 1)) {
            expect((call.offset - span.start) % FRAME).toBe(0)
            expect(call.length).toBe(Math.min(FRAME, span.end - call.offset))
        } else {
            expect(call.offset).toBe(span.start)
            expect(call.length).toBe(span.end - span.start)
        }
    }
}

function expectCase(sizes: number[], result: CaseResult): void {
    expect(h.stage.violations).toEqual([])
    expectFile(sizes)
    expect(stageSlotStats()).toMatchObject({ entries: 0, bytes: 0, queued: 0 })
    const { event } = result
    if (event !== null) {
        expect(h.stage.frames().length).toBe(event.framesBefore)
        const state = binaryStageState()
        if (event.kind === 'hide') {
            expect(state).toEqual({ probe: 'on', latched: false })
        } else {
            expect(state.latched).toBe(true)
            expect(state.probe).toBe('off')
        }
    } else {
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
    }
    const framedAtFirstHold = sizes[0] >= MIN && (event === null || event.index > 0)
    expectGranularity(result, framedAtFirstHold)
}

/** The plan's {100 KiB, 1 MiB, 4 MiB + 1, 8 MiB + 1} scaled by 1/1024, keeping the one extra byte. */
const PIECES = [100, 1024, 4096 + 1, 8192 + 1]

function sequences(): number[][] {
    const out: number[][] = []
    const extend = (prefix: number[]): void => {
        if (prefix.length > 0) {
            out.push(prefix)
        }
        if (prefix.length < 3) {
            for (const size of PIECES) {
                extend([...prefix, size])
            }
        }
    }
    extend([])
    return out
}

describe('B-15 a hide or a latch at every await point of every short write sequence', () => {
    const all = sequences()
    const stats = { cases: 0, injected: 0, framedMoves: 0 }

    test('the table has 84 sequences', () => {
        expect(all).toHaveLength(84)
        expect(PIECES).toEqual([100, 1024, 4097, 8193])
    })

    test.each(all.map((sizes) => [sizes.join('+'), sizes] as const))('%s', async (_label, sizes) => {
        const base = await runCase(sizes, () => null)
        stats.cases++
        expectCase(sizes, base)
        expect(h.stage.callsOf('write_chunk').length === 0 || sizes[0] < MIN).toBe(true)
        for (const kind of ['hide', 'latch'] as const) {
            for (let k = 0; k < base.points; k++) {
                const result = await runCase(sizes, (index) => (index === k ? kind : null))
                stats.cases++
                if (result.event !== null) {
                    stats.injected++
                    if (h.stage.callsOf('write_chunk').length > 0 && sizes[0] >= MIN) {
                        stats.framedMoves++
                    }
                }
                expectCase(sizes, result)
            }
        }
    })

    test('the injected events reached the writer', () => {
        expect(stats.cases).toBeGreaterThan(84)
        expect(stats.injected).toBeGreaterThan(0)
        expect(stats.framedMoves).toBeGreaterThan(0)
        process.stdout.write(`B-15: ${stats.cases} cases, ${stats.injected} injected, ${stats.framedMoves} moved a framed writer\n`)
    })
})

describe('B-15m the pinned look-ahead case with its exact wire', () => {
    test('write(8 KiB + 1), write(8 KiB + 1), finish(), a hide once the last frame of the first chunk is posted with one ack still held', async () => {
        const sizes = [CHUNK + 1, CHUNK + 1]
        let hidden = false
        // The commits no longer wait for acks, so the step driver reaches this state with the second frame's ack held
        // after the first frame's ack was released.
        const result = await runCase(sizes, () => {
            if (!hidden && h.stage.frames().length === 2 && h.stage.heldAcks().length === 1) {
                hidden = true
                return 'hide'
            }
            return null
        })
        expect(result.event?.kind).toBe('hide')
        expect(h.stage.violations).toEqual([])
        expect(h.stage.callsOf('stage_commit_chunk').map((call) => call.args.offset)).toEqual([0, FRAME])
        expect(writeChunks()).toEqual([
            { offset: CHUNK, length: 1, last: false },
            { offset: CHUNK + 1, length: FRAME, last: false },
            { offset: CHUNK + 1 + FRAME, length: FRAME, last: false },
            { offset: 2 * CHUNK + 1, length: 1, last: true },
        ])
        expect(h.stage.trace.indexOf(`answer stage_commit_chunk@${FRAME}`)).toBeLessThan(h.stage.trace.indexOf(`invoke write_chunk@${CHUNK}`))
        expect(h.stage.frames()).toHaveLength(2)
        expectFile(sizes)
        expect(stageSlotStats()).toMatchObject({ entries: 0, bytes: 0, queued: 0 })
    })
})
