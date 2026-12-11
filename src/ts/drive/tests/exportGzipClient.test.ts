/**
 * The page side of the export gzip worker (`drive/exportGzipClient.ts`), run against the fake worker
 * (`tests/fakeGzipWorker.ts`), which executes the real handler across a structured-clone boundary with transfer.
 *
 * Invariant under test: whatever happens to the worker, the bytes equal `encodeRisuSaveStreamed`, the kept copies equal
 * the raw total while the job is pending, nothing is held after it settles, and the worker is terminated once.
 *
 * Labels: all tests here guard a module that does not exist on the base (new behaviour), so none has a red base; each
 * is a guard of new behaviour, shown by mutating the implementation. Surviving by design: the count arguments of the progress switch
 * in `backuplocal.ts` (`count('cold', n, n)`) are not pinned when n is 0, and the job caching a second pieces array is
 * not observable without GC tooling; both are read at review.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import * as fflate from 'fflate'
import type { ForageLike } from 'src/ts/storage/tests/forageBackedStore'

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))
vi.mock(import('src/ts/globalApi.svelte'), () => ({
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
        removeItem: vi.fn(async () => {}),
    },
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock(import('src/ts/storage/store/appStore'), async () => {
    const { appStoreModuleOver } = await import('src/ts/storage/tests/appStoreMock')
    const { forageStorage } = await import('src/ts/globalApi.svelte')
    return appStoreModuleOver(() => forageStorage as unknown as ForageLike) as unknown as typeof import('src/ts/storage/store/appStore')
})
vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({})),
    presetTemplate: { name: 'test-preset' },
}) as unknown as typeof import('src/ts/storage/database.svelte'))
vi.mock(import('src/ts/alert'), () => ({
    alertClear: vi.fn(),
    alertWait: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return { alertStore: writable(null) } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/platform'), () => ({ isTauri: false, isNodeServer: true }))
vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 },
}))

import { encodeRisuSaveParts, encodeRisuSaveStreamed } from 'src/ts/storage/risuSave'
import { createRisuSaveGzipSink, risuSaveTooLargeError } from 'src/ts/storage/risuSaveGzipSink'
import { ExportCancelToken, ExportCancelledError } from 'src/ts/exportCancel'
import {
    awaitDatabaseGzip,
    gzipWorkerTimeoutMs,
    startDatabaseGzip,
    type DatabaseGzipJob,
    type DatabaseGzipOptions,
    type GzipFreezeWatch,
} from 'src/ts/drive/exportGzipClient'
import { installFakeGzipWorker, withoutWorker, type FakeGzipController, type FakeGzipOptions } from 'src/ts/drive/tests/fakeGzipWorker'

const MIB = 1024 * 1024
const SLICE = 65536

let restores: (() => void)[] = []

beforeEach(() => {
    vi.useFakeTimers()
})

afterEach(() => {
    for (const restore of restores.reverse()) {
        restore()
    }
    restores = []
    vi.useRealTimers()
    vi.restoreAllMocks()
})

function fake(options: FakeGzipOptions = {}): FakeGzipController {
    const controller = installFakeGzipWorker(options)
    restores.push(() => controller.uninstall())
    return controller
}

function noWorker(): void {
    restores.push(withoutWorker())
}

function concat(pieces: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.length, 0))
    let at = 0
    for (const piece of pieces) {
        out.set(piece, at)
        at += piece.length
    }
    return out
}

function expectSameBytes(actual: Uint8Array, expected: Uint8Array) {
    expect(actual.length).toBe(expected.length)
    expect(Buffer.from(actual).equals(Buffer.from(expected))).toBe(true)
}

function noise(length: number, seed: number): Uint8Array {
    const out = new Uint8Array(length)
    let state = seed >>> 0
    for (let i = 0; i < length; i++) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        out[i] = state >>> 24
    }
    return out
}

/** Compressible bytes. Bytes, not a string: msgpackr's Node string path cannot encode a long string under this Node. */
function text(length: number): Uint8Array {
    return new TextEncoder().encode('lorem ipsum dolor sit amet, '.repeat(Math.ceil(length / 28)).slice(0, length))
}

const referenceOf = (tree: object): Uint8Array => concat(encodeRisuSaveStreamed(tree).pieces)

