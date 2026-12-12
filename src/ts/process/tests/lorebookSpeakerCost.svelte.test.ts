// @vitest-environment jsdom

/**
 * Speaker lookups of the REAL `loadLoreBookV3Prompt` (`../lorebook.svelte`).
 *
 * The scanned text of a group member's message starts with the member's name,
 * looked up in the whole character list. Every `chaId` read of a character is
 * counted through a getter.
 *
 * Classes: `regression reproducer:` fails on the scan that looks the speaker up
 * once per scanned message per searched entry, so its reads grow with entries x
 * messages x characters; `guard:` passes before and after, except the last
 * one, which compares the new indexed lookup with `memberName` and so exists
 * only with it.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({
    db: {
        characters: [] as unknown[],
        username: 'User',
        loreBookDepth: 50,
        loreBookToken: 100000,
    },
    onTokenize: null as null | (() => void),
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
vi.mock('../../characters', () => ({ createBlankChar: vi.fn(() => ({ name: 'Unknown Character' })), getCharImage: vi.fn() }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({})) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: {} }))
vi.mock('../../parser/chatVar.svelte', () => ({ getChatVar: vi.fn(), setChatVar: vi.fn() }))
vi.mock('../../parser/parser.svelte', () => ({ risuChatParser: vi.fn((text: string) => text) }))
vi.mock('../../tokenizer', () => ({
    tokenize: vi.fn(async (text: string) => {
        h.onTokenize?.()
        return text.length
    }),
}))
vi.mock('../modules', () => ({ getModuleLorebooks: vi.fn(() => []) }))
vi.mock('../../storage/characterSaveMarks', () => ({ markCharacterForSave: vi.fn() }))
vi.mock('../memory/busyActions', () => ({ beginBusy: vi.fn() }))

import { loadLoreBookV3Prompt } from '../lorebook.svelte'
import { memberName, memberNameLookup } from '../groupMembers'
import type { character, groupChat } from '../../storage/database.svelte'

let chaIdReads = 0

// A live character whose every `chaId` read is counted.
function counted(chaId: string, name: string) {
    return {
        type: 'character', name, chats: [], chatPage: 0,
        get chaId() {
            chaIdReads++
            return chaId
        },
    }
}

function entry(key: string, content: string) {
    return { key, comment: key, content, mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false }
}

// A group whose chat has `messages` messages said by member 'm-1', the last of `others + 1` live characters.
function setGroup(lore: ReturnType<typeof entry>[], messages: number, others: number) {
    const live = []
    for(let i = 0; i < others; i++){
        live.push(counted('other-' + i, 'Other ' + i))
    }
    live.push(counted('m-1', 'Alice'))
    h.db.characters = [
        {
            type: 'group', name: 'Group', chatPage: 0, characters: ['m-1'],
            globalLore: lore,
            loreSettings: { scanDepth: 50, tokenBudget: 100000, fullWordMatching: false, recursiveScanning: true },
            chats: [{
                id: 'chat-1', localLore: [],
                message: Array.from({ length: messages }, (_, i) => ({ role: 'char', data: 'spoken text ' + i, time: 0, saying: 'm-1' })),
            }],
        },
        ...live,
    ]
    return live.length
}

afterEach(() => {
    h.db.characters = []
    h.onTokenize = null
    chaIdReads = 0
})

describe('lorebook scan: speaker lookups', () => {
    test('regression reproducer: the speaker index is built once per synchronous stretch, not per message per entry', async () => {
        const lore = Array.from({ length: 30 }, (_, i) => entry('absent' + i, 'body'))
        const characters = setGroup(lore, 20, 199)
        chaIdReads = 0
        const result = await loadLoreBookV3Prompt()
        expect(result.actives).toHaveLength(0)
        // No entry activates, so the scan never awaits: one index over the characters.
        expect(chaIdReads).toBeLessThanOrEqual(characters)
    })

    test('regression reproducer: with activations, the reads stay within one index per stretch', async () => {
        // Each entry's body holds the next entry's key, so the chain activates entry by entry, awaiting each time.
        const lore = Array.from({ length: 10 }, (_, i) => entry(i === 0 ? 'spoken' : 'link' + i, 'link' + (i + 1)))
        lore.push(...Array.from({ length: 20 }, (_, i) => entry('absent' + i, 'body')))
        const characters = setGroup(lore, 20, 199)
        chaIdReads = 0
        const result = await loadLoreBookV3Prompt()
        expect(result.actives).toHaveLength(10)
        expect(chaIdReads).toBeLessThanOrEqual(characters * (result.actives.length + 1))
    })

    test('guard: a member renamed while the scan waits is scanned under the new name by later entries', async () => {
        // The first entry is searched (filling any memo), activates and awaits; the rename lands during that await.
        setGroup([entry('spoken text 0', 'first'), entry('spoken text 0', 'second')], 1, 3)
        const alice = h.db.characters[4] as { name: string }
        h.onTokenize = () => {
            alice.name = 'Alicia'
        }
        const log = (await loadLoreBookV3Prompt()).matchLog
        expect(log.map((l) => l.prompt)).toEqual([
            '\x01{{alice}}:spoken text 0\x01',
            '\x01{{alicia}}:spoken text 0\x01',
        ])
    })

    test('guard: the lookup names exactly what memberName names', () => {
        const group = {
            type: 'group', name: 'Group', characters: [],
            risutanium_members: { 'gone': { name: 'Recorded', slot: 0 } },
        } as unknown as groupChat
        const characters = [
            { type: 'group', chaId: 'dup', name: 'A group' },
            counted('dup', 'First'),
            counted('dup', 'Second'),
            counted('solo', 'Solo'),
        ] as unknown as (character | groupChat)[]
        const lookup = memberNameLookup(characters, group)
        for(const id of ['dup', 'solo', 'gone', 'missing']){
            expect(lookup(id)).toBe(memberName(characters, group, id))
        }
        expect(lookup('dup')).toBe('First')
        expect(memberNameLookup(characters, null)('gone')).toBe(memberName(characters, null, 'gone'))
    })
})
