/**
 * The Android byte transport (`src/ts/storage/tauriByteTransport.ts`) against
 * the in-memory stand-in for its three Rust commands (`tauriChunkFake.ts`).
 * The Rust side (temp file, flushes, rename, key rules) is tested in
 * `src-tauri/src/chunked_io.rs`; a pass here is not evidence about it or about
 * the native bridge.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = await vi.hoisted(async () => {
    const fs = (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true })
    const chunk = (await import('src/ts/storage/tests/tauriChunkFake')).createChunkedInvoke(fs)
    const state: { os: string | 'throws', override: ((command: string, args?: unknown) => Promise<unknown>) | undefined } = {
        os: 'android',
        override: undefined,
    }
    return { fs, chunk, state }
})

vi.mock('@tauri-apps/plugin-os', () => ({
    type: () => {
        if (h.state.os === 'throws') {
            throw new TypeError('the shell is missing')
        }
        return h.state.os
    },
}))
vi.mock('@tauri-apps/api/core', () => ({
    invoke: (command: string, args?: unknown) => (h.state.override ? h.state.override(command, args) : h.chunk.invoke(command, args)),
}))

import {
    bytesToBase64,
    createChunkedWriter,
    isAndroidTransport,
    RangeReadChangedError,
    READ_PIECE_BYTES,
    readRanged,
    setRangeReadClockForTest,
    takeRangeReadStats,
    WRITE_CHUNK_BYTES,
    writeChunked,
} from 'src/ts/storage/tauriByteTransport'

const KEY = 'blocks/gen/c/6162'
const OLD = Uint8Array.from([9, 9, 9])

function patterned(length: number): Uint8Array {
    return Uint8Array.from({ length }, (_, i) => (i * 7 + 3) % 251)
}

function stored(key: string): number[] | undefined {
    const bytes = h.fs.files.get(key)
    return bytes === undefined ? undefined : Array.from(bytes)
}

function leftoverTemps(): string[] {
    return Array.from(h.fs.files.keys()).filter((key) => /risu-write-[0-9a-f]{16}\.tmp$/.test(key))
}

beforeEach(() => {
    h.fs.reset()
    h.chunk.reset()
    h.state.os = 'android'
    h.state.override = undefined
})

describe('isAndroidTransport', () => {
    test.each([['android', true], ['windows', false], ['macos', false], ['linux', false], ['ios', false]] as const)(
        'answers for the %s operating system',
        (os, expected) => {
            h.state.os = os
            expect(isAndroidTransport()).toBe(expected)
        },
    )

    test('answers false, and does not throw, where the operating-system plugin cannot answer', () => {
        h.state.os = 'throws'
        expect(isAndroidTransport()).toBe(false)
    })

    test('looks at the operating system on every call', () => {
        h.state.os = 'windows'
        expect(isAndroidTransport()).toBe(false)
        h.state.os = 'android'
        expect(isAndroidTransport()).toBe(true)
    })
})

// Compatibility guards: every test below also passes on the previous encoder,
// since the contract is unchanged output. There is no behavioural reproducer for
// the speed change.
function randomBytes(length: number): Uint8Array {
    const out = new Uint8Array(length)
    // getRandomValues refuses more than 65536 bytes per call.
    for (let start = 0; start < length; start += 0x10000) {
        crypto.getRandomValues(out.subarray(start, Math.min(start + 0x10000, length)))
    }
    return out
}

function reference(bytes: Uint8Array): string {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length).toString('base64')
}

/** Empty when the texts are equal, else the first differing index: a failed `toBe` on multi-MiB strings would spend minutes building its diff. */
function mismatch(actual: string, expected: string): string {
    if (actual === expected) {
        return ''
    }
    let index = 0
    while (index < actual.length && index < expected.length && actual[index] === expected[index]) {
        index++
    }
    return `first difference at ${index} (lengths ${actual.length} and ${expected.length})`
}

/** Empty when the stored bytes equal `expected`, else the first differing index: a failed `toEqual` on multi-MiB arrays would spend minutes building its diff. */
function byteMismatch(actual: readonly number[] | undefined, expected: Uint8Array): string {
    if (actual === undefined) {
        return 'nothing stored'
    }
    const common = Math.min(actual.length, expected.length)
    for (let index = 0; index < common; index++) {
        if (actual[index] !== expected[index]) {
            return `first difference at ${index}`
        }
    }
    return actual.length === expected.length ? '' : `lengths ${actual.length} and ${expected.length}`
}

