// @vitest-environment happy-dom

/**
 * The page side of the measurement-only bench of the binary stage (#1696) against a fake host channel and a mocked `invoke`. A pass says
 * nothing about the native listener, JNI or a real WebView. Every test is a guard: the module is new.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const invokeMock = vi.hoisted(() => vi.fn<(command: string, args?: Record<string, unknown>) => Promise<unknown>>())
const encodeSpy = vi.hoisted(() => ({ onEncode: (): void => undefined }))

vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }))
vi.mock('@tauri-apps/plugin-os', () => ({ type: () => 'android' }))
vi.mock('./stageFrame', async (importOriginal) => {
    const original = await importOriginal<typeof import('./stageFrame')>()
    return {
        ...original,
        encodeStageFrame: (...args: Parameters<typeof original.encodeStageFrame>) => {
            encodeSpy.onEncode()
            return original.encodeStageFrame(...args)
        },
    }
})

import { resetStageWriterForTests, binaryStageState, stageSlotStats } from './stageWriter'
import { heldAckSeqs, holdAcks, releaseAcks, abort, commit, commitBatch, commitStore2Batch, installStageBench, newWriteId, observe, rafStart, rafStop, stage, StageRefused, stageStatus, STAGE_ACK_TIMEOUT_STATUS, writeAssetBatch, writeStaged, writeStore2Batch, store2PutStats } from './stageBench'

const ID = '0123456789abcdef'
const SENTINEL = 'sentinel-onmessage'

interface AckFields {
    seq: number
    status: number
    holdUs?: number
}

type AckPlan = AckFields | 'silent'

interface ChannelFake {
    channel: { onmessage: unknown, postMessage(message: string | ArrayBuffer): void, addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void }
    listeners: Array<(event: { data: unknown }) => void>
    frames: ArrayBuffer[]
    maxAcksPending: () => number
}

let events: string[] = []

function frameField(frame: ArrayBuffer): { seq: number, offset: number, length: number, id: string } {
    const view = new DataView(frame)
    const bytes = new Uint8Array(frame)
    return {
        seq: view.getUint32(28, true),
        offset: Number(view.getBigUint64(16, true)),
        length: view.getUint32(24, true),
        id: [...bytes.subarray(8, 16)].map((byte) => byte.toString(16).padStart(2, '0')).join(''),
    }
}

/** A host channel that exposes `addEventListener`, keeps a sentinel `onmessage`, and answers each frame through `plan`. */
function createChannel(plan: (frame: ArrayBuffer, index: number) => AckPlan = (frame) => ({ seq: frameField(frame).seq, status: 0, holdUs: 100 }), ackDelayMs = 2): ChannelFake {
    const listeners: Array<(event: { data: unknown }) => void> = []
    const frames: ArrayBuffer[] = []
    let pending = 0
    let maxPending = 0
    const channel = {
        onmessage: SENTINEL as unknown,
        postMessage(message: string | ArrayBuffer): void {
            if (typeof message === 'string') {
                return
            }
            const index = frames.length
            frames.push(message)
            const offset = frameField(message).offset
            events.push(`post@${offset}`)
            pending++
            maxPending = Math.max(maxPending, pending)
            const answer = plan(message, index)
            if (answer === 'silent') {
                return
            }
            setTimeout(() => {
                pending--
                events.push(`ack@${offset}`)
                const text = JSON.stringify({ bridge: 'chunkStage', method: 'put', seq: answer.seq, status: answer.status, holdUs: answer.holdUs ?? 0 })
                for (const listener of listeners) {
                    listener({ data: text })
                }
            }, ackDelayMs)
        },
        addEventListener(_type: 'message', listener: (event: { data: unknown }) => void): void {
            listeners.push(listener)
        },
    }
    return { channel, listeners, frames, maxAcksPending: () => maxPending }
}

function install(fake: ChannelFake): void {
    ;(window as unknown as { __risuTaniumHost?: unknown }).__risuTaniumHost = fake.channel
}

interface CommitLog {
    calls: Array<{ command: string, args: Record<string, unknown> }>
    maxInFlight: () => number
}

