/**
 * The composer's first send against a send module that is not loaded yet, through the REAL composerActions, composerDrafts,
 * chatOrigin, sendAdmission and generationOwnership. Only the chunk seam is replaced: a real chunk loader over a thunk the
 * test controls, so the shared-attempt and report-once rules are the production ones.
 *
 * Test kinds: every row is a compatibility guard. Base had no load at send time, so no row can fail on it; the red-on-base
 * reproducers of the ticket are the eager-graph and laziness tests.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { writable } from 'svelte/store'

interface FakeModule { sendChat: (...args: unknown[]) => Promise<boolean> }
interface Gate { promise: Promise<FakeModule>, resolve: () => void, reject: (error: Error) => void }

const chunk = vi.hoisted(() => ({
    sendChat: vi.fn(async (..._args: unknown[]) => true),
    thunk: null as null | (() => Promise<unknown>),
    reset: () => {},
}))

vi.mock('../stores.svelte', () => ({
    DBState: { db: { characters: [], playMessage: false, slashCommands: [] } },
    selectedCharID: writable(0),
    selIdState: { selId: 0 },
}))
vi.mock('./sendChunk', async () => {
    const { createChunkLoader } = await import('../chunkLoader')
    let loader = createChunkLoader<FakeModule>(() => chunk.thunk!() as Promise<FakeModule>)
    chunk.reset = () => { loader = createChunkLoader<FakeModule>(() => chunk.thunk!() as Promise<FakeModule>) }
    return {
        loadSendModule: (report?: (error: unknown) => void) => loader.load(report),
        peekSendModule: () => loader.peek(),
    }
})
vi.mock('../alert', () => ({ alertError: vi.fn(), alertToast: vi.fn() }))
vi.mock('../../lang', () => ({ language: { errors: { chatAltUnreadable: '', coldStorageChatStillLoading: '' }, settingsPage: { unnamed: 'unnamed' }, replyErrorChatLabel: '{name}: {chat}' } }))
vi.mock('../util', () => ({ sleep: vi.fn(async () => {}) }))
vi.mock('../uiSound/uiSound', () => ({ playUiSound: vi.fn() }))
vi.mock('./coldstorageData', () => ({ isColdChat: vi.fn(() => false) }))
vi.mock('./command', () => ({ processMultiCommand: vi.fn(async () => false), splitCommandLine: vi.fn(() => []) }))
vi.mock('./moduleEnsure', () => ({ ensureModulesOrAlert: vi.fn(async () => true) }))
vi.mock('./moduleRefList', () => ({ hasModuleStubs: vi.fn(() => false) }))
vi.mock('../translator/translator', () => ({ isExpTranslator: vi.fn(() => false), translate: vi.fn(async () => '') }))
vi.mock('./sendCharacterMessage', () => ({
    sendCharacterMessage: vi.fn(async (_handle: unknown, _char: unknown, chat: { message: { role: string, data: string }[] }, text: string, _signal: unknown, onAppended: () => void) => {
        chat.message.push({ role: 'user', data: text })
        onAppended()
    }),
}))

import { alertError } from '../alert'
import { playUiSound } from '../uiSound/uiSound'
import { DBState, selectedCharID, selIdState } from '../stores.svelte'
import { hasWorkIn, stopWorkIn } from './chatOrigin'
import * as composerDrafts from './composerDrafts.svelte'
import * as composerActions from './composerActions.svelte'
import { loadSendModule, peekSendModule } from './sendChunk'

const source = { closeMenu: vi.fn() }
const keyA = { chaId: 'char-a', chatId: 'chat-a' }
const keyB = { chaId: 'char-b', chatId: 'chat-b' }

interface TestChat { id: string, name: string, note: string, localLore: unknown[], message: { role: string, data: string, chatId?: string }[] }

function makeChat(id: string): TestChat {
    return { id, name: '', note: '', localLore: [], message: [] }
}

function install(): { chatA: TestChat, chatB: TestChat } {
    const chatA = makeChat('chat-a')
    const chatB = makeChat('chat-b')
    Object.assign(DBState.db, {
        characters: [
            { chaId: 'char-a', name: 'Alpha', type: 'character', chatPage: 0, chats: [chatA] },
            { chaId: 'char-b', name: 'Beta', type: 'character', chatPage: 0, chats: [chatB] },
        ],
    })
    selectedCharID.set(0)
    selIdState.selId = 0
    return { chatA, chatB }
}

function gate(): Gate {
    let resolve!: () => void
    let reject!: (error: Error) => void
    const module: FakeModule = { sendChat: chunk.sendChat }
    const promise = new Promise<FakeModule>((res, rej) => { resolve = () => res(module); reject = rej })
    return { promise, resolve, reject }
}

function typeDraft(key: { chaId: string, chatId: string }, text: string): void {
    composerDrafts.write(key, (record) => { record.messageInput = text })
}

async function settle(): Promise<void> {
    for (let i = 0; i < 5; i++) {
        await Promise.resolve()
    }
}

beforeEach(() => {
    chunk.reset()
    chunk.thunk = null
    chunk.sendChat.mockClear()
    source.closeMenu.mockClear()
    vi.mocked(alertError).mockClear()
    vi.mocked(playUiSound).mockClear()
    composerActions.resetComposerActionsForTests()
})
afterEach(() => composerActions.resetComposerActionsForTests())

describe('first send with the send module not loaded', () => {
    it('a delayed load takes nothing, shows no Stop, and one message lands when it resolves', async () => {
        const { chatA } = install()
        const pending = gate()
        chunk.thunk = () => pending.promise
        typeDraft(keyA, 'hello')
        const run = composerActions.send(source)
        await settle()
        expect(composerDrafts.peek(keyA).messageInput).toBe('hello')
        expect(chatA.message).toHaveLength(0)
        expect(chunk.sendChat).not.toHaveBeenCalled()
        expect(composerActions.isComposerBusyIn(keyA)).toBe(false)
        pending.resolve()
        await run
        expect(chatA.message.map((message) => message.data)).toEqual(['hello'])
        expect(chunk.sendChat).toHaveBeenCalledTimes(1)
        expect(composerDrafts.peek(keyA).messageInput).toBe('')
    })

    it('a rejected load alerts once, keeps the draft and the chat, leaves no registration, and the next send imports again', async () => {
        const { chatA } = install()
        const failing = gate()
        chunk.thunk = () => failing.promise
        typeDraft(keyA, 'hello')
        const run = composerActions.send(source)
        await settle()
        failing.reject(new Error('chunk 404'))
        await run
        expect(alertError).toHaveBeenCalledTimes(1)
        expect(composerDrafts.peek(keyA).messageInput).toBe('hello')
        expect(chatA.message).toHaveLength(0)
        expect(hasWorkIn(keyA)).toBe(false)
        expect(chunk.sendChat).not.toHaveBeenCalled()

        const retry = gate()
        chunk.thunk = () => retry.promise
        const second = composerActions.send(source)
        await settle()
        retry.resolve()
        await second
        expect(chatA.message.map((message) => message.data)).toEqual(['hello'])
        expect(chunk.sendChat).toHaveBeenCalledTimes(1)
    })

    it('a delete of the chat during the load ends the send: no take, no message, no alert', async () => {
        const { chatA } = install()
        const pending = gate()
        chunk.thunk = () => pending.promise
        typeDraft(keyA, 'hello')
        const run = composerActions.send(source)
        await settle()
        stopWorkIn(keyA)
        pending.resolve()
        await run
        expect(composerDrafts.peek(keyA).messageInput).toBe('hello')
        expect(chatA.message).toHaveLength(0)
        expect(alertError).not.toHaveBeenCalled()
        expect(chunk.sendChat).not.toHaveBeenCalled()
        expect(hasWorkIn(keyA)).toBe(false)
    })

    it('a slash line behind a rejected load stays in the draft', async () => {
        install()
        const failing = gate()
        chunk.thunk = () => failing.promise
        typeDraft(keyA, '/send hi')
        const run = composerActions.send(source)
        await settle()
        failing.reject(new Error('chunk 404'))
        await run
        expect(composerDrafts.peek(keyA).messageInput).toBe('/send hi')
        expect(alertError).toHaveBeenCalledTimes(1)
    })

    it('Continue behind a rejected load alerts with the reply label and plays the error cue', async () => {
        const { chatA } = install()
        chatA.message.push({ role: 'char', data: 'earlier', chatId: 'c1' })
        const failing = gate()
        chunk.thunk = () => failing.promise
        const run = composerActions.sendContinue(source)
        await settle()
        failing.reject(new Error('chunk 404'))
        await run
        expect(alertError).toHaveBeenCalledTimes(1)
        expect(alertError).toHaveBeenCalledWith(expect.any(Error), { reply: { chat: 'Alpha: unnamed' } })
        expect(playUiSound).toHaveBeenCalledWith('error')
        expect(hasWorkIn(keyA)).toBe(false)
    })

    it('a loaded module adds no await: the draft is taken in the same synchronous run', async () => {
        install()
        chunk.thunk = async () => ({ sendChat: chunk.sendChat })
        await loadSendModule()
        expect(peekSendModule()).not.toBeNull()
        typeDraft(keyA, 'hello')
        const run = composerActions.send(source)
        expect(composerDrafts.peek(keyA).messageInput).toBe('')
        await run
        expect(chunk.sendChat).toHaveBeenCalledTimes(1)
    })

    it('two presses during the load send once and end both registrations', async () => {
        const { chatA } = install()
        const pending = gate()
        chunk.thunk = () => pending.promise
        typeDraft(keyA, 'hello')
        const first = composerActions.send(source)
        const second = composerActions.send(source)
        await settle()
        pending.resolve()
        await Promise.all([first, second])
        expect(chatA.message.map((message) => message.data)).toEqual(['hello'])
        expect(chunk.sendChat).toHaveBeenCalledTimes(1)
        expect(hasWorkIn(keyA)).toBe(false)
    })

    it('two presses during a failing load alert once', async () => {
        install()
        const failing = gate()
        chunk.thunk = () => failing.promise
        typeDraft(keyA, 'hello')
        const first = composerActions.send(source)
        const second = composerActions.send(source)
        await settle()
        failing.reject(new Error('chunk 404'))
        await Promise.all([first, second])
        expect(alertError).toHaveBeenCalledTimes(1)
        expect(composerDrafts.peek(keyA).messageInput).toBe('hello')
    })

    it('a chat switch during the load sends into the chat where Send was pressed and leaves the shown chat alone', async () => {
        const { chatA, chatB } = install()
        const pending = gate()
        chunk.thunk = () => pending.promise
        typeDraft(keyA, 'hello')
        typeDraft(keyB, 'draft b')
        const run = composerActions.send(source)
        await settle()
        selectedCharID.set(1)
        selIdState.selId = 1
        pending.resolve()
        await run
        expect(chatA.message.map((message) => message.data)).toEqual(['hello'])
        expect(chatB.message).toHaveLength(0)
        expect(composerDrafts.peek(keyB).messageInput).toBe('draft b')
    })
})
