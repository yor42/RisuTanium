/**
 * MC-12260: a custom model's `flags` and `Database.customFlags` carry the persisted flag numbers through the `.bin` encoder
 * and reader unchanged: `claudeThinkingAlwaysOn` stays 28 (published in 0.1.1) and `kimiK3PreservedThinking` is 1001, so an
 * export never writes Kimi under upstream's 28. Compatibility guard on the real `encodeRisuSaveStreamed` and `decodeRisuSave`.
 */
import { describe, expect, test, vi } from 'vitest'
import type { ForageLike } from 'src/ts/storage/tests/forageBackedStore'

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))
vi.mock(import('src/ts/globalApi.svelte'), () => ({
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
        removeItem: vi.fn(async () => {}),
    },
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock(import('src/ts/storage/store/appStore'), async () => {
    const { appStoreModuleOver } = await import('src/ts/storage/tests/appStoreMock')
    const { forageStorage } = await import('src/ts/globalApi.svelte')
    return appStoreModuleOver(() => forageStorage as unknown as ForageLike) as unknown as typeof import('src/ts/storage/store/appStore')
})
vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({})),
    presetTemplate: { name: 'test-preset' },
}) as unknown as typeof import('src/ts/storage/database.svelte'))
vi.mock(import('src/ts/platform'), () => ({ isTauri: false, isNodeServer: true }))
vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 },
}))

import { decodeRisuSave, encodeRisuSaveStreamed } from 'src/ts/storage/risuSave'
import type { Database } from 'src/ts/storage/database.svelte'

import { LLMFlags } from 'src/ts/model/types'

function concat(pieces: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.length, 0))
    let at = 0
    for (const piece of pieces) {
        out.set(piece, at)
        at += piece.length
    }
    return out
}

describe('the flag numbers are persisted contracts', () => {
    test('pin: claudeThinkingAlwaysOn is 28, kimiK3PreservedThinking is 1001, and they never collide', () => {
        expect(LLMFlags.claudeThinkingAlwaysOn).toBe(28)
        expect(LLMFlags.kimiK3PreservedThinking).toBe(1001)
        expect(LLMFlags.claudeMidSystem).toBe(1000)
        const values = Object.values(LLMFlags)
        expect(new Set(values).size).toBe(values.length)
    })

    test('guard: a custom model and the custom flag list keep both numbers through encode and decode', async () => {
        const flags = [LLMFlags.claudeThinkingAlwaysOn, LLMFlags.kimiK3PreservedThinking, LLMFlags.claudeMidSystem, LLMFlags.hasStreaming]
        const tree = {
            formatversion: 5,
            botPresetsId: 0,
            botPresets: [{ name: 'test-preset' }],
            modules: [],
            loadouts: [],
            plugins: [],
            pluginCustomStorage: {},
            mainPrompt: 'prompt',
            characters: [],
            enableCustomFlags: true,
            customFlags: [...flags],
            customModels: [{ id: 'm1', name: 'Kimi', flags: [...flags] }],
        }

        const { pieces } = encodeRisuSaveStreamed(tree as unknown as Database)
        const decoded = await decodeRisuSave(concat(pieces))

        expect(decoded.customFlags).toEqual([28, 1001, 1000, 8])
        expect(decoded.customModels[0].flags).toEqual([28, 1001, 1000, 8])
    })
})
