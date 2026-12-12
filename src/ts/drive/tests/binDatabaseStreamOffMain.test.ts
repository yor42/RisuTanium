/**
 * The gunzip of a streamed `.bin` import (`drive/binDatabaseStream.ts`, the 'compressed' kind) runs in the block worker:
 * every 64 KiB push goes to the worker once, and the worker's output is fed to the scanner as the calling thread's own
 * would be. Any reply that is not clean (a worker failure, a timeout, a hidden page, an `inflateError`, a further member,
 * a final flag other than the one asked for) is never a verdict: the stream so far is replayed on the calling thread, its
 * output discarded, and the slice in flight and the rest of the pass run there. The sink is never restarted. A replay
 * reads the entry before the push again and checks it against the CRC of the first read, so a changed file is a
 * `BinFileChangedError` (`content`), never a silent mix and never a decline.
 *
 * Labels: R1 is a regression reproducer (red on the base, where every push runs on the calling thread). Everything else
 * covers new code: a guard of it (CG-new), or a guard of the unchanged contract that passes before and after (CG), as
 * each test says. Fake worker: `tests/fakeBlockWorker.ts`, which runs the real handler across a structured-clone boundary.
 * A pass says nothing about a device, a real worker or a real file.
 *
 * Fixture ENT is built like the real producer (`encodeRisuSaveLegacy(lib, 'compression')`) over a library whose characters
 * carry incompressible text, so the compressed entry is 450 KiB or more. C is the chunk size, 150 KiB: above one slice and
 * at most half of ENT, so a later push replays "the re-read entry before it" plus "the held slices of its own".
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { ForageLike } from 'src/ts/storage/tests/forageBackedStore'

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => { }),
            removeItem: vi.fn(async () => { }),
        }),
    },
}))

vi.mock(
    import('src/ts/globalApi.svelte'),
    () =>
        ({
            forageStorage: {
                keys: vi.fn(async () => []),
                getItem: vi.fn(async () => null),
                setItem: vi.fn(async () => { }),
                removeItem: vi.fn(async () => { }),
            },
        }) as unknown as typeof import('src/ts/globalApi.svelte'),
)

vi.mock(import('src/ts/storage/store/appStore'), async () => {
    const { appStoreModuleOver } = await import('src/ts/storage/tests/appStoreMock')
    const { forageStorage } = await import('src/ts/globalApi.svelte')
    return appStoreModuleOver(() => forageStorage as unknown as ForageLike) as unknown as typeof import('src/ts/storage/store/appStore')
})

vi.mock(
    import('src/ts/storage/database.svelte'),
    () =>
        ({
            getDatabase: vi.fn(() => ({})),
            presetTemplate: { name: 'test-preset' },
        }) as unknown as typeof import('src/ts/storage/database.svelte'),
)

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: true,
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(),
    readFile: vi.fn(),
    BaseDirectory: { AppData: 0 },
}))

// Every `Gunzip.push` is counted with whether it ran on the calling thread; the fake worker runs the real handler.
const gunzipProbe = vi.hoisted(() => ({ inWorker: (): boolean => false, mainPushes: 0 }))
vi.mock('fflate', async (importOriginal) => {
    const actual = await importOriginal<typeof import('fflate')>()
    class CountingGunzip extends actual.Gunzip {
        push(chunk: Uint8Array, final?: boolean): void {
            if (!gunzipProbe.inWorker()) {
                gunzipProbe.mainPushes += 1
            }
            super.push(chunk, final)
        }
    }
    return { ...actual, Gunzip: CountingGunzip }
})

import { gzipSync, zlibSync } from 'fflate'
import { encodeRisuSaveLegacy } from 'src/ts/storage/risuSave'
import type { Database } from 'src/ts/storage/database.svelte'
import { BinFileChangedError } from 'src/ts/storage/store2/legacy/binReader'
import type { BackupIndexEntry, BinFile, BinSlice } from 'src/ts/drive/backupContainer'
import {
    streamBinDatabase, type BinStreamDecline, type BinStreamDone, type BinStreamSink,
} from 'src/ts/drive/binDatabaseStream'
import type { SalvageOmittedBlock } from 'src/ts/storage/risuSave'
import type { BlockClientOptions } from 'src/ts/drive/rtbBlockClient'
import type { GzipFreezeWatch } from 'src/ts/drive/exportGzipClient'
import { installFakeBlockWorker, type FakeBlockController, type FakeBlockFailure, type FakeBlockOptions } from 'src/ts/drive/tests/fakeBlockWorker'
import { buildLibrary } from '../../../../Agents/Tools/save-gen/c806-library.mjs'

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 })

// msgpackr 1.10.1 calls `Buffer.prototype.utf8Write(string, position, 0xffffffff)` for a longer string, and the Node
// running this test rejects a length past the buffer's end. Clamping the length to the room left changes no byte
// written; it only lets the real encoder run here.
interface Utf8Writer {
    utf8Write(this: Uint8Array, text: string, position: number, length: number): number
}
const utf8WriterProto = Buffer.prototype as unknown as Utf8Writer
const nativeUtf8Write = utf8WriterProto.utf8Write
utf8WriterProto.utf8Write = function (text, position, length) {
    return nativeUtf8Write.call(this, text, position, Math.min(length, this.length - position))
}

//#region bytes and fixtures

const encoder = new TextEncoder()
const ENTRY_NAME = 'database.risudat'
const SLICE = 64 * 1024
const HEADER_BYTES = 11
const C = 150 * 1024

function concat(...parts: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
    let offset = 0
    for (const part of parts) {
        out.set(part, offset)
        offset += part.length
    }
    return out
}

function u32le(n: number): Uint8Array {
    const out = new Uint8Array(4)
    new DataView(out.buffer).setUint32(0, n, true)
    return out
}

const MAGIC = [0, 82, 73, 83, 85, 83, 65, 86, 69, 0]
const HEADER_COMPRESSED = Uint8Array.from([...MAGIC, 8])
const MP_NIL = Uint8Array.of(0xc0)

/** Text that gzip cannot shrink much: base64 of a seeded byte stream. */
function entropyText(chars: number, seed: number): string {
    let state = seed >>> 0
    const bytes = new Uint8Array(Math.ceil(chars * 3 / 4))
    for (let i = 0; i < bytes.length; i++) {
        state = (state + 0x6D2B79F5) >>> 0
        let t = state
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        bytes[i] = ((t ^ (t >>> 14)) >>> 0) & 0xFF
    }
    return Buffer.from(bytes).toString('base64').slice(0, chars)
}

