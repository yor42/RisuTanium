// @vitest-environment jsdom

/**
 * The plain view of a chat: the real `ChatScreen.svelte`, classic screen and `ShellMessageList.svelte`, the view and
 * its editor, parser, stores, `characters.ts` and `globalApi.svelte.ts`. Scripts are real; the trigger and Lua runs
 * behind them are call-through boundaries. Alerts are doubles. These rows read text and calls, not sanitizer
 * output, so identity-sanitizer falsification does not apply.
 *
 * Labels: U = unit test of new behaviour, R = regression reproducer, G = guard.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    database: (): unknown => undefined,
    selId: (): number => 0,
    pick: null as null | ((index: number) => void),
    coldRead: 'error',
    coldUnit: { status: 'missing' } as import('src/ts/process/coldstorage.svelte').ColdStorageReadResult,
    parserWork: 0,
    calls: [] as string[],
    throwOn: null as string | null,
    homeShown: vi.fn(),
    translate: vi.fn(async (t: string) => t),
    parser: null as null | typeof import('src/ts/parser/parser.svelte'),
}))

const work = () => { h.parserWork++ }

vi.mock(import('src/ts/parser/rapidcbs'), async (importOriginal) => {
    const original = await importOriginal()
    return { ...original, refuseNestedParse: () => { work(); original.refuseNestedParse() } }
})
vi.mock(import('src/ts/parser/rendererChunk.svelte'), async (importOriginal) => {
    const original = await importOriginal()
    return { ...original, rendererFailure: () => { work(); return original.rendererFailure() } }
})
vi.mock('@panpka/rapidcbs/rcbs.wasm?url', () => ({ default: 'rcbs.wasm' }))

// The greeting that throws: a parse of it anywhere fails the test through the spy that records it.
vi.mock(import('src/ts/parser/parser.svelte'), async (importOriginal) => {
    const original = await importOriginal()
    const seen = (name: string, text: unknown) => {
        h.calls.push(name)
        if (h.throwOn !== null && typeof text === 'string' && text.includes(h.throwOn)) {
            throw new Error('the deadly greeting was parsed')
        }
    }
    return {
        ...original,
        risuChatParser: (...args: Parameters<typeof original.risuChatParser>) => { seen('risuChatParser', args[0]); return original.risuChatParser(...args) },
        ParseMarkdown: (...args: Parameters<typeof original.ParseMarkdown>) => { seen('ParseMarkdown', args[0]); return original.ParseMarkdown(...args) },
    }
})
vi.mock('src/ts/process/triggers', () => ({
    runTrigger: vi.fn(async () => { h.calls.push('runTrigger'); return null }),
}))
vi.mock('src/ts/process/scriptings', () => ({
    runLuaEditTrigger: vi.fn(async (_char: unknown, _mode: string, data: string) => { h.calls.push('runLuaEditTrigger'); return data }),
    runScripted: vi.fn(),
    runLuaButtonTrigger: vi.fn(),
}))
vi.mock(import('src/ts/storage/characterSaveMarks'), async (importOriginal) => {
    const original = await importOriginal()
    return { ...original, markCharacterForSave: vi.fn() }
})

//#region boundary mocks: the set `ShellMessageList.launchMemory` loads the real globalApi and stores with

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
    isMobile: false,
    isFirefox: false,
}) as unknown as typeof import('src/ts/platform'))
vi.mock(import('src/ts/storage/database.svelte'), () => {
    type Cha = { chatPage: number, chats: unknown[] }
    const db = () => h.database() as { characters: Cha[] }
    const current = () => db().characters[h.selId()]
    return {
        getDatabase: () => db(),
        setDatabase: vi.fn(),
        presetTemplate: { name: 'test-preset' },
        defaultSdDataFunc: () => ({}),
        appVer: 'test',
        appSubVer: 'test',
        getCurrentCharacter: () => current(),
        getCurrentChat: () => {
            const chara = current()
            return chara?.chats[chara.chatPage]
        },
        getCharacterByIndex: (index: number) => db().characters[index],
        setCharacterByIndex: vi.fn(),
        setCurrentCharacter: vi.fn(),
        setCurrentChat: vi.fn(),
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
    showHypaV2Alert: vi.fn(),
    alertStore: writable({ type: 'none', msg: '' }),
    waitAlert: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/alert'))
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
vi.mock(import('src/ts/plugins/plugins.svelte'), () => ({
    loadPlugins: vi.fn(async () => {}),
    pluginV2: { editinput: new Set(), editoutput: new Set(), editdisplay: new Set(), editprocess: new Set() },
}) as unknown as typeof import('src/ts/plugins/plugins.svelte'))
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
vi.mock(import('src/ts/hotkey'), () => ({ initMobileGesture: vi.fn() }) as unknown as typeof import('src/ts/hotkey'))
vi.mock(import('src/ts/process/coldstorage.svelte'), async () => {
    const cold = await import('src/ts/process/coldstorageData')
    return {
        coldStorageHeader: cold.coldStorageHeader,
        getColdStorageItem: vi.fn(),
        readColdStorageItem: vi.fn(async () => h.coldUnit),
        preLoadChat: vi.fn(async () => h.coldRead),
        retryLegacyColdChatLoad: vi.fn(async () => 'ok'),
    } as unknown as typeof import('src/ts/process/coldstorage.svelte')
})
vi.mock('src/ts/process/modules', () => ({
    moduleUpdate: vi.fn(async () => {}),
    getModules: () => [],
    getModuleAssets: () => [],
    getModuleLorebooks: () => [],
    getModuleTriggers: () => [],
    getModuleRegexScripts: () => [],
}))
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
vi.mock('src/ts/process/moduleRefList', () => ({ hasModuleStubs: () => false }))
vi.mock('src/ts/translator/translator', () => ({
    getLLMCache: async () => null,
    translateHTML: h.translate,
    waitForTranslatorModules: async () => {},
    isExpTranslator: () => false,
    translate: async () => '',
}))
vi.mock('src/ts/process/index.svelte', () => ({
    doingChat: writable(false),
    chatProcessStage: writable(0),
    sendChat: vi.fn(async () => true),
}))
vi.mock('src/ts/process/tts', () => ({ sayTTS: vi.fn(async () => {}), stopTTS: vi.fn() }))

//#endregion

//#region leaf components

vi.mock('src/lib/UI/Home/HomeShell.svelte', () => ({ default: () => { h.homeShown(); return {} } }))
vi.mock('src/lib/ChatScreens/Suggestion.svelte', () => ({ default: () => ({}) }))
vi.mock('src/lib/ChatScreens/ResizeBox.svelte', () => ({ default: () => ({}) }))
vi.mock('src/lib/ChatScreens/TransitionImage.svelte', () => ({ default: () => ({}) }))
vi.mock('src/lib/UI/GUI/SideBarArrow.svelte', () => ({ default: () => ({}) }))
vi.mock('src/lib/Others/ChatList.svelte', () => ({ default: () => ({}) }))
vi.mock('src/lib/Setting/Pages/Module/ModuleChatMenu.svelte', () => ({ default: () => ({}) }))
vi.mock('src/lib/ChatScreens/PartialEditController.svelte', () => ({ default: () => ({}) }))
vi.mock('src/lib/ChatShell/StreamingView.svelte', () => ({ default: () => ({}) }))
// The shell's frame is not under test: its stand-in mounts the real message list in the same flush.
vi.mock('src/lib/ChatShell/ChatShell.svelte', async () => {
    const { default: List } = await import('src/lib/ChatShell/ShellMessageList.svelte')
    const { DBState, selIdState } = await import('src/ts/stores.svelte')
    return {
        default: (anchor: Comment) => {
            const host = document.createElement('main')
            const inner = document.createComment('')
            host.appendChild(inner)
            anchor.before(host)
            const props = {
                get character() { return DBState.db.characters[selIdState.selId] as never },
                host,
            }
            ;(List as unknown as (node: Comment, props: unknown) => void)(inner, props)
            return {}
        },
    }
})

//#endregion

// The parser loads before the stores: the other way round its first effect runs while the stores are half loaded.
import * as parser from 'src/ts/parser/parser.svelte'
import { DBState, DynamicGUI, PlaygroundStore, bookmarkListOpen, hypaV3ModalOpen, selIdState, selectedCharID, settingsOpen, sideBarClosing, sideBarStore } from 'src/ts/stores.svelte'
import ChatScreen from 'src/lib/ChatScreens/ChatScreen.svelte'
import PlainChatList from 'src/lib/ChatScreens/PlainChatList.svelte'
import MemoryModalHost from 'src/lib/Others/MemoryModalHost.svelte'
import { installChatSurface } from 'src/lib/ChatScreens/chatSurface.svelte'
import { clearChatBodyRenderCache } from 'src/lib/ChatScreens/chatBodyRenderCache'
import { loadChatShell } from 'src/lib/ChatScreens/chatShellChunk'
import { setShellEnabled } from 'src/ts/chatShell/shellSwitch.svelte'
import { changeChatTo, chatFoldedState, chatFoldedStateMessageIndex } from 'src/ts/globalApi.svelte'
import { changeChar } from 'src/ts/characters'
import { closePlainChat, openPlainChat } from 'src/ts/plainChat'
import { plainChatTarget } from 'src/ts/chatOpeningState.svelte'
import { alertError, alertSelect, alertConfirm } from 'src/ts/alert'
import { markCharacterForSave } from 'src/ts/storage/characterSaveMarks'
import { startLastCharacterRestore } from 'src/ts/lastCharacterRestore'
import { preLoadChat } from 'src/ts/process/coldstorage.svelte'
import { coldStorageHeader } from 'src/ts/process/coldstorageData'
import { charGridOpen } from 'src/ts/charGridOpen'
import { utilityOpen } from 'src/lib/Utility/utilityGate'
import { ensureRenderer } from 'src/ts/parser/rendererChunk.svelte'
import { draftContentOrphanGate, flushPersistedDrafts } from 'src/ts/draftContentOrphanGate'
import { addRunningReplies, isNativeReplyRunning, resetRunningRepliesForTests, setRunningReplies } from 'src/ts/nativeReply/runningReplies.svelte'
import { installReplyCanceller } from 'src/ts/nativeReply/retireOnDelete'
import { registerWork } from 'src/ts/process/chatOrigin'
import type { WorkHandle } from 'src/ts/process/chatOrigin'
import { dispatchBack } from 'src/ts/backHandlers'
import { language } from 'src/lang'
import type { Database } from 'src/ts/storage/database.svelte'

h.parser = parser
h.database = () => DBState.db
h.selId = () => selIdState.selId

const KEY = 'risutanium.chat.opening'
const SCREENS = ['classic', 'shell'] as const

//#region fixtures

interface TestChat {
    id: string
    name: string
    fmIndex: number
    note: string
    message: Array<{ role: 'user' | 'char', data: string, chatId: string }>
    localLore: never[]
}

function chat(id: string, messages: string[] = [`${id} hi {{user}}`]): TestChat {
    return {
        id,
        name: `name of ${id}`,
        fmIndex: -1,
        note: '',
        message: messages.map((data, i) => ({ role: i % 2 === 0 ? 'user' : 'char', data, chatId: `${id}-m${i}` })),
        localLore: [],
    }
}

function person(chaId: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        chaId,
        type: 'character',
        name: chaId,
        image: '',
        ttsMode: 'none',
        viewScreen: 'none',
        inlayViewScreen: false,
        chatPage: 0,
        firstMessage: `greeting of ${chaId} {{user}}`,
        alternateGreetings: [],
        creatorNotes: '',
        desc: '',
        chats: [chat(`${chaId}-1`), chat(`${chaId}-2`)],
        globalLore: [],
        triggerscript: [],
        customscript: [],
        additionalAssets: [],
        modules: [],
        defaultVariables: '',
        ...extra,
    }
}

/** A card with everything that would run at a normal open: background, regex, Lua, display trigger, translation. */
function busyCard(): Record<string, unknown> {
    return person('A', {
        firstMessage: 'BOOM greeting',
        backgroundHTML: '<div>background {{user}}</div>',
        customscript: [{ comment: '', in: 'hi', out: 'hello', type: 'editdisplay' }],
        triggerscript: [{ comment: '', type: 'display', conditions: [], effect: [{ type: 'triggerlua', code: 'return 1' }] }],
        chats: [chat('A-1', ['one hi', 'two hi', 'three hi']), chat('A-2')],
    })
}

