// @vitest-environment jsdom
/**
 * A warm chat switch through the real `changeChatTo`, the real `stores.svelte`, the real `chatSurface`, the real
 * `ChatBody` and the real `rowRelease` fills the new rows in two steps: the three newest mounted rows show their text in
 * the opening task, and the other rows are released by the drain in later tasks, newest first. The parse boundary is
 * `ParseMarkdown`, whose per-text delay (extra microtask hops) makes rows resolve in an order unrelated to their index.
 *
 * `A0..A3` are the outgoing chat's rows, `B0..B11` the new chat's, `Greeting` is the first message (idx -1) and `back` is
 * the background parse. "Microtasks" means many awaited `Promise.resolve()` with no macrotask in between.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'

// chatPage reads the live selected chat; it is set once the stores module is imported, because a mock factory that awaited that module would wait on the module importing the mock.
const log = vi.hoisted(() => ({ parse: [] as string[], cbs: [] as string[], seq: [] as string[], hops: {} as Record<string, number>, chatDependentCbs: false, chatPage: (): number => 0, db: (): unknown => undefined, selId: (): number => 0 }))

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
        selectedModulesPending: () => false,
    }
})
vi.mock('src/ts/process/memory/memoryEngine', () => ({ alwaysToggleOnApplies: () => false }))

//#endregion

//#region leaf mocks of the list, the row and the background

vi.mock('src/ts/process/firstMessage', () => ({ firstMessageOf: () => 'Greeting', firstMessageIndexOf: () => -1, nextFirstMessageIndex: () => -1 }))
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
vi.mock('src/ts/translator/translator', () => ({ getLLMCache: async () => null, translateHTML: async (t: string) => t, waitForTranslatorModules: async () => {} }))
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

// The CBS parser a row calls (ShellMessage). Chat-independent unless a test turns the dependence on.
vi.mock('src/ts/process/scripts', () => ({
    risuChatParser: (text: string) => {
        log.cbs.push(text)
        if (!log.chatDependentCbs) return text
        return `${text}|p${log.chatPage()}`
    },
    resetScriptCache: vi.fn(),
}))
// The parser module: the display parse the rows and the background run, and the CBS parser the background calls.
// The background's CBS double reads the selected chat reactively, as the real CBS reads chat state.
vi.mock('src/ts/parser/parser.svelte', () => ({
    ParseMarkdown: async (text: string, _char: unknown, mode?: string) => {
        const key = mode === 'back' ? 'back' : text.replace(/\|p\d+$/, '')
        log.parse.push(key)
        log.seq.push(`parse:${key}`)
        for (let i = 0; i < (log.hops[key] ?? 0); i++) await Promise.resolve()
        return text
    },
    risuChatParser: (text: string) => {
        void log.chatPage()
        return text
    },
    hasher: vi.fn((s: string) => s),
    addMetadataToElement: (t: string) => t,
    getDistance: () => 0,
    postTranslationParse: async (t: string) => t,
    trimMarkdown: (t: string) => t,
}))

//#endregion

import ShellMessageList from 'src/lib/ChatShell/ShellMessageList.svelte'
import BackgroundDom from 'src/lib/ChatScreens/BackgroundDom.svelte'
import { installChatSurface, resetChatSurfaceForTests, chatSurface } from 'src/lib/ChatScreens/chatSurface.svelte'
import { changeChatTo, foldChatToMessage, chatFoldedState, chatFoldedStateMessageIndex } from 'src/ts/globalApi.svelte'
import { DBState, selIdState, selectedCharID, ReloadChatPointer, ScrollToMessageStore, createSimpleCharacter } from 'src/ts/stores.svelte'
import { recordCaughtError } from 'src/ts/caughtErrors'
import { rowRelease } from 'src/ts/chatShell/rowRelease'
import { afterFlush } from 'src/ts/afterFlush'
import { lookup, scopeOf, slotKeyOf } from 'src/lib/ChatScreens/chatBodyRenderCache'
import type { Message } from 'src/ts/storage/database.svelte'

log.db = () => DBState.db
log.selId = () => selIdState.selId
log.chatPage = () => (DBState.db as unknown as { characters: { chatPage: number }[] }).characters[0].chatPage

type TestChat = { id: string, message: Message[] }
type TestCharacter = { chaId: string, type: string, name: string, image: string, backgroundHTML: string, chatPage: number, chats: TestChat[] }

function msgs(prefix: string, ids: string, count: number): Message[] {
    return Array.from({ length: count }, (_, i) => ({ chatId: `${ids}${i}`, role: i % 2 ? 'char' : 'user', data: `${prefix}${i}` }) as Message)
}
function chatA(): TestChat { return { id: 'chatA', message: msgs('A', 'a', 4) } }
function chatB(): TestChat { return { id: 'chatB', message: msgs('B', 'b', 12) } }

type ListApp = { jumpTo: (index: number, options?: { aim?: (article: HTMLElement) => Promise<HTMLElement | null> }) => Promise<unknown> }
let apps: Record<string, unknown>[] = []
let list: ListApp | undefined
let target: HTMLElement | undefined

async function settle(): Promise<void> {
    flushSync()
    for (let i = 0; i < 5; i++) {
        await tick()
        await new Promise((resolve) => setTimeout(resolve, 5))
    }
    flushSync()
}

// The mounted list and background over a character holding chat A (selected) and `second`.
async function setup(second: TestChat): Promise<TestCharacter> {
    vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
    Element.prototype.scrollIntoView = vi.fn()
    DBState.db = {
        username: 'User', userIcon: '', autoTranslate: false,
        autoScrollToNewMessage: false, alwaysScrollToNewMessage: false,
        chatLoadInitialPages: 50, chatLoadAdditionalPages: 2,
        characters: [{ chaId: 'c', type: 'character', name: 'Ari', image: '', backgroundHTML: 'BG', chatPage: 0, chats: [chatA(), second] }],
    } as unknown as typeof DBState.db
    selectedCharID.set(0)
    selIdState.selId = 0
    const character = (DBState.db as unknown as { characters: TestCharacter[] }).characters[0]
    installChatSurface()
    target = document.createElement('div')
    const background = document.createElement('div')
    const host = document.createElement('main')
    let top = 0
    Object.defineProperty(host, 'scrollHeight', { get: () => 1000, configurable: true })
    Object.defineProperty(host, 'clientHeight', { value: 100, configurable: true })
    Object.defineProperty(host, 'scrollTop', { get: () => top, set: (v: number) => { top = v }, configurable: true })
    target.appendChild(background)
    target.appendChild(host)
    document.body.appendChild(target)
    apps.push(mount(BackgroundDom, { target: background, props: {} }) as Record<string, unknown>)
    list = mount(ShellMessageList, { target: host, props: { character, host } as never }) as unknown as ListApp
    apps.push(list as unknown as Record<string, unknown>)
    await settle()
    resetCounters()
    return character
}
function resetCounters(): void {
    log.parse.length = 0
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

function expectNoBoundaryFailure(): void {
    expect(recordCaughtError).not.toHaveBeenCalled()
    expect(document.querySelector('[data-part="chat-message-failed"]')).toBeNull()
}

beforeEach(() => {
    log.chatDependentCbs = false
    log.hops = {}
    vi.mocked(recordCaughtError).mockClear()
})

afterEach(async () => {
    for (const app of apps) await unmount(app)
    apps = []
    list = undefined
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
    rowRelease.reset()
    chatFoldedState.data = null
    chatFoldedStateMessageIndex.index = -1
    target?.remove()
    vi.unstubAllGlobals()
    resetChatSurfaceForTests()
    ReloadChatPointer.set({})
    resetCounters()
})

type RowView = { idx: number, text: string }
function rowViews(): RowView[] {
    return [...document.querySelectorAll<HTMLElement>('article[data-part="chat-message"]')].map((article) => ({
        idx: Number(article.getAttribute('data-chat-index')),
        text: article.querySelector('[data-part="chat-message-body"]')?.textContent?.trim() ?? '',
    }))
}
// The texts of the list rows (idx >= 0) that show something starting with `prefix`, newest row first. The first message (idx -1) is never part of it.
const filledOf = (prefix: string): string[] => rowViews().filter((row) => row.idx >= 0 && row.text.startsWith(prefix)).sort((a, b) => b.idx - a.idx).map((row) => row.text)
const blankIdx = (): number[] => rowViews().filter((row) => row.idx >= 0 && row.text === '').map((row) => row.idx).sort((a, b) => b - a)
const greetingText = (): string | undefined => rowViews().find((row) => row.idx === -1)?.text
async function microtasks(): Promise<void> {
    for (let i = 0; i < 50; i++) await Promise.resolve()
}
const ALL_B = Array.from({ length: 12 }, (_, i) => `B${11 - i}`)

describe('warm fill: the opening task shows the newest rows, later tasks fill the rest', () => {
    // RW1: regression reproducer. Base: every mounted row shows its text after the microtasks.
    test('after the opening microtasks exactly the three newest rows show text', async () => {
        await setup(chatB())
        changeChatTo(1)
        await microtasks()

        expect(filledOf('B')).toEqual(['B11', 'B10', 'B9'])
        expect(blankIdx()).toEqual([8, 7, 6, 5, 4, 3, 2, 1, 0])
    })

    // RW5: regression reproducer. The newest row parses slowest and the oldest fastest, so an arrival-based cap would pick the wrong rows.
    test('the immediate rows are chosen by row index, not by the order their parses finish', async () => {
        await setup(chatB())
        log.hops = { B11: 20 }
        changeChatTo(1)
        await microtasks()

        expect(filledOf('B')).toEqual(['B11', 'B10', 'B9'])
        expect(blankIdx()).toContain(0)
    })

    // RW6: regression reproducer. The fold point, not the message count, names the newest mounted row.
    test('a folded open shows the three rows at the fold point first', async () => {
        await setup(chatB())
        changeChatTo(1)
        foldChatToMessage(6)
        flushSync()
        await microtasks()

        expect(filledOf('B')).toEqual(['B6', 'B5', 'B4'])
        expect(blankIdx()).toEqual([3, 2, 1, 0])
    })

    // RW2: compatibility guard (passes before and after).
    test('after the drain every row and the first message show text', async () => {
        await setup(chatB())
        changeChatTo(1)
        await settle()

        expect(filledOf('B')).toEqual(ALL_B)
        expect(greetingText()).toBe('Greeting')
        expect(rowRelease.size()).toBe(0)
        expectNoBoundaryFailure()
    })

    // GE1: compatibility guard (passes before and after). Every row and the background parse once; the held writes add no parse.
    test('each B row and the background parse once and in the order of the base', async () => {
        await setup(chatB())
        changeChatTo(1)
        await microtasks()
        // Every run starts in the opening task; holding a write never defers a parse.
        expect(log.parse).toEqual(['Greeting', ...ALL_B, 'back'])
        await settle()

        expect(parses()).toEqual({ Greeting: 1, back: 1, ...Object.fromEntries(ALL_B.map((text) => [text, 1])) })
        expect(log.parse).toEqual(['Greeting', ...ALL_B, 'back'])
    })

    // RW3a: compatibility guard (passes before and after).
    test('a second switch mid-fill leaves no text of the abandoned chat and fills every row of the target', async () => {
        await setup(chatB())
        changeChatTo(1)
        await microtasks()
        changeChatTo(0)
        await settle()

        expect(document.body.textContent).not.toMatch(/B\d/)
        expect(filledOf('A')).toEqual(['A3', 'A2', 'A1', 'A0'])
    })

    // RW3b: new-rule guard. A destroyed row leaves the queue at once; with no cancel its dead entries stay counted.
    test('a second switch leaves only the pending writes of the live rows in the queue', async () => {
        await setup(chatB())
        changeChatTo(1)
        await microtasks()
        expect(rowRelease.size()).toBe(10)
        changeChatTo(0)
        await microtasks()

        // The two held writes are the blank row A0 and the first message, which keeps showing its previous identical text until its release.
        expect(blankIdx()).toEqual([0])
        expect(rowRelease.size()).toBe(2)
    })

    // RW4: compatibility guard. Kept rows of a deep copy are rows the first switch already filled.
    test('a deep-copy switch followed by a second one before the drain fills every kept row', async () => {
        await setup({ id: 'chatA2', message: msgs('A', 'a', 4) })
        changeChatTo(1)
        await microtasks()
        changeChatTo(0)
        await settle()

        expect(filledOf('A')).toEqual(['A3', 'A2', 'A1', 'A0'])
        expect(rowRelease.size()).toBe(0)
    })

    // RJ1: compatibility guard (passes before and after). Kills a missing releaseAll in the ScrollToMessage effect.
    test('a ScrollToMessage request on a fresh open finds no blank row', async () => {
        await setup(chatB())
        changeChatTo(1)
        ScrollToMessageStore.value = 4
        flushSync()
        await microtasks()
        await afterFlush()

        expect(blankIdx()).toEqual([])
        expect(filledOf('B')).toHaveLength(12)
    })

    // RJ2: compatibility guard. Kills a missing releaseAll in performJump: `aim` reads the target's DOM.
    test('a jumpTo with aim on a fresh open sees the target row filled', async () => {
        await setup(chatB())
        changeChatTo(1)
        const seen: string[] = []
        const request = list!.jumpTo(4, { aim: async (article) => { seen.push(article.textContent ?? ''); return null } })
        await microtasks()
        await settle()
        await request

        expect(seen).toHaveLength(1)
        expect(seen[0]).toContain('B4')
    })

    // E2: new-rule guard. A rebuild inside an open batch remounts rows that are never batched.
    test('a rebuild during the opening batch shows every remounted row at once', async () => {
        await setup(chatB())
        changeChatTo(1)
        await microtasks()
        expect(blankIdx().length).toBeGreaterThan(0)
        chatSurface.rebuildEpoch += 1
        flushSync()
        await microtasks()

        expect(blankIdx()).toEqual([])
        expect(filledOf('B')).toEqual(ALL_B)
        expect(rowRelease.size()).toBe(0)
    })

    // C7: compatibility guard. The cache record is made at commit time, before the write is released.
    test('a held row already has its cache record', async () => {
        await setup(chatB())
        changeChatTo(1)
        await microtasks()

        expect(blankIdx()).toContain(2)
        const character = (DBState.db as unknown as { characters: TestCharacter[] }).characters[0]
        const found = lookup({ scope: scopeOf('c', 'chatB', 1), slot: slotKeyOf(false, 2, createSimpleCharacter(character as never)), source: 'B2', role: 'user', charArg: createSimpleCharacter(character as never) })
        expect(found).toEqual({ kind: 'html', html: 'B2' })
    })

    // C8: compatibility guard. A held row is blank, never the loading indicator.
    test('a held row shows no loading indicator', async () => {
        await setup(chatB())
        changeChatTo(1)
        await microtasks()

        expect(blankIdx().length).toBeGreaterThan(0)
        expect(document.querySelectorAll('[data-part="chat-message-body"] [role="status"]')).toHaveLength(0)
    })
})
