// @vitest-environment jsdom

/**
 * The classic chat screen's onboarding entries: a banner while the onboarding is pending, a side-menu entry and a
 * floating button that follow the active onboarding, whether or not it is done, and none of them while the chat is
 * still a cold-storage pointer. REAL: `DefaultChatScreen.svelte`, the onboarding helpers and the layer store; the mock
 * set comes from `DefaultChatScreen.chatPanel.svelte.test.ts`.
 * Labels: R = regression reproducer (its paired scratch mutant is the evidence for the new entries), G = guard.
 */

import { flushSync, mount, tick, unmount } from 'svelte'
import { writable, get } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'

//#region module mocks

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as Record<string, unknown> })
    const scrollToMessage = $state({ value: -1 })
    const additionalChatMenu = $state([] as unknown[])
    const additionalFloatingActionButtons = $state([] as unknown[])
    const chatPanelStore = $state([] as unknown[])
    const easyPanelStore = $state({ open: false })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        ReloadChatPointer: writable({} as Record<number, number>),
        ReloadGUIPointer: writable(0),
        CurrentTriggerIdStore: writable(null),
        CharEmotion: writable({}),
        PlaygroundStore: writable(0),
        createSimpleCharacter: vi.fn(() => null),
        hypaV3ModalOpen: writable(false),
        ScrollToMessageStore: scrollToMessage,
        additionalChatMenu,
        additionalFloatingActionButtons,
        easyPanelStore,
        chatPanelStore,
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => {
    const chatFoldedState = $state<{ data: null | { targetCharacterId: string, targetChatId: string, targetMessageId: string } }>({ data: null })
    const chatFoldedStateMessageIndex = $state({ index: -1 })
    return {
        aiLawApplies: vi.fn(() => false),
        chatFoldedState,
        chatFoldedStateMessageIndex,
        downloadFile: vi.fn(),
        fetchNative: vi.fn(),
        readImage: vi.fn(),
        // Only the real (unstubbed) `AssetInput.svelte` needs these: it
        // calls `getFileSrc` for every additionalAsset's own preview and
        // `saveAsset` from its own "+" button, which this harness's sticker
        // scenario does not click.
        getFileSrc: vi.fn(async () => ''),
        saveAsset: vi.fn(async () => ''),
        forageStorage: {
            keys: vi.fn(async () => []),
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
        },
    } as unknown as typeof import('src/ts/globalApi.svelte')
})

vi.mock(import('src/ts/parser/parser.svelte'), () => ({
    hasher: vi.fn((s: string) => s),
    risuChatParser: vi.fn((text: string) => text ?? ''),
    assetRegex: /{{asset:[^}]+}}/g,
}) as unknown as typeof import('src/ts/parser/parser.svelte'))

vi.mock(import('src/ts/parser/chatML'), () => ({
    parseChatML: vi.fn(() => []),
}) as unknown as typeof import('src/ts/parser/chatML'))

vi.mock(import('src/ts/alert'), () => ({
    alertError: vi.fn(),
    alertInput: vi.fn(async () => ''),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true),
    alertWait: vi.fn(),
    alertClear: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/tokenizer'), () => ({
    tokenize: vi.fn(async () => 1),
}) as unknown as typeof import('src/ts/tokenizer'))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(),
    readFile: vi.fn(),
    BaseDirectory: { AppData: 0 },
}))

