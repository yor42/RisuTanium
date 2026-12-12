// @vitest-environment jsdom
/**
 * The legacy chat list (`Chats` -> `ChatMessageBoundary` -> `Chat` -> `ChatBody`) and the first-message `Chat` through the
 * real `changeChatTo`, the real `stores.svelte` and the real `chatSurface`. The counters sit at the two parse boundaries:
 * `ParseMarkdown` (the `editDisplay` pass of a body) and the CBS parser a row calls before it.
 *
 * Counted per text: `A0..A3` are the outgoing chat's rows, `B0..B3` the new chat's and `Greeting` is the first message.
 * Counters reset after the settled mount. Messages carry `chatId` as the real producer stamps them.
 *
 * Labels: R = regression reproducer (fails on the pre-fix base on the stated count), G = compatibility guard (passes
 * before and after), L = rule test of the leaving-row rule.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'

// chatPage reads the live selected chat; it is set once the stores module is imported, because a mock factory that awaited that module would wait on the module importing the mock.
const log = vi.hoisted(() => ({
    parse: [] as string[],
    parseFull: [] as string[],
    cbs: [] as string[],
    seq: [] as string[],
    chatDependentCbs: false,
    cbsSuffix: '',
    greetingPerChat: false,
    chatPage: (): number => 0,
    chatId: (): string => '',
    db: (): unknown => undefined,
    selId: (): number => 0,
}))

//#region boundary mocks -- the globalApi set is the one globalApi.changeChatTo.svelte.test.ts loads that module with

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
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))
vi.mock(import('src/ts/storage/database.svelte'), () => {
    type Cha = { chatPage: number, chats: unknown[] }
    const current = () => (log.db() as { characters: Cha[] }).characters[log.selId()]
    return {
        getDatabase: vi.fn(() => log.db()),
        setDatabase: vi.fn(),
        presetTemplate: { name: 'test-preset' },
        defaultSdDataFunc: vi.fn(() => ({})),
        appVer: 'test',
        appSubVer: 'test',
        getCurrentCharacter: () => current(),
        getCurrentChat: () => {
            const chara = current()
            return chara?.chats[chara.chatPage]
        },
    } as unknown as typeof import('src/ts/storage/database.svelte')
})
vi.mock(import('src/ts/alert'), () => ({
    alertClear: vi.fn(),
    alertConfirm: vi.fn(async () => true),
    alertError: vi.fn(),
    alertWait: vi.fn(),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
    alertToast: vi.fn(),
    alertInput: vi.fn(),
    alertNormalWait: vi.fn(),
    alertAddCharacter: vi.fn(),
    alertRequestData: vi.fn(),
    alertChatOptions: vi.fn(async () => -1),
    alertStore: writable({ type: 'none', msg: '' }),
    waitAlert: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/util'), () => ({
    changeFullscreen: vi.fn(),
    checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
    sleep: vi.fn(async () => {}),
    sleepForever: vi.fn(async () => {}),
    capitalize: vi.fn((s: string) => s),
    getUserName: vi.fn(() => 'User'),
    getUserIcon: vi.fn(() => ''),
    findCharacterbyId: vi.fn(() => undefined),
    findCharacterIndexbyId: vi.fn(() => -1),
    selectMultipleFile: vi.fn(),
    selectSingleFile: vi.fn(),
    sortableOptions: { delay: 300, delayOnTouchOnly: true, filter: '.no-sort', onMove: () => true },
}) as unknown as typeof import('src/ts/util'))
vi.mock('@tauri-apps/api/core', () => ({
    convertFileSrc: vi.fn((p: string) => p),
    invoke: vi.fn(async () => undefined),
}))
vi.mock('@tauri-apps/api/path', () => ({
    appDataDir: vi.fn(async () => '/appdata'),
    join: vi.fn(async (...p: string[]) => p.join('/')),
    basename: vi.fn(async (p: string) => p.split('/').pop()),
}))
vi.mock('@tauri-apps/plugin-shell', () => ({ open: vi.fn(async () => {}) }))
vi.mock('src/ts/vendor/streamSaver', () => ({
    default: {
        useBlobFallback: false,
        createWriteStream: () => ({
            ready: Promise.resolve(),
            writable: { getWriter: () => ({ write: async () => {}, close: async () => {} }) },
        }),
    },
}))
vi.mock('@tauri-apps/api/webviewWindow', () => ({
    getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })),
}))
vi.mock('@tauri-apps/plugin-fs', () => ({
    BaseDirectory: { AppData: 0, Download: 1 },
    writeFile: vi.fn(async () => {}),
    readFile: vi.fn(async () => new Uint8Array()),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(async () => {}),
    readDir: vi.fn(async () => []),
    remove: vi.fn(async () => {}),
}))
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: vi.fn(async () => new Response(null, { status: 404 })) }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => vi.fn()) }))
vi.mock(import('src/ts/update'), () => ({ checkRisuUpdate: vi.fn(async () => {}) }))
vi.mock(import('src/ts/plugins/plugins.svelte'), () => ({ loadPlugins: vi.fn(async () => {}) }) as unknown as typeof import('src/ts/plugins/plugins.svelte'))
vi.mock(import('src/ts/characterCards'), () => ({ characterURLImport: vi.fn(), hubURL: 'https://example.invalid' }) as unknown as typeof import('src/ts/characterCards'))
vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({ registerDbChangeEffects: vi.fn() }) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))
vi.mock(import('src/ts/storage/autoStorage'), () => ({
    AutoStorage: class {
        getItem = vi.fn(async (_key: string) => null as unknown)
        setItem = vi.fn(async () => null)
        keys = vi.fn(async () => [] as string[])
        removeItem = vi.fn(async () => {})
    },
}) as unknown as typeof import('src/ts/storage/autoStorage'))
vi.mock(import('src/ts/gui/animation'), () => ({ updateAnimationSpeed: vi.fn() }) as unknown as typeof import('src/ts/gui/animation'))
vi.mock(import('src/ts/gui/colorscheme'), () => ({
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
    ColorSchemeTypeStore: writable('dark'),
}) as unknown as typeof import('src/ts/gui/colorscheme'))
vi.mock(import('src/ts/observer.svelte'), () => ({ startObserveDom: vi.fn() }) as unknown as typeof import('src/ts/observer.svelte'))
vi.mock(import('src/ts/gui/guisize'), () => ({ updateGuisize: vi.fn() }) as unknown as typeof import('src/ts/gui/guisize'))
vi.mock(import('src/ts/characters'), () => ({
    updateLorebooks: vi.fn((v: unknown) => v),
    getCharImage: async () => null,
    createNewChat: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))
vi.mock(import('src/ts/hotkey'), () => ({ initMobileGesture: vi.fn() }) as unknown as typeof import('src/ts/hotkey'))
vi.mock(import('src/ts/process/coldstorage.svelte'), () => ({ getColdStorageItem: vi.fn() }) as unknown as typeof import('src/ts/process/coldstorage.svelte'))

//#endregion

//#region the stores module's own heavy imports

vi.mock('src/ts/process/modules', () => ({ moduleUpdate: vi.fn(async () => {}), getModuleAssets: () => [] }))
vi.mock('src/ts/process/moduleUpdateDeps', () => ({ trackModuleUpdateDeps: vi.fn() }))
vi.mock('src/ts/process/moduleEnsure', async () => {
    const { writable } = await import('svelte/store')
    return {
        ensureSelectedModules: vi.fn(),
        ensureCurrentModulesOrAlert: async () => true,
        moduleRunVersion: writable(0),
        selectedModulesPending: () => false,
    }
})
vi.mock('src/ts/process/memory/memoryEngine', () => ({ alwaysToggleOnApplies: () => false }))

//#endregion

//#region leaf mocks of the list, the row and the body

// The first message follows the selected chat only when a test asks for it.
vi.mock('src/ts/process/firstMessage', () => ({
    firstMessageOf: () => (log.greetingPerChat ? `Greet-${log.chatId()}` : 'Greeting'),
    firstMessageIndexOf: () => -1,
    nextFirstMessageIndex: () => -1,
}))
vi.mock('src/ts/process/activeStreams', () => ({ isActiveStreamReply: () => false }))
vi.mock('src/ts/nativeReply/runningReplies.svelte', () => ({ isNativeReplyRunning: () => false }))
vi.mock('src/ts/localDrafts', () => ({ hasMessageEditorDrafts: () => false, onDraftsChanged: () => () => {} }))
vi.mock('src/ts/caughtErrors', () => ({ recordCaughtError: vi.fn() }))
vi.mock('src/lang', () => ({
    language: new Proxy({ errors: { chatParseFailed: 'x' } } as Record<string, unknown>, {
        get: (target, key) => (key in target ? target[key as string] : Object.assign(() => 'L', { toString: () => 'L' })),
    }),
}))
vi.mock('src/ts/model/modellist', () => ({ getModelInfo: () => ({ shortName: 'model' }) }))
vi.mock('src/ts/parser/chatML', () => ({}))
vi.mock('src/ts/process/moduleRefList', () => ({ hasModuleStubs: () => false }))
vi.mock('src/ts/translator/translator', () => ({ getLLMCache: async () => null, translateHTML: async (t: string) => t, waitForTranslatorModules: async () => {}, setLLMCache: async () => {} }))
vi.mock('src/ts/process/ttsModes', () => ({ isTTSVoiceMode: () => false }))
vi.mock('src/ts/process/tts', () => ({ sayTTS: vi.fn(async () => {}) }))
vi.mock('src/ts/gui/longtouch', () => ({ longpress: vi.fn(() => ({ destroy: () => {} })) }))
vi.mock('src/ts/process/displayParseOptions', () => ({ buildDisplayParseOptions: () => ({}) }))
vi.mock('src/ts/process/messageActions.svelte', () => ({
    handleButtonTriggerWithin: vi.fn(),
    handleFormTriggerWithin: vi.fn(),
    playMessageTTS: vi.fn(),
    requestRemove: vi.fn(),
    toggleBookmark: vi.fn(),
    copyMessageText: vi.fn(),
    copyMessageAsCard: vi.fn(),
    branchMessage: vi.fn(),
    toggleMessageDisabled: vi.fn(),
}))
vi.mock('src/ts/process/messageEditorController.svelte', () => ({ createMessageEditorController: () => ({
    editMode: false, editTranslationMode: false, translationViewControlsDisabled: false,
    translationEditControlDisabled: false, originalEditControlDisabled: false, dispose: () => {},
}) }))
vi.mock('src/lib/ChatScreens/PartialEditController.svelte', () => ({ default: () => ({}) }))
vi.mock('src/lib/SideBars/Toggles.svelte', () => ({ default: () => ({}) }))
vi.mock('sortablejs/modular/sortable.core.esm.js', () => ({ default: class { static create() { return { destroy() {} } } destroy() {} } }))
vi.mock('src/ts/process/memory/supaResume', () => ({ withSupaRepoint: vi.fn() }))
vi.mock('src/ts/process/scriptings', () => ({
    runLuaButtonTrigger: vi.fn(async () => undefined),
    runLuaInteractionTrigger: vi.fn(async () => undefined),
}))

// The CBS parser a row calls. Chat-independent unless a test turns the dependence on; `cbsSuffix` models an output that changes between bumps.
vi.mock('src/ts/process/scripts', () => ({
    risuChatParser: (text: string) => {
        log.cbs.push(text)
        let out = text
        if (log.chatDependentCbs) out = `${out}|p${log.chatPage()}`
        return `${out}${log.cbsSuffix}`
    },
    resetScriptCache: vi.fn(),
}))
// The parser module: the display parse the bodies run.
vi.mock('src/ts/parser/parser.svelte', () => ({
    ParseMarkdown: async (text: string) => {
        const key = text.replace(/(\|[pc]\d+)+$/, '')
        log.parse.push(key)
        log.parseFull.push(text)
        log.seq.push(`parse:${key}`)
        return text
    },
    risuChatParser: (text: string) => text,
    hasher: vi.fn((s: string) => s),
    addMetadataToElement: (t: string) => t,
    getDistance: () => 0,
    postTranslationParse: async (t: string) => t,
    trimMarkdown: (t: string) => t,
}))

//#endregion

import Chats from 'src/lib/ChatScreens/Chats.svelte'
import Chat from 'src/lib/ChatScreens/Chat.svelte'
import SideChatList from 'src/lib/SideBars/SideChatList.svelte'
import ChatMessageBoundary from 'src/lib/ChatScreens/ChatMessageBoundary.svelte'
import { installChatSurface, resetChatSurfaceForTests, chatSurface } from 'src/lib/ChatScreens/chatSurface.svelte'
import { changeChatTo } from 'src/ts/globalApi.svelte'
import { DBState, selIdState, selectedCharID, ReloadGUIPointer, ReloadChatPointer } from 'src/ts/stores.svelte'
import { registerGuiReloadHook } from 'src/ts/guiReloadHooks'
import { redrawGuiSoft, SoftRedrawCount } from 'src/ts/process/softRedraw'
import { clearChatBodyRenderCache } from 'src/lib/ChatScreens/chatBodyRenderCache'
import { recordCaughtError } from 'src/ts/caughtErrors'
import type { Message } from 'src/ts/storage/database.svelte'

log.db = () => DBState.db
log.selId = () => selIdState.selId
log.chatPage = () => (DBState.db as unknown as { characters: { chatPage: number }[] }).characters[0].chatPage
log.chatId = () => {
    const chara = (DBState.db as unknown as { characters: { chatPage: number, chats: { id: string }[] }[] }).characters[0]
    return chara.chats[chara.chatPage].id
}

type TestChat = { id: string, message: Message[] }
type TestCharacter = { chaId: string, type: string, name: string, image: string, chatPage: number, chats: TestChat[], alternateGreetings: string[], largePortrait: boolean }

function msgs(prefix: string, ids: string, stamped = true): Message[] {
    return [0, 1, 2, 3].map((i) => {
        const message: Message = { role: i % 2 ? 'char' : 'user', data: `${prefix}${i}` } as Message
        if (stamped) message.chatId = `${ids}${i}`
        return message
    })
}
function chatA(stamped = true): TestChat { return { id: 'chatA', message: msgs('A', 'a', stamped) } }
function chatB(stamped = true): TestChat { return { id: 'chatB', message: msgs('B', 'b', stamped) } }

let apps: Record<string, unknown>[] = []
let target: HTMLElement | undefined

async function settle(): Promise<void> {
    flushSync()
    for (let i = 0; i < 5; i++) {
        await tick()
        await new Promise((resolve) => setTimeout(resolve, 5))
    }
    flushSync()
}

function baseDb(character: TestCharacter): typeof DBState.db {
    return {
        username: 'User', userIcon: '', autoTranslate: false, zoomsize: 100, lineHeight: 1.25,
        translatorType: 'none', translateBeforeHTMLFormatting: false, legacyTranslation: false,
        autoScrollToNewMessage: false, alwaysScrollToNewMessage: false,
        chatLoadInitialPages: 5, chatLoadAdditionalPages: 2, theme: 'default', guiHTML: '',
        streamingDisplayOptimizationMode: 'off', enableBookmark: true, modules: [], enabledModules: [],
        characters: [character],
    } as unknown as typeof DBState.db
}

function makeCharacter(second: TestChat, type: 'character' | 'group', first = chatA()): TestCharacter {
    return { chaId: 'c', type, name: 'Ari', image: '', chatPage: 0, chats: [first, second], alternateGreetings: [], largePortrait: false }
}

// The mounted list over a character holding chat A (selected) and `second`; the first-message row is mounted for a character, as DefaultChatScreen does.
async function setup(second: TestChat, options: { type?: 'character' | 'group', first?: TestChat } = {}): Promise<TestCharacter> {
    DBState.db = baseDb(makeCharacter(second, options.type ?? 'character', options.first ?? chatA()))
    selectedCharID.set(0)
    selIdState.selId = 0
    const character = DBState.db.characters[0] as unknown as TestCharacter
    installChatSurface()
    await mountList(character)
    return character
}

async function mountList(character: TestCharacter, withGreeting = character.type !== 'group'): Promise<void> {
    target = document.createElement('div')
    document.body.appendChild(target)
    apps.push(mount(Chats, {
        target,
        props: {
            get messages() { return character.chats[character.chatPage].message },
            get currentCharacter() { return character },
            onReroll: () => {},
            unReroll: () => {},
            currentUsername: 'User',
            userIcon: '',
            loadPages: 10,
        } as never,
    }) as Record<string, unknown>)
    if (withGreeting) {
        apps.push(mount(Chat, {
            target,
            props: {
                surface: true,
                character: { name: 'Ari' },
                name: 'Ari',
                get message() { return log.greetingPerChat ? `Greet-${log.chatId()}` : 'Greeting' },
                role: 'char',
                img: '',
                idx: -1,
                firstMessage: true,
                isLastMemory: false,
                currentPage: 1,
                totalPages: 1,
            } as never,
        }) as Record<string, unknown>)
    }
    await settle()
    resetCounters()
}
function resetCounters(): void {
    log.parse.length = 0
    log.parseFull.length = 0
    log.cbs.length = 0
    log.seq.length = 0
}
function tally(entries: string[]): Record<string, number> {
    const result: Record<string, number> = {}
    for (const entry of entries) result[entry] = (result[entry] ?? 0) + 1
    return result
}
const parses = () => tally(log.parse)
const cbsRuns = () => tally(log.cbs)
const rowNodes = () => [...document.querySelectorAll('.chattext')]
const bodyKids = () => rowNodes().map((node) => [...node.childNodes])

function expectNoBoundaryFailure(): void {
    expect(recordCaughtError).not.toHaveBeenCalled()
}

const outgoing = (counts: Record<string, number>) => Object.fromEntries(Object.entries(counts).filter(([key]) => key.startsWith('A')))
const incoming = (counts: Record<string, number>) => Object.fromEntries(Object.entries(counts).filter(([key]) => !key.startsWith('A')))
const ONCE_B = { B0: 1, B1: 1, B2: 1, B3: 1 }

beforeEach(() => {
    log.chatDependentCbs = false
    log.cbsSuffix = ''
    log.greetingPerChat = false
    window.innerWidth = 1024
    vi.mocked(recordCaughtError).mockClear()
    vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} unobserve(): void {} })
    ReloadGUIPointer.set(0)
    ReloadChatPointer.set({})
    SoftRedrawCount.set(0)
    clearChatBodyRenderCache()
})

afterEach(async () => {
    for (const app of apps) await unmount(app)
    apps = []
    target?.remove()
    document.body.replaceChildren()
    vi.unstubAllGlobals()
    resetChatSurfaceForTests()
    ReloadChatPointer.set({})
    resetCounters()
})

describe('warm chat switch through the real changeChatTo (legacy list)', () => {
    // R1a: regression reproducer. Base: each new row and the first message run their CBS twice.
    test.each(['character', 'group'] as const)('%s: each new row and the first message run CBS once and parse once', async (type) => {
        await setup(chatB(), { type })
        changeChatTo(1)
        await settle()

        const expected = type === 'character' ? { ...ONCE_B, Greeting: 1 } : ONCE_B
        expect(incoming(cbsRuns())).toEqual(expected)
        expect(incoming(parses())).toEqual(expected)
        expectNoBoundaryFailure()
    })

    // R1b: regression reproducer. Base: each outgoing row runs its CBS twice and parses once.
    test.each(['character', 'group'] as const)('%s: the outgoing rows run no CBS and no body parse', async (type) => {
        await setup(chatB(), { type })
        changeChatTo(1)
        await settle()

        expect(outgoing(cbsRuns())).toEqual({})
        expect(outgoing(parses())).toEqual({})
    })

    // G10: compatibility guard. The GUI reload hook runs, and sees the target chat, before any new row's CBS.
    test('the GUI reload hook runs before every new-row CBS and sees the target chat', async () => {
        await setup(chatB())
        log.cbs.length = 0
        const original = log.cbs.push.bind(log.cbs)
        log.cbs.push = (...items: string[]) => {
            for (const item of items) log.seq.push(`cbs:${item}`)
            return original(...items)
        }
        const stop = registerGuiReloadHook(() => {
            log.seq.push(`hook:${log.chatPage()}`)
        })
        changeChatTo(1)
        await settle()
        stop()
        log.cbs.push = original

        const hookAt = log.seq.indexOf('hook:1')
        expect(hookAt).toBeGreaterThanOrEqual(0)
        expect(log.seq).not.toContain('hook:0')
        for (let i = 0; i < log.seq.length; i++) {
            if (/^cbs:B\d$/.test(log.seq[i])) expect(i).toBeGreaterThan(hookAt)
        }
    })

    // G4b: compatibility guard. A greeting that differs per chat is parsed once, for the new chat only.
    test('a per-chat greeting parses once, the new one', async () => {
        log.greetingPerChat = true
        await setup(chatB())
        changeChatTo(1)
        await settle()

        const greetings = Object.fromEntries(Object.entries(parses()).filter(([key]) => key.startsWith('Greet')))
        expect(greetings).toEqual({ 'Greet-chatB': 1 })
        expect(log.parseFull.filter((text) => text.startsWith('Greet'))).toEqual(['Greet-chatB'])
    })
})

describe('a click of the real sidebar list', () => {
    // R4: regression reproducer (#1876). Base: the click bumps the pointer once more after `changeChatTo`, so each new row parses twice.
    test('a main-list chat click parses each new row once', async () => {
        const character = await setup(chatB())
        const list = document.createElement('div')
        document.body.appendChild(list)
        apps.push(mount(SideChatList, { target: list, props: { chara: character } as never }) as Record<string, unknown>)
        await settle()
        resetCounters()

        const button = [...list.querySelectorAll<HTMLButtonElement>('button[data-risu-chat-idx="1"]')][0]
        button.click()
        await settle()

        expect(incoming(parses())).toEqual({ ...ONCE_B, Greeting: 1 })
        expect(incoming(cbsRuns())).toEqual({ ...ONCE_B, Greeting: 1 })
        expect(outgoing(cbsRuns())).toEqual({})
        list.remove()
    })
})

describe('mounts', () => {
    // R2: regression reproducer. Base: the appended row runs its CBS twice.
    test('an appended message runs its CBS once and parses once', async () => {
        const character = await setup(chatB())
        character.chats[0].message.push({ chatId: 'a4', role: 'user', data: 'A4' } as Message)
        await settle()

        expect(cbsRuns().A4).toBe(1)
        expect(parses().A4).toBe(1)
        expectNoBoundaryFailure()
    })

    // R2: regression reproducer. Base: each row of a rebuilt list runs its CBS twice.
    test('a list mounted afresh runs one CBS per row', async () => {
        const character = await setup(chatB())
        for (const app of apps) await unmount(app)
        apps = []
        target?.remove()
        resetCounters()
        await mountListCounted(character)

        expect(cbsRuns()).toEqual({ A0: 1, A1: 1, A2: 1, A3: 1 })
        expect(parses()).toEqual({ A0: 1, A1: 1, A2: 1, A3: 1 })
    })
})

// Mounts without resetting counters, so the mount's own passes are counted.
async function mountListCounted(character: TestCharacter): Promise<void> {
    target = document.createElement('div')
    document.body.appendChild(target)
    apps.push(mount(Chats, {
        target,
        props: {
            get messages() { return character.chats[character.chatPage].message },
            get currentCharacter() { return character },
            onReroll: () => {},
            unReroll: () => {},
            currentUsername: 'User',
            userIcon: '',
            loadPages: 10,
        } as never,
    }) as Record<string, unknown>)
    await settle()
}

describe('a deep copy switch (same ids)', () => {
    // R7: regression reproducer. Base: each kept row runs its CBS twice.
    test('the row nodes are kept and each kept row runs CBS once and parses once', async () => {
        await setup({ id: 'chatA2', message: msgs('A', 'a') })
        const nodes = rowNodes()
        nodes.forEach((node, i) => node.setAttribute('data-test-tag', String(i)))
        expect(nodes.length).toBeGreaterThan(0)
        changeChatTo(1)
        await settle()

        expect(rowNodes().map((node) => node.getAttribute('data-test-tag'))).toEqual(nodes.map((_, i) => String(i)))
        expect(outgoing(cbsRuns())).toEqual({ A0: 1, A1: 1, A2: 1, A3: 1 })
        expect(outgoing(parses())).toEqual({ A0: 1, A1: 1, A2: 1, A3: 1 })
    })
})

describe('reloads that are not a chat switch', () => {
    // G1: compatibility guard (passes before and after). Every mounted row, the first message included, runs one CBS and one parse.
    test('a plain GUI pointer bump re-parses every mounted row once', async () => {
        await setup(chatB())
        ReloadGUIPointer.update((n) => n + 1)
        await settle()

        const expected = { A0: 1, A1: 1, A2: 1, A3: 1, Greeting: 1 }
        expect(cbsRuns()).toEqual(expected)
        expect(parses()).toEqual(expected)
        expectNoBoundaryFailure()
    })

    // G4: compatibility guard (passes on base). A CBS output that changed with the bump is what every body parses, once, never the stale text first.
    test('a bump whose CBS output changed parses the new text once per row', async () => {
        await setup(chatB())
        log.cbsSuffix = '|c1'
        ReloadGUIPointer.update((n) => n + 1)
        await settle()

        expect(log.parseFull.slice().sort()).toEqual(['A0|c1', 'A1|c1', 'A2|c1', 'A3|c1', 'Greeting|c1'])
        expect(cbsRuns()).toEqual({ A0: 1, A1: 1, A2: 1, A3: 1, Greeting: 1 })
    })

    // F1: compatibility guard (passes on base; it fails only on this change's intermediate designs). A GUI bump resets a row's pending per-index reload entry; the row's body must not mount over
    // the stale text first (the row parses twice on the new text, as on base).
    test('a bump over a pending per-index reload entry never parses that row on the stale text', async () => {
        await setup(chatB())
        ReloadChatPointer.set({ 1: 1 })
        await settle()
        log.parseFull.length = 0
        log.cbsSuffix = '|c1'
        ReloadGUIPointer.update((n) => n + 1)
        await settle()

        expect(log.parseFull.slice().sort()).toEqual(['A0|c1', 'A1|c1', 'A1|c1', 'A2|c1', 'A3|c1', 'Greeting|c1'])
    })

    // G5: compatibility guard. A soft redraw keeps the body node and runs one CBS per row.
    test('a soft redraw keeps the body nodes and runs CBS once per row', async () => {
        await setup(chatB())
        const nodes = rowNodes()
        const kids = bodyKids()
        expect(kids.every((list) => list.length > 0)).toBe(true)
        expect(nodes.length).toBe(5)
        redrawGuiSoft()
        await settle()

        expect(rowNodes()).toEqual(nodes)
        bodyKids().forEach((list, i) => list.forEach((kid, j) => expect(kid).toBe(kids[i][j])))
        expect(cbsRuns()).toEqual({ A0: 1, A1: 1, A2: 1, A3: 1, Greeting: 1 })
        expect(parses()).toEqual({ A0: 1, A1: 1, A2: 1, A3: 1, Greeting: 1 })
    })

    // F5: compatibility guard (passes on base; it fails only on this change's intermediate designs). A soft redraw whose CBS output changed parses each body once, on the new text, never on the stale text first.
    test('a soft redraw whose CBS output changed parses each row once, on the new text', async () => {
        await setup(chatB())
        log.parseFull.length = 0
        log.cbsSuffix = '|c1'
        redrawGuiSoft()
        await settle()

        expect(log.parseFull.slice().sort()).toEqual(['A0|c1', 'A1|c1', 'A2|c1', 'A3|c1', 'Greeting|c1'])
    })

    // G6: compatibility guard. While Settings covers the chat nothing parses.
    test('a bump while the surface is hidden parses nothing', async () => {
        await setup(chatB())
        chatSurface.hidden = true
        ReloadGUIPointer.update((n) => n + 1)
        await settle()
        chatSurface.hidden = false

        expect(cbsRuns()).toEqual({})
        expect(parses()).toEqual({})
    })

    // G8: compatibility guard. Rows with no chat id render the new chat on a switch and re-parse once on a bump.
    test('rows without a chat id render the new chat and re-parse once on a bump', async () => {
        await setup(chatB(false), { first: chatA(false) })
        changeChatTo(1)
        await settle()
        expect(incoming(parses())).toEqual({ ...ONCE_B, Greeting: 1 })

        resetCounters()
        ReloadGUIPointer.update((n) => n + 1)
        await settle()
        expect(cbsRuns()).toEqual({ B0: 1, B1: 1, B2: 1, B3: 1, Greeting: 1 })
        expect(parses()).toEqual({ B0: 1, B1: 1, B2: 1, B3: 1, Greeting: 1 })
    })

    // G9: compatibility guard. A row outside the surface (the bookmark list props) re-parses and re-keys on a bump.
    test('a lone row outside the surface runs CBS once and re-keys the body', async () => {
        DBState.db = baseDb(makeCharacter(chatB(), 'character'))
        selectedCharID.set(0)
        selIdState.selId = 0
        target = document.createElement('div')
        document.body.appendChild(target)
        apps.push(mount(Chat, {
            target,
            props: { idx: 1, message: 'Solo', name: 'Ari', img: '', role: 'char', isLastMemory: false, character: { name: 'Ari' }, expectedId: 'a1' } as never,
        }) as Record<string, unknown>)
        await settle()
        resetCounters()
        const before = bodyKids()[0]
        expect(before.length).toBeGreaterThan(0)
        ReloadGUIPointer.update((n) => n + 1)
        await settle()

        expect(cbsRuns()).toEqual({ Solo: 1 })
        expect(parses()).toEqual({ Solo: 1 })
        expect(bodyKids()[0].some((kid, i) => kid !== before[i])).toBe(true)
    })
})

describe('a leaving row', () => {
    // L1: the row whose message is no longer at its index in the live chat parses nothing, and re-parses once when the message returns.
    test('does no CBS while its message id is gone and re-parses once when the id returns', async () => {
        DBState.db = baseDb(makeCharacter(chatB(), 'character'))
        selectedCharID.set(0)
        selIdState.selId = 0
        installChatSurface()
        const character = DBState.db.characters[0] as unknown as TestCharacter
        target = document.createElement('div')
        document.body.appendChild(target)
        apps.push(mount(Chat, {
            target,
            props: {
                surface: true, idx: 1, name: 'Ari', img: '', role: 'char', isLastMemory: false, character: { name: 'Ari' }, expectedId: 'a1',
                get message() { return character.chats[0].message[1].data },
            } as never,
        }) as Record<string, unknown>)
        await settle()
        resetCounters()

        character.chats[0].message[1].chatId = 'gone'
        character.chats[0].message[1].data = 'A1-edit'
        await settle()
        expect(cbsRuns()).toEqual({})

        character.chats[0].message[1].chatId = 'a1'
        await settle()
        expect(cbsRuns()).toEqual({ 'A1-edit': 1 })
    })

    // The boundary row stamps its id through `ChatMessageBoundary`; an id-less row is never leaving.
    test('a row mounted without an id never counts as leaving', async () => {
        DBState.db = baseDb(makeCharacter(chatB(), 'character'))
        selectedCharID.set(0)
        selIdState.selId = 0
        installChatSurface()
        const character = DBState.db.characters[0] as unknown as TestCharacter
        target = document.createElement('div')
        document.body.appendChild(target)
        apps.push(mount(ChatMessageBoundary, {
            target,
            props: {
                surface: true, idx: 1, name: 'Ari', img: '', role: 'char', isLastMemory: false, character: { name: 'Ari' },
                get message() { return character.chats[0].message[1].data },
            } as never,
        }) as Record<string, unknown>)
        await settle()
        resetCounters()
        ReloadGUIPointer.update((n) => n + 1)
        await settle()
        expect(cbsRuns()).toEqual({ A1: 1 })
    })
})