/** Answers `stage_commit_chunk` after `commitDelayMs`, records overlap, and answers the other commands with `{}`. */
function mockCommands(commitDelayMs = 0, answer: (args: Record<string, unknown>) => unknown = () => ({ flushed: true })): CommitLog {
    const calls: CommitLog['calls'] = []
    let inFlight = 0
    let maxInFlight = 0
    invokeMock.mockImplementation(async (command, args = {}) => {
        calls.push({ command, args })
        if (command !== 'stage_commit_chunk') {
            return {}
        }
        const offset = args.offset as number
        events.push(`commit@${offset} start`)
        inFlight++
        maxInFlight = Math.max(maxInFlight, inFlight)
        await new Promise((resolve) => setTimeout(resolve, commitDelayMs))
        inFlight--
        events.push(`commit@${offset} end`)
        const result = answer(args)
        if (result instanceof Error) {
            throw result
        }
        return result
    })
    return { calls, maxInFlight: () => maxInFlight }
}

function bytesOf(length: number): Uint8Array {
    return Uint8Array.from({ length }, (_, index) => (index * 7) % 251)
}

beforeEach(() => {
    events = []
    resetStageWriterForTests({ probe: 'on' })
    invokeMock.mockReset()
    encodeSpy.onEncode = () => undefined
})

afterEach(() => {
    delete (window as unknown as { __risuTaniumHost?: unknown }).__risuTaniumHost
    vi.restoreAllMocks()
})

describe('stage', () => {
    test('acks arrive through addEventListener, onmessage is never assigned, and the posted frame is the encoded piece', async () => {
        const fake = createChannel()
        install(fake)
        const first = await stage(ID, 4096, bytesOf(3), 1000)
        await stage(ID, 8192, bytesOf(1), 1000)
        expect(first.holdUs).toBe(100)
        expect(first.postToAckMs).toBeGreaterThanOrEqual(0)
        expect(fake.channel.onmessage).toBe(SENTINEL)
        // One listener per channel object, however many frames go out.
        expect(fake.listeners).toHaveLength(1)
        expect(frameField(fake.frames[0])).toEqual({ seq: frameField(fake.frames[0]).seq, offset: 4096, length: 3, id: ID })
        expect([...new Uint8Array(fake.frames[0]).subarray(32)]).toEqual([...bytesOf(3)])
    })

    test('an ack for another seq, a string that is no ack and a non-string event are ignored', async () => {
        let delivered: ((data: unknown) => void) | undefined
        const fake = createChannel(() => 'silent')
        fake.channel.addEventListener = (_type, listener) => {
            delivered = (data) => listener({ data })
        }
        install(fake)
        const seqAfter = frameFieldSeqAfter(fake)
        const staged = stage(ID, 0, bytesOf(2), 1000)
        await Promise.resolve()
        const seq = seqAfter()
        delivered?.(JSON.stringify({ bridge: 'chunkStage', method: 'put', seq: seq + 50, status: 0, holdUs: 1 }))
        delivered?.('not json')
        delivered?.({ bridge: 'chunkStage' })
        delivered?.(JSON.stringify({ bridge: 'chunkStage', method: 'put', seq, status: 0, holdUs: 77 }))
        await expect(staged).resolves.toMatchObject({ seq, holdUs: 77 })
    })

    test('a refusal status throws StageRefused with that status', async () => {
        install(createChannel((frame) => ({ seq: frameField(frame).seq, status: -7 })))
        await expect(stage(ID, 0, bytesOf(1), 1000)).rejects.toMatchObject({ name: 'StageRefused', status: -7 })
    })

    test('an ack with seq 0 and a non-zero status latches binary and fails no pending frame: the frame times out alone', async () => {
        install(createChannel(() => ({ seq: 0, status: -12 })))
        const failure = await stage(ID, 0, bytesOf(1), 30).catch((error: unknown) => error)
        expect(failure).toBeInstanceOf(StageRefused)
        expect((failure as StageRefused).status).toBe(STAGE_ACK_TIMEOUT_STATUS)
        expect(binaryStageState()).toEqual({ probe: 'off', latched: true })
    })

    test('stage throws, posts nothing and latches nothing when binary is off', async () => {
        const fake = createChannel()
        install(fake)
        resetStageWriterForTests({ probe: 'off' })
        await expect(stage(ID, 0, bytesOf(1), 50)).rejects.toThrow(/bench stage is unavailable/)
        expect(fake.frames).toHaveLength(0)
        expect(binaryStageState().latched).toBe(false)
    })

    test('a missing ack times out as StageRefused with the timeout status and leaves nothing pending', async () => {
        const fake = createChannel(() => 'silent')
        install(fake)
        await expect(stage(ID, 0, bytesOf(1), 15)).rejects.toMatchObject({ status: STAGE_ACK_TIMEOUT_STATUS })
        // A late ack for the timed-out frame resolves nothing and throws nothing.
        const late = JSON.stringify({ bridge: 'chunkStage', method: 'put', seq: frameField(fake.frames[0]).seq, status: 0, holdUs: 1 })
        expect(() => fake.listeners[0]({ data: late })).not.toThrow()
    })

    test('a channel without addEventListener is refused before any frame is posted', async () => {
        const posted: unknown[] = []
        ;(window as unknown as { __risuTaniumHost?: unknown }).__risuTaniumHost = { postMessage: (message: unknown) => posted.push(message), onmessage: SENTINEL }
        await expect(stage(ID, 0, bytesOf(1), 50)).rejects.toThrow(/addEventListener/)
        expect(posted).toEqual([])
    })

    test('an absent channel is refused', async () => {
        await expect(stage(ID, 0, bytesOf(1), 50)).rejects.toThrow(/channel is absent/)
    })

    test('the sequence number is page-global: consecutive frames over two writes never reset', async () => {
        const fake = createChannel()
        install(fake)
        mockCommands()
        await writeStaged('modeldata/risu-1696-a', bytesOf(20), { durable: false, chunkBytes: 8, depth: 1, ackTimeoutMs: 1000 })
        await writeStaged('modeldata/risu-1696-b', bytesOf(20), { durable: false, chunkBytes: 8, depth: 1, ackTimeoutMs: 1000 })
        const seqs = fake.frames.map((frame) => frameField(frame).seq)
        expect(seqs).toHaveLength(6)
        for (let index = 1; index < seqs.length; index++) {
            expect(seqs[index]).toBe(seqs[index - 1] + 1)
        }
    })
})

