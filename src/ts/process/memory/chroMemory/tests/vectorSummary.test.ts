// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { MAGIC, chunkKey, encodeHead, headKey, unitsPerChunk, type VectorHead } from '../vectorPersist'
import { summarizeSavedVectors } from '../vectorSummary'

let mem: MemoryByteStore

beforeEach(() => {
    mem = createMemoryByteStore()
})

function putHead(seg: string, over: Partial<VectorHead> = {}): void {
    const head: VectorHead = { f: MAGIC, v: 1, g: 1, w: 'x', owner: `o-${seg}`, chat: `c-${seg}`, model: 'm', label: 'l', dim: 1536, chunks: [1], at: 1, ...over }
    mem.files.set(headKey(seg), encodeHead(head))
}

describe('the size a backup would carry, known before it starts', () => {
    test('reproducer: counts readable chats and prices each chunk at its planned full size', async () => {
        putHead('a', { dim: 1536, chunks: [1, 2, 3] })
        putHead('b', { dim: 3072, chunks: [4] })
        const full = (dim: number): number => unitsPerChunk(dim) * dim * 4
        expect(await summarizeSavedVectors(mem)).toEqual({ chats: 2, bytes: 3 * full(1536) + full(3072) })
    })

    test('guard: a damaged head and a newer version\'s head are not counted, and nothing saved is zero', async () => {
        mem.files.set(headKey('damaged'), new Uint8Array([1, 2, 3]))
        mem.files.set(headKey('foreign'), new TextEncoder().encode(JSON.stringify({ f: MAGIC, v: 3 })))
        expect(await summarizeSavedVectors(mem)).toEqual({ chats: 0, bytes: 0 })
    })

    test('guard: only heads are read, never a chunk', async () => {
        putHead('a', { chunks: [1, 2] })
        mem.files.set(chunkKey('a', 1), new Uint8Array(10))
        mem.files.set(chunkKey('a', 2), new Uint8Array(10))
        await summarizeSavedVectors(mem)
        expect(mem.reads).toEqual([headKey('a')])
    })

    test('guard: a failing store reads as nothing saved', async () => {
        vi.spyOn(mem, 'list').mockRejectedValue(new Error('down'))
        expect(await summarizeSavedVectors(mem)).toEqual({ chats: 0, bytes: 0 })
    })
})
