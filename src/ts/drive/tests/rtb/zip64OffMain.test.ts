/**
 * The `deflate` seam of `Zip64Writer`: a local-form method-8 body is deflated by an injected async deflater while the
 * writer holds `busy`, so entries are still emitted one at a time and in order, and the bytes equal the writer's own.
 * And `readEntryOffMain`, the reader's twin of that seam: the inflate of a method-8 body runs in a block inflater, and
 * every finding is still `readEntry`'s.
 *
 * Labels: T-W1 is a compatibility guard (bytes equal with and without the seam; it passes on a base that ignores the
 * option). T-W2 and T-W3 are new behaviour: on a base that ignores `deflate` the deflater is never called, so their
 * call and rejection assertions fail. The `readEntryOffMain` tests have no pre-fix base (the function is new), so each
 * is new behaviour. T-R3c builds its damage like the real producer: the writer's own deflate seam returns a body one
 * byte short and the writer sets both sizes and the CRC over the raw data.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { deflateSync } from 'fflate'
import { Zip64Writer, type BlockDeflater, type ZipSink } from 'src/ts/drive/rtb/zip64Writer'
import { RtbCouldNotReadError, type RangeSource } from 'src/ts/drive/rtb/rangeSource'
import { readDirectory, readEntry, readEntryOffMain, type BodySink, type EntryReadResult, type ZipIndex } from 'src/ts/drive/rtb/zip64Reader'
import { CRC32_INIT, crc32Final, crc32Update } from 'src/ts/drive/rtb/crc32Running'
import { createBlockInflater, type BlockInflaterHandle } from 'src/ts/drive/rtbBlockClient'
import { installFakeBlockWorker, type FakeBlockController, type FakeBlockOptions } from 'src/ts/drive/tests/fakeBlockWorker'
import { rangeSourceOfBytes } from './sparseSource'

// Every `Inflate.push` is counted with whether it ran on the calling thread; the fake worker runs the real handler.
const inflateProbe = vi.hoisted(() => ({ inWorker: (): boolean => false, mainPushes: 0 }))
vi.mock('fflate', async (importOriginal) => {
    const actual = await importOriginal<typeof import('fflate')>()
    class CountingInflate extends actual.Inflate {
        push(chunk: Uint8Array, final?: boolean): void {
            if (!inflateProbe.inWorker()) {
                inflateProbe.mainPushes += 1
            }
            super.push(chunk, final)
        }
    }
    return { ...actual, Inflate: CountingInflate }
})
vi.mock(import('src/ts/alert'), () => ({
    alertClear: vi.fn(),
    alertWait: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return { alertStore: writable(null) } as unknown as typeof import('src/ts/stores.svelte')
})
const { Inflate: ReferenceInflate } = await vi.importActual<typeof import('fflate')>('fflate')

const CREATED = Date.UTC(2023, 4, 17, 13, 45, 31)

class CollectingSink implements ZipSink {
    readonly chunks: Uint8Array[] = []
    inFlight = false
    overlaps = 0
    /** Milliseconds each write takes, so a second write can start while the first is still open. */
    constructor(private readonly delay = 0, readonly log: string[] = []) { }
    async write(chunk: Uint8Array): Promise<void> {
        if (this.inFlight) {
            this.overlaps++
            throw new Error('a write started before the previous one finished')
        }
        this.inFlight = true
        this.log.push('write')
        this.chunks.push(chunk.slice())
        await new Promise<void>((resolve) => setTimeout(resolve, this.delay))
        this.inFlight = false
    }
    bytes(): Uint8Array {
        const out = new Uint8Array(this.chunks.reduce((sum, chunk) => sum + chunk.length, 0))
        let at = 0
        for (const chunk of this.chunks) {
            out.set(chunk, at)
            at += chunk.length
        }
        return out
    }
}