function frameFieldSeqAfter(fake: ChannelFake): () => number {
    return () => frameField(fake.frames[fake.frames.length - 1]).seq
}

describe('commit', () => {
    test('invokes stage_commit_chunk with the exact arguments and reads flushed from the answer', async () => {
        const log = mockCommands(0, () => ({ flushed: true }))
        const result = await commit('modeldata/k', ID, 8, 5, true, true, 'modeldata/final')
        expect(log.calls).toEqual([{ command: 'stage_commit_chunk', args: { key: 'modeldata/k', id: ID, offset: 8, length: 5, last: true, durable: true, finalKey: 'modeldata/final' } }])
        expect(result.flushed).toBe(true)
        expect(result.commitMs).toBeGreaterThanOrEqual(0)
    })

    test('a final key goes with the last chunk only', async () => {
        const log = mockCommands()
        await commit('modeldata/k', ID, 0, 5, false, false, 'modeldata/final')
        expect(log.calls[0].args).not.toHaveProperty('finalKey')
    })

    test.each([[{ flushed: false }], [{}], [null], ['yes']])('an answer %j is not a confirmed flush', async (answer) => {
        mockCommands(0, () => answer)
        await expect(commit('modeldata/k', ID, 0, 1, true, true)).resolves.toMatchObject({ flushed: false })
    })

    // C-3: compatibility guard for the omitted key (passes before and after), new-rule guard for the passed one.
    test('waitMs goes with the commit only when given', async () => {
        const log = mockCommands()
        await commit('modeldata/k', ID, 0, 5, false, false)
        await commit('modeldata/k', ID, 5, 5, false, false, undefined, 5000)
        expect(log.calls[0].args).not.toHaveProperty('waitMs')
        expect(log.calls[1].args.waitMs).toBe(5000)
    })
})