function expectReference(bytes: Uint8Array): void {
    expect(mismatch(bytesToBase64(bytes), reference(bytes))).toBe('')
}

describe('bytesToBase64', () => {
    test('encodes every length from 0 to 300 as the reference encoding does', () => {
        for (let length = 0; length <= 300; length++) {
            expectReference(patterned(length))
        }
    })

    test.each([0x1fff, 0x2000, 0x2001, 0x4000, 0x4005, 3 * 0x2000 + 2, 3 * 0x4000 - 1, 3 * 0x4000, 3 * 0x4000 + 1, 3 * 0x4000 + 2, 6 * 0x4000 + 1])(
        'encodes %i bytes as the reference encoding does',
        (length) => {
            expectReference(randomBytes(length))
        },
    )

    test('encodes a few MiB of random bytes as the reference encoding does', () => {
        expectReference(randomBytes(4 * 1024 * 1024 + 2))
    })

    test('encodes every byte value in every position of a group', () => {
        expectReference(Uint8Array.from({ length: 256 * 3 + 2 }, (_, i) => (i * 5 + (i >> 8)) & 255))
    })

    test('reports the first differing index of unequal texts without a diff', () => {
        expect(mismatch('abcd', 'abcd')).toBe('')
        expect(mismatch('abXd', 'abcd')).toBe('first difference at 2 (lengths 4 and 4)')
        expect(mismatch('ab', 'abcd')).toBe('first difference at 2 (lengths 2 and 4)')
    })

    test.each([[0, 0], [1, 0], [1, 1], [2, 5], [3, 7], [5, 100], [7, 40000]])(
        'encodes only the bytes of a view at offset %i of length %i, not the buffer behind it',
        (offset, length) => {
            const whole = randomBytes(offset + length + 11)
            const view = whole.subarray(offset, offset + length)
            expect(mismatch(bytesToBase64(view), Buffer.from(whole.slice(offset, offset + length)).toString('base64'))).toBe('')
        },
    )
})

