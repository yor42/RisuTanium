/**
 * The staged asset batch of the Android page (#1709, S3), through `androidStageFake` over the chunk and fs fakes: the
 * routes (C-3), the stage and commit outcomes with the fallback and the latch rules (C-4), the shared budget (C-6) and
 * the constants that make a batch one frame (C-8). These rows prove the page's wire and ordering, not the native bridge or
 * the Rust commit (`asset_batch.rs` tests). Every test installs the fake's wire-order check in `afterEach`.
 *
 * Class: every row is a new-rule guard except where the row says it also passes before the staged route (C-3's floor,
 * unknown, off, hidden, latched and latch-on-a-full-budget cases, C-8 and C-9: compatibility guards). C-3's queued-hide and
 * same-turn grant-and-hide cases fail before the staged route and are new-rule guards. The evidence of a guard is the
 * mutant it kills.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import contract from 'src/ts/android/stageContract.json'
import { STAGE_MAX_BODY_BYTES } from 'src/ts/android/stageFrame'
import {
    acquireSlot,
    binaryStageState,
    latchBinary,
    releaseSlot,
    resetStageWriterForTests,
    setStageObserver,
    SLOT_ORPHAN_HOLD_MS,
    STAGE_ACK_TIMEOUT_MS,
    stageSlotStats,
    type StageCaps,
    type StageObserver,
    type StageSlot,
} from 'src/ts/android/stageWriter'
import { B64_BATCH_BODY_MAX_BYTES, encodePutFrames, writeAssetBatchB64, type AssetPutEntry } from 'src/ts/storage/tauriAssetBatch'
import { createManualClock, createVisibilityStub, patterned, settle } from 'src/ts/storage/tests/androidStageFake'

const h = await vi.hoisted(async () => {
    const fs = (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true })
    const chunk = (await import('src/ts/storage/tests/tauriChunkFake')).createChunkedInvoke(fs)
    const stage = (await import('src/ts/storage/tests/androidStageFake')).createAndroidStageFake({ fs, chunk })
    return { fs, chunk, stage, throwOnEncode: false }
})

vi.mock('@tauri-apps/plugin-os', () => ({ type: () => 'android' }))
vi.mock('@tauri-apps/api/core', () => ({
    invoke: (command: string, args?: unknown) => h.stage.invoke(command, args),
}))
vi.mock('src/ts/android/stageFrame', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/android/stageFrame')>()
    return {
        ...original,
        encodeStageFrame: (...args: Parameters<typeof original.encodeStageFrame>) => {
            if (h.throwOnEncode) {
                h.throwOnEncode = false
                throw new RangeError('Array buffer allocation failed')
            }
            return original.encodeStageFrame(...args)
        },
    }
})

const MIB = 1024 * 1024
const BATCH_ENTRY_BYTES = 8 * MIB - 256 * 1024
/** The production floor, written out so the rows fail if the constant drifts. */
const FLOOR = 256 * 1024
const visibility = createVisibilityStub()
let clock = createManualClock()

function entriesOf(count: number, size: number, tag = 'e'): AssetPutEntry[] {
    return Array.from({ length: count }, (_, i) => ({ key: `assets/${tag}-${i}`, data: patterned(size) }))
}

/** One entry whose encoded batch body (`encodePutFrames`) is exactly `body` bytes: 8 header bytes and the key come out of the data. */
function entriesOfBodyBytes(body: number): AssetPutEntry[] {
    const key = 'assets/f'
    const overhead = encodePutFrames([{ key, data: new Uint8Array(0) }]).length
    return [{ key, data: patterned(body - overhead) }]
}

/** The 3 MiB batch most cases use: three entries of 1 MiB. */
function batchEntries(): AssetPutEntry[] {
    return entriesOf(3, MIB)
}

function base64Of(entries: readonly AssetPutEntry[]): string {
    return Buffer.from(encodePutFrames(entries)).toString('base64')
}

/** Starts the stage writer with the probe `on` and the manual clock; test caps must hold the largest batch body used. */
function useStage(options: { caps?: Partial<StageCaps>, probe?: 'on' | 'off' | 'unknown', batchBytes?: number } = {}): void {
    const caps = { ...contract.caps, ...options.caps }
    expect(caps.maxTotalBytes, 'the test caps must hold a whole batch body').toBeGreaterThanOrEqual(options.batchBytes ?? encodePutFrames(batchEntries()).length)
    resetStageWriterForTests({
        probe: options.probe ?? 'on',
        now: clock.now,
        setTimer: clock.setTimer,
        clearTimer: clock.clearTimer,
        caps: options.caps,
    })
}

