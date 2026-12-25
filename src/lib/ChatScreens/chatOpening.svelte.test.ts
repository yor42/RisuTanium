// @vitest-environment jsdom

/**
 * The chat-opening mark end to end: the real `ChatScreen.svelte`, the real classic screen or the real
 * `ShellMessageList.svelte` (mounted by a stand-in for `ChatShell`), the real rows, `BackgroundDom`, parser,
 * stores, chat surface and `changeChatTo`, armed once through `startLastCharacterRestore` with its production
 * sources. The mark is read as the literal key.
 *
 * The probe sits inside the parser: call-through wrappers of `refuseNestedParse` and `rendererFailure`, the first
 * outside functions the two parser entries call. It records what the key holds when parser work starts. These
 * rows read what is stored, not sanitizer output, so identity-sanitizer falsification does not apply.
 *
 * Labels: R = regression reproducer (no key on the base), U = unit test of new behaviour, G = guard.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    seen: [] as (string | null)[],
    parser: null as null | typeof import('src/ts/parser/parser.svelte'),
    database: (): unknown => undefined,
    selId: (): number => 0,
    pick: null as null | ((index: number) => void),
    coldRead: 'error',
}))

const probe = () => { h.seen.push(localStorage.getItem('risutanium.chat.opening')); if (process.env.PROBE_STACK) { process.stdout.write('PROBE ' + h.seen.at(-1) + ' ' + new Error().stack!.split('\n').slice(2, 12).join(' | ') + '\n') } }

vi.mock(import('src/ts/parser/rapidcbs'), async (importOriginal) => {
    const original = await importOriginal()
    return { ...original, refuseNestedParse: () => { probe(); original.refuseNestedParse() } }
})
vi.mock(import('src/ts/parser/rendererChunk.svelte'), async (importOriginal) => {
    const original = await importOriginal()
    return { ...original, rendererFailure: () => { probe(); return original.rendererFailure() } }
})
vi.mock('@panpka/rapidcbs/rcbs.wasm?url', () => ({ default: 'rcbs.wasm' }))

vi.mock(import('src/ts/util'), async (importOriginal) => ({
    ...await importOriginal(),
    selectSingleFile: vi.fn(),
}))

vi.mock('src/ts/process/scripts', () => ({
    risuChatParser: (...args: Parameters<typeof import('src/ts/parser/parser.svelte').risuChatParser>) => h.parser!.risuChatParser(...args),
    processScriptFull: vi.fn(async (_char: unknown, data: string) => ({ data, emoChanged: false })),
    resetScriptCache: vi.fn(),
}))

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
vi.mock(import('src/ts/characters'), () => ({
    updateLorebooks: vi.fn((v: unknown) => v),
    getCharImage: () => '',
    changeCharGeneration: () => 0,
    supersedeChangeChar: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))
vi.mock(import('src/ts/hotkey'), () => ({ initMobileGesture: vi.fn() }) as unknown as typeof import('src/ts/hotkey'))
vi.mock(import('src/ts/process/coldstorage.svelte'), async () => {
    const cold = await import('src/ts/process/coldstorageData')
    return {
        coldStorageHeader: cold.coldStorageHeader,
        getColdStorageItem: vi.fn(),
        preLoadChat: vi.fn(async () => h.coldRead),
        retryLegacyColdChatLoad: vi.fn(async () => 'ok'),
    } as unknown as typeof import('src/ts/process/coldstorage.svelte')
})
vi.mock(import('src/ts/characterPick'), () => ({
    changeCharOrAlert: vi.fn(async (_from: string, index: number) => {
        h.pick!(index)
        return 'selected'
    }),
}) as unknown as typeof import('src/ts/characterPick'))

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
    translateHTML: async (t: string) => t,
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

vi.mock('src/lib/UI/Home/HomeShell.svelte', () => ({ default: () => ({}) }))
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
import { DBState, ReloadGUIPointer, selIdState, selectedCharID, settingsOpen } from 'src/ts/stores.svelte'
import ChatScreen from 'src/lib/ChatScreens/ChatScreen.svelte'
import { installChatSurface } from 'src/lib/ChatScreens/chatSurface.svelte'
import { clearChatBodyRenderCache } from 'src/lib/ChatScreens/chatBodyRenderCache'
import { loadChatShell } from 'src/lib/ChatScreens/chatShellChunk'
import { setShellEnabled } from 'src/ts/chatShell/shellSwitch.svelte'
import { changeChatTo, chatFoldedState } from 'src/ts/globalApi.svelte'
import { alertSelect } from 'src/ts/alert'
import { takeRunWait } from 'src/ts/gui/rowBodySettle'
import { selectSingleFile } from 'src/ts/util'
import { processScriptFull } from 'src/ts/process/scripts'
import { startLastCharacterRestore } from 'src/ts/lastCharacterRestore'
import { writeLastChaId } from 'src/ts/lastCharacterMemory'
import { coldStorageHeader } from 'src/ts/process/coldstorageData'
import { ensureRenderer } from 'src/ts/parser/rendererChunk.svelte'
import type { Database } from 'src/ts/storage/database.svelte'

h.parser = parser
h.database = () => DBState.db
h.selId = () => selIdState.selId

const KEY = 'risutanium.chat.opening'
const SCREENS = ['classic', 'shell'] as const

//#region fixtures

/** A storage double installed as the page's storage, so a test can count and fail its calls. */
function stubStorage() {
    const data = new Map<string, string>()
    const storage = {
        getItem: vi.fn((key: string): string | null => data.get(key) ?? null),
        setItem: vi.fn((key: string, value: string): void => { data.set(key, value) }),
        removeItem: vi.fn((key: string): void => { data.delete(key) }),
        clear: (): void => data.clear(),
    }
    vi.stubGlobal('localStorage', storage)
    return storage
}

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
        name: id,
        fmIndex: -1,
        note: '',
        message: messages.map((data, i) => ({ role: 'user', data, chatId: `${id}-m${i}` })),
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

