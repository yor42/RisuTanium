/**
 * B-F (#1709): the self-check of `androidStageFake.ts`. Diagnostic: it keeps the fake no kinder than the Rust it
 * stands in for (`chunked_io.rs` append rules, `chunk_stage.rs` staging), so a writer test that passes against it is
 * not passing against a fake that accepts what Rust refuses.
 */
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import contract from 'src/ts/android/stageContract.json'
import { encodeStageFrame } from 'src/ts/android/stageFrame'
import { createAndroidStageFake, createManualClock, patterned, settle } from 'src/ts/storage/tests/androidStageFake'
import { createChunkedInvoke } from 'src/ts/storage/tests/tauriChunkFake'
import { createFakeTauriFs } from 'src/ts/storage/tests/tauriFsFake'

const fs = createFakeTauriFs({ strict: true })
const chunk = createChunkedInvoke(fs)
const stage = createAndroidStageFake({ fs, chunk })

const KEY = 'blocks/gen/c/6162'
const ID = '0123456789abcdef'
const TEMP = `blocks/gen/c/risu-write-${ID}.tmp`

function b64(bytes: Uint8Array): string {
    return Buffer.from(bytes).toString('base64')
}

/** Posts one real frame and lets its ack arrive; answers the ack status the fake gave. */
async function post(seq: number, offset: number, body: Uint8Array, id = ID): Promise<number> {
    const before = stage.posted.length
    stage.host.postMessage(encodeStageFrame(seq, id, offset, body))
    await settle()
    return stage.posted[before].status
}

beforeEach(() => {
    fs.reset()
    chunk.reset()
    stage.reset()
})

afterEach(() => {
    stage.uninstall()
})

