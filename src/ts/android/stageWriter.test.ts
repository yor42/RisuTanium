// @vitest-environment happy-dom

/**
 * The slot budget (`StageSlots`), the probe, the ack routing and the visible-time timers of `stageWriter.ts`, with
 * injected clock and timers and a fake host channel. A pass says nothing about the native listener or a real WebView.
 * Every test is a new-rule guard: the module is new, so none has a pre-fix base. The writer-level rows (frames,
 * commits, the switch) live in the transport tests.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
    acquireSlot,
    BINARY_MIN_BYTES,
    binaryCandidate,
    binaryStageState,
    binaryUsable,
    heldAckSeqsForMeasure,
    holdAcksForMeasure,
    isStageFault,
    latchBinary,
    nextStageSeq,
    postStageFrame,
    releaseAcksForMeasure,
    releaseSlot,
    resetStageWriterForTests,
    SLOT_ORPHAN_HOLD_MS,
    STAGE_ACK_TIMEOUT_MS,
    STAGE_PROBE_TIMEOUT_MS,
    stageError,
    stageSlotStats,
    startBinaryStageProbe,
    StageSlots,
    type SlotAnswer,
    type StageCaps,
    type StageSlot,
    type TimerHandle,
} from './stageWriter'
import { STAGE_FRAME_BYTES, STAGE_HEADER_BYTES } from './stageFrame'

interface FakeTimer {
    callback: () => void
    ms: number
    cleared: boolean
    fired: boolean
}

interface Harness {
    clock: { t: number }
    timers: FakeTimer[]
    options: { now: () => number, setTimer: (callback: () => void, ms: number) => TimerHandle, clearTimer: (handle: TimerHandle) => void }
    armed: () => FakeTimer[]
    fire: (timer: FakeTimer) => void
}

function harness(): Harness {
    const clock = { t: 0 }
    const timers: FakeTimer[] = []
    return {
        clock,
        timers,
        options: {
            now: () => clock.t,
            setTimer: (callback, ms) => {
                const timer: FakeTimer = { callback, ms, cleared: false, fired: false }
                timers.push(timer)
                return timer as unknown as TimerHandle
            },
            clearTimer: (handle) => {
                ;(handle as unknown as FakeTimer).cleared = true
            },
        },
        armed: () => timers.filter((timer) => !timer.cleared && !timer.fired),
        fire: (timer) => {
            timer.fired = true
            timer.callback()
        },
    }
}

const SMALL_CAPS: StageCaps = { frameMaxBytes: 8, maxPerId: 2, maxEntries: 2, maxTotalBytes: 16, maxAgeMs: 60_000, maxWaitMs: 10_000 }

function slotsWith(h: Harness, usable: { value: boolean }): StageSlots {
    return new StageSlots({ caps: SMALL_CAPS, ...h.options, usable: () => usable.value, orphanHoldMs: 100 })
}

function asSlot(answer: SlotAnswer): StageSlot {
    expect(answer).not.toBe('switch')
    return answer as StageSlot
}

describe('StageSlots', () => {
    test('a request that fits an empty queue is granted at once; a full budget queues in strict FIFO order', async () => {
        const h = harness()
        const slots = slotsWith(h, { value: true })
        const a = asSlot(await slots.acquire(8))
        const b = asSlot(await slots.acquire(8))
        expect([slots.entries, slots.bytes]).toEqual([2, 16])
        const order: string[] = []
        const big = slots.acquire(8).then((answer) => { order.push('big'); return answer })
        // A small request fits no better (entries are full) and never overtakes the head.
        const small = slots.acquire(1).then((answer) => { order.push('small'); return answer })
        await Promise.resolve()
        expect(slots.queued).toBe(2)
        slots.release(a)
        const bigSlot = asSlot(await big)
        expect(order).toEqual(['big'])
        slots.release(b)
        asSlot(await small)
        expect(order).toEqual(['big', 'small'])
        slots.release(bigSlot)
    })

    test('release is idempotent for one slot', async () => {
        const h = harness()
        const slots = slotsWith(h, { value: true })
        const a = asSlot(await slots.acquire(8))
        await slots.acquire(8)
        slots.release(a)
        slots.release(a)
        expect([slots.entries, slots.bytes]).toEqual([1, 8])
    })

    test('acquire on an unusable channel or with an aborted signal settles switch at once and queues nothing, even on a full budget', async () => {
        const h = harness()
        const usable = { value: true }
        const slots = slotsWith(h, usable)
        asSlot(await slots.acquire(8))
        asSlot(await slots.acquire(8))
        const controller = new AbortController()
        controller.abort()
        await expect(slots.acquire(8, controller.signal)).resolves.toBe('switch')
        expect(slots.queued).toBe(0)
        usable.value = false
        await expect(slots.acquire(8)).resolves.toBe('switch')
        expect(slots.queued).toBe(0)
    })

    test('a hide or a latch (switchAll) settles every queued request switch, empties the queue and clears the timer', async () => {
        const h = harness()
        const slots = slotsWith(h, { value: true })
        const a = asSlot(await slots.acquire(8))
        asSlot(await slots.acquire(8))
        slots.toOrphan(a)
        const first = slots.acquire(8)
        const second = slots.acquire(8)
        expect(slots.queued).toBe(2)
        expect(h.armed()).toHaveLength(1)
        slots.switchAll()
        await expect(first).resolves.toBe('switch')
        await expect(second).resolves.toBe('switch')
        expect(slots.queued).toBe(0)
        expect(h.armed()).toHaveLength(0)
    })

    test('a queued request whose signal aborts is removed at once and settles switch; the rest keep their place', async () => {
        const h = harness()
        const slots = slotsWith(h, { value: true })
        const a = asSlot(await slots.acquire(8))
        asSlot(await slots.acquire(8))
        const controller = new AbortController()
        const aborted = slots.acquire(8, controller.signal)
        const kept = slots.acquire(8)
        controller.abort()
        await expect(aborted).resolves.toBe('switch')
        expect(slots.queued).toBe(1)
        slots.release(a)
        asSlot(await kept)
    })

    test('B-9b: two orphans fill the budget, one request waits, and the timer alone grants it at the earliest expiry', async () => {
        const h = harness()
        const slots = slotsWith(h, { value: true })
        const first = asSlot(await slots.acquire(8))
        h.clock.t = 10
        const second = asSlot(await slots.acquire(8))
        slots.markPosted(first)
        h.clock.t = 20
        slots.markPosted(second)
        slots.toOrphan(first)
        slots.toOrphan(second)
        const waiting = slots.acquire(8)
        let granted: SlotAnswer | null = null
        void waiting.then((answer) => { granted = answer })
        expect(h.armed()).toHaveLength(1)
        // The first slot was stamped at clock 10 and expires at 110; the clock reads 20, so the one timer waits 90.
        expect(h.armed()[0].ms).toBe(90)
        h.clock.t = 109
        h.fire(h.armed()[0])
        await Promise.resolve()
        expect(granted).toBeNull()
        expect(h.armed()).toHaveLength(1)
        h.clock.t = 110
        h.fire(h.armed()[0])
        asSlot(await waiting)
        expect(granted).not.toBeNull()
        expect(h.armed()).toHaveLength(0)
        expect(slots.queued).toBe(0)
    })

    test('B-9b (R3-2): toOrphan runs expire and serveHead, so a writer that fails arms the one timer for a blocked head', async () => {
        const h = harness()
        const slots = slotsWith(h, { value: true })
        const blocker = asSlot(await slots.acquire(8))
        asSlot(await slots.acquire(8))
        slots.markPosted(blocker)
        const waiting = slots.acquire(8)
        // The blocker is a live slot: nothing can expire, so no timer yet.
        expect(h.armed()).toHaveLength(0)
        slots.toOrphan(blocker)
        expect(h.armed()).toHaveLength(1)
        h.clock.t = 100
        h.fire(h.armed()[0])
        asSlot(await waiting)
        expect(h.armed()).toHaveLength(0)
    })

    test('an expired slot is freed by the next acquire, with no timer needed', async () => {
        const h = harness()
        const slots = slotsWith(h, { value: true })
        const a = asSlot(await slots.acquire(8))
        asSlot(await slots.acquire(8))
        slots.markPosted(a)
        slots.toOrphan(a)
        h.clock.t = 100
        asSlot(await slots.acquire(8))
        expect(slots.entries).toBe(2)
    })

    test('a caps override that cannot hold one whole frame is refused', () => {
        const h = harness()
        expect(() => new StageSlots({ caps: { ...SMALL_CAPS, maxTotalBytes: 4 }, ...h.options, usable: () => true, orphanHoldMs: 1 })).toThrow(RangeError)
    })
})

interface ChannelFake {
    posted: ArrayBuffer[]
    listeners: Array<(event: { data: unknown }) => void>
    deliver(seq: number, status: number): void
    failNextPost: boolean
}

function installChannel(): ChannelFake {
    const fake: ChannelFake = {
        posted: [],
        listeners: [],
        failNextPost: false,
        deliver(seq, status) {
            const data = JSON.stringify({ bridge: 'chunkStage', method: 'put', seq, status, holdUs: 5 })
            for (const listener of fake.listeners) {
                listener({ data })
            }
        },
    }
    ;(window as unknown as { __risuTaniumHost?: unknown }).__risuTaniumHost = {
        postMessage(message: string | ArrayBuffer) {
            if (fake.failNextPost) {
                fake.failNextPost = false
                throw new Error('post refused')
            }
            if (typeof message !== 'string') {
                fake.posted.push(message)
            }
        },
        addEventListener(_type: 'message', listener: (event: { data: unknown }) => void) {
            fake.listeners.push(listener)
        },
    }
    return fake
}

function seqOf(frame: ArrayBuffer): number {
    return new DataView(frame).getUint32(28, true)
}

let hidden = false

function setHidden(value: boolean): void {
    hidden = value
    document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
    hidden = false
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') })
})

afterEach(() => {
    delete (window as unknown as { __risuTaniumHost?: unknown }).__risuTaniumHost
    delete (document as unknown as { visibilityState?: unknown }).visibilityState
    resetStageWriterForTests()
})

describe('the probe (B-11)', () => {
    test('the contract constants hold: the orphan hold is the age cap plus the ack timeout', () => {
        expect(SLOT_ORPHAN_HOLD_MS).toBe(60_000 + STAGE_ACK_TIMEOUT_MS)
        expect(isStageFault('the memory stage is unavailable')).toBe(true)
        expect(isStageFault('failed to write x: (os error 28)')).toBe(false)
        expect(stageError(-30).message).toBe('the write could not be handed to the app (status -30)')
    })

    test('a visible start posts one version-2 frame of the full size, with no slot, and (seq, -3) turns the channel on', async () => {
        const h = harness()
        resetStageWriterForTests(h.options)
        const fake = installChannel()
        startBinaryStageProbe()
        expect(binaryStageState()).toEqual({ probe: 'probing', latched: false })
        expect(fake.posted).toHaveLength(1)
        expect(fake.posted[0].byteLength).toBe(STAGE_HEADER_BYTES + STAGE_FRAME_BYTES)
        expect(new Uint8Array(fake.posted[0])[4]).toBe(2)
        expect(stageSlotStats().entries).toBe(0)
        // A second start while probing posts nothing.
        startBinaryStageProbe()
        expect(fake.posted).toHaveLength(1)
        fake.deliver(seqOf(fake.posted[0]), -3)
        await Promise.resolve()
        await Promise.resolve()
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(binaryUsable()).toBe(true)
        expect(BINARY_MIN_BYTES).toBe(256 * 1024)
        expect(binaryCandidate(256 * 1024)).toBe(true)
        expect(binaryCandidate(256 * 1024 - 1)).toBe(false)
    })

    test.each([
        ['another seq', (seq: number) => [seq + 1, -3]],
        ['status -2', (seq: number) => [seq, -2]],
        ['status -20', (seq: number) => [seq, -20]],
        ['status 0', (seq: number) => [seq, 0]],
    ])('%s does not turn the channel on', async (_name, answer) => {
        const h = harness()
        resetStageWriterForTests(h.options)
        const fake = installChannel()
        startBinaryStageProbe()
        const seq = seqOf(fake.posted[0])
        const [ackSeq, status] = answer(seq)
        fake.deliver(ackSeq, status)
        if (ackSeq !== seq) {
            // The right seq never came: the probe waits for its own answer and times out.
            expect(binaryStageState().probe).toBe('probing')
            h.clock.t = STAGE_PROBE_TIMEOUT_MS
            h.fire(h.armed()[0])
        }
        await Promise.resolve()
        await Promise.resolve()
        expect(binaryStageState().probe).toBe('off')
        expect(binaryUsable()).toBe(false)
    })

    test('no answer within visible time gives off', async () => {
        const h = harness()
        resetStageWriterForTests(h.options)
        installChannel()
        startBinaryStageProbe()
        h.clock.t = STAGE_PROBE_TIMEOUT_MS
        h.fire(h.armed()[0])
        await Promise.resolve()
        await Promise.resolve()
        expect(binaryStageState().probe).toBe('off')
    })

    test('a seq-0 ack latches and the late (seq, -3) answer cannot turn it back on', async () => {
        const h = harness()
        resetStageWriterForTests(h.options)
        const fake = installChannel()
        startBinaryStageProbe()
        fake.deliver(0, -21)
        expect(binaryStageState()).toEqual({ probe: 'off', latched: true })
        fake.deliver(seqOf(fake.posted[0]), -3)
        await Promise.resolve()
        await Promise.resolve()
        expect(binaryStageState()).toEqual({ probe: 'off', latched: true })
    })

    test('a hidden page stays unknown and posts nothing; a missing channel and a throwing post give off', () => {
        resetStageWriterForTests(harness().options)
        const fake = installChannel()
        hidden = true
        startBinaryStageProbe()
        expect(binaryStageState().probe).toBe('unknown')
        expect(fake.posted).toHaveLength(0)

        hidden = false
        resetStageWriterForTests(harness().options)
        delete (window as unknown as { __risuTaniumHost?: unknown }).__risuTaniumHost
        startBinaryStageProbe()
        expect(binaryStageState().probe).toBe('off')

        resetStageWriterForTests(harness().options)
        const throwing = installChannel()
        throwing.failNextPost = true
        startBinaryStageProbe()
        expect(binaryStageState().probe).toBe('off')
    })

    test('candidates need the probe on, a visible page and the size floor; usable needs the first two', () => {
        resetStageWriterForTests({ ...harness().options, probe: 'on', binaryMinBytes: 10 })
        expect([binaryCandidate(10), binaryCandidate(9), binaryUsable()]).toEqual([true, false, true])
        hidden = true
        expect([binaryCandidate(10), binaryUsable()]).toEqual([false, false])
        hidden = false
        latchBinary()
        expect([binaryCandidate(10), binaryUsable()]).toEqual([false, false])
    })
})

describe('ack waits (B-12, B-13)', () => {
    async function postOne(timeoutMs?: number): Promise<{ slot: StageSlot, seq: number, done: ReturnType<typeof postStageFrame>['done'] }> {
        const slot = asSlot(await acquireSlot(8))
        const seq = nextStageSeq()
        const wait = postStageFrame(slot, new ArrayBuffer(8), seq, timeoutMs)
        return { slot, seq, done: wait.done }
    }

    test('B-12: hidden time is not counted: the timer re-arms for the visible rest and the timeout comes after the full visible time', async () => {
        const h = harness()
        resetStageWriterForTests({ ...h.options, probe: 'on' })
        installChannel()
        const { done } = await postOne(1000)
        let result: unknown = null
        void done.then((value) => { result = value })
        h.clock.t = 400
        setHidden(true)
        h.clock.t = 5400
        setHidden(false)
        h.clock.t = 5500
        h.fire(h.armed()[0])
        await Promise.resolve()
        expect(result).toBeNull()
        // 400 visible before the hide, 100 after the show: 500 of 1000 spent, so 500 more are armed.
        expect(h.armed()).toHaveLength(1)
        expect(h.armed()[0].ms).toBe(500)
        h.clock.t = 6000
        h.fire(h.armed()[0])
        await Promise.resolve()
        await Promise.resolve()
        expect(result).toEqual({ kind: 'timeout' })
    })

    test('B-12: the ack and the probe timeouts count visible time only (ack 10 s, probe 5 s)', () => {
        expect([STAGE_ACK_TIMEOUT_MS, STAGE_PROBE_TIMEOUT_MS]).toEqual([10_000, 5_000])
    })

    test('an ack for the frame resolves its wait with the status and clears the timer', async () => {
        const h = harness()
        resetStageWriterForTests({ ...h.options, probe: 'on' })
        const fake = installChannel()
        const { seq, done } = await postOne()
        fake.deliver(seq + 99, 0)
        fake.deliver(seq, -9)
        await expect(done).resolves.toEqual({ kind: 'ack', status: -9, holdUs: 5 })
        expect(h.armed()).toHaveLength(0)
    })

    test('a post that throws leaves the stamped slot and no waiter, and rethrows', async () => {
        const h = harness()
        resetStageWriterForTests({ ...h.options, probe: 'on' })
        const fake = installChannel()
        const slot = asSlot(await acquireSlot(8))
        fake.failNextPost = true
        h.clock.t = 7
        expect(() => postStageFrame(slot, new ArrayBuffer(8), nextStageSeq())).toThrow('post refused')
        expect(slot.postedAt).toBe(7)
        expect(h.armed()).toHaveLength(0)
        releaseSlot(slot)
    })

    test('B-13: a seq-0 -21 ack latches at once and fails no pending frame; each frame ends by its own ack or its own timeout', async () => {
        const h = harness()
        resetStageWriterForTests({ ...h.options, probe: 'on' })
        const fake = installChannel()
        const w1 = await postOne()
        const w2 = await postOne()
        const w3 = await postOne()
        const results: Record<string, unknown> = {}
        for (const [name, writer] of [['w1', w1], ['w2', w2], ['w3', w3]] as const) {
            void writer.done.then((value) => { results[name] = value })
        }
        fake.deliver(0, -21)
        await Promise.resolve()
        expect(binaryStageState()).toEqual({ probe: 'off', latched: true })
        expect(binaryUsable()).toBe(false)
        expect(results).toEqual({})
        fake.deliver(w1.seq, 0)
        fake.deliver(w2.seq, 0)
        await Promise.resolve()
        await Promise.resolve()
        expect(results).toEqual({ w1: { kind: 'ack', status: 0, holdUs: 5 }, w2: { kind: 'ack', status: 0, holdUs: 5 } })
        // Only the frame that never acks times out, and it is the last wait still armed.
        expect(h.armed()).toHaveLength(1)
        h.clock.t = STAGE_ACK_TIMEOUT_MS
        h.fire(h.armed()[0])
        await Promise.resolve()
        await Promise.resolve()
        expect(results.w3).toEqual({ kind: 'timeout' })
        // The latch cleared the queue but kept the three posted slots: they are freed only by commit, drop or expiry.
        expect(stageSlotStats().entries).toBe(3)
    })

    // F-9, MF21: the measurement hold queues own-seq acks in arrival order and a seq-0 ack still latches.
    test('F-9: with MEASURE on, the hold queues own-seq acks until the release delivers them in order; a seq-0 ack still latches', async () => {
        const h = harness()
        resetStageWriterForTests({ ...h.options, probe: 'on' })
        const fake = installChannel()
        const first = await postOne()
        const second = await postOne()
        const results: unknown[] = []
        void first.done.then((value) => { results.push(['first', value]) })
        void second.done.then((value) => { results.push(['second', value]) })
        holdAcksForMeasure(true)
        fake.deliver(second.seq, 0)
        fake.deliver(first.seq, 0)
        fake.deliver(0, -21)
        await Promise.resolve()
        await Promise.resolve()
        expect(results).toEqual([])
        expect(heldAckSeqsForMeasure()).toEqual([second.seq, first.seq])
        expect(binaryStageState()).toEqual({ probe: 'off', latched: true })
        expect(releaseAcksForMeasure()).toEqual([second.seq, first.seq])
        await Promise.resolve()
        await Promise.resolve()
        expect(results).toEqual([
            ['second', { kind: 'ack', status: 0, holdUs: 5 }],
            ['first', { kind: 'ack', status: 0, holdUs: 5 }],
        ])
        expect(heldAckSeqsForMeasure()).toEqual([])
    })

    test('F-9: with MEASURE off (a release build), routeAck ignores the hold flag', async () => {
        vi.resetModules()
        vi.doMock('../process/memory/measureFlag', () => ({ MEASURE: false }))
        try {
            const release = await import('./stageWriter')
            const h = harness()
            release.resetStageWriterForTests({ ...h.options, probe: 'on' })
            const fake = installChannel()
            release.holdAcksForMeasure(true)
            const slot = asSlot(await release.acquireSlot(8))
            const seq = release.nextStageSeq()
            const wait = release.postStageFrame(slot, new ArrayBuffer(8), seq)
            fake.deliver(seq, 0)
            await expect(wait.done).resolves.toEqual({ kind: 'ack', status: 0, holdUs: 5 })
            expect(release.heldAckSeqsForMeasure()).toEqual([])
        } finally {
            vi.doUnmock('../process/memory/measureFlag')
            vi.resetModules()
        }
    })

    test('the page-global seq counter never resets between posts', () => {
        resetStageWriterForTests(harness().options)
        const first = nextStageSeq()
        expect(nextStageSeq()).toBe(first + 1)
    })
})

describe('a page document without listener methods', () => {
    test('a document that carries only its visibility still opens the writer state, and a reset does not throw', () => {
        resetStageWriterForTests()
        vi.stubGlobal('document', { visibilityState: 'visible' })
        try {
            expect(() => binaryCandidate(10)).not.toThrow()
            expect(binaryStageState().latched).toBe(false)
            expect(() => resetStageWriterForTests()).not.toThrow()
        } finally {
            vi.unstubAllGlobals()
        }
    })
})