/** Long enough for two of the opening's checks. */
const checks = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 1150))

function select(index: number): void {
    selectedCharID.set(index)
    selIdState.selId = index
}

let screen: ReturnType<typeof mount> | undefined
let storage: ReturnType<typeof stubStorage>

function mountScreen(): void {
    const target = document.createElement('div')
    document.body.appendChild(target)
    screen = mount(ChatScreen, { target })
    flushSync()
}

/** Home with the screen mounted. */
async function home(kind: typeof SCREENS[number], characters: unknown[], extra: Record<string, unknown> = {}): Promise<void> {
    setShellEnabled(kind === 'shell')
    DBState.db = database(characters, extra)
    select(-1)
    mountScreen()
    await settle()
}

/** `index` selected from Home and left to open. */
async function opened(kind: typeof SCREENS[number], characters: unknown[], extra: Record<string, unknown> = {}, index = 0): Promise<void> {
    await home(kind, characters, extra)
    select(index)
    await settle()
    await checks()
    expect(localStorage.getItem(KEY)).toBeNull()
}

/** Runs one switch and returns what the key held at each start of parser work. */
async function parsesDuring(change: () => void): Promise<(string | null)[]> {
    h.seen.length = 0
    change()
    await settle()
    return [...h.seen]
}

// The surface is installed once: resetting it would drop the hiding callback the mark registers when armed.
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
    h.coldRead = 'error'
    h.seen.length = 0
    h.pick = (index) => select(index)
    storage = stubStorage()
    clearChatBodyRenderCache()
})

afterEach(async () => {
    // Home first: any opening ends before the screen goes.
    select(-1)
    if (screen) {
        await unmount(screen).catch(() => {})
    }
    screen = undefined
    document.body.replaceChildren()
    settingsOpen.set(false)
    await settle()
    vi.restoreAllMocks()
})

//#endregion

