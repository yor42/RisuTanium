// @vitest-environment happy-dom

/**
 * What the last-character memory holds while the classic screen opens a chat: the real `Chats.svelte`, the real
 * first-message `Chat.svelte` beside it (as `DefaultChatScreen` mounts it), the real `ChatBody.svelte`, the real
 * chat surface and the production recorder of `startLastCharacterRestore`, armed once for the file. The launch is
 * passed as claimed, so only the selections here are under test. `ParseMarkdown` and `translateHTML` are held
 * doubles the test answers.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable, get } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import Chats from './Chats.svelte'
import Chat from './Chat.svelte'
import { DBState, selIdState, selectedCharID, settingsOpen } from 'src/ts/stores.svelte'
import { clearChatBodyRenderCache } from './chatBodyRenderCache'
import { chatSurface, installChatSurface, resetChatSurfaceForTests } from './chatSurface.svelte'
import { studioOpen } from 'src/ts/studio/studioOpen'
import { moduleRunVersion } from 'src/ts/process/moduleEnsure'
import { startLastCharacterRestore } from 'src/ts/lastCharacterRestore'
import { LAST_CHARACTER_KEY } from 'src/ts/lastCharacterMemory'
import type { Database, character } from 'src/ts/storage/database.svelte'

//#region module mocks

interface Held {
    text: string
    resolve: (value: string) => void
}

const h = vi.hoisted(() => ({
    /** The display parses that are held, oldest first. */
    parses: [] as Held[],
    hold: ((_text: string, _chaId: string) => false) as (text: string, chaId: string) => boolean,
    /** A translation of text containing this is held. */
    holdTranslation: '',
    translations: [] as ((value: string) => void)[],
    /** True while the selected modules load. */
    modulesPending: false,
    /** True while the asset repair pass of a body fails. */
    assetsFail: false,
    calls: 0,
}))

vi.mock(import('src/ts/parser/parser.svelte'), () => ({
    hasher: vi.fn((s: string) => s),
    risuChatParser: vi.fn((text: string) => { h.calls++; return text ?? '' }),
    assetRegex: /{{asset:[^}]+}}/g,
    ParseMarkdown: vi.fn(async (...args: unknown[]) => {
        h.calls++
        const text = args[0] as string
        const chaId = (args[1] as { chaId?: string } | null)?.chaId ?? ''
        if (h.hold(text, chaId)) {
            return new Promise<string>((resolve) => { h.parses.push({ text, resolve }) })
        }
        return text
    }),
    addMetadataToElement: vi.fn((html: string) => html),
    postTranslationParse: vi.fn((html: string) => html),
    trimMarkdown: vi.fn((html: string) => html),
    getDistance: vi.fn(() => 0),
}) as unknown as typeof import('src/ts/parser/parser.svelte'))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as Database })
    const selId = $state({ selId: 0 })
    return {
        DBState: state,
        selIdState: selId,
        selectedCharID: writable(-1),
        settingsOpen: writable(false),
        MobileGUI: writable(false),
        ReloadGUIPointer: writable(0),
        ReloadChatPointer: writable({} as Record<number, number>),
        CurrentTriggerIdStore: writable(null),
        popupStore: { children: null, mouseX: 0, mouseY: 0, openId: 0 },
        HideIconStore: writable(false),
        createSimpleCharacter: vi.fn((c: { chaId: string, type: string }) => c.type !== 'group' ? ({ type: 'simple', chaId: c.chaId }) : null),
        bookmarkListOpen: writable(false),
        ScrollToMessageStore: { value: -1 },
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), async () => {
    const stores = await import('src/ts/stores.svelte')
    return {
        aiLawApplies: vi.fn(() => false),
        changeChatTo: vi.fn((v: number | string) => {
            const char = (stores.DBState as unknown as { db: Database }).db.characters[
                (stores.selIdState as unknown as { selId: number }).selId
            ]
            if (typeof v === 'number' && char) {
                char.chatPage = v
            }
        }),
        foldChatToMessage: vi.fn(),
        chatFoldedStateMessageIndex: { index: -1 },
        getFileSrc: vi.fn(async () => ''),
        createChatCopyName: vi.fn((name: string) => `${name} Branch`),
        downloadFile: vi.fn(),
        fetchNative: vi.fn(),
        readImage: vi.fn(),
        forageStorage: {
            keys: vi.fn(async () => []),
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
        },
    } as unknown as typeof import('src/ts/globalApi.svelte')
})