/** The lengths of the msgpack pieces of `tree`, and their sum. */
function pieceLengths(tree: object): { lengths: number[], total: number } {
    const lengths: number[] = []
    for (const piece of encodeRisuSaveParts(tree)) {
        lengths.push(piece.length)
    }
    return { lengths, total: lengths.reduce((sum, length) => sum + length, 0) }
}

/** The pushes one sink makes into fflate for these pieces: 65536-byte slices per piece, then the final empty push. */
function expectedPushes(lengths: number[]): number {
    return lengths.reduce((sum, length) => sum + Math.ceil(length / SLICE), 0) + 1
}

const trees: Record<string, () => object> = {
    empty: () => ({}),
    small: () => ({ name: 'card', n: 7, list: [1, 2, { x: 'y' }], blob: noise(3000, 1), nothing: undefined }),
    compressible: () => ({ before: 1, body: text(3_200_017), list: [text(100_003), text(70_000), 5], after: 'end' }),
    // Small pieces, then one piece over the batch size, then pairs of pieces that overflow a batch together.
    partialFlush: () => ({
        small: Array.from({ length: 300 }, (_, i) => text(1 + ((i * 7919) % 2000))),
        big: text(1_200_000),
        pairs: [text(600_000), text(600_001), text(600_003), text(600_007), text(400_000)],
        tail: ['end'],
    }),
    noisy: () => ({ blobs: [noise(1_500_000, 11), noise(1_500_000, 12), noise(1_000_000, 13)] }),
}

interface FreezeProbe {
    watch: GzipFreezeWatch
    setFrozen(value: boolean): void
    fire(): void
    subscribed(): number
    unsubscribed(): number
}

function freezeProbe(): FreezeProbe {
    let frozen = false
    let callback: (() => void) | null = null
    let subscribed = 0
    let unsubscribed = 0
    return {
        watch: {
            frozen: () => frozen,
            onChange(next) {
                subscribed += 1
                callback = next
                return () => {
                    unsubscribed += 1
                }
            },
        },
        setFrozen: (value) => {
            frozen = value
        },
        fire: () => callback?.(),
        subscribed: () => subscribed,
        unsubscribed: () => unsubscribed,
    }
}

/** Counts the fflate pushes made while the fake is not running the handler, i.e. on the calling thread. */
function countMainPushes(controller: FakeGzipController | null, onMain?: () => void): { count: () => number } {
    const original = fflate.Gzip.prototype.push
    let count = 0
    vi.spyOn(fflate.Gzip.prototype, 'push').mockImplementation(function (this: InstanceType<typeof fflate.Gzip>, chunk: Uint8Array, final?: boolean) {
        if (controller === null || !controller.inWorker()) {
            count += 1
            onMain?.()
        }
        return original.call(this, chunk, final)
    })
    return { count: () => count }
}

const HANG = Symbol('hang')

/** The promise's value, or HANG when it has not settled within a few microtask turns, so a hang fails fast. */
function settledOrHang<T>(promise: Promise<T>): Promise<Awaited<T> | typeof HANG> {
    return Promise.race([promise, Promise.resolve().then(() => undefined).then(() => undefined).then((): typeof HANG => HANG)])
}

async function finishWorkerEvents(): Promise<void> {
    await vi.advanceTimersByTimeAsync(1)
}

function start(tree: object, options: DatabaseGzipOptions = {}): DatabaseGzipJob {
    return startDatabaseGzip(tree, options)
}

