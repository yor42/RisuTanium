/**
 * The deflate stream of descriptor-form `.rtb` entries over the block worker (`drive/rtbStreamDeflate.ts`, the
 * `deflateStream` op of `drive/rtbBlockWorker.ts`, the `streamDeflate` seam of `Zip64Writer`).
 *
 * Labels. T1, T2: handler tests (T1 is a compatibility guard on bytes; the op is new, so on a base the handler answers an
 * error reply). T3, T11: byte guards plus routing assertions that fail on a base which ignores `streamDeflate` (the probe
 * records main-thread `Deflate.push` calls). T4, T5, T5-F1, T6, T7, T8, T9: new behaviour. Failures are injected through
 * the fake worker, which runs the real handler, and through a stub `StreamCore` over the real handler. Every file the
 * writer produces is compared with the file the writer produces without the seam, and with fflate's own stream.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { inflateSync } from 'fflate'
import { Zip64Writer, type DeflateLevel, type StreamDeflaterFactory, type ZipPiece, type ZipSink } from 'src/ts/drive/rtb/zip64Writer'
import { ExportCancelToken, ExportCancelledError } from 'src/ts/exportCancel'
import { createBlockDeflater, type BlockDeflaterHandle, type BlockDeflaterOptions } from 'src/ts/drive/rtbBlockClient'
import { createStreamDeflater, type StreamCore } from 'src/ts/drive/rtbStreamDeflate'
import { createBlockHandler, type BlockReply } from 'src/ts/drive/rtbBlockWorker'
import { installFakeBlockWorker, type FakeBlockController, type FakeBlockOptions } from 'src/ts/drive/tests/fakeBlockWorker'

const probe = vi.hoisted(() => ({ inWorker: (): boolean => false, mainPushes: 0 }))
vi.mock('fflate', async (importOriginal) => {
    const actual = await importOriginal<typeof import('fflate')>()
    class CountingDeflate extends actual.Deflate {
        push(chunk: Uint8Array, final?: boolean): void {
            if (!probe.inWorker()) {
                probe.mainPushes += 1
            }
            super.push(chunk, final)
        }
    }
    return { ...actual, Deflate: CountingDeflate }
})
vi.mock(import('src/ts/alert'), () => ({
    alertClear: vi.fn(),
    alertWait: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return { alertStore: writable(null) } as unknown as typeof import('src/ts/stores.svelte')
})
const { Deflate: ReferenceDeflate } = await vi.importActual<typeof import('fflate')>('fflate')

const CREATED = Date.UTC(2023, 4, 17, 13, 45, 31)
const MIB = 1024 * 1024

class CollectingSink implements ZipSink {
    readonly chunks: Uint8Array[] = []
    inFlight = false
    overlaps = 0
    constructor(private readonly delay = 0) { }
    async write(chunk: Uint8Array): Promise<void> {
        if (this.inFlight) {
            this.overlaps++
            throw new Error('a write started before the previous one finished')
        }
        this.inFlight = true
        this.chunks.push(chunk.slice())
        await new Promise<void>((resolve) => setTimeout(resolve, this.delay))
        this.inFlight = false
    }
    bytes(): Uint8Array {
        return concat(this.chunks)
    }
}

function concat(chunks: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0))
    let at = 0
    for (const chunk of chunks) {
        out.set(chunk, at)
        at += chunk.length
    }
    return out
}

function texty(length: number): Uint8Array {
    return new TextEncoder().encode('lorem ipsum dolor sit amet, '.repeat(Math.ceil(length / 28)).slice(0, length))
}

/** Seeded pieces of `min` to `max` bytes, compressible but not constant. */
function seededPieces(count: number, min: number, max: number, seed = 12345): Uint8Array[] {
    let state = seed
    const next = () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        return state
    }
    const words = ['alpha', 'beta', 'gamma', 'delta', '{"k":', '"v":', '\n', ' ', 'iris', '0123']
    const pieces: Uint8Array[] = []
    for (let i = 0; i < count; i++) {
        const length = min + (next() % (max - min + 1))
        let text = ''
        while (text.length < length) {
            text += words[next() % words.length]
        }
        pieces.push(new TextEncoder().encode(text.slice(0, length)))
    }
    return pieces
}