function database(characters: unknown[], extra: Record<string, unknown> = {}): Database {
    return {
        username: 'User', userIcon: '', autoTranslate: false, showTranslationLoading: false,
        translatorType: 'x', legacyTranslation: true, autoScrollToNewMessage: false, alwaysScrollToNewMessage: false,
        chatLoadInitialPages: 5, chatLoadAdditionalPages: 2, theme: '', guiHTML: '', useLegacyCBS: false,
        askRemoval: false, instantRemove: false, requestInfoInsideChat: false, clickToEdit: false, zoomsize: 100,
        lineHeight: 1.25, iconsize: 100, roundIcons: false, useAdvancedEditor: false, swipe: false,
        showFirstMessagePages: false, enableBookmark: true, streamingDisplayOptimizationMode: 'off',
        textScreenColor: '', textBorder: false, textScreenRounded: false, textScreenBorder: '', customBackground: '',
        classicMaxWidth: false, waifuWidth: 100, waifuWidth2: 100, didFirstSetup: true, botSettingAtStart: false,
        modules: [], enabledModules: [], moduleIntergration: '', templateDefaultVariables: '', globalChatVariables: {},
        personas: [{ name: 'P', note: '', icon: '', personaPrompt: '' }], selectedPersona: 0,
        presetRegex: [], botPresets: [], loadouts: [], plugins: [], pluginCustomStorage: {},
        characterOrder: [], formatversion: 5,
        characters,
        ...extra,
    } as unknown as Database
}

