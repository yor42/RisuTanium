/**
 * The encode look-ahead of `createChunkedWriter` (#1248): while one chunk's call
 * is pending the next chunk is encoded, and the next call still goes only after
 * the previous one settles. The encode is observed through `TextDecoder.decode`,
 * which `bytesToBase64` calls once per table step. Mocked commands prove the
 * page's ordering, not the native bridge or the Rust append rule.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = await vi.hoisted(async () => {
    const fs = (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true })
    const chunk = (await import('src/ts/storage/tests/tauriChunkFake')).createChunkedInvoke(fs)
    const state: { override: ((command: string, args?: unknown) => Promise<unknown>) | undefined } = { override: undefined }
    return { fs, chunk, state }
})

vi.mock('@tauri-apps/plugin-os', () => ({ type: () => 'android' }))
vi.mock('@tauri-apps/api/core', () => ({
    invoke: (command: string, args?: unknown) => (h.state.override ? h.state.override(command, args) : h.chunk.invoke(command, args)),
}))

import { createChunkedWriter, writeChunked } from 'src/ts/storage/tauriByteTransport'

const KEY = 'blocks/gen/c/6162'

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

/** Holds each `write_chunk` call until the test releases it, in the order the calls arrive. */
function gatedChunks() {
    const writes: { offset: number, last: boolean, decodesAtArrival: number, release: () => void, fail: (message: string) => void }[] = []
    const log: string[] = []
    h.state.override = (command, args) => {
        if (command !== 'write_chunk') {
            log.push(command)
            return h.chunk.invoke(command, args)
        }
        const call = args as { offset: number, last: boolean }
        log.push(`write@${call.offset}`)
        return new Promise((resolve, reject) => {
            writes.push({
                offset: call.offset,
                last: call.last,
                decodesAtArrival: decodes,
                release: () => { h.chunk.invoke(command, args).then(resolve, reject) },
                fail: (message) => { reject(new Error(message)) },
            })
        })
    }
    return { writes, log }
}

let decodes = 0
let unhandled: unknown[] = []
const onUnhandled = (reason: unknown): void => { unhandled.push(reason) }

beforeEach(() => {
    h.fs.reset()
    h.chunk.reset()
    h.state.override = undefined
    decodes = 0
    unhandled = []
    const real = TextDecoder.prototype.decode
    vi.spyOn(TextDecoder.prototype, 'decode').mockImplementation(function (this: TextDecoder, ...args: Parameters<typeof real>) {
        decodes++
        return real.apply(this, args)
    })
    process.on('unhandledRejection', onUnhandled)
})

afterEach(() => {
    process.off('unhandledRejection', onUnhandled)
    vi.restoreAllMocks()
})