function total(pieces: Uint8Array[]): number {
    return pieces.reduce((sum, piece) => sum + piece.length, 0)
}

/** fflate's stream, pushed piece by piece and closed with an empty final push: the bytes the page produced before. */
function reference(pieces: Uint8Array[], level: DeflateLevel): Uint8Array {
    const out: Uint8Array[] = []
    const deflater = new ReferenceDeflate({ level })
    deflater.ondata = (chunk) => {
        out.push(chunk)
    }
    for (const piece of pieces) {
        deflater.push(piece)
    }
    deflater.push(new Uint8Array(0), true)
    return concat(out)
}

async function* source(pieces: ZipPiece[], between?: (index: number) => void): AsyncGenerator<ZipPiece> {
    for (const [index, piece] of pieces.entries()) {
        between?.(index)
        yield piece
    }
}

interface Written {
    bytes: Uint8Array
    sink: CollectingSink
}

async function writeEntry(
    pieces: ZipPiece[],
    options: { streamDeflate?: StreamDeflaterFactory, level?: DeflateLevel, delay?: number, between?: (index: number) => void } = {},
): Promise<Written> {
    const sink = new CollectingSink(options.delay ?? 0)
    const writer = new Zip64Writer({ sink, createdAt: CREATED, streamDeflate: options.streamDeflate, deflateLevel: options.level })
    await writer.addStreamed('e', 8, source(pieces, options.between), null)
    await writer.finish()
    return { bytes: sink.bytes(), sink }
}

/** The raw deflate body of the single entry `e`, read from its local header to the end of its deflate stream. */
function entryBody(file: Uint8Array): Uint8Array {
    const dv = new DataView(file.buffer, file.byteOffset, file.byteLength)
    const start = 30 + dv.getUint16(26, true) + dv.getUint16(28, true)
    return file.subarray(start)
}

let controller: FakeBlockController | null = null
let handles: BlockDeflaterHandle[] = []

function install(options: FakeBlockOptions = {}): FakeBlockController {
    controller = installFakeBlockWorker(options)
    const installed = controller
    probe.inWorker = () => installed.inWorker()
    return installed
}

function handle(options: BlockDeflaterOptions = {}): BlockDeflaterHandle {
    const made = createBlockDeflater({ minBytes: 1, streamBatchBytes: 64 * 1024, ...options })
    handles.push(made)
    return made
}

afterEach(() => {
    for (const made of handles) {
        made.terminate()
    }
    handles = []
    controller?.uninstall()
    controller = null
    probe.inWorker = () => false
    probe.mainPushes = 0
})

function mainFile(pieces: ZipPiece[], level?: DeflateLevel): Promise<Written> {
    return writeEntry(pieces, { level })
}

function same(a: Uint8Array, b: Uint8Array): void {
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true)
}

describe('T1 the handler\'s deflateStream parts equal the reference stream', () => {
    function run(pieces: Uint8Array[], level: DeflateLevel, cutsPerRequest: number[][]): Uint8Array {
        const handler = createBlockHandler()
        const out: Uint8Array[] = []
        let at = 0
        for (const [index, cuts] of cutsPerRequest.entries()) {
            const bytes = concat(pieces.slice(at, at + cuts.length))
            at += cuts.length
            const reply = handler({ op: 'deflateStream', id: index + 1, session: 7, level, bytes, cuts, end: index === cutsPerRequest.length - 1 }) as BlockReply
            if (!('ended' in reply)) {
                throw new Error('not a stream reply')
            }
            out.push(...reply.parts)
        }
        return concat(out)
    }

    for (const level of [0, 1, 6, 9] as const) {
        test(`level ${level}: arbitrary cuts, empty pieces and a split request sequence`, () => {
            const pieces = [...seededPieces(400, 1, 300), new Uint8Array(0), ...seededPieces(50, 5000, 9000, 9), new Uint8Array(0)]
            const split = [pieces.slice(0, 100), pieces.slice(100, 101), pieces.slice(101)].map((group) => group.map((piece) => piece.length))
            same(run(pieces, level, split), reference(pieces, level))
        })
    }

    test('one request that is the whole body and ends at once (the held body)', () => {
        const body = texty(17 * MIB + 9000)
        same(run([body], 1, [[body.length]]), reference([body], 1))
    })

    test('a body of exactly 16 MiB plus 20000 bytes keeps the final push apart from the last piece', () => {
        const body = texty(16 * MIB + 20000)
        same(run([body], 1, [[body.length]]), reference([body], 1))
    })
})

