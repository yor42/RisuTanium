// @vitest-environment jsdom
/**
 * What the last-character memory holds while the shell opens a chat: the real `ShellMessageList.svelte`,
 * `ShellMessage.svelte`, `ChatBody.svelte`, the real stores and chat surface and the production recorder of
 * `startLastCharacterRestore`, armed once for the file. The launch is passed as claimed, so only the selections
 * here are under test. `ParseMarkdown` and `translateHTML` are held doubles the test answers.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'

interface Held {
    text: string
    resolve: (value: string) => void
}

// chatPage reads the live selected chat; it is set once the stores module is imported, because a mock factory that awaited that module would wait on the module importing the mock.
const log = vi.hoisted(() => ({
    hold: ((_text: string, _chaId: string) => false) as (text: string, chaId: string) => boolean,
    parses: [] as Held[],
    holdTranslation: '',
    translations: [] as ((value: string) => void)[],
    modulesPending: false,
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
    alertStore: writable({ type: 'none', msg: '' }),
    waitAlert: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/util'), () => ({
    changeFullscreen: vi.fn(),
    checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
    sleep: vi.fn(async () => {}),
    sleepForever: vi.fn(async () => {}),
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
        selectedModulesPending: () => log.modulesPending,
    }
})
vi.mock('src/ts/process/memory/memoryEngine', () => ({ alwaysToggleOnApplies: () => false }))

//#endregion

//#region leaf mocks of the list, the row and the background

vi.mock('src/ts/process/firstMessage', () => ({ firstMessageOf: (c: { greeting: string }) => c.greeting, firstMessageIndexOf: () => -1, nextFirstMessageIndex: () => -1 }))
vi.mock('src/ts/process/activeStreams', () => ({ isActiveStreamReply: () => false }))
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
vi.mock('src/ts/translator/translator', () => ({
    getLLMCache: async () => null,
    translateHTML: async (t: string) => {
        if (log.holdTranslation !== '' && t.includes(log.holdTranslation)) {
            return new Promise<string>((resolve) => { log.translations.push(resolve) })
        }
        return `T:${t}`
    },
    waitForTranslatorModules: async () => {},
}))
vi.mock('src/ts/process/ttsModes', () => ({ isTTSVoiceMode: () => false }))
vi.mock('src/ts/process/displayParseOptions', () => ({ buildDisplayParseOptions: () => ({}) }))
vi.mock('src/ts/process/messageActions.svelte', () => ({ handleButtonTriggerWithin: vi.fn(), handleFormTriggerWithin: vi.fn(), playMessageTTS: vi.fn() }))
vi.mock('src/ts/process/messageEditorController.svelte', () => ({ createMessageEditorController: () => ({
    editMode: false, editTranslationMode: false, translationViewControlsDisabled: false,
    translationEditControlDisabled: false, originalEditControlDisabled: false, dispose: () => {},
}) }))
vi.mock('src/lib/ChatScreens/PartialEditController.svelte', () => ({ default: () => ({}) }))
vi.mock('src/lib/ChatShell/MessageEditor.svelte', () => ({ default: () => ({}) }))
vi.mock('src/lib/ChatShell/TranslationEditor.svelte', () => ({ default: () => ({}) }))
vi.mock('src/lib/ChatShell/StreamingView.svelte', () => ({ default: () => ({}) }))

vi.mock('src/ts/process/scripts', () => ({ risuChatParser: (text: string) => text, resetScriptCache: vi.fn() }))
// The display parse: every text is returned as is, except one the test holds.
vi.mock('src/ts/parser/parser.svelte', () => ({
    ParseMarkdown: async (text: string, char: { chaId?: string } | null) => {
        const chaId = char?.chaId ?? ''
        if (log.hold(text, chaId)) {
            return new Promise<string>((resolve) => { log.parses.push({ text, resolve }) })
        }
        return text
    },
    risuChatParser: (text: string) => text,
    hasher: vi.fn((s: string) => s),
    addMetadataToElement: (t: string) => t,
    getDistance: () => 0,
    postTranslationParse: async (t: string) => t,
    trimMarkdown: (t: string) => t,
}))
vi.mock(import('src/ts/characterPick'), () => ({ changeCharOrAlert: vi.fn() }) as unknown as typeof import('src/ts/characterPick'))

//#endregion

import ShellMessageList from 'src/lib/ChatShell/ShellMessageList.svelte'
import { installChatSurface, resetChatSurfaceForTests } from 'src/lib/ChatScreens/chatSurface.svelte'
import { clearChatBodyRenderCache } from 'src/lib/ChatScreens/chatBodyRenderCache'
import { DBState, selIdState, selectedCharID } from 'src/ts/stores.svelte'
import { moduleRunVersion } from 'src/ts/process/moduleEnsure'
import { startLastCharacterRestore } from 'src/ts/lastCharacterRestore'
import { LAST_CHARACTER_KEY } from 'src/ts/lastCharacterMemory'
import type { Database, Message } from 'src/ts/storage/database.svelte'

log.db = () => DBState.db
log.selId = () => selIdState.selId

//#region fixtures

interface TestCharacter {
    chaId: string
    type: string
    name: string
    image: string
    greeting: string
    chatPage: number
    chats: { id: string, message: Message[] }[]
}

const message = (chatId: string, data: string, extra: Partial<Message> = {}): Message => ({ chatId, role: 'user', data, ...extra })

function person(chaId: string, greeting: string, messages: Message[] = []): TestCharacter {
    return { chaId, type: 'character', name: chaId, image: '', greeting, chatPage: 0, chats: [{ id: `${chaId}-chat`, message: messages }] }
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

const greetingBody = (): Element | null => document.querySelector('[data-part="chat-first-message"] .chattext')

const props = $state({ character: undefined as unknown, host: undefined as unknown })
let app: Record<string, unknown> | undefined
let target: HTMLElement | undefined

/** Sets the selection and the screen's props in one step, as a switch in the app does. */
function select(index: number): void {
    selectedCharID.set(index)
    selIdState.selId = index
    props.character = DBState.db.characters[index]
}