function budget(): { entries: number, bytes: number } {
    const { entries, bytes } = stageSlotStats()
    return { entries, bytes }
}

function base64Bodies(): string[] {
    return h.stage.callsOf('put_assets_batch_b64').map((call) => call.args.body as string)
}

async function slotOf(bytes: number): Promise<StageSlot> {
    const answer = await acquireSlot(bytes)
    if (answer === 'switch') {
        throw new Error('the test slot was refused')
    }
    return answer
}

/** Runs `call`, which starts a batch write, until its stage frame is posted and its ack has been delivered. */
async function untilCommitted(): Promise<void> {
    for (let round = 0; round < 50 && h.stage.callsOf('stage_commit_assets_batch').length === 0; round++) {
        await settle()
    }
}

beforeEach(() => {
    h.fs.reset()
    h.chunk.reset()
    h.stage.reset()
    h.throwOnEncode = false
    visibility.install()
    h.stage.install()
    clock = createManualClock()
    resetStageWriterForTests({ probe: 'on' })
})

afterEach(() => {
    setStageObserver(null)
    h.stage.assertWireOrder()
    h.stage.uninstall()
    visibility.restore()
})

describe('C-8 a batch is one frame', () => {
    test('the batch body cap, the stage body cap and the contract frame cap are the same number', () => {
        expect(B64_BATCH_BODY_MAX_BYTES).toBe(STAGE_MAX_BODY_BYTES)
        expect(B64_BATCH_BODY_MAX_BYTES).toBe(contract.caps.frameMaxBytes)
    })
})