describe('the ack hold', () => {
    test('holdAcks keeps an own-seq ack from its waiter until releaseAcks delivers it, and the held seqs are listed', async () => {
        const fake = createChannel()
        install(fake)
        holdAcks(true)
        let answered = false
        const staged = stage(ID, 0, bytesOf(2), 1000).then(() => { answered = true })
        await new Promise((resolve) => setTimeout(resolve, 30))
        expect(answered).toBe(false)
        const held = heldAckSeqs()
        expect(held).toEqual([frameField(fake.frames[0]).seq])
        expect(releaseAcks()).toEqual(held)
        await staged
        expect(answered).toBe(true)
        expect(heldAckSeqs()).toEqual([])
    })
})

describe('writeStaged', () => {
    const OPTIONS = { durable: true, chunkBytes: 8, ackTimeoutMs: 1000 } as const

    test('depth 1: every commit follows its own ack, the next frame follows the previous commit, and it resolves after the last commit', async () => {
        const fake = createChannel()
        install(fake)
        const log = mockCommands(10)
        const result = await writeStaged('modeldata/risu-1696-w', bytesOf(20), { ...OPTIONS, depth: 1, finalKey: 'modeldata/risu-1696-final' })
        events.push('resolved')
        expect(events).toEqual([
            'post@0', 'ack@0', 'commit@0 start', 'commit@0 end',
            'post@8', 'ack@8', 'commit@8 start', 'commit@8 end',
            'post@16', 'ack@16', 'commit@16 start', 'commit@16 end',
            'resolved',
        ])
        expect(log.maxInFlight()).toBe(1)
        expect(result.bytes).toBe(20)
        expect(result.flushed).toBe(true)
        expect(result.chunks.map(({ offset, length }) => [offset, length])).toEqual([[0, 8], [8, 8], [16, 4]])
        expect(result.chunks.every((chunk) => chunk.holdUs === 100 && chunk.commitMs >= 10 - 1)).toBe(true)
        expect(result.endMs).toBeGreaterThanOrEqual(result.startMs)
        const id = frameField(fake.frames[0]).id
        expect(log.calls.map(({ args }) => [args.key, args.id, args.offset, args.length, args.last, args.durable, args.finalKey])).toEqual([
            ['modeldata/risu-1696-w', id, 0, 8, false, true, undefined],
            ['modeldata/risu-1696-w', id, 8, 8, false, true, undefined],
            ['modeldata/risu-1696-w', id, 16, 4, true, true, 'modeldata/risu-1696-final'],
        ])
        expect(log.calls.every(({ command }) => command === 'stage_commit_chunk')).toBe(true)
    })

    test('a zero-length write is one empty last chunk', async () => {
        install(createChannel())
        const log = mockCommands()
        const result = await writeStaged('modeldata/risu-1696-e', new Uint8Array(0), { ...OPTIONS, depth: 1 })
        expect(log.calls.map(({ args }) => [args.offset, args.length, args.last])).toEqual([[0, 0, true]])
        expect(result.chunks).toHaveLength(1)
    })

    test('depth 2: the next frame is staged while a commit runs, and no two commits or acks overlap', async () => {
        const fake = createChannel()
        install(fake)
        const log = mockCommands(30)
        await writeStaged('modeldata/risu-1696-w', bytesOf(20), { ...OPTIONS, depth: 2 })
        const at = (name: string): number => events.indexOf(name)
        expect(at('post@8')).toBeLessThan(at('commit@0 end'))
        expect(at('commit@0 end')).toBeLessThan(at('commit@8 start'))
        expect(at('ack@8')).toBeLessThan(at('commit@8 start'))
        expect(at('commit@8 end')).toBeLessThan(at('commit@16 start'))
        expect(at('ack@16')).toBeLessThan(at('commit@16 start'))
        expect(log.maxInFlight()).toBe(1)
        expect(fake.maxAcksPending()).toBe(1)
    })

    test('the last commit is awaited before the write resolves', async () => {
        install(createChannel())
        mockCommands(25)
        const settled: string[] = []
        const done = writeStaged('modeldata/risu-1696-w', bytesOf(9), { ...OPTIONS, depth: 2 }).then(() => settled.push('resolved'))
        await new Promise((resolve) => setTimeout(resolve, 12))
        expect(settled).toEqual([])
        await done
        expect(events.indexOf('commit@8 end')).toBeGreaterThan(-1)
        expect(settled).toEqual(['resolved'])
    })

    test('startMs is taken before the first frame is encoded', async () => {
        install(createChannel())
        mockCommands()
        const order: string[] = []
        let tick = 1000
        vi.spyOn(performance, 'now').mockImplementation(() => {
            order.push('now')
            return tick++
        })
        encodeSpy.onEncode = () => {
            order.push('encode')
        }
        const result = await writeStaged('modeldata/risu-1696-w', bytesOf(3), { ...OPTIONS, depth: 1 })
        expect(order[0]).toBe('now')
        expect(order.indexOf('now')).toBeLessThan(order.indexOf('encode'))
        expect(result.startMs).toBe(1000)
    })

    test('a refused frame aborts the write, sends no later commit, and rethrows', async () => {
        const fake = createChannel((frame, index) => ({ seq: frameField(frame).seq, status: index === 1 ? -9 : 0 }))
        install(fake)
        const log = mockCommands()
        await expect(writeStaged('modeldata/risu-1696-w', bytesOf(20), { ...OPTIONS, depth: 1 })).rejects.toMatchObject({ status: -9 })
        const id = frameField(fake.frames[0]).id
        expect(log.calls.filter(({ command }) => command === 'stage_commit_chunk')).toHaveLength(1)
        expect(log.calls[log.calls.length - 1]).toEqual({ command: 'abort_chunked', args: { key: 'modeldata/risu-1696-w', id } })
    })

    test('a failed commit aborts the write and rethrows the commit error', async () => {
        const fake = createChannel()
        install(fake)
        const log = mockCommands(0, (args) => (args.offset === 8 ? new Error('disk full') : { flushed: true }))
        await expect(writeStaged('modeldata/risu-1696-w', bytesOf(20), { ...OPTIONS, depth: 1 })).rejects.toThrow('disk full')
        const id = frameField(fake.frames[0]).id
        expect(log.calls[log.calls.length - 1]).toEqual({ command: 'abort_chunked', args: { key: 'modeldata/risu-1696-w', id } })
        expect(fake.frames).toHaveLength(2)
    })

    test('the flush answer is the AND of every commit', async () => {
        install(createChannel())
        mockCommands(0, (args) => ({ flushed: args.offset !== 8 }))
        const result = await writeStaged('modeldata/risu-1696-w', bytesOf(20), { ...OPTIONS, depth: 1 })
        expect(result.flushed).toBe(false)
    })

    test('a write never reads or writes the database', async () => {
        install(createChannel())
        const log = mockCommands()
        await writeStaged('modeldata/risu-1696-w', bytesOf(9), { ...OPTIONS, depth: 1 })
        expect(new Set(log.calls.map(({ command }) => command))).toEqual(new Set(['stage_commit_chunk']))
    })
})