describe('T2 the handler validates deflateStream requests', () => {
    const base = { op: 'deflateStream', id: 1, session: 1, level: 1, bytes: new Uint8Array(4), cuts: [4], end: false }

    test('a cut sum mismatch, a negative cut, a fractional cut and a bad level get an error reply', () => {
        const handler = createBlockHandler()
        for (const bad of [{ cuts: [3] }, { cuts: [5] }, { cuts: [-1, 5] }, { cuts: [1.5, 2.5] }, { level: 10 }, { end: 'no' }, { session: 1.5 }]) {
            expect(handler({ ...base, bytes: new Uint8Array(4), ...bad })).toEqual({ id: 1, error: 'malformed block message' })
        }
    })

    test('a level change in the middle of a session gets an error reply and the state is dropped', () => {
        const handler = createBlockHandler()
        expect('parts' in (handler({ ...base, bytes: new Uint8Array(4) }) as object)).toBe(true)
        expect('error' in (handler({ ...base, bytes: new Uint8Array(4), level: 6 }) as object)).toBe(true)
        // The dropped session starts afresh at the new level.
        expect('parts' in (handler({ ...base, bytes: new Uint8Array(4), level: 6 }) as object)).toBe(true)
    })

    test('the end op drops the state: the session may restart at another level', () => {
        const handler = createBlockHandler()
        handler({ ...base, bytes: new Uint8Array(4) })
        expect(handler({ op: 'end', session: 1 })).toBeNull()
        expect('parts' in (handler({ ...base, bytes: new Uint8Array(4), level: 6 }) as object)).toBe(true)
    })

    test('after end: true the session is gone, so a new request at another level gets an ordinary reply', () => {
        const handler = createBlockHandler()
        handler({ ...base, bytes: new Uint8Array(4), end: true })
        const reply = handler({ ...base, bytes: new Uint8Array(4), level: 6 }) as object
        expect('parts' in reply && !('error' in reply)).toBe(true)
    })
})

