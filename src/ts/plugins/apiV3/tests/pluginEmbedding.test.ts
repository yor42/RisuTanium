/**
 * The embedding API seam (`pluginEmbedding.ts`) with a fake processor and a stubbed permission check.
 *
 * Invariants: a processor is created and called only after the permission check resolved true for that same call;
 * malformed input throws before the check runs; an index re-checks on every method; texts are deduplicated and a
 * failed add releases only the texts whose vectors are not in the processor; an index exposes no own property but
 * `__classType`.
 *
 * Labels: all rows are guards of a new contract and pass only while each rule holds.
 */
import { describe, test, expect, vi } from 'vitest'
import { createEmbeddingApi, EmbeddingIndex, type EmbeddingProcesser } from '../pluginEmbedding'

type FakeProcesser = EmbeddingProcesser & {
    addCalls: string[][]
    searchCalls: string[]
}

function makeFake(options: { onAdd?: (texts: string[], fake: FakeProcesser) => Promise<void> | void } = {}): FakeProcesser {
    const fake: FakeProcesser = {
        vectors: [],
        addCalls: [],
        searchCalls: [],
        addText: async (texts: string[]) => {
            fake.addCalls.push([...texts])
            if (options.onAdd) {
                await options.onAdd(texts, fake)
                return
            }
            for (const content of texts) {
                fake.vectors.push({ content, embedding: [1] })
            }
        },
        similaritySearchScored: async (query: string) => {
            fake.searchCalls.push(query)
            return [[query, 1]] as [string, number][]
        },
    }
    return fake
}

function setup(allowed = true, fake = makeFake()) {
    const check = vi.fn(async () => allowed)
    const create = vi.fn(() => fake)
    return { api: createEmbeddingApi(check, create), check, create, fake }
}

describe('validation comes before the permission check', () => {
    test.each<[string, (api: ReturnType<typeof createEmbeddingApi>) => Promise<unknown>]>([
        ['root query not a string', (api) => api.similaritySearchScored(1 as never, ['a'])],
        ['root documents not an array', (api) => api.similaritySearchScored('q', 'a' as never)],
        ['root documents holding a non-string', (api) => api.similaritySearchScored('q', ['a', 2] as never)],
    ])('E11: %s throws without checking permission or creating a processor', async (_label, call) => {
        const { api, check, create } = setup()

        await expect(call(api)).rejects.toThrow(/must be/)

        expect(check).not.toHaveBeenCalled()
        expect(create).not.toHaveBeenCalled()
    })

    test('E11: an index addText of non-strings and a search of a non-string throw without checking permission', async () => {
        const { api, check, fake } = setup()
        const index = await api.createEmbeddingIndex() as EmbeddingIndex
        check.mockClear()

        await expect(index.addText('a' as never)).rejects.toThrow(/texts must be/)
        await expect(index.addText(['a', 1] as never)).rejects.toThrow(/texts must be/)
        await expect(index.similaritySearchScored(5 as never)).rejects.toThrow(/query must be/)

        expect(check).not.toHaveBeenCalled()
        expect(fake.addCalls).toEqual([])
        expect(fake.searchCalls).toEqual([])
    })
})

describe('a denied permission does no work', () => {
    test('E2: the root search resolves [] and creates no processor', async () => {
        const { api, create } = setup(false)

        expect(await api.similaritySearchScored('q', ['a'])).toEqual([])
        expect(create).not.toHaveBeenCalled()
    })

    test('E3: createEmbeddingIndex resolves null and creates no processor', async () => {
        const { api, create } = setup(false)

        expect(await api.createEmbeddingIndex()).toBeNull()
        expect(create).not.toHaveBeenCalled()
    })

    test('E12: an index whose grant lapses does nothing on either method, and the processor is never called again', async () => {
        const { api, check, fake } = setup()
        const index = await api.createEmbeddingIndex() as EmbeddingIndex
        await index.addText(['kept'])
        fake.addCalls.length = 0
        check.mockResolvedValue(false)

        await index.addText(['new'])
        expect(await index.similaritySearchScored('q')).toEqual([])

        expect(fake.addCalls).toEqual([])
        expect(fake.searchCalls).toEqual([])
    })
})

describe('what the processor is given', () => {
    test('E8: duplicate documents are added once and the processor is created with no arguments', async () => {
        const { api, create, fake } = setup()

        const search = api.similaritySearchScored as (...args: unknown[]) => Promise<[string, number][]>
        const result = await search('q', ['a', 'a', 'b'], { model: 'other' })

        expect(fake.addCalls).toEqual([['a', 'b']])
        expect(create).toHaveBeenCalledWith()
        expect(result).toEqual([['q', 1]])
    })

    test('E9: a text already in the index is not added again, and concurrent calls add it once', async () => {
        const { api, fake } = setup()
        const index = await api.createEmbeddingIndex() as EmbeddingIndex

        await index.addText(['a'])
        await index.addText(['a'])
        expect(fake.addCalls).toEqual([['a']])

        await Promise.all([index.addText(['b']), index.addText(['b'])])
        expect(fake.addCalls).toEqual([['a'], ['b']])
    })

    test('E10: a failed add releases a text that has no vector, and keeps the one that does', async () => {
        const failing = makeFake({
            onAdd: async (_texts, fake) => {
                fake.vectors.push({ content: 'a', embedding: [1] })
                throw new Error('embed failed')
            },
        })
        const { api, fake } = setup(true, failing)
        const index = await api.createEmbeddingIndex() as EmbeddingIndex

        await expect(index.addText(['a', 'b'])).rejects.toThrow('embed failed')
        fake.addCalls.length = 0
        await expect(index.addText(['a', 'b'])).rejects.toThrow('embed failed')

        expect(fake.addCalls).toEqual([['b']])
    })

    test('E10: a failure before any vector is pushed releases every text', async () => {
        const failing = makeFake({ onAdd: () => { throw new Error('embed failed') } })
        const { api, fake } = setup(true, failing)
        const index = await api.createEmbeddingIndex() as EmbeddingIndex

        await expect(index.addText(['a', 'b'])).rejects.toThrow('embed failed')
        fake.addCalls.length = 0
        await expect(index.addText(['a', 'b'])).rejects.toThrow('embed failed')

        expect(fake.addCalls).toEqual([['a', 'b']])
    })
})

describe('an index exposes nothing but its class marker', () => {
    test('E13: the only own property is __classType', async () => {
        const { api } = setup()
        const index = await api.createEmbeddingIndex() as EmbeddingIndex

        expect(Object.getOwnPropertyNames(index)).toEqual(['__classType'])
        expect(index.__classType).toBe('REMOTE_REQUIRED')
    })
})
