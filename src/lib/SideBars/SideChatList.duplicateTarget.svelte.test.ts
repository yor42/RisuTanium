// @vitest-environment jsdom

/**
 * The REAL `SideChatList.svelte`: the chat options dialog acts on the chat whose menu was clicked, however the
 * chat list changes while the dialog is open. Both lists are covered (the folder rows and the loose rows), for the
 * duplicate and the persona-bind choices. The mount and the module mocks are those of
 * `SideChatList.iconNames.svelte.test.ts`; the options dialog is a deferred answer.
 *
 * Test kinds: every row is a regression reproducer (fails while the target is re-read by index after the dialog).
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, test, expect, vi } from 'vitest'
import type { Database, character } from 'src/ts/storage/database.svelte'

//#region module mocks

const dialog = vi.hoisted(() => ({ answer: null as null | ((option: number) => void) }))

vi.mock(import('src/ts/alert'), () => {
    const stub: Record<string, unknown> = {
        alertConfirm: vi.fn(async () => true),
        alertChatOptions: vi.fn(() => new Promise<number>((resolve) => { dialog.answer = resolve })),
        alertStore: writable({ type: 'none', msg: '' }),
    }
    return new Proxy(stub, {
        get: (t, k) => (k in t ? t[k as string] : k === 'then' ? undefined : vi.fn()),
        has: () => true,
    }) as unknown as typeof import('src/ts/alert')
})

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
        ReloadGUIPointer: writable(0),
        bookmarkListOpen: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/characters'), () => ({
    exportChat: vi.fn(),
    importChat: vi.fn(),
    exportAllChats: vi.fn(),
    createNewChat: vi.fn(),
    removeChatConfirmed: vi.fn(async () => false),
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    changeChatTo: vi.fn(),
    createChatCopyName: vi.fn((name: string) => `${name} Copy`),
    reorderChatsKeepingCurrent: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/util'), () => ({
    sleep: vi.fn(async () => {}),
    sortableOptions: { delay: 300, delayOnTouchOnly: true, filter: '.no-sort', onMove: () => true },
}) as unknown as typeof import('src/ts/util'))

vi.mock('sortablejs/modular/sortable.core.esm.js', () => {
    class Sortable {
        static create() { return new Sortable() }
        destroy() {}
    }
    return { default: Sortable }
})

vi.mock('./Toggles.svelte', () => ({ default: () => {} }))

//#endregion

import { DBState } from 'src/ts/stores.svelte'
import SideChatList from './SideChatList.svelte'

type ChatOf = character['chats'][number]

interface Mounted { target: HTMLElement, app: Record<string, unknown> }
let mounted: Mounted[] = []
let chara: character

/** A folder holding `folder chat` and one loose chat `loose chat`, each with its own message. */
function makeCharacter(): character {
    const state = $state({
        type: 'character', chaId: 'c0', name: 'c0', chatPage: 0,
        chatFolders: [{ id: 'f1', name: 'Folder', folded: false, color: 'red' }],
        chats: [
            { id: 'chat-0', name: 'folder chat', message: [{ role: 'user', data: 'FOLDER' }], note: '', localLore: [], folderId: 'f1' },
            { id: 'chat-1', name: 'loose chat', message: [{ role: 'user', data: 'LOOSE' }], note: '', localLore: [], folderId: null },
        ],
    })
    return state as unknown as character
}

function mountList(): HTMLElement {
    chara = makeCharacter()
    DBState.db = { characters: [chara], personas: [{ id: 'persona-1' }], selectedPersona: 0 } as unknown as Database
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ target, app: mount(SideChatList, { target, props: { chara } }) as unknown as Record<string, unknown> })
    flushSync()
    return target
}

const optionsOfFolderChat = (target: HTMLElement) =>
    target.querySelector<HTMLElement>('[data-risu-chat-folder-idx="0"] [data-risu-chat-idx="0"] div[role="button"]')!
const optionsOfLooseChat = (target: HTMLElement) =>
    target.querySelector<HTMLElement>('div.risu-chat > [data-risu-chat-idx="1"] div[role="button"]')!