type Obj = Record<string, unknown>

function entropyLibrary(count: number, entropyChars: number): Database {
    const db = buildLibrary({ seed: 7, characters: count, chatsPerCharacter: 2, messagesPerChat: 2, modules: 0, archiveCharacters: false, nonChatScale: 0.02 }) as { characters: Obj[] }
    db.characters.forEach((character, index) => {
        character.desc = entropyText(entropyChars, 1000 + index)
    })
    return db as unknown as Database
}

const LIBRARY = buildLibrary({ seed: 806, characters: 5, chatsPerCharacter: 2, messagesPerChat: 2, modules: 3, archiveCharacters: true }) as unknown as Database

/** Values of every msgpack width in one character, and a root that holds more of them before and after `characters`. */
function widthsDatabase(): Record<string, unknown> {
    const wide = (length: number) => 'x'.repeat(length)
    const bin = (length: number) => Uint8Array.from({ length }, (_, i) => i & 255)
    const element = (tag: number) => ({
        tag,
        str8: wide(40), str16: wide(300), str32: wide(70000),
        bin8: bin(10), bin16: bin(300), bin32: bin(70000),
        array16: Array.from({ length: 300 }, (_, i) => i),
        map16: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, i])),
        fixmap: new Map([['a', 1], ['b', 2]]),
        undef: undefined,
        date: new Date(1700000000000),
        negative: -5, big: 70000, float: 1.5, uint64: 2n ** 62n, int64: -(2n ** 60n),
        nested: { deep: [[[[{ list: [1, 2, 3] }]]]] },
        nil: null, yes: true, no: false,
    })
    return {
        formatversion: 5,
        before: { wide: wide(70000), list: Array.from({ length: 65537 }, (_, i) => i % 7) },
        characters: [element(0), element(1), 'plain', null, 3],
        after: { tail: [1, 2, 3], date: new Date(1700000000001) },
        last: 'end',
    }
}

const ENT_LIBRARY = entropyLibrary(7, 100_000)
const ENT = encodeRisuSaveLegacy(ENT_LIBRARY, 'compression')
const LIBRARY_ENTRY = encodeRisuSaveLegacy(LIBRARY, 'compression')
const WIDTHS_ENTRY = encodeRisuSaveLegacy(widthsDatabase(), 'compression')

/** The slice lengths one push of `size` post-skip bytes is cut into. */
function slicesIn(size: number): number[] {
    const out: number[] = []
    for (let at = 0; at < size; at += SLICE) {
        out.push(Math.min(SLICE, size - at))
    }
    return out
}

/** The slice lengths of every push of an entry read in `chunkBytes` reads (13 or more), head first. */
function pushPlan(entryLength: number, chunkBytes: number): number[][] {
    const pushes: number[][] = [slicesIn(Math.min(chunkBytes, entryLength) - HEADER_BYTES)]
    for (let at = chunkBytes; at < entryLength; at += chunkBytes) {
        pushes.push(slicesIn(Math.min(chunkBytes, entryLength - at)))
    }
    return pushes
}

const sumOf = (values: number[]): number => values.reduce((total, value) => total + value, 0)

/** The 1-based job that is the `nth` slice of push `pushIndex` (0-based). */
function jobOf(plan: number[][], pushIndex: number, nth: number): number {
    return sumOf(plan.slice(0, pushIndex).map((slices) => slices.length)) + nth
}

