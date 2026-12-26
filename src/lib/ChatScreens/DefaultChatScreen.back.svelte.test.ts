// @vitest-environment jsdom
/**
 * Back on the classic composer: the menu and the sticker row close on a press and the chat stays; the press after that
 * leaves it. Both lie under the sidebar, so a sidebar that covers the chat closes first. The real screen, stores and
 * Back registry run.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { DBState, DynamicGUI, selectedCharID, sideBarStore } from 'src/ts/stores.svelte'
import { dispatchLayers, openLayerCount, registerBackHandler, resetBackHandlersForTests } from 'src/ts/backHandlers'
import { installPanelGesture } from 'src/lib/SideBars/panelGestureBinding'
import { registerChatLeaveBack } from 'src/ts/chatLeaveBack'
import { language } from 'src/lang'
import DefaultChatScreen from './DefaultChatScreen.svelte'

vi.mock('src/ts/process/files/multisend', async (importOriginal) => ({
    ...await importOriginal<typeof import('src/ts/process/files/multisend')>(),
    postChatFile: vi.fn(async () => []),
}))
vi.mock('src/ts/process/index.svelte', () => ({
    doingChat: writable(false), chatProcessStage: writable(0), sendChat: vi.fn(async () => true),
}))
vi.mock('src/ts/process/composerActions.svelte', () => ({
    isComposerBusy: () => false,
    isComposerBusyIn: () => false,
    stopComposerWorkIn: () => {},
    isComposerLocked: () => false, isComposerLockedIn: () => false,
    isAutoModeActive: () => false,
}))
vi.mock('src/ts/process/coldstorage.svelte', async (importOriginal) => ({
    ...await importOriginal<typeof import('src/ts/process/coldstorage.svelte')>(),
    preLoadChat: vi.fn(async () => 'ok'),
}))
vi.mock('src/ts/globalApi.svelte', () => {
    const chatFoldedState = $state({ data: null })
    const chatFoldedStateMessageIndex = $state({ index: -1 })
    return {
    aiLawApplies: () => false,
    chatFoldedState,
    chatFoldedStateMessageIndex,
    downloadFile: vi.fn(),
    getFileSrc: vi.fn(async () => ''),
    saveAsset: vi.fn(async () => ''),
    readImage: vi.fn(),
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
    }
})
vi.mock('src/ts/characters', () => ({ getCharImage: () => '' }))
vi.mock('src/ts/parser/parser.svelte', () => ({
    hasher: vi.fn((s: string) => s),
    risuChatParser: vi.fn((text: string) => text ?? ''),
    assetRegex: /{{asset:[^}]+}}/g,
}))
vi.mock('src/ts/parser/chatML', () => ({ parseChatML: vi.fn(() => []) }))
vi.mock('./Chats.svelte', () => ({ default: () => ({ destroy: () => {} }) }))
vi.mock('./Chat.svelte', () => ({ default: () => ({ destroy: () => {} }) }))
vi.mock('./Suggestion.svelte', () => ({ default: () => ({ destroy: () => {} }) }))
vi.mock('../UI/MainMenu.svelte', () => ({ default: () => ({ destroy: () => {} }) }))
vi.mock('./CreatorQuote.svelte', () => ({ default: () => ({ destroy: () => {} }) }))

function installChat(): void {
    DBState.db = {
        characters: [{
            chaId: 'back-owner', type: 'character', chatPage: 0, name: 'Upload', image: '',
            chats: [{ id: 'upload-chat', message: [], note: '', localLore: [], scriptstate: {} }],
            firstMessage: 'Hello', alternateGreetings: [], additionalAssets: [], ttsMode: 'none',
            triggerscript: [], customscript: [], globalLore: [], desc: 'Upload',
            largePortrait: false, removedQuotes: true, creatorNotes: '',
        }],
        theme: '', modules: [], templateDefaultVariables: '', presetRegex: [],
        personas: [{ name: 'User', icon: '', largePortrait: false }],
        selectedPersona: 0, username: 'User', useAutoSuggestions: false, useChatSticker: true,
        fixedChatTextarea: false, useAutoTranslateInput: false, newMessageButtonStyle: 'bottom-center',
        showMenuChatList: false, showMenuHypaMemoryModal: false, enableRisuaiProTools: false,
        useSayNothing: false, playMessage: false, translatorType: '', translator: '',
        hypaV3: false, hypav2: false, sideMenuRerollButton: false, sendWithEnter: true,
        subModel: '', supaModelType: 'none', autoSuggestClean: false, personaPrompt: '',
    } as never
    selectedCharID.set(0)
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

let target: HTMLElement
let instance: ReturnType<typeof mount>

const button = (name: string) => target.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!
const menuShown = () => target.querySelector('[data-classic-menu]') !== null
const stickersShown = () => button(language.chatShellStickers).getAttribute('aria-pressed') === 'true'

function tap(name: string): void {
    button(name).click()
    flushSync()
}

function back(): boolean {
    const taken = dispatchLayers()
    flushSync()
    return taken
}

beforeEach(() => {
    installChat()
    DynamicGUI.set(false)
    sideBarStore.set(false)
    registerChatLeaveBack()
    registerSidebar()
    target = document.createElement('div')
    document.body.appendChild(target)
    instance = mount(DefaultChatScreen, { target, props: {} })
    flushSync()
})

afterEach(async () => {
    await unmount(instance)
    target.remove()
    resetBackHandlersForTests()
})

describe('classic composer layers and Back', () => {
    it.each([
        ['composer menu', () => language.menu, menuShown],
        ['sticker row', () => language.chatShellStickers, stickersShown],
    ])('closes the %s and keeps the chat, and the next press leaves it', (_name, name, shown) => {
        tap(name())
        expect(shown()).toBe(true)
        expect(back()).toBe(true)
        expect(shown()).toBe(false)
        expect(get(selectedCharID)).toBe(0)
        expect(back()).toBe(true)
        expect(get(selectedCharID)).toBe(-1)
    })

    it('closes the layer opened last first', () => {
        tap(language.chatShellStickers)
        tap(language.menu)
        back()
        expect(menuShown()).toBe(false)
        expect(stickersShown()).toBe(true)
        back()
        expect(stickersShown()).toBe(false)
        expect(get(selectedCharID)).toBe(0)
    })

    it.each([
        ['composer menu', () => language.menu, menuShown],
        ['sticker row', () => language.chatShellStickers, stickersShown],
    ])('closes a sidebar that covers the chat before the %s under it', (_name, name, shown) => {
        tap(name())
        coverChat()
        back()
        expect(get(sideBarStore)).toBe(false)
        expect(shown()).toBe(true)
        back()
        expect(shown()).toBe(false)
        expect(get(selectedCharID)).toBe(0)
    })

    it('keeps closing the layer under a docked sidebar', () => {
        tap(language.menu)
        DynamicGUI.set(false)
        sideBarStore.set(true)
        flushSync()
        // The sidebar stand-in would take the press; a docked sidebar registers no handler at all.
        resetBackHandlersForTests()
        registerChatLeaveBack()
        tap(language.menu)
        tap(language.menu)
        const taken = dispatchLayers()
        flushSync()
        expect(taken).toBe(true)
        expect(menuShown()).toBe(false)
        expect(get(sideBarStore)).toBe(true)
    })
})

describe('the sidebar handler in the layer count', () => {
    it('counts only while the sidebar is open', () => {
        // Without the stand-in, which counts for the same store.
        resetBackHandlersForTests()
        const before = openLayerCount()
        const uninstall = installPanelGesture()
        expect(openLayerCount()).toBe(before)
        sideBarStore.set(true)
        flushSync()
        expect(openLayerCount()).toBe(before + 1)
        uninstall()
    })
})