function texty(length: number): Uint8Array {
    return new TextEncoder().encode('lorem ipsum dolor sit amet, '.repeat(Math.ceil(length / 28)).slice(0, length))
}

const delayed: BlockDeflater = async (data, level) => {
    await new Promise<void>((resolve) => setTimeout(resolve, 1))
    return deflateSync(data, { level })
}

async function writeAll(bodies: Uint8Array[], deflate?: BlockDeflater, level?: 6): Promise<Uint8Array> {
    const sink = new CollectingSink()
    const writer = new Zip64Writer({ sink, createdAt: CREATED, deflate, deflateLevel: level })
    for (const [index, body] of bodies.entries()) {
        await writer.addBuffered(`e${index}`, 8, body, body.length)
    }
    await writer.finish()
    return sink.bytes()
}

describe('T-W1 the deflate seam gives the writer\'s own bytes', () => {
    const bodies: Record<string, Uint8Array> = {
        empty: new Uint8Array(0),
        'one byte': new Uint8Array([7]),
        '300 KiB': texty(300 * 1024),
        '4 MiB text': texty(4 * 1024 * 1024),
    }
    for (const [name, body] of Object.entries(bodies)) {
        test(`${name}: bytes equal the file written without the seam`, async () => {
            const plain = await writeAll([body])
            const seamed = await writeAll([body], delayed)
            expect(Buffer.from(seamed).equals(Buffer.from(plain))).toBe(true)
        })
    }

    test('(new behaviour) the level reaches the deflater and the bytes still equal the level 6 file', async () => {
        const levels: number[] = []
        const body = texty(300 * 1024)
        const plain = await writeAll([body], undefined, 6)
        const seamed = await writeAll([body], async (data, level) => {
            levels.push(level)
            return deflateSync(data, { level })
        }, 6)
        expect(levels).toEqual([6])
        expect(Buffer.from(seamed).equals(Buffer.from(plain))).toBe(true)
    })

    test('a stored entry never reaches the deflater', async () => {
        let calls = 0
        const sink = new CollectingSink()
        const writer = new Zip64Writer({ sink, createdAt: CREATED, deflate: async (data, level) => { calls++; return deflateSync(data, { level }) } })
        await writer.addBuffered('stored', 0, texty(1000), 1000)
        await writer.finish()
        expect(calls).toBe(0)
    })

    test('a body over the buffer limit takes the descriptor form and never reaches the deflater', async () => {
        let calls = 0
        const counting: BlockDeflater = async (data, level) => {
            calls++
            return deflateSync(data, { level })
        }
        const body = texty(17 * 1024 * 1024)
        const plain = await writeAll([body])
        const seamed = await writeAll([body], counting)
        expect(calls).toBe(0)
        expect(Buffer.from(seamed).equals(Buffer.from(plain))).toBe(true)
    })
})

describe('T-W2 the entry is emitted only after its deflate, and entries do not overlap', () => {
    test('two blocks with a delayed deflater: each header follows its own settled deflate and no write overlaps', async () => {
        const log: string[] = []
        const sink = new CollectingSink(2, log)
        const deflater: BlockDeflater = async (data, level) => {
            log.push('deflate-start')
            await new Promise<void>((resolve) => setTimeout(resolve, 5))
            log.push('deflate-end')
            return deflateSync(data, { level })
        }
        const writer = new Zip64Writer({ sink, createdAt: CREATED, deflate: deflater })
        const first = texty(1000)
        const second = texty(2000)
        await writer.addBuffered('a', 8, first, first.length)
        // The first entry is written completely before its call resolves.
        expect(log.filter((line) => line === 'write').length).toBe(2)
        await writer.addBuffered('b', 8, second, second.length)
        await writer.finish()
        expect(sink.overlaps).toBe(0)
        expect(log.slice(0, 6)).toEqual(['deflate-start', 'deflate-end', 'write', 'write', 'deflate-start', 'deflate-end'])
        expect(log.filter((line) => line === 'deflate-start').length).toBe(2)
    })
})