describe('androidStageFake fidelity', () => {
    test('(1) an append at the wrong offset is refused and the temp is removed', async () => {
        await stage.invoke('write_chunk', { key: KEY, id: ID, offset: 0, data: b64(patterned(4)), last: false, durable: false })
        expect(fs.files.has(TEMP)).toBe(true)
        await expect(stage.invoke('write_chunk', { key: KEY, id: ID, offset: 7, data: b64(patterned(4)), last: false, durable: false })).rejects.toThrow()
        expect(fs.files.has(TEMP)).toBe(false)
    })

    test('(2) an append to a missing temp fails', async () => {
        await expect(stage.invoke('write_chunk', { key: KEY, id: ID, offset: 4, data: b64(patterned(4)), last: false, durable: false })).rejects.toThrow()
        expect(fs.files.has(TEMP)).toBe(false)
    })

    test('(3) chunk 0 creates the temp, and an existing temp refuses chunk 0 without removing it', async () => {
        await stage.invoke('write_chunk', { key: KEY, id: ID, offset: 0, data: b64(patterned(4)), last: false, durable: false })
        expect(Array.from(fs.files.get(TEMP) ?? [])).toEqual(Array.from(patterned(4)))
        await expect(stage.invoke('write_chunk', { key: KEY, id: ID, offset: 0, data: b64(patterned(4)), last: false, durable: false })).rejects.toThrow()
        expect(fs.files.has(TEMP)).toBe(true)
    })

    test('(4) a duplicate (id, offset) put refuses -7 and voids every entry of the id', async () => {
        expect(await post(1, 0, patterned(8))).toBe(0)
        expect(await post(2, 8, patterned(8))).toBe(0)
        expect(stage.staged().entries).toBe(2)
        expect(await post(3, 0, patterned(8))).toBe(-7)
        expect(stage.staged().entries).toBe(0)
        await expect(stage.invoke('stage_commit_chunk', { key: KEY, id: ID, offset: 8, length: 8, last: false, durable: false }))
            .rejects.toThrow(contract.faults[0])
    })

    test('(4b) a duplicate voids only its own id', async () => {
        const other = 'fedcba9876543210'
        await post(1, 0, patterned(8))
        await post(2, 0, patterned(8), other)
        expect(await post(3, 0, patterned(8))).toBe(-7)
        expect(stage.staged().entries).toBe(1)
    })

    test('(5) a commit rejected by an append failure removes the temp', async () => {
        await stage.invoke('write_chunk', { key: KEY, id: ID, offset: 0, data: b64(patterned(4)), last: false, durable: false })
        await post(1, 9, patterned(4))
        await expect(stage.invoke('stage_commit_chunk', { key: KEY, id: ID, offset: 9, length: 4, last: false, durable: false })).rejects.toThrow()
        expect(fs.files.has(TEMP)).toBe(false)
        // the entry was taken first, so the staged body is gone whatever the append did
        expect(stage.staged().entries).toBe(0)
    })

    test('a commit appends the staged body exactly as write_chunk would, and takes the entry once', async () => {
        await post(1, 0, patterned(6))
        await stage.invoke('stage_commit_chunk', { key: KEY, id: ID, offset: 0, length: 6, last: true, durable: false })
        expect(Array.from(fs.files.get(KEY) ?? [])).toEqual(Array.from(patterned(6)))
        await expect(stage.invoke('stage_commit_chunk', { key: KEY, id: ID, offset: 0, length: 6, last: true, durable: false }))
            .rejects.toThrow(contract.faults[0])
    })

    test('a commit naming another length takes the entry and fails before any disk step', async () => {
        await post(1, 0, patterned(6))
        await expect(stage.invoke('stage_commit_chunk', { key: KEY, id: ID, offset: 0, length: 5, last: false, durable: false }))
            .rejects.toThrow(contract.faults[1])
        expect(fs.files.has(TEMP)).toBe(false)
        expect(stage.staged().entries).toBe(0)
    })

    test('the caps refuse in the order of put_with: per-id, entries, bytes', async () => {
        const tight = createAndroidStageFake({ fs, chunk, caps: { maxPerId: 2, maxEntries: 3, maxTotalBytes: 20 } })
        const put = (seq: number, id: string, offset: number, size: number): number => {
            const before = tight.posted.length
            tight.host.postMessage(encodeStageFrame(seq, id, offset, patterned(size)))
            return tight.posted[before].status
        }
        expect(put(1, ID, 0, 4)).toBe(0)
        expect(put(2, ID, 4, 4)).toBe(0)
        expect(put(3, ID, 8, 4)).toBe(-8)
        expect(put(4, 'aaaaaaaaaaaaaaaa', 0, 4)).toBe(0)
        expect(put(5, 'bbbbbbbbbbbbbbbb', 0, 4)).toBe(-9)
        tight.reset()
        expect(put(6, ID, 0, 12)).toBe(0)
        expect(put(7, 'aaaaaaaaaaaaaaaa', 0, 12)).toBe(-10)
    })

    test('a probe frame (version 2) answers -3 and stages nothing', async () => {
        const frame = encodeStageFrame(5, ID, 0, patterned(4))
        new Uint8Array(frame)[4] = 2
        stage.host.postMessage(frame)
        expect(stage.posted[0].status).toBe(-3)
        expect(stage.posted[0].probe).toBe(true)
        expect(stage.staged().entries).toBe(0)
    })

    test('abort_chunked drops the id staged entries first, then the temp', async () => {
        await post(1, 0, patterned(4))
        await stage.invoke('write_chunk', { key: KEY, id: ID, offset: 0, data: b64(patterned(4)), last: false, durable: false })
        await stage.invoke('abort_chunked', { key: KEY, id: ID })
        expect(stage.staged().entries).toBe(0)
        expect(fs.files.has(TEMP)).toBe(false)
    })

    test('(6) the wire-order check records a violation for two direct out-of-order invokes', async () => {
        await post(1, 0, patterned(4))
        await post(2, 4, patterned(4))
        stage.hold('stage_commit_chunk')
        const first = stage.invoke('stage_commit_chunk', { key: KEY, id: ID, offset: 0, length: 4, last: false, durable: false })
        const second = stage.invoke('stage_commit_chunk', { key: KEY, id: ID, offset: 4, length: 4, last: true, durable: false })
        await settle()
        expect(stage.violations).toHaveLength(1)
        expect(() => stage.assertWireOrder()).toThrow()
        stage.releaseAll('stage_commit_chunk')
        await Promise.all([first, second])
        stage.violations.length = 0
    })

    test('(6b) a disk command after the previous one answered is not a violation, and an abort for an id that never staged is not checked', async () => {
        await post(1, 0, patterned(4))
        await stage.invoke('stage_commit_chunk', { key: KEY, id: ID, offset: 0, length: 4, last: false, durable: false })
        await stage.invoke('write_chunk', { key: KEY, id: ID, offset: 4, data: b64(patterned(4)), last: true, durable: false })
        stage.hold('write_chunk')
        const held = stage.invoke('write_chunk', { key: KEY, id: 'ffffffffffffffff', offset: 0, data: b64(patterned(4)), last: false, durable: false })
        await stage.invoke('abort_chunked', { key: KEY, id: 'ffffffffffffffff' })
        stage.releaseAll('write_chunk')
        await held
        stage.assertWireOrder()
    })

    test('(C-F) a batch commit takes (id, 0) first, rejects with the string faults, and answers one ok per frame', async () => {
        const frames = new Uint8Array([
            ...new Uint8Array(new Uint32Array([1]).buffer), 97, ...new Uint8Array(new Uint32Array([2]).buffer), 1, 2,
            ...new Uint8Array(new Uint32Array([1]).buffer), 98, ...new Uint8Array(new Uint32Array([0]).buffer),
        ])
        expect(await post(1, 0, frames)).toBe(0)
        await expect(stage.invoke('stage_commit_assets_batch', { id: ID, length: frames.length + 1 })).rejects.toBe(contract.faults[1])
        // the entry was taken first, so a second commit of the id is the first fault
        await expect(stage.invoke('stage_commit_assets_batch', { id: ID, length: frames.length })).rejects.toBe(contract.faults[0])
        expect(await post(2, 0, frames)).toBe(0)
        await expect(stage.invoke('stage_commit_assets_batch', { id: ID, length: frames.length })).resolves.toEqual([{ k: 'ok' }, { k: 'ok' }])
        expect(stage.staged().entries).toBe(0)
    })

    test('(C-F) put_assets_batch_b64 decodes the text and answers one ok per frame, and a cut body is malformed', async () => {
        const frames = new Uint8Array([
            ...new Uint8Array(new Uint32Array([1]).buffer), 97, ...new Uint8Array(new Uint32Array([1]).buffer), 5,
        ])
        await expect(stage.invoke('put_assets_batch_b64', { body: b64(frames) })).resolves.toEqual([{ k: 'ok' }])
        await expect(stage.invoke('put_assets_batch_b64', { body: b64(frames.subarray(0, frames.length - 1)) })).rejects.toMatch(/^malformed:/)
    })

    test('(S5-9) a store2 commit takes (id, 0) first with the string faults, then runs the chunk fake\'s put on the taken bytes', async () => {
        const unit = (key: string, data: number[]): number[] => [
            ...new Uint8Array(new Uint32Array([key.length]).buffer), ...Buffer.from(key),
            ...new Uint8Array(new Uint32Array([data.length]).buffer), ...data,
        ]
        const frames = new Uint8Array([...unit('store2/a', [1, 2]), ...unit('store2/b', [3])])
        expect(await post(1, 0, frames)).toBe(0)
        await expect(stage.invoke('stage_commit_store2_units', { id: ID, length: frames.length + 1 })).rejects.toBe(contract.faults[1])
        // the entry was taken first, so a second commit of the id is the first fault, and nothing was written
        await expect(stage.invoke('stage_commit_store2_units', { id: ID, length: frames.length })).rejects.toBe(contract.faults[0])
        expect(fs.files.has('store2/a')).toBe(false)
        expect(await post(2, 0, frames)).toBe(0)
        await expect(stage.invoke('stage_commit_store2_units', { id: ID, length: frames.length })).resolves.toEqual([
            { k: 'ok', flushed: true },
            { k: 'ok', flushed: true },
        ])
        expect(Array.from(fs.files.get('store2/a') ?? [])).toEqual([1, 2])
        expect(stage.staged().entries).toBe(0)
        // the chunk fake's refusals apply to the taken bytes: a repeated key refuses the whole call
        expect(await post(3, 0, new Uint8Array([...unit('store2/c', [1]), ...unit('store2/c', [2])]))).toBe(0)
        await expect(stage.invoke('stage_commit_store2_units', { id: ID, length: 2 * unit('store2/c', [1]).length })).rejects.toMatch(/^refused key/)
        expect(fs.files.has('store2/c')).toBe(false)
    })

    test('(S5-9) rejectAfterEffect runs the effect and then rejects with the plain text', async () => {
        const body = new Uint8Array([1, 0, 0, 0, 97, 1, 0, 0, 0, 5])
        stage.rejectAfterEffect('put_assets_batch_b64', 'the write task failed: join')
        await expect(stage.invoke('put_assets_batch_b64', { body: b64(body) })).rejects.toBe('the write task failed: join')
        stage.rejectAfterEffect('put_assets_batch_b64', undefined)
        await expect(stage.invoke('put_assets_batch_b64', { body: b64(body) })).resolves.toEqual([{ k: 'ok' }])
    })

    test('held acks and held commits wait for their release, and a rejected hold has no effect', async () => {
        stage.holdAcks()
        stage.host.postMessage(encodeStageFrame(1, ID, 0, patterned(4)))
        const received: unknown[] = []
        stage.host.addEventListener('message', (event) => received.push(event.data))
        await settle()
        expect(received).toEqual([])
        expect(stage.heldAcks()).toEqual([{ seq: 1, status: 0 }])
        stage.releaseAck()
        expect(received).toHaveLength(1)

        stage.hold('stage_commit_chunk')
        const commit = stage.invoke('stage_commit_chunk', { key: KEY, id: ID, offset: 0, length: 4, last: false, durable: false })
        const outcome = expect(commit).rejects.toThrow('boom')
        await settle()
        expect(stage.held('stage_commit_chunk')).toHaveLength(1)
        stage.rejectNext('stage_commit_chunk', 'boom')
        await outcome
        expect(fs.files.has(TEMP)).toBe(false)
    })
})