const mark = (chaId: string, chatId: string): string => JSON.stringify([{ chaId, chatId }])

async function settle(): Promise<void> {
    flushSync()
    for (let i = 0; i < 5; i++) {
        await tick()
        await new Promise((resolve) => setTimeout(resolve, 10))
    }
    flushSync()
}

const view = (): HTMLElement | null => document.querySelector('[data-part="plain-chat"]')
const texts = (): string[] => Array.from(document.querySelectorAll('[data-part="plain-chat-text"]')).map((el) => el.textContent ?? '')
const articles = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('[data-part="plain-chat-message"]'))

function button(text: string, root: ParentNode = document): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll('button')).find((el) => el.textContent?.trim() === text)
    expect(found, `a button "${text}"`).toBeDefined()
    return found!
}

const buttonIfAny = (text: string, root: ParentNode): HTMLButtonElement | undefined =>
    Array.from(root.querySelectorAll('button')).find((el) => el.textContent?.trim() === text)

const edit = () => language.settingsShellHkActions.edit
const remove = () => language.settingsShellHkActions.remove

/** Opens the editor of message `at` of the view and types `text`. */
async function type(at: number, text: string): Promise<HTMLTextAreaElement> {
    button(edit(), articles()[at]).click()
    await settle()
    const area = articles()[at].querySelector('textarea')!
    area.value = text
    area.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    return area
}

const editor = (): HTMLTextAreaElement | null => view()?.querySelector('textarea') ?? null

const list = (): HTMLElement | null => document.querySelector('[data-part="plain-chat-list"]')
const listNames = (): string[] => Array.from(list()!.querySelectorAll('button')).map((el) => el.textContent?.trim() ?? '')

async function openList(): Promise<void> {
    button(language.chatList).click()
    await settle()
}

async function choose(name: string): Promise<void> {
    button(name, list()!).click()
    await settle()
}

const handles: WorkHandle[] = []

/** A real reply registration of a chat, whose stop ends it as a send that returns does. */
function reply(chaId: string, chatId: string) {
    const stop = vi.fn<() => void>()
    const handle = registerWork({ chaId, chatId }, () => { stop(); handle.end() }, 'reply')
    handles.push(handle)
    return stop
}

const stopButton = (): HTMLButtonElement | undefined => buttonIfAny(language.chatShellStop, view()!)

let screen: ReturnType<typeof mount> | undefined
let stopPanel: (() => void) | undefined

/** The sidebar's part of the page: the real list in a panel surface, present while the view has a target. */
function mountPanel(): void {
    stopPanel?.()
    const host = document.createElement('div')
    host.setAttribute('data-panel-surface', '')
    document.body.appendChild(host)
    const props = $state({ chaId: '', chatId: '' })
    stopPanel = $effect.root(() => {
        const open = $derived(plainChatTarget() !== null)
        $effect(() => {
            const target = plainChatTarget()
            if (target) {
                props.chaId = target.chaId
                props.chatId = target.chatId
            }
        })
        $effect(() => {
            if (!open) {
                return
            }
            const app = mount(PlainChatList, { target: host, props })
            return () => { void unmount(app) }
        })
    })
}

async function home(kind: typeof SCREENS[number], characters: unknown[], extra: Record<string, unknown> = {}): Promise<void> {
    setShellEnabled(kind === 'shell')
    DBState.db = database(characters, extra)
    selectedCharID.set(-1)
    const target = document.createElement('div')
    document.body.appendChild(target)
    screen = mount(ChatScreen, { target })
    mountPanel()
    await settle()
}

async function show(kind: typeof SCREENS[number], characters: unknown[], extra: Record<string, unknown> = {}, chatId = 'A-1'): Promise<void> {
    await home(kind, characters, extra)
    openPlainChat('A', chatId)
    await settle()
    expect(view()).not.toBeNull()
}

const live = (index = 0) => DBState.db.characters[index] as unknown as { chaId: string, chatPage: number, chats: TestChat[] }

beforeAll(async () => {
    installChatSurface()
    await ensureRenderer()
    await loadChatShell()
    await startLastCharacterRestore(undefined, { launchClaimed: true })
}, 60000)

beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
    vi.stubGlobal('IntersectionObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} })
    window.innerWidth = 1024
    vi.spyOn(console, 'log').mockImplementation(() => {})
    localStorage.clear()
    h.coldRead = 'error'
    h.coldUnit = { status: 'missing' }
    h.parserWork = 0
    h.calls.length = 0
    h.throwOn = null
    h.homeShown.mockClear()
    h.translate.mockClear()
    vi.mocked(alertSelect).mockReset()
    vi.mocked(alertError).mockClear()
    vi.mocked(markCharacterForSave).mockClear()
    draftContentOrphanGate.clear()
    clearChatBodyRenderCache()
})

const sidebarAtStart = { narrow: get(DynamicGUI), open: get(sideBarStore) }

afterEach(async () => {
    closePlainChat()
    DynamicGUI.set(sidebarAtStart.narrow)
    sideBarStore.set(sidebarAtStart.open)
    sideBarClosing.set(false)
    selectedCharID.set(-1)
    if (screen) {
        await unmount(screen).catch(() => {})
    }
    screen = undefined
    stopPanel?.()
    stopPanel = undefined
    document.body.replaceChildren()
    settingsOpen.set(false)
    PlaygroundStore.set(0)
    charGridOpen.set(false)
    utilityOpen.set(false)
    hypaV3ModalOpen.set(false)
    bookmarkListOpen.set(false)
    chatFoldedState.data = null
    for (const handle of handles.splice(0)) {
        handle.end()
    }
    installReplyCanceller(null)
    resetRunningRepliesForTests()
    await settle()
    vi.restoreAllMocks()
})

//#endregion