describe('T-W3 a rejecting deflater fails the writer', () => {
    test('the entry writes nothing and every later call rejects with the same error', async () => {
        const failure = new Error('the export was cancelled')
        const sink = new CollectingSink()
        const writer = new Zip64Writer({ sink, createdAt: CREATED, deflate: async () => { throw failure } })
        const body = texty(1000)
        await expect(writer.addBuffered('a', 8, body, body.length)).rejects.toBe(failure)
        expect(sink.chunks.length).toBe(0)
        await expect(writer.addBuffered('b', 8, body, body.length)).rejects.toBe(failure)
        await expect(writer.finish()).rejects.toBe(failure)
        expect(sink.chunks.length).toBe(0)
    })
})

// ---- readEntryOffMain ----

const MIB = 1024 * 1024

let installed: FakeBlockController | null = null
let handles: BlockInflaterHandle[] = []

afterEach(() => {
    for (const handle of handles) {
        handle.terminate()
    }
    handles = []
    installed?.uninstall()
    installed = null
    inflateProbe.inWorker = () => false
    inflateProbe.mainPushes = 0
})

function fake(options: FakeBlockOptions = {}): FakeBlockController {
    installed = installFakeBlockWorker(options)
    inflateProbe.inWorker = installed.inWorker
    return installed
}

function inflater(): BlockInflaterHandle {
    const handle = createBlockInflater({ minBytes: 0 })
    handles.push(handle)
    return handle
}

/** Seeded pseudo-random base64 text: it compresses to about three quarters of its size, so a long body spans several 1 MiB reads. */
function seededText(length: number): Uint8Array {
    let state = 0x9E3779B9
    const raw = new Uint8Array(Math.ceil((length * 3) / 4))
    for (let i = 0; i < raw.length; i++) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        raw[i] = state >>> 24
    }
    return new TextEncoder().encode(Buffer.from(raw).toString('base64').slice(0, length))
}

interface Packed {
    bytes: Uint8Array
    source: RangeSource
    index: ZipIndex
}

/** A file of the real writer. `cutRaw` names the raw size of the one body whose deflate output loses its last byte. */
async function zipOf(entries: { name: string, body: Uint8Array, method?: 0 | 8 }[], cutRaw?: number): Promise<Packed> {
    const sink = new CollectingSink()
    const writer = new Zip64Writer({
        sink,
        createdAt: CREATED,
        deflate: async (data, level) => {
            const packed = deflateSync(data, { level })
            return data.length === cutRaw ? packed.subarray(0, packed.length - 1) : packed
        },
    })
    for (const entry of entries) {
        await writer.addBuffered(entry.name, entry.method ?? 8, entry.body, entry.body.length)
    }
    await writer.finish()
    const bytes = sink.bytes()
    const source = rangeSourceOfBytes(bytes)
    const walk = await readDirectory(source)
    if (walk.index === undefined || walk.findings.length > 0) {
        throw new Error('the file does not read')
    }
    return { bytes, source, index: walk.index }
}

function u16(bytes: Uint8Array, at: number): number {
    return bytes[at] | (bytes[at + 1] << 8)
}

function compressedBody(packed: Packed, i: number): Uint8Array {
    const entry = packed.index.entry(i)
    const start = entry.offset + 30 + u16(packed.bytes, entry.offset + 26) + u16(packed.bytes, entry.offset + 28)
    return packed.bytes.subarray(start, start + entry.compressedSize)
}

function collector(): { sink: BodySink, whole(): Uint8Array } {
    const parts: Uint8Array[] = []
    return {
        sink: (chunk) => {
            parts.push(chunk.slice())
        },
        whole: () => Buffer.concat(parts),
    }
}

/** Inflates `body` with a push that is not final; the length it yields. */
function yieldedWithoutFinal(body: Uint8Array): number {
    let size = 0
    new ReferenceInflate((chunk) => {
        size += chunk.length
    }).push(body, false)
    return size
}

