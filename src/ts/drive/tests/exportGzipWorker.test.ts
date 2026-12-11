/**
 * The export gzip worker's handler (`drive/exportGzipWorker.ts`): it runs the same sink as `encodeRisuSaveStreamed`
 * over the piece boundaries the page sends, answers once, and loads with nothing but fflate and the sink module.
 *
 * Labels: (new behaviour) names something that does not exist before the change, so it is shown by mutating the
 * implementation, not by a red base. (G) is a compatibility guard that may pass before and after.
 */
import { describe, expect, test, vi } from 'vitest'
import { gunzipSync } from 'node:zlib'
import * as fflate from 'fflate'
import { createGzipJobHandler, type GzipJobReply } from 'src/ts/drive/exportGzipWorker'
import { createRisuSaveGzipSink, pushBatch } from 'src/ts/storage/risuSaveGzipSink'

// (G) The worker module must load with these mocked to throw: it imports only fflate and the sink module.
vi.mock('src/ts/process/memory/measureFlag', () => { throw new Error('the worker must not import measureFlag') })
vi.mock('src/ts/storage/risuSave', () => { throw new Error('the worker must not import risuSave') })
vi.mock('src/ts/storage/database.svelte', () => { throw new Error('the worker must not import the database') })

function pieceBytes(length: number, seed: number): Uint8Array {
    const bytes = new Uint8Array(length)
    for (let i = 0; i < length; i++) {
        bytes[i] = (seed * 31 + i * 7 + (i >> 8)) & 0xff
    }
    return bytes
}

function concat(parts: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
    let offset = 0
    for (const part of parts) {
        out.set(part, offset)
        offset += part.length
    }
    return out
}

function batchOf(pieces: Uint8Array[]): { batch: Uint8Array, lengths: number[] } {
    return { batch: concat(pieces), lengths: pieces.map((piece) => piece.length) }
}

function referenceBytes(batches: { batch: Uint8Array, lengths: number[] }[]): Uint8Array {
    const sink = createRisuSaveGzipSink()
    for (const { batch, lengths } of batches) {
        pushBatch(sink, batch, lengths)
    }
    return concat(sink.finish().pieces)
}

function errorsOf(replies: (GzipJobReply | null)[]): GzipJobReply[] {
    return replies.filter((reply): reply is GzipJobReply => reply !== null && 'error' in reply)
}