/** Lets pending microtasks and a macrotask run, so a promise that can settle has. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

describe('encode look-ahead', () => {
    // Regression reproducer: red before the change, where chunk 1 is encoded only after chunk 0's call settled.
    test('chunk N+1 is encoded while chunk N is in flight, and sent only after N settles', async () => {
        const { writes, log } = gatedChunks()
        const writer = createChunkedWriter(KEY, { durable: false, chunkBytes: 4 })
        const done = writer.write(patterned(12))
        await settle()

        // chunk 0 is in flight, chunk 1 is already encoded, chunk 1 is not on the wire
        expect(writes.map((call) => call.offset)).toEqual([0])
        expect(decodes).toBe(2)

        writes[0].release()
        await settle()
        expect(writes.map((call) => call.offset)).toEqual([0, 4])
        expect(decodes).toBe(3)
        expect(log).toEqual(['write@0', 'write@4'])

        writes[1].release()
        await done
        const finishing = writer.finish()
        await settle()
        expect(writes.map((call) => [call.offset, call.last])).toEqual([[0, false], [4, false], [8, true]])
        writes[2].release()
        await finishing
        expect(stored(KEY)).toEqual(Array.from(patterned(12)))
        expect(leftoverTemps()).toEqual([])
    })

    // Compatibility guard (B-LA): passes before and after the binary route. A plain Android writer (no stage host, so the
    // probe never answers on) issues each chunk's call in the synchronous prefix of its send, before the next chunk is
    // encoded; a send that executed an await first would let the next encode run ahead of the call.
    test('a plain writer issues chunk N call before chunk N+1 is encoded', async () => {
        const { writes } = gatedChunks()
        const writer = createChunkedWriter(KEY, { durable: false, chunkBytes: 4 })
        const done = writer.write(patterned(12))
        await settle()
        writes[0].release()
        await settle()
        writes[1].release()
        await done
        const finishing = writer.finish()
        await settle()
        writes[2].release()
        await finishing

        expect(writes.map((call) => call.offset)).toEqual([0, 4, 8])
        expect(writes.map((call) => call.decodesAtArrival)).toEqual([1, 2, 3])
        expect(stored(KEY)).toEqual(Array.from(patterned(12)))
    })

    test('failure on chunk N while N+1 is already encoded: temp removed, original error, nothing sent after', async () => {
        const { writes, log } = gatedChunks()
        const writer = createChunkedWriter(KEY, { durable: false, chunkBytes: 4 })
        const done = writer.write(patterned(12))
        await settle()
        writes[0].release()
        await settle()
        // chunk 1 in flight, chunk 2 encoded
        expect(decodes).toBe(3)
        writes[1].fail('disk full')

        await expect(done).rejects.toThrow('disk full')
        await settle()
        expect(log).toEqual(['write@0', 'write@4', 'abort_chunked'])
        await expect(writer.write(patterned(4))).rejects.toThrow('disk full')
        await expect(writer.finish()).rejects.toThrow('disk full')
        expect(leftoverTemps()).toEqual([])
        expect(stored(KEY)).toBeUndefined()
        expect(unhandled).toEqual([])
    })

    test('failure of chunk 0 while chunk 1 is encoded: original error, no later chunk, no unhandled rejection', async () => {
        const { writes, log } = gatedChunks()
        const writer = createChunkedWriter(KEY, { durable: false, chunkBytes: 4 })
        const done = writer.write(patterned(12))
        await settle()
        expect(decodes).toBe(2)
        writes[0].fail('first chunk refused')

        await expect(done).rejects.toThrow('first chunk refused')
        await settle()
        expect(log).not.toContain('write@4')
        expect(unhandled).toEqual([])
    })

    test('a failing encode of the next chunk waits for the call in flight, then fails the write and removes the temp', async () => {
        const { writes, log } = gatedChunks()
        const writer = createChunkedWriter(KEY, { durable: false, chunkBytes: 4 })
        // chunk 0 and 1 are fine; the third encode (chunk 2, made while chunk 1 is in flight) throws
        const first = writer.write(patterned(4))
        await first
        const second = writer.write(patterned(4))
        await settle()
        writes[0].release()
        await second
        const spy = vi.mocked(TextDecoder.prototype.decode)
        spy.mockImplementationOnce(() => { throw new Error('encode exploded') })
        const third = writer.write(patterned(4))
        await settle()
        // chunk 1 is in flight; the encode failed but the call is not abandoned
        expect(writes.map((call) => call.offset)).toEqual([0, 4])
        writes[1].release()

        await expect(third).rejects.toThrow('encode exploded')
        await settle()
        expect(log).toEqual(['write@0', 'write@4', 'abort_chunked'])
        await expect(writer.finish()).rejects.toThrow('encode exploded')
        expect(leftoverTemps()).toEqual([])
        expect(unhandled).toEqual([])
    })

    test('when the encode and the call in flight both fail, the call error wins', async () => {
        const { writes, log } = gatedChunks()
        const writer = createChunkedWriter(KEY, { durable: false, chunkBytes: 4 })
        await writer.write(patterned(4))
        vi.mocked(TextDecoder.prototype.decode).mockImplementationOnce(() => { throw new Error('encode exploded') })
        const second = writer.write(patterned(4))
        await settle()
        writes[0].fail('disk full')

        await expect(second).rejects.toThrow('disk full')
        await expect(writer.finish()).rejects.toThrow('disk full')
        expect(log.filter((entry) => entry.startsWith('write'))).toEqual(['write@0'])
        expect(unhandled).toEqual([])
    })

    // Diagnostic: documents behaviour after a contract violation (abort during a pending write); the loop-top assertOpen is not pinned by it.
    test('a write interrupted by an abort never sends the chunk after the next one', async () => {
        const { writes, log } = gatedChunks()
        const writer = createChunkedWriter(KEY, { durable: false, chunkBytes: 4 })
        const done = writer.write(patterned(12))
        await settle()
        // chunk 0 is in flight, the temp does not exist yet, so abort removes nothing
        await writer.abort()
        writes[0].release()
        await settle()
        writes[1]?.release()
        await done.catch(() => undefined)
        await settle()
        expect(log.filter((entry) => entry.startsWith('write'))).not.toContain('write@8')
    })

    test('abort while a call is in flight and the next chunk is encoded removes the temp and sends nothing more', async () => {
        const { writes, log } = gatedChunks()
        const writer = createChunkedWriter(KEY, { durable: false, chunkBytes: 4 })
        const done = writer.write(patterned(12))
        await settle()
        writes[0].release()
        await settle()
        const aborted = writer.abort()
        // the temp is gone, so the call in flight fails; no chunk follows it
        writes[1].release()
        await expect(done).rejects.toThrow()
        await aborted
        await expect(writer.finish()).rejects.toThrow()
        await settle()
        expect(log.filter((entry) => entry.startsWith('write'))).toEqual(['write@0', 'write@4'])
        expect(leftoverTemps()).toEqual([])
        expect(stored(KEY)).toBeUndefined()
        expect(unhandled).toEqual([])
    })

    test('two writers interleave without reordering either one', async () => {
        const { writes } = gatedChunks()
        const other = 'blocks/gen/c/6163'
        const a = createChunkedWriter(KEY, { durable: false, chunkBytes: 4 })
        const b = createChunkedWriter(other, { durable: false, chunkBytes: 4 })
        const doneA = a.write(patterned(12)).then(() => a.finish())
        const doneB = b.write(patterned(10)).then(() => b.finish())
        for (let round = 0; round < 12 && writes.some((call) => call !== undefined); round++) {
            await settle()
            const call = writes.shift()
            if (call === undefined) {
                break
            }
            call.release()
        }
        await Promise.all([doneA, doneB])
        expect(stored(KEY)).toEqual(Array.from(patterned(12)))
        expect(stored(other)).toEqual(Array.from(patterned(10)))
        expect(leftoverTemps()).toEqual([])
    })

    test.each([[0], [1], [4], [8], [9], [12], [13]])('writes %i bytes in 4-byte chunks byte-exactly', async (length) => {
        await writeChunked(KEY, patterned(length), false, 4)
        expect(stored(KEY)).toEqual(Array.from(patterned(length)))
        expect(leftoverTemps()).toEqual([])
    })

    test('several write calls before finish keep chunk order and mark only the final chunk last', async () => {
        const lasts: boolean[] = []
        const offsets: number[] = []
        h.state.override = (command, args) => {
            if (command === 'write_chunk') {
                const call = args as { offset: number, last: boolean }
                offsets.push(call.offset)
                lasts.push(call.last)
            }
            return h.chunk.invoke(command, args)
        }
        const writer = createChunkedWriter(KEY, { durable: false, chunkBytes: 4 })
        await writer.write(patterned(6))
        await writer.write(patterned(3))
        await writer.write(patterned(7))
        await writer.finish()
        expect(offsets).toEqual([...offsets].sort((x, y) => x - y))
        expect(lasts.slice(0, -1).every((last) => !last)).toBe(true)
        expect(lasts[lasts.length - 1]).toBe(true)
        const all = new Uint8Array(16)
        all.set(patterned(6), 0)
        all.set(patterned(3), 6)
        all.set(patterned(7), 9)
        expect(stored(KEY)).toEqual(Array.from(all))
    })
})