describe('writeChunked', () => {
    test.each([0, 1, 3, 4, 5, 7, 8, 9, 23])('puts exactly the input at the key for %i bytes in chunks of 4', async (length) => {
        const input = patterned(length)

        await writeChunked(KEY, input, true, 4)

        expect(stored(KEY)).toEqual(Array.from(input))
        expect(leftoverTemps()).toEqual([])
        expect(h.chunk.callsOf('write_chunk')).toHaveLength(Math.max(1, Math.ceil(length / 4)))
        expect(h.chunk.callsOf('abort_chunked')).toEqual([])
    })

    test('puts exactly the bytes of an input that is a view with a non-zero offset', async () => {
        const whole = patterned(40)
        const view = whole.subarray(5, 30)

        await writeChunked(KEY, view, false, 8)

        expect(stored(KEY)).toEqual(Array.from(whole.slice(5, 30)))
    })

    test('splits at the chunk size: offsets run on from zero, only the last chunk says so, and none is larger than a chunk', async () => {
        const input = patterned(WRITE_CHUNK_BYTES * 2 + 12345)

        await writeChunked(KEY, input, true)

        const chunks = h.chunk.callsOf('write_chunk')
        expect(chunks.map((call) => call.args.offset)).toEqual([0, WRITE_CHUNK_BYTES, WRITE_CHUNK_BYTES * 2])
        expect(chunks.map((call) => call.args.last)).toEqual([false, false, true])
        expect(h.chunk.chunkSizes).toEqual([WRITE_CHUNK_BYTES, WRITE_CHUNK_BYTES, 12345])
        expect(byteMismatch(stored(KEY), input)).toBe('')
    })

    test('an input of exactly one chunk is a single call, and one byte more is two', async () => {
        await writeChunked(KEY, patterned(WRITE_CHUNK_BYTES), true)
        expect(h.chunk.callsOf('write_chunk')).toHaveLength(1)

        h.chunk.reset()
        await writeChunked(KEY, patterned(WRITE_CHUNK_BYTES + 1), true)
        expect(h.chunk.callsOf('write_chunk')).toHaveLength(2)
    })

    test('sends the key as given, one 16-digit lowercase hex id on every chunk, and the durable flag', async () => {
        await writeChunked('assets/abc', patterned(10), false, 4)

        const chunks = h.chunk.callsOf('write_chunk')
        expect(chunks.every((call) => call.args.key === 'assets/abc')).toBe(true)
        expect(chunks.every((call) => call.args.durable === false)).toBe(true)
        const ids = new Set(chunks.map((call) => call.args.id))
        expect(ids.size).toBe(1)
        expect(String(Array.from(ids)[0])).toMatch(/^[0-9a-f]{16}$/)
    })

    test('two writes use two ids, so their temp files are separate', async () => {
        await writeChunked(KEY, patterned(5), true, 4)
        await writeChunked(KEY, patterned(5), true, 4)

        const ids = h.chunk.callsOf('write_chunk').map((call) => call.args.id)
        expect(new Set(ids).size).toBe(2)
    })

    test('a rejected chunk stops every later chunk', async () => {
        h.chunk.failWrites(({ offset }) => (offset === 8 ? 'boom' : undefined))

        await expect(writeChunked(KEY, patterned(20), true, 4)).rejects.toBe('boom')

        expect(h.chunk.callsOf('write_chunk').map((call) => call.args.offset)).toEqual([0, 4, 8])
    })

    describe('a failure', () => {
        beforeEach(() => {
            h.fs.plant(KEY, OLD)
        })

        test('at chunk 0 rejects with the original error, keeps the old bytes, leaves no temp and sends no abort', async () => {
            h.chunk.failWrites(({ offset }) => (offset === 0 ? 'disk full (os error 28)' : undefined))

            await expect(writeChunked(KEY, patterned(20), true, 4)).rejects.toBe('disk full (os error 28)')

            expect(stored(KEY)).toEqual(Array.from(OLD))
            expect(leftoverTemps()).toEqual([])
            expect(h.chunk.callsOf('abort_chunked')).toEqual([])
        })

        test('at a later chunk rejects with the original error, aborts the same write, and keeps the old bytes', async () => {
            h.chunk.failWrites(({ offset }) => (offset === 12 ? 'disk full (os error 28)' : undefined))

            await expect(writeChunked(KEY, patterned(20), true, 4)).rejects.toBe('disk full (os error 28)')

            const aborts = h.chunk.callsOf('abort_chunked')
            expect(aborts).toHaveLength(1)
            expect(aborts[0].args.key).toBe(KEY)
            expect(aborts[0].args.id).toBe(h.chunk.callsOf('write_chunk')[0].args.id)
            expect(stored(KEY)).toEqual(Array.from(OLD))
            expect(leftoverTemps()).toEqual([])
        })

        test('at the last chunk (the flush or the rename) rejects with the original error and keeps the old bytes', async () => {
            h.chunk.failWrites(({ last }) => (last ? 'failed to rename (os error 5)' : undefined))

            await expect(writeChunked(KEY, patterned(20), true, 4)).rejects.toBe('failed to rename (os error 5)')

            expect(stored(KEY)).toEqual(Array.from(OLD))
            expect(leftoverTemps()).toEqual([])
        })

        test('is reported as the original error even when the abort fails too', async () => {
            h.chunk.failWrites(({ offset }) => (offset === 4 ? 'first error' : undefined))
            h.chunk.failAborts('abort error')

            await expect(writeChunked(KEY, patterned(20), true, 4)).rejects.toBe('first error')

            expect(stored(KEY)).toEqual(Array.from(OLD))
        })

        test('on a key that does not exist yet leaves the key absent', async () => {
            h.chunk.failWrites(({ offset }) => (offset === 8 ? 'boom' : undefined))

            await expect(writeChunked('blocks/new/x', patterned(20), true, 4)).rejects.toBe('boom')

            expect(stored('blocks/new/x')).toBeUndefined()
            expect(leftoverTemps()).toEqual([])
        })
    })

    // Compatibility guard: the chunk the command accepts at most goes through in one call (the fake refuses a larger one).
    test('a value of exactly WRITE_CHUNK_BYTES is one write_chunk call carrying all of it', async () => {
        const bytes = new Uint8Array(WRITE_CHUNK_BYTES).fill(7)

        await writeChunked(KEY, bytes, true)

        expect(h.chunk.callsOf('write_chunk')).toHaveLength(1)
        expect(h.chunk.chunkSizes).toEqual([8 * 1024 * 1024])
        expect(h.fs.files.get(KEY)?.length).toBe(WRITE_CHUNK_BYTES)
        expect(leftoverTemps()).toEqual([])
    })

    // Compatibility guard on the stand-in: a chunk above the command's cap is refused, so a writer that outgrew
    // WRITE_CHUNK_BYTES would fail here.
    test('a chunk one byte above WRITE_CHUNK_BYTES is refused by the stand-in and leaves nothing', async () => {
        await expect(writeChunked(KEY, new Uint8Array(WRITE_CHUNK_BYTES + 1), true, WRITE_CHUNK_BYTES + 1)).rejects.toMatch(/above the/)

        expect(h.fs.files.has(KEY)).toBe(false)
        expect(leftoverTemps()).toEqual([])
    })

    test('a failure of the second WRITE_CHUNK_BYTES chunk rejects, aborts the same write and leaves no file at the key', async () => {
        h.chunk.failWrites(({ offset }) => (offset === WRITE_CHUNK_BYTES ? 'disk full (os error 28)' : undefined))

        await expect(writeChunked(KEY, new Uint8Array(2 * WRITE_CHUNK_BYTES + 5).fill(3), true)).rejects.toBe('disk full (os error 28)')

        expect(h.chunk.callsOf('write_chunk').map((call) => call.args.offset)).toEqual([0, WRITE_CHUNK_BYTES])
        const aborts = h.chunk.callsOf('abort_chunked')
        expect(aborts).toHaveLength(1)
        expect(aborts[0].args.id).toBe(h.chunk.callsOf('write_chunk')[0].args.id)
        expect(h.fs.files.has(KEY)).toBe(false)
        expect(leftoverTemps()).toEqual([])
    })})

