// @vitest-environment node
/**
 * The whole-file gunzip of `decodeRisuSave` and `decodeRisuSaveReporting` (`risuSave.ts`), which a body of
 * `SAVE_GUNZIP_WORKER_MIN_BYTES` or more hands to the `.rtb` block worker (`drive/rtbBlockWorker.ts`), run against the
 * fake worker (`drive/tests/fakeBlockWorker.ts`), which executes the real handler across a structured-clone boundary.
 *
 * Invariants under test: a large body is inflated off the calling thread at both inflate sites (the 'compressed'
 * branch and the legacy catch fallback); every worker failure of any kind is redone on the calling thread with the
 * caller's untouched bytes, so the value or the throw is the one the calling thread alone gives; a small body, a missing
 * `Worker` and a frozen page spawn nothing; every spawn is terminated.
 *
 * Labels: R2 and R3 are regression reproducers (red where the inflate is `fflate.decompressSync` on the calling
 * thread). The threshold, bytes-untouched and `postThrows` fallback tests are CG-new: they fail on the base. The
 * other fallback kinds, the legacy-fallback redo, the no-Worker and frozen-page tests and the damaged-body
 * comparisons are CG: they pass before and after, because the calling thread's own inflate gives the same value or throw.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ForageLike } from './forageBackedStore'

const calls = vi.hoisted(() => ({ onMain: 0, total: 0, inWorker: (): boolean => false }))
const transport = vi.hoisted(() => ({ frozen: false }))

vi.mock('fflate', async (importOriginal) => {
    const actual = await importOriginal<typeof import('fflate')>()
    return {
        ...actual,
        decompressSync: (...args: Parameters<typeof actual.decompressSync>) => {
            calls.total += 1
            if (!calls.inWorker()) {
                calls.onMain += 1
            }
            return actual.decompressSync(...args)
        },
    }
})

vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()
    return { ...actual, shouldBypassFrozenPagePaths: () => transport.frozen }
})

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

vi.mock(import('src/ts/alert'), () => ({
    alertClear: vi.fn(),
    alertWait: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return { alertStore: writable(null) } as unknown as typeof import('src/ts/stores.svelte')
})

import {
    MSGPACK_SAVE_HEADER_BYTES,
    SAVE_GUNZIP_WORKER_MIN_BYTES,
    decodeRisuSave,
    decodeRisuSaveReporting,
    encodeRisuSaveLegacy,
} from '../risuSave'
import { magicCompressedHeader } from '../risuSaveGzipSink'
import { installFakeBlockWorker, type FakeBlockController, type FakeBlockOptions } from 'src/ts/drive/tests/fakeBlockWorker'

const { gzipSync, gunzipSync, zlibSync, deflateSync } = await vi.importActual<typeof import('fflate')>('fflate')

const MIB = 1024 * 1024

let restores: (() => void)[] = []

beforeEach(() => {
    calls.onMain = 0
    calls.total = 0
    calls.inWorker = () => false
    transport.frozen = false
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'log').mockImplementation(() => { })
})

afterEach(() => {
    for (const restore of restores.reverse()) {
        restore()
    }
    restores = []
    vi.restoreAllMocks()
})

function fake(options: FakeBlockOptions = {}): FakeBlockController {
    const controller = installFakeBlockWorker(options)
    calls.inWorker = controller.inWorker
    restores.push(() => controller.uninstall())
    return controller
}

/** Base64 of a seeded byte stream: text that gzip cannot shrink much. */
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

/** The same text as strings of 60 characters; JSON text, which no msgpack encoder touches. */
function entropyChunks(chars: number, seed: number): string[] {
    const text = entropyText(chars, seed)
    const out: string[] = []
    for (let i = 0; i < text.length; i += 60) {
        out.push(text.slice(i, i + 60))
    }
    return out
}

/** Incompressible bytes; msgpack carries them as one binary value. */
function entropyBytes(length: number, seed: number): Uint8Array {
    return Buffer.from(entropyText(Math.ceil(length * 4 / 3), seed), 'base64').subarray(0, length)
}

/** A tree whose gzip body is larger than 1.5 MiB. */
const ENTROPY_TREE = { name: 'entropy', blob: entropyBytes(1_800_000, 11), tail: [1, 2, 3] }

function expectEntropyTree(value: unknown): void {
    const tree = value as { name: string, blob: Uint8Array, tail: number[] }
    expect(tree.name).toBe(ENTROPY_TREE.name)
    expect(tree.tail).toEqual(ENTROPY_TREE.tail)
    expect(Buffer.compare(Buffer.from(tree.blob), Buffer.from(ENTROPY_TREE.blob))).toBe(0)
}