describe('T3 the driver\'s file equals the writer\'s own, with no deflate on the calling thread', () => {
    const T = 64 * 1024
    const patterns: Record<string, () => Uint8Array[]> = {
        'P2 300 KiB single': () => [texty(300 * 1024)],
        'P3 5k seeded small pieces': () => seededPieces(5000, 7, 120),
        'P4 empty pieces leading, interleaved and trailing': () => {
            const small = seededPieces(3000, 10, 200, 3)
            return [new Uint8Array(0), new Uint8Array(0), ...small.flatMap((piece, i) => (i % 7 === 0 ? [piece, new Uint8Array(0)] : [piece])), new Uint8Array(0)]
        },
        'P5 pieces of T-1, T, T+1 and 2T': () => [T - 1, T, T + 1, 2 * T, T - 1, T + 1].map((length) => texty(length)),
        'P6 one 400 KiB piece among tiny ones': () => [...seededPieces(50, 5, 40, 5), texty(400 * 1024), ...seededPieces(50, 5, 40, 6)],
    }
    for (const [name, make] of Object.entries(patterns)) {
        for (const level of [0, 1, 6, 9] as const) {
            if ((level === 0 || level === 6 || level === 9) && !name.startsWith('P3') && !name.startsWith('P4')) {
                continue
            }
            test(`${name}, level ${level}`, async () => {
                const pieces = make()
                const baseline = await mainFile(pieces, level)
                const fake = install()
                const made = handle()
                probe.mainPushes = 0
                const seamed = await writeEntry(pieces, { streamDeflate: made.stream, level })
                expect(probe.mainPushes).toBe(0)
                expect(fake.streamJobs()).toBeGreaterThan(0)
                same(seamed.bytes, baseline.bytes)
                expect(inflateSync(entryBody(seamed.bytes)).length).toBe(total(pieces))
                expect(made.stats().streamWorker).toBe(1)
            })
        }
    }

    test('P1 held body of 17 MiB, +9000 and +20000: one round trip, no main push, no size cap', async () => {
        for (const extra of [0, 9000, 20000]) {
            const body = texty(17 * MIB + extra)
            const copy = body.slice()
            const baseline = await mainFile([body])
            const fake = install()
            const made = createBlockDeflater({})
            handles.push(made)
            probe.mainPushes = 0
            const seamed = await writeEntry([body], { streamDeflate: made.stream })
            expect(probe.mainPushes).toBe(0)
            expect(fake.streamPosts.length).toBe(1)
            expect(fake.streamPosts[0].end).toBe(true)
            expect(fake.streamPosts[0].bufferBytes).toBe(fake.streamPosts[0].length)
            same(seamed.bytes, baseline.bytes)
            // The caller's body is intact and not detached.
            expect(body.byteLength).toBe(copy.length)
            same(body, copy)
            made.terminate()
            fake.uninstall()
        }
    })

    test('P7 a fill piece between byte pieces', async () => {
        const pieces: ZipPiece[] = [texty(1000), { fillByte: 0x61, length: 2.5 * MIB }, texty(2000)]
        const asBytes = (): Uint8Array[] => [pieces[0] as Uint8Array, new Uint8Array(1 * MIB).fill(0x61), new Uint8Array(1 * MIB).fill(0x61), new Uint8Array(0.5 * MIB).fill(0x61), pieces[2] as Uint8Array]
        const baseline = await mainFile(pieces)
        install()
        const made = handle()
        probe.mainPushes = 0
        const seamed = await writeEntry(pieces, { streamDeflate: made.stream })
        expect(probe.mainPushes).toBe(0)
        same(seamed.bytes, baseline.bytes)
        const expected = reference(asBytes(), 1)
        same(entryBody(seamed.bytes).subarray(0, expected.length), expected)
    })

    test('P8 an empty body stays on the calling thread without a spawn', async () => {
        const fake = install()
        const made = handle()
        const baseline = await mainFile([])
        const seamed = await writeEntry([], { streamDeflate: made.stream })
        same(seamed.bytes, baseline.bytes)
        expect(fake.spawns()).toBe(0)
        expect(made.stats().streamMain).toBe(1)
    })
})

describe('T4 round trips', () => {
    test('P3 at a 64 KiB batch: at most ceil(total/T)+1 posts, every non-final post at least T', async () => {
        const T = 64 * 1024
        const pieces = seededPieces(5000, 7, 120)
        const fake = install()
        const made = handle({ streamBatchBytes: T })
        await writeEntry(pieces, { streamDeflate: made.stream })
        const posts = fake.streamPosts
        expect(posts.length).toBeLessThanOrEqual(Math.ceil(total(pieces) / T) + 1)
        expect(posts.length).toBeGreaterThanOrEqual(4)
        for (const post of posts.slice(0, -1)) {
            expect(post.length).toBeGreaterThanOrEqual(T)
            expect(post.end).toBe(false)
        }
        expect(posts[posts.length - 1].end).toBe(true)
    })

    test('a body of a few pieces under the default batch posts once, with end', async () => {
        const fake = install()
        const made = createBlockDeflater({ minBytes: 1 })
        handles.push(made)
        await writeEntry([texty(MIB / 2), texty(MIB / 4)], { streamDeflate: made.stream })
        // One piece of lookahead: the first piece is held until the second arrives, and the batch threshold is met by the
        // time the entry ends.
        expect(fake.streamPosts.map((post) => post.end)).toEqual([true])
    })
})