describe('U: what the view shows', () => {
    test('the header starts clear of the floating sidebar arrow', async () => {
        await show('classic', [person('A', { chats: [chat('A-1')] })])

        // pl-14 = 56 px, past the arrow's 48 px width
        expect(view()!.querySelector('header')!.className).toContain('pl-14')
    })

    test.each([
        ['narrow, open', { narrow: true, open: true, closing: false }, false],
        ['narrow, closing already', { narrow: true, open: true, closing: true }, true],
        ['wide, open', { narrow: false, open: true, closing: false }, true],
    ])('the sidebar when the view opens: %s', async (_name, sidebar, openAfter) => {
        await home('classic', [person('A', { chats: [chat('A-1')] })])
        DynamicGUI.set(sidebar.narrow)
        sideBarStore.set(sidebar.open)
        sideBarClosing.set(sidebar.closing)

        openPlainChat('A', 'A-1')
        await settle()

        expect(view()).not.toBeNull()
        expect(get(sideBarStore)).toBe(openAfter)
    })

    test('a sidebar opened over the view stays open, and opening the same chat again closes it', async () => {
        DynamicGUI.set(true)
        await show('classic', [person('A', { chats: [chat('A-1')] })])
        const target = plainChatTarget()!

        sideBarStore.set(true)
        await settle()
        expect(get(sideBarStore)).toBe(true)

        openPlainChat(target.chaId, target.chatId)
        await settle()
        expect(get(sideBarStore)).toBe(false)
    })

    test.each([
        ['a sidebar over the view', { narrow: true, open: true }, true],
        ['no sidebar', { narrow: true, open: false }, false],
        ['a docked sidebar', { narrow: false, open: true }, false],
    ])('Back with %s', async (_name, sidebar, viewStays) => {
        await show('classic', [person('A', { chats: [chat('A-1')] })])
        DynamicGUI.set(sidebar.narrow)
        sideBarStore.set(sidebar.open)

        dispatchBack()
        await settle()

        expect(plainChatTarget() !== null).toBe(viewStays)
    })

    test('raw text as written, newest last, no element from it, the names in the header', async () => {
        const raw = '{{user}} <script>alert(1)</script>\n  **kept**'
        await show('classic', [person('A', { chats: [chat('A-1', ['first', raw])] })])

        expect(texts()).toEqual(['greeting of A {{user}}', 'first', raw])
        expect(view()!.querySelector('script')).toBeNull()
        expect(view()!.querySelector('strong')).toBeNull()
        expect(view()!.querySelector('header')!.textContent).toContain('name of A-1')
        expect(view()!.querySelector('header')!.textContent).toContain(language.plainChatLabel)
        expect(view()!.querySelector('h1')!.textContent).toBe('A')
        expect(document.activeElement).toBe(view()!.querySelector('h1'))
    })

    test('the first page only, then Load More, then the greeting the chat names, which has Copy alone', async () => {
        const messages = Array.from({ length: 7 }, (_, i) => `m${i}`)
        const stored = chat('A-1', messages)
        stored.fmIndex = 0
        await show('classic', [person('A', { alternateGreetings: ['the alternate'], chats: [stored] })])

        expect(texts()).toEqual(messages.slice(2))
        button(language.loadMore).click()
        await settle()
        expect(texts()).toEqual(['the alternate', ...messages])

        const greeting = view()!.querySelector<HTMLElement>('[data-part="plain-chat-greeting"]')!
        expect(Array.from(greeting.querySelectorAll('button')).map((el) => el.textContent?.trim())).toEqual([language.settingsShellHkActions.copy])
    })

    test('a group chat shows no greeting', async () => {
        await show('classic', [person('A', { type: 'group', characters: [], chats: [chat('A-1', ['only'])] })])
        expect(view()!.querySelector('[data-part="plain-chat-greeting"]')).toBeNull()
        expect(texts()).toEqual(['only'])
    })

    test('Copy puts the raw text on the clipboard', async () => {
        const writeText = vi.fn(async () => {})
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
        await show('classic', [person('A', { chats: [chat('A-1', ['{{raw}}'])] })])

        button(language.settingsShellHkActions.copy, articles()[0]).click()
        await settle()

        expect(writeText).toHaveBeenCalledWith('{{raw}}')
        expect(view()!.textContent).toContain(language.copied)
    })
})

describe('R T11, T17: the answer "Open as plain text"', () => {
    test('from a character picked at Home', async () => {
        await home('classic', [person('A')])
        localStorage.setItem(KEY, mark('A', 'A-1'))
        vi.mocked(alertSelect).mockResolvedValue('0')

        await changeChar(0)
        await settle()

        expect(view()).not.toBeNull()
        expect(texts()).toContain('A-1 hi {{user}}')
        expect(get(selectedCharID)).toBe(-1)
        expect(localStorage.getItem(KEY)).toBe(mark('A', 'A-1'))
    })

    test('from another chat of the open character', async () => {
        await home('classic', [person('A')])
        selectedCharID.set(0)
        await settle()
        localStorage.setItem(KEY, mark('A', 'A-2'))
        vi.mocked(alertSelect).mockResolvedValue('0')

        changeChatTo(1)
        await settle()

        expect(view()!.querySelector('header')!.textContent).toContain('name of A-2')
        expect(live().chatPage).toBe(0)
    })

    test('T8: a plain open leaves an earlier entry in place', async () => {
        localStorage.setItem(KEY, mark('A', 'A-1'))
        await show('classic', [person('A')])
        await new Promise((resolve) => setTimeout(resolve, 1150))
        expect(localStorage.getItem(KEY)).toBe(mark('A', 'A-1'))
    })
})

describe('U T18: nothing of the card runs while the view is used', () => {
    const card = { autoTranslate: true, translator: 'ko', translatorType: 'x' }

    test.each(SCREENS)('control: a normal open of the same card calls them (%s)', async (kind) => {
        await home(kind, [busyCard()], card)
        h.calls.length = 0
        selectedCharID.set(0)
        await settle()
        await settle()

        expect(h.calls).toContain('risuChatParser')
        expect(h.calls).toContain('ParseMarkdown')
        expect(h.calls).toContain('runTrigger')
        expect(h.calls).toContain('runLuaEditTrigger')
        expect(h.translate).toHaveBeenCalled()
        expect(h.parserWork).toBeGreaterThan(0)
    })

    test.each(SCREENS)('open, copy, edit, delete, the list, New Chat, Stop and close call none of them (%s)', async (kind) => {
        h.throwOn = 'BOOM'
        await home(kind, [busyCard()], card)
        h.calls.length = 0
        h.parserWork = 0

        openPlainChat('A', 'A-1')
        await settle()
        button(language.settingsShellHkActions.copy, articles()[0]).click()
        await type(0, 'edited hi')
        button(language.messageEditSave, articles()[0]).click()
        await settle()
        button(remove(), articles()[1]).click()
        await settle()
        await choose('name of A-2')
        await choose('name of A-1')
        button(language.newChat, list()!).click()
        await settle()
        expect(texts()).toEqual(['BOOM greeting'])
        reply('A', plainChatTarget()!.chatId)
        await settle()
        stopButton()!.click()
        await settle()
        button(language.uiCommon.close).click()
        await settle()

        expect(live().chats.find((c) => c.id === 'A-1')!.message.map((m) => m.data)).toEqual(['edited hi', 'three hi'])
        expect(view()).toBeNull()
        expect(h.calls).toEqual([])
        expect(h.translate).not.toHaveBeenCalled()
        expect(h.parserWork).toBe(0)
    })
})

