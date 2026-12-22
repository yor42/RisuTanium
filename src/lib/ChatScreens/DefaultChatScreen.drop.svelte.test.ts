// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { DBState, selectedCharID } from 'src/ts/stores.svelte'
import * as composerDrafts from 'src/ts/process/composerDrafts.svelte'
import DefaultChatScreen from './DefaultChatScreen.svelte'
import { postChatFile } from 'src/ts/process/files/multisend'

const lock = vi.hoisted(() => ({ locked: false }))
const toasts = vi.hoisted(() => [] as Array<{ kind?: string, text: string }>)

vi.mock('src/ts/toast/toastHost.svelte', () => ({ postToast: (init: { kind?: string, text: string }) => { toasts.push(init) } }))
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
    isComposerLocked: () => lock.locked, isComposerLockedIn: () => lock.locked,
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

const FIRST_CHAT = { chaId: 'drop-owner', chatId: 'drop-chat' }
const SECOND_CHAT = { chaId: 'drop-owner', chatId: 'drop-chat-2' }

function deferred<T>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((yes) => { resolve = yes })
    return { promise, resolve }
}

function installChat(): void {
    DBState.db = {
        characters: [{
            chaId: 'drop-owner', type: 'character', chatPage: 0, name: 'Drop', image: '',
            chats: [
                { id: 'drop-chat', message: [], note: '', localLore: [], scriptstate: {} },
                { id: 'drop-chat-2', message: [], note: '', localLore: [], scriptstate: {} },
            ],
            firstMessage: 'Hello', alternateGreetings: [], additionalAssets: [], ttsMode: 'none',
            triggerscript: [], customscript: [], globalLore: [], desc: 'Drop',
            largePortrait: false, removedQuotes: true, creatorNotes: '',
        }],
        theme: '', modules: [], templateDefaultVariables: '', presetRegex: [],
        personas: [{ name: 'User', icon: '', largePortrait: false }],
        selectedPersona: 0, username: 'User', useAutoSuggestions: false, useChatSticker: false,
        fixedChatTextarea: false, useAutoTranslateInput: false, newMessageButtonStyle: 'bottom-center',
        showMenuChatList: false, showMenuHypaMemoryModal: false, enableRisuaiProTools: false,
        useSayNothing: false, playMessage: false, translatorType: '', translator: '',
        hypaV3: false, hypav2: false, sideMenuRerollButton: false, sendWithEnter: true,
        subModel: '', supaModelType: 'none', autoSuggestClean: false, personaPrompt: '',
    } as never
    selectedCharID.set(0)
}

function dropEvent(type: 'dragover' | 'drop', files: File[], types: string[] = ['Files']) {
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', { value: { types, files, dropEffect: 'none' } })
    return event
}
const effectOf = (event: Event) => (event as unknown as { dataTransfer: { dropEffect: string } }).dataTransfer.dropEffect
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

let target: HTMLElement
let instance: ReturnType<typeof mount>
let reached: Mock<(event: Event) => void>

function row(): HTMLElement {
    return target.querySelector<HTMLElement>('[data-classic-composer]')!
}

beforeEach(() => {
    installChat()
    lock.locked = false
    toasts.length = 0
    vi.mocked(postChatFile).mockReset()
    vi.mocked(postChatFile).mockResolvedValue([{ type: 'asset', data: 'asset-id' }] as never)
    reached = vi.fn<(event: Event) => void>()
    document.addEventListener('drop', reached)
    document.addEventListener('dragover', reached)
    target = document.createElement('div')
    document.body.appendChild(target)
    instance = mount(DefaultChatScreen, { target, props: {} })
    flushSync()
})

afterEach(async () => {
    document.removeEventListener('drop', reached)
    document.removeEventListener('dragover', reached)
    await unmount(instance)
    target.remove()
})

describe('files dropped on the classic composer row', () => {
    // REPRO: the classic screen has no drop handler, so the window import handler sees the drop.
    it('T4a attaches the supported files, names the unsupported one, and keeps the window out', async () => {
        const over = dropEvent('dragover', [])
        row().dispatchEvent(over)
        expect(over.defaultPrevented).toBe(true)
        expect(effectOf(over)).toBe('copy')
        const drop = dropEvent('drop', [new File(['a'], 'a.PNG'), new File(['b'], 'b.txt'), new File(['c'], 'c.pdf')])
        row().dispatchEvent(drop)
        await settled()
        expect(reached).not.toHaveBeenCalled()
        expect(drop.defaultPrevented).toBe(true)
        expect(vi.mocked(postChatFile).mock.calls.map((call) => (call[0] as { name: string }).name)).toEqual(['a.PNG', 'b.txt'])
        expect(composerDrafts.peek(FIRST_CHAT).fileInput).toEqual(['asset-id', 'asset-id'])
        expect(toasts).toHaveLength(1)
        expect(toasts[0].text).toContain('c.pdf')
    })

    // REPRO: a locked composer must still swallow the drop so the window never imports it.
    it('T4b a locked composer attaches nothing but swallows the drop', async () => {
        await unmount(instance)
        lock.locked = true
        instance = mount(DefaultChatScreen, { target, props: {} })
        flushSync()
        const over = dropEvent('dragover', [])
        row().dispatchEvent(over)
        expect(effectOf(over)).toBe('none')
        const drop = dropEvent('drop', [new File(['a'], 'a.png')])
        row().dispatchEvent(drop)
        await settled()
        expect(reached).not.toHaveBeenCalled()
        expect(drop.defaultPrevented).toBe(true)
        expect(postChatFile).not.toHaveBeenCalled()
        expect(toasts).toHaveLength(0)
    })

    // REPRO at the classic call site: the chat is read when the drop lands, not when the upload settles.
    it('T4c files land in the chat the drop began in after the selection moves', async () => {
        const gate = deferred<unknown>()
        vi.mocked(postChatFile).mockReturnValueOnce(gate.promise as never)
        row().dispatchEvent(dropEvent('drop', [new File(['a'], 'a.png')]))
        DBState.db.characters[0].chatPage = 1
        flushSync()
        gate.resolve([{ type: 'asset', data: 'late-asset' }])
        await settled()
        expect(composerDrafts.peek(FIRST_CHAT).fileInput).toContain('late-asset')
        expect(composerDrafts.peek(SECOND_CHAT).fileInput).not.toContain('late-asset')
    })

    // GUARD: passes before and after; in-app and text drags are not a file attach.
    it('T4d leaves an in-app drag and a text drag to the window', async () => {
        const internal = dropEvent('drop', [new File(['a'], 'a.png')], ['Files', 'application/x-risu-app-internal-drag'])
        const text = dropEvent('drop', [], ['text/plain'])
        row().dispatchEvent(internal)
        row().dispatchEvent(text)
        await settled()
        expect(internal.defaultPrevented).toBe(false)
        expect(text.defaultPrevented).toBe(false)
        expect(reached).toHaveBeenCalledTimes(2)
        expect(postChatFile).not.toHaveBeenCalled()
    })
})