describe('T5 every worker failure ends silently on the calling thread with identical bytes', () => {
    const kinds: { name: string, options: (failFrom: number) => FakeBlockOptions }[] = [
        { name: 'error event', options: (failFrom) => ({ failure: 'error', failFrom }) },
        { name: 'messageerror event', options: (failFrom) => ({ failure: 'messageerror', failFrom }) },
        { name: 'silent worker with a timeout', options: (failFrom) => ({ failure: 'silent', failFrom }) },
        { name: 'error reply', options: (failFrom) => ({ failure: 'errorReply', failFrom }) },
        { name: 'malformed parts', options: (failFrom) => ({ failure: { malformed: 'parts' }, failFrom }) },
        { name: 'malformed id', options: (failFrom) => ({ failure: { malformed: 'id' }, failFrom }) },
        { name: 'ended flipped', options: (failFrom) => ({ failure: 'falseEnded', failFrom }) },
        { name: 'ended malformed', options: (failFrom) => ({ failure: { malformed: 'ended' }, failFrom }) },
        { name: 'false negative', options: (failFrom) => ({ failure: 'falseNegative', failFrom }) },
        { name: 'post throws', options: (failFrom) => ({ postThrowsAt: failFrom }) },
    ]
    const pieces = seededPieces(5000, 7, 120)
    // The number of batches of P3 at a 64 KiB threshold, measured on a clean run.
    const batches = Math.ceil(total(pieces) / (64 * 1024))

    for (const kind of kinds) {
        for (const failFrom of [1, 2, batches]) {
            test(`${kind.name}, from batch ${failFrom === batches ? 'last' : failFrom}`, async () => {
                const baseline = await mainFile(pieces)
                const fake = install(kind.options(failFrom))
                const made = handle({ timeoutMs: kind.name.startsWith('silent') ? 40 : undefined })
                const seamed = await writeEntry(pieces, { streamDeflate: made.stream })
                same(seamed.bytes, baseline.bytes)
                expect(made.stats().streamMain).toBe(1)
                expect(fake.terminations()).toBe(fake.spawns())
                expect(fake.openSessions()).toBe(0)
                // A second entry goes to the calling thread without a new spawn.
                const spawns = fake.spawns()
                await writeEntry(pieces.slice(0, 2000), { streamDeflate: made.stream })
                expect(fake.spawns()).toBe(spawns)
            })
        }
    }

    test('a worker that cannot be built: the entry runs on the calling thread', async () => {
        const baseline = await mainFile(pieces)
        install({ throwOnSpawn: true })
        const made = handle()
        const seamed = await writeEntry(pieces, { streamDeflate: made.stream })
        same(seamed.bytes, baseline.bytes)
        expect(made.stats().streamMain).toBe(1)
    })

    test('hidden at open: the entry runs on the calling thread without a spawn, and a visible entry may use the worker', async () => {
        const fake = install()
        let frozen = true
        const made = handle({ freeze: { frozen: () => frozen, onChange: () => () => undefined } })
        const baseline = await mainFile(pieces)
        same((await writeEntry(pieces, { streamDeflate: made.stream })).bytes, baseline.bytes)
        expect(fake.spawns()).toBe(0)
        frozen = false
        same((await writeEntry(pieces, { streamDeflate: made.stream })).bytes, baseline.bytes)
        expect(fake.spawns()).toBe(1)
        expect(made.stats()).toMatchObject({ streamMain: 1, streamWorker: 1 })
    })

    test('the page turns hidden between two batches: the entry finishes on the calling thread and no stream batch is counted as main', async () => {
        const fake = install()
        let frozen = false
        let notify: () => void = () => undefined
        const made = handle({ freeze: { frozen: () => frozen, onChange: (callback) => { notify = callback; return () => undefined } } })
        const baseline = await mainFile(pieces)
        const seamed = await writeEntry(pieces, {
            streamDeflate: made.stream,
            between: (index) => {
                if (index === 3000) {
                    frozen = true
                    notify()
                }
            },
        })
        same(seamed.bytes, baseline.bytes)
        expect(made.stats().streamMain).toBe(1)
        expect(made.stats().main).toBe(0)
        expect(made.stats().worker).toBe(0)
        expect(fake.terminations()).toBe(1)
    })
})

describe('T5-F1 a failure on a non-final batch followed by more pieces writes every later piece exactly once', () => {
    const pieces = seededPieces(5000, 7, 120)

    test('failed post of batch 2', async () => {
        const baseline = await mainFile(pieces)
        install({ failure: 'errorReply', failFrom: 2 })
        const made = handle()
        const seamed = await writeEntry(pieces, { streamDeflate: made.stream })
        same(seamed.bytes, baseline.bytes)
        expect(Buffer.from(inflateSync(entryBody(seamed.bytes))).equals(Buffer.from(concat(pieces)))).toBe(true)
    })

    test('refused open after a latch: pieces following the first send are not lost', async () => {
        const baseline = await mainFile(pieces)
        install()
        const made = handle()
        // A client that refuses the open: the first send hands the batch to the calling thread, and more pieces follow.
        const core: StreamCore = { openDeflateStream: () => null, deflateStream: async () => null, endSession: () => undefined }
        const stream = createStreamDeflater(core, { batchBytes: 64 * 1024 })
        const seamed = await writeEntry(pieces, { streamDeflate: stream })
        same(seamed.bytes, baseline.bytes)
        expect(Buffer.from(inflateSync(entryBody(seamed.bytes))).equals(Buffer.from(concat(pieces)))).toBe(true)
        expect(made.stats().streamMain ?? 0).toBe(0)
    })
})