describe('U T19: a plain open changes no stored data', () => {
    test('open, a choice of another chat and close leave the database as it was, with no save mark', async () => {
        await home('classic', [person('A'), person('B')])
        const before = JSON.stringify($state.snapshot(DBState.db))

        openPlainChat('A', 'A-2')
        await settle()
        await choose('name of A-1')
        await choose('name of A-2')
        openPlainChat('B', 'B-2')
        await settle()
        button(language.uiCommon.close).click()
        await settle()

        expect(JSON.stringify($state.snapshot(DBState.db))).toBe(before)
        expect(markCharacterForSave).not.toHaveBeenCalled()
    })
})

describe('U: every way the view ends', () => {
    const ends: Array<[string, () => void]> = [
        ['close', () => button(language.uiCommon.close).click()],
        ['Back', () => { expect(dispatchBack()).toBe(true) }],
        ['a character selected', () => selectedCharID.set(1)],
        ['the grid', () => charGridOpen.set(true)],
        ['Playground', () => PlaygroundStore.set(1)],
        ['the Utility screen', () => utilityOpen.set(true)],
        ['the chat removed', () => { live().chats.splice(0, 1) }],
        ['the character removed', () => { DBState.db.characters.splice(0, 1) }],
    ]

    test.each(ends)('%s', async (_name, end) => {
        await show('classic', [person('A'), person('B')])

        end()
        await settle()

        expect(plainChatTarget()).toBeNull()
        expect(view()).toBeNull()
    })

    test('openPlainChat from the Utility screen shows the view, and Close leads Home', async () => {
        await home('classic', [person('A')])
        utilityOpen.set(true)
        PlaygroundStore.set(1)
        charGridOpen.set(true)

        openPlainChat('A', 'A-1')
        await settle()

        expect(view()).not.toBeNull()
        expect([get(utilityOpen), get(PlaygroundStore), get(charGridOpen)]).toEqual([false, 0, false])
        h.homeShown.mockClear()
        button(language.uiCommon.close).click()
        await settle()
        expect(h.homeShown).toHaveBeenCalled()
    })
})

describe('U T44: the dialogs that read the selected chat close before the view opens', () => {
    test('the memory dialog and the bookmark list, from an open chat', async () => {
        await home('classic', [person('A')], { hypaV3: true, hypaV3Presets: [{ name: 'p', settings: {} }], hypaV3PresetId: 0 })
        selectedCharID.set(0)
        await settle()
        const host = document.createElement('div')
        document.body.appendChild(host)
        let dialog: ReturnType<typeof mount> | undefined
        const stop = hypaV3ModalOpen.subscribe((open) => {
            if (open && !dialog) {
                dialog = mount(MemoryModalHost, { target: host })
            } else if (!open && dialog) {
                void unmount(dialog)
                dialog = undefined
            }
        })
        hypaV3ModalOpen.set(true)
        bookmarkListOpen.set(true)
        await settle()
        expect(host.textContent).not.toBe('')

        openPlainChat('A', 'A-1')
        await settle()
        stop()

        expect([get(hypaV3ModalOpen), get(bookmarkListOpen)]).toEqual([false, false])
        expect(dialog).toBeUndefined()
        expect(view()).not.toBeNull()
    })
})

describe('U T24: an archived chat in the view', () => {
    test('asks for the restore of an unselected owner and shows the notice of a failed one', async () => {
        h.coldRead = 'missing'
        const archived = chat('A-1', [coldStorageHeader + 'unit-x'])
        await show('classic', [person('A', { chats: [archived] })])

        expect(preLoadChat).toHaveBeenCalledWith(0, 0, { unselected: true })
        expect(view()!.textContent).toContain(language.errors.coldStorageChatDataMissing('unit-x'))
        expect(texts().join('')).not.toContain(coldStorageHeader)
    })
})

describe('U T30: "Open normally"', () => {
    test('moves the page to the shown chat, marks the owner and opens it without a question', async () => {
        await home('classic', [person('A')])
        openPlainChat('A', 'A-2')
        await settle()
        localStorage.setItem(KEY, mark('A', 'A-2'))

        button(language.plainChatOpenNormally).click()
        await settle()

        expect(alertSelect).not.toHaveBeenCalled()
        expect(get(selectedCharID)).toBe(0)
        expect(live().chatPage).toBe(1)
        expect(markCharacterForSave).toHaveBeenCalled()
        expect(plainChatTarget()).toBeNull()
        expect(view()).toBeNull()
    })
})

