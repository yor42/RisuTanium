// @vitest-environment happy-dom

/**
 * Back on the classic message editor and translation editor: the press does what the editor's own close does, so an
 * unchanged message just closes and a changed one asks first, and the chat stays; the press after that leaves it. A
 * sidebar that covers the chat closes first. The real `Chat.svelte`, editor controller and Back registry run.
 */

import { flushSync, mount, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

//#region module mocks

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Record<string, unknown> })
    const selId = $state({ selId: 0 })
    return {
        DBState: state,
        selIdState: selId,
        selectedCharID: writable(-1),
        ReloadGUIPointer: writable(0),
        ReloadChatPointer: writable({} as Record<number, number>),
        CurrentTriggerIdStore: writable(null),
        popupStore: { children: null, mouseX: 0, mouseY: 0, openId: 0 },
        HideIconStore: writable(false),
        createSimpleCharacter: vi.fn(() => null),
        bookmarkListOpen: writable(false),
        ScrollToMessageStore: { value: -1 },
        DynamicGUI: writable(false),
        sideBarStore: writable(false),
        alertStore: writable({ type: 'none', msg: '' }),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    aiLawApplies: vi.fn(() => false),
    changeChatTo: vi.fn(),
    foldChatToMessage: vi.fn(),
    getFileSrc: vi.fn(async () => ''),
    createChatCopyName: vi.fn((name: string) => `${name} Branch`),
    downloadFile: vi.fn(),
    fetchNative: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getCurrentCharacter: vi.fn(() => null),
    getCurrentChat: vi.fn(() => null),
    setCurrentChat: vi.fn(),
    getDatabase: vi.fn(() => {
        throw new Error('no live database in tests')
    }),
    setDatabase: vi.fn(),
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/alert'), () => ({
    alertClear: vi.fn(),
    alertConfirm: vi.fn(async () => true),
    alertError: vi.fn(),
    alertNormal: vi.fn(),
    alertWait: vi.fn(),
    alertInput: vi.fn(async () => ''),
    alertRequestData: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/parser/parser.svelte'), () => ({
    ParseMarkdown: vi.fn(async (text: string) => text),
}) as unknown as typeof import('src/ts/parser/parser.svelte'))

