import { describe, test, expect } from 'vitest'
import { unzipSync } from 'fflate'
import { Zip64Writer, type ZipPiece, type ZipSink } from 'src/ts/drive/rtb/zip64Writer'
import { bytesSource, parseZip } from './zipTestParser'

const CREATED = Date.UTC(2023, 4, 17, 13, 45, 31)

class CollectSink implements ZipSink {
    readonly chunks: Uint8Array[] = []
    failAfter: number | null = null
    write(chunk: Uint8Array): void {
        if (this.failAfter !== null && this.chunks.length >= this.failAfter) {
            throw new Error('the destination failed')
        }
        this.chunks.push(chunk.slice())
    }
    bytes(): Uint8Array {
        const total = this.chunks.reduce((sum, chunk) => sum + chunk.length, 0)
        const out = new Uint8Array(total)
        let at = 0
        for (const chunk of this.chunks) {
            out.set(chunk, at)
            at += chunk.length
        }
        return out
    }
}

const text = (value: string) => new TextEncoder().encode(value)

async function* body(...parts: string[]): AsyncGenerator<ZipPiece> {
    for (const part of parts) {
        yield text(part)
    }
}

async function* failingBody(first: string, error: Error): AsyncGenerator<ZipPiece> {
    yield text(first)
    yield text(first)
    throw error
}

describe('Zip64Writer.addStreamedOrAbandon', () => {
    test('T4-N22: a failing piece source abandons the entry; the file stays a valid ZIP of the other entries', async () => {
        const sink = new CollectSink()
        const writer = new Zip64Writer({ sink, createdAt: CREATED })
        await writer.addBuffered('one.txt', 0, text('first'), 5)
        const sourceError = new Error('asset read failed')
        const before = writer.position
        const outcome = await writer.addStreamedOrAbandon('two.txt', 0, failingBody('partial', sourceError), null)
        expect(outcome).toEqual({ abandoned: true, error: sourceError })
        // The orphan bytes stay in the file and are counted, so later offsets are right.
        expect(writer.position).toBeGreaterThan(before)
        const third = await writer.addStreamedOrAbandon('three.txt', 8, body('hello ', 'world'), null)
        expect(third).toEqual({ abandoned: false })
        await writer.finish()

        const bytes = sink.bytes()
        const parsed = parseZip(bytesSource(bytes))
        expect(parsed.entries.map((entry) => entry.name)).toEqual(['one.txt', 'three.txt'])
        const unzipped = unzipSync(bytes)
        expect(Object.keys(unzipped).sort()).toEqual(['one.txt', 'three.txt'])
        expect(new TextDecoder().decode(unzipped['one.txt'])).toBe('first')
        expect(new TextDecoder().decode(unzipped['three.txt'])).toBe('hello world')
    })

    test('T4-N22: a source that fails before its first piece is abandoned too', async () => {
        const sink = new CollectSink()
        const writer = new Zip64Writer({ sink, createdAt: CREATED })
        async function* nothing(): AsyncGenerator<ZipPiece> {
            throw new Error('no portrait')
            yield text('')
        }
        const outcome = await writer.addStreamedOrAbandon('a.png', 0, nothing(), null)
        expect(outcome.abandoned).toBe(true)
        await writer.addBuffered('b.txt', 0, text('b'), 1)
        await writer.finish()
        expect(Object.keys(unzipSync(sink.bytes()))).toEqual(['b.txt'])
    })

    test('T4-N22: a failing destination latches and is not an abandoned entry', async () => {
        const sink = new CollectSink()
        const writer = new Zip64Writer({ sink, createdAt: CREATED })
        sink.failAfter = 2
        await expect(writer.addStreamedOrAbandon('a.txt', 0, body('x', 'y', 'z'), null)).rejects.toThrow('the destination failed')
        await expect(writer.addBuffered('b.txt', 0, text('b'), 1)).rejects.toThrow('the destination failed')
    })

    test('T4-N22: a body that breaks the declared length is fatal, not abandoned', async () => {
        const sink = new CollectSink()
        const writer = new Zip64Writer({ sink, createdAt: CREATED })
        await expect(writer.addStreamedOrAbandon('a.txt', 0, body('abc'), 10)).rejects.toThrow(/declared 10/)
        await expect(writer.finish()).rejects.toThrow(/declared 10/)
    })

    test('T4-N22: the iterator is released when the destination fails mid-entry', async () => {
        const sink = new CollectSink()
        const writer = new Zip64Writer({ sink, createdAt: CREATED })
        sink.failAfter = 2
        let released = false
        async function* tracked(): AsyncGenerator<ZipPiece> {
            try {
                yield text('1')
                yield text('2')
                yield text('3')
            } finally {
                released = true
            }
        }
        await expect(writer.addStreamedOrAbandon('a.txt', 0, tracked(), null)).rejects.toThrow('the destination failed')
        expect(released).toBe(true)
    })
})
