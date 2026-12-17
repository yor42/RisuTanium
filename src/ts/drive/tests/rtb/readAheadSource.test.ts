/**
 * The read-ahead source of the `.rtb` restore copy (`restoreRangeSourceOf`, `copyRanges`): what a windowed source serves,
 * when it exists, and that two windows never share bytes. The copy-level behaviour is in `rtbRestoreReadAhead.test.ts`.
 *
 * Labels: every test here is a compatibility guard of a new contract (no pre-fix base); each names the scratch mutant it
 * turns red on. The file source is a `File` over memory, so this says nothing about a device's picker.
 */
import { beforeEach, describe, expect, test } from 'vitest'
import { importSourceOfBytes, importSourceOfFile, rangeSegments, type ImportSource } from 'src/ts/importSource'
import { RtbCouldNotReadError } from 'src/ts/drive/rtb/rangeSource'
import { copyRanges, restoreRangeSourceOf } from 'src/ts/drive/rtb/readAheadSource'
import { readDirectory, readEntry } from 'src/ts/drive/rtb/zip64Reader'
import { Zip64Writer } from 'src/ts/drive/rtb/zip64Writer'
import { resetRtbCopyTimers, rtbCopyPageSnapshot } from 'src/ts/drive/rtbCopyTimers'
import { SegmentSink } from './segmentSink'
import { rangeSourceOfBytes } from './sparseSource'

const CREATED = Date.UTC(2024, 1, 3, 4, 5, 6)

function patterned(size: number, salt: number): Uint8Array {
    const bytes = new Uint8Array(size)
    for (let i = 0; i < size; i++) {
        bytes[i] = (i * 7 + salt) & 255
    }
    return bytes
}

/** A window-declaring source over a mutable byte array that counts its `read` calls. */
function mutableSource(initial: Uint8Array, windowBytes: number, windowGapBytes: number) {
    const state = { bytes: initial, reads: 0, fail: false }
    const source: ImportSource = {
        ...importSourceOfBytes('mutable.rtb', initial),
        windowBytes,
        windowGapBytes,
        async read(start, end) {
            state.reads++
            if (state.fail) {
                throw new Error('the file went away')
            }
            return state.bytes.slice(start, end)
        },
    }
    return { state, source }
}

describe('enablement (T7; M9 turns it red)', () => {
    test('windowed exists only for a source that declares a window', () => {
        const bytes = patterned(100, 1)
        expect(restoreRangeSourceOf(importSourceOfFile(new File([new Uint8Array(bytes)], 'a.rtb'))).windowed).toBeTypeOf('function')
        expect(restoreRangeSourceOf(importSourceOfBytes('a.rtb', bytes)).windowed).toBeUndefined()
    })

    test('the plain read of a windowing source is the exact-or-could-not-read read', async () => {
        const bytes = patterned(100, 2)
        const source = restoreRangeSourceOf(importSourceOfFile(new File([new Uint8Array(bytes)], 'a.rtb')))
        expect(await source.read(10, 20)).toEqual(bytes.slice(10, 30))
        await expect(source.read(90, 20)).rejects.toBeInstanceOf(RtbCouldNotReadError)
    })

    test('a windowed read outside the file, and a source that rejects, are could-not-read', async () => {
        const { state, source } = mutableSource(patterned(2000, 3), 100, 0)
        const windowed = restoreRangeSourceOf(source).windowed!(Float64Array.of(0, 100))
        await expect(windowed.read(1990, 20)).rejects.toBeInstanceOf(RtbCouldNotReadError)
        state.fail = true
        await expect(windowed.read(0, 10)).rejects.toBeInstanceOf(RtbCouldNotReadError)
    })

    test('a view served earlier keeps its bytes after a later fetch', async () => {
        const bytes = patterned(2000, 4)
        const { source } = mutableSource(bytes, 100, 0)
        const windowed = restoreRangeSourceOf(source).windowed!(Float64Array.of(0, 100, 1000, 1100))
        const first = await windowed.read(0, 50)
        const expected = Array.from(first)
        expect(expected).toEqual(Array.from(bytes.slice(0, 50)))
        await windowed.read(1000, 50)
        expect(Array.from(first)).toEqual(expected)
    })
})

