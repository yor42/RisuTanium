// @vitest-environment happy-dom

/**
 * Slash autocomplete of slash stage S2 through the REAL `DefaultChatScreen.svelte` (the classic
 * composer), the REAL `SlashSuggest.svelte`, `slashSuggest.ts`, `composerActions.svelte.ts` and
 * `composerDrafts.svelte.ts`. The mock stack is that of DefaultChatScreen.composer.svelte.test.ts,
 * except that `command.ts` keeps its real `splitCommandLine` and the module readers and loaders
 * are controllable spies.
 *
 * Test kinds: every row opens the list or reads its attributes through the composer, so each fails
 * on the base (no list exists there); "guard:" rows pass before and after.
 */

import { flushSync, mount, tick, unmount } from 'svelte'
import { writable, get } from 'svelte/store'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

//#region module mocks

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as any })
    const scrollToMessage = $state({ value: -1 })
    const additionalChatMenu = $state([] as any[])
    const additionalFloatingActionButtons = $state([] as any[])
    const chatPanelStore = $state([] as any[])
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
vi.mock(import('src/ts/process/command'), async (importOriginal) => ({
    ...(await importOriginal()),
    processMultiCommand: processMultiCommandMock,
}) as unknown as typeof import('src/ts/process/command'))

vi.mock(import('src/ts/process/files/inlays'), () => ({
    getInlayAsset: vi.fn(async () => ({ type: 'image', data: '' })),
    getInlayDraftPreview: vi.fn(async () => ({ kind: 'media', type: 'image', url: '' })),
    forgetInlayRender: vi.fn(async () => {}),
    writeInlayImage: vi.fn(async () => 'inlay-id'),
}) as unknown as typeof import('src/ts/process/files/inlays'))

const postChatFileMock = vi.hoisted(() => vi.fn(async (_query: unknown, ..._rest: unknown[]): Promise<Array<{ type: string, data: string, name?: string }> | null> => []))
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