describe('readRanged', () => {
    function plant(length: number): Uint8Array {
        const bytes = patterned(length)
        h.fs.plant('assets/x', bytes)
        return bytes
    }

    test.each([0, 1, 9, 10, 11, 19, 20, 21, 25, 30, 31])('returns exactly the %i bytes of the file in pieces of 10', async (length) => {
        const bytes = plant(length)

        const read = await readRanged('assets/x', 10)

        expect(Array.from(read)).toEqual(Array.from(bytes))
        expect(h.chunk.callsOf('read_range')).toHaveLength(Math.max(1, Math.ceil(length / 10)))
    })

    test('a file of the piece size costs one call and one byte more costs two', async () => {
        plant(READ_PIECE_BYTES)
        await readRanged('assets/x')
        expect(h.chunk.callsOf('read_range')).toHaveLength(1)

        h.chunk.reset()
        const bytes = plant(READ_PIECE_BYTES + 1)
        const read = await readRanged('assets/x')
        expect(h.chunk.callsOf('read_range')).toHaveLength(2)
        expect(read.length).toBe(bytes.length)
        expect(read[read.length - 1]).toBe(bytes[bytes.length - 1])
    })

    test('asks for the whole file from offset 0 first and for the rest after it', async () => {
        plant(25)

        await readRanged('assets/x', 10)

        expect(h.chunk.callsOf('read_range').map((call) => [call.args.key, call.args.offset, call.args.len])).toEqual([
            ['assets/x', 0, 10],
            ['assets/x', 10, 10],
            ['assets/x', 20, 5],
        ])
    })

    test('a missing file rejects with the command error after one call', async () => {
        await expect(readRanged('assets/gone', 10)).rejects.toEqual(expect.stringMatching(/\(os error 2\)$/))

        expect(h.chunk.callsOf('read_range')).toHaveLength(1)
    })

    test('a piece shorter than asked is not padded: the read goes on from the bytes it got', async () => {
        const bytes = plant(25)
        h.chunk.hooks.limit = ({ index }) => (index >= 1 ? 3 : undefined)

        const read = await readRanged('assets/x', 10)

        expect(Array.from(read)).toEqual(Array.from(bytes))
    })

    test('a piece that returns nothing before the end restarts the read twice and then rejects', async () => {
        plant(25)
        h.chunk.hooks.limit = ({ index }) => (index % 2 === 1 ? 0 : undefined)

        const outcome = readRanged('assets/x', 10)

        await expect(outcome).rejects.toBeInstanceOf(RangeReadChangedError)
        expect(h.chunk.callsOf('read_range')).toHaveLength(6)
    })

    test('a first piece that returns nothing of a non-empty file rejects instead of returning zeros', async () => {
        plant(25)
        h.chunk.hooks.limit = () => 0

        await expect(readRanged('assets/x', 10)).rejects.toBeInstanceOf(RangeReadChangedError)
    })

    test('a file replaced between pieces restarts the read, and the result comes from one file only', async () => {
        plant(25)
        const replacement = Uint8Array.from({ length: 25 }, () => 200)
        h.chunk.hooks.before = ({ index }) => {
            if (index === 1) {
                h.fs.files.set('assets/x', replacement.slice())
            }
        }

        const read = await readRanged('assets/x', 10)

        expect(Array.from(read)).toEqual(Array.from(replacement))
        expect(h.chunk.callsOf('read_range')).toHaveLength(2 + 3)
    })

    test('a file whose size changes between pieces restarts the read', async () => {
        plant(25)
        const grown = patterned(40)
        h.chunk.hooks.before = ({ index }) => {
            if (index === 1) {
                h.fs.files.set('assets/x', grown.slice())
            }
        }

        const read = await readRanged('assets/x', 10)

        expect(Array.from(read)).toEqual(Array.from(grown))
    })

    test('a file that keeps changing rejects after the first read and two restarts', async () => {
        plant(25)
        h.chunk.hooks.before = ({ index }) => {
            if (index % 2 === 1) {
                h.fs.files.set('assets/x', patterned(25))
            }
        }

        await expect(readRanged('assets/x', 10)).rejects.toBeInstanceOf(RangeReadChangedError)

        expect(h.chunk.callsOf('read_range')).toHaveLength(6)
    })

    test('a file deleted between pieces is not reported as absent by that read: it restarts, and only the restart finds it missing', async () => {
        plant(25)
        h.chunk.hooks.before = ({ index }) => {
            if (index === 1) {
                h.fs.files.delete('assets/x')
            }
        }

        await expect(readRanged('assets/x', 10)).rejects.toEqual(expect.stringMatching(/\(os error 2\)$/))

        expect(h.chunk.callsOf('read_range')).toHaveLength(3)
    })

    test('an answer longer than the file rejects without restarting', async () => {
        h.state.override = async () => {
            const out = new Uint8Array(20 + 56)
            new DataView(out.buffer, 20).setBigUint64(0, 10n, true)
            return out.buffer
        }

        await expect(readRanged('assets/x', 10)).rejects.toThrow(/10-byte file/)
    })

    test('an answer shorter than the trailer rejects', async () => {
        h.state.override = async () => new Uint8Array(10).buffer

        await expect(readRanged('assets/x', 10)).rejects.toThrow(/trailer/)
    })

    test('accepts a response delivered as a number array', async () => {
        h.state.override = async () => {
            const out = new Uint8Array(3 + 56)
            out.set([7, 8, 9], 0)
            new DataView(out.buffer, 3).setBigUint64(0, 3n, true)
            return Array.from(out)
        }

        expect(Array.from(await readRanged('assets/x', 10))).toEqual([7, 8, 9])
    })
})