/** A stub core over the real handler that corrupts the first part of batch 1 and returns null at batch 3. */
function corruptingCore(): StreamCore {
    const handler = createBlockHandler()
    let batch = 0
    return {
        openDeflateStream: () => 1,
        deflateStream: async (session, level, pieces, end) => {
            batch += 1
            if (batch === 3) {
                return null
            }
            const reply = handler({ op: 'deflateStream', id: batch, session, level, bytes: concat(pieces), cuts: pieces.map((piece) => piece.length), end }) as BlockReply
            if (!('ended' in reply)) {
                return null
            }
            if (batch === 1) {
                const first = reply.parts[0].slice()
                first[first.length >> 1] ^= 0xFF
                return [first, ...reply.parts.slice(1)]
            }
            return reply.parts
        },
        endSession: () => undefined,
    }
}

describe('T6 a replay that does not reproduce the written prefix fails the writer', () => {
    test('the writer rejects, writes no descriptor after the corrupted parts, and rejects every later call', async () => {
        const pieces = seededPieces(5000, 7, 120)
        const sink = new CollectingSink()
        const writer = new Zip64Writer({ sink, createdAt: CREATED, streamDeflate: createStreamDeflater(corruptingCore(), { batchBytes: 64 * 1024 }) })
        const failed = await writer.addStreamed('e', 8, source(pieces), null).then(() => null, (error: unknown) => error)
        expect(failed).toBeInstanceOf(Error)
        const written = sink.bytes()
        let descriptors = 0
        for (let i = 0; i + 3 < written.length; i++) {
            if (written[i] === 0x50 && written[i + 1] === 0x4B && written[i + 2] === 0x07 && written[i + 3] === 0x08) {
                descriptors += 1
            }
        }
        expect(descriptors).toBe(0)
        const later = await writer.addBuffered('x', 0, new Uint8Array(1), 1).then(() => null, (error: unknown) => error)
        expect(later).toBe(failed)
    })

    test('the same replay with an unchanged prefix does not throw (the check does not fire on identical bytes)', async () => {
        const pieces = seededPieces(5000, 7, 120)
        const baseline = await mainFile(pieces)
        const handler = createBlockHandler()
        let batch = 0
        const core: StreamCore = {
            openDeflateStream: () => 1,
            deflateStream: async (session, level, group, end) => {
                batch += 1
                if (batch === 3) {
                    return null
                }
                const reply = handler({ op: 'deflateStream', id: batch, session, level, bytes: concat(group), cuts: group.map((piece) => piece.length), end }) as BlockReply
                return 'ended' in reply ? reply.parts : null
            },
            endSession: () => undefined,
        }
        const seamed = await writeEntry(pieces, { streamDeflate: createStreamDeflater(core, { batchBytes: 64 * 1024 }) })
        same(seamed.bytes, baseline.bytes)
    })
})

