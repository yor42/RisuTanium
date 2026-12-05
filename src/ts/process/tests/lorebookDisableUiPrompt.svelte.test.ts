// @vitest-environment happy-dom

/**
 * The scan's `disabledUIPrompts`: the prompt parts a sent entry's
 * `@@disable_ui_prompt` switches off. Regression reproducers: a scan that never
 * returns the set fails them. The parser is an identity and the tokenizer counts
 * characters.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Chat, character, Message } from '../../storage/database.svelte'
import '../../polyfill'

const h = vi.hoisted(() => ({
    db: {
        characters: [] as unknown[],
        username: 'User',
        loreBookDepth: 5,
        loreBookToken: 100000,
        templateDefaultVariables: '',
    },
    moduleLore: [] as unknown[],
    moduleOwners: [] as string[],
    moduleStarts: [] as number[],
}))

vi.mock('../../stores.svelte', async () => {
    const { writable: store } = await import('svelte/store')
    return {
        DBState: { db: h.db },
        selectedCharID: store(0),
    }
})
vi.mock('../../storage/database.svelte', () => ({
    getDatabase: () => h.db,
    getCurrentChat: () => undefined,
    getCurrentCharacter: () => undefined,
}))
vi.mock('../../alert', () => ({ alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('../../../lang', () => ({ language: {} }))
vi.mock('../../globalApi.svelte', () => ({ downloadFile: vi.fn() }))
vi.mock('../../util', () => ({
    findCharacterbyId: vi.fn(() => undefined),
    pickHashRand: (_cid: number, word: string) => word.length,
    selectSingleFile: vi.fn(),
    parseKeyValue: () => [],
}))
vi.mock('../../parser/parser.svelte', () => ({ risuChatParser: vi.fn((text: string) => text) }))
vi.mock('../../tokenizer', () => ({ tokenize: async (text: string) => text.length }))
vi.mock('../modules', () => ({
    getModuleLorebooks: vi.fn((_subject: unknown, owners?: string[], starts?: number[]) => {
        owners?.push(...h.moduleOwners)
        starts?.push(...h.moduleStarts)
        return h.moduleLore
    }),
}))
vi.mock('../../storage/characterSaveMarks', () => ({ markCharacterForSave: vi.fn() }))
vi.mock('../memory/busyActions', () => ({ beginBusy: vi.fn() }))

import { loadLoreBookV3Prompt } from '../lorebook.svelte'
import { createRunSubject, originOf } from '../chatOrigin'
import { selectedCharID } from '../../stores.svelte'

type Entry = Record<string, unknown>

function entry(key: string, content: string, over: Entry = {}): Entry {
    return {
        key,
        comment: key,
        content,
        mode: 'normal',
        insertorder: 100,
        alwaysActive: false,
        secondkey: '',
        selective: false,
        ...over,
    }
}

function scene(characterLore: Entry[], chatLore: Entry[], tokenBudget = 100000) {
    const chat = {
        id: 'chat-1',
        name: 'Chat',
        localLore: chatLore,
        message: [{ role: 'user', data: 'the dragon by the castle', time: 0 }] as Message[],
    } as unknown as Chat
    const char = {
        name: 'Char',
        chaId: 'cha-1',
        chatPage: 0,
        globalLore: characterLore,
        loreSettings: { scanDepth: 5, tokenBudget, fullWordMatching: false, recursiveScanning: false },
        chats: [chat],
    } as unknown as character
    h.db.characters = [char]
    selectedCharID.set(0)
    const origin = originOf(char, chat)
    if (!origin) throw new Error('fixture has no origin')
    return createRunSubject(origin)
}

beforeEach(() => {
    h.moduleLore = []
    h.moduleOwners = []
    h.moduleStarts = []
})

describe('disable_ui_prompt', () => {
    test('regression reproducer: a sent entry returns the part it names', async () => {
        const subject = scene([entry('dragon', '@@disable_ui_prompt system_prompt\nhit')], [])
        const result = await loadLoreBookV3Prompt(subject)
        expect(result.disabledUIPrompts).toEqual(['system_prompt'])
    })

    test('regression reproducer: both parts from separate entries, each listed once', async () => {
        const subject = scene(
            [
                entry('dragon', '@@disable_ui_prompt post_history_instructions\nhit'),
                entry('castle', '@@disable_ui_prompt post_history_instructions\n@@disable_ui_prompt system_prompt\nhit'),
            ],
            [],
        )
        const result = await loadLoreBookV3Prompt(subject)
        expect([...result.disabledUIPrompts].sort()).toEqual(['post_history_instructions', 'system_prompt'])
    })

    test('regression reproducer: an entry that does not activate disables nothing', async () => {
        const subject = scene([entry('unmatched', '@@disable_ui_prompt system_prompt\nmiss')], [])
        const result = await loadLoreBookV3Prompt(subject)
        expect(result.disabledUIPrompts).toEqual([])
    })

    test('regression reproducer: an entry cut by the token budget disables nothing', async () => {
        const subject = scene(
            [
                entry('dragon', 'short', { insertorder: 200 }),
                entry('castle', '@@disable_ui_prompt system_prompt\na body far longer than the budget allows', { insertorder: 10 }),
            ],
            [],
            10,
        )
        const result = await loadLoreBookV3Prompt(subject)
        expect(result.disabledUIPrompts).toEqual([])
    })

    test('compatibility guard: an unknown value is ignored and a plain entry returns the empty set', async () => {
        const subject = scene([entry('dragon', '@@disable_ui_prompt foo\nhit'), entry('castle', 'plain')], [])
        const result = await loadLoreBookV3Prompt(subject)
        expect(result.disabledUIPrompts).toEqual([])
        expect(result.actives).toHaveLength(2)
    })
})
