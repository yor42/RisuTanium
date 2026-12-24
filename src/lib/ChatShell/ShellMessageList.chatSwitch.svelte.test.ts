// @vitest-environment jsdom
/**
 * A warm chat switch through the real `changeChatTo`, the real `stores.svelte` and the real `chatSurface` renders each new
 * row once. `changeChatTo` writes `chatPage`, bumps `ReloadGUIPointer` and only then flushes, and `ShellMessageList`
 * commits the rows together with the surface pointers in one effect step, so the eager `{#each}` update mounts every new
 * row already at the current pointers. The counters sit at the two parse boundaries: `ParseMarkdown` (the `editDisplay`
 * pass of a row and of the background) and the CBS parser the row calls before it.
 *
 * Counted per text: `A0..A3` are the outgoing chat's rows, `B0..B3` the new chat's, `Greeting` is the first message and
 * `back` is the background parse. Counters reset after the settled mount.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'

// chatPage reads the live selected chat; it is set once the stores module is imported, because a mock factory that awaited that module would wait on the module importing the mock.
const log = vi.hoisted(() => ({ parse: [] as string[], cbs: [] as string[], seq: [] as string[], chatDependentCbs: false, chatPage: (): number => 0, db: (): unknown => undefined, selId: (): number => 0 }))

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
import { changeChatTo } from 'src/ts/globalApi.svelte'
import { DBState, selIdState, selectedCharID, ReloadGUIPointer, ReloadChatPointer } from 'src/ts/stores.svelte'
import { registerGuiReloadHook } from 'src/ts/guiReloadHooks'
import { recordCaughtError } from 'src/ts/caughtErrors'
import type { Message } from 'src/ts/storage/database.svelte'

log.db = () => DBState.db
log.selId = () => selIdState.selId
log.chatPage = () => (DBState.db as unknown as { characters: { chatPage: number }[] }).characters[0].chatPage

type TestChat = { id: string, message: Message[] }
type TestCharacter = { chaId: string, type: string, name: string, image: string, backgroundHTML: string, chatPage: number, chats: TestChat[] }

function msgs(prefix: string, ids: string): Message[] {
    return [0, 1, 2, 3].map((i) => ({ chatId: `${ids}${i}`, role: i % 2 ? 'char' : 'user', data: `${prefix}${i}` }))
}
function chatA(): TestChat { return { id: 'chatA', message: msgs('A', 'a') } }
function chatB(): TestChat { return { id: 'chatB', message: msgs('B', 'b') } }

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

// The mounted list and background over a character holding chat A (selected) and `second`.
async function setup(second: TestChat): Promise<TestCharacter> {
    vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
    DBState.db = {
        username: 'User', userIcon: '', autoTranslate: false,
        autoScrollToNewMessage: false, alwaysScrollToNewMessage: false,
        chatLoadInitialPages: 5, chatLoadAdditionalPages: 2,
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
    apps.push(mount(ShellMessageList, { target: host, props: { character, host } as never }) as Record<string, unknown>)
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
    vi.mocked(recordCaughtError).mockClear()
})

afterEach(async () => {
    for (const app of apps) await unmount(app)
    apps = []
    target?.remove()
    vi.unstubAllGlobals()
    resetChatSurfaceForTests()
    ReloadChatPointer.set({})
    resetCounters()
})

describe('warm chat switch through the real changeChatTo (shell list installed)', () => {
    // R2: regression reproducer. Base: each B row and the background parse twice, and each B row runs its CBS twice.
    test('each new row and the background parse once; outgoing rows and the first message keep their counts', async () => {
        await setup(chatB())
        changeChatTo(1)
        await settle()

        expect(parses()).toEqual({ Greeting: 1, B0: 1, B1: 1, B2: 1, B3: 1, back: 1 })
        expect(cbsRuns()).toEqual({ A0: 1, A1: 1, A2: 1, A3: 1, Greeting: 1, B0: 1, B1: 1, B2: 1, B3: 1 })
        expectNoBoundaryFailure()
    })

    // G2: regression reproducer for the kept-row parse. Base: each kept row parses twice.
    test('a switch to a deep copy keeps the row nodes and parses each kept row once', async () => {
        await setup({ id: 'chatA2', message: msgs('A', 'a') })
        const nodes = [...document.querySelectorAll('article[data-part="chat-message"]')]
        nodes.forEach((node, i) => node.setAttribute('data-test-tag', String(i)))
        expect(nodes.length).toBeGreaterThan(0)
        changeChatTo(1)
        await settle()

        const kept = [...document.querySelectorAll('article[data-part="chat-message"]')]
        expect(kept.map((node) => node.getAttribute('data-test-tag'))).toEqual(nodes.map((_, i) => String(i)))
        expect(parses()).toEqual({ Greeting: 1, A0: 1, A1: 1, A2: 1, A3: 1, back: 1 })
        // A kept row's CBS run is a pre-existing cost the switch does not add to: at most the three runs the base switch gives it.
        const cbs = cbsRuns()
        for (const text of ['A0', 'A1', 'A2', 'A3']) expect(cbs[text]).toBeLessThanOrEqual(3)
        expectNoBoundaryFailure()
    })

    // G6: regression reproducer for the chat-pointer reset. Base: B1 parses twice like every base row.
    test('a stale chat pointer entry is cleared by the switch and the row it named parses once', async () => {
        await setup(chatB())
        ReloadChatPointer.set({ 1: 5 })
        await settle()
        resetCounters()
        changeChatTo(1)
        await settle()

        const { get } = await import('svelte/store')
        expect(get(ReloadChatPointer)).toEqual({})
        expect(chatSurface.heldChat).toEqual({})
        expect(parses().B1).toBe(1)
        expectNoBoundaryFailure()
    })

    // G3: regression reproducer. Base flushes every B row's first parse before the bump, and so before the hook.
    test('the GUI reload hook runs, and sees the target chat, before every new row parses', async () => {
        await setup(chatB())
        const stop = registerGuiReloadHook(() => {
            log.seq.push(`hook:${(DBState.db as unknown as { characters: TestCharacter[] }).characters[0].chatPage}`)
        })
        changeChatTo(1)
        await settle()
        stop()

        const hookAt = log.seq.indexOf('hook:1')
        expect(hookAt).toBeGreaterThanOrEqual(0)
        expect(log.seq).not.toContain('hook:0')
        for (let i = 0; i < log.seq.length; i++) {
            if (/^parse:B\d$/.test(log.seq[i])) expect(i).toBeGreaterThan(hookAt)
        }
    })

    // G8: compatibility guard (passes before and after). A chat-dependent CBS output makes each outgoing row parse once.
    test('known limitation: with a chat-dependent CBS output each outgoing row parses once', async () => {
        log.chatDependentCbs = true
        await setup(chatB())
        changeChatTo(1)
        await settle()

        const outgoing = parses()
        expect([outgoing.A0, outgoing.A1, outgoing.A2, outgoing.A3]).toEqual([1, 1, 1, 1])
    })
})

describe('reloads that are not a chat switch', () => {
    // G1: the first message re-parses like every other row: its page can be chosen in the display pass, where only the pointers tell it to draw again (#2887).
    test('a plain GUI pointer bump re-parses every list row, the first message and the background once', async () => {
        await setup(chatB())
        ReloadGUIPointer.update((n) => n + 1)
        await settle()

        expect(parses()).toEqual({ Greeting: 1, A0: 1, A1: 1, A2: 1, A3: 1, back: 1 })
        expectNoBoundaryFailure()
    })

    // G7: compatibility guard (passes before and after). Kills a tracked pointer read in the commit.
    test('a one-row chat pointer change re-parses that row only', async () => {
        await setup(chatB())
        ReloadChatPointer.update((map) => ({ ...map, 1: 1 }))
        await settle()

        expect(parses()).toEqual({ A1: 1 })
        expectNoBoundaryFailure()
    })
})