describe('U T21: edit and delete on the unselected owner', () => {
    test('Save writes the message, drops the interrupted note and marks the owner', async () => {
        const stored = chat('A-1', ['old', 'reply'])
        ;(stored.message[0] as { interrupted?: unknown }).interrupted = 'x'
        await show('classic', [person('A', { chats: [stored] })])

        await type(0, 'new')
        button(language.messageEditSave, articles()[0]).click()
        await settle()

        expect(live().chats[0].message[0].data).toBe('new')
        expect('interrupted' in live().chats[0].message[0]).toBe(false)
        expect(markCharacterForSave).toHaveBeenCalledWith('A')
        expect(alertError).not.toHaveBeenCalled()
    })

    test('Delete removes the message and marks the owner', async () => {
        await show('classic', [person('A', { chats: [chat('A-1', ['gone', 'stays'])] })])
        button(remove(), articles()[0]).click()
        await settle()
        expect(live().chats[0].message.map((m) => m.data)).toEqual(['stays'])
        expect(markCharacterForSave).toHaveBeenCalledWith('A', expect.anything())
    })

    const refusals: Array<[string, () => void]> = [
        ['the message is gone', () => { live().chats[0].message.splice(0, 1) }],
        ['a reply is running', () => addRunningReplies([{ key: 'r1', target: { chaId: 'A', chatId: 'A-1', name: 'A' } }])],
    ]

    test.each(refusals)('Save when %s writes nothing, says so and keeps the draft', async (_name, change) => {
        await show('classic', [person('A', { chats: [chat('A-1', ['old', 'reply'])] })])
        await type(0, 'typed')
        const save = button(language.messageEditSave, articles()[0])

        change()
        save.click()
        await settle()

        expect(alertError).toHaveBeenCalledWith(language.chatShellEditNotSaved)
        expect(markCharacterForSave).not.toHaveBeenCalled()
        expect(live().chats[0].message.map((m) => m.data)).not.toContain('typed')
        expect(JSON.stringify($state.snapshot(DBState.db.chatDrafts))).toContain('typed')
    })

    test('while a reply runs the view says so and Edit and Delete are off', async () => {
        await show('classic', [person('A')])
        expect(button(edit(), articles()[0]).disabled).toBe(false)

        addRunningReplies([{ key: 'r1', target: { chaId: 'A', chatId: 'A-1', name: 'A' } }])
        await settle()

        expect(view()!.textContent).toContain(language.chatWritingBadge)
        expect(button(edit(), articles()[0]).disabled).toBe(true)
        expect(button(remove(), articles()[0]).disabled).toBe(true)

        setRunningReplies([])
        await settle()
        expect(view()!.textContent).not.toContain(language.chatWritingBadge)
        expect(button(edit(), articles()[0]).disabled).toBe(false)
    })
})

describe('U T22: typed text survives every way out', () => {
    const exits: Array<[string, () => unknown]> = [
        ['Back', () => dispatchBack()],
        ['a selection', () => selectedCharID.set(1)],
        ['"Open normally"', () => button(language.plainChatOpenNormally).click()],
        ['another chat chosen', () => choose('name of A-2')],
        ['unmount', () => { const gone = screen!; screen = undefined; return unmount(gone) }],
        // The draft step of the page-hide handler that the app installs at boot.
        ['page hide', () => flushPersistedDrafts()],
    ]

    test.each(exits)('%s: no question, the draft is stored, and Edit restores it in the view', async (_name, leave) => {
        await show('classic', [person('A'), person('B')])
        await type(0, 'half typed')

        await leave()
        await settle()

        expect(alertConfirm).not.toHaveBeenCalled()
        expect(JSON.stringify($state.snapshot(DBState.db.chatDrafts))).toContain('half typed')

        if (!screen) {
            await home('classic', [person('A'), person('B')], { chatDrafts: $state.snapshot(DBState.db.chatDrafts) })
        }
        selectedCharID.set(-1)
        openPlainChat('A', 'A-1')
        await settle()
        if (!editor()) {
            button(edit(), articles()[0]).click()
            await settle()
        }
        expect(editor()!.value).toBe('half typed')
    })

    test.each(SCREENS)('the draft left in the view is offered by the normal editor, and the reverse (%s)', async (kind) => {
        await home(kind, [person('A')], { clickToEdit: true })
        openPlainChat('A', 'A-1')
        await settle()
        await type(0, 'from the view')
        button(language.uiCommon.close).click()
        await settle()

        selectedCharID.set(0)
        await settle()
        const startNormal = async (): Promise<HTMLTextAreaElement> => {
            if (kind === 'classic') {
                const row = document.querySelector<HTMLElement>('[data-chat-index="0"]')!
                row.querySelector<HTMLButtonElement>('.button-icon-edit')!.click()
            } else {
                document.querySelector<HTMLElement>('[data-chat-index="0"] [data-part="chat-message-body"]')!.click()
            }
            await settle()
            return document.querySelector<HTMLTextAreaElement>('[data-chat-index="0"] textarea')!
        }
        const normal = await startNormal()
        expect(normal.value).toBe('from the view')
        expect(document.querySelector('[data-chat-index="0"]')!.textContent).toContain(language.draftRestored)

        normal.value = 'from the chat'
        normal.dispatchEvent(new Event('input', { bubbles: true }))
        await settle()
        openPlainChat('A', 'A-1')
        await settle()
        button(edit(), articles()[0]).click()
        await settle()

        expect(editor()!.value).toBe('from the chat')
        expect(view()!.textContent).toContain(language.draftRestored)
    })
})

describe('R: a fold in place when nothing or another character is selected', () => {
    async function folded(): Promise<void> {
        await home('classic', [person('A'), person('B')])
        selectedCharID.set(0)
        await settle()
        chatFoldedState.data = { targetCharacterId: 'A', targetChatId: 'A-1', targetMessageId: 'A-1-m0' }
        await settle()
        expect(chatFoldedStateMessageIndex.index).toBe(0)
        h.homeShown.mockClear()
    }

    test('openPlainChat: nothing thrown, the fold is gone, the view is shown', async () => {
        await folded()

        openPlainChat('A', 'A-1')
        await settle()

        expect(chatFoldedState.data).toBeNull()
        expect(chatFoldedStateMessageIndex.index).toBe(-1)
        expect(view()).not.toBeNull()
    })

    test('Home: nothing thrown, the fold is gone, Home is shown', async () => {
        await folded()

        selectedCharID.set(-1)
        await settle()

        expect(chatFoldedState.data).toBeNull()
        expect(chatFoldedStateMessageIndex.index).toBe(-1)
        expect(h.homeShown).toHaveBeenCalled()
    })

    test('another character: nothing thrown, the fold is gone', async () => {
        await folded()

        selectedCharID.set(1)
        await settle()

        expect(chatFoldedState.data).toBeNull()
        expect(chatFoldedStateMessageIndex.index).toBe(-1)
    })

    test('a selected character without the chat its page names: the fold ends', async () => {
        await folded()
        // The chat screen is left out: it cannot draw a page that names no chat.
        await unmount(screen!)
        screen = undefined

        live().chatPage = 9
        await settle()

        expect(chatFoldedState.data).toBeNull()
        expect(chatFoldedStateMessageIndex.index).toBe(-1)
    })
})

