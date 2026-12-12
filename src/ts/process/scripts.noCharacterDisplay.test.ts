/**
 * An editdisplay pass with no selected character (Home, Utility, Hybrid) skips the display trigger and still returns
 * the processed data, instead of throwing while reading the current character's type.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { character, customscript } from '../storage/database.svelte'

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
    triggerCalls: [] as unknown[][],
}))

vi.mock('./memory/measureFlag', () => ({ MEASURE: false }))
vi.mock('../stores.svelte', () => ({
    CharEmotion: writable({}),
    selectedCharID: writable(-1),
}))
vi.mock('../storage/database.svelte', () => ({
    getDatabase: () => h.db,
    // No character is selected: the real accessor returns undefined despite its declared type.
    getCurrentCharacter: () => undefined,
    getCurrentChat: () => undefined,
}))
vi.mock('../globalApi.svelte', () => ({ downloadFile: vi.fn() }))
vi.mock('../alert', () => ({ alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('src/lang', () => ({ language: {} }))
vi.mock('../util', () => ({ selectSingleFile: vi.fn() }))
vi.mock('../parser/parser.svelte', () => ({
    assetRegex: /{{(raw|path|img|image|video|audio|bgm|bgmloop|emotion|asset|video-img|source)::(.+?)}}/g,
    risuChatParser: (data: string) => data,
}))
vi.mock('./modules', () => ({
    getModuleAssets: () => [],
    getModuleRegexScripts: () => [],
}))
vi.mock('./memory/hypamemory', () => ({ HypaProcesser: class {} }))
vi.mock('./scriptings', () => ({
    runLuaEditTrigger: async (_char: unknown, _mode: string, data: string) => data,
}))
vi.mock('../plugins/plugins.svelte', () => ({
    pluginV2: {
        editdisplay: new Set(),
        editoutput: new Set(),
        editprocess: new Set(),
        editinput: new Set(),
        chatOutput: new Set(),
    },
}))
vi.mock('./triggers', () => ({
    runTrigger: async (...args: unknown[]) => {
        h.triggerCalls.push(args)
        return undefined
    },
}))
vi.mock('./chatOrigin', () => ({ createRunSubject: vi.fn() }))

import { processScriptFull, resetScriptCache } from './scripts'

const messageOwner = { type: 'character', chaId: 'a', customscript: [] as customscript[] } as unknown as character

beforeEach(() => {
    resetScriptCache()
    h.db = { presetRegex: [], dynamicAssets: false, characters: [] }
    h.triggerCalls = []
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('editdisplay pass with no selected character', () => {
    // Regression reproducer: fails before the fix with a TypeError reading 'type' of undefined.
    test('resolves with the processed data and runs no display trigger', async () => {
        const result = await processScriptFull(messageOwner, 'hello', 'editdisplay', -1, {})
        expect(result.data).toBe('hello')
        expect(h.triggerCalls).toHaveLength(0)
    })
})