describe('worker mode: bytes, retention and batching', () => {
    for (const [name, make] of Object.entries(trees)) {
        test(`(new behaviour) T1 ${name}: the worker's bytes equal encodeRisuSaveStreamed; while held the page keeps exactly the raw total in exact buffers`, async () => {
            const controller = fake()
            const tree = make()
            const expected = referenceOf(tree)
            const { total } = pieceLengths(tree)

            const job = start(tree)

            if (total > 0) {
                expect(job.heldBytes()).toBe(total)
                expect(controller.batches.reduce((sum, batch) => sum + batch.length, 0)).toBe(total)
            }
            for (const batch of controller.batches) {
                expect(batch.bufferBytes).toBe(batch.length)
            }
            expect(job.pending()).toBe(true)
            await finishWorkerEvents()
            const result = await job.result()
            expect(result.via).toBe('worker')
            expect(result.rawBytes).toBe(total)
            expectSameBytes(concat(result.data.pieces), expected)
            expect(result.data.length).toBe(expected.length)
            expect(controller.spawns()).toBe(1)
            expect(controller.terminations()).toBe(1)
        })
    }

    test('(new behaviour) T6 the tree may change right after start returns: the bytes are those of the tree as it was', async () => {
        const controller = fake()
        const tree = { a: text(1_200_000), b: text(1_200_000), c: Array.from({ length: 20 }, (_, i) => `item ${i}`), d: 'x' }
        const expected = referenceOf(structuredClone(tree))

        const job = start(tree)
        tree.c[3] = 'changed'
        tree.c.push('added')
        tree.d = 'changed'

        expect(controller.batchCount()).toBeGreaterThanOrEqual(3)
        await finishWorkerEvents()
        expectSameBytes(concat((await job.result()).data.pieces), expected)
    })

    test('(new behaviour) T9 success releases everything and result() is the same outcome object on every call', async () => {
        const controller = fake()
        const tree = trees.partialFlush()
        const expected = referenceOf(tree)

        const job = start(tree)
        await finishWorkerEvents()
        const first = await job.result()

        expect(first.via).toBe('worker')
        expectSameBytes(concat(first.data.pieces), expected)
        expect(job.heldBytes()).toBe(0)
        expect(job.pending()).toBe(false)
        expect(vi.getTimerCount()).toBe(0)
        expect(controller.terminations()).toBe(1)
        const second = await job.result()
        expect(second.data).toBe(first.data)
        first.data.pieces.length = 0
        expect((await job.result()).data.pieces).toHaveLength(0)
    })
})

describe('T3b a producer that overwrites its buffer', () => {
    const lengths = [
        ...Array.from({ length: 16 }, () => SLICE),
        ...Array.from({ length: 150 }, (_, j) => 1 + ((j * 7919) % 9000)),
        1_300_000,
        ...Array.from({ length: 300 }, (_, j) => 1 + (((j + 150) * 7919) % 9000)),
    ]

    function fill(target: Uint8Array, k: number) {
        for (let i = 0; i < target.length; i++) {
            target[i] = (k * 31 + i * 7 + (i >> 8)) & 0xff
        }
    }

    /** Every piece is a view of one scratch buffer, rewritten when the next piece is requested. */
    function* overwriting(): Generator<Uint8Array, void, undefined> {
        const scratch = new Uint8Array(2 * MIB)
        for (let k = 0; k < lengths.length; k++) {
            const view = scratch.subarray(0, lengths[k])
            fill(view, k)
            yield view
        }
    }

    function* copies(): Generator<Uint8Array, void, undefined> {
        for (let k = 0; k < lengths.length; k++) {
            const copy = new Uint8Array(lengths[k])
            fill(copy, k)
            yield copy
        }
    }

    const reference = (): Uint8Array => {
        const sink = createRisuSaveGzipSink()
        for (const piece of copies()) {
            sink.push(piece)
        }
        return concat(sink.finish().pieces)
    }

    test('(new behaviour) the worker row: five batches of the planned sizes, bytes equal to the sink over copies', async () => {
        const controller = fake()
        const expected = reference()

        const job = start({}, { parts: overwriting })

        expect(controller.batchCount()).toBe(5)
        expect(controller.batches.map((batch) => batch.length)).toEqual([1048576, 681975, 1300000, 1041993, 299457])
        await finishWorkerEvents()
        const result = await job.result()
        expect(result.via).toBe('worker')
        expectSameBytes(concat(result.data.pieces), expected)
    })

    test('(new behaviour) the fallback row: the kept copies, not views of the scratch, give the same bytes', async () => {
        const controller = fake({ failure: 'error' })
        const expected = reference()

        const job = start({}, { parts: overwriting })
        expect(job.heldBytes()).toBe(lengths.reduce((sum, length) => sum + length, 0))
        await finishWorkerEvents()
        const result = await job.result()

        expect(result.via).toBe('main')
        expect(result.reason).toBe('error')
        expectSameBytes(concat(result.data.pieces), expected)
        expect(controller.terminations()).toBe(1)
    })
})

