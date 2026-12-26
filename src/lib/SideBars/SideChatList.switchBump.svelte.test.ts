// @vitest-environment happy-dom

/**
 * `changeChatTo` already reloads the GUI pointer itself, so a chat click of `SideChatList.svelte` (New Chat, a folder
 * chat, a main-list chat) calls it and bumps nothing of its own. The folder toggle and the folder delete are not chat
 * switches and keep their bump; a chat copy stays bump-free.
 *
 * The options button of a chat row and its menu are covered here too, for both lists.
 *
 * Mounts the REAL `SideChatList.svelte` and the REAL `src/ts/characters.ts`; the pointer is a plain `writable`, so the
 * bump count is its value. Mocks follow `SideChatList.newChat.svelte.test.ts`.
 *
 * Labels: R = regression reproducer (the base bumps once more after the click), G = compatibility guard.
 */
import { flushSync, mount, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, character } from 'src/ts/storage/database.svelte'

//#region module mocks

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(),
    readFile: vi.fn(),
    BaseDirectory: { AppData: 0 },
}))

const FakeSortable = vi.hoisted(() => {
    class FakeSortableInstance {
        destroy() {}
    }
    class Sortable {
        static create() {
            return new FakeSortableInstance()
        }
        destroy() {}
    }
    return Sortable
})

vi.mock('sortablejs/modular/sortable.core.esm.js', () => ({
    default: FakeSortable,
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        ReloadGUIPointer: writable(0),
        bookmarkListOpen: writable(false),
        CharEmotion: writable({}),
        MobileGUIStack: writable([]),
        OpenRealmStore: writable(null),
    } as unknown as typeof import('src/ts/stores.svelte')
})

const changeChatToSpy = vi.hoisted(() => vi.fn())
const openPlainChatSpy = vi.hoisted(() => vi.fn())
const chatOptionChoice = vi.hoisted(() => ({ value: -1 }))

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    AppendableBuffer: class {},
    changeChatTo: changeChatToSpy,
    checkCharOrder: vi.fn(),
    downloadFile: vi.fn(),
    getFileSrc: vi.fn(),
    requiresFullEncoderReload: { state: false },
    createChatCopyName: vi.fn((name: string) => `${name} Copy`),
    reorderChatsKeepingCurrent: vi.fn(),
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/plainChat'), () => ({
    openPlainChat: openPlainChatSpy,
}) as unknown as typeof import('src/ts/plainChat'))

vi.mock(import('src/ts/alert'), () => ({
    alertAddCharacter: vi.fn(),
    alertChatOptions: vi.fn(async () => chatOptionChoice.value),
    alertConfirm: vi.fn(async () => true),
    alertError: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
    alertStore: writable({ type: 'none', msg: '' }),
    alertWait: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => (globalThis as unknown as { __testDBState: Database }).__testDBState),
    setDatabase: vi.fn(),
    presetTemplate: { name: 'test-preset' },
    saveImage: vi.fn(),
    defaultSdDataFunc: vi.fn(() => ({})),
    getCharacterByIndex: vi.fn(),
    setCharacterByIndex: vi.fn(),
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/util'), () => ({
    checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
    findCharacterbyId: vi.fn(() => undefined),
    findCharacterIndexbyId: vi.fn(() => -1),
    getUserName: vi.fn(() => 'User'),
    selectMultipleFile: vi.fn(),
    selectSingleFile: vi.fn(),
    sleep: vi.fn(async () => {}),
    sortableOptions: { delay: 300, delayOnTouchOnly: true, filter: '.no-sort', onMove: () => true },
}) as unknown as typeof import('src/ts/util'))

vi.mock(import('src/ts/media'), () => ({
    getImageType: vi.fn(),
}) as unknown as typeof import('src/ts/media'))

vi.mock(import('src/ts/process/inlayScreen'), () => ({
    updateInlayScreen: vi.fn(),
}) as unknown as typeof import('src/ts/process/inlayScreen'))

vi.mock(import('src/ts/parser/parser.svelte'), () => ({
    parseMarkdownSafe: vi.fn(),
    hasher: vi.fn((s: string) => s),
}) as unknown as typeof import('src/ts/parser/parser.svelte'))

vi.mock(import('src/ts/translator/translator'), () => ({
    translateHTML: vi.fn(),
}) as unknown as typeof import('src/ts/translator/translator'))

