/**
 * The display-result reuse of `processScriptFull` (`../scripts`) that the regex-scripts and bot-patterns skills warn about.
 *
 * A display result is reused while the message text, the script text and the message index are unchanged. The
 * variable a token in OUT reads is not part of that key, so a shown message keeps its old text after the variable
 * changes until the script cache is reset (a Lua `reloadDisplay` does this) or the call bypasses the cache.
 *
 * Runs the real `processScriptFull`; everything else it imports is mocked inert, and the parser stub reads one mutable
 * variable the way a variable token in OUT does.
 *
 * Tests titled `guard:` pin behaviour the skill text states as fact and pass before and after the skill edit; they fail
 * if the engine starts to key the cache on the variable (the skill text would then be wrong).
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { writable } from 'svelte/store'
import type { character, customscript } from '../../storage/database.svelte'

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
    hp: '1',
}))

vi.mock('../../stores.svelte', () => ({
    CharEmotion: writable({}),
    selectedCharID: writable(0),
}))

vi.mock('../../storage/database.svelte', () => ({
    getDatabase: () => h.db,
    getCurrentCharacter: () => ({ type: 'simple' }),
    getCurrentChat: () => ({}),
}))

vi.mock('../../globalApi.svelte', () => ({ downloadFile: vi.fn() }))
vi.mock('../../alert', () => ({ alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('src/lang', () => ({ language: {} }))
vi.mock('../../util', () => ({ selectSingleFile: vi.fn() }))
vi.mock('../../parser/parser.svelte', () => ({
    assetRegex: /{{(raw|path|img|image|video|audio|bgm|bgmloop|emotion|asset|video-img|source)::(.+?)}}/g,
    risuChatParser: (data: string) => data.replaceAll('{{getvar::hp}}', h.hp),
}))
vi.mock('../modules', () => ({
    getModuleAssets: () => [],
    getModuleRegexScripts: () => [],
}))
vi.mock('../memory/hypamemory', () => ({ HypaProcesser: class {} }))
vi.mock('../scriptings', () => ({
    runLuaEditTrigger: async (_char: unknown, _mode: string, data: string) => data,
}))
vi.mock('../../plugins/plugins.svelte', () => ({
    pluginV2: {
        editdisplay: new Set(),
        editoutput: new Set(),
        editprocess: new Set(),
        editinput: new Set(),
        chatOutput: new Set(),
    },
}))
vi.mock('../triggers', () => ({ runTrigger: vi.fn() }))
vi.mock('../chatOrigin', () => ({ createRunSubject: vi.fn() }))

import { processScriptFull, resetScriptCache } from '../scripts'

const script = (v: Partial<customscript>): customscript => ({
    comment: '',
    in: '',
    out: '',
    type: 'editdisplay',
    ...v,
} as customscript)

const character = {
    type: 'simple', chaId: 'c',
    customscript: [script({ in: '\\[status\\]', out: '[{{getvar::hp}} HP]' })],
    firstMessage: '', alternateGreetings: [],
} as unknown as character

const show = (cache: 'use' | 'bypass' = 'use') =>
    processScriptFull(character, 'before [status] after', 'editdisplay', 3, {}, undefined, undefined, undefined, undefined, cache)

beforeEach(() => {
    resetScriptCache()
    h.hp = '1'
    h.db = { presetRegex: [], dynamicAssets: false, characters: [] }
})

describe('the display result of a shown message', () => {
    test('guard: a variable that changed after the first display does not change the reused result', async () => {
        expect((await show()).data).toBe('before [1 HP] after')
        h.hp = '2'
        expect((await show()).data).toBe('before [1 HP] after')
    })

    test('guard: resetScriptCache, which a Lua reloadDisplay triggers, makes the next display read the new value', async () => {
        await show()
        h.hp = '2'
        resetScriptCache()
        expect((await show()).data).toBe('before [2 HP] after')
    })

    test('guard: a call that bypasses the cache reads the new value', async () => {
        await show()
        h.hp = '2'
        expect((await show('bypass')).data).toBe('before [2 HP] after')
    })
})