describe('T7 a cancel stops the stream without a deflate on the calling thread', () => {
    test('while a batch is held in the worker', async () => {
        const fake = install({ policy: 'hold' })
        const token = new ExportCancelToken()
        const made = handle({ cancel: token })
        token.onCancel(() => made.terminate())
        const pieces = seededPieces(5000, 7, 120)
        const sink = new CollectingSink()
        const writer = new Zip64Writer({ sink, createdAt: CREATED, streamDeflate: made.stream })
        const running = writer.addStreamed('e', 8, source(pieces), null).then(() => null, (error: unknown) => error)
        expect(await fake.whenPending(200)).toBe(true)
        probe.mainPushes = 0
        token.cancel()
        expect(await running).toBeInstanceOf(ExportCancelledError)
        expect(probe.mainPushes).toBe(0)
        expect(fake.terminations()).toBe(fake.spawns())
        expect(fake.pendingCount()).toBe(0)
    })

    test('between batches', async () => {
        const fake = install()
        const token = new ExportCancelToken()
        const made = handle({ cancel: token })
        token.onCancel(() => made.terminate())
        const pieces = seededPieces(5000, 7, 120)
        const failed = await writeEntry(pieces, { streamDeflate: made.stream, between: (index) => { if (index === 3600) { token.cancel() } } }).then(() => null, (error: unknown) => error)
        expect(failed).toBeInstanceOf(ExportCancelledError)
        expect(probe.mainPushes).toBe(0)
        expect(fake.terminations()).toBe(fake.spawns())
    })

    test('before the first push', async () => {
        install()
        const token = new ExportCancelToken()
        const made = handle({ cancel: token })
        token.cancel()
        const failed = await writeEntry([texty(100)], { streamDeflate: made.stream }).then(() => null, (error: unknown) => error)
        expect(failed).toBeInstanceOf(ExportCancelledError)
        expect(probe.mainPushes).toBe(0)
    })
})

describe('T8 emits never overlap', () => {
    test('a slow sink across at least 5 batches, and through a replay', async () => {
        const pieces = seededPieces(8000, 7, 120)
        install()
        const clean = await writeEntry(pieces, { streamDeflate: handle().stream, delay: 2 })
        expect(clean.sink.overlaps).toBe(0)
        expect(controller?.streamPosts.length).toBeGreaterThanOrEqual(5)
        controller?.uninstall()
        install({ failure: 'errorReply', failFrom: 3 })
        const replayed = await writeEntry(pieces, { streamDeflate: handle().stream, delay: 2 })
        expect(replayed.sink.overlaps).toBe(0)
        same(replayed.bytes, clean.bytes)
    })
})

describe('T9 every exit of an entry ends its worker session', () => {
    test('a source that throws mid-entry leaves no session and the writer is usable', async () => {
        const fake = install()
        const made = handle()
        const pieces = seededPieces(8000, 7, 120)
        async function* failing(): AsyncGenerator<ZipPiece> {
            for (const [index, piece] of pieces.entries()) {
                if (index === 6000) {
                    throw new Error('source failed')
                }
                yield piece
            }
        }
        const sink = new CollectingSink()
        const writer = new Zip64Writer({ sink, createdAt: CREATED, streamDeflate: made.stream })
        const outcome = await writer.addStreamedOrAbandon('a', 8, failing(), null)
        expect(outcome.abandoned).toBe(true)
        expect(fake.streamJobs()).toBeGreaterThan(0)
        expect(fake.openSessions()).toBe(0)
        await writer.addStreamed('b', 8, source(pieces.slice(0, 500)), null)
        await writer.finish()
        expect(fake.openSessions()).toBe(0)
    })

    test('a sink that fails mid-entry leaves no session', async () => {
        const fake = install()
        const made = handle()
        let writes = 0
        const sink: ZipSink = { write: () => { writes += 1; if (writes > 8) { throw new Error('disk full') } } }
        const writer = new Zip64Writer({ sink, createdAt: CREATED, streamDeflate: made.stream })
        await expect(writer.addStreamed('e', 8, source(seededPieces(5000, 7, 120)), null)).rejects.toThrow('disk full')
        expect(fake.openSessions()).toBe(0)
    })

    test('a finished entry leaves no session and sends no end message', async () => {
        const fake = install()
        const made = handle()
        await writeEntry(seededPieces(8000, 7, 120), { streamDeflate: made.stream })
        expect(fake.openSessions()).toBe(0)
        expect(fake.sessionEnds()).toBe(0)
    })
})

describe('T11 without streamDeflate nothing changes', () => {
    test('the writer without the option equals the reference stream, and a first batch under minBytes spawns nothing', async () => {
        const pieces = seededPieces(3000, 7, 120)
        const fake = install()
        const made = createBlockDeflater({ streamBatchBytes: 64 * 1024 })
        handles.push(made)
        const plain = await mainFile(pieces)
        const expected = reference(pieces, 1)
        same(entryBody(plain.bytes).subarray(0, expected.length), expected)
        const small = await writeEntry(pieces, { streamDeflate: made.stream })
        same(small.bytes, plain.bytes)
        expect(fake.spawns()).toBe(0)
    })
})