describe('one reader per pass (T6b; M2 turns it red)', () => {
    test('a second windowed source refetches and serves the bytes the file holds now', async () => {
        const first = patterned(500, 5)
        const second = patterned(500, 99)
        const { state, source } = mutableSource(first, 200, 0)
        const restore = restoreRangeSourceOf(source)
        const ranges = Float64Array.of(0, 100, 200, 300)
        const a = restore.windowed!(ranges)
        expect(await a.read(0, 10)).toEqual(first.slice(0, 10))
        state.bytes = second
        const b = restore.windowed!(ranges)
        expect(await b.read(0, 10)).toEqual(second.slice(0, 10))
    })
})

describe('the sort (T9b; M10b turns it red)', () => {
    test('ranges given in reverse still merge into the sorted segments', async () => {
        const bytes = patterned(20000, 6)
        const { state, source } = mutableSource(bytes, 1000, 0)
        const forward: number[] = []
        for (let k = 0; k < 200; k++) {
            forward.push(k * 100, k * 100 + 100)
        }
        const reversed = new Float64Array(forward.length)
        for (let k = 0; k < 200; k++) {
            reversed[2 * k] = forward[2 * (199 - k)]
            reversed[2 * k + 1] = forward[2 * (199 - k) + 1]
        }
        const windowed = restoreRangeSourceOf(source).windowed!(reversed)
        for (let k = 0; k < 200; k++) {
            expect(await windowed.read(k * 100, 100)).toEqual(bytes.slice(k * 100, k * 100 + 100))
        }
        const segments = rangeSegments(Float64Array.from(forward), 1000, 0).length / 2
        expect(segments).toBe(20)
        expect(state.reads).toBe(segments)
        expect(state.reads).toBeLessThan(200 / 2)
    })
})

describe('the measurement notes of a windowed read (T10; no mutant, a guard of the sourceRead count)', () => {
    beforeEach(() => {
        resetRtbCopyTimers()
    })

    async function stored(bodies: readonly Uint8Array[]): Promise<Uint8Array> {
        const sink = new SegmentSink()
        const writer = new Zip64Writer({ sink, createdAt: CREATED })
        for (let i = 0; i < bodies.length; i++) {
            await writer.addBuffered(`x/${i}`, 0, bodies[i], bodies[i].length)
        }
        await writer.finish()
        return sink.toBytes()
    }

    test('under the measurement build one sourceRead is noted per windowed read, and the bytes are the same', async () => {
        const bodies = Array.from({ length: 12 }, (_, i) => patterned(200 + i, i))
        const file = await stored(bodies)
        const walked = await readDirectory(rangeSourceOfBytes(file))
        const index = walked.index!
        const counter = { reads: 0 }
        const base = importSourceOfFile(new File([new Uint8Array(file)], 'a.rtb'), 16 * 1024, 1024)
        const counted: ImportSource = {
            ...base,
            readRanges: undefined,
            async read(start, end) {
                counter.reads++
                return await base.read(start, end)
            },
        }
        const copy = Uint32Array.from(bodies.map((_, i) => i))
        const windowed = restoreRangeSourceOf(counted).windowed!(copyRanges(index, copy))
        resetRtbCopyTimers()
        for (let i = 0; i < bodies.length; i++) {
            const delivered: number[] = []
            const result = await readEntry(windowed, index, i, (chunk) => {
                delivered.push(...chunk)
            })
            expect(result.ok).toBe(true)
            expect(Uint8Array.from(delivered)).toEqual(bodies[i])
        }
        expect(rtbCopyPageSnapshot().sourceRead.n).toBe(bodies.length * 3)
        expect(counter.reads).toBeLessThan(bodies.length)
    })
})