vi.mock(import('src/ts/storage/database.svelte'), async () => {
    const stores = await import('src/ts/stores.svelte')
    const DBState = stores.DBState as unknown as { db: Database }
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
        setDatabase: vi.fn((d: Database) => { DBState.db = d }),
        getCurrentCharacter: vi.fn(getCurrentCharacter),
        getCurrentChat: vi.fn(getCurrentChat),
        setCurrentCharacter: vi.fn(),
        setCurrentChat: vi.fn(),
    } as unknown as typeof import('src/ts/storage/database.svelte')
})

vi.mock(import('src/ts/alert'), () => ({
    alertClear: vi.fn(),
    alertConfirm: vi.fn(async () => true),
    alertNormal: vi.fn(),
    alertWait: vi.fn(),
    alertInput: vi.fn(async () => ''),
    alertRequestData: vi.fn(),
    alertError: vi.fn(),
    alertSelect: vi.fn(async () => ''),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/translator/translator'), () => ({
    getLLMCache: vi.fn(async () => null),
    setLLMCache: vi.fn(async () => {}),
    waitForTranslatorModules: vi.fn(async () => {}),
    translateHTML: vi.fn(async (html: string) => {
        if (h.holdTranslation !== '' && html.includes(h.holdTranslation)) {
            return new Promise<string>((resolve) => { h.translations.push(resolve) })
        }
        return `T:${html}`
    }),
}) as unknown as typeof import('src/ts/translator/translator'))

vi.mock(import('src/ts/process/scripts'), () => ({
    risuChatParser: vi.fn((text: string) => { h.calls++; return text ?? '' }),
}) as unknown as typeof import('src/ts/process/scripts'))