vi.mock(import('src/ts/translator/translator'), () => ({
    getLLMCache: vi.fn(async () => null),
    setLLMCache: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/translator/translator'))

vi.mock(import('src/ts/process/scriptings'), () => ({
    runLuaButtonTrigger: vi.fn(async () => null),
}) as unknown as typeof import('src/ts/process/scriptings'))

vi.mock(import('src/ts/process/scripts'), () => ({
    risuChatParser: vi.fn((text: string) => text ?? ''),
}) as unknown as typeof import('src/ts/process/scripts'))

vi.mock(import('src/ts/process/triggers'), () => ({
    runTrigger: vi.fn(async () => null),
}) as unknown as typeof import('src/ts/process/triggers'))

vi.mock(import('src/ts/process/tts'), () => ({
    sayTTS: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/process/tts'))

vi.mock(import('src/ts/gui/colorscheme'), () => ({
    ColorSchemeTypeStore: writable('dark'),
}) as unknown as typeof import('src/ts/gui/colorscheme'))

vi.mock(import('src/ts/model/modellist'), () => ({
    getModelInfo: vi.fn(() => ({ shortName: 'test-model' })),
}) as unknown as typeof import('src/ts/model/modellist'))

vi.mock(import('src/ts/util'), () => ({
    capitalize: vi.fn((s: string) => s),
    getUserIcon: vi.fn(() => ''),
    getUserName: vi.fn(() => 'User'),
    sleep: vi.fn(async () => {}),
    findCharacterbyId: vi.fn(() => null),
}) as unknown as typeof import('src/ts/util'))

vi.mock(import('src/ts/characters'), () => ({
    getCharImage: vi.fn(() => ''),
}) as unknown as typeof import('src/ts/characters'))

vi.mock('./ChatBody.svelte', () => ({
    default: (_target: unknown) => ({ destroy: () => {} }),
}))
vi.mock('./PartialEditController.svelte', () => ({
    default: (_target: unknown) => ({ destroy: () => {} }),
}))

//#endregion

import { DBState, DynamicGUI, selIdState, selectedCharID, sideBarStore } from 'src/ts/stores.svelte'
import Chat from './Chat.svelte'
import { resetChatSurfaceForTests } from './chatSurface.svelte'
import { draftContentOrphanGate } from 'src/ts/draftContentOrphanGate'
import { type MessageIdentity } from 'src/ts/draftContents'
import { chatWindowKey } from 'src/ts/chatWindowPolicy'
import { resetLocalDraftsForTest } from 'src/ts/localDrafts'
import { language } from '../../lang'
import { getLLMCache } from 'src/ts/translator/translator'
import { alertConfirm } from 'src/ts/alert'
import { dispatchLayers, openLayerCount, registerBackHandler, resetBackHandlersForTests } from 'src/ts/backHandlers'
import { registerChatLeaveBack } from 'src/ts/chatLeaveBack'

const MESSAGE_TEXT = 'original text'

function baseDb(overrides: Partial<Record<string, unknown>> = {}) {
    return {
        askRemoval: false,
        instantRemove: false,
        translatorType: 'none',
        translateBeforeHTMLFormatting: false,
        legacyTranslation: false,
        requestInfoInsideChat: false,
        clickToEdit: false,
        zoomsize: 100,
        lineHeight: 1.25,
        enableBlockPartialEdit: false,
        enableDragPartialEdit: false,
        useChatCopy: false,
        translator: '',
        swipe: false,
        showFirstMessagePages: false,
        enableBookmark: true,
        createFolderOnBranch: false,
        iconsize: 100,
        memoryLimitThickness: 2,
        theme: 'default',
        guiHTML: '',
        roundIcons: false,
        ...overrides,
    }
}

function installFixtureChat(dbOverrides: Partial<Record<string, unknown>> = {}) {
    DBState.db = baseDb(dbOverrides) as never
    const chat = {
        id: 'chat-1',
        message: [{ role: 'char', data: MESSAGE_TEXT, chatId: 'chat-id-1' }],
        bookmarks: [] as string[],
        bookmarkNames: {} as Record<string, string>,
    }
    DBState.db.characters = [{ chaId: 'char-1', type: 'character', ttsMode: 'none', chatPage: 0, chats: [chat] }] as never
    selIdState.selId = 0
    const messageIdentity: MessageIdentity = {
        kind: 'msg',
        chatKey: chatWindowKey('char-1', chat),
        chatId: 'chat-id-1',
        index: 0,
    }
    return { messageIdentity }
}

const mountedTargets: HTMLElement[] = []
const mountedInstances: unknown[] = []

function mountChat() {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mountedTargets.push(target)
    const instance = mount(Chat, { target, props: { idx: 0, message: MESSAGE_TEXT, isLastMemory: false } })
    mountedInstances.push(instance)
    flushSync()
    return target
}

function findButtonByText(target: HTMLElement, text: string): HTMLButtonElement {
    const btn = Array.from(target.querySelectorAll('button')).find((b) => b.textContent?.includes(text))
    if (!btn) {
        throw new Error(`no button found containing text: ${text}`)
    }
    return btn
}

function typeIntoEditor(target: HTMLElement, value: string) {
    const area = target.querySelector<HTMLTextAreaElement>('.message-edit-area')!
    area.value = value
    area.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

/** Stands in for the sidebar's own handler: registered before the layers, as the mounted backdrop's is. */
function registerSidebar(): void {
    registerBackHandler(() => {
        if (!get(sideBarStore)) return false
        sideBarStore.set(false)
        return true
    }, () => get(sideBarStore))
}

function coverChat(): void {
    DynamicGUI.set(true)
    sideBarStore.set(true)
    flushSync()
}

afterEach(async () => {
    for (const instance of mountedInstances.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    mountedTargets.splice(0).forEach((t) => t.remove())
    document.body.replaceChildren()
    draftContentOrphanGate.clear()
    resetLocalDraftsForTest()
    resetChatSurfaceForTests()
    resetBackHandlersForTests()
    vi.clearAllMocks()
})

beforeEach(() => {
    window.innerWidth = 1024
    selectedCharID.set(0)
    DynamicGUI.set(false)
    sideBarStore.set(false)
    registerChatLeaveBack()
    registerSidebar()
})

function openEditor(): HTMLElement {
    installFixtureChat()
    const target = mountChat()
    target.querySelector<HTMLButtonElement>('.button-icon-edit')!.click()
    flushSync()
    return target
}

const editor = (target: HTMLElement) => target.querySelector('.message-edit-area')

async function back(): Promise<boolean> {
    const taken = dispatchLayers()
    flushSync()
    await new Promise((resolve) => setTimeout(resolve, 0))
    flushSync()
    return taken
}

describe('Chat.svelte: Back and the message editors', () => {
    test('an unchanged message closes without a question and the next press leaves the chat', async () => {
        const target = openEditor()
        expect(await back()).toBe(true)
        expect(editor(target)).toBeNull()
        expect(alertConfirm).not.toHaveBeenCalled()
        expect(get(selectedCharID)).toBe(0)
        expect(await back()).toBe(true)
        expect(get(selectedCharID)).toBe(-1)
    })

    test('a changed message asks first, and No keeps the editor', async () => {
        vi.mocked(alertConfirm).mockResolvedValueOnce(false)
        const target = openEditor()
        typeIntoEditor(target, 'changed')
        expect(await back()).toBe(true)
        expect(alertConfirm).toHaveBeenCalledTimes(1)
        expect(editor(target)).not.toBeNull()
        expect(get(selectedCharID)).toBe(0)
    })

    test('a changed message is discarded on Yes', async () => {
        const target = openEditor()
        typeIntoEditor(target, 'changed')
        await back()
        expect(alertConfirm).toHaveBeenCalledTimes(1)
        expect(editor(target)).toBeNull()
        expect(get(selectedCharID)).toBe(0)
    })

    test('the translation editor closes and the chat stays', async () => {
        installFixtureChat({ translatorType: 'llm', translator: 'dummy-translator' })
        vi.mocked(getLLMCache).mockResolvedValueOnce('cached translation')
        const target = mountChat()
        target.querySelector<HTMLButtonElement>('.button-icon-translate')!.click()
        flushSync()
        findButtonByText(target, language.editTranslation).click()
        await vi.waitFor(() => {
            flushSync()
            expect(editor(target)).not.toBeNull()
        })
        expect(await back()).toBe(true)
        expect(editor(target)).toBeNull()
        expect(get(selectedCharID)).toBe(0)
    })

    test('closes a sidebar that covers the chat before the editor under it', async () => {
        const target = openEditor()
        coverChat()
        await back()
        expect(get(sideBarStore)).toBe(false)
        expect(editor(target)).not.toBeNull()
        await back()
        expect(editor(target)).toBeNull()
    })

    test('an editor that is closed leaves no registration', async () => {
        openEditor()
        expect(openLayerCount()).toBe(2)
        await back()
        expect(openLayerCount()).toBe(1)
    })
})