/** The save the real producer writes: header, then the gzip of the msgpack tree. */
const LARGE_SAVE = encodeRisuSaveLegacy(ENTROPY_TREE, 'compression')

/** A 'compressed' save whose body (the bytes after the header) is `bodyLength` long, built from stored gzip blocks. */
function saveWithBody(padding: number): Uint8Array {
    const raw = encodeRisuSaveLegacy({ pad: new Uint8Array(padding) }).subarray(MSGPACK_SAVE_HEADER_BYTES)
    const body = gzipSync(raw, { level: 0, mtime: 0 })
    const out = new Uint8Array(magicCompressedHeader.length + body.length)
    out.set(magicCompressedHeader, 0)
    out.set(body, magicCompressedHeader.length)
    return out
}

function bodyLengthOf(save: Uint8Array): number {
    return save.length - magicCompressedHeader.length
}

/** The padding sizes whose body is exactly `target` long, and one byte short of it. */
function paddingsAround(target: number): { at: number, below: number } {
    let padding = target - 200
    while (bodyLengthOf(saveWithBody(padding)) < target) {
        padding += 1
    }
    const at = padding
    expect(bodyLengthOf(saveWithBody(at))).toBe(target)
    return { at, below: at - 1 }
}

describe('whole-file decode off the calling thread', () => {
    test('R2 (reproducer): a large compressed body is inflated in the worker, with the value of the calling thread', async () => {
        const controller = fake()
        expect(LARGE_SAVE.length).toBeGreaterThan(1.5 * MIB)

        const tree = await decodeRisuSave(LARGE_SAVE)
        const reported = await decodeRisuSaveReporting(LARGE_SAVE)

        expectEntropyTree(tree)
        expectEntropyTree(reported.db)
        expect(calls.onMain).toBe(0)
        expect(controller.decompressJobs()).toBe(2)
        expect(controller.spawns()).toBe(2)
        expect(controller.terminations()).toBe(2)
    })

    test('R3 (reproducer): the legacy catch fallback inflates a large headerless gzip in the worker', async () => {
        const controller = fake()
        const tree = { name: 'legacy', desc: entropyChunks(2_400_000, 23) }
        const legacy = gzipSync(new TextEncoder().encode(JSON.stringify(tree)), { mtime: 0 })
        expect(legacy.length).toBeGreaterThan(1.5 * MIB)

        const value = await decodeRisuSave(legacy)

        expect(value).toEqual(tree)
        expect(calls.onMain).toBe(0)
        expect(controller.decompressJobs()).toBe(1)
        expect(controller.terminations()).toBe(controller.spawns())
    })

    test('the threshold: one byte below spawns nothing, the threshold itself spawns one worker', async () => {
        const controller = fake()
        const { at, below } = paddingsAround(SAVE_GUNZIP_WORKER_MIN_BYTES)

        const small = await decodeRisuSave(saveWithBody(below))
        expect(controller.spawns()).toBe(0)
        expect(calls.onMain).toBe(1)
        expect((small as { pad: Uint8Array }).pad.length).toBe(below)

        const large = await decodeRisuSave(saveWithBody(at))
        expect(controller.spawns()).toBe(1)
        expect(controller.terminations()).toBe(1)
        expect(calls.onMain).toBe(1)
        expect((large as { pad: Uint8Array }).pad.length).toBe(at)
    })

    test('with no Worker the large body is inflated on the calling thread and spawns nothing', async () => {
        const tree = await decodeRisuSave(LARGE_SAVE)

        expectEntropyTree(tree)
        expect(calls.onMain).toBe(1)
    })

    test('a frozen page inflates on the calling thread and spawns nothing', async () => {
        const controller = fake()
        transport.frozen = true

        const tree = await decodeRisuSave(LARGE_SAVE)

        expectEntropyTree(tree)
        expect(controller.spawns()).toBe(0)
        expect(calls.onMain).toBe(1)
    })

    test('the caller\'s bytes are neither detached nor changed', async () => {
        const controller = fake()
        const copy = LARGE_SAVE.slice()

        await decodeRisuSave(LARGE_SAVE)

        expect(controller.decompressPosts[0].length).toBe(LARGE_SAVE.length - magicCompressedHeader.length)
        expect(LARGE_SAVE.byteLength).toBe(copy.byteLength)
        expect(Buffer.compare(Buffer.from(LARGE_SAVE), Buffer.from(copy))).toBe(0)
    })
})

