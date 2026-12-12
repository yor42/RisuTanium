/**
 * The staged store2 unit batch of the Android page (#1709, S5), through `androidStageFake` over the chunk and fs fakes: the
 * routes (S5-4), the stage and commit outcomes with the fallback and the latch rules (S5-5), the written-twice guard
 * (S5-6), the shared budget (S5-7) and the measurement counters (S5-8). These rows prove the page's wire and ordering, not
 * the native bridge or the Rust commit (`store2_put_batch.rs` tests). Every test installs the fake's wire-order check in
 * `afterEach`.
 *
 * Class: every row is a new-rule guard except where the row says it also passes before the staged route (the unknown,
 * off, hidden, desktop and stubbed-document routes: compatibility guards). The evidence of a guard is the mutant it kills.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import contract from 'src/ts/android/stageContract.json'
import {
    acquireSlot,
    binaryStageState,
    latchBinary,
    releaseSlot,
    resetStageWriterForTests,
    SLOT_ORPHAN_HOLD_MS,
    STAGE_ACK_TIMEOUT_MS,
    stageSlotStats,
    type StageCaps,
    type StageSlot,
} from 'src/ts/android/stageWriter'
import type { UnitBatchEntry } from 'src/ts/storage/store/contract'
import { encodeStore2PutFrames, takeStore2PutBatchStats, writeStore2UnitBatch } from 'src/ts/storage/tauriStore2Batch'
import { createManualClock, createVisibilityStub, patterned, settle } from 'src/ts/storage/tests/androidStageFake'

const h = await vi.hoisted(async () => {
    const fs = (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true })
    const chunk = (await import('src/ts/storage/tests/tauriChunkFake')).createChunkedInvoke(fs)
    const stage = (await import('src/ts/storage/tests/androidStageFake')).createAndroidStageFake({ fs, chunk })
    return { fs, chunk, stage, os: 'android', throwOnEncode: false }
})

vi.mock('@tauri-apps/plugin-os', () => ({ type: () => h.os }))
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
const KIB = 1024
const COMMAND = 'stage_commit_store2_units'
const visibility = createVisibilityStub()
const accept = (): void => undefined
let clock = createManualClock()

function unitsOf(count: number, size: number, tag = 'u'): UnitBatchEntry[] {
    return Array.from({ length: count }, (_, i) => ({ key: `store2/s5/${tag}${i}`, bytes: patterned(size + i) }))
}

/** The 3-unit batch most cases use. */
function batchUnits(): UnitBatchEntry[] {
    return unitsOf(3, 64 * KIB)
}

function base64Of(units: readonly UnitBatchEntry[]): string {
    return Buffer.from(encodeStore2PutFrames(units)).toString('base64')
}

function okOf(units: readonly UnitBatchEntry[]): unknown[] {
    return units.map(() => ({ k: 'ok', flushed: true }))
}

/** Starts the stage writer with the probe `on` and the manual clock. */
function useStage(options: { caps?: Partial<StageCaps>, probe?: 'on' | 'off' | 'unknown' } = {}): void {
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
    return h.stage.callsOf('put_store2_units_b64').map((call) => call.args.body as string)
}

function filesOf(units: readonly UnitBatchEntry[]): Map<string, Uint8Array | undefined> {
    return new Map(units.map((unit) => [unit.key, h.fs.files.get(unit.key)]))
}

async function slotOf(bytes: number): Promise<StageSlot> {
    const answer = await acquireSlot(bytes)
    if (answer === 'switch') {
        throw new Error('the test slot was refused')
    }
    return answer
}

async function untilCommitted(): Promise<void> {
    for (let round = 0; round < 50 && h.stage.callsOf(COMMAND).length === 0; round++) {
        await settle()
    }
}

beforeEach(() => {
    h.fs.reset()
    h.chunk.reset()
    h.stage.reset()
    h.throwOnEncode = false
    h.os = 'android'
    visibility.install()
    h.stage.install()
    clock = createManualClock()
    resetStageWriterForTests({ probe: 'on' })
    takeStore2PutBatchStats()
})

afterEach(() => {
    h.stage.assertWireOrder()
    h.stage.uninstall()
    visibility.restore()
})