describe('the flush status of a durable chunked write', () => {
    test('a command that answers no status leaves flushed absent, never true', async () => {
        expect(await writeChunked(KEY, patterned(10), true, 4)).toBeUndefined()
        expect(stored(KEY)).toEqual(Array.from(patterned(10)))
    })

    test('every chunk reporting a clean flush gives true', async () => {
        h.chunk.reportFlushes()

        expect(await writeChunked(KEY, patterned(10), true, 4)).toBe(true)
    })

    test('a failed flush on the first chunk or on the last gives false and the bytes are still written', async () => {
        h.chunk.reportFlushes()
        for (const failing of [(call: { offset: number }) => call.offset === 0, (call: { last: boolean }) => call.last]) {
            h.fs.reset()
            h.chunk.failFlushes(failing)

            expect(await writeChunked(KEY, patterned(10), true, 4)).toBe(false)
            expect(stored(KEY)).toEqual(Array.from(patterned(10)))
        }
    })

    test('a non-durable write reports nothing even when the command answers a status', async () => {
        h.chunk.reportFlushes()

        expect(await writeChunked(KEY, patterned(10), false, 4)).toBeUndefined()
    })

    test('a finalKey that already holds a file is kept and reports false', async () => {
        h.chunk.reportFlushes()
        h.fs.files.set('assets/final.png', OLD)
        const writer = createChunkedWriter('assets/provisional.png', { durable: true, chunkBytes: 4 })

        await writer.write(patterned(10))
        await writer.finish('assets/final.png')

        expect(writer.flushed).toBe(false)
        expect(stored('assets/final.png')).toEqual(Array.from(OLD))
        expect(leftoverTemps()).toEqual([])
    })

    test('a clean write onto a new finalKey reports true, and flushed is absent before finish', async () => {
        h.chunk.reportFlushes()
        const writer = createChunkedWriter('assets/provisional.png', { durable: true, chunkBytes: 4 })

        await writer.write(patterned(10))
        expect(writer.flushed).toBeUndefined()
        await writer.finish('assets/final.png')

        expect(writer.flushed).toBe(true)
    })

    test('one chunk without a status leaves it unknown, and a reported failure still wins', async () => {
        h.state.override = async (command, args) => {
            const answer = await h.chunk.invoke(command, args)
            const offset = (args as { offset?: number }).offset
            if (command === 'write_chunk' && offset === 4) {
                return undefined
            }
            return answer
        }
        h.chunk.reportFlushes()
        expect(await writeChunked(KEY, patterned(10), true, 4)).toBeUndefined()

        h.fs.reset()
        h.chunk.failFlushes((call) => call.last)
        expect(await writeChunked(KEY, patterned(10), true, 4)).toBe(false)
    })
})