vi.mock(import('src/ts/process/index.svelte'), () => ({
    doingChat: writable(false),
}) as unknown as typeof import('src/ts/process/index.svelte'))

vi.mock(import('src/ts/characterCards'), () => ({
    importCharacter: vi.fn(),
}) as unknown as typeof import('src/ts/characterCards'))

vi.mock(import('src/ts/pngChunk'), () => ({
    PngChunk: class {},
}) as unknown as typeof import('src/ts/pngChunk'))

vi.mock(import('src/ts/process/coldstorage.svelte'), () => ({
    getColdStorageItem: vi.fn(),
}) as unknown as typeof import('src/ts/process/coldstorage.svelte'))

vi.mock(import('src/ts/media/avatarThumb'), () => ({
    getAvatarThumbSrc: vi.fn(),
    isThumbEligible: vi.fn(() => false),
}) as unknown as typeof import('src/ts/media/avatarThumb'))

vi.mock(import('src/ts/storage/characterSaveMarks'), () => ({
    markCharacterForSave: vi.fn(),
}) as unknown as typeof import('src/ts/storage/characterSaveMarks'))

// Stubbed out entirely: it renders unconditionally but pulls in an unrelated dependency tree (module toggles, chat variables).
vi.mock('./Toggles.svelte', () => ({
    default: (_target: unknown) => ({ destroy: () => {} }),
}))

//#endregion

import { DBState, selectedCharID, ReloadGUIPointer } from 'src/ts/stores.svelte'
import { alertChatOptions } from 'src/ts/alert'
import { language } from 'src/lang'
import SideChatList from './SideChatList.svelte'

//#region fixtures

// One folder `f1` holding chat `c1`, and one loose chat `c2`.
function makeCharacter(): character {
    return {
        type: 'character',
        chaId: 'char-1',
        name: 'Ari',
        firstMessage: '',
        alternateGreetings: [],
        chatPage: 0,
        chatFolders: [{ id: 'f1', name: 'Folder', folded: false, color: '' }],
        chats: [
            { id: 'c1', name: 'Chat One', message: [], note: '', localLore: [], folderId: 'f1' },
            { id: 'c2', name: 'Chat Two', message: [], note: '', localLore: [], folderId: null },
        ],
    } as unknown as character
}

const mountedTargets: HTMLElement[] = []
const mountedInstances: unknown[] = []

function mountList(): { target: HTMLElement, chara: character } {
    const chara = makeCharacter()
    DBState.db.characters = [chara] as never
    selectedCharID.set(0)
    const target = document.createElement('div')
    document.body.appendChild(target)
    mountedTargets.push(target)
    mountedInstances.push(mount(SideChatList, { target, props: { chara } }))
    flushSync()
    return { target, chara }
}

const mainButton = (target: HTMLElement, idx: number) =>
    [...target.querySelectorAll<HTMLButtonElement>(`button[data-risu-chat-idx="${idx}"]`)].find((b) => !b.closest('[data-risu-chat-folder-idx]'))!
const folderChatButton = (target: HTMLElement) => target.querySelector<HTMLButtonElement>('[data-risu-chat-folder-idx] button[data-risu-chat-idx="0"]')!
const folderHeader = (target: HTMLElement) => target.querySelector<HTMLButtonElement>('[data-risu-chat-folder-idx] > button')!

async function flushAsync() {
    for (let i = 0; i < 4; i++) await Promise.resolve()
    flushSync()
}

//#endregion

beforeEach(() => {
    ReloadGUIPointer.set(0)
    chatOptionChoice.value = -1
})

afterEach(async () => {
    const instances = mountedInstances.splice(0)
    for (const instance of instances) {
        await unmount(instance as never).catch(() => {})
    }
    mountedTargets.splice(0).forEach((t) => t.remove())
    document.body.replaceChildren()
    changeChatToSpy.mockClear()
    openPlainChatSpy.mockClear()
})