describe('the other primitives', () => {
    test('abort and the status helpers invoke their commands', async () => {
        const log = mockCommands()
        await abort('modeldata/k', ID)
        await stageStatus()
        expect(log.calls).toEqual([
            { command: 'abort_chunked', args: { key: 'modeldata/k', id: ID } },
            { command: 'measure_stage_status', args: {} },
        ])
    })

    test('newWriteId is 16 lowercase hex digits and differs between calls', () => {
        const first = newWriteId()
        expect(first).toMatch(/^[0-9a-f]{16}$/)
        expect(newWriteId()).not.toBe(first)
    })

    test('the frame sampler reports the largest gap and the frame count, and an unstarted sampler reports zero', () => {
        expect(rafStop()).toEqual({ maxGapMs: 0, frames: 0 })
        let callback: FrameRequestCallback | undefined
        vi.stubGlobal('requestAnimationFrame', (next: FrameRequestCallback) => {
            callback = next
            return 1
        })
        vi.stubGlobal('cancelAnimationFrame', () => undefined)
        vi.spyOn(performance, 'now').mockReturnValue(100)
        rafStart()
        for (const now of [116, 133, 233, 250]) {
            callback?.(now)
        }
        expect(rafStop()).toEqual({ maxGapMs: 100, frames: 4 })
        vi.unstubAllGlobals()
    })

    test('installStageBench puts the primitives on the target under the marker name', () => {
        const target: { __risuStageBench?: Record<string, unknown> } = {}
        const handle = installStageBench(target)
        expect(target.__risuStageBench).toBe(handle)
        expect(Object.keys(handle).sort()).toEqual(['abort', 'binaryStageState', 'commit', 'commitBatch', 'commitStore2Batch', 'forceBase64ForMeasure', 'heldAckSeqs', 'holdAcks', 'newWriteId', 'observe', 'putReset', 'putStatus', 'rafStart', 'rafStop', 'releaseAcks', 'stage', 'stageStatus', 'store2PutStats', 'writeAssetBatch', 'writeProduction', 'writeStaged', 'writeStore2Batch'])
    })
})