describe('S5-4 the route of a store2 batch', () => {
    async function expectBase64Only(units: UnitBatchEntry[]): Promise<void> {
        const results = await writeStore2UnitBatch(units, accept)
        expect(results).toEqual(okOf(units))
        expect(h.stage.frames()).toHaveLength(0)
        expect(h.stage.callsOf(COMMAND)).toHaveLength(0)
        expect(base64Bodies()).toEqual([base64Of(units)])
    }

    test.each([
        ['one unit of one byte', unitsOf(1, 1)],
        ['a 1 KiB batch', unitsOf(2, 512)],
        ['a 3 x 64 KiB batch', batchUnits()],
    ])('%s on a probed visible Android page is staged: one frame, one commit, no base64', async (_name, units) => {
        useStage()
        const results = await writeStore2UnitBatch(units, accept)
        expect(results).toEqual(okOf(units))
        const frames = h.stage.frames()
        expect(frames).toHaveLength(1)
        expect(frames[0].length).toBe(encodeStore2PutFrames(units).length)
        expect(h.stage.callsOf(COMMAND).map((call) => call.args)).toEqual([{ id: frames[0].id, length: frames[0].length }])
        expect(h.stage.callsOf('put_store2_units_b64')).toHaveLength(0)
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
        expect(filesOf(units)).toEqual(new Map(units.map((unit) => [unit.key, unit.bytes])))
    })

    test('an unknown probe goes base64 and the batch does not start the probe', async () => {
        useStage({ probe: 'unknown' })
        await expectBase64Only(batchUnits())
        expect(h.stage.posted).toHaveLength(0)
        expect(binaryStageState()).toEqual({ probe: 'unknown', latched: false })
    })

    test('an off probe goes base64', async () => {
        useStage({ probe: 'off' })
        await expectBase64Only(batchUnits())
        expect(binaryStageState()).toEqual({ probe: 'off', latched: false })
    })

    test('a hidden page goes base64, and the batch latches nothing', async () => {
        useStage()
        visibility.hide()
        await expectBase64Only(batchUnits())
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test('a latched page goes base64', async () => {
        useStage()
        latchBinary()
        await expectBase64Only(batchUnits())
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test('a desktop page goes base64 whatever the probe says: no post, no latch', async () => {
        useStage()
        h.os = 'linux'
        await expectBase64Only(batchUnits())
        expect(h.stage.posted).toHaveLength(0)
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
    })

    test('a hide while the batch is queued for a slot sends base64 and holds no slot', async () => {
        useStage({ caps: { maxEntries: 1, maxTotalBytes: 8 * MIB } })
        const held = await slotOf(16)
        const units = batchUnits()
        const running = writeStore2UnitBatch(units, accept)
        await settle()
        expect(stageSlotStats().queued).toBe(1)
        visibility.hide()
        await running
        expect(h.stage.frames()).toHaveLength(0)
        expect(base64Bodies()).toEqual([base64Of(units)])
        releaseSlot(held)
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
        expect(stageSlotStats().queued).toBe(0)
    })

    test('a call after a latch on a full budget does not queue and sends base64', async () => {
        useStage({ caps: { maxEntries: 1, maxTotalBytes: 8 * MIB } })
        const held = await slotOf(16)
        latchBinary()
        const units = batchUnits()
        await writeStore2UnitBatch(units, accept)
        expect(stageSlotStats().queued).toBe(0)
        expect(h.stage.frames()).toHaveLength(0)
        expect(base64Bodies()).toEqual([base64Of(units)])
        releaseSlot(held)
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test('a page that stubs document with a visibility state only sends base64 and does not throw', async () => {
        h.stage.uninstall()
        vi.stubGlobal('document', { visibilityState: 'visible' })
        try {
            resetStageWriterForTests()
            const units = batchUnits()
            await expect(writeStore2UnitBatch(units, accept)).resolves.toHaveLength(3)
            expect(base64Bodies()).toEqual([base64Of(units)])
        } finally {
            vi.unstubAllGlobals()
            resetStageWriterForTests({ probe: 'on' })
        }
    })
})

describe('S5-5 the stage and commit outcomes of a store2 batch', () => {
    test('(a) ack 0 and a resolved commit: the reply is read as a store2 reply and equals the chunk fake\'s', async () => {
        useStage()
        h.chunk.rewritePutReply((reply) => reply.map((item, i) => (i === 1 ? { k: 'ok', flushed: false } : item)))
        const units = batchUnits()
        const results = await writeStore2UnitBatch(units, accept)
        expect(results).toEqual([{ k: 'ok', flushed: true }, { k: 'ok', flushed: false }, { k: 'ok', flushed: true }])
    })

    test.each([
        ['one item short', (reply: unknown[]) => reply.slice(0, 2), /wrong length/],
        ['an unknown kind', (reply: unknown[]) => reply.map((item, i) => (i === 1 ? { k: 'maybe' } : item)), /unreadable result/],
    ])('(a2) a malformed staged reply (%s) is refused by the reply parser, with no base64 resend and no latch', async (_title, rewrite, message) => {
        useStage()
        h.chunk.rewritePutReply((reply) => rewrite(reply as unknown[]) as typeof reply)
        await expect(writeStore2UnitBatch(batchUnits(), accept)).rejects.toThrow(message)
        expect(h.stage.callsOf(COMMAND)).toHaveLength(1)
        expect(h.stage.callsOf('put_store2_units_b64')).toHaveLength(0)
        expect(binaryStageState().latched).toBe(false)
    })

    test('(b) a refused own-seq ack latches, frees the slot at once and resends the same frames as base64', async () => {
        useStage()
        h.stage.frameFault(() => ({ ack: -9 }))
        let atResend: { entries: number, bytes: number } | null = null
        h.stage.failInvoke(({ command }) => {
            if (command === 'put_store2_units_b64') {
                atResend = budget()
            }
            return undefined
        })
        const units = batchUnits()
        const results = await writeStore2UnitBatch(units, accept)
        expect(results).toEqual(okOf(units))
        expect(atResend).toEqual({ entries: 0, bytes: 0 })
        // The resend carries the frames, not the stage frame with its header.
        expect(base64Bodies()).toEqual([base64Of(units)])
        expect(h.stage.callsOf(COMMAND)).toHaveLength(0)
        expect(binaryStageState()).toEqual({ probe: 'off', latched: true })
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test('(c) an ack that never comes times out, latches, resends and holds the slot until the orphan expiry', async () => {
        useStage()
        h.stage.frameFault(() => 'silent')
        const units = batchUnits()
        const running = writeStore2UnitBatch(units, accept)
        await settle()
        expect(h.stage.frames()).toHaveLength(1)
        expect(h.stage.callsOf(COMMAND)).toHaveLength(0)
        clock.advance(STAGE_ACK_TIMEOUT_MS)
        await running
        expect(base64Bodies()).toEqual([base64Of(units)])
        expect(h.stage.callsOf(COMMAND)).toHaveLength(0)
        expect(binaryStageState()).toEqual({ probe: 'off', latched: true })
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
        const units = batchUnits()
        const results = await writeStore2UnitBatch(units, accept)
        expect(results).toEqual(okOf(units))
        expect(base64Bodies()).toEqual([base64Of(units)])
        expect(binaryStageState()).toEqual({ probe: 'off', latched: true })
        expect(budget().entries).toBe(1)
        clock.advance(SLOT_ORPHAN_HOLD_MS)
        await acquireSlot(16)
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test.each(contract.faults.map((text) => [text]))('(f) a commit rejected with the stage fault "%s" latches and resends the same frames as base64, the units written once', async (fault) => {
        useStage()
        h.stage.failInvokeText(({ command }) => (command === COMMAND ? fault : undefined))
        const units = batchUnits()
        const results = await writeStore2UnitBatch(units, accept)
        expect(results).toEqual(okOf(units))
        expect(h.stage.callsOf(COMMAND)).toHaveLength(1)
        expect(base64Bodies()).toEqual([base64Of(units)])
        expect(binaryStageState()).toEqual({ probe: 'off', latched: true })
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
        expect(filesOf(units)).toEqual(new Map(units.map((unit) => [unit.key, unit.bytes])))
    })

    test.each([
        ['the write task failed: x'],
        ['refused key: a batch writes store2 units only'],
        ['the batch is larger than a batch may be'],
    ])('(g) a commit rejected with "%s" is rethrown as it came: no resend and no latch', async (text) => {
        useStage()
        h.stage.failInvokeText(({ command }) => (command === COMMAND ? text : undefined))
        await expect(writeStore2UnitBatch(batchUnits(), accept)).rejects.toBe(text)
        expect(h.stage.callsOf('put_store2_units_b64')).toHaveLength(0)
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })

    test('(h) an allocation failure while encoding the stage frame frees the slot at once and resends as base64 with no latch', async () => {
        useStage()
        let atResend: { entries: number, bytes: number } | null = null
        h.stage.failInvoke(({ command }) => {
            if (command === 'put_store2_units_b64') {
                atResend = budget()
            }
            return undefined
        })
        const units = batchUnits()
        h.throwOnEncode = true
        const results = await writeStore2UnitBatch(units, accept)
        expect(h.throwOnEncode).toBe(false)
        expect(results).toEqual(okOf(units))
        expect(h.stage.frames()).toHaveLength(0)
        expect(atResend).toEqual({ entries: 0, bytes: 0 })
        expect(base64Bodies()).toEqual([base64Of(units)])
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(h.stage.staged().entries).toBe(0)
        expect(budget()).toEqual({ entries: 0, bytes: 0 })
    })
})

describe('S5-6 a staged batch is never written twice', () => {
    test('(k) a unit that fails to write stops the batch: the commit answers the stop outcomes and nothing is resent', async () => {
        useStage()
        const units = unitsOf(4, 4 * KIB)
        h.chunk.failPutKey(units[2].key, 'write')
        const results = await writeStore2UnitBatch(units, accept)
        expect(results.map((result) => result.k)).toEqual(['ok', 'ok', 'error', 'skipped'])
        expect(h.stage.callsOf('put_store2_units_b64')).toHaveLength(0)
        expect(h.stage.callsOf(COMMAND)).toHaveLength(1)
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
        expect(h.fs.files.has(units[2].key)).toBe(false)
    })

    test('(l) a rejection after the units were written is rethrown, sends no base64 and leaves every unit once', async () => {
        useStage()
        const units = batchUnits()
        h.stage.rejectAfterEffect(COMMAND, 'the write task failed: join')
        await expect(writeStore2UnitBatch(units, accept)).rejects.toBe('the write task failed: join')
        expect(h.stage.callsOf('put_store2_units_b64')).toHaveLength(0)
        expect(h.stage.callsOf(COMMAND)).toHaveLength(1)
        expect(filesOf(units)).toEqual(new Map(units.map((unit) => [unit.key, unit.bytes])))
        expect(binaryStageState()).toEqual({ probe: 'on', latched: false })
    })

    test('(m) a staged and a base64 call on fresh fakes answer the same outcomes and leave the same files, a planted key included', async () => {
        const units = unitsOf(4, 8 * KIB)
        const planted = patterned(5)
        const run = async (probe: 'on' | 'off'): Promise<{ results: unknown, files: Map<string, Uint8Array> }> => {
            h.fs.reset()
            h.chunk.reset()
            h.stage.reset()
            h.stage.install()
            h.fs.plant(units[1].key, planted)
            useStage({ probe })
            const results = await writeStore2UnitBatch(units, accept)
            return { results, files: new Map(h.fs.files) }
        }
        const staged = await run('on')
        expect(h.stage.callsOf(COMMAND)).toHaveLength(1)
        const encoded = await run('off')
        expect(h.stage.callsOf('put_store2_units_b64')).toHaveLength(1)
        expect(staged.results).toEqual(encoded.results)
        expect((staged.results as { k: string }[]).map((result) => result.k)).toEqual(['ok', 'exists', 'skipped', 'skipped'])
        expect(staged.files).toEqual(encoded.files)
        expect(staged.files.get(units[1].key)).toEqual(planted)
    })
})

describe('S5-7 the store2 batch slot is in the shared budget', () => {
    test.each([['resolved'], ['rejected']] as const)('a request queued behind a batch slot is granted when the commit settles %s', async (settledAs) => {
        useStage({ caps: { maxEntries: 1, maxTotalBytes: 8 * MIB } })
        h.stage.hold(COMMAND)
        const running = writeStore2UnitBatch(batchUnits(), accept)
        const outcome = running.then(() => 'resolved', () => 'rejected')
        await untilCommitted()
        const grant = acquireSlot(16)
        let granted = false
        void grant.then(() => { granted = true })
        await settle()
        expect(stageSlotStats().queued).toBe(1)
        expect(granted).toBe(false)
        if (settledAs === 'resolved') {
            h.stage.releaseNext(COMMAND)
        } else {
            h.stage.rejectNext(COMMAND, 'boom')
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

describe('S5-8 the measurement counters of a store2 batch', () => {
    test('a staged call counts one call, its units and one staged; a take clears them', async () => {
        useStage()
        const units = batchUnits()
        await writeStore2UnitBatch(units, accept)
        const taken = takeStore2PutBatchStats()
        expect(taken).toMatchObject({ calls: 1, units: 3, staged: 1 })
        expect(takeStore2PutBatchStats()).toEqual({ calls: 0, units: 0, staged: 0, encodeMs: 0, invokeMs: 0 })
    })

    test('a direct base64 call counts one call and no staged', async () => {
        useStage({ probe: 'off' })
        await writeStore2UnitBatch(batchUnits(), accept)
        expect(takeStore2PutBatchStats()).toMatchObject({ calls: 1, units: 3, staged: 0 })
    })

    test('a staged call resent on base64 counts one call, its units once and no staged', async () => {
        useStage()
        h.stage.frameFault(() => ({ ack: -9 }))
        await writeStore2UnitBatch(batchUnits(), accept)
        expect(h.stage.callsOf('put_store2_units_b64')).toHaveLength(1)
        expect(takeStore2PutBatchStats()).toMatchObject({ calls: 1, units: 3, staged: 0 })
    })
})
