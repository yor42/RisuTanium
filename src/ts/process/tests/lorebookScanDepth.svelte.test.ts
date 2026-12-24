// @vitest-environment happy-dom

/**
 * Scan depth of the REAL `loadLoreBookV3Prompt` (`../lorebook.svelte`) over an
 * in-memory character.
 *
 * - As upstream (#2843, superseding MC-540), the window is not clamped: a depth
 *   larger than the message count gives a negative start that slice counts from
 *   the end, so with `count < depth < 2 * count` only the last `depth - count`
 *   messages are scanned, and from `2 * count` on every message is; depth 0 scans
 *   none; otherwise exactly the last `depth` messages are scanned.
 * - A `@@scan_depth` value that is not a number or is negative is ignored: the
 *   configured depth applies and a following `@@@scan_depth` fallback line is
 *   used; a valid value overrides the configured depth.
 *
 * Tests titled `regression reproducer:` fail on the rule they name (#2843 for
 * the window, MC-540 for the decorator). Tests titled `guard:` pin behaviour that must be preserved and pass
 * before and after.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({
    db: {
        characters: [] as unknown[],
        username: 'User',
        loreBookDepth: 5,
        loreBookToken: 100000,
    },
}))

vi.mock('../../stores.svelte', () => ({
    DBState: { db: h.db },
    selectedCharID: writable(0),
}))
vi.mock('../../storage/database.svelte', () => ({
    getDatabase: () => h.db,
}))
vi.mock('../../alert', () => ({ alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('../../../lang', () => ({ language: {} }))
vi.mock('../../globalApi.svelte', () => ({ downloadFile: vi.fn() }))
vi.mock('../../characters', () => ({ createBlankChar: vi.fn(), getCharImage: vi.fn() }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({})) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: {} }))
vi.mock('../../parser/chatVar.svelte', () => ({ getChatVar: vi.fn(), setChatVar: vi.fn() }))
vi.mock('../../parser/parser.svelte', () => ({ risuChatParser: vi.fn((text: string) => text) }))
vi.mock('../../tokenizer', () => ({ tokenize: vi.fn(async (text: string) => text.length) }))
vi.mock('../modules', () => ({ getModuleLorebooks: vi.fn(() => []) }))
vi.mock('../../storage/characterSaveMarks', () => ({ markCharacterForSave: vi.fn() }))
vi.mock('../memory/busyActions', () => ({ beginBusy: vi.fn() }))

import { loadLoreBookV3Prompt } from '../lorebook.svelte'

type Entry = Record<string, unknown>

function entry(key: string, over: Entry = {}): Entry {
    return {
        key,
        comment: 'entry',
        content: 'LORE BODY',
        mode: 'normal',
        insertorder: 100,
        alwaysActive: false,
        secondkey: '',
        selective: false,
        ...over,
    }
}

function setScene(lore: Entry[], said: string[], tokenBudget = 100000, settings: Entry = {}) {
    h.db.characters = [{
        name: 'Char',
        chatPage: 0,
        globalLore: lore,
        loreSettings: { scanDepth: said.length, tokenBudget, fullWordMatching: false, recursiveScanning: false, ...settings },
        chats: [{
            id: 'chat-1',
            localLore: [],
            message: said.map((data) => ({ role: 'user', data, time: 0 })),
        }],
    }]
}

// `count` messages, oldest first, with the keyword only in the message at `keywordAt`.
function chatWithKeywordAt(count: number, keywordAt: number): string[] {
    return Array.from({ length: count }, (_, i) => (i === keywordAt ? 'a dragon here' : `filler ${i}`))
}

async function isActivated(lore: Entry[], said: string[], depth: number): Promise<boolean> {
    setScene(lore, said, 100000, { scanDepth: depth })
    return (await loadLoreBookV3Prompt()).actives.length === 1
}

const dragon = () => entry('dragon')
const withDecorators = (lines: string) => entry('dragon', { content: `${lines}\nLORE BODY` })

beforeEach(() => {
    h.db.characters = []
})

describe('lorebook configured scan depth window', () => {
    // Upstream slices from `length - depth`: depth 5 over 3 messages starts at -2 (the last 2), over 4 at -1 (the last 1).
    test.each([[3, 2], [4, 1]])('regression reproducer: as upstream, depth 5 over %i messages scans only the last %i', async (count, scanned) => {
        expect(await isActivated([dragon()], chatWithKeywordAt(count, 0), 5)).toBe(false)
        expect(await isActivated([dragon()], chatWithKeywordAt(count, count - scanned - 1), 5)).toBe(false)
        expect(await isActivated([dragon()], chatWithKeywordAt(count, count - scanned), 5)).toBe(true)
    })

    test('guard: depth of twice the message count or more scans every message (passes before and after)', async () => {
        expect(await isActivated([dragon()], chatWithKeywordAt(3, 0), 6)).toBe(true)
        expect(await isActivated([dragon()], chatWithKeywordAt(3, 0), 20)).toBe(true)
    })

    test.each([1, 2])('guard: depth 5 over %i messages scans every message', async (count) => {
        expect(await isActivated([dragon()], chatWithKeywordAt(count, 0), 5)).toBe(true)
    })

    test('guard: depth 0 activates nothing by keyword', async () => {
        expect(await isActivated([dragon()], chatWithKeywordAt(3, 2), 0)).toBe(false)
    })

    test('guard: depth equal to the message count scans every message', async () => {
        expect(await isActivated([dragon()], chatWithKeywordAt(4, 0), 4)).toBe(true)
    })

    test('guard: depth below the message count scans exactly the last depth messages', async () => {
        expect(await isActivated([dragon()], chatWithKeywordAt(5, 2), 3)).toBe(true)
        expect(await isActivated([dragon()], chatWithKeywordAt(5, 1), 3)).toBe(false)
    })
})

describe('lorebook @@scan_depth decorator', () => {
    test('guard: a valid value overrides the configured depth', async () => {
        const lore = [withDecorators('@@scan_depth 2')]
        expect(await isActivated(lore, chatWithKeywordAt(5, 3), 1)).toBe(true)
        expect(await isActivated(lore, chatWithKeywordAt(5, 2), 5)).toBe(false)
    })

    test('regression reproducer: a non-number value keeps the configured depth', async () => {
        const lore = [withDecorators('@@scan_depth abc')]
        expect(await isActivated(lore, chatWithKeywordAt(4, 0), 1)).toBe(false)
        expect(await isActivated(lore, chatWithKeywordAt(4, 3), 1)).toBe(true)
    })

    test('regression reproducer: a negative value keeps the configured depth', async () => {
        const lore = [withDecorators('@@scan_depth -1')]
        expect(await isActivated(lore, chatWithKeywordAt(5, 0), 5)).toBe(true)
    })

    test('guard: a negative value does not widen a smaller configured depth', async () => {
        const lore = [withDecorators('@@scan_depth -1')]
        expect(await isActivated(lore, chatWithKeywordAt(5, 0), 2)).toBe(false)
    })

    test('regression reproducer: an empty value keeps the configured depth', async () => {
        const lore = [withDecorators('@@scan_depth ')]
        expect(await isActivated(lore, chatWithKeywordAt(4, 0), 1)).toBe(false)
    })

    test('regression reproducer: a rejected value lets the fallback decorator line apply', async () => {
        const lore = [withDecorators('@@scan_depth abc\n@@@scan_depth 3')]
        expect(await isActivated(lore, chatWithKeywordAt(5, 2), 1)).toBe(true)
        expect(await isActivated(lore, chatWithKeywordAt(5, 1), 1)).toBe(false)
    })
})

describe('lorebook @@is_greeting decorator', () => {
    function sceneWithFirstMessage(fmIndex: number, greetings: string[]): void {
        setScene([withDecorators('@@is_greeting 0')], ['a dragon here'])
        const character = h.db.characters[0] as { alternateGreetings: string[], chats: { fmIndex: number }[] }
        character.alternateGreetings = greetings
        character.chats[0].fmIndex = fmIndex
    }

    test('regression reproducer: a stale fmIndex counts as the default first message', async () => {
        sceneWithFirstMessage(3, ['Alt0'])
        expect((await loadLoreBookV3Prompt()).actives.length).toBe(1)
    })

    test('guard: an in-range fmIndex does not match the default-message value (passes before and after)',async () => {
        sceneWithFirstMessage(0, ['Alt0'])
        expect((await loadLoreBookV3Prompt()).actives.length).toBe(0)
    })
})