describe('T3 every failure ends in the same bytes from the calling thread', () => {
    type Row = { name: string, options: FakeGzipOptions, reason: string }
    const rows: Row[] = [
        { name: 'error event', options: { failure: 'error' }, reason: 'error' },
        { name: 'messageerror event', options: { failure: 'messageerror' }, reason: 'messageerror' },
        { name: 'malformed id', options: { failure: { malformed: 'id' } }, reason: 'reply' },
        { name: 'malformed header', options: { failure: { malformed: 'header' } }, reason: 'reply' },
        { name: 'malformed length', options: { failure: { malformed: 'length' } }, reason: 'reply' },
        { name: 'malformed input', options: { failure: { malformed: 'input' } }, reason: 'reply' },
        { name: 'error reply', options: { failure: 'errorReply' }, reason: 'reply' },
    ]

    for (const treeName of ['compressible', 'partialFlush'] as const) {
        for (const row of rows) {
            test(`(new behaviour) ${treeName}: ${row.name} gives the I-1 bytes via main, one terminate, one main gzip`, async () => {
                const controller = fake(row.options)
                const tree = trees[treeName]()
                const expected = referenceOf(tree)
                const { lengths, total } = pieceLengths(tree)
                const pushes = countMainPushes(controller)

                const job = start(tree)
                expect(job.heldBytes()).toBe(total)
                await finishWorkerEvents()
                const result = await job.result()

                expect(result.via).toBe('main')
                expect(result.reason).toBe(row.reason)
                expectSameBytes(concat(result.data.pieces), expected)
                expect(controller.terminations()).toBe(1)
                expect(pushes.count()).toBe(expectedPushes(lengths))
                expect(job.heldBytes()).toBe(0)
            })
        }

        test(`(new behaviour) ${treeName}: a silent worker falls back at the timeout and not before`, async () => {
            const controller = fake({ failure: 'silent' })
            const tree = trees[treeName]()
            const expected = referenceOf(tree)
            const { total } = pieceLengths(tree)
            const budget = gzipWorkerTimeoutMs(total)

            const job = start(tree)
            await vi.advanceTimersByTimeAsync(budget - 1)
            expect(job.pending()).toBe(true)
            await vi.advanceTimersByTimeAsync(1)
            const result = await job.result()

            expect(result.via).toBe('main')
            expect(result.reason).toBe('timeout')
            expectSameBytes(concat(result.data.pieces), expected)
            expect(controller.terminations()).toBe(1)
            expect(vi.getTimerCount()).toBe(0)
        })

        for (const at of [1, 'end'] as const) {
            test(`(new behaviour) ${treeName}: a postMessage that throws (${at}) settles through main before start returns`, async () => {
                const controller = fake({ postThrowsAt: at })
                const tree = trees[treeName]()
                const expected = referenceOf(tree)

                const job = start(tree)
                const raced = await settledOrHang(job.result())

                expect(raced).not.toBe(HANG)
                if (raced === HANG) {
                    return
                }
                expect(raced.via).toBe('main')
                expect(raced.reason).toBe('post')
                expectSameBytes(concat(raced.data.pieces), expected)
                expect(controller.terminations()).toBe(1)
                expect(controller.endReceived()).toBe(false)
                expect(vi.getTimerCount()).toBe(0)
            })
        }
    }

    test('(new behaviour) no Worker and a constructor that throws take the inline path: no spawn, no copies', async () => {
        const tree = trees.partialFlush()
        const expected = referenceOf(tree)
        const { lengths } = pieceLengths(tree)
        noWorker()
        const pushes = countMainPushes(null)

        const absent = start(tree)
        const absentResult = await absent.result()
        expect(absent.pending()).toBe(false)
        expect(absent.heldBytes()).toBe(0)
        expect(absentResult.reason).toBe('no-worker')
        expectSameBytes(concat(absentResult.data.pieces), expected)
        expect(pushes.count()).toBe(expectedPushes(lengths))

        const controller = fake({ throwOnSpawn: true })
        const thrown = await start(tree).result()
        expect(thrown.reason).toBe('spawn')
        expectSameBytes(concat(thrown.data.pieces), expected)
        expect(controller.spawns()).toBe(0)
    })

    test('(new behaviour) a gzip that throws in the fallback rejects result(), and leaves nothing behind', async () => {
        const controller = fake({ failure: 'error' })
        const probe = freezeProbe()
        const original = fflate.Gzip.prototype.push
        vi.spyOn(fflate.Gzip.prototype, 'push').mockImplementation(function (this: InstanceType<typeof fflate.Gzip>, chunk: Uint8Array, final?: boolean) {
            if (!controller.inWorker()) {
                throw new Error('main gzip failed')
            }
            return original.call(this, chunk, final)
        })

        const job = start(trees.small(), { freeze: probe.watch })
        await finishWorkerEvents()
        const outcome = await settledOrHang(job.result().then(() => 'resolved', (error: unknown) => error))

        expect(outcome).toBeInstanceOf(Error)
        expect((outcome as Error).message).toBe('main gzip failed')
        expect(controller.terminations()).toBe(1)
        expect(job.heldBytes()).toBe(0)
        expect(probe.unsubscribed()).toBe(1)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('(new behaviour) a fallback that throws after the timeout already fired rejects a later result() without an unhandled rejection', async () => {
        const controller = fake({ failure: 'silent' })
        const original = fflate.Gzip.prototype.push
        vi.spyOn(fflate.Gzip.prototype, 'push').mockImplementation(function (this: InstanceType<typeof fflate.Gzip>, chunk: Uint8Array, final?: boolean) {
            if (!controller.inWorker()) {
                throw new Error('main gzip failed')
            }
            return original.call(this, chunk, final)
        })
        const tree = trees.small()
        const job = start(tree)

        await vi.advanceTimersByTimeAsync(gzipWorkerTimeoutMs(pieceLengths(tree).total))

        await expect(job.result()).rejects.toThrow('main gzip failed')
    })
})

describe('T5 the timeout', () => {
    test('(new behaviour) the budget is 30 s plus 250 ms per MiB', () => {
        expect(gzipWorkerTimeoutMs(0)).toBe(30_000)
        expect(gzipWorkerTimeoutMs(35 * MIB)).toBe(30_000 + 250 * 35)
        expect(gzipWorkerTimeoutMs(1024 * MIB)).toBe(30_000 + 250 * 1024)
    })

    test('(new behaviour) a held worker is waited for until the budget and then replaced by the calling thread', async () => {
        fake({ policy: 'hold' })
        const tree = trees.compressible()
        const budget = gzipWorkerTimeoutMs(pieceLengths(tree).total)

        const job = start(tree)
        await vi.advanceTimersByTimeAsync(budget - 1)
        expect(job.pending()).toBe(true)
        await vi.advanceTimersByTimeAsync(1)

        expect(job.pending()).toBe(false)
        expect((await job.result()).reason).toBe('timeout')
    })
})

describe('T7 the size limit', () => {
    const parts = () => [new Uint8Array(60), new Uint8Array(39), new Uint8Array(1)]

    test('(new behaviour) worker mode throws synchronously at the piece that reaches the limit, posting nothing and leaving no worker', () => {
        const controller = fake()
        const probe = freezeProbe()

        expect(() => start({}, { limit: 100, parts, freeze: probe.watch })).toThrow(risuSaveTooLargeError(100).message)
        expect(() => start({}, { limit: 100, parts, freeze: probe.watch })).toThrow(/database\.risudat.*100/)
        expect(controller.batchCount()).toBe(0)
        expect(controller.terminations()).toBe(2)
        expect(probe.unsubscribed()).toBe(2)
    })

    test('(new behaviour) the inline path throws the same error', () => {
        expect(() => start({}, { limit: 100, parts, disabled: true })).toThrow(risuSaveTooLargeError(100).message)
    })

    test('(new behaviour) a total just under the limit is accepted', async () => {
        fake()
        const job = start({}, { limit: 101, parts })
        await finishWorkerEvents()
        expect((await job.result()).via).toBe('worker')
    })

    test('(new behaviour) T7b a refusal at the call of the producer spawns nothing and subscribes to nothing', () => {
        const controller = fake()
        const probe = freezeProbe()
        const refusing = () => {
            throw new Error('module stub refused')
        }

        expect(() => start({}, { parts: refusing, freeze: probe.watch })).toThrow('module stub refused')
        expect(controller.spawns()).toBe(0)
        expect(probe.subscribed()).toBe(0)
    })
})

describe('T8 abort', () => {
    test('(new behaviour) abort while held rejects result(), terminates once, drops the copies and ignores a late reply', async () => {
        const controller = fake({ policy: 'hold' })
        const job = start(trees.partialFlush())
        const outcome = job.result().then(() => 'resolved', (error: unknown) => error)

        expect(job.pending()).toBe(true)
        job.abort()

        expect(controller.terminations()).toBe(1)
        expect(job.heldBytes()).toBe(0)
        expect(job.pending()).toBe(false)
        expect(vi.getTimerCount()).toBe(0)
        expect(await outcome).toBeInstanceOf(Error)
        controller.deliver()
        job.abort()
        expect(controller.terminations()).toBe(1)
    })
})

describe('T10 a frozen page', () => {
    test('(new behaviour) a page frozen at start goes inline without a worker', async () => {
        const controller = fake()
        const probe = freezeProbe()
        probe.setFrozen(true)
        const tree = trees.small()

        const job = start(tree, { freeze: probe.watch })

        expect(controller.spawns()).toBe(0)
        expect(job.heldBytes()).toBe(0)
        const result = await job.result()
        expect(result.reason).toBe('hidden')
        expectSameBytes(concat(result.data.pieces), referenceOf(tree))
    })

    test('(new behaviour) a page that is frozen while the worker is held falls back; a change that leaves it visible does not', async () => {
        const controller = fake({ policy: 'hold' })
        const probe = freezeProbe()
        const tree = trees.partialFlush()

        const job = start(tree, { freeze: probe.watch })
        probe.fire()
        expect(job.pending()).toBe(true)
        probe.setFrozen(true)
        probe.fire()

        expect(job.pending()).toBe(false)
        const result = await job.result()
        expect(result.via).toBe('main')
        expect(result.reason).toBe('hidden')
        expectSameBytes(concat(result.data.pieces), referenceOf(tree))
        expect(controller.terminations()).toBe(1)
        expect(probe.unsubscribed()).toBe(1)
    })
})

describe('T15 awaitDatabaseGzip', () => {
    test('(new behaviour) a held job calls the callback once before it settles, then resolves to the reply data', async () => {
        const controller = fake({ policy: 'hold' })
        const tree = trees.small()
        const onPendingWait = vi.fn()
        const job = start(tree)

        const waiting = awaitDatabaseGzip(job, new ExportCancelToken(), onPendingWait)
        expect(onPendingWait).toHaveBeenCalledTimes(1)
        expect(await settledOrHang(waiting)).toBe(HANG)
        controller.deliver()
        const data = await waiting

        expectSameBytes(concat(data.pieces), referenceOf(tree))
        expect(onPendingWait).toHaveBeenCalledTimes(1)
    })

    test('(new behaviour) an inline job never calls the callback', async () => {
        fake()
        const tree = trees.small()
        const onPendingWait = vi.fn()
        const job = start(tree, { disabled: true })

        const data = await awaitDatabaseGzip(job, new ExportCancelToken(), onPendingWait)

        expect(onPendingWait).not.toHaveBeenCalled()
        expectSameBytes(concat(data.pieces), referenceOf(tree))
    })

    test('(new behaviour) a cancel rejects the wait even when nothing aborts the job', async () => {
        fake({ policy: 'hold' })
        const token = new ExportCancelToken()
        const job = start(trees.small())

        const waiting = awaitDatabaseGzip(job, token)
        token.cancel()
        const outcome = await settledOrHang(waiting.then(() => 'resolved', (error: unknown) => error))

        expect(outcome).toBeInstanceOf(ExportCancelledError)
        job.abort()
    })

    test('(new behaviour) a job already settled by the timeout never calls the callback', async () => {
        fake({ failure: 'silent' })
        const tree = trees.small()
        const onPendingWait = vi.fn()
        const job = start(tree)
        await vi.advanceTimersByTimeAsync(gzipWorkerTimeoutMs(pieceLengths(tree).total))

        const data = await awaitDatabaseGzip(job, new ExportCancelToken(), onPendingWait)

        expect(onPendingWait).not.toHaveBeenCalled()
        expectSameBytes(concat(data.pieces), referenceOf(tree))
    })
})