describe('the asset batch primitives', () => {
    const MIB = 1024 * 1024

    /** Answers `stage_commit_assets_batch` with one outcome per entry and records every invoke. */
    function mockBatchCommands(): Array<{ command: string, args: Record<string, unknown> }> {
        const calls: Array<{ command: string, args: Record<string, unknown> }> = []
        invokeMock.mockImplementation(async (command, args = {}) => {
            calls.push({ command, args })
            if (command === 'stage_commit_assets_batch') {
                events.push('commit')
                return [{ k: 'ok' }, { k: 'ok' }]
            }
            return {}
        })
        return calls
    }

    test('commitBatch sends exactly the id and the length and frees the slot the stage took', async () => {
        const calls = mockBatchCommands()
        install(createChannel())
        await stage(ID, 0, bytesOf(5), 1000)
        expect(stageSlotStats()).toMatchObject({ entries: 1, bytes: 5 })
        const result = await commitBatch(ID, 5)
        expect(calls).toEqual([{ command: 'stage_commit_assets_batch', args: { id: ID, length: 5 } }])
        expect(result.outcomes).toEqual([{ k: 'ok' }, { k: 'ok' }])
        expect(result.commitMs).toBeGreaterThanOrEqual(0)
        expect(stageSlotStats()).toMatchObject({ entries: 0, bytes: 0 })
    })

    test('a rejected commitBatch rethrows and still frees the slot', async () => {
        invokeMock.mockImplementation(async () => {
            throw 'no staged chunk for this write id and offset'
        })
        install(createChannel())
        await stage(ID, 0, bytesOf(5), 1000)
        await expect(commitBatch(ID, 5)).rejects.toBe('no staged chunk for this write id and offset')
        expect(stageSlotStats()).toMatchObject({ entries: 0, bytes: 0 })
    })

    test('writeAssetBatch is the production route: one frame, one commit, and the observer hooks run in order', async () => {
        const calls = mockBatchCommands()
        const fake = createChannel()
        install(fake)
        observe({
            afterFramePost: () => { events.push('afterFramePost') },
            onFrameAcked: () => { events.push('onFrameAcked') },
            beforeCommit: () => { events.push('beforeCommit') },
            onCommitAnswered: () => { events.push('onCommitAnswered') },
        })
        const entries = [0, 1].map((i) => ({ key: `assets/bench-${i}`, data: bytesOf(MIB) }))
        const results = await writeAssetBatch(entries, 8 * MIB - 256 * 1024)
        observe(null)
        expect(results).toEqual([{ k: 'ok' }, { k: 'ok' }])
        expect(fake.frames).toHaveLength(1)
        expect(calls.map(({ command }) => command)).toEqual(['stage_commit_assets_batch'])
        expect(calls[0].args).toEqual({ id: frameField(fake.frames[0]).id, length: frameField(fake.frames[0]).length })
        expect(events).toEqual(['post@0', 'afterFramePost', 'ack@0', 'onFrameAcked', 'beforeCommit', 'commit', 'onCommitAnswered'])
    })
})

