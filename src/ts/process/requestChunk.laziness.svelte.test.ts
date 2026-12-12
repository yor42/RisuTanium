import { afterEach, describe, expect, test, vi } from 'vitest'

const evaluated = vi.hoisted(() => ({ count: 0 }))

// The request module is replaced by a counting factory: it runs when, and only when, something loads process/request/request.
vi.mock('./request/request', () => {
    evaluated.count++
    return { requestChatData: vi.fn(), requestChatDataMain: vi.fn() }
})

// Its module-level effect reads the selection the moment it is imported; this test only counts what gets evaluated.
vi.mock('../parser/parser.svelte', () => ({ risuChatParser: vi.fn(), hasher: vi.fn() }))

// The store module's effect re-derives the module list while the import cycle is still initializing; the list is not under test.
vi.mock('./modules', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./modules')>()),
    moduleUpdate: vi.fn(),
}))

afterEach(() => {
    vi.restoreAllMocks()
})

describe('the request module loads on first use only', () => {
    // Regression reproducer: fails on a base where an eager importer imports './request/request' statically.
    test('importing the request callers does not evaluate the request module', async () => {
        await import('../translator/translator')
        await import('./triggers')
        await import('./scriptings')
        await import('./stableDiff')
        await import('./suggestionRequest')
        await import('../plugins/apiV3/v3.svelte')
        expect(evaluated.count).toBe(0)
    }, 60000)

    test('the first load evaluates it once, and a later peek returns it without another load', async () => {
        const chunk = await import('./sendChunk')
        expect(chunk.peekRequestModule()).toBeNull()
        const loaded = await chunk.loadRequestModule()
        expect(evaluated.count).toBe(1)
        expect(chunk.peekRequestModule()).toBe(loaded)
        expect(await chunk.loadRequestModule()).toBe(loaded)
        expect(evaluated.count).toBe(1)
    }, 60000)
})