function eof(body: Uint8Array): () => void {
    return () => new ReferenceInflate(() => undefined).push(body, true)
}

function loggedReads(source: RangeSource, failOn: (offset: number) => boolean = () => false): RangeSource & { count(): number } {
    let count = 0
    return {
        size: source.size,
        async read(offset, length) {
            count += 1
            if (failOn(offset)) {
                throw new RtbCouldNotReadError(`injected short read at ${offset}`, offset, length)
            }
            return await source.read(offset, length)
        },
        count: () => count,
    }
}

describe('T-R3c a body cut by one byte is the same finding with and without the worker', () => {
    // New behaviour (I10): the worker finds the missing end of the stream only because `final` reaches its last slice.
    test.each([
        ['one read', 300 * 1024],
        ['several reads', Math.round(1.6 * MIB)],
    ])('%s', async (label, size) => {
        const text = seededText(size)
        const reads = Math.ceil(compressedBody(await zipOf([{ name: 'u/a', body: text }]), 0).length / MIB)
        const cut = await zipOf([{ name: 'u/a', body: text }], text.length)
        const body = compressedBody(cut, 0)
        // Self-check: the damage is the missing end only, so size and CRC are right and only `final` can see it.
        expect(yieldedWithoutFinal(body)).toBe(text.length)
        expect(eof(body)).toThrow('unexpected EOF')
        expect(label === 'several reads' ? body.length > MIB : body.length <= MIB).toBe(true)

        const expected = await readEntry(cut.source, cut.index, 0, collector().sink)
        expect(expected).toMatchObject({ ok: false, finding: { code: 'inflate' } })
        const controller = fake()
        const got = await readEntryOffMain(cut.source, cut.index, 0, inflater(), () => collector().sink)
        expect(got).toEqual(expected)
        // `final` is set on the read that holds the last compressed byte and on no other.
        expect(controller.inflatePosts.map((post) => post.final)).toEqual(Array.from({ length: reads }, (_, n) => n === reads - 1))
    })
})

describe('the inflate of a good body runs in the worker', () => {
    test.each([
        ['one read', 300 * 1024],
        ['several reads', Math.round(1.6 * MIB)],
    ])('%s: same result and bytes as readEntry, no push on the calling thread', async (_label, size) => {
        const text = seededText(size)
        const packed = await zipOf([{ name: 'u/a', body: text }])
        const main = collector()
        const expected = await readEntry(packed.source, packed.index, 0, main.sink)
        inflateProbe.mainPushes = 0
        const controller = fake()
        const off = collector()
        const got = await readEntryOffMain(packed.source, packed.index, 0, inflater(), () => off.sink)
        expect(got).toEqual(expected)
        expect(got).toEqual({ ok: true, size: text.length })
        expect(Buffer.from(off.whole()).equals(Buffer.from(text))).toBe(true)
        expect(Buffer.from(off.whole()).equals(Buffer.from(main.whole()))).toBe(true)
        expect(inflateProbe.mainPushes).toBe(0)
        expect(controller.inflateJobs()).toBe(Math.ceil(compressedBody(packed, 0).length / MIB))
        expect(controller.openSessions()).toBe(0)
    })

    test('the caller\'s reads equal readEntry\'s: one read per MiB of compressed body', async () => {
        const text = seededText(Math.round(1.6 * MIB))
        const packed = await zipOf([{ name: 'u/a', body: text }])
        const main = loggedReads(packed.source)
        await readEntry(main, packed.index, 0, collector().sink)
        fake()
        const off = loggedReads(packed.source)
        await readEntryOffMain(off, packed.index, 0, inflater(), () => collector().sink)
        // Both read the local header once, then the body in blocks.
        expect(off.count()).toBe(main.count())
    })
})