vi.mock(import('src/ts/process/tts'), () => ({
    sayTTS: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/process/tts'))

vi.mock(import('src/ts/gui/colorscheme'), () => ({
    ColorSchemeTypeStore: writable('dark'),
}) as unknown as typeof import('src/ts/gui/colorscheme'))

vi.mock(import('src/ts/gui/longtouch'), () => ({
    longpress: vi.fn(() => ({ destroy: () => {} })),
}) as unknown as typeof import('src/ts/gui/longtouch'))

vi.mock(import('src/ts/model/modellist'), () => ({
    getModelInfo: vi.fn(() => ({ shortName: 'test-model' })),
}) as unknown as typeof import('src/ts/model/modellist'))

vi.mock(import('src/ts/util'), () => ({
    capitalize: vi.fn((s: string) => s),
    getUserIcon: vi.fn(() => ''),
    getUserName: vi.fn(() => 'User'),
    sleep: (ms: number) => new Promise((res) => setTimeout(res, ms)),
    findCharacterbyId: vi.fn(() => null),
    asBuffer: vi.fn(),
    getPersonaPrompt: vi.fn(() => ''),
    checkPersonaBinded: vi.fn(() => false),
    parseKeyValue: () => [],
}) as unknown as typeof import('src/ts/util'))

vi.mock(import('src/ts/characters'), () => ({
    getCharImage: vi.fn(() => ''),
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/process/modules'), () => ({
    getModuleLorebooks: vi.fn(() => []),
    getModuleTriggers: vi.fn(() => []),
    getModuleAssets: vi.fn(() => {
        if (h.assetsFail) {
            throw new Error('assets')
        }
        return []
    }),
    getModuleRegexScripts: vi.fn(() => []),
}) as unknown as typeof import('src/ts/process/modules'))

vi.mock(import('src/ts/process/command'), () => ({
    processMultiCommand: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/process/command'))

vi.mock(import('src/ts/process/files/inlays'), () => ({
    getInlayAsset: vi.fn(),
    writeInlayImage: vi.fn(async () => 'inlay-id'),
}) as unknown as typeof import('src/ts/process/files/inlays'))

vi.mock(import('src/ts/process/lorebook.svelte'), () => ({
    loadLoreBookV3Prompt: vi.fn(async () => ({ actives: [] })),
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

vi.mock('./PartialEditController.svelte', () => ({
    default: (_target: unknown) => ({ destroy: () => {} }),
}))

vi.mock(import('src/ts/process/scriptings'), () => ({
    runLuaButtonTrigger: vi.fn(async () => undefined),
    runLuaInteractionTrigger: vi.fn(async () => undefined),
}) as unknown as typeof import('src/ts/process/scriptings'))

vi.mock(import('src/ts/process/moduleEnsure'), async () => {
    const { writable: makeWritable } = await import('svelte/store')
    return {
        ensureSelectedModules: vi.fn(),
        ensureCurrentModulesOrAlert: async () => true,
        moduleRunVersion: makeWritable(0),
        selectedModulesPending: () => h.modulesPending,
    } as unknown as typeof import('src/ts/process/moduleEnsure')
})

vi.mock(import('src/ts/characterPick'), () => ({
    changeCharOrAlert: vi.fn(),
}) as unknown as typeof import('src/ts/characterPick'))

//#endregion

//#region fixtures

interface Message {
    role: 'user' | 'char'
    data: string
    chatId: string
    isComment?: boolean
}

const message = (data: string, chatId: string, extra: Partial<Message> = {}): Message => ({ role: 'user', data, chatId, ...extra })

function person(chaId: string, greeting: string, messages: Message[] = []): character {
    return {
        chaId,
        name: chaId,
        type: 'character',
        ttsMode: 'none',
        chatPage: 0,
        firstMessage: greeting,
        chats: [{ id: `${chaId}-chat`, message: messages, bookmarks: [], bookmarkNames: {}, scriptstate: {}, note: '', localLore: [] }],
        triggerscript: [],
        globalLore: [],
        desc: '',
        modules: [],
        image: '',
        additionalAssets: [],
    } as unknown as character
}

function database(characters: character[], extra: Record<string, unknown> = {}): Database {
    return {
        askRemoval: false, instantRemove: false, translatorType: 'x',
        translateBeforeHTMLFormatting: false, legacyTranslation: true,
        requestInfoInsideChat: false, clickToEdit: false, zoomsize: 100,
        lineHeight: 1.25, enableBlockPartialEdit: false, enableDragPartialEdit: false,
        useChatCopy: false, translator: '', swipe: false, showFirstMessagePages: false,
        enableBookmark: true, createFolderOnBranch: false, iconsize: 100,
        memoryLimitThickness: 2, theme: 'default', guiHTML: '', roundIcons: false,
        modules: [], enabledModules: [], moduleIntergration: '', templateDefaultVariables: '',
        personas: [{ name: 'P', note: '' }], selectedPersona: 0, username: 'User',
        presetRegex: [], streamingDisplayOptimizationMode: 'off',
        botPresets: [], loadouts: [], plugins: [], pluginCustomStorage: {},
        autoTranslate: false, showTranslationLoading: false,
        characters,
        ...extra,
    } as unknown as Database
}

const remembered = (): string | null => {
    const stored = localStorage.getItem(LAST_CHARACTER_KEY)
    return stored ? (JSON.parse(stored) as { chaId: string }).chaId : null
}

async function settle(): Promise<void> {
    flushSync()
    for (let i = 0; i < 5; i++) {
        await tick()
        await new Promise((resolve) => setTimeout(resolve, 10))
    }
    flushSync()
}

/** Long enough for two of the recorder's checks. */
const checks = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 1150))

const press = (): void => { document.dispatchEvent(new Event('pointerdown', { bubbles: true })) }

const greetingBody = (): Element | null => document.querySelector('[data-first] .chattext')

const noop = (): void => {}

let mounted: Array<ReturnType<typeof mount>> = []
const listProps = $state({ messages: [] as never, currentCharacter: undefined as never, onReroll: noop, unReroll: noop, currentUsername: 'User', userIcon: '', loadPages: 20, windowResetToken: 0 })
const firstProps = $state({ surface: true, character: null as never, name: '', message: '', role: 'char', img: '', idx: -1, altGreeting: false, largePortrait: false, firstMessage: true, onReroll: noop, unReroll: noop, isLastMemory: false })

/** Sets the selection and the screen's props in one step, as a switch in the app does. */
function select(index: number): void {
    const chosen = DBState.db.characters[index] as character
    selectedCharID.set(index)
    selIdState.selId = index
    listProps.currentCharacter = chosen as never
    listProps.messages = chosen.chats[chosen.chatPage].message as never
    firstProps.character = { type: 'simple', chaId: chosen.chaId } as never
    firstProps.name = chosen.name
    firstProps.message = chosen.firstMessage
}

/** Mounts the list and, within the loaded window, the first message beside it, for the current selection. */
function mountScreen(): void {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(Chats, { target, props: listProps }))
    if ((listProps.messages as unknown[]).length <= 20) {
        const holder = document.createElement('div')
        holder.setAttribute('data-first', '')
        target.appendChild(holder)
        mounted.push(mount(Chat, { target: holder, props: firstProps as never }))
    }
    flushSync()
}

async function open(characters: character[], extra: Record<string, unknown> = {}): Promise<void> {
    DBState.db = database(characters, extra)
    select(0)
    mountScreen()
    await settle()
}

async function openRemembered(characters: character[], extra: Record<string, unknown> = {}): Promise<void> {
    await open(characters, extra)
    await checks()
    expect(remembered()).toBe('A')
}

/** Answers every held parse with its own text and stops holding new ones. */
function answerAll(): void {
    h.hold = () => false
    for (const parse of h.parses.splice(0)) {
        parse.resolve(parse.text)
    }
}

/** Checks that the memory stays empty through two checks and a press, then releases and expects `chaId`. */
async function heldThen(release: () => void, chaId: string): Promise<void> {
    await settle()
    await checks()
    press()
    expect(remembered()).toBeNull()
    release()
    await settle()
    await checks()
    expect(remembered()).toBe(chaId)
}

beforeAll(async () => {
    await startLastCharacterRestore(undefined, { launchClaimed: true })
})

beforeEach(() => {
    window.innerWidth = 1024
    h.parses.length = 0
    h.translations.length = 0
    h.hold = () => false
    h.holdTranslation = ''
    h.modulesPending = false
    h.assetsFail = false
    h.calls = 0
    localStorage.clear()
    clearChatBodyRenderCache()
    resetChatSurfaceForTests()
    installChatSurface()
    vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(async () => {
    // Home first: the recorder's opening ends, then the screen goes, then the surface.
    selectedCharID.set(-1)
    for (const instance of mounted.splice(0)) {
        await unmount(instance).catch(() => {})
    }
    document.body.replaceChildren()
    settingsOpen.set(false)
    studioOpen.set(false)
    resetChatSurfaceForTests()
    vi.restoreAllMocks()
})

//#endregion

describe('a chat tapped on the classic screen', () => {
    test('R T14: it is remembered only once every row and the first message have rendered', async () => {
        h.hold = () => true
        await open([person('A', 'gA', [message('a0', 'a'), message('', 'b'), message('c', 'c', { isComment: true }), message('a3', 'd')])])
        await checks()
        expect(remembered()).toBeNull()

        h.hold = () => false
        for (const parse of h.parses.filter((held) => held.text !== 'gA')) {
            parse.resolve(parse.text)
        }
        await settle()
        await checks()
        press()
        expect(remembered()).toBeNull()

        for (const parse of h.parses.splice(0)) {
            parse.resolve(parse.text)
        }
        await settle()
        await checks()
        expect(remembered()).toBe('A')
    })

    test('R T16: it is not remembered while the selected modules load', async () => {
        h.modulesPending = true
        await open([person('A', 'gA', [message('a0', 'a')])])
        await heldThen(() => {
            h.modulesPending = false
            moduleRunVersion.update((v) => v + 1)
        }, 'A')
    })

    test('R T16: it is not remembered while no message list is in the document', async () => {
        DBState.db = database([person('A', 'gA')])
        select(0)
        await checks()
        press()
        expect(remembered()).toBeNull()

        mountScreen()
        await settle()
        await checks()
        expect(remembered()).toBe('A')
    })

    test('R T22: a chat selected with Studio open parses nothing and is not remembered until it shows', async () => {
        const many = Array.from({ length: 25 }, (_, i) => message(`m${i}`, `id${i}`))
        DBState.db = database([person('A', 'gA', many)])
        select(0)
        studioOpen.set(true)
        mountScreen()
        h.calls = 0
        await new Promise((resolve) => setTimeout(resolve, 5200))
        press()
        expect(remembered()).toBeNull()
        expect(h.calls).toBe(0)

        // Closing Studio selects Home first.
        selectedCharID.set(-1)
        studioOpen.set(false)
        await settle()
        await checks()
        expect(remembered()).toBeNull()

        // The link to the classic editor keeps the selection.
        studioOpen.set(true)
        select(0)
        await checks()
        expect(remembered()).toBeNull()
        studioOpen.set(false)
        await settle()
        await checks()
        expect(remembered()).toBe('A')
    }, 20000)

    test('G T28: a repair pass that throws leaves no wait, and a chat opened later is remembered', async () => {
        await openRemembered([person('A', 'gA'), person('X', 'gX')])
        const body = greetingBody() as Element
        body.insertAdjacentHTML('beforeend', '<img src="later">')

        // The greeting's body keeps its element and starts a new run over markup that still holds the image.
        h.assetsFail = true
        firstProps.message = 'gA edited'
        expect(() => flushSync()).toThrow('assets')
        h.assetsFail = false
        body.querySelector('img')?.remove()

        selectedCharID.set(-1)
        for (const instance of mounted.splice(0)) {
            await unmount(instance).catch(() => {})
        }
        document.body.replaceChildren()
        localStorage.clear()
        select(1)
        mountScreen()
        await settle()
        await checks()
        expect(remembered()).toBe('X')
    })
})

describe('a switch from one open chat straight to another, on the classic screen', () => {
    const pair = (a: Message[] = [], x: Message[] = []): character[] => [person('A', 'gA', a), person('X', 'gX', x)]

    test('R T26a: the switched-to chat is not remembered while its modules load', async () => {
        await openRemembered(pair())
        const body = greetingBody()
        h.modulesPending = true
        select(1)
        await settle()
        expect(greetingBody()).toBe(body)

        await heldThen(() => {
            h.modulesPending = false
            moduleRunVersion.update((v) => v + 1)
        }, 'X')
    })

    test('R T26b: the switched-to chat is not remembered while its greeting parses', async () => {
        await openRemembered(pair())
        const body = greetingBody()
        h.hold = (_text, chaId) => chaId === 'X'
        select(1)
        await settle()
        expect(greetingBody()).toBe(body)

        await heldThen(answerAll, 'X')
    })

    test.each([true, false])('R T26c: the switched-to chat is not remembered while its greeting is translated (spinner %s)', async (spinner) => {
        await openRemembered(pair(), { autoTranslate: true, showTranslationLoading: spinner })
        const body = greetingBody()
        h.holdTranslation = 'gX'
        select(1)
        await settle()
        expect(greetingBody()).toBe(body)
        expect(h.translations.length).toBeGreaterThan(0)

        await heldThen(() => {
            h.holdTranslation = ''
            for (const resolve of h.translations.splice(0)) {
                resolve('T:gX')
            }
        }, 'X')
    })

    test('R T26d: the unfinished runs of a chat that never opened do not hold the next one back', async () => {
        h.hold = (_text, chaId) => chaId === 'A'
        await open(pair([message('a0', 'a')]))
        await checks()
        expect(remembered()).toBeNull()

        select(1)
        await settle()
        await checks()
        expect(remembered()).toBe('X')
    })

    test('R T26e: a row kept by its hash starts no run, and the switched-to chat waits for its greeting only', async () => {
        await openRemembered(pair([message('same', 's')], [message('same', 's')]))
        const row = document.querySelector('.chat-message-container')
        h.hold = (text, chaId) => text === 'gX' && chaId === 'X'
        select(1)
        await settle()
        expect(document.querySelector('.chat-message-container')).toBe(row)

        await heldThen(answerAll, 'X')
    })

    test('R T26f: a chat selected while covered is not remembered until its parse after the cover ends', async () => {
        await openRemembered(pair())
        settingsOpen.set(true)
        await settle()
        const epoch = chatSurface.rebuildEpoch
        select(1)
        await settle()
        await checks()
        press()
        expect(remembered()).toBeNull()

        h.hold = (text) => text === 'gX'
        settingsOpen.set(false)
        for (let i = 0; i < 50 && chatSurface.hidden; i++) {
            await new Promise((resolve) => setTimeout(resolve, 0))
        }
        expect(chatSurface.hidden).toBe(false)
        expect(chatSurface.rebuildEpoch).toBe(epoch)

        await heldThen(answerAll, 'X')
    })
})