describe('R T1: the key names the chat at its first parse', () => {
    test.each(SCREENS)('a character selected from Home with the screen mounted (%s)', async (kind) => {
        await home(kind, [person('A')])
        const seen = await parsesDuring(() => select(0))
        expect(seen.length).toBeGreaterThan(0)
        expect(seen[0]).toBe(mark('A', 'A-1'))
    })

    test.each(SCREENS)('the first mount with a selection (%s)', async (kind) => {
        setShellEnabled(kind === 'shell')
        DBState.db = database([person('A')])
        select(0)
        const seen = await parsesDuring(() => mountScreen())
        expect(seen.length).toBeGreaterThan(0)
        expect(seen[0]).toBe(mark('A', 'A-1'))
    })

    test.each(SCREENS)('changeChatTo with the greeting row reused (%s)', async (kind) => {
        await opened(kind, [person('A')])
        const seen = await parsesDuring(() => changeChatTo(1))
        expect(seen.length).toBeGreaterThan(0)
        expect(seen[0]).toBe(mark('A', 'A-2'))
    })

    const custom = { theme: 'customHTML', guiHTML: '<div>{{user}}<risutextbox></risutextbox></div>' }

    test('the custom HTML frame on changeChatTo', async () => {
        await opened('classic', [person('A')], custom)
        const seen = await parsesDuring(() => changeChatTo(1))
        expect(seen.length).toBeGreaterThan(0)
        expect(seen[0]).toBe(mark('A', 'A-2'))
    })

    test('the custom HTML frame on a character switch', async () => {
        await opened('classic', [person('A'), person('B')], custom)
        const seen = await parsesDuring(() => select(1))
        expect(seen.length).toBeGreaterThan(0)
        expect(seen[0]).toBe(mark('B', 'B-1'))
    })

    test('the launch restore', async () => {
        await home('classic', [person('A')])
        writeLastChaId('A')
        const seen = await parsesDuring(() => { void startLastCharacterRestore() })
        expect(seen.length).toBeGreaterThan(0)
        expect(seen[0]).toBe(mark('A', 'A-1'))
    })

    test('a group chat without messages that has only a background', async () => {
        const group = person('G', { type: 'group', characters: [], chats: [chat('G-1', [])], backgroundHTML: '<div>{{user}}</div>' })
        await home('classic', [group])
        const seen = await parsesDuring(() => select(0))
        expect(seen.length).toBeGreaterThan(0)
        expect(seen[0]).toBe(mark('G', 'G-1'))
    })
})

describe('R T45: routes that call neither changeChar nor changeChatTo', () => {
    const three = () => person('A', { chats: [chat('A-1'), chat('A-2'), chat('A-3')] })
    type Live = { chatPage: number, chats: TestChat[] }
    const live = () => DBState.db.characters[0] as unknown as Live

    test.each(SCREENS)('chatPage written directly (%s)', async (kind) => {
        await opened(kind, [three()])
        const seen = await parsesDuring(() => { live().chatPage = 1 })
        expect(seen[0]).toBe(mark('A', 'A-2'))
    })

    test.each(SCREENS)('the open chat 0 spliced out of the list (%s)', async (kind) => {
        await opened(kind, [three()])
        const seen = await parsesDuring(() => { live().chats.splice(0, 1) })
        expect(seen[0]).toBe(mark('A', 'A-2'))
    })

    test.each(SCREENS)('a chat inserted at the top (%s)', async (kind) => {
        await opened(kind, [three()])
        const seen = await parsesDuring(() => { live().chats.unshift(chat('new')) })
        expect(seen[0]).toBe(mark('A', 'new'))
    })

    test.each(SCREENS)('selectedCharID set directly to another character (%s)', async (kind) => {
        await opened(kind, [person('A'), person('B')])
        const seen = await parsesDuring(() => select(1))
        expect(seen[0]).toBe(mark('B', 'B-1'))
    })
})

describe('R T38: a return that rebuilds the rows', () => {
    test.each(SCREENS)('the first new parse names the chat, and the entry goes once it opened (%s)', async (kind) => {
        await opened(kind, [person('A')])

        settingsOpen.set(true)
        await settle()
        ReloadGUIPointer.update((value) => value + 1)
        const seen = await parsesDuring(() => settingsOpen.set(false))
        expect(seen.length).toBeGreaterThan(0)
        expect(seen[0]).toBe(mark('A', 'A-1'))

        await checks()
        expect(localStorage.getItem(KEY)).toBeNull()
    })
})

