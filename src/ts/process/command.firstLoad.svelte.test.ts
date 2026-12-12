// @vitest-environment happy-dom

/**
 * `/multisend` and a text custom command behind a send module that is not loaded yet, through the REAL
 * `processMultiCommand`, generationOwnership, sendAdmission and chatOrigin. Only the chunk seam is replaced: the production
 * chunk loader over a thunk the test controls. The line comes from a trigger, the source whose effect can run cold.
 *
 * Test kinds: compatibility guards. Base had no load before the generation read, so no row fails on it.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Chat } from '../storage/database.svelte'

const dbBox = vi.hoisted(() => ({ db: { characters: [] as unknown[], slashCommands: [] as unknown[] } }))
const harness = vi.hoisted(() => ({
    sendChat: vi.fn(async (..._args: unknown[]) => true),
    thunk: null as null | (() => Promise<unknown>),
    loads: 0,
    reset: () => {},
}))

vi.mock('../alert', () => ({
    alertInput: vi.fn(),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
    alertToast: vi.fn(),
}))
vi.mock('./tts', () => ({ sayTTS: vi.fn() }))
vi.mock('../parser/parser.svelte', () => ({ risuChatParser: vi.fn((text: string) => text) }))
vi.mock('./sendChunk', async () => {
    const { createChunkLoader } = await import('../chunkLoader')
    type Module = { sendChat: (...args: unknown[]) => Promise<boolean> }
    const make = () => createChunkLoader<Module>(() => {
        harness.loads++
        return harness.thunk!() as Promise<Module>
    })
    let loader = make()
    harness.reset = () => { loader = make() }
    return {
        loadSendModule: (report?: (error: unknown) => void) => loader.load(report),
        peekSendModule: () => loader.peek(),
    }
})
vi.mock('./lorebook.svelte', () => ({ loadLoreBookV3Prompt: vi.fn() }))
vi.mock('./triggers', () => ({ runTrigger: vi.fn() }))
vi.mock('./triggerAsk', () => ({ askTrigger: vi.fn(async () => true) }))
vi.mock('../stores.svelte', () => ({
    get DBState() { return dbBox },
    selectedCharID: { subscribe: (run: (value: number) => void) => { run(0); return () => {} } },
    selIdState: { selId: 0 },
}))
vi.mock('../storage/database.svelte', () => ({
    getDatabase: vi.fn(() => dbBox.db),
    getCurrentCharacter: vi.fn(() => dbBox.db.characters[0]),
    getCurrentChat: vi.fn(),
    setDatabase: vi.fn(),
}))

import { processMultiCommand } from './command'
import { openComposerWindow, resetComposerWindowsForTests } from './generationOwnership.svelte'

const origin = { chaId: 'char-a', chatId: 'chat-a' }

function install(): Chat {
    const chat = { id: 'chat-a', scriptstate: {}, message: [] } as unknown as Chat
    dbBox.db = {
        characters: [{ chaId: 'char-a', name: 'Alpha', type: 'character', chatPage: 0, chats: [chat], characters: [] }],
        // The record as the settings UI stores it: v 1, an id, a name and the expansion text.
        slashCommands: [{ v: 1, id: 'custom-hi', name: 'hi', expansion: 'hello there' }],
    }
    return chat
}

function pendingLoad(): { resolve: () => void, reject: (error: Error) => void } {
    let resolve!: () => void
    let reject!: (error: Error) => void
    const promise = new Promise<unknown>((res, rej) => { resolve = () => res({ sendChat: harness.sendChat }); reject = rej })
    harness.thunk = () => promise
    return { resolve, reject }
}

async function settle(): Promise<void> {
    for (let i = 0; i < 5; i++) {
        await Promise.resolve()
    }
}

beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    harness.reset()
    harness.thunk = null
    harness.loads = 0
    harness.sendChat.mockClear()
    resetComposerWindowsForTests()
})

afterEach(() => {
    resetComposerWindowsForTests()
})

describe('/multisend with the send module not loaded', () => {
    test('a window opened during the load is honoured: the segment is posted and no reply is generated', async () => {
        const chat = install()
        const load = pendingLoad()
        const run = processMultiCommand('/multisend a', { origin, source: 'trigger' })
        await settle()
        openComposerWindow(origin)
        load.resolve()
        await run
        expect(chat.message.map((message) => message.data)).toEqual(['a'])
        expect(harness.sendChat).not.toHaveBeenCalled()
    })

    test('a rejected load throws before anything is posted', async () => {
        const chat = install()
        const load = pendingLoad()
        const run = processMultiCommand('/multisend a', { origin, source: 'trigger' })
        await settle()
        load.reject(new Error('chunk 404'))
        await expect(run).rejects.toThrow('chunk 404')
        expect(chat.message).toHaveLength(0)
    })

    test('a line aborted during the load posts nothing and sends nothing', async () => {
        const chat = install()
        const controller = new AbortController()
        const load = pendingLoad()
        const run = processMultiCommand('/multisend a', { origin, source: 'trigger', signal: controller.signal })
        await settle()
        controller.abort()
        load.resolve()
        await run
        expect(chat.message).toHaveLength(0)
        expect(harness.sendChat).not.toHaveBeenCalled()
    })

    test('a window that is already open posts without loading, so a failing chunk cannot reach it', async () => {
        const chat = install()
        openComposerWindow(origin)
        harness.thunk = async () => { throw new Error('chunk 404') }
        await expect(processMultiCommand('/multisend a', { origin, source: 'trigger' })).resolves.not.toBe(false)
        expect(chat.message.map((message) => message.data)).toEqual(['a'])
        expect(harness.loads).toBe(0)
    })

    test('control: no window, the load resolves, the segment is posted and one reply is requested', async () => {
        const chat = install()
        const load = pendingLoad()
        const run = processMultiCommand('/multisend a', { origin, source: 'trigger' })
        await settle()
        load.resolve()
        await run
        expect(chat.message.map((message) => message.data)).toEqual(['a'])
        expect(harness.sendChat).toHaveBeenCalledTimes(1)
    })
})

describe('a text custom command with the send module not loaded', () => {
    test('a window opened during the load is honoured: the text is posted and no reply is generated', async () => {
        const chat = install()
        const load = pendingLoad()
        const run = processMultiCommand('/hi', { origin, source: 'trigger' })
        await settle()
        openComposerWindow(origin)
        load.resolve()
        await run
        expect(chat.message.map((message) => message.data)).toEqual(['hello there'])
        expect(harness.sendChat).not.toHaveBeenCalled()
    })

    test('a rejected load throws before anything is posted', async () => {
        const chat = install()
        const load = pendingLoad()
        const run = processMultiCommand('/hi', { origin, source: 'trigger' })
        await settle()
        load.reject(new Error('chunk 404'))
        await expect(run).rejects.toThrow('chunk 404')
        expect(chat.message).toHaveLength(0)
    })

    test('a line aborted during the load posts nothing and sends nothing', async () => {
        const chat = install()
        const controller = new AbortController()
        const load = pendingLoad()
        const run = processMultiCommand('/hi', { origin, source: 'trigger', signal: controller.signal })
        await settle()
        controller.abort()
        load.resolve()
        await run
        expect(chat.message).toHaveLength(0)
        expect(harness.sendChat).not.toHaveBeenCalled()
    })

    test('control: no window, the load resolves, the text is posted and one reply is requested', async () => {
        const chat = install()
        const load = pendingLoad()
        const run = processMultiCommand('/hi', { origin, source: 'trigger' })
        await settle()
        load.resolve()
        await run
        expect(chat.message.map((message) => message.data)).toEqual(['hello there'])
        expect(harness.sendChat).toHaveBeenCalledTimes(1)
    })
})