//#endregion

//#region container, sink and run

interface Fault {
    /** The entry-relative offset a read starts at. */
    start: number
    /** The 1-based count of reads that start there. */
    nth: number
}

interface StubOptions {
    /** One byte (entry-relative index `at`) of that read is changed. */
    change?: Fault & { at: number }
    /** That read resolves with one byte less than asked. */
    short?: Fault
    /** That read rejects. */
    reject?: Fault
}

interface Stub {
    file: BinFile
    entry: BackupIndexEntry
    /** Every read of the file, as absolute `[start, end)`. */
    reads: Array<[number, number]>
    dataStart: number
}

function stubOf(data: Uint8Array, options: StubOptions = {}): Stub {
    const name = encoder.encode(ENTRY_NAME)
    const header = concat(u32le(name.length), name, u32le(data.length))
    const before = Uint8Array.of(9, 9, 9, 9, 9)
    const bytes = concat(before, header, data, Uint8Array.of(7, 7, 7))
    const dataStart = before.length + header.length
    const reads: Array<[number, number]> = []
    const counts = new Map<number, number>()
    const sliceOf = (start: number, end: number): BinSlice => ({
        size: end - start,
        slice: (from: number, to?: number) => sliceOf(start + from, to === undefined ? end : start + to),
        arrayBuffer: async () => {
            reads.push([start, end])
            const nth = (counts.get(start) ?? 0) + 1
            counts.set(start, nth)
            const rel = start - dataStart
            const hit = (fault: Fault | undefined) => fault !== undefined && fault.start === rel && fault.nth === nth
            if (hit(options.reject)) {
                throw new Error('read refused')
            }
            const out = bytes.slice(start, hit(options.short) && end - start > 1 ? end - 1 : end)
            if (options.change !== undefined && hit(options.change)) {
                out[options.change.at - rel] ^= 0x55
            }
            return out.buffer
        },
    })
    const file: BinFile = { size: bytes.length, slice: (start: number, end?: number) => sliceOf(start, end ?? bytes.length) }
    return {
        file,
        entry: { headerOffset: before.length, nameLength: name.length, dataLength: data.length, headerLength: header.length },
        reads,
        dataStart,
    }
}

interface Outcome {
    result: BinStreamDone | BinStreamDecline
    characters: unknown[]
    positions: number[]
    root: Database | null
    omitted: ReadonlyMap<string, SalvageOmittedBlock> | null
}

interface RunOptions {
    chunkBytes?: number
    /** Installs the fake block worker with these options; absent means no `Worker` at all. */
    fake?: FakeBlockOptions
    /** The `gunzipWorker` seam; absent means the page's live client. */
    worker?: BlockClientOptions
    stub?: StubOptions
    yieldToMain?: () => Promise<void>
    sink?: Partial<BinStreamSink>
}

interface Ran {
    outcome: Outcome
    stub: Stub
    ctl: FakeBlockController | null
}

let restores: Array<() => void> = []
/** The fake most recently installed, for tests that need it before `stream` returns. */
let lastFake: FakeBlockController | null = null

afterEach(() => {
    for (const restore of restores.reverse()) {
        restore()
    }
    restores = []
    lastFake = null
    gunzipProbe.inWorker = () => false
    gunzipProbe.mainPushes = 0
})

function install(options: FakeBlockOptions): FakeBlockController {
    const ctl = installFakeBlockWorker(options)
    restores.push(() => ctl.uninstall())
    gunzipProbe.inWorker = ctl.inWorker
    lastFake = ctl
    return ctl
}

async function stream(data: Uint8Array, options: RunOptions = {}): Promise<Ran> {
    const ctl = options.fake === undefined ? null : install(options.fake)
    const stub = stubOf(data, options.stub)
    const outcome: Outcome = { result: { status: 'decline', reason: 'format' }, characters: [], positions: [], root: null, omitted: null }
    outcome.result = await streamBinDatabase(stub.file, stub.entry, {
        character: async (position, slot) => {
            await options.sink?.character?.(position, slot)
            outcome.positions.push(position)
            outcome.characters.push(slot)
        },
        root: async (root) => {
            await options.sink?.root?.(root)
            outcome.root = root
        },
        omitted: async (omitted) => {
            await options.sink?.omitted?.(omitted)
            outcome.omitted = omitted
        },
    }, {
        yieldToMain: options.yieldToMain ?? (async () => { }),
        chunkBytes: options.chunkBytes,
        ...(options.worker === undefined ? {} : { gunzipWorker: options.worker }),
    })
    return { outcome, stub, ctl }
}

/** The same entry streamed with no `Worker` at all: today's pass, the reference every worker run must equal. */
async function baseline(data: Uint8Array, chunkBytes?: number): Promise<Outcome> {
    gunzipProbe.mainPushes = 0
    return (await stream(data, { chunkBytes })).outcome
}