describe('R T48: a chat left for one with nothing to parse', () => {
    test('A, an archived chat that cannot be read, then A again: A is marked at its next first parse', async () => {
        const cold = chat('A-cold', [`${coldStorageHeader}unit-key`])
        await opened('classic', [person('A', { chats: [chat('A-1'), cold], firstMessage: '' })])

        changeChatTo(1)
        await settle()
        const seen = await parsesDuring(() => changeChatTo(0))
        expect(seen.length).toBeGreaterThan(0)
        expect(seen[0]).toBe(mark('A', 'A-1'))
    })
})

describe('U T4: an opened chat stays followed and costs nothing', () => {
    test.each(SCREENS)('a new message, an edit, older rows and a prompt parse write no entry and start no timer (%s)', async (kind) => {
        const long = chat('A-1', Array.from({ length: 8 }, (_, i) => `m${i} {{user}}`))
        await opened(kind, [person('A', { chats: [long] })])
        storage.setItem.mockClear()
        const intervals = vi.spyOn(globalThis, 'setInterval')
        const openingIntervals = () => intervals.mock.calls.filter((call) => call[1] === 500)

        const rows = (DBState.db.characters[0] as unknown as { chats: TestChat[] }).chats[0].message
        const seen = await parsesDuring(() => {
            rows.push({ role: 'char', data: 'new {{user}}', chatId: 'n' })
            rows[7].data = 'edited {{user}}'
            DBState.db.chatLoadInitialPages = 20
            parser.risuChatParser('a prompt {{user}}')
        })
        expect(seen.length).toBeGreaterThan(0)
        expect(seen.every((value) => value === null)).toBe(true)
        expect(storage.setItem.mock.calls.filter(([key]) => key === KEY)).toHaveLength(0)
        expect(openingIntervals()).toHaveLength(0)
    })

    test('after Settings without a rebuild the next parse marks, and the entry goes at the next tick', async () => {
        await opened('classic', [person('A')])
        settingsOpen.set(true)
        await settle()
        const seen = await parsesDuring(() => settingsOpen.set(false))
        expect(seen).toHaveLength(0)

        parser.risuChatParser('a prompt {{user}}')
        expect(localStorage.getItem(KEY)).toBe(mark('A', 'A-1'))
        await checks()
        expect(localStorage.getItem(KEY)).toBeNull()
    })
})

describe('G T47: changes that concern no open chat cause no parse', () => {
    // The shell list keys its rows by the chat id, so only the classic screen keeps them.
    test('the current chat\'s missing id filled in (classic)', async () => {
        const unnamed = chat('A-1')
        unnamed.id = ''
        await opened('classic', [person('A', { chats: [unnamed] })])
        const seen = await parsesDuring(() => {
            ;(DBState.db.characters[0] as unknown as { chats: TestChat[] }).chats[0].id = 'A-1'
        })
        expect(seen).toHaveLength(0)
    })

    test.each(SCREENS)('a filled chat id, another character chat and a changed entry (%s)', async (kind) => {
        await opened(kind, [person('A'), person('B')])
        type Live = { chats: TestChat[] }
        const seen = await parsesDuring(() => {
            ;(DBState.db.characters[1] as unknown as Live).chats[0].message[0].data = 'changed'
            localStorage.setItem(KEY, mark('B', 'B-1'))
        })
        expect(seen).toHaveLength(0)
    })
})

