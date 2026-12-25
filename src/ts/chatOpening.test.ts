// @vitest-environment jsdom

/**
 * The stored value of the chat-opening mark and the opening's own steps, on the real module. `chatOpened` and the
 * database are doubles.
 *
 * Labels: U = unit test of new code, G = guard.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    opened: false,
    db: { characters: [] as Array<{ chaId: string, chatPage: number, chats: Array<{ id?: string }> }> },
}))

vi.mock('src/ts/gui/chatOpened', () => ({ chatOpened: () => h.opened }))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => h.db }))
vi.mock('src/ts/stores.svelte', async () => ({ selectedCharID: (await import('svelte/store')).writable(-1) }))
vi.mock('src/lib/ChatScreens/chatSurface.svelte', () => ({ chatSurface: { hidden: false }, onSurfaceHiding: () => () => {} }))

import { armChatOpening, CHAT_OPENING_KEY, endIfMoved, openingUnfinished, resetChatOpeningForTests } from './chatOpening'
import { noteChatParse } from './chatOpeningState.svelte'
import { selectedCharID } from './stores.svelte'

const select = selectedCharID as unknown as ReturnType<typeof writable<number>>

/** A storage double installed as the page's storage, so a test can count and fail its calls. */
function stubStorage() {
    const data = new Map<string, string>()
    const storage = {
        getItem: vi.fn((key: string): string | null => data.get(key) ?? null),
        setItem: vi.fn((key: string, value: string): void => { data.set(key, value) }),
        removeItem: vi.fn((key: string): void => { data.delete(key) }),
        clear: (): void => data.clear(),
    }
    vi.stubGlobal('localStorage', storage)
    return storage
}

const pair = (chaId: string, chatId: string) => ({ chaId, chatId })
const stored = (): unknown => JSON.parse(localStorage.getItem(CHAT_OPENING_KEY) ?? 'null')

let storage: ReturnType<typeof stubStorage>

beforeEach(() => {
    vi.useFakeTimers()
    storage = stubStorage()
    h.opened = false
    h.db.characters = [
        { chaId: 'a', chatPage: 0, chats: [{ id: 'a1' }, { id: 'a2' }] },
        { chaId: 'b', chatPage: 0, chats: [{ id: 'b1' }] },
    ]
    select.set(-1)
    resetChatOpeningForTests()
    armChatOpening()
})

afterEach(() => {
    resetChatOpeningForTests()
    vi.useRealTimers()
    vi.restoreAllMocks()
})

const open = (index: number): void => {
    select.set(index)
    noteChatParse()
}

describe('the key is the literal one', () => {
    test('U: the exported key is the stored name', () => {
        expect(CHAT_OPENING_KEY).toBe('risutanium.chat.opening')
    })
})

describe('U T28: a value this build cannot read', () => {
    const values = ['{', '"text"', '7', 'null', '{"chaId":"b","chatId":"b1"}', '[null,3,"x",{},{"chaId":1,"chatId":"b1"},{"chaId":"b","chatId":""}]']

    test.each(values)('reads as nothing unfinished and a read writes nothing: %s', (value) => {
        localStorage.setItem(CHAT_OPENING_KEY, value)
        storage.setItem.mockClear()
        expect(openingUnfinished('b', 'b1')).toBe(false)
        expect(storage.getItem).toHaveBeenCalled()
        expect(storage.setItem).not.toHaveBeenCalled()
        expect(storage.removeItem).not.toHaveBeenCalled()
        expect(localStorage.getItem(CHAT_OPENING_KEY)).toBe(value)
    })

    test.each(values)('a parse of a chat still marks it: %s', (value) => {
        localStorage.setItem(CHAT_OPENING_KEY, value)
        open(0)
        expect(stored()).toEqual([pair('a', 'a1')])
    })

    test('storage that throws reads as nothing unfinished and throws nothing', () => {
        const blocked = () => { throw new Error('blocked') }
        storage.getItem.mockImplementation(blocked)
        storage.setItem.mockImplementation(blocked)
        storage.removeItem.mockImplementation(blocked)
        expect(openingUnfinished('a', 'a1')).toBe(false)
        expect(() => open(0)).not.toThrow()
        h.opened = true
        expect(() => vi.advanceTimersByTime(500)).not.toThrow()
        expect(storage.getItem).toHaveBeenCalled()
    })

    test('the chat selected now never counts as unfinished', () => {
        localStorage.setItem(CHAT_OPENING_KEY, JSON.stringify([pair('a', 'a1')]))
        expect(openingUnfinished('a', 'a1')).toBe(true)
        select.set(0)
        expect(openingUnfinished('a', 'a1')).toBe(false)
    })
})

describe('U T29: each write re-reads first', () => {
    test('an entry added by another page between two writes survives', () => {
        open(0)
        localStorage.setItem(CHAT_OPENING_KEY, JSON.stringify([pair('a', 'a1'), pair('x', 'x1')]))
        h.opened = true
        vi.advanceTimersByTime(500)
        expect(stored()).toEqual([pair('x', 'x1')])
    })
})

describe('U T4: what is followed after a normal opening', () => {
    test('the entry goes, no timer is left and later parses write nothing', () => {
        open(0)
        expect(stored()).toEqual([pair('a', 'a1')])
        h.opened = true
        vi.advanceTimersByTime(500)
        expect(localStorage.getItem(CHAT_OPENING_KEY)).toBeNull()
        expect(vi.getTimerCount()).toBe(0)

        storage.setItem.mockClear()
        noteChatParse()
        noteChatParse()
        expect(storage.setItem).not.toHaveBeenCalled()
        expect(vi.getTimerCount()).toBe(0)
    })

    test('a move away forgets the followed chat, so the way back marks again', () => {
        open(0)
        h.opened = true
        vi.advanceTimersByTime(500)
        h.db.characters[0].chatPage = 1
        endIfMoved()
        h.db.characters[0].chatPage = 0
        noteChatParse()
        expect(stored()).toEqual([pair('a', 'a1')])
    })

    test('arming twice keeps one opening per chat', () => {
        armChatOpening()
        open(0)
        expect(vi.getTimerCount()).toBe(1)
    })

    test('a missing chat id marks nothing', () => {
        h.db.characters[0].chats[0].id = undefined
        open(0)
        expect(localStorage.getItem(CHAT_OPENING_KEY)).toBeNull()
    })
})

describe('U T8: an entry that was there before', () => {
    const earlier = () => localStorage.setItem(CHAT_OPENING_KEY, JSON.stringify([pair('a', 'a1')]))

    test('leaving keeps it', () => {
        earlier()
        open(0)
        select.set(-1)
        expect(stored()).toEqual([pair('a', 'a1')])
    })

    test('a normal opening removes it', () => {
        earlier()
        open(0)
        h.opened = true
        vi.advanceTimersByTime(500)
        expect(localStorage.getItem(CHAT_OPENING_KEY)).toBeNull()
    })

    test.each([
        ['a chat with rows', true],
        ['a chat with nothing to parse', false],
    ])('a chatPage written during the opening, to %s, does not let that chat clear the earlier entry', (_name, parses) => {
        earlier()
        open(0)
        h.db.characters[0].chatPage = 1
        if (parses) {
            noteChatParse()
        }
        h.opened = true
        vi.advanceTimersByTime(1000)
        expect(stored()).toEqual([pair('a', 'a1')])
    })
})
