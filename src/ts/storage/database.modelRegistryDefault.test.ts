import { describe, expect, test, vi } from 'vitest'

// Importing the database module loads modules whose import-time effects read the stores; prepareDatabase needs none of them.
vi.mock(import('../parser/parser.svelte'), () => ({
    risuChatParser: vi.fn(),
    applyMarkdownToNode: vi.fn(),
}) as unknown as typeof import('../parser/parser.svelte'))
vi.mock(import('../process/modules'), () => ({}) as unknown as typeof import('../process/modules'))
vi.mock(import('../stores.svelte'), () => ({
    DBState: { db: {} },
}) as unknown as typeof import('../stores.svelte'))

import { prepareDatabase, type Database } from './database.svelte'

/** Runs the real `prepareDatabase` over a partial tree and returns the resulting flag. */
function registryAfterPrepare(tree: Partial<Database>): boolean | undefined {
    const data = { ...tree } as Database
    prepareDatabase(data)
    return data.dynamicModelRegistry
}

describe('dynamicModelRegistry default', () => {
    test('a profile that has not finished first-run setup starts with it off', () => {
        expect(registryAfterPrepare({})).toBe(false)
        expect(registryAfterPrepare({ didFirstSetup: false })).toBe(false)
    })

    test('a profile that finished setup without the key keeps the earlier default of on', () => {
        expect(registryAfterPrepare({ didFirstSetup: true })).toBe(true)
    })

    test('a saved value is never changed', () => {
        expect(registryAfterPrepare({ didFirstSetup: false, dynamicModelRegistry: true })).toBe(true)
        expect(registryAfterPrepare({ didFirstSetup: true, dynamicModelRegistry: false })).toBe(false)
    })
})