function freezeProbe(): { watch: GzipFreezeWatch, setFrozen(value: boolean): void, fire(): void } {
    let frozen = false
    let callback: (() => void) | null = null
    return {
        watch: {
            frozen: () => frozen,
            onChange(next) {
                callback = next
                return () => undefined
            },
        },
        setFrozen: (value) => {
            frozen = value
        },
        fire: () => callback?.(),
    }
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

type Kind = 'error' | 'messageerror' | 'silent' | 'errorReply' | 'malformed' | 'postThrows' | 'hidden'
const KINDS: Kind[] = ['error', 'messageerror', 'silent', 'errorReply', 'malformed', 'postThrows', 'hidden']

/** One streamed pass in which the worker's job `k` (1-based, gunzip pushes in post order) goes wrong in the way `kind` names. */
async function failedRun(data: Uint8Array, chunkBytes: number | undefined, kind: Kind, k: number, extra: Partial<RunOptions> = {}): Promise<Ran> {
    const freeze = freezeProbe()
    const failures: Record<Exclude<Kind, 'postThrows' | 'hidden'>, FakeBlockFailure> = {
        error: 'error', messageerror: 'messageerror', silent: 'silent', errorReply: 'errorReply', malformed: { malformed: 'parts' },
    }
    const fake: FakeBlockOptions = kind === 'postThrows'
        ? { postThrowsAt: k }
        : { failure: kind === 'hidden' ? 'silent' : failures[kind], failFrom: k }
    const worker: BlockClientOptions = { minBytes: 0, ...(kind === 'silent' ? { timeoutMs: 40 } : {}), ...(kind === 'hidden' ? { freeze: freeze.watch } : {}) }
    const pass = stream(data, { chunkBytes, fake, worker, ...extra })
    if (kind === 'hidden') {
        // The page turns hidden while job k is pending.
        const ctl = installedFake()
        while (ctl.gunzipJobs() < k) {
            await tick()
        }
        await tick()
        freeze.setFrozen(true)
        freeze.fire()
    }
    return await pass
}

function installedFake(): FakeBlockController {
    if (lastFake === null) {
        throw new Error('no fake installed')
    }
    return lastFake
}

//#endregion

describe('R1 every gunzip push of a streamed pass runs in the worker (regression reproducer)', () => {
    // Red on the base: the unknown `gunzipWorker` option is ignored there and every push runs on the calling thread.
    test.each([undefined, 4096])('an ENT pass at chunk %s has no push on the calling thread, and the value equals the no-worker pass', async (chunkBytes) => {
        expect(ENT.length).toBeGreaterThanOrEqual(450 * 1024)
        const reference = await baseline(ENT, chunkBytes)
        expect(gunzipProbe.mainPushes).toBeGreaterThan(0)
        gunzipProbe.mainPushes = 0
        const ran = await stream(ENT, { chunkBytes, fake: {}, worker: { minBytes: 0 } })
        expect(gunzipProbe.mainPushes).toBe(0)
        expect(ran.ctl?.gunzipJobs()).toBeGreaterThan(1)
        expect(ran.outcome).toEqual(reference)
        expect(ran.ctl?.spawns()).toBe(1)
        expect(ran.ctl?.terminations()).toBe(1)
    })

    test('the LIBRARY entry in two chunkings has no push on the calling thread', async () => {
        for (const chunkBytes of [undefined, 4096]) {
            gunzipProbe.mainPushes = 0
            const ran = await stream(LIBRARY_ENTRY, { chunkBytes, fake: {}, worker: { minBytes: 0 } })
            expect(gunzipProbe.mainPushes).toBe(0)
            expect(ran.outcome).toEqual(await baseline(LIBRARY_ENTRY, chunkBytes))
        }
    })
})

describe('G13 a worker failure at any slice is replayed silently and the pass ends as today (CG-new)', () => {
    // A 61-byte chunk makes a push per 61 bytes, which the 190 KiB LIBRARY entry turns into about 3000 round trips per run;
    // the small widths entry carries chunk 61 instead.
    describe.each([
        ['LIBRARY', LIBRARY_ENTRY, [[undefined, KINDS], [4096, KINDS]]],
        ['widths', WIDTHS_ENTRY, [[undefined, KINDS], [4096, KINDS], [61, KINDS]]],
        // ENT at chunk C carries every kind in (b); at 4096 its 170 pushes make a run cost a round trip each.
        ['ENT', ENT, [[undefined, KINDS], [4096, ['error', 'errorReply', 'postThrows'] as Kind[]]]],
    ] as const)('(a) %s', (_name, entry, chunks) => {
        test.each(chunks)('chunk %s: every kind at the first, a middle and the last job ends done and equal', async (chunkBytes, kinds) => {
            const reference = await baseline(entry, chunkBytes)
            const clean = await stream(entry, { chunkBytes, fake: {}, worker: { minBytes: 0 } })
            expect(clean.outcome).toEqual(reference)
            const jobs = clean.ctl?.gunzipJobs() ?? 0
            expect(jobs).toBeGreaterThan(0)
            const positions = [...new Set([1, Math.ceil(jobs / 2), jobs])]
            for (const k of positions) {
                for (const kind of kinds) {
                    const ran = await failedRun(entry, chunkBytes, kind, k)
                    expect(ran.outcome, `${kind} at job ${k}`).toEqual(reference)
                    expect(ran.ctl?.spawns()).toBe(1)
                    expect(ran.ctl?.terminations()).toBe(1)
                    expect(ran.ctl?.gunzipPosts.length).toBe(k)
                }
            }
        })
    })

    describe('(b) ENT at chunk C: the replay reads the entry before the push again and holds the push\'s own slices', () => {
        const plan = pushPlan(ENT.length, C)
        const k2 = jobOf(plan, 1, 2)
        const k3 = jobOf(plan, 2, plan[2].length)

        test('the derived job numbers match a clean run\'s posts', async () => {
            const clean = await stream(ENT, { chunkBytes: C, fake: {}, worker: { minBytes: 0 } })
            expect(clean.ctl?.gunzipPosts.map((post) => post.length)).toEqual(plan.flat())
            expect(plan[1].length).toBe(3)
            expect(plan[2].length).toBeGreaterThanOrEqual(2)
            expect(k2).toBe(plan[0].length + 2)
        })

        test.each(['error', 'silent', 'errorReply', 'falseNegative', 'hidden'] as const)('%s at the 2nd slice of the 2nd push and the last slice of the 3rd push ends done and equal', async (kind) => {
            const reference = await baseline(ENT, C)
            for (const [k, rereadChunks] of [[k2, 1], [k3, 2]] as const) {
                const ran = kind === 'falseNegative'
                    ? await stream(ENT, { chunkBytes: C, fake: { failure: 'falseNegative', failFrom: k }, worker: { minBytes: 0 } })
                    : await failedRun(ENT, C, kind, k)
                expect(ran.outcome, `${kind} at job ${k}`).toEqual(reference)
                expect(ran.ctl?.spawns()).toBe(1)
                expect(ran.ctl?.terminations()).toBe(1)
                expect(ran.ctl?.gunzipPosts.length).toBe(k)
                // Exactly one re-read of [0, offset), in the reads the pass made: each start of it is read twice.
                const counts = new Map<number, number>()
                for (const [from, to] of ran.stub.reads) {
                    if (from >= ran.stub.dataStart) {
                        counts.set(from - ran.stub.dataStart, (counts.get(from - ran.stub.dataStart) ?? 0) + 1)
                        expect(to - from).toBeLessThanOrEqual(C)
                    }
                }
                for (let n = 0; n < rereadChunks; n++) {
                    expect(counts.get(n * C), `start ${n * C}`).toBe(2)
                }
                for (const [start, count] of counts) {
                    if (start >= rereadChunks * C) {
                        expect(count).toBe(1)
                    }
                }
            }
        })

        test('a failure in the head push re-reads nothing', async () => {
            const ran = await failedRun(ENT, C, 'error', 2)
            expect(ran.outcome).toEqual(await baseline(ENT, C))
            const starts = ran.stub.reads.filter(([from]) => from >= ran.stub.dataStart).map(([from]) => from)
            expect(new Set(starts).size).toBe(starts.length)
        })
    })

    test('(c) chunk 5: the head push holds three reads, and a failure in a later push re-reads them in reads of 5', async () => {
        const entry = encodeRisuSaveLegacy({ characters: Array.from({ length: 12 }, (_, i) => ({ chaId: `c${i}`, name: 'x'.repeat(40) })), tail: 'end' }, 'compression')
        const reference = await baseline(entry, 5)
        const clean = await stream(entry, { chunkBytes: 5, fake: {}, worker: { minBytes: 0 } })
        expect(clean.outcome).toEqual(reference)
        const jobs = clean.ctl?.gunzipJobs() ?? 0
        expect(jobs).toBe(Math.ceil((entry.length - 15) / 5) + 1)
        const k = Math.ceil(jobs / 2)
        const ran = await failedRun(entry, 5, 'error', k)
        expect(ran.outcome).toEqual(reference)
        const offset = 15 + (k - 2) * 5
        const counts = new Map<number, number>()
        for (const [from, to] of ran.stub.reads) {
            if (from >= ran.stub.dataStart) {
                counts.set(from - ran.stub.dataStart, (counts.get(from - ran.stub.dataStart) ?? 0) + 1)
                expect(to - from).toBeLessThanOrEqual(5)
            }
        }
        for (let start = 0; start < offset; start += 5) {
            expect(counts.get(start), `start ${start}`).toBe(2)
        }
    })
})

describe('G14 a worker fact that is false is never taken as a verdict (CG-new)', () => {
    test.each(['falseMember', 'falseNegative'] as const)('%s at a middle job ends done and equal', async (failure) => {
        const reference = await baseline(ENT, 4096)
        const jobs = (await stream(ENT, { chunkBytes: 4096, fake: {}, worker: { minBytes: 0 } })).ctl?.gunzipJobs() ?? 0
        const ran = await stream(ENT, { chunkBytes: 4096, fake: { failure, failFrom: Math.ceil(jobs / 2) }, worker: { minBytes: 0 } })
        expect(ran.outcome).toEqual(reference)
        expect(ran.ctl?.terminations()).toBe(ran.ctl?.spawns())
    })

    test('falseFinal on the last job only ends done and equal (the last reply reports final: false)', async () => {
        const reference = await baseline(ENT, 4096)
        const jobs = (await stream(ENT, { chunkBytes: 4096, fake: {}, worker: { minBytes: 0 } })).ctl?.gunzipJobs() ?? 0
        const ran = await stream(ENT, { chunkBytes: 4096, fake: { failure: 'falseFinal', failFrom: jobs }, worker: { minBytes: 0 } })
        expect(reference.result).not.toHaveProperty('status')
        expect(ran.outcome).toEqual(reference)
    })
})

describe('G15 damaged entries end with the same reason and sink log as the pass with no worker (CG-new for the worker use)', () => {
    const body = encodeRisuSaveLegacy(LIBRARY, 'noCompression').subarray(HEADER_COMPRESSED.length)
    const member = gzipSync(body, { mtime: 0 })
    const isizeOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset + bytes.length - 4, 4)

    const shapes: Array<[string, () => Uint8Array, number]> = [
        ['truncated', () => LIBRARY_ENTRY.slice(0, LIBRARY_ENTRY.length - 20), 1],
        ['bad ISIZE', () => {
            const edited = LIBRARY_ENTRY.slice()
            isizeOf(edited).setUint32(0, 5, true)
            return edited
        }, 1],
        ['two members', () => concat(HEADER_COMPRESSED, member, gzipSync(MP_NIL, { mtime: 0 })), 1],
        ['trailing garbage', () => concat(HEADER_COMPRESSED, member, Uint8Array.of(1, 2, 3, 4, 5, 6)), 1],
        ['not gzip (zlib)', () => concat(HEADER_COMPRESSED, zlibSync(body)), 0],
        ['bad trailer CRC', () => {
            const edited = LIBRARY_ENTRY.slice()
            edited[edited.length - 8] ^= 0xff
            return edited
        }, 1],
    ]

    test.each(shapes)('%s', async (_name, build, spawns) => {
        const entry = build()
        for (const chunkBytes of [undefined, 4096]) {
            const reference = await baseline(entry, chunkBytes)
            gunzipProbe.mainPushes = 0
            const ran = await stream(entry, { chunkBytes, fake: {}, worker: { minBytes: 0 } })
            expect(ran.outcome).toEqual(reference)
            expect(ran.ctl?.spawns()).toBe(spawns)
            expect(ran.ctl?.terminations()).toBe(spawns)
        }
    })

    test('two members: the worker\'s member fact is replayed on the calling thread, which gives the decline', async () => {
        const entry = concat(HEADER_COMPRESSED, member, gzipSync(MP_NIL, { mtime: 0 }))
        gunzipProbe.mainPushes = 0
        const ran = await stream(entry, { fake: {}, worker: { minBytes: 0 } })
        expect(ran.outcome.result).toEqual({ status: 'decline', reason: 'second-member' })
        expect(gunzipProbe.mainPushes).toBeGreaterThan(0)
    })

    const entVariants: Array<[string, () => Uint8Array]> = [
        ['wrong ISIZE', () => {
            const edited = ENT.slice()
            isizeOf(edited).setUint32(0, 5, true)
            return edited
        }],
        ['6 trailing bytes', () => concat(ENT, Uint8Array.of(1, 2, 3, 4, 5, 6))],
        ['a second member', () => concat(ENT, gzipSync(MP_NIL, { mtime: 0 }))],
    ]

    test.each(entVariants)('ENT with %s at chunk C with a worker failure at the 2nd slice of the 2nd push', async (_name, build) => {
        const entry = build()
        const reference = await baseline(entry, C)
        const ran = await failedRun(entry, C, 'error', jobOf(pushPlan(entry.length, C), 1, 2))
        expect(ran.outcome).toEqual(reference)
        expect(ran.outcome.result).toHaveProperty('status', 'decline')
    })
})

