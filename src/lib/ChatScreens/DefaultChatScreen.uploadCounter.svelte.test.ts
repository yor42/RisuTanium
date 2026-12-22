// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { DBState, selectedCharID } from 'src/ts/stores.svelte'
import { pendingChatFileUploads } from 'src/ts/process/composerSurface.svelte'
import { shellFlipBlocker } from 'src/ts/chatShell/flipBlocker'
import DefaultChatScreen from './DefaultChatScreen.svelte'
import { postChatFile } from 'src/ts/process/files/multisend'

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

function deferred<T>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((yes) => { resolve = yes })
    return { promise, resolve }
}

function installChat(): void {
    DBState.db = {
        characters: [{
            chaId: 'upload-owner', type: 'character', chatPage: 0, name: 'Upload', image: '',
            chats: [{ id: 'upload-chat', message: [], note: '', localLore: [], scriptstate: {} }],
            firstMessage: 'Hello', alternateGreetings: [], additionalAssets: [], ttsMode: 'none',
            triggerscript: [], customscript: [], globalLore: [], desc: 'Upload',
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

function paste(target: HTMLElement, clipboard: { items: unknown[], types?: string[] }): Event {
    const textarea = target.querySelector<HTMLTextAreaElement>('textarea.text-input-area')!
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: clipboard })
    textarea.dispatchEvent(event)
    return event
}

function fileItem(name: string, type: string) {
    const file = new File([new Uint8Array([1])], name, { type })
    return { kind: 'file', type, getAsFile: () => file }
}

let target: HTMLElement
let instance: ReturnType<typeof mount>

beforeEach(() => {
    installChat()
    vi.mocked(postChatFile).mockReset()
    vi.mocked(postChatFile).mockResolvedValue([])
    target = document.createElement('div')
    document.body.appendChild(target)
    instance = mount(DefaultChatScreen, { target, props: {} })
    flushSync()
})

afterEach(async () => {
    await unmount(instance)
    target.remove()
    vi.unstubAllGlobals()
})

describe('classic chat paste', () => {
    it('blocks while a pasted image uploads and settles when it resolves', async () => {
        const gate = deferred<[]>()
        vi.mocked(postChatFile).mockReturnValueOnce(gate.promise)
        paste(target, { items: [fileItem('image.png', 'image/png')] })
        expect(pendingChatFileUploads()).toBeGreaterThan(0)
        expect(shellFlipBlocker()?.reasonKey).toBe('chatShellFlipRefusedUploading')
        gate.resolve([])
        await tick()
        await tick()
        expect(pendingChatFileUploads()).toBe(0)
        expect(shellFlipBlocker()).toBeNull()
    })

    it('attaches a pasted non-image file the picker supports', async () => {
        const event = paste(target, { items: [fileItem('notes.txt', 'text/plain')], types: ['Files'] })
        await tick()
        expect(event.defaultPrevented).toBe(true)
        expect(vi.mocked(postChatFile)).toHaveBeenCalledTimes(1)
        expect(vi.mocked(postChatFile).mock.calls[0][0]).toMatchObject({ name: 'notes.txt' })
    })

    it('leaves a paste with no files to the textarea', async () => {
        const event = paste(target, { items: [{ kind: 'string', type: 'text/plain' }], types: ['text/plain'] })
        await tick()
        expect(event.defaultPrevented).toBe(false)
        expect(vi.mocked(postChatFile)).not.toHaveBeenCalled()
    })
})