const insert = (folderId: string | null): ChatOf => {
    chara.chats.unshift({ id: 'inserted', name: 'inserted', message: [], note: '', localLore: [], folderId } as unknown as ChatOf)
    flushSync()
    return chara.chats[0]
}

const copyOf = (name: string) => chara.chats.find((chat) => chat.name === `${name} Copy`)

beforeEach(() => {
    dialog.answer = null
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

describe('SideChatList options dialog target', () => {
    test('loose list: a chat inserted while the dialog is open, duplicate copies the clicked chat', async () => {
        const target = mountList()
        optionsOfLooseChat(target).click()
        await Promise.resolve()
        insert(null)

        dialog.answer?.(0)
        await Promise.resolve()

        expect(copyOf('loose chat')?.message[0].data).toBe('LOOSE')
        expect(copyOf('folder chat')).toBeUndefined()
        expect(copyOf('inserted')).toBeUndefined()
    })

    test('loose list: a chat inserted while the dialog is open, bind persona marks the clicked chat only', async () => {
        const target = mountList()
        optionsOfLooseChat(target).click()
        await Promise.resolve()
        insert(null)

        dialog.answer?.(1)
        await new Promise((resolve) => setTimeout(resolve, 0))

        expect(chara.chats.find((chat) => chat.name === 'loose chat')?.bindedPersona).toBe('persona-1')
        expect(chara.chats.filter((chat) => chat.bindedPersona).map((chat) => chat.name)).toEqual(['loose chat'])
    })

    test('folder list: a chat inserted into the folder while the dialog is open, duplicate copies the clicked chat', async () => {
        const target = mountList()
        optionsOfFolderChat(target).click()
        await Promise.resolve()
        insert('f1')

        dialog.answer?.(0)
        await Promise.resolve()

        expect(copyOf('folder chat')?.message[0].data).toBe('FOLDER')
        expect(copyOf('inserted')).toBeUndefined()
    })

    test('loose list: the character switches while the dialog is open, duplicate writes to neither character', async () => {
        chara = makeCharacter()
        const other = makeCharacter()
        other.chaId = 'c1'
        other.chats = [{ id: 'other-0', name: 'other chat', message: [], note: '', localLore: [], folderId: null } as unknown as ChatOf]
        DBState.db = { characters: [chara, other], personas: [{ id: 'persona-1' }], selectedPersona: 0 } as unknown as Database
        const props = $state({ chara })
        const host = document.createElement('div')
        document.body.appendChild(host)
        mounted.push({ target: host, app: mount(SideChatList, { target: host, props }) as unknown as Record<string, unknown> })
        flushSync()
        optionsOfLooseChat(host).click()
        await Promise.resolve()
        props.chara = other
        flushSync()

        dialog.answer?.(0)
        await Promise.resolve()

        expect(chara.chats.map((chat) => chat.name)).toEqual(['folder chat', 'loose chat'])
        expect(other.chats.map((chat) => chat.name)).toEqual(['other chat'])
    })

    test('loose list: the clicked chat is deleted while the dialog is open, duplicate writes nothing', async () => {
        chara = makeCharacter()
        DBState.db = { characters: [chara], personas: [{ id: 'persona-1' }], selectedPersona: 0 } as unknown as Database
        const props = $state({ chara })
        const host = document.createElement('div')
        document.body.appendChild(host)
        mounted.push({ target: host, app: mount(SideChatList, { target: host, props }) as unknown as Record<string, unknown> })
        flushSync()
        optionsOfLooseChat(host).click()
        await Promise.resolve()
        chara.chats.splice(1, 1)
        flushSync()

        dialog.answer?.(0)
        await Promise.resolve()

        expect(chara.chats.map((chat) => chat.name)).toEqual(['folder chat'])
    })

    test('folder list: a chat inserted into the folder while the dialog is open, bind persona marks the clicked chat only', async () => {
        const target = mountList()
        optionsOfFolderChat(target).click()
        await Promise.resolve()
        insert('f1')

        dialog.answer?.(1)
        await new Promise((resolve) => setTimeout(resolve, 0))

        expect(chara.chats.filter((chat) => chat.bindedPersona).map((chat) => chat.name)).toEqual(['folder chat'])
    })
})