describe('G16 a file that changed between the first read and the replay is a changed file, never a silent mix (CG-new)', () => {
    const plan = pushPlan(ENT.length, C)
    const k2 = jobOf(plan, 1, 2)

    // The second read of [0, C) is the replay's re-read; the first is the pass's own.
    const secondRead = (at: number): StubOptions => ({ change: { start: 0, nth: 2, at } })

    test.each([
        ['(a) a byte inside the 11-byte save header', 5],
        ['(b) the gzip MTIME, which inflate ignores', HEADER_BYTES + 4],
    ])('%s: re-read, CRC-checked, and the pass fails with content', async (_name, at) => {
        await expect(failedRun(ENT, C, 'error', k2, { stub: secondRead(at) })).rejects.toMatchObject({ name: 'BinFileChangedError', reason: 'content' })
    })

    test('(c) a byte inside stored data keeps the replayed output the same length, and the CRC alone sees it', async () => {
        const raw = encodeRisuSaveLegacy(ENT_LIBRARY, 'noCompression').subarray(HEADER_COMPRESSED.length)
        const stored = concat(HEADER_COMPRESSED, gzipSync(raw, { level: 0, mtime: 0 }))
        const storedPlan = pushPlan(stored.length, C)
        const reference = await baseline(stored, C)
        expect(reference.result).not.toHaveProperty('status')
        const k = jobOf(storedPlan, 1, 2)
        const same = await failedRun(stored, C, 'error', k)
        expect(same.outcome).toEqual(reference)
        await expect(failedRun(stored, C, 'error', k, { stub: secondRead(HEADER_BYTES + 100) })).rejects.toMatchObject({ reason: 'content' })
    })

    test('(d) a short second read is length, not content', async () => {
        await expect(failedRun(ENT, C, 'error', k2, { stub: { short: { start: 0, nth: 2 } } })).rejects.toMatchObject({ name: 'BinFileChangedError', reason: 'length' })
    })

    test('(e) a rejected second read is unreadable', async () => {
        await expect(failedRun(ENT, C, 'error', k2, { stub: { reject: { start: 0, nth: 2 } } })).rejects.toMatchObject({ name: 'BinFileChangedError', reason: 'unreadable' })
    })

    test('(f) a yield that rejects during the replay propagates unchanged', async () => {
        const sentinel = new Error('yield refused')
        const yieldToMain = async () => {
            if (lastFake !== null && lastFake.gunzipJobs() >= k2) {
                throw sentinel
            }
        }
        await expect(failedRun(ENT, C, 'error', k2, { yieldToMain })).rejects.toBe(sentinel)
    })

    test('(g) with no failure the pass is done and re-reads nothing', async () => {
        const ran = await stream(ENT, { chunkBytes: C, fake: {}, worker: { minBytes: 0 } })
        expect(ran.outcome).toEqual(await baseline(ENT, C))
        const starts = ran.stub.reads.filter(([from]) => from >= ran.stub.dataStart).map(([from]) => from)
        expect(new Set(starts).size).toBe(starts.length)
    })

    test('(h) a failure at the first slice of a later push holds no bytes, and the re-read CRC check still sees a changed byte', async () => {
        expect(plan.length).toBeGreaterThan(2)
        const k = jobOf(plan, 2, 1)
        const same = await failedRun(ENT, C, 'error', k)
        expect(same.outcome).toEqual(await baseline(ENT, C))
        await expect(failedRun(ENT, C, 'error', k, { stub: secondRead(5) })).rejects.toMatchObject({ name: 'BinFileChangedError', reason: 'content' })
    })

    test('the worker is terminated when the replay fails', async () => {
        const failed = failedRun(ENT, C, 'error', k2, { stub: { reject: { start: 0, nth: 2 } } })
        await expect(failed).rejects.toBeInstanceOf(BinFileChangedError)
        expect(lastFake?.spawns()).toBe(1)
        expect(lastFake?.terminations()).toBe(1)
    })
})