describe('C-3 the route of a batch', () => {
    async function expectBase64Only(entries: AssetPutEntry[]): Promise<void> {
        const results = await writeAssetBatchB64(entries, BATCH_ENTRY_BYTES)
        expect(results).toHaveLength(entries.length)
        expect(h.stage.frames()).toHaveLength(0)
        expect(h.stage.callsOf('stage_commit_assets_batch')).toHaveLength(0)
        expect(base64Bodies()).toEqual([base64Of(entries)])
    }

    test('a batch body one byte below the 256 KiB floor goes base64 with the probe on', async () => {
        useStage()
        await expectBase64Only(entriesOfBodyBytes(FLOOR - 1))
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test('a batch of 2 x 256 KiB is staged as one frame and committed, with no base64', async () => {
        useStage()
        const entries = entriesOf(2, 256 * 1024)
        const results = await writeAssetBatchB64(entries, BATCH_ENTRY_BYTES)
        expect(results).toEqual([{ k: 'ok' }, { k: 'ok' }])
        const frames = h.stage.frames()
        expect(frames).toHaveLength(1)
        expect(frames[0].length).toBe(encodePutFrames(entries).length)
        expect(h.stage.callsOf('stage_commit_assets_batch')).toHaveLength(1)
        expect(base64Bodies()).toEqual([])
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test('a batch whose encoded body is exactly 256 KiB is staged although its entry bytes are below 256 KiB', async () => {
        useStage()
        const entries = entriesOfBodyBytes(FLOOR)
        expect(encodePutFrames(entries).length).toBe(FLOOR)
        expect(entries[0].data.length).toBeLessThan(FLOOR)
        const results = await writeAssetBatchB64(entries, BATCH_ENTRY_BYTES)
        expect(results).toEqual([{ k: 'ok' }])
        expect(h.stage.frames().map((frame) => frame.length)).toEqual([FLOOR])
        expect(h.stage.callsOf('stage_commit_assets_batch')).toHaveLength(1)
        expect(base64Bodies()).toEqual([])
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test('an unknown probe goes base64 and the batch does not start the probe', async () => {
        useStage({ probe: 'unknown' })
        await expectBase64Only(batchEntries())
        expect(h.stage.posted).toHaveLength(0)
        expect(binaryStageState()).toEqual({ probe: 'unknown', latched: false })
    })

    test('an off probe goes base64', async () => {
        useStage({ probe: 'off' })
        await expectBase64Only(batchEntries())
        expect(binaryStageState()).toEqual({ probe: 'off', latched: false })
    })

    test('a hidden page goes base64, and the batch latches nothing', async () => {
        useStage()
        visibility.hide()
        await expectBase64Only(batchEntries())
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test('a latched page goes base64', async () => {
        useStage()
        latchBinary()
        await expectBase64Only(batchEntries())
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test('a hide while the batch is queued for a slot sends base64 and holds no slot', async () => {
        useStage({ caps: { maxEntries: 1, maxTotalBytes: 8 * MIB } })
        const held = await slotOf(16)
        const entries = batchEntries()
        const running = writeAssetBatchB64(entries, BATCH_ENTRY_BYTES)
        await settle()
        expect(stageSlotStats().queued).toBe(1)
        visibility.hide()
        await running
        expect(h.stage.frames()).toHaveLength(0)
        expect(base64Bodies()).toEqual([base64Of(entries)])
        releaseSlot(held)
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
        expect(stageSlotStats().queued).toBe(0)
    })

    test('a grant and a hide in the same turn: the post-time check frees the slot and sends base64', async () => {
        useStage({ caps: { maxEntries: 1, maxTotalBytes: 8 * MIB } })
        const held = await slotOf(16)
        const entries = batchEntries()
        const running = writeAssetBatchB64(entries, BATCH_ENTRY_BYTES)
        await settle()
        expect(stageSlotStats().queued).toBe(1)
        // The release grants the queued batch at once; the hide lands before the batch resumes.
        releaseSlot(held)
        visibility.hide()
        await running
        expect(h.stage.frames()).toHaveLength(0)
        expect(base64Bodies()).toEqual([base64Of(entries)])
        expect(binaryStageState().latched).toBe(false)
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test('a call after a latch on a full budget does not queue and sends base64', async () => {
        useStage({ caps: { maxEntries: 1, maxTotalBytes: 8 * MIB } })
        const held = await slotOf(16)
        latchBinary()
        const entries = batchEntries()
        await writeAssetBatchB64(entries, BATCH_ENTRY_BYTES)
        expect(stageSlotStats().queued).toBe(0)
        expect(h.stage.frames()).toHaveLength(0)
        expect(base64Bodies()).toEqual([base64Of(entries)])
        releaseSlot(held)
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })
})

describe('C-4 the stage and commit outcomes of a batch', () => {
    test('(a) ack 0 and a resolved commit: one frame, one commit with the id and length, no base64', async () => {
        useStage()
        const entries = batchEntries()
        const results = await writeAssetBatchB64(entries, BATCH_ENTRY_BYTES)
        expect(results).toEqual([{ k: 'ok' }, { k: 'ok' }, { k: 'ok' }])
        const frames = h.stage.frames()
        expect(frames).toHaveLength(1)
        expect(frames[0].offset).toBe(0)
        expect(frames[0].length).toBe(encodePutFrames(entries).length)
        const commits = h.stage.callsOf('stage_commit_assets_batch')
        expect(commits.map((call) => call.args)).toEqual([{ id: frames[0].id, length: frames[0].length }])
        expect(base64Bodies()).toEqual([])
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test('(b) a refused own-seq ack latches, frees the slot at once and resends the same frames as base64', async () => {
        useStage()
        h.stage.frameFault(() => ({ ack: -9 }))
        let atResend: { entries: number, bytes: number } | null = null
        h.stage.failInvoke(({ command }) => {
            if (command === 'put_assets_batch_b64') {
                atResend = budget()
            }
            return undefined
        })
        const entries = batchEntries()
        const results = await writeAssetBatchB64(entries, BATCH_ENTRY_BYTES)
        expect(results).toHaveLength(3)
        expect(atResend).toEqual({ entries: 0, bytes: 0 })
        // The resend carries the frames, not the stage frame with its header.
        expect(base64Bodies()).toEqual([base64Of(entries)])
        expect(h.stage.callsOf('stage_commit_assets_batch')).toHaveLength(0)
        expect(binaryStageState()).toEqual({ probe: 'off', latched: true })
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test('(c) an ack that never comes times out, latches, resends and holds the slot until the orphan expiry', async () => {
        useStage()
        h.stage.frameFault(() => 'silent')
        const entries = batchEntries()
        const running = writeAssetBatchB64(entries, BATCH_ENTRY_BYTES)
        await settle()
        expect(h.stage.frames()).toHaveLength(1)
        // The commit is not sent while the ack is withheld.
        expect(h.stage.callsOf('stage_commit_assets_batch')).toHaveLength(0)
        clock.advance(STAGE_ACK_TIMEOUT_MS)
        await running
        expect(base64Bodies()).toEqual([base64Of(entries)])
        expect(h.stage.callsOf('stage_commit_assets_batch')).toHaveLength(0)
        expect(binaryStageState()).toEqual({ probe: 'off', latched: true })
        // A latched page answers `'switch'` at once, and each answer first frees the slots whose expiry has passed.
        clock.advance(SLOT_ORPHAN_HOLD_MS - STAGE_ACK_TIMEOUT_MS - 1)
        await acquireSlot(16)
        expect(budget().entries).toBe(1)
        clock.advance(1)
        await acquireSlot(16)
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test('(d) a refused post latches, orphans the slot and resends as base64', async () => {
        useStage()
        h.stage.postFault(() => new Error('the channel refused the frame'))
        const entries = batchEntries()
        const results = await writeAssetBatchB64(entries, BATCH_ENTRY_BYTES)
        expect(results).toHaveLength(3)
        expect(base64Bodies()).toEqual([base64Of(entries)])
        expect(binaryStageState()).toEqual({ probe: 'off', latched: true })
        expect(budget().entries).toBe(1)
        clock.advance(SLOT_ORPHAN_HOLD_MS)
        await acquireSlot(16)
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test('(e) an unidentified refusal latches at once and the batch still commits on its own ack 0', async () => {
        useStage()
        h.stage.holdAcks()
        const entries = batchEntries()
        const running = writeAssetBatchB64(entries, BATCH_ENTRY_BYTES)
        await settle()
        expect(h.stage.heldAcks()).toHaveLength(1)
        h.stage.sendAck(0, -21)
        expect(binaryStageState()).toEqual({ probe: 'off', latched: true })
        h.stage.releaseAcks()
        const results = await running
        expect(results).toHaveLength(3)
        expect(h.stage.callsOf('stage_commit_assets_batch')).toHaveLength(1)
        expect(base64Bodies()).toEqual([])
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test.each(contract.faults.map((text) => [text]))('(f) a commit rejected with the stage fault "%s" latches and resends the same frames as base64', async (fault) => {
        useStage()
        h.stage.failInvokeText(({ command }) => (command === 'stage_commit_assets_batch' ? fault : undefined))
        const entries = batchEntries()
        const results = await writeAssetBatchB64(entries, BATCH_ENTRY_BYTES)
        expect(results).toHaveLength(3)
        expect(h.stage.callsOf('stage_commit_assets_batch')).toHaveLength(1)
        expect(base64Bodies()).toEqual([base64Of(entries)])
        expect(binaryStageState()).toEqual({ probe: 'off', latched: true })
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test.each([
        ['the write task failed: x'],
        ['malformed: a frame ends inside its data'],
        ['the batch is larger than a batch may be'],
    ])('(g) a commit rejected with "%s" is rethrown as it came: no resend and no latch', async (text) => {
        useStage()
        h.stage.failInvokeText(({ command }) => (command === 'stage_commit_assets_batch' ? text : undefined))
        await expect(writeAssetBatchB64(batchEntries(), BATCH_ENTRY_BYTES)).rejects.toBe(text)
        expect(base64Bodies()).toEqual([])
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test('(g) an Error rejection is rethrown with its own message, with no resend and no latch', async () => {
        useStage()
        h.stage.hold('stage_commit_assets_batch')
        const running = writeAssetBatchB64(batchEntries(), BATCH_ENTRY_BYTES)
        const outcome = expect(running).rejects.toThrow('the bridge dropped the call')
        await untilCommitted()
        h.stage.rejectNext('stage_commit_assets_batch', 'the bridge dropped the call')
        await outcome
        expect(base64Bodies()).toEqual([])
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test('(h) an allocation failure while encoding the stage frame frees the slot at once and resends as base64 with no latch', async () => {
        useStage()
        let atResend: { entries: number, bytes: number } | null = null
        h.stage.failInvoke(({ command }) => {
            if (command === 'put_assets_batch_b64') {
                atResend = budget()
            }
            return undefined
        })
        const entries = batchEntries()
        h.throwOnEncode = true
        const results = await writeAssetBatchB64(entries, BATCH_ENTRY_BYTES)
        expect(h.throwOnEncode).toBe(false)
        expect(results).toHaveLength(3)
        expect(h.stage.frames()).toHaveLength(0)
        expect(atResend).toEqual({ entries: 0, bytes: 0 })
        expect(base64Bodies()).toEqual([base64Of(entries)])
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test.each(['afterFramePost', 'onFrameAcked', 'beforeCommit'] as const)('(j) a throw from the %s hook rethrows that error, sends nothing more and orphans the slot', async (hook) => {
        useStage()
        const thrown = new Error('hook')
        const observer: StageObserver = { [hook]: () => { throw thrown } }
        setStageObserver(observer)
        if (hook === 'afterFramePost') {
            h.stage.holdAcks(true)
        }
        await expect(writeAssetBatchB64(batchEntries(), BATCH_ENTRY_BYTES)).rejects.toBe(thrown)
        if (hook === 'afterFramePost') {
            // The ack is still outstanding: the throw cancels its waiter, so its timeout timer is not left armed.
            expect(clock.armed()).toBe(0)
        }
        setStageObserver(null)
        await settle()
        expect(h.stage.callsOf('stage_commit_assets_batch')).toHaveLength(0)
        expect(base64Bodies()).toEqual([])
        expect(binaryStageState().latched).toBe(false)
        expect(budget().entries).toBe(1)
        // Past the orphan hold the slot is gone: the new slot is the only one held.
        clock.advance(SLOT_ORPHAN_HOLD_MS + 1)
        const slot = await slotOf(16)
        expect(budget()).toEqual({ entries: 1, bytes: 16 })
        releaseSlot(slot)
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })
})

describe('C-6 the batch slot is in the shared budget', () => {
    test.each([['resolved'], ['rejected']] as const)('a request queued behind a batch slot is granted when the commit settles %s', async (settledAs) => {
        useStage({ caps: { maxEntries: 1, maxTotalBytes: 8 * MIB } })
        h.stage.hold('stage_commit_assets_batch')
        const running = writeAssetBatchB64(batchEntries(), BATCH_ENTRY_BYTES)
        const outcome = running.then(() => 'resolved', () => 'rejected')
        await untilCommitted()
        const grant = acquireSlot(16)
        let granted = false
        void grant.then(() => { granted = true })
        await settle()
        expect(stageSlotStats().queued).toBe(1)
        expect(granted).toBe(false)
        if (settledAs === 'resolved') {
            h.stage.releaseNext('stage_commit_assets_batch')
        } else {
            h.stage.rejectNext('stage_commit_assets_batch', 'boom')
        }
        expect(await outcome).toBe(settledAs)
        await settle()
        expect(granted).toBe(true)
        const answer = await grant
        if (answer === 'switch') {
            throw new Error('the queued request was refused')
        }
        expect(budget()).toEqual({ entries: 1, bytes: 16 })
        releaseSlot(answer)
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })
})

describe('C-6b the entry cap with small frames (cap guard; also red on a 1 MiB floor, where these bodies go base64)', () => {
    test('maxEntries + 2 batches of about 600 KiB with their acks held fill the stage to exactly maxEntries and queue the rest; no frame is refused', async () => {
        useStage()
        const cap = contract.caps.maxEntries
        h.stage.holdAcks()
        const batches = Array.from({ length: cap + 2 }, (_, i) => entriesOf(2, 300 * 1024, `t8a${i}-`))
        const running = batches.map((entries) => writeAssetBatchB64(entries, BATCH_ENTRY_BYTES))
        await settle()
        // A frame the stage refuses (-9 past the entry cap) is the first thing an over-admitting budget shows.
        expect(h.stage.frames().map((frame) => frame.status).filter((status) => status !== 0)).toEqual([])
        expect(h.stage.staged().entries).toBe(cap)
        expect(stageSlotStats()).toMatchObject({ entries: cap, queued: 2 })
        expect(h.stage.frames()).toHaveLength(cap)
        h.stage.holdAcks(false)
        for (let round = 0; round < 50 && h.stage.heldAcks().length > 0; round++) {
            h.stage.releaseAcks()
            await settle()
        }
        const results = await Promise.all(running)
        for (const result of results) {
            expect(result).toEqual([{ k: 'ok' }, { k: 'ok' }])
        }
        expect(h.stage.frames()).toHaveLength(cap + 2)
        expect(h.stage.frames().every((frame) => frame.status === 0)).toBe(true)
        expect(base64Bodies()).toEqual([])
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
        expect(h.stage.staged()).toEqual({ entries: 0, bytes: 0 })
    })
})

describe('C-9 a page that stubs document with a visibility state only', () => {
    test('an Android batch with no host sends base64 and does not throw', async () => {
        h.stage.uninstall()
        vi.stubGlobal('document', { visibilityState: 'visible' })
        try {
            resetStageWriterForTests()
            const entries = batchEntries()
            await expect(writeAssetBatchB64(entries, BATCH_ENTRY_BYTES)).resolves.toHaveLength(3)
            expect(base64Bodies()).toEqual([base64Of(entries)])
        } finally {
            vi.unstubAllGlobals()
            resetStageWriterForTests({ probe: 'on' })
        }
    })
})