describe('a chat click calls changeChatTo and bumps nothing itself', () => {
    // R3a: regression reproducer. Base: the pointer is 1 after New Chat.
    test('New Chat', () => {
        const { target } = mountList()
        target.querySelector<HTMLButtonElement>('button')!.click()
        flushSync()

        expect(changeChatToSpy).toHaveBeenCalledTimes(1)
        expect(changeChatToSpy).toHaveBeenCalledWith(0)
        expect(get(ReloadGUIPointer)).toBe(0)
    })

    // R3b: regression reproducer. Base: the pointer is 1 after a folder chat click.
    test('a folder chat', () => {
        const { target } = mountList()
        folderChatButton(target).click()
        flushSync()

        expect(changeChatToSpy).toHaveBeenCalledTimes(1)
        expect(changeChatToSpy).toHaveBeenCalledWith(0)
        expect(get(ReloadGUIPointer)).toBe(0)
    })

    // R3c: regression reproducer. Base: the pointer is 1 after a main-list click.
    test('a main-list chat', () => {
        const { target } = mountList()
        mainButton(target, 1).click()
        flushSync()

        expect(changeChatToSpy).toHaveBeenCalledTimes(1)
        expect(changeChatToSpy).toHaveBeenCalledWith(1)
        expect(get(ReloadGUIPointer)).toBe(0)
    })
})

describe('the bumps that are not chat switches stay', () => {
    // G12: compatibility guard (passes before and after).
    test('the folder toggle bumps once', () => {
        const { target, chara } = mountList()
        folderHeader(target).click()
        flushSync()

        expect(chara.chatFolders[0].folded).toBe(true)
        expect(get(ReloadGUIPointer)).toBe(1)
        expect(changeChatToSpy).not.toHaveBeenCalled()
    })

    // G12: compatibility guard (passes before and after).
    test('the folder delete bumps once', async () => {
        const { target, chara } = mountList()
        target.querySelector<HTMLElement>(`[data-risu-chat-folder-idx] [aria-label="${language.chatShellDeleteFolder}"]`)!.click()
        await flushAsync()

        expect(chara.chatFolders).toHaveLength(0)
        expect(get(ReloadGUIPointer)).toBe(1)
    })

    // The options click stays on the button, so the only switch is the one to the copy.
    test('a chat copy bumps nothing', async () => {
        chatOptionChoice.value = 0
        const { target, chara } = mountList()
        mainButton(target, 1).querySelector<HTMLElement>(`[aria-label="${language.chatOptions}"]`)!.click()
        await flushAsync()

        expect(chara.chats).toHaveLength(3)
        expect(changeChatToSpy.mock.calls).toEqual([[0]])
        expect(get(ReloadGUIPointer)).toBe(0)
    })
})

const optionsButton = (row: HTMLElement) => row.querySelector<HTMLElement>(`[aria-label="${language.chatOptions}"]`)!

const LISTS: Array<[string, (target: HTMLElement) => HTMLElement, string]> = [
    ['folder list', (target) => folderChatButton(target), 'c1'],
    ['loose list', (target) => mainButton(target, 1), 'c2'],
]

const ACTIVATIONS: Array<[string, (el: HTMLElement) => void]> = [
    ['mouse', (el) => el.click()],
    ['Enter', (el) => { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) }],
    ['Space', (el) => { el.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })) }],
]

describe.each(LISTS)('the options button of a chat in the %s', (_list, rowOf, chatId) => {
    test.each(ACTIVATIONS)('opens the menu and no chat (%s)', async (_how, activate) => {
        const { target } = mountList()

        activate(optionsButton(rowOf(target)))
        await flushAsync()

        expect(vi.mocked(alertChatOptions)).toHaveBeenCalled()
        expect(changeChatToSpy).not.toHaveBeenCalled()
    })

    test('"Open as plain text" opens the view for that chat', async () => {
        chatOptionChoice.value = 2
        const { target } = mountList()

        optionsButton(rowOf(target)).click()
        await flushAsync()

        expect(openPlainChatSpy.mock.calls).toEqual([['char-1', chatId]])
        expect(changeChatToSpy).not.toHaveBeenCalled()
    })

    test('Bind persona lands on the clicked chat', async () => {
        chatOptionChoice.value = 1
        DBState.db.personas = [{ id: 'p1', name: 'P' }] as never
        DBState.db.selectedPersona = 0
        const { target, chara } = mountList()

        optionsButton(rowOf(target)).click()
        await flushAsync()

        expect(chara.chats.map((c) => c.bindedPersona ?? '')).toEqual(chara.chats.map((c) => c.id === chatId ? 'p1' : ''))
        expect(changeChatToSpy).not.toHaveBeenCalled()
    })
})
