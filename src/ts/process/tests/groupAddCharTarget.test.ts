/**
 * `addGroupChar` acts on the chat that was shown when the add began: the greeting is not redirected by a chat
 * switch while the dialogs are open, and a chat deleted meanwhile gets no greeting while the member is still added.
 *
 * Test kinds: both rows are regression reproducers (fail while `chatPage` is read at push time); the delete row
 * also pins the `includes` check.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database, character, groupChat } from '../../storage/database.svelte'

const alertConfirmMock = vi.hoisted(() => vi.fn())
const alertSelectCharMock = vi.hoisted(() => vi.fn())

vi.mock(import('../../stores.svelte'), () => {
    const state = { db: {} as unknown as Database }
    return {
        DBState: state,
        selectedCharID: writable(-1),
        CharEmotion: writable({}),
    } as unknown as typeof import('../../stores.svelte')
})

vi.mock(import('../../storage/database.svelte'), async () => {
    const { DBState } = await import('../../stores.svelte')
    return {
        getDatabase: vi.fn(() => DBState.db),
        setDatabase: vi.fn((db: Database) => { DBState.db = db }),
    } as unknown as typeof import('../../storage/database.svelte')
})

vi.mock(import('../../util'), async () => {
    const { DBState } = await import('../../stores.svelte')
    return {
        findCharacterbyId: (id: string) => {
            for (const candidate of DBState.db.characters) {
                if (candidate.type !== 'group' && candidate.chaId === id) {
                    return candidate
                }
            }
            return { name: 'Unknown Character', firstMessage: '', chaId: id, type: 'character', chats: [] }
        },
    } as unknown as typeof import('../../util')
})

vi.mock(import('../../alert'), () => ({
    alertConfirm: alertConfirmMock,
    alertError: vi.fn(),
    alertNormal: vi.fn(),
    alertSelectChar: alertSelectCharMock,
    alertToast: vi.fn(),
    alertMd: vi.fn(),
}) as unknown as typeof import('../../alert'))

vi.mock(import('../coldstorage.svelte'), () => ({
    readColdStorageItem: vi.fn(),
    getColdStorageItem: vi.fn(),
}) as unknown as typeof import('../coldstorage.svelte'))

vi.mock(import('../../characters'), () => ({
    characterFormatUpdate: vi.fn(),
}) as unknown as typeof import('../../characters'))

vi.mock(import('../index.svelte'), () => ({
    doingChat: writable(false),
}) as unknown as typeof import('../index.svelte'))

import { addGroupChar } from '../group'
import { DBState, selectedCharID } from '../../stores.svelte'

function member(): character {
    return {
        type: 'character',
        name: 'Member',
        chaId: 'm',
        chatPage: 0,
        firstMessage: 'member greeting',
        chats: [{ id: 'm-chat', message: [], note: '', name: 'Chat', localLore: [] }],
    } as unknown as character
}

/** The group in slot 0, shown at its second chat; the member in slot 1. */
function installGroup(): groupChat {
    const group = {
        type: 'group',
        name: 'the group',
        chaId: 'group-1',
        chatPage: 1,
        characters: [],
        characterTalks: [],
        characterActive: [],
        chats: [
            { id: 'older-chat', message: [], note: '', name: 'Older', localLore: [] },
            { id: 'current-chat', message: [], note: '', name: 'Current', localLore: [] },
        ],
    } as unknown as groupChat
    DBState.db = { characters: [group, member()] } as unknown as Database
    selectedCharID.set(0)
    return DBState.db.characters[0] as unknown as groupChat
}

beforeEach(() => {
    alertConfirmMock.mockReset()
    alertSelectCharMock.mockReset()
    alertSelectCharMock.mockResolvedValue('m')
})

describe('addGroupChar target chat', () => {
    test('the greeting lands in the chat shown at the click, not the one shown when the confirm is answered', async () => {
        const group = installGroup()
        let answer: (value: boolean) => void = () => {}
        alertConfirmMock.mockImplementation(() => new Promise<boolean>((resolve) => { answer = resolve }))

        const adding = addGroupChar()
        await new Promise((resolve) => setTimeout(resolve, 0))
        group.chatPage = 0
        answer(true)
        await adding

        expect(group.chats[1].message).toHaveLength(1)
        expect(group.chats[1].message[0]).toMatchObject({ role: 'char', data: 'member greeting', saying: 'm' })
        expect(group.chats[0].message).toEqual([])
        expect(group.characters).toEqual(['m'])
    })

    test('a chat deleted while the confirm is open gets no greeting, the member is still added and nothing throws', async () => {
        const group = installGroup()
        const shown = group.chats[1]
        let answer: (value: boolean) => void = () => {}
        alertConfirmMock.mockImplementation(() => new Promise<boolean>((resolve) => { answer = resolve }))

        const adding = addGroupChar()
        await new Promise((resolve) => setTimeout(resolve, 0))
        group.chats.splice(1, 1)
        group.chatPage = 0
        answer(true)
        await adding

        expect(shown.message).toEqual([])
        expect(group.chats[0].message).toEqual([])
        expect(group.characters).toEqual(['m'])
        expect(group.characterTalks).toHaveLength(1)
        expect(group.characterActive).toEqual([true])
    })
})
