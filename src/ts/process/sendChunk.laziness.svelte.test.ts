import { afterEach, describe, expect, test, vi } from 'vitest'

const evaluated = vi.hoisted(() => ({ count: 0 }))

// The send module is replaced by a counting factory: it runs when, and only when, something loads process/index.svelte.
vi.mock('./index.svelte', () => {
    evaluated.count++
    return { sendChat: vi.fn(), doingChat: { subscribe: () => () => {} } }
})

// Its module-level effect reads the selection the moment it is imported; this test only counts what gets evaluated.
vi.mock('../parser/parser.svelte', () => ({ risuChatParser: vi.fn() }))

afterEach(() => {
    vi.restoreAllMocks()
})

describe('the send module loads on first use only', () => {
    // Regression reproducer: fails on a base where an eager importer imports './index.svelte' statically.
    test('importing the send entry points does not evaluate the send module', async () => {
        await import('./composerActions.svelte')
        await import('./command')
        await import('./files/multisend')
        await import('./previewRunner')
        await import('../chatShell/flipBlocker')
        expect(evaluated.count).toBe(0)
    }, 60000)

    test('the first load evaluates it once, and a later peek returns it without another load', async () => {
        const chunk = await import('./sendChunk')
        expect(chunk.peekSendModule()).toBeNull()
        const loaded = await chunk.loadSendModule()
        expect(evaluated.count).toBe(1)
        expect(chunk.peekSendModule()).toBe(loaded)
        expect(await chunk.loadSendModule()).toBe(loaded)
        expect(evaluated.count).toBe(1)
    }, 60000)
})