describe('G17 a hidden page (CG-new)', () => {
    test('frozen at the start: the pass runs on the calling thread with no spawn', async () => {
        const freeze = freezeProbe()
        freeze.setFrozen(true)
        const ran = await stream(ENT, { chunkBytes: 4096, fake: {}, worker: { minBytes: 0, freeze: freeze.watch } })
        expect(ran.ctl?.spawns()).toBe(0)
        expect(ran.outcome).toEqual(await baseline(ENT, 4096))
    })

    test('frozen while a reply is held: replayed at once, with the same result, also at the 2nd slice of the 2nd push', async () => {
        const reference = await baseline(ENT, C)
        const plan = pushPlan(ENT.length, C)
        const ran = await failedRun(ENT, C, 'hidden', jobOf(plan, 1, 2))
        expect(ran.outcome).toEqual(reference)
        expect(ran.ctl?.terminations()).toBe(1)
    })
})

describe('G18 every pass that spawns a worker terminates it (CG-new)', () => {
    const longTimers = () => {
        const live = new Set<unknown>()
        const realSet = globalThis.setTimeout
        const realClear = globalThis.clearTimeout
        globalThis.setTimeout = ((handler: TimerHandler, delay?: number, ...args: unknown[]) => {
            const id = realSet(handler, delay, ...args)
            if ((delay ?? 0) >= 10_000) {
                live.add(id)
            }
            return id
        }) as typeof setTimeout
        globalThis.clearTimeout = ((id?: Parameters<typeof clearTimeout>[0]) => {
            live.delete(id)
            realClear(id)
        }) as typeof clearTimeout
        restores.push(() => {
            globalThis.setTimeout = realSet
            globalThis.clearTimeout = realClear
        })
        return live
    }

    test('a decline at the end of the pass', async () => {
        const live = longTimers()
        const ran = await stream(concat(ENT, Uint8Array.of(1, 2, 3, 4, 5, 6)), { chunkBytes: C, fake: {}, worker: { minBytes: 0 } })
        expect(ran.outcome.result).toHaveProperty('status', 'decline')
        expect(ran.ctl?.spawns()).toBe(1)
        expect(ran.ctl?.terminations()).toBe(1)
        expect(live.size).toBe(0)
    })

    test('a sink that throws mid-pass', async () => {
        const live = longTimers()
        const failure = new Error('sink refused')
        const pass = stream(ENT, { chunkBytes: C, fake: {}, worker: { minBytes: 0 }, sink: { character: async (position) => { if (position === 2) throw failure } } })
        await expect(pass).rejects.toBe(failure)
        expect(lastFake?.spawns()).toBe(1)
        expect(lastFake?.terminations()).toBe(1)
        expect(lastFake?.pendingCount()).toBe(0)
        expect(live.size).toBe(0)
    })

    test('a read that rejects mid-pass', async () => {
        const live = longTimers()
        const pass = stream(ENT, { chunkBytes: C, fake: {}, worker: { minBytes: 0 }, stub: { reject: { start: 2 * C, nth: 1 } } })
        await expect(pass).rejects.toMatchObject({ reason: 'unreadable' })
        expect(lastFake?.spawns()).toBe(1)
        expect(lastFake?.terminations()).toBe(1)
        expect(live.size).toBe(0)
    })

    test('two passes spawn two workers and end both', async () => {
        const ctl = install({})
        for (let pass = 0; pass < 2; pass++) {
            const ran = await stream(ENT, { chunkBytes: C, worker: { minBytes: 0 } })
            expect(ran.outcome.result).not.toHaveProperty('status')
        }
        expect(ctl.spawns()).toBe(2)
        expect(ctl.terminations()).toBe(2)
    })
})