describe('a worker failure is redone on the calling thread', () => {
    /** onMain: inflates redone on the calling thread over two decodes; a post that throws fails the first decode only. */
    const failures: { name: string, options: FakeBlockOptions, onMain: number }[] = [
        { name: 'error', options: { failure: 'error' }, onMain: 2 },
        { name: 'messageerror', options: { failure: 'messageerror' }, onMain: 2 },
        { name: 'errorReply', options: { failure: 'errorReply' }, onMain: 2 },
        { name: 'falseNegative', options: { failure: 'falseNegative' }, onMain: 2 },
        { name: 'malformed id', options: { failure: { malformed: 'id' } }, onMain: 2 },
        { name: 'malformed inflated', options: { failure: { malformed: 'inflated' } }, onMain: 2 },
        { name: 'postThrows', options: { postThrowsAt: 1 }, onMain: 1 },
        { name: 'throwOnSpawn', options: { throwOnSpawn: true }, onMain: 2 },
    ]

    test.each(failures)('$name: the value is the calling thread\'s, the bytes are untouched, every spawn ends', async ({ options, onMain }) => {
        const controller = fake(options)
        const copy = LARGE_SAVE.slice()

        const tree = await decodeRisuSave(LARGE_SAVE)
        const reported = await decodeRisuSaveReporting(LARGE_SAVE)

        expectEntropyTree(tree)
        expectEntropyTree(reported.db)
        expect(calls.onMain).toBe(onMain)
        expect(controller.terminations()).toBe(controller.spawns())
        expect(Buffer.compare(Buffer.from(LARGE_SAVE), Buffer.from(copy))).toBe(0)
    })

    test('the legacy catch fallback redoes a failed worker inflate as well', async () => {
        const controller = fake({ failure: 'errorReply' })
        const tree = { name: 'legacy', desc: entropyChunks(2_400_000, 29) }
        const legacy = gzipSync(new TextEncoder().encode(JSON.stringify(tree)), { mtime: 0 })

        expect(await decodeRisuSave(legacy)).toEqual(tree)
        expect(calls.onMain).toBe(1)
        expect(controller.terminations()).toBe(controller.spawns())
    })
})

describe('a damaged large body throws what the calling thread throws', () => {
    async function outcome(run: () => Promise<unknown>): Promise<string> {
        try {
            await run()
            return 'returned'
        }
        catch (error) {
            return `${(error as Error).constructor.name}: ${(error as Error).message}`
        }
    }

    const damaged: { name: string, bytes: () => Uint8Array }[] = [
        { name: 'truncated', bytes: () => LARGE_SAVE.subarray(0, LARGE_SAVE.length - 4000) },
        { name: 'garbage after the header', bytes: () => {
            const out = new Uint8Array(magicCompressedHeader.length + 2 * MIB)
            out.set(magicCompressedHeader, 0)
            out.fill(0xA7, magicCompressedHeader.length)
            return out
        } },
        { name: 'an uncompressed body', bytes: () => {
            const body = gunzipSync(LARGE_SAVE.subarray(magicCompressedHeader.length))
            const out = new Uint8Array(magicCompressedHeader.length + body.length)
            out.set(magicCompressedHeader, 0)
            out.set(body, magicCompressedHeader.length)
            return out
        } },
        ...[1000, -1000, -1].map((delta) => ({ name: `a gzip ISIZE ${delta > 0 ? '+' : ''}${delta}`, bytes: () => {
            const out = LARGE_SAVE.slice()
            const view = new DataView(out.buffer, out.byteOffset + out.length - 4, 4)
            view.setUint32(0, (view.getUint32(0, true) + delta) >>> 0, true)
            return out
        } })),
        { name: 'a zlib body', bytes: () => withBody(zlibSync(rawOfLargeSave())) },
        { name: 'a raw deflate body', bytes: () => withBody(deflateSync(rawOfLargeSave())) },
    ]

    function rawOfLargeSave(): Uint8Array {
        return gunzipSync(LARGE_SAVE.subarray(magicCompressedHeader.length))
    }

    function withBody(body: Uint8Array): Uint8Array {
        const out = new Uint8Array(magicCompressedHeader.length + body.length)
        out.set(magicCompressedHeader, 0)
        out.set(body, magicCompressedHeader.length)
        return out
    }

    test.each(damaged)('$name: strict and lenient, with and without a Worker', async ({ bytes }) => {
        const input = bytes()
        const reference = {
            strict: await outcome(() => decodeRisuSave(input, { strict: true })),
            lenient: await outcome(() => decodeRisuSave(input)),
            reporting: await outcome(() => decodeRisuSaveReporting(input)),
        }

        const controller = fake()
        const withWorker = {
            strict: await outcome(() => decodeRisuSave(input, { strict: true })),
            lenient: await outcome(() => decodeRisuSave(input)),
            reporting: await outcome(() => decodeRisuSaveReporting(input)),
        }

        expect(withWorker).toEqual(reference)
        expect(controller.terminations()).toBe(controller.spawns())
    })
})