describe('U: the chat list beside the view', () => {
    const three = () => person('A', { chatPage: 1, chats: [chat('A-1'), chat('A-2'), chat('A-3')] })

    test.each(SCREENS)('New Chat first, then the chats in list order, the shown one current (%s)', async (kind) => {
        await show(kind, [three()], {}, 'A-2')

        expect(listNames()).toEqual([language.newChat, 'name of A-1', 'name of A-2', 'name of A-3'])
        expect(Array.from(list()!.querySelectorAll('[aria-current]')).map((el) => [el.textContent?.trim(), el.getAttribute('aria-current')])).toEqual([['name of A-2', 'true']])
        expect(texts()).toContain('A-2 hi {{user}}')
    })

    test.each(SCREENS)('R: the Chat List button opens the sidebar and moves focus into the list (%s)', async (kind) => {
        DynamicGUI.set(true)
        await show(kind, [three()])
        const toggle = button(language.chatList)
        expect(toggle.getAttribute('aria-expanded')).toBe('false')

        sideBarClosing.set(true)
        toggle.focus()
        await openList()

        expect(get(sideBarStore)).toBe(true)
        expect(get(sideBarClosing)).toBe(false)
        expect(toggle.getAttribute('aria-expanded')).toBe('true')
        expect(document.activeElement).toBe(list()!.querySelector('h2'))
        expect(texts()).toContain('A-1 hi {{user}}')
    })

    test('R: beside a docked sidebar the button is not there, and it is while the sidebar is closed', async () => {
        DynamicGUI.set(false)
        sideBarStore.set(false)
        await show('classic', [three()])
        expect(buttonIfAny(language.chatList, view()!)).toBeDefined()

        await openList()

        expect(get(sideBarStore)).toBe(true)
        expect(buttonIfAny(language.chatList, view()!)).toBeUndefined()
        expect(document.activeElement).toBe(list()!.querySelector('h2'))

        sideBarStore.set(false)
        await settle()
        expect(buttonIfAny(language.chatList, view()!)).toBeDefined()
    })

    test.each([
        ['in the sidebar', () => list()!.querySelector('h2')!, true],
        ['on the body', () => document.body, true],
        ['on a button of the view', () => button(language.plainChatOpenNormally), false],
    ])('a sidebar that closes with focus %s', async (_name, where, toHeading) => {
        DynamicGUI.set(true)
        await show('classic', [three()])
        sideBarStore.set(true)
        await settle()
        const held = where()
        if (held === document.body) {
            (document.activeElement as HTMLElement).blur()
        } else {
            held.focus()
        }
        expect(document.activeElement).toBe(held)

        sideBarStore.set(false)
        await settle()

        expect(document.activeElement).toBe(toHeading ? view()!.querySelector('h1') : held)
    })

    test('a sidebar that closes leaves focus in an editor', async () => {
        DynamicGUI.set(true)
        await show('classic', [three()])
        const area = await type(0, 'typing')
        sideBarStore.set(true)
        await settle()
        area.focus()

        sideBarStore.set(false)
        await settle()

        expect(document.activeElement).toBe(area)
    })

    test('choosing a chat shows it as plain text, writes nothing and selects nothing', async () => {
        await show('classic', [three()])
        const before = JSON.stringify($state.snapshot(DBState.db))

        await choose('name of A-3')

        expect(plainChatTarget()).toEqual({ chaId: 'A', chatId: 'A-3' })
        expect(texts()).toContain('A-3 hi {{user}}')
        expect(get(selectedCharID)).toBe(-1)
        expect(JSON.stringify($state.snapshot(DBState.db))).toBe(before)
        expect(markCharacterForSave).not.toHaveBeenCalled()
        expect(alertSelect).not.toHaveBeenCalled()
    })

    test('choosing the shown chat closes a covering sidebar and gives the view the focus', async () => {
        DynamicGUI.set(true)
        await show('classic', [three()])
        sideBarStore.set(true)
        await settle()

        await choose('name of A-1')

        expect(get(sideBarStore)).toBe(false)
        expect(plainChatTarget()).toEqual({ chaId: 'A', chatId: 'A-1' })
        expect(document.activeElement).toBe(view()!.querySelector('h1'))
    })

    test('choosing the shown chat beside a docked sidebar gives the view the focus', async () => {
        DynamicGUI.set(false)
        await show('classic', [three()])
        sideBarStore.set(true)
        await settle()
        button('name of A-1', list()!).focus()

        await choose('name of A-1')

        expect(get(sideBarStore)).toBe(true)
        expect(document.activeElement).toBe(view()!.querySelector('h1'))
    })
})