// New behaviour of a measurement build (vitest runs as one): the counter of `read_range` invokes the export notes report.
// The clock is the test's own, so every figure below is exact.
describe('takeRangeReadStats', () => {
    let now = 0

    /** An invoke whose answer the test releases: a 3-byte file in one piece. */
    function heldReads(): { release: (index: number) => void, reject: (index: number, reason: unknown) => void } {
        const pending: Array<{ resolve: (value: unknown) => void, reject: (reason: unknown) => void }> = []
        h.state.override = () => new Promise((resolve, reject) => { pending.push({ resolve, reject }) })
        const reply = () => {
            const out = new Uint8Array(3 + 56)
            out.set([7, 8, 9], 0)
            new DataView(out.buffer, 3).setBigUint64(0, 3n, true)
            return out.buffer
        }
        return {
            release: (index) => pending[index].resolve(reply()),
            reject: (index, reason) => pending[index].reject(reason),
        }
    }

    beforeEach(() => {
        now = 0
        setRangeReadClockForTest(() => now)
    })

    afterEach(() => {
        setRangeReadClockForTest(null)
    })

    test('counts every invoke of a ranged read and adds up their milliseconds, with the wall time of serial reads equal to the sum', async () => {
        h.fs.plant('assets/x', patterned(25))
        setRangeReadClockForTest(() => (now += 5))

        const read = await readRanged('assets/x', 10)

        expect(read.length).toBe(25)
        expect(takeRangeReadStats()).toEqual({ reads: 3, ms: 15, wallMs: 15, store2Reads: 0, store2Ms: 0, maxInFlight: 1 })
    })

    test('invokes in flight together add up to more than the wall time, and a store2 key is counted on its own', async () => {
        const held = heldReads()

        now = 0
        const first = readRanged('store2/a/x', 10)
        now = 10
        const second = readRanged('assets/y', 10)
        await Promise.resolve()
        now = 30
        held.release(0)
        await first
        now = 50
        held.release(1)
        await second

        // First: 0 to 30. Second: 10 to 50. At least one was in flight from 0 to 50.
        expect(takeRangeReadStats()).toEqual({ reads: 2, ms: 70, wallMs: 50, store2Reads: 1, store2Ms: 30, maxInFlight: 2 })
    })

    test('a take clears the counts, and an invoke in flight across it counts its wall time on both sides', async () => {
        const held = heldReads()

        now = 0
        const read = readRanged('assets/x', 10)
        await Promise.resolve()
        now = 40
        expect(takeRangeReadStats()).toEqual({ reads: 0, ms: 0, wallMs: 40, store2Reads: 0, store2Ms: 0, maxInFlight: 1 })
        now = 100
        held.release(0)
        await read

        expect(takeRangeReadStats()).toEqual({ reads: 1, ms: 100, wallMs: 60, store2Reads: 0, store2Ms: 0, maxInFlight: 1 })
        expect(takeRangeReadStats()).toEqual({ reads: 0, ms: 0, wallMs: 0, store2Reads: 0, store2Ms: 0, maxInFlight: 0 })
    })

    test('a rejected invoke is counted and its rejection reaches the caller unchanged', async () => {
        const held = heldReads()

        now = 0
        const read = readRanged('store2/a/x', 10)
        await Promise.resolve()
        now = 7
        held.reject(0, 'the command failed (os error 5)')

        await expect(read).rejects.toBe('the command failed (os error 5)')
        expect(takeRangeReadStats()).toEqual({ reads: 1, ms: 7, wallMs: 7, store2Reads: 1, store2Ms: 7, maxInFlight: 1 })
    })

    test('a clock that throws loses the figures and nothing else: the read returns its bytes and later takes still answer', async () => {
        h.fs.plant('assets/x', patterned(25))
        setRangeReadClockForTest(() => { throw new Error('the clock failed') })

        const read = await readRanged('assets/x', 10)

        expect(Array.from(read)).toEqual(Array.from(patterned(25)))
        expect(takeRangeReadStats()).toEqual({ reads: 0, ms: 0, wallMs: 0, store2Reads: 0, store2Ms: 0, maxInFlight: 0 })
        expect(takeRangeReadStats()).toEqual({ reads: 0, ms: 0, wallMs: 0, store2Reads: 0, store2Ms: 0, maxInFlight: 0 })
    })

    test('a clock that fails only when the invoke ends loses that record and nothing else: the bytes arrive and nothing is left in flight', async () => {
        h.fs.plant('assets/x', patterned(3))
        let reading = 0
        setRangeReadClockForTest(() => {
            if (++reading === 2) {
                throw new Error('the clock failed')
            }
            return reading
        })

        const read = await readRanged('assets/x', 10)

        expect(Array.from(read)).toEqual(Array.from(patterned(3)))
        expect(takeRangeReadStats()).toEqual({ reads: 0, ms: 0, wallMs: 0, store2Reads: 0, store2Ms: 0, maxInFlight: 1 })
    })

    // New behaviour: the peak of invokes in flight, which the export note prints as `rangeMaxInFlight`.
    test('maxInFlight is the true peak of overlapping invokes, not their total', async () => {
        const held = heldReads()

        const first = readRanged('assets/a', 10)
        await Promise.resolve()
        held.release(0)
        await first
        const second = readRanged('assets/b', 10)
        const third = readRanged('assets/c', 10)
        await Promise.resolve()
        held.release(1)
        held.release(2)
        await Promise.all([second, third])

        // Three invokes ran in all, never more than two at once.
        expect(takeRangeReadStats()).toMatchObject({ reads: 3, maxInFlight: 2 })
    })

    test('the peak survives a take: an invoke in flight across it counts in the next window, and a second overlap reports 2', async () => {
        const held = heldReads()

        const first = readRanged('assets/a', 10)
        await Promise.resolve()
        expect(takeRangeReadStats()).toMatchObject({ maxInFlight: 1 })
        // The window after the take starts at the invoke still in flight, not at zero.
        expect(takeRangeReadStats()).toMatchObject({ reads: 0, maxInFlight: 1 })
        const second = readRanged('assets/b', 10)
        await Promise.resolve()
        held.release(0)
        held.release(1)
        await Promise.all([first, second])

        expect(takeRangeReadStats()).toMatchObject({ reads: 2, maxInFlight: 2 })
        expect(takeRangeReadStats()).toMatchObject({ maxInFlight: 0 })
    })
})