describe('a worker that answers wrongly or not at all is redone on the calling thread', () => {
    const text = seededText(Math.round(1.6 * MIB))

    test.each<[string, FakeBlockOptions, boolean]>([
        ['corruptByte', { failure: 'corruptByte' }, true],
        ['oversize', { failure: 'oversize' }, true],
        ['falseNegative', { failure: 'falseNegative' }, false],
        ['error event', { failure: 'error' }, true],
        ['messageerror event', { failure: 'messageerror' }, true],
        ['error reply', { failure: 'errorReply' }, true],
        ['malformed parts', { failure: { malformed: 'parts' } }, true],
        ['failure on the second read only', { failure: 'corruptByte', failFrom: 2 }, true],
    ])('%s: the entry reads ok through a fresh sink, and the client latches only when it was lied to', async (_label, options, latches) => {
        const packed = await zipOf([{ name: 'u/a', body: text }])
        fake(options)
        const handle = inflater()
        const sinks: ReturnType<typeof collector>[] = []
        inflateProbe.mainPushes = 0
        const got = await readEntryOffMain(packed.source, packed.index, 0, handle, () => {
            sinks.push(collector())
            return sinks[sinks.length - 1].sink
        })
        expect(got).toEqual({ ok: true, size: text.length })
        expect(sinks.length).toBe(2)
        expect(Buffer.from(sinks[1].whole()).equals(Buffer.from(text))).toBe(true)
        expect(inflateProbe.mainPushes).toBeGreaterThan(0)
        expect(handle.open(text.length) === null).toBe(latches)
    })

    test('a read that is wrong after output was delivered: the first sink held a corrupted copy, the second holds the file\'s bytes', async () => {
        const packed = await zipOf([{ name: 'u/a', body: text }])
        fake({ failure: 'corruptByte', failFrom: 2 })
        const sinks: ReturnType<typeof collector>[] = []
        await readEntryOffMain(packed.source, packed.index, 0, inflater(), () => {
            sinks.push(collector())
            return sinks[sinks.length - 1].sink
        })
        expect(sinks[0].whole().length).toBeGreaterThan(0)
        expect(Buffer.from(sinks[0].whole()).equals(Buffer.from(text))).toBe(false)
        expect(Buffer.from(sinks[1].whole()).equals(Buffer.from(text))).toBe(true)
    })
})

describe('the session ends on every exit of readEntryOffMain', () => {
    // The worker is alive when each assertion runs: a leaked session must show here, not be hidden by a termination.
    const text = seededText(Math.round(1.6 * MIB))

    test('a body that reads to its end closes its session', async () => {
        const packed = await zipOf([{ name: 'u/a', body: text }])
        const controller = fake()
        await readEntryOffMain(packed.source, packed.index, 0, inflater(), () => collector().sink)
        expect(controller.openSessions()).toBe(0)
        expect(controller.sessionEnds()).toBe(1)
        expect(controller.terminations()).toBe(0)
    })

    test('a read that throws mid-body propagates unchanged and abandons the session', async () => {
        const packed = await zipOf([{ name: 'u/a', body: text }])
        const controller = fake()
        // The second 1 MiB block of the body fails to read.
        const secondBlock = compressedBody(packed, 0).byteOffset + MIB
        const source = loggedReads(packed.source, (offset) => offset === secondBlock)
        const pending = readEntryOffMain(source, packed.index, 0, inflater(), () => collector().sink)
        await expect(pending).rejects.toBeInstanceOf(RtbCouldNotReadError)
        expect(controller.inflateJobs()).toBe(1)
        expect(controller.openSessions()).toBe(0)
        expect(controller.sessionEnds()).toBe(1)
        expect(controller.terminations()).toBe(0)
    })

    test('a sink that throws propagates and abandons the session', async () => {
        const packed = await zipOf([{ name: 'u/a', body: text }])
        const controller = fake()
        const failure = new Error('the sink failed')
        await expect(readEntryOffMain(packed.source, packed.index, 0, inflater(), () => () => {
            throw failure
        })).rejects.toBe(failure)
        expect(controller.openSessions()).toBe(0)
        expect(controller.sessionEnds()).toBe(1)
    })

    test('a worker that reports damage holds no session afterwards and needs no end message', async () => {
        const packed = await zipOf([{ name: 'u/a', body: text }])
        const controller = fake({ failure: 'falseNegative' })
        await readEntryOffMain(packed.source, packed.index, 0, inflater(), () => collector().sink)
        expect(controller.openSessions()).toBe(0)
        expect(controller.sessionEnds()).toBe(0)
    })
})

