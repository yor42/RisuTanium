/**
 * `runAutopilot` against the per-chat send gate, through the real `activeUnits` registry and the real selection.
 *
 * Test kinds: "guard:" rows pass before and after the change; the other row is a regression reproducer that fails
 * while the gate is one flag for every chat.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, character } from 'src/ts/storage/database.svelte'

vi.mock(import('./index.svelte'), async () => {
    const { activeUnits } = await import('./activeUnits')
    return {
        doingChat: activeUnits.active,
        sendChat: vi.fn(async () => true),
    } as unknown as typeof import('./index.svelte')
})
vi.mock(import('./previewRunner'), () => ({
    memberLabel: vi.fn(),
    previewMayStart: vi.fn(() => true),
    renderPromptResult: vi.fn(),
    runPreview: vi.fn(),
}) as unknown as typeof import('./previewRunner'))
vi.mock(import('../parser/parser.svelte'), () => ({
    risuChatParser: vi.fn((text: string) => text),
    parseMarkdownSafe: vi.fn(),
    hasher: vi.fn((s: string) => s),
}) as unknown as typeof import('../parser/parser.svelte'))
vi.mock(import('./templates/chatTemplate'), () => ({
    applyChatTemplate: vi.fn(),
}) as unknown as typeof import('./templates/chatTemplate'))
vi.mock(import('../storage/characterSaveMarks'), async (importOriginal) => ({
    ...(await importOriginal()),
    markCharacterForSave: vi.fn(),
}))

import { DBState, selectedCharID } from '../stores.svelte'
import { markCharacterForSave } from '../storage/characterSaveMarks'
import { sendChat } from './index.svelte'
import { runAutopilot } from './devToolActions'
import { resetRunningRepliesForTests } from '../nativeReply/runningReplies.svelte'
import { clearRunningSends, simulateRunningSend } from './tests/activeUnits.test-helpers'

function makeCharacter(chaId: string): character {
    return {
        type: 'character',
        name: chaId,
        chaId,
        chatPage: 0,
        chats: [{ id: `${chaId}-chat`, message: [], note: '', name: 'Chat', localLore: [] }],
    } as unknown as character
}

const A = { chaId: 'char-a', chatId: 'char-a-chat' }

beforeEach(() => {
    DBState.db = { characters: [makeCharacter('char-a'), makeCharacter('char-b')] } as unknown as Database
    vi.mocked(sendChat).mockClear()
    vi.mocked(markCharacterForSave).mockClear()
    clearRunningSends()
    resetRunningRepliesForTests()
})

afterEach(() => {
    clearRunningSends()
    resetRunningRepliesForTests()
})

describe('runAutopilot and the per-chat send gate', () => {
    test('K3: autopilot in chat B pushes and sends while chat A writes', async () => {
        simulateRunningSend(A)
        selectedCharID.set(1)

        await runAutopilot(['go'])

        expect(sendChat).toHaveBeenCalledTimes(1)
        expect(DBState.db.characters[1].chats[0].message.map((message) => message.data)).toEqual(['go'])
    })

    test('guard: autopilot in chat A pushes nothing and sends nothing while chat A writes', async () => {
        simulateRunningSend(A)
        selectedCharID.set(0)

        await runAutopilot(['go'])

        expect(sendChat).not.toHaveBeenCalled()
        expect(DBState.db.characters[0].chats[0].message).toHaveLength(0)
    })
})

describe('runAutopilot target chat', () => {
    /** The first send is held open until `release` is called; later sends answer at once. */
    function holdFirstSend(): { release: () => void } {
        let release: () => void = () => {}
        vi.mocked(sendChat).mockImplementationOnce(() => new Promise<boolean>((resolve) => {
            release = () => resolve(true)
        }))
        return { release: () => release() }
    }

    test('reproducer: a chat move during send 1 leaves message 2 and its send in the first chat, addressed by origin', async () => {
        const owner = DBState.db.characters[0]
        owner.chats.push({ id: 'char-a-chat-2', message: [], note: '', name: 'Chat 2', localLore: [] } as unknown as (typeof owner.chats)[number])
        selectedCharID.set(0)
        const held = holdFirstSend()

        const run = runAutopilot(['one', 'two'])
        await Promise.resolve()
        owner.chatPage = 1
        held.release()
        await run

        expect(owner.chats[0].message.map((message) => message.data)).toEqual(['one', 'two'])
        expect(owner.chats[1].message).toEqual([])
        expect(vi.mocked(sendChat)).toHaveBeenCalledTimes(2)
        for (const call of vi.mocked(sendChat).mock.calls) {
            expect(call[1]?.origin).toEqual(A)
        }
    })

    test('reproducer: a character switch during send 1 keeps message 2 in the first character', async () => {
        selectedCharID.set(0)
        const held = holdFirstSend()

        const run = runAutopilot(['one', 'two'])
        await Promise.resolve()
        selectedCharID.set(1)
        held.release()
        await run

        expect(DBState.db.characters[0].chats[0].message.map((message) => message.data)).toEqual(['one', 'two'])
        expect(DBState.db.characters[1].chats[0].message).toEqual([])
    })

    test('guard: a chat inserted at the front during send 1, with the page following the same chat, keeps message 2 in the first chat', async () => {
        const owner = DBState.db.characters[0]
        const first = owner.chats[0]
        selectedCharID.set(0)
        const held = holdFirstSend()

        const run = runAutopilot(['one', 'two'])
        await Promise.resolve()
        owner.chats.unshift({ id: 'new-chat', message: [], note: '', name: 'New', localLore: [] } as unknown as typeof first)
        owner.chatPage = 1
        held.release()
        await run

        expect(first.message.map((message) => message.data)).toEqual(['one', 'two'])
        expect(owner.chats[0].message).toEqual([])
    })

    test('an id-less shown chat gets its ids, the owner is marked for save and every send carries the origin', async () => {
        const owner = DBState.db.characters[0]
        owner.chaId = ''
        owner.chats[0].id = ''
        selectedCharID.set(0)

        await runAutopilot(['one', 'two'])

        expect(owner.chaId).toBeTruthy()
        expect(owner.chats[0].id).toBeTruthy()
        // One mark per pushed message plus the one for the fill.
        expect(markCharacterForSave).toHaveBeenCalledTimes(3)
        expect(markCharacterForSave).toHaveBeenCalledWith(owner.chaId)
        const origin = { chaId: owner.chaId, chatId: owner.chats[0].id }
        expect(vi.mocked(sendChat).mock.calls.map((call) => call[1]?.origin)).toEqual([origin, origin])
        expect(owner.chats[0].message.map((message) => message.data)).toEqual(['one', 'two'])
    })

    test('reproducer: a selected character with no chat sends nothing, fills nothing and does not throw', async () => {
        const owner = DBState.db.characters[0]
        owner.chats = []
        owner.chaId = ''
        selectedCharID.set(0)

        await runAutopilot(['one'])

        expect(sendChat).not.toHaveBeenCalled()
        expect(owner.chaId).toBe('')
        expect(markCharacterForSave).not.toHaveBeenCalled()
    })

    test('reproducer: a chat that already has its ids is marked for save only by its one pushed message, not by the fill step', async () => {
        selectedCharID.set(0)

        await runAutopilot(['one'])

        expect(markCharacterForSave).toHaveBeenCalledTimes(1)
        expect(vi.mocked(sendChat).mock.calls[0][1]?.origin).toEqual(A)
    })
})