describe('G19 the unchanged contract with the worker in use and no failure (CG: passes before and after)', () => {
    test('an error the sink throws propagates and does not hang', async () => {
        const failure = new Error('sink refused')
        await expect(stream(LIBRARY_ENTRY, { chunkBytes: 3000, fake: {}, worker: { minBytes: 0 }, sink: { character: async () => { throw failure } } })).rejects.toBe(failure)
        await expect(stream(LIBRARY_ENTRY, { chunkBytes: 3000, fake: {}, worker: { minBytes: 0 }, sink: { root: async () => { throw failure } } })).rejects.toBe(failure)
    })

    test('a short chunk is length and a rejected read is unreadable', async () => {
        await expect(stream(LIBRARY_ENTRY, { chunkBytes: 1000, fake: {}, worker: { minBytes: 0 }, stub: { short: { start: 2000, nth: 1 } } })).rejects.toMatchObject({ reason: 'length' })
        await expect(stream(LIBRARY_ENTRY, { chunkBytes: 1000, fake: {}, worker: { minBytes: 0 }, stub: { reject: { start: 1000, nth: 1 } } })).rejects.toMatchObject({ reason: 'unreadable' })
    })

    test('a declined stream has not called root or omitted', async () => {
        const entry = concat(HEADER_COMPRESSED, gzipSync(concat(Uint8Array.of(0x81), Uint8Array.of(0xa1, 0x61), MP_NIL), { mtime: 0 }))
        const ran = await stream(entry, { fake: {}, worker: { minBytes: 0 } })
        expect(ran.outcome.result).toHaveProperty('status', 'decline')
        expect(ran.outcome.root).toBeNull()
        expect(ran.outcome.omitted).toBeNull()
    })
})

describe('G9 a driver setup that throws leaves the pass on the calling thread (CG-new)', () => {
    test('the page\'s transport answers nothing: the live client cannot be asked, and the pass still ends equal with no spawn', async () => {
        const reference = await baseline(ENT, 4096)
        vi.resetModules()
        vi.doMock('src/ts/storage/tauriByteTransport', async (importOriginal) => {
            const actual = await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()
            const { shouldBypassFrozenPagePaths: _omitted, ...rest } = actual
            return rest
        })
        try {
            const ctl = install({})
            const fresh = await import('src/ts/drive/binDatabaseStream')
            const stub = stubOf(ENT)
            const characters: unknown[] = []
            let root: unknown = null
            const result = await fresh.streamBinDatabase(stub.file, stub.entry, {
                character: async (_position, slot) => { characters.push(slot) },
                root: async (value) => { root = value },
                omitted: async () => { },
            }, { yieldToMain: async () => { }, chunkBytes: 4096 })
            expect(result).toEqual(reference.result)
            expect(characters).toEqual(reference.characters)
            expect(root).toEqual(reference.root)
            expect(ctl.spawns()).toBe(0)
        } finally {
            vi.doUnmock('src/ts/storage/tauriByteTransport')
            vi.resetModules()
        }
    })
})