const moduleBox = vi.hoisted(() => ({ loaded: [] as unknown[], ensure: {} as Record<string, ReturnType<typeof import('vitest').vi.fn>> }))
vi.mock(import('src/ts/process/moduleEnsure'), async (importOriginal) => {
    const { vi: vitest } = await import('vitest')
    moduleBox.ensure = {
        ensureModulesOrAlert: vitest.fn(async () => true),
        ensureModulesForOrigin: vitest.fn(async () => {}),
        ensureCurrentModules: vitest.fn(async () => true),
        ensureCurrentModulesOrAlert: vitest.fn(async () => true),
    }
    return { ...(await importOriginal()), ...moduleBox.ensure } as unknown as typeof import('src/ts/process/moduleEnsure')
})
vi.mock(import('src/ts/process/modules'), () => ({
    getModuleLorebooks: vi.fn(() => []),
    getModuleTriggers: vi.fn(() => moduleBox.loaded),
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
    const DBState = stores.DBState as unknown as { db: any }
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
        setDatabase: vi.fn((d: unknown) => { DBState.db = d }),
        getCurrentCharacter: vi.fn(getCurrentCharacter),
        getCurrentChat: vi.fn(getCurrentChat),
        setCurrentCharacter: vi.fn((char: unknown) => {
            DBState.db.characters ??= []
            DBState.db.characters[get(selectedCharID)] = char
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
// Like the real unit, each accepted call owns an abort signal its registration stops and relays its
// caller's abort to; `unitSignals` records them in call order.
const unitSignals = vi.hoisted(() => [] as AbortSignal[])
// The registry the real unit registers in; set once the module under test is imported.
const registry = vi.hoisted(() => ({ registerWork: null as null | ((origin: { chaId: string, chatId: string }, stop: () => void, kind: 'reply') => { end: () => void }) }))
const sendChatMock = vi.hoisted(() => vi.fn(async (_index: number, arg: { signal?: AbortSignal, continue?: boolean, origin?: { chaId: string, chatId: string } }) => {
    if (get(doingChatMock as never)) {
        return false
    }
    doingChatMock.set(true)
    const unit = new AbortController()
    unitSignals.push(unit.signal)
    const abortUnit = () => unit.abort()
    arg.signal?.addEventListener('abort', abortUnit)
    const handle = arg.origin ? registry.registerWork!(arg.origin, abortUnit, 'reply') : null
    try {
        const queued = sendChatGateQueue.shift()
        await (queued ? queued.gate : generationGateBox.current)
        return true
    } finally {
        handle?.end()
        arg.signal?.removeEventListener('abort', abortUnit)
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
// Records the props the screen hands the message list, so a test can drive the
// tree handlers exactly as a row would.
const chatsPropsSeen = vi.hoisted(() => [] as Array<Record<string, unknown>>)
vi.mock('./Chats.svelte', () => ({
    default: (_target: unknown, props: Record<string, unknown>) => {
        chatsPropsSeen.push(props)
        return { destroy: () => {} }
    },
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

import { DBState, selectedCharID } from 'src/ts/stores.svelte'
import { language } from 'src/lang'
import { compositionEnd, compositionStart, enterKeydown, imeEventSequence } from 'src/ts/ime/tests/imeEventSequence'
import DefaultChatScreen from './DefaultChatScreen.svelte'
import { isComposerBusy, isComposerLocked, isAutoModeActive, resetComposerActionsForTests } from 'src/ts/process/composerActions.svelte'
import { isWriting, registerWork } from 'src/ts/process/chatOrigin'
import { resetRunningRepliesForTests, setRunningReplies, type RunningReplyEntry } from 'src/ts/nativeReply/runningReplies.svelte'
import { resetPageStateForTests, setReconcileTrigger } from 'src/ts/nativeReply/pageState'
import { resetRelistForTests } from 'src/ts/nativeReply/runningRelist.svelte'
import { hasLocalDrafts, hasMessageEditorDrafts, resetLocalDraftsForTest } from 'src/ts/localDrafts'
import * as composerDrafts from 'src/ts/process/composerDrafts.svelte'
import { preLoadChat, retryLegacyColdChatLoad } from 'src/ts/process/coldstorage.svelte'
import { forgetInlayRender, getInlayAsset, getInlayDraftPreview } from 'src/ts/process/files/inlays'
import { coldStorageHeader, formatColdStorageLoadError } from 'src/ts/process/coldstorageData'
import { addActiveStream, noteStreamText, resetActiveStreamsForTest } from 'src/ts/process/activeStreams'

//#region fixtures

let idSeq = 0
function freshId(prefix: string): string {
    idSeq += 1
    return `${prefix}-${idSeq}`
}

function baseDb(overrides: Record<string, unknown> = {}) {
    return {
        characters: [] as unknown[],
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
        ...overrides,
    }
}

function makeMessage(role: string, data: string, overrides: Record<string, unknown> = {}) {
    return { role, data, ...overrides }
}

function makeChat(id: string | undefined, messages: unknown[] = [], overrides: Record<string, unknown> = {}) {
    return {
        id,
        message: messages,
        scriptstate: {},
        note: '',
        localLore: [],
        ...overrides,
    }
}

function makeCharacter(chaId: string | undefined, chats: unknown[], overrides: Record<string, unknown> = {}) {
    return {
        chaId,
        name: chaId ?? 'unnamed',
        type: 'character',
        chatPage: 0,
        chats,
        triggerscript: [],
        customscript: [],
        globalLore: [],
        desc: `${chaId ?? 'unnamed'}-desc`,
        firstMessage: 'greeting',
        alternateGreetings: [],
        largePortrait: false,
        removedQuotes: true,
        creatorNotes: '',
        image: '',
        ttsMode: 'none',
        additionalAssets: [],
        ...overrides,
    }
}

function makeGroup(chaId: string, chats: unknown[], overrides: Record<string, unknown> = {}) {
    return {
        chaId,
        name: chaId,
        type: 'group',
        chatPage: 0,
        chats,
        ttsMode: 'none',
        ...overrides,
    }
}

function installDb(characters: unknown[], overrides: Record<string, unknown> = {}) {
    DBState.db = baseDb(overrides) as never
    DBState.db.characters = characters as never
    selectedCharID.set(0)
}

/** The live character at `index`, read through the reactive proxy. */
function liveChar(index: number): any {
    return (DBState.db as any).characters[index]
}

//#endregion

//#region mount / DOM helpers

const mountedTargets: HTMLElement[] = []
const mountedInstances: unknown[] = []

function mountScreen() {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mountedTargets.push(target)
    const instance = mount(DefaultChatScreen, { target, props: {} })
    mountedInstances.push(instance)
    flushSync()
    return { target, instance }
}

async function unmountScreen(instance: unknown) {
    const idx = mountedInstances.indexOf(instance)
    if (idx !== -1) mountedInstances.splice(idx, 1)
    await unmount(instance as never).catch(() => {})
}

async function settle() {
    flushSync()
    await tick()
    flushSync()
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
    const start = Date.now()
    while (!predicate()) {
        if (Date.now() - start > timeoutMs) {
            throw new Error('waitFor: condition not met within timeout')
        }
        await new Promise((r) => setTimeout(r, 5))
        flushSync()
    }
}

function mainTextarea(target: HTMLElement): HTMLTextAreaElement {
    return target.querySelector<HTMLTextAreaElement>('textarea.text-input-area')!
}
function translateTextarea(target: HTMLElement): HTMLTextAreaElement | null {
    return target.querySelector<HTMLTextAreaElement>('#messageInputTranslate')
}
function sendButton(target: HTMLElement): HTMLButtonElement {
    return target.querySelector<HTMLButtonElement>('.button-icon-send')!
}
function busyButton(target: HTMLElement): HTMLButtonElement | null {
    return Array.from(target.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.getAttribute('aria-label') === language.chatShellStop) ?? null
}
function stagedFilePreviews(target: HTMLElement): HTMLImageElement[] {
    return Array.from(target.querySelectorAll<HTMLImageElement>('img[alt="Inlay"]'))
}
function stagedFileRemoveButtons(target: HTMLElement): HTMLButtonElement[] {
    return Array.from(target.querySelectorAll<HTMLButtonElement>('button.absolute'))
}

function typeInto(textarea: HTMLTextAreaElement, value: string) {
    textarea.value = value
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
}

function pressEnter(textarea: HTMLTextAreaElement, opts: { shiftKey?: boolean } = {}) {
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, shiftKey: opts.shiftKey ?? false }))
}

function openComposerMenu(target: HTMLElement) {
    const buttons = Array.from(target.querySelectorAll<HTMLButtonElement>('button'))
    const menuButton = buttons.find((b) => b.getAttribute('aria-label') === language.menu)
    if (!menuButton) throw new Error('composer menu (hamburger) button not found')
    menuButton.click()
    flushSync()
}

function clickMenuItemByLabel(target: HTMLElement, labelText: string) {
    const item = Array.from(target.querySelectorAll<HTMLElement>('div')).find((d) => {
        const span = d.querySelector(':scope > span')
        return span?.textContent?.trim() === labelText
    })
    if (!item) throw new Error(`menu item not found: ${labelText}`)
    item.click()
}

/**
 * Registers one `pluginV2.editinput` hook (a real plugin's own shape) whose
 * successive invocations are gated one at a time via `nextGate()`. A call for
 * which no gate was queued passes its text through at once -- the same as a
 * real install with no hook at all. Identical technique to composerActions.svelte.test.ts.
 */
function installEditinputQueue() {
    let callIndex = 0
    const queue: Array<{ gate: Promise<void>, markReached: () => void } | undefined> = []
    pluginV2Mock.editinput.add(async (data: string) => {
        const entry = queue[callIndex]
        callIndex++
        if (!entry) {
            return data
        }
        entry.markReached()
        await entry.gate
        return data
    })
    return {
        nextGate() {
            let release: () => void = () => {}
            const gate = new Promise<void>((res) => { release = res })
            let markReached: () => void = () => {}
            const reached = new Promise<void>((res) => { markReached = res })
            queue.push({ gate, markReached })
            return { release, reached }
        },
    }
}

/** Holds the NEXT `sendChat` call's own gate open, independent of any other. */
function gateNextGeneration() {
    let release: () => void = () => {}
    const gate = new Promise<void>((res) => { release = res })
    sendChatGateQueue.push({ gate })
    return release
}

//#endregion

// The dynamic imports of the composer and its slash engine can exceed the default hook timeout when many files run in parallel.
beforeAll(async () => {
    registry.registerWork = registerWork
    const jsonLua = await readFile(resolve(process.cwd(), 'public/lua/json.lua'), 'utf8')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(jsonLua, { status: 200 })))
    // The list loads its engine on the first slash; loading it here keeps that step to one macrotask.
    await import('src/ts/process/slashSuggest')
    await import('src/ts/process/modules')
}, 60_000)

beforeEach(() => {
    idSeq = 0
})

afterEach(async () => {
    const instances = mountedInstances.splice(0)
    for (const instance of instances) {
        await unmount(instance as never).catch(() => {})
    }
    mountedTargets.splice(0).forEach((t) => t.remove())
    document.body.replaceChildren()
    resetLocalDraftsForTest()
    resetComposerActionsForTests()
    pluginV2Mock.editinput.clear()
    processMultiCommandMock.mockReset()
    processMultiCommandMock.mockImplementation(async () => false)
    sendChatMock.mockClear()
    unitSignals.splice(0)
    sendChatGateQueue.splice(0)
    generationGateBox.current = Promise.resolve()
    doingChatMock.set(false)
    resetRunningRepliesForTests()
    resetRelistForTests()
    resetPageStateForTests()
    vi.useRealTimers()
    isExpTranslatorMock.mockReset()
    isExpTranslatorMock.mockReturnValue(false)
    translateMock.mockReset()
    translateMock.mockResolvedValue('')
    postChatFileMock.mockReset()
    postChatFileMock.mockResolvedValue([])
})

describe('slash autocomplete in the classic composer', () => {
    // Draft records outlive a mount and the fixture ids repeat from test to test.
    beforeEach(() => { composerDrafts.resetComposerDraftsForTests() })

    function setup(overrides: Record<string, unknown> = {}, characterOverrides: Record<string, unknown> = {}) {
        const chat = makeChat(freshId('chat'), [])
        const char = makeCharacter(freshId('cha'), [chat], characterOverrides)
        installDb([char], overrides)
        moduleBox.loaded = []
        const { target } = mountScreen()
        return { target, input: mainTextarea(target), key: { chaId: char.chaId as string, chatId: chat.id as string } }
    }

    // Types as the user does: focus, set the value and the caret, then the input event.
    // `type` waits one macrotask for the list engine, so the engine's modules are loaded once before the cases run.
    beforeAll(async () => {
        await Promise.all([
            import('src/ts/process/slashSuggest'),
            import('src/ts/process/modules'),
            import('src/ts/process/chatOrigin'),
            import('src/ts/model/modellist'),
            import('src/ts/chatShell/chatListModel'),
            import('src/ts/process/customCommands'),
        ])
    })

    async function type(input: HTMLTextAreaElement, text: string, caret = text.length) {
        input.focus()
        input.value = text
        input.setSelectionRange(caret, caret)
        input.dispatchEvent(new Event('input', { bubbles: true }))
        flushSync()
        // The list loads its engine the first time the draft holds a slash.
        await new Promise((resolve) => setTimeout(resolve, 0))
        flushSync()
    }

    function press(input: HTMLTextAreaElement, key: string, init: KeyboardEventInit = {}) {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
        input.dispatchEvent(event)
        flushSync()
        return event
    }

    const options = (target: HTMLElement) => Array.from(target.querySelectorAll<HTMLElement>('[data-part="chat-slash-option"]'))
    const names = (target: HTMLElement) => options(target).map((option) => option.querySelector('[data-part="chat-slash-name"]')?.textContent)
    const manual = (comment: string) => ({ comment, type: 'manual', conditions: [], effect: [{ type: 'systemprompt', location: 'historyend', value: 'x' }], lowLevelAccess: false })

    test('T2.1 a slash opens the list above the field and the field names it (T2.4)', async () => {
        const { target, input } = setup()
        await type(input, '/ech')
        expect(names(target)).toEqual(['/echo'])
        const list = target.querySelector('[role="listbox"]')!
        expect(input.getAttribute('aria-autocomplete')).toBe('list')
        expect(input.getAttribute('aria-controls')).toBe(list.id)
        expect(input.getAttribute('aria-activedescendant')).toBe(options(target)[0].id)
        press(input, 'Escape')
        expect(options(target)).toHaveLength(0)
        expect(input.hasAttribute('aria-controls')).toBe(false)
    })

    for (const sendWithEnter of [true, false]) {
        test(`T2.2 (sendWithEnter ${sendWithEnter}) Enter accepts a partial name; a full name keeps the existing Enter handling`, async () => {
            const { target, input, key } = setup({ sendWithEnter })
            await type(input, '/ech')
            const accepted = press(input, 'Enter')
            // The list took the key: the draft is the completed name, which a send would have taken away.
            expect(accepted.defaultPrevented).toBe(true)
            expect(composerDrafts.peek(key).messageInput).toBe('/echo ')
            expect(processMultiCommandMock).not.toHaveBeenCalled()
            await type(input, '/echo')
            expect(options(target)).toHaveLength(1)
            const existing = press(input, 'Enter')
            // With the setting on, the existing handler sends (and prevents the newline); off, a plain Enter is left to the field.
            expect(existing.defaultPrevented).toBe(sendWithEnter)
            if (sendWithEnter) {
                await waitFor(() => processMultiCommandMock.mock.calls.length > 0)
                expect(processMultiCommandMock.mock.calls.map((call) => call[0])).toEqual(['/echo'])
            } else {
                expect(processMultiCommandMock).not.toHaveBeenCalled()
                expect(composerDrafts.peek(key).messageInput).toBe('/echo')
            }
            await settle()
        })

        test(`T2.2 (sendWithEnter ${sendWithEnter}) Shift+Enter is never taken by the list`, async () => {
            const { input, key } = setup({ sendWithEnter })
            await type(input, '/ech')
            const event = press(input, 'Enter', { shiftKey: true })
            // Taken by the list it would complete the name; the existing rule sends on Shift+Enter only when the setting is off.
            expect(composerDrafts.peek(key).messageInput).not.toBe('/echo ')
            expect(event.defaultPrevented).toBe(!sendWithEnter)
            if (!sendWithEnter) {
                await waitFor(() => processMultiCommandMock.mock.calls.length > 0)
                expect(processMultiCommandMock.mock.calls.map((call) => call[0])).toEqual(['/ech'])
            } else {
                expect(processMultiCommandMock).not.toHaveBeenCalled()
            }
            await settle()
        })
    }

    test('T2.3 nothing is taken during IME composition: Enter with keyCode 229 or isComposing neither accepts nor sends', async () => {
        const { target, input, key } = setup({ sendWithEnter: true })
        await type(input, '/ech')
        for (const init of [{ isComposing: true }, { keyCode: 229 }] as KeyboardEventInit[]) {
            for (const keyName of ['Enter', 'Tab', 'ArrowDown', 'Escape']) {
                expect(press(input, keyName, init).defaultPrevented, keyName).toBe(false)
            }
        }
        expect(composerDrafts.peek(key).messageInput).toBe('/ech')
        expect(options(target)).toHaveLength(1)
        expect(processMultiCommandMock).not.toHaveBeenCalled()
    })

    test('T2.5 /trigger lists the manual triggers of the character and of the loaded modules, and starts no load', async () => {
        const { target, input } = setup({}, { triggerscript: [manual('scene'), { ...manual('auto'), type: 'start' }] })
        moduleBox.loaded = [manual('fromModule')]
        await type(input, '/trigger ')
        expect(names(target)).toEqual(['scene', 'fromModule'])
        for (const [name, spy] of Object.entries(moduleBox.ensure)) expect(spy, name).not.toHaveBeenCalled()
    })

    test('T2.9 a tap on /trigger accepts it and the list reopens on the trigger names', async () => {
        const { target, input, key } = setup({}, { triggerscript: [manual('scene'), manual('battle')] })
        await type(input, '/tri')
        options(target)[0].click()
        await settle()
        expect(composerDrafts.peek(key).messageInput).toBe('/trigger ')
        expect(names(target)).toEqual(['scene', 'battle'])
        options(target)[0].click()
        await settle()
        expect(composerDrafts.peek(key).messageInput).toBe('/trigger scene')
        expect(options(target)).toHaveLength(0)
    })

    test('T2.6 a draft held by a Send never opens the list', async () => {
        const chat = makeChat(freshId('chat'), [])
        const char = makeCharacter(freshId('cha'), [chat])
        installDb([char], { sendWithEnter: true })
        const editinput = installEditinputQueue()
        const gate = editinput.nextGate()
        const { target } = mountScreen()
        const input = mainTextarea(target)
        typeInto(input, 'hello')
        pressEnter(input)
        await gate.reached
        expect(isComposerLocked()).toBe(true)
        await type(input, '/ech')
        expect(options(target)).toHaveLength(0)
        expect(press(input, 'Tab').defaultPrevented).toBe(false)
        gate.release()
        await settle()
    })
})