async function open(characters: TestCharacter[], extra: Record<string, unknown> = {}): Promise<void> {
    DBState.db = {
        username: 'User', userIcon: '', autoTranslate: false, showTranslationLoading: false,
        translatorType: 'x', legacyTranslation: true, autoScrollToNewMessage: false, alwaysScrollToNewMessage: false,
        chatLoadInitialPages: 5, chatLoadAdditionalPages: 2,
        characters,
        ...extra,
    } as unknown as Database
    select(0)
    target = document.createElement('main')
    document.body.appendChild(target)
    props.host = target
    app = mount(ShellMessageList, { target, props: props as never }) as Record<string, unknown>
    await settle()
}

async function openRemembered(characters: TestCharacter[], extra: Record<string, unknown> = {}): Promise<void> {
    await open(characters, extra)
    await checks()
    expect(remembered()).toBe('A')
}

/** Answers every held parse with its own text and stops holding new ones. */
function answerAll(): void {
    log.hold = () => false
    for (const parse of log.parses.splice(0)) {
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
    vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
    log.hold = () => false
    log.parses.length = 0
    log.holdTranslation = ''
    log.translations.length = 0
    log.modulesPending = false
    localStorage.clear()
    clearChatBodyRenderCache()
    installChatSurface()
})

afterEach(async () => {
    // Home first: the recorder's opening ends, then the screen goes, then the surface.
    selectedCharID.set(-1)
    if (app) {
        await unmount(app)
    }
    app = undefined
    target?.remove()
    vi.unstubAllGlobals()
    resetChatSurfaceForTests()
})

//#endregion

describe('a chat tapped in the shell', () => {
    test('R T15: it is remembered only once every row and the first message have rendered', async () => {
        log.hold = () => true
        await open([person('A', 'gA', [message('a', 'a0'), message('b', ''), message('c', '', { isComment: true }), message('d', 'a3')])])
        await checks()
        expect(remembered()).toBeNull()

        log.hold = () => false
        for (const parse of log.parses.filter((held) => held.text !== 'gA')) {
            parse.resolve(parse.text)
        }
        await settle()
        await checks()
        press()
        expect(remembered()).toBeNull()

        answerAll()
        await settle()
        await checks()
        expect(remembered()).toBe('A')
    })
})

describe('a switch from one open chat straight to another, in the shell', () => {
    const pair = (a: Message[] = [], x: Message[] = []): TestCharacter[] => [person('A', 'gA', a), person('X', 'gX', x)]

    test('R T25a: the switched-to chat is not remembered while its modules load', async () => {
        await openRemembered(pair())
        const body = greetingBody()
        log.modulesPending = true
        select(1)
        await settle()
        expect(greetingBody()).toBe(body)

        await heldThen(() => {
            log.modulesPending = false
            moduleRunVersion.update((v) => v + 1)
        }, 'X')
    })

    test('R T25b: the switched-to chat is not remembered while its greeting parses', async () => {
        await openRemembered(pair())
        const body = greetingBody()
        log.hold = (_text, chaId) => chaId === 'X'
        select(1)
        await settle()
        expect(greetingBody()).toBe(body)

        await heldThen(answerAll, 'X')
    })

    test.each([true, false])('R T25c: the switched-to chat is not remembered while its greeting is translated (spinner %s)', async (spinner) => {
        await openRemembered(pair(), { autoTranslate: true, showTranslationLoading: spinner })
        const body = greetingBody()
        log.holdTranslation = 'gX'
        select(1)
        await settle()
        expect(greetingBody()).toBe(body)
        expect(log.translations.length).toBeGreaterThan(0)

        await heldThen(() => {
            log.holdTranslation = ''
            for (const resolve of log.translations.splice(0)) {
                resolve('T:gX')
            }
        }, 'X')
    })

    test('R T25d: the unfinished runs of a chat that never opened do not hold the next one back', async () => {
        log.hold = (_text, chaId) => chaId === 'A'
        await open(pair([message('a', 'a0')]))
        await checks()
        expect(remembered()).toBeNull()

        select(1)
        await settle()
        await checks()
        expect(remembered()).toBe('X')
    })

    test('R T25e: a row reused across characters waits for its new parse', async () => {
        await openRemembered(pair([message('s', 'same')], [message('s', 'same')]))
        const row = document.querySelector('.chat-message-container .chattext')
        log.hold = (text, chaId) => text === 'same' && chaId === 'X'
        select(1)
        await settle()
        expect(document.querySelector('.chat-message-container .chattext')).toBe(row)

        await heldThen(answerAll, 'X')
    })
})