describe('what readEntryOffMain leaves to readEntry', () => {
    const text = seededText(300 * 1024)

    test('a local header that does not read: readEntry\'s finding, no worker spawned', async () => {
        const packed = await zipOf([{ name: 'u/a', body: text }])
        const broken = packed.bytes.slice()
        broken.fill(0, packed.index.entry(0).offset, packed.index.entry(0).offset + 4)
        const source = rangeSourceOfBytes(broken)
        const expected = await readEntry(source, packed.index, 0, collector().sink)
        expect(expected.ok).toBe(false)
        const controller = fake()
        const got: EntryReadResult = await readEntryOffMain(source, packed.index, 0, inflater(), () => collector().sink)
        expect(got).toEqual(expected)
        expect(controller.spawns()).toBe(0)
        expect(controller.openSessions()).toBe(0)
    })

    test('a stored entry and a null inflater read through readEntry without a worker', async () => {
        const stored = await zipOf([{ name: 'u/a', body: text, method: 0 }])
        const controller = fake()
        const sinks: ReturnType<typeof collector>[] = []
        const sinkFor = () => {
            sinks.push(collector())
            return sinks[sinks.length - 1].sink
        }
        expect(await readEntryOffMain(stored.source, stored.index, 0, inflater(), sinkFor)).toEqual({ ok: true, size: text.length })
        const deflated = await zipOf([{ name: 'u/a', body: text }])
        expect(await readEntryOffMain(deflated.source, deflated.index, 0, null, sinkFor)).toEqual({ ok: true, size: text.length })
        expect(sinks.length).toBe(2)
        expect(controller.spawns()).toBe(0)
    })

    // The directory declares N bytes and the CRC of the first N bytes of a longer stream, so only the overflow check can refuse it.
    test.each([1000, 100_000, 290_000])('a body that inflates past a declared %i bytes whose CRC covers only the declared prefix is readEntry\'s size finding', async (declared) => {
        const packed = await zipOf([{ name: 'u/a', body: text }])
        const lying: ZipIndex = Object.create(packed.index) as ZipIndex
        const real = packed.index.entry(0)
        const crc = crc32Final(crc32Update(CRC32_INIT, text.subarray(0, declared)))
        lying.entry = () => ({ ...real, uncompressedSize: declared, crc })
        const expected = await readEntry(packed.source, lying, 0, collector().sink)
        expect(expected).toMatchObject({ ok: false, finding: { code: 'size' } })
        const controller = fake()
        const got = await readEntryOffMain(packed.source, lying, 0, inflater(), () => collector().sink)
        expect(got).toEqual(expected)
        expect(controller.inflateJobs()).toBeGreaterThan(0)
    })

    test('an entry of a body over its declared size is readEntry\'s size finding', async () => {
        const packed = await zipOf([{ name: 'u/a', body: text }])
        const lying: ZipIndex = Object.create(packed.index) as ZipIndex
        const real = packed.index.entry(0)
        lying.entry = () => ({ ...real, uncompressedSize: 1000 })
        const expected = await readEntry(packed.source, lying, 0, collector().sink)
        expect(expected).toMatchObject({ ok: false, finding: { code: 'size' } })
        fake()
        expect(await readEntryOffMain(packed.source, lying, 0, inflater(), () => collector().sink)).toEqual(expected)
    })
})