describe('createGzipJobHandler', () => {
    test('(G) importing the module in a page does not wire a message handler', () => {
        expect((globalThis as { onmessage?: unknown }).onmessage ?? null).toBeNull()
    })

    test('(new behaviour) the reply carries the sink bytes of the same pieces and the input size, and gunzips to the input', () => {
        const batches = [
            batchOf([pieceBytes(70000, 1), pieceBytes(5, 2), pieceBytes(131072, 3)]),
            batchOf([pieceBytes(1, 4), pieceBytes(65536, 5)]),
        ]
        const handle = createGzipJobHandler()

        const replies = [handle({ id: 4, ...batches[0] }), handle({ id: 4, ...batches[1] })]
        const end = handle({ id: 4, end: true, total: 70000 + 5 + 131072 + 1 + 65536 })

        expect(replies).toEqual([null, null])
        expect(end).not.toBeNull()
        if (end === null || 'error' in end) {
            throw new Error('expected a compressed reply')
        }
        expect(end.id).toBe(4)
        expect(end.input).toBe(70000 + 5 + 131072 + 1 + 65536)
        const bytes = concat(end.pieces)
        expect(end.length).toBe(bytes.length)
        expect(Array.from(bytes)).toEqual(Array.from(referenceBytes(batches)))
        const raw = concat(batches.map((entry) => entry.batch))
        expect(Array.from(gunzipSync(bytes.subarray(11)))).toEqual(Array.from(raw))
    })

    test('(new behaviour) the reply equals fflate gzip with mtime 0 of 65536-byte slices per piece, then an empty final push', () => {
        const pieces = [pieceBytes(150000, 7), pieceBytes(3, 8), pieceBytes(65537, 9)]
        const blocks: Uint8Array[] = []
        const gzip = new fflate.Gzip({ mtime: 0 }, (chunk) => {
            blocks.push(chunk.slice())
        })
        for (const piece of pieces) {
            for (let offset = 0; offset < piece.length; offset += 65536) {
                gzip.push(piece.subarray(offset, offset + 65536))
            }
        }
        gzip.push(new Uint8Array(0), true)
        const handle = createGzipJobHandler()

        handle({ id: 1, ...batchOf(pieces) })
        const end = handle({ id: 1, end: true, total: 150000 + 3 + 65537 })

        if (end === null || 'error' in end) {
            throw new Error('expected a compressed reply')
        }
        expect(Array.from(concat(end.pieces).subarray(11))).toEqual(Array.from(concat(blocks)))
    })
    test('(new behaviour) a lengths sum that differs from the batch gives one error and nothing after it', () => {
        const handle = createGzipJobHandler()
        const replies = [
            handle({ id: 1, batch: new Uint8Array(10), lengths: [4, 5] }),
            handle({ id: 1, batch: new Uint8Array(10), lengths: [10] }),
            handle({ id: 1, end: true, total: 10 }),
        ]
        expect(errorsOf(replies)).toHaveLength(1)
        expect(replies[0]).toEqual({ id: 1, error: expect.any(String) })
        expect(replies.slice(1)).toEqual([null, null])
    })

    test('(new behaviour) a negative or non-integer length, or a non-array lengths, gives an error', () => {
        for (const lengths of [[-1, 11], [1.5, 8.5], 'ten', [Number.NaN]]) {
            const handle = createGzipJobHandler()
            expect(handle({ id: 2, batch: new Uint8Array(10), lengths })).toEqual({ id: 2, error: expect.any(String) })
        }
    })

    test('(new behaviour) an end total that differs from the bytes received gives one error', () => {
        const handle = createGzipJobHandler()
        expect(handle({ id: 3, batch: new Uint8Array(10), lengths: [10] })).toBeNull()
        const end = handle({ id: 3, end: true, total: 11 })
        expect(end).toEqual({ id: 3, error: expect.any(String) })
        expect(handle({ id: 3, end: true, total: 10 })).toBeNull()
    })

    test('(new behaviour) a message for another job id gives an error and ends the job', () => {
        const handle = createGzipJobHandler()
        expect(handle({ id: 5, batch: new Uint8Array(3), lengths: [3] })).toBeNull()
        expect(handle({ id: 6, batch: new Uint8Array(3), lengths: [3] })).toEqual({ id: 6, error: expect.any(String) })
        expect(handle({ id: 5, end: true, total: 3 })).toBeNull()
    })

    test('(new behaviour) a malformed message gets an error under its id, or -1 when it has none, and a later message gets none', () => {
        expect(createGzipJobHandler()({ id: 8, batch: 'bytes', lengths: [1] })).toEqual({ id: 8, error: expect.any(String) })
        expect(createGzipJobHandler()(null)).toEqual({ id: -1, error: expect.any(String) })
        expect(createGzipJobHandler()('hello')).toEqual({ id: -1, error: expect.any(String) })
        const handle = createGzipJobHandler()
        expect(handle({ id: 9, end: true, total: 1.5 })).toEqual({ id: 9, error: expect.any(String) })
        expect(handle({ id: 9, end: true, total: 0 })).toBeNull()
    })

    test('(new behaviour) a job that ends cleanly answers once; a second end gets nothing', () => {
        const handle = createGzipJobHandler()
        const first = handle({ id: 1, end: true, total: 0 })
        expect(first).toMatchObject({ id: 1, input: 0 })
        expect(handle({ id: 1, end: true, total: 0 })).toBeNull()
    })
})