describe('androidStageFake commit wait (#1726)', () => {
    const COMMIT = { key: KEY, id: ID, offset: 0, length: 4, last: false, durable: false }

    function timed(caps?: { maxEntries?: number }) {
        const clock = createManualClock()
        const fake = createAndroidStageFake({ fs, chunk, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, caps })
        return { clock, fake }
    }

    function put(fake: ReturnType<typeof timed>['fake'], seq: number, id: string, offset: number): void {
        fake.host.postMessage(encodeStageFrame(seq, id, offset, patterned(4)))
    }

    test('without waitMs a missing entry fails at once, as before', async () => {
        const { fake } = timed()
        await expect(fake.invoke('stage_commit_chunk', COMMIT)).rejects.toThrow(contract.faults[0])
        expect(fake.waiting()).toBe(0)
    })

    test('with waitMs a put of the same (id, offset) wakes the commit, which takes that entry', async () => {
        const { fake } = timed()
        const committing = fake.invoke('stage_commit_chunk', { ...COMMIT, last: true, waitMs: 10000 })
        await settle()
        expect(fake.waiting()).toBe(1)
        put(fake, 1, ID, 0)
        await committing
        expect(fake.waiting()).toBe(0)
        expect(fake.staged().entries).toBe(0)
        expect(Array.from(fs.files.get(KEY) ?? [])).toEqual(Array.from(patterned(4)))
    })

    test('a put of another offset or id leaves the waiter and its entry alone', async () => {
        const { fake, clock } = timed()
        const committing = fake.invoke('stage_commit_chunk', { ...COMMIT, waitMs: 10000 })
        const outcome = expect(committing).rejects.toThrow(contract.faults[0])
        await settle()
        put(fake, 1, ID, 4)
        put(fake, 2, 'fedcba9876543210', 0)
        await settle()
        expect(fake.waiting()).toBe(1)
        expect(fake.staged().entries).toBe(2)
        clock.advance(10000)
        await outcome
        expect(fake.staged().entries).toBe(2)
    })

    test('the wait is capped at the contract maxWaitMs and ends with the missing fault', async () => {
        const { fake, clock } = timed()
        const outcome = expect(fake.invoke('stage_commit_chunk', { ...COMMIT, waitMs: 600000 })).rejects.toThrow(contract.faults[0])
        await settle()
        clock.advance(contract.caps.maxWaitMs - 1)
        await settle()
        expect(fake.waiting()).toBe(1)
        clock.advance(1)
        await outcome
        expect(fake.waiting()).toBe(0)
    })

    test('a second waiter on a key in use misses at once and leaves the first waiting', async () => {
        const { fake } = timed()
        const first = fake.invoke('stage_commit_chunk', { ...COMMIT, waitMs: 10000 })
        await settle()
        await expect(fake.invoke('stage_commit_chunk', { ...COMMIT, waitMs: 10000 })).rejects.toThrow(contract.faults[0])
        expect(fake.waiting()).toBe(1)
        put(fake, 1, ID, 0)
        await first
    })

    test('at maxEntries waiters the next miss is at once', async () => {
        const { fake, clock } = timed({ maxEntries: 2 })
        const waiting = [0, 4].map((offset) => expect(fake.invoke('stage_commit_chunk', { ...COMMIT, offset, waitMs: 10000 })).rejects.toThrow(contract.faults[0]))
        await settle()
        expect(fake.waiting()).toBe(2)
        await expect(fake.invoke('stage_commit_chunk', { ...COMMIT, offset: 8, waitMs: 10000 })).rejects.toThrow(contract.faults[0])
        expect(fake.waiting()).toBe(2)
        clock.advance(10000)
        await Promise.all(waiting)
    })

    test('abort_chunked cancels the id waiters on arrival, before any hold, and other ids keep waiting', async () => {
        const { fake, clock } = timed()
        const other = 'fedcba9876543210'
        const mine = expect(fake.invoke('stage_commit_chunk', { ...COMMIT, waitMs: 10000 })).rejects.toThrow(contract.faults[0])
        const theirs = expect(fake.invoke('stage_commit_chunk', { ...COMMIT, id: other, waitMs: 10000 })).rejects.toThrow(contract.faults[0])
        await settle()
        fake.hold('abort_chunked')
        const aborting = fake.invoke('abort_chunked', { key: KEY, id: ID })
        await mine
        expect(fake.waiting()).toBe(1)
        fake.releaseAll('abort_chunked')
        await aborting
        clock.advance(10000)
        await theirs
    })

    test('reset releases every waiter with a miss', async () => {
        const { fake } = timed()
        const outcome = expect(fake.invoke('stage_commit_chunk', { ...COMMIT, waitMs: 10000 })).rejects.toThrow(contract.faults[0])
        await settle()
        fake.reset()
        await outcome
        expect(fake.waiting()).toBe(0)
    })

    test('holdFrames keeps a frame in transit until releaseFrame stages and acks it; a lost frame is never staged or acked', async () => {
        const { fake } = timed()
        const acks: unknown[] = []
        fake.host.addEventListener('message', (event) => acks.push(JSON.parse(event.data as string)))
        fake.holdFrames()
        put(fake, 1, ID, 0)
        put(fake, 2, ID, 4)
        await settle()
        expect(fake.heldFrames()).toEqual([1, 2])
        expect(fake.staged().entries).toBe(0)
        expect(acks).toEqual([])
        fake.releaseFrame(2)
        await settle()
        expect(fake.heldFrames()).toEqual([1])
        expect(fake.staged().entries).toBe(1)
        expect(acks).toHaveLength(1)

        fake.holdFrames(false)
        fake.frameFault(() => 'lost')
        put(fake, 3, ID, 8)
        await settle()
        expect(fake.posted.map((message) => message.seq)).toEqual([1, 2, 3])
        expect(fake.staged().entries).toBe(1)
        expect(acks).toHaveLength(1)
    })
})