describe('R T41: the branch link of a chat whose parent did not finish opening', () => {
    /** A branch of `A-1`: it shares the parent's first message id and carries the marker the Branch action writes. */
    function branched(): Record<string, unknown> {
        const branch = chat('A-2', ['A-1 hi {{user}}', '{{specialcomment::branchedfrom::A-1::Parent::A-1-m0::}}'])
        branch.message[0].chatId = 'A-1-m0'
        branch.message[1].chatId = 'A-2-marker'
        ;(branch.message[1] as { isComment?: boolean }).isComment = true
        return person('A', { chats: [chat('A-1'), branch], chatPage: 1 })
    }

    const link = (): HTMLButtonElement => {
        const found = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.includes('Parent'))
        expect(found, 'the branch link is drawn').toBeDefined()
        return found!
    }

    beforeEach(() => {
        chatFoldedState.data = null
    })

    // A fold left in place is read against whatever is selected later.
    afterEach(() => {
        chatFoldedState.data = null
    })

    test.each(SCREENS)('nothing is folded while the question is up or after Cancel (%s)', async (kind) => {
        await opened(kind, [branched()])
        localStorage.setItem(KEY, mark('A', 'A-1'))
        let answer: (choice: string) => void = () => {}
        vi.mocked(alertSelect).mockImplementationOnce(() => new Promise<string>((resolve) => { answer = resolve }))

        link().click()
        await settle()

        expect(alertSelect).toHaveBeenCalled()
        expect(chatFoldedState.data).toBeNull()
        expect((DBState.db.characters[0] as unknown as { chatPage: number }).chatPage).toBe(1)

        answer('2')
        await settle()
        expect(chatFoldedState.data).toBeNull()
    })

    test.each(SCREENS)('G: an unmarked parent still opens folded to the branch point (%s)', async (kind) => {
        await opened(kind, [branched()])

        link().click()
        await settle()

        expect((DBState.db.characters[0] as unknown as { chatPage: number }).chatPage).toBe(0)
        expect((chatFoldedState.data as { targetMessageId: string } | null)?.targetMessageId).toBe('A-1-m0')
    })
})

describe('R T46: an imported chat is marked at its first parse and its marked neighbour is never parsed', () => {
    test.each(SCREENS.flatMap((kind) => [0, 2].map((at) => [kind, at] as const)))('%s, with chat %i open and the former chat 0 marked', async (kind, at) => {
        const chats = [chat('old-0', ['OLDZERO {{user}}']), chat('old-1'), chat('old-2')]
        await opened(kind, [person('A', { chats, chatPage: at })])
        localStorage.setItem(KEY, mark('A', 'old-0'))
        const { importChat } = await vi.importActual<typeof import('src/ts/characters')>('src/ts/characters')
        const file = { type: 'risuChat', ver: 2, data: { id: 'f', name: 'Imported', message: [{ role: 'user', data: 'NEWCHAT {{user}}' }], note: '', localLore: [] } }
        vi.mocked(selectSingleFile).mockResolvedValue({ name: 'one.json', data: new TextEncoder().encode(JSON.stringify(file)) })
        vi.mocked(processScriptFull).mockClear()
        vi.mocked(alertSelect).mockClear()

        h.seen.length = 0
        await importChat()
        await settle()
        const seen = [...h.seen]

        const imported = (DBState.db.characters[0] as unknown as { chats: TestChat[], chatPage: number })
        expect(imported.chatPage).toBe(0)
        expect(imported.chats[0].name).toBe('Imported')
        expect(seen.length).toBeGreaterThan(0)
        expect(seen[0]).toContain(`"chatId":"${imported.chats[0].id}"`)
        const parsed = vi.mocked(processScriptFull).mock.calls.map((call) => String(call[1]))
        expect(parsed.some((text) => text.includes('NEWCHAT'))).toBe(true)
        expect(parsed.filter((text) => text.includes('OLDZERO'))).toEqual([])
        expect(alertSelect).not.toHaveBeenCalled()
    })
})

describe('R T3: the entry of a page that died while a chat was opening', () => {
    test('is asked about by a fresh module graph over the same storage, with the chat not selected', async () => {
        await home('classic', [person('A')])
        const release = takeRunWait()
        try {
            select(0)
            await settle()
            await checks()
            expect(localStorage.getItem(KEY)).toBe(mark('A', 'A-1'))

            vi.resetModules()
            // The parser loads before the stores, as at the top of this file.
            await import('src/ts/parser/parser.svelte')
            const stores = await import('src/ts/stores.svelte')
            const { changeChar } = await vi.importActual<typeof import('src/ts/characters')>('src/ts/characters')
            const fresh = await import('src/ts/alert')
            vi.mocked(fresh.alertSelect).mockReset()
            vi.mocked(fresh.alertSelect).mockImplementation(() => new Promise<string>(() => {}))
            stores.DBState.db = database([person('A')])
            stores.selectedCharID.set(-1)

            void changeChar(0)
            await settle()

            expect(fresh.alertSelect).toHaveBeenCalledTimes(1)
            expect(stores.selIdState.selId).toBe(-1)
        } finally {
            release()
        }
    }, 60000)
})