vi.mock(import('src/ts/util'), () => ({
    asBuffer: vi.fn(),
    getPersonaPrompt: vi.fn(() => ''),
    getUserIcon: vi.fn(() => ''),
    getUserName: vi.fn(() => 'User'),
    checkPersonaBinded: vi.fn(() => false),
    selectSingleFile: vi.fn(),
    selectMultipleFile: vi.fn(),
    replacePlaceholders: vi.fn((s: string) => s),
    parseKeyValue: (template: string) => {
        if (!template) return []
        const kv: [string, string][] = []
        for (const line of template.split('\n')) {
            const [key, value] = line.split('=')
            if (key && value) kv.push([key, value])
        }
        return kv
    },
    // No interception needed here: this harness's scenarios never depend on
    // the exact moment `sendMain`'s own post-append sleep(10) lands.
    sleep: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/util'))

const processMultiCommandMock = vi.hoisted(() => vi.fn(async (_cmd: string): Promise<string | false> => false))
vi.mock(import('src/ts/process/command'), () => ({
    processMultiCommand: processMultiCommandMock,
}) as unknown as typeof import('src/ts/process/command'))

vi.mock(import('src/ts/process/files/inlays'), () => ({
    getInlayAsset: vi.fn(async () => ({ type: 'image', data: '' })),
    writeInlayImage: vi.fn(async () => 'inlay-id'),
}) as unknown as typeof import('src/ts/process/files/inlays'))

const postChatFileMock = vi.hoisted(() => vi.fn(async (_query: unknown): Promise<Array<{ type: string, data: string, name?: string }> | null> => []))
vi.mock(import('src/ts/process/files/multisend'), () => ({
    postChatFile: postChatFileMock,
}) as unknown as typeof import('src/ts/process/files/multisend'))

vi.mock(import('src/ts/process/tts'), () => ({
    sayTTS: vi.fn(async () => {}),
    stopTTS: vi.fn(),
}) as unknown as typeof import('src/ts/process/tts'))

vi.mock(import('src/ts/process/lorebook.svelte'), () => ({
    loadLoreBookV3Prompt: vi.fn(async () => ({ actives: [] })),
    snapshotSubject: vi.fn(),
}) as unknown as typeof import('src/ts/process/lorebook.svelte'))

vi.mock(import('src/ts/process/memory/hypamemory'), () => ({
    HypaProcesser: class {
        async addText() {}
        async similaritySearch() { return [] }
    },
}) as unknown as typeof import('src/ts/process/memory/hypamemory'))

vi.mock(import('src/ts/process/request/request'), () => ({
    requestChatData: vi.fn(async () => ({ type: 'fail', result: 'not used' })),
}) as unknown as typeof import('src/ts/process/request/request'))

vi.mock(import('src/ts/process/stableDiff'), () => ({
    generateAIImage: vi.fn(async () => null),
}) as unknown as typeof import('src/ts/process/stableDiff'))

vi.mock(import('src/ts/process/modules'), () => ({
    getModuleLorebooks: vi.fn(() => []),
    getModuleTriggers: vi.fn(() => []),
    getModuleAssets: vi.fn(() => []),
    getModuleRegexScripts: vi.fn(() => []),
}) as unknown as typeof import('src/ts/process/modules'))

// Real (mutable) Sets so a test can register its OWN plugin hook -- the "slow
// input step" fixtures need a genuine `pluginV2.editinput` await they control
// by hand, the same way a real plugin would (same technique as composerActions.svelte.test.ts).
const pluginV2Mock = vi.hoisted(() => ({
    editinput: new Set<(data: string) => Promise<string | null | undefined>>(),
    editoutput: new Set<(data: string) => Promise<string | null | undefined>>(),
    editdisplay: new Set<(data: string) => Promise<string | null | undefined>>(),
    editprocess: new Set<(data: string) => Promise<string | null | undefined>>(),
}))
vi.mock(import('src/ts/plugins/plugins.svelte'), () => ({
    pluginV2: pluginV2Mock,
}) as unknown as typeof import('src/ts/plugins/plugins.svelte'))

vi.mock(import('src/ts/storage/database.svelte'), async () => {
    const stores = await import('src/ts/stores.svelte')
    const DBState = stores.DBState as unknown as { db: { characters: Array<{ chatPage: number, chats: unknown[] }> } & Record<string, unknown> }
    const selectedCharID = stores.selectedCharID
    const getCurrentCharacter = () => {
        DBState.db.characters ??= []
        return DBState.db.characters[get(selectedCharID)]
    }
    const getCurrentChat = () => {
        const char = getCurrentCharacter()
        return char?.chats?.[char.chatPage]
    }
    return {
        presetTemplate: {},
        getDatabase: vi.fn(() => DBState.db),
        setDatabase: vi.fn((d: unknown) => { DBState.db = d as typeof DBState.db }),
        getCurrentCharacter: vi.fn(getCurrentCharacter),
        getCurrentChat: vi.fn(getCurrentChat),
        setCurrentCharacter: vi.fn((char: unknown) => {
            DBState.db.characters ??= []
            DBState.db.characters[get(selectedCharID)] = char as never
        }),
        setCurrentChat: vi.fn((chat: unknown) => {
            const char = getCurrentCharacter()
            char.chats[char.chatPage] = chat
        }),
    } as unknown as typeof import('src/ts/storage/database.svelte')
})

vi.mock(import('src/ts/process/coldstorage.svelte'), async () => {
    const cold = await import('src/ts/process/coldstorageData')
    return {
        coldStorageHeader: cold.coldStorageHeader,
        preLoadChat: vi.fn(async () => 'ok'),
        retryLegacyColdChatLoad: vi.fn(async () => 'ok'),
    } as unknown as typeof import('src/ts/process/coldstorage.svelte')
})

vi.mock(import('src/ts/characters'), () => ({
    getCharImage: vi.fn(() => ''),
}) as unknown as typeof import('src/ts/characters'))

const isExpTranslatorMock = vi.hoisted(() => vi.fn(() => false))
const translateMock = vi.hoisted(() => vi.fn(async (_text: string, _reverse: boolean): Promise<string> => ''))
vi.mock(import('src/ts/translator/translator'), () => ({
    isExpTranslator: isExpTranslatorMock,
    translate: translateMock,
}) as unknown as typeof import('src/ts/translator/translator'))

// Generation is out of scope: this spy mirrors the real module's own
// `doingChat` handling (refuse at once when already set, otherwise set it
// synchronously, await a controllable gate and clear it when it settles), the
// same as composerActions.svelte.test.ts. A per-call queue
// (`sendChatGateQueue`) additionally lets a test gate a specific call --
// needed for auto mode's loop, where every tick calls `sendChat` again once
// the previous one resolves.
const doingChatMock = vi.hoisted(() => {
    let value = false
    const subscribers = new Set<(v: boolean) => void>()
    return {
        subscribe(run: (v: boolean) => void) {
            subscribers.add(run)
            run(value)
            return () => subscribers.delete(run)
        },
        set(v: boolean) {
            value = v
            subscribers.forEach((run) => run(value))
        },
    }
})
const generationGateBox = vi.hoisted(() => ({ current: Promise.resolve() as Promise<void> }))
const sendChatGateQueue = vi.hoisted(() => [] as Array<{ gate: Promise<void> }>)
const sendChatMock = vi.hoisted(() => vi.fn(async (_index: number, arg: { signal?: AbortSignal, continue?: boolean }) => {
    if (get(doingChatMock as never)) {
        return false
    }
    doingChatMock.set(true)
    try {
        const queued = sendChatGateQueue.shift()
        await (queued ? queued.gate : generationGateBox.current)
        return true
    } finally {
        doingChatMock.set(false)
    }
}))
vi.mock(import('src/ts/process/index.svelte'), () => ({
    doingChat: doingChatMock,
    chatProcessStage: writable(0),
    sendChat: sendChatMock,
}) as unknown as typeof import('src/ts/process/index.svelte'))

// Stubs for everything DefaultChatScreen mounts that is not the composer
// itself: the message tree and the home/playground menus. None of this
// harness's scenarios exercise message rendering or the home menu, and each
// of these pulls in a large tree of its own (Realm, character cards,
// avatars) that has nothing to do with the composer. `AssetInput.svelte`
// (the sticker picker) is left real: it is light once `getFileSrc` and
// `saveAsset` are mocked above, and the sticker scenario below drives its
// own `onSelect` callback through it.
vi.mock('./Chats.svelte', () => ({
    default: (_target: unknown) => ({ destroy: () => {} }),
}))
vi.mock('./Chat.svelte', () => ({
    default: (_target: unknown) => ({ destroy: () => {} }),
}))
vi.mock('./Suggestion.svelte', () => ({
    default: (_target: unknown) => ({ destroy: () => {} }),
}))
vi.mock('../UI/MainMenu.svelte', () => ({
    default: (_target: unknown) => ({ destroy: () => {} }),
}))
vi.mock('../Playground/PlaygroundMenu.svelte', () => ({
    default: (_target: unknown) => ({ destroy: () => {} }),
}))


//#endregion

import { DBState, selectedCharID, additionalFloatingActionButtons } from 'src/ts/stores.svelte'
import { preLoadChat } from 'src/ts/process/coldstorage.svelte'
import { coldStorageHeader } from 'src/ts/process/coldstorageData'
import { closeOnboardingModal, onboardingModalStore, onboardingModalTarget } from 'src/ts/onboardingModal.svelte'
import DefaultChatScreen from './DefaultChatScreen.svelte'
import { language } from 'src/lang'

interface Options { done?: boolean, floatingButton?: boolean, first?: string, type?: string, html?: string }

function installDb(options: Options = {}) {
    DBState.db = {
        characters: [{
            chaId: 'cha-1',
            name: 'cha-1',
            type: options.type ?? 'character',
            chatPage: 0,
            chats: [{ id: 'chat-1', message: options.first ? [{ role: 'char', data: options.first }] : [], scriptstate: {}, note: '', localLore: [], onboardingDone: options.done }],
            onboarding: { enabled: true, mode: 'html', title: '', description: '', questions: [], html: options.html ?? '<b>x</b>', floatingButton: options.floatingButton ?? false },
            triggerscript: [],
            customscript: [],
            globalLore: [],
            desc: '',
            firstMessage: 'greeting',
            alternateGreetings: [],
            largePortrait: false,
            removedQuotes: true,
            creatorNotes: '',
            image: '',
            ttsMode: 'none',
            additionalAssets: [],
        }],
        modules: [],
        templateDefaultVariables: '',
        personas: [{ name: 'User', largePortrait: false, icon: '' }],
        selectedPersona: 0,
        presetRegex: [],
        useSayNothing: false,
        playMessage: false,
        useAutoTranslateInput: false,
        translatorType: '',
        translator: '',
        username: 'User',
        newMessageButtonStyle: 'bottom-center',
        fixedChatTextarea: false,
        useChatSticker: false,
        hypaV3: false,
        hypav2: false,
        sideMenuRerollButton: false,
        showMenuChatList: false,
        showMenuHypaMemoryModal: false,
        enableRisuaiProTools: false,
        sendWithEnter: true,
        useAutoSuggestions: false,
        subModel: '',
        supaModelType: 'none',
        autoSuggestClean: false,
        personaPrompt: '',
    } as never
    selectedCharID.set(0)
}

const mounted: Array<{ instance: unknown, target: HTMLElement }> = []

async function show(options: Options = {}): Promise<HTMLElement> {
    installDb(options)
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(DefaultChatScreen, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    await tick()
    flushSync()
    return target
}

async function openMenu(target: HTMLElement) {
    target.querySelector<HTMLButtonElement>(`button[aria-label="${language.menu}"]`)!.click()
    flushSync()
    await tick()
}

const banner = (target: HTMLElement) => target.querySelector<HTMLElement>('[data-part="chat-onboarding-banner"] button')
const menuEntry = () => Array.from(document.querySelectorAll<HTMLElement>('div.cursor-pointer')).find((el) => el.textContent?.trim() === language.charOnboarding)
const float = (target: HTMLElement) => target.querySelector<HTMLElement>('[data-part="chat-onboarding-float"]')

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    additionalFloatingActionButtons.length = 0
    closeOnboardingModal()
    vi.mocked(preLoadChat).mockImplementation(async () => 'ok' as never)
})

describe('classic onboarding banner', () => {
    test('CL1 R: a pending onboarding on a loaded chat shows the banner; a tap opens the layer for that chat', async () => {
        const target = await show()
        expect(banner(target)).not.toBeNull()
        expect(banner(target)!.textContent).toContain(language.charOnboardingAvailable)
        banner(target)!.click()
        flushSync()
        expect(onboardingModalStore.open).toBe(true)
        expect(onboardingModalTarget()?.chaId).toBe('cha-1')
        expect(onboardingModalTarget()?.chat).toBe((DBState.db.characters[0] as unknown as { chats: unknown[] }).chats[0])
    })

    test('CL1 R: a done onboarding shows no banner', async () => {
        expect(banner(await show({ done: true }))).toBeNull()
    })

    test('CL1 G: a group or an onboarding with no content shows no banner', async () => {
        expect(banner(await show({ type: 'group' }))).toBeNull()
        expect(banner(await show({ html: '  ' }))).toBeNull()
    })

    test('CL1 R: a cold-storage pointer shows no banner, menu entry or float, and a loaded chat shows them', async () => {
        vi.mocked(preLoadChat).mockImplementation((() => new Promise(() => {})) as never)
        const target = await show({ first: coldStorageHeader + 'key-1', floatingButton: true })
        expect(banner(target)).toBeNull()
        expect(float(target)).toBeNull()
        await openMenu(target)
        expect(menuEntry()).toBeUndefined()
        ;(DBState.db.characters[0] as unknown as { chats: Array<{ message: unknown[] }> }).chats[0].message = [{ role: 'char', data: 'loaded' }]
        flushSync()
        await tick()
        expect(banner(target)).not.toBeNull()
        expect(float(target)).not.toBeNull()
        expect(menuEntry()).toBeDefined()
    })
})

describe('classic onboarding menu entry', () => {
    test('CL1 R: the side menu lists the entry for an active onboarding, done or not, and a tap opens the layer and closes the menu', async () => {
        const target = await show({ done: true })
        await openMenu(target)
        expect(menuEntry()).toBeDefined()
        menuEntry()!.click()
        flushSync()
        await tick()
        expect(onboardingModalStore.open).toBe(true)
        expect(menuEntry()).toBeUndefined()
    })

    test('CL1 G: no entry for an onboarding with no content', async () => {
        const target = await show({ html: '' })
        await openMenu(target)
        expect(menuEntry()).toBeUndefined()
    })
})

describe('classic onboarding floating button', () => {
    test('CL1 R: the float alone makes the column, with no plugin buttons, and a tap opens the layer', async () => {
        const target = await show({ floatingButton: true })
        expect(float(target)).not.toBeNull()
        float(target)!.querySelector<HTMLButtonElement>('button')!.click()
        flushSync()
        expect(onboardingModalStore.open).toBe(true)
    })

    test('CL1 R: the float stays when the onboarding is done', async () => {
        expect(float(await show({ floatingButton: true, done: true }))).not.toBeNull()
    })

    test('CL1 G: no float without the setting; the plugin column is unchanged', async () => {
        expect(float(await show({ floatingButton: false }))).toBeNull()
        additionalFloatingActionButtons.push({ id: 'p', name: 'Plugin', icon: '', iconType: 'none', callback: vi.fn() } as never)
        const target = await show({ floatingButton: false })
        expect(target.querySelector('[aria-label="Plugin"]')).not.toBeNull()
        expect(float(target)).toBeNull()
    })
})