describe('the store2 batch primitives', () => {
    const unitsOf = (count: number): Array<{ key: string, bytes: Uint8Array }> =>
        Array.from({ length: count }, (_, i) => ({ key: `store2/bench-${i}`, bytes: bytesOf(16 + i) }))

    function mockStore2Commands(): Array<{ command: string, args: Record<string, unknown> }> {
        const calls: Array<{ command: string, args: Record<string, unknown> }> = []
        invokeMock.mockImplementation(async (command, args = {}) => {
            calls.push({ command, args })
            if (command === 'stage_commit_store2_units' || command === 'put_store2_units_b64') {
                return [{ k: 'ok', flushed: true }, { k: 'ok', flushed: true }]
            }
            return {}
        })
        return calls
    }

    test('commitStore2Batch sends exactly the id and the length to the store2 command and frees the slot the stage took', async () => {
        const calls = mockStore2Commands()
        install(createChannel())
        await stage(ID, 0, bytesOf(5), 1000)
        expect(stageSlotStats()).toMatchObject({ entries: 1, bytes: 5 })
        const result = await commitStore2Batch(ID, 5)
        expect(calls).toEqual([{ command: 'stage_commit_store2_units', args: { id: ID, length: 5 } }])
        expect(result.outcomes).toEqual([{ k: 'ok', flushed: true }, { k: 'ok', flushed: true }])
        expect(stageSlotStats()).toMatchObject({ entries: 0, bytes: 0 })
    })

    test('a rejected commitStore2Batch rethrows and still frees the slot', async () => {
        invokeMock.mockImplementation(async () => {
            throw 'no staged chunk for this write id and offset'
        })
        install(createChannel())
        await stage(ID, 0, bytesOf(5), 1000)
        await expect(commitStore2Batch(ID, 5)).rejects.toBe('no staged chunk for this write id and offset')
        expect(stageSlotStats()).toMatchObject({ entries: 0, bytes: 0 })
    })

    test('writeStore2Batch is the production route: one frame, one store2 commit, and the staged count follows', async () => {
        const calls = mockStore2Commands()
        const fake = createChannel()
        install(fake)
        const before = store2PutStats()?.staged ?? 0
        const results = await writeStore2Batch(unitsOf(2))
        expect(results).toEqual([{ k: 'ok', flushed: true }, { k: 'ok', flushed: true }])
        expect(fake.frames).toHaveLength(1)
        expect(calls.map(({ command }) => command)).toEqual(['stage_commit_store2_units'])
        expect(calls[0].args).toEqual({ id: frameField(fake.frames[0]).id, length: frameField(fake.frames[0]).length })
        expect((store2PutStats()?.staged ?? 0) - before).toBe(1)
    })

    test('writeStore2Batch refuses a key outside store2/ before anything is sent', async () => {
        const calls = mockStore2Commands()
        const fake = createChannel()
        install(fake)
        await expect(writeStore2Batch([{ key: 'assets/x', bytes: bytesOf(1) }])).rejects.toThrow('store2 units only')
        expect(fake.frames).toHaveLength(0)
        expect(calls).toEqual([])
    })
})

describe('the bench stage budget', () => {
    test('a staged frame holds a budget slot until its commit settles, and a drop call frees it too', async () => {
        install(createChannel())
        mockCommands()
        await stage(ID, 0, bytesOf(3), 1000)
        expect(stageSlotStats()).toMatchObject({ entries: 1, bytes: 3 })
        await commit('modeldata/k', ID, 0, 3, true, false)
        expect(stageSlotStats()).toMatchObject({ entries: 0, bytes: 0 })

        await stage(ID, 4096, bytesOf(5), 1000)
        expect(stageSlotStats()).toMatchObject({ entries: 1, bytes: 5 })
        await abort('modeldata/k', ID)
        expect(stageSlotStats()).toMatchObject({ entries: 0, bytes: 0 })
    })
})