describe('R: Back and Close return to where the user came from', () => {
    const origin = () => person('A', { chatPage: 1, lastInteraction: 5, chats: [chat('A-1'), chat('A-2'), chat('A-3')] })
    const EXITS: Array<[string, () => void]> = [
        ['Back', () => { expect(dispatchBack()).toBe(true) }],
        ['Close', () => button(language.uiCommon.close).click()],
    ]
    const BOTH = SCREENS.flatMap((kind) => EXITS.map(([name, exit]) => [kind, name, exit] as const))

    /** Character A open on its second chat, then the view on `chatId`. */
    async function fromChat(kind: typeof SCREENS[number], characters: unknown[], chaId = 'A', chatId = 'A-1'): Promise<void> {
        sideBarStore.set(false)
        await home(kind, characters)
        selectedCharID.set(0)
        await settle()
        openPlainChat(chaId, chatId)
        await settle()
        expect(view()).not.toBeNull()
        vi.mocked(alertSelect).mockClear()
        h.homeShown.mockClear()
    }

    function expectReturned(): void {
        expect(plainChatTarget()).toBeNull()
        expect(view()).toBeNull()
        expect(get(selectedCharID)).toBe(0)
        expect(live().chats[live().chatPage].id).toBe('A-2')
        expect(alertSelect).not.toHaveBeenCalled()
        expect((DBState.db.characters[0] as { lastInteraction?: number }).lastInteraction).toBe(5)
    }

    function expectHome(): void {
        expect(plainChatTarget()).toBeNull()
        expect(get(selectedCharID)).toBe(-1)
        expect(h.homeShown).toHaveBeenCalled()
        expect(alertSelect).not.toHaveBeenCalled()
    }

    test.each(BOTH)('%s screen, %s: the chat that was open', async (kind, _name, exit) => {
        await fromChat(kind, [origin()])

        exit()
        await settle()

        expectReturned()
    })

    test.each(BOTH)('%s screen, %s: after choosing another chat', async (kind, _name, exit) => {
        await fromChat(kind, [origin()])
        await choose('name of A-3')

        exit()
        await settle()

        expectReturned()
    })

    test.each(BOTH)('%s screen, %s: after New Chat', async (kind, _name, exit) => {
        await fromChat(kind, [origin()])
        button(language.newChat, list()!).click()
        await settle()

        exit()
        await settle()

        expectReturned()
    })

    test.each(EXITS)('%s: the chat that was open, though the page now names another', async (_name, exit) => {
        await fromChat('classic', [origin()])
        live().chatPage = 2

        exit()
        await settle()

        expectReturned()
    })

    test.each(EXITS)('%s: the chat of another character', async (_name, exit) => {
        await fromChat('classic', [origin(), person('B')], 'B', 'B-2')

        exit()
        await settle()

        expectReturned()
    })

    test.each(EXITS)('%s: a view entered from Home goes Home', async (_name, exit) => {
        await show('classic', [origin()])
        h.homeShown.mockClear()

        exit()
        await settle()

        expectHome()
    })

    test.each(EXITS)('%s: an origin that did not finish opening goes Home without a question', async (_name, exit) => {
        await fromChat('classic', [origin()])
        localStorage.setItem(KEY, mark('A', 'A-2'))

        exit()
        await settle()

        expectHome()
    })

    test.each(EXITS)('%s: an origin chat that is gone goes Home', async (_name, exit) => {
        await fromChat('classic', [origin()])
        live().chats.splice(1, 1)

        exit()
        await settle()

        expectHome()
    })

    test.each(EXITS)('%s: an origin character that is gone goes Home', async (_name, exit) => {
        await fromChat('classic', [origin(), person('B')], 'B', 'B-1')
        DBState.db.characters.splice(0, 1)
        await settle()

        exit()
        await settle()

        expectHome()
    })

    /** Character A leaves memory: its slot holds a placeholder with one chat under an id of its own. */
    async function archiveOrigin(): Promise<void> {
        DBState.db.characters[0] = person('A', {
            chats: [chat('A-placeholder', [])],
            coldstorage: 'unit-A',
            coldVersion: 3,
            lastInteraction: 5,
        }) as unknown as Database['characters'][number]
        await settle()
        expect(view()).not.toBeNull()
    }

    /** The unit holds A with its page on the first chat, so A-2 is opened only if it is named. */
    const storedUnit = () => ({ status: 'ok' as const, value: { character: { ...origin(), chatPage: 0 } } })

    test.each(BOTH)('%s screen, %s: an origin archived meanwhile is restored on the chat that was open', async (kind, _name, exit) => {
        await fromChat(kind, [origin(), person('B')], 'B', 'B-2')
        await archiveOrigin()
        h.coldUnit = storedUnit()

        exit()
        await settle()

        expectReturned()
    })

    test.each(EXITS)('%s: an archived origin that did not finish opening goes Home without a question', async (_name, exit) => {
        await fromChat('classic', [origin(), person('B')], 'B', 'B-2')
        await archiveOrigin()
        h.coldUnit = storedUnit()
        localStorage.setItem(KEY, mark('A', 'A-2'))

        exit()
        await settle()

        expectHome()
        expect(live().chats.map((c) => c.id)).toEqual(['A-1', 'A-2', 'A-3'])
    })

    test.each(EXITS)('%s: an archived origin that cannot be restored goes Home', async (_name, exit) => {
        await fromChat('classic', [origin(), person('B')], 'B', 'B-2')
        await archiveOrigin()

        exit()
        await settle()

        expectHome()
        expect(alertError).toHaveBeenCalledTimes(1)
        expect(live().chats.map((c) => c.id)).toEqual(['A-placeholder'])
    })
})

describe('U T31: New Chat beside the view', () => {
    test.each(SCREENS)('the new chat is in the list, shown as plain text, and the page names the former chat (%s)', async (kind) => {
        await show(kind, [person('A', { chatPage: 1 })])

        button(language.newChat, list()!).click()
        await settle()

        const chats = live().chats
        expect(chats.map((c) => c.id).slice(1)).toEqual(['A-1', 'A-2'])
        expect(chats[live().chatPage].id).toBe('A-2')
        expect(plainChatTarget()).toEqual({ chaId: 'A', chatId: chats[0].id })
        expect(markCharacterForSave).toHaveBeenCalledWith('A', chats[0])
        expect(get(selectedCharID)).toBe(-1)
        expect(texts()).toEqual(['greeting of A {{user}}'])
        expect(listNames()).toEqual([language.newChat, chats[0].name, 'name of A-1', 'name of A-2'])
    })

    test('a group\'s new chat carries its members\' greetings', async () => {
        await show('classic', [person('A', { type: 'group', characters: ['M'] }), person('M')])

        button(language.newChat, list()!).click()
        await settle()

        expect(live().chats).toHaveLength(3)
        expect(texts()).toEqual(['greeting of M {{user}}'])
    })
})

describe('U T32: Stop in the view', () => {
    test('stops the shown chat\'s own reply only, then Edit works', async () => {
        await show('classic', [person('A'), person('B')])
        expect(stopButton()).toBeUndefined()
        const own = reply('A', 'A-1')
        const otherChat = reply('A', 'A-2')
        const otherCharacter = reply('B', 'B-1')
        await settle()
        expect(view()!.textContent).toContain(language.chatWritingBadge)
        expect(button(edit(), articles()[0]).disabled).toBe(true)
        expect(button(remove(), articles()[0]).disabled).toBe(true)

        stopButton()!.click()
        await settle()

        expect(own).toHaveBeenCalledTimes(1)
        expect(otherChat).not.toHaveBeenCalled()
        expect(otherCharacter).not.toHaveBeenCalled()
        expect(stopButton()).toBeUndefined()
        expect(button(edit(), articles()[0]).disabled).toBe(false)
        expect(document.activeElement).toBe(view()!.querySelector('h1'))
        await type(0, 'after stop')
        expect(editor()!.value).toBe('after stop')
    })

    test('cancels every native reply of the shown chat once and no other, and keeps the message', async () => {
        const cancel = vi.fn(async (_key: string) => ({ cancelled: true, result: 'removed' as const, flushed: true }))
        installReplyCanceller({ cancel })
        await show('classic', [person('A', { chats: [chat('A-1', ['asked', 'partial']), chat('A-2')] })])
        const target = (chaId: string, chatId: string) => ({ chaId, chatId, name: chaId })
        addRunningReplies([
            { key: 'A-1-m1', target: target('A', 'A-1') },
            { key: 'second', target: target('A', 'A-1') },
            { key: 'other-chat', target: target('A', 'A-2') },
            { key: 'other-character', target: target('B', 'A-1') },
        ])
        await settle()
        expect(button(edit(), articles()[0]).disabled).toBe(true)

        stopButton()!.click()
        await settle()

        expect(cancel.mock.calls).toEqual([['A-1-m1'], ['second']])
        expect(isNativeReplyRunning('other-chat')).toBe(true)
        expect(isNativeReplyRunning('other-character')).toBe(true)
        expect(texts()).toContain('partial')
        expect(stopButton()).toBeUndefined()
        expect(button(edit(), articles()[0]).disabled).toBe(false)
    })
})
