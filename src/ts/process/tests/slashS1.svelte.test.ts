/**
 * Slash engine stage S1 through the real composer, command line and trigger engine: /setinput
 * (T1.1, T1.6), /sendas name= (T1.2, T1.8, T1.9), group /speak (T1.3), noteWrite (T1.5),
 * upstream lines (T1.4).
 *
 * The fixtures, mocks and helpers are those of commandLineOrigin.svelte.test.ts: the provider
 * request, the scripts, Lua and the modules they import are mocked; the composer, the command
 * line and the trigger engine are real, over a real $state database. The parser is an identity
 * stand-in. Tests titled "guard:" pass before and after the stage.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable, get } from 'svelte/store'
import type { Database, Chat, Message, character } from 'src/ts/storage/database.svelte'
import type { toSaveType } from 'src/ts/storage/risuSave'
// Installs the real `globalThis.safeStructuredClone`, the same way
// `src/main.ts` does (`import "./ts/polyfill"`).
import 'src/ts/polyfill'

//#region module mocks

const requestChatDataMock = vi.hoisted(() => vi.fn())
const alertErrorMock = vi.hoisted(() => vi.fn())
const setDatabaseMock = vi.hoisted(() => vi.fn())
const downloadFileMock = vi.hoisted(() => vi.fn(async (_name: string, _data: string) => {}))
const selectMultipleFileMock = vi.hoisted(() => vi.fn())
const platformBox = vi.hoisted(() => ({ isTauri: false }))
const isLastCharPunctuationMock = vi.hoisted(() => vi.fn())
const interceptedSleeps = vi.hoisted(() => new Map<number, { latch: Promise<void>, markReached: () => void }>())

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

vi.mock('dompurify', () => ({
    default: { addHook: vi.fn(), sanitize: (v: string) => v },
}))

vi.mock(import('src/ts/platform'), () => ({
    get isTauri() { return platformBox.isTauri },
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        CharEmotion: writable({}),
        selectedCharID: writable(-1),
        selIdState: { selId: 0 },
        ReloadChatPointer: writable({} as Record<number, number>),
        ReloadGUIPointer: writable(0),
        CurrentTriggerIdStore: writable(null),
        additionalChatMenu: [],
        additionalFloatingActionButtons: [],
        additionalHamburgerMenu: [],
        additionalSettingsMenu: [],
        bodyIntercepterStore: [],
        chatPanelStore: [],
    } as unknown as typeof import('src/ts/stores.svelte')
})

// `setDatabase` mirrors the one effect of the real normaliser that a command
// write can reach: every chat's `isStreaming` is reset.
vi.mock(import('src/ts/storage/database.svelte'), async () => {
    const stores = await import('src/ts/stores.svelte')
    const live = stores.DBState as unknown as { db: { characters: Array<{ chatPage: number, chats: Array<{ isStreaming?: boolean }> }> } }
    const currentCharacter = () => live.db.characters[get(stores.selectedCharID)]
    setDatabaseMock.mockImplementation((d: unknown) => {
        const data = d as typeof live.db
        for (const char of data.characters) {
            for (const chat of char.chats ?? []) {
                chat.isStreaming = false
            }
        }
        live.db = data
    })
    return {
        appVer: '0.0.0',
        changeToPreset: vi.fn(),
        presetTemplate: { name: 'test-preset' },
        getDatabase: vi.fn(() => live.db),
        setDatabase: setDatabaseMock,
        getCurrentCharacter: vi.fn(() => currentCharacter()),
        getCurrentChat: vi.fn(() => {
            const char = currentCharacter()
            return char?.chats?.[char.chatPage]
        }),
        setCurrentChat: vi.fn(),
    } as unknown as typeof import('src/ts/storage/database.svelte')
})

vi.mock(import('src/ts/tokenizer'), () => ({
    ChatTokenizer: class {
        constructor(_extra: number, _mode: string) {}
        async tokenizeChat(_chat: unknown) { return 1 }
    },
    tokenize: vi.fn(async () => 1),
    tokenizeNum: vi.fn(async () => [] as number[]),
}) as unknown as typeof import('src/ts/tokenizer'))

vi.mock(import('src/ts/alert'), () => ({
    alertError: alertErrorMock,
    alertToast: vi.fn(),
    alertInput: vi.fn(async () => ''),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true),
    alertWait: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/parser/chatML'), () => ({
    parseChatML: vi.fn(() => []),
}) as unknown as typeof import('src/ts/parser/chatML'))

vi.mock(import('src/ts/parser/parser.svelte'), () => ({
    hasher: vi.fn(async () => 'hash'),
    risuChatParser: vi.fn((text: string) => text ?? ''),
    assetRegex: /{{asset:[^}]+}}/g,
}) as unknown as typeof import('src/ts/parser/parser.svelte'))

vi.mock(import('src/ts/process/lorebook.svelte'), () => ({
    loadLoreBookV3Prompt: vi.fn(async () => ({ actives: [] })),
}) as unknown as typeof import('src/ts/process/lorebook.svelte'))

vi.mock(import('src/ts/util'), async () => {
    const stores = await import('src/ts/stores.svelte')
    const state = stores.DBState as unknown as { db: { characters: Array<{ chaId?: string, type?: string }> } }
    return {
        findCharacterbyId: (id: string) => {
            for (const candidate of state.db.characters) {
                if (candidate.type !== 'group' && candidate.chaId === id) {
                    return candidate
                }
            }
            return {
                name: 'Unknown Character',
                chaId: globalThis.crypto.randomUUID(),
                type: 'character',
                bias: [],
                desc: '',
                chats: [],
                utilityBot: false,
                inlayViewScreen: false,
                additionalAssets: [],
                emotionImages: [],
                reloadKeys: 0,
            }
        },
        getAuthorNoteDefaultText: vi.fn(() => ''),
        getPersonaPrompt: vi.fn(() => ''),
        getUserName: vi.fn(() => 'User'),
        getUserIcon: vi.fn(() => ''),
        checkPersonaBinded: vi.fn(() => false),
        pickHashRand: vi.fn(() => 0.5),
        replaceAsync: vi.fn(),
        asBuffer: vi.fn(),
        selectSingleFile: vi.fn(),
        selectMultipleFileObjects: selectMultipleFileMock,
        BufferToText: (data: Uint8Array) => new TextDecoder().decode(data),
        parseKeyValue: (template: string) => {
            if (!template) return []
            const kv: [string, string][] = []
            for (const line of template.split('\n')) {
                const [key, value] = line.split('=')
                if (key && value) kv.push([key, value])
            }
            return kv
        },
        isLastCharPunctuation: isLastCharPunctuationMock,
        trimUntilPunctuation: vi.fn((s: string) => s),
        parseToggleSyntax: vi.fn(() => []),
        prebuiltAssetCommand: vi.fn(() => ''),
        // A duration registered in `interceptedSleeps` parks the caller until
        // the test releases it; any other duration is a real timer.
        sleep: vi.fn((ms: number) => {
            const intercepted = interceptedSleeps.get(ms)
            if (intercepted) {
                intercepted.markReached()
                return intercepted.latch
            }
            return new Promise<void>((res) => setTimeout(res, ms))
        }),
    } as unknown as typeof import('src/ts/util')
})

vi.mock(import('src/ts/process/request/request'), () => ({
    requestChatData: requestChatDataMock,
    requestChatDataMain: vi.fn(),
}) as unknown as typeof import('src/ts/process/request/request'))

vi.mock(import('src/ts/process/stableDiff'), () => ({
    stableDiff: vi.fn(),
    generateAIImage: vi.fn(async () => null),
}) as unknown as typeof import('src/ts/process/stableDiff'))

vi.mock(import('src/ts/process/scripts'), async () => {
    return {
        processScript: vi.fn(async (_char: unknown, text: string) => text),
        processScriptFull: vi.fn(async (_char: unknown, text: string) => ({ data: text, emoChanged: false })),
        risuChatParser: vi.fn((text: string) => text ?? ''),
    } as unknown as typeof import('src/ts/process/scripts')
})

vi.mock(import('src/ts/process/exampleMessages'), () => ({
    exampleMessage: vi.fn(() => []),
}) as unknown as typeof import('src/ts/process/exampleMessages'))

vi.mock(import('src/ts/process/tts'), () => ({
    sayTTS: vi.fn(),
}) as unknown as typeof import('src/ts/process/tts'))

vi.mock(import('src/ts/process/ttsHooks'), () => ({
    registerTTSPreprocessor: vi.fn(),
    unregisterTTSPreprocessor: vi.fn(),
    registerTTSPostprocessor: vi.fn(),
    unregisterTTSPostprocessor: vi.fn(),
}) as unknown as typeof import('src/ts/process/ttsHooks'))

vi.mock(import('src/ts/process/memory/supaMemory'), () => ({
    supaMemory: vi.fn(),
}) as unknown as typeof import('src/ts/process/memory/supaMemory'))

vi.mock(import('src/ts/process/group'), () => ({
    groupOrder: vi.fn((order: unknown) => order),
}) as unknown as typeof import('src/ts/process/group'))

vi.mock(import('src/ts/process/memory/hypamemory'), () => ({
    HypaProcesser: class {
        async addText() {}
        async similaritySearch() { return [] }
    },
}) as unknown as typeof import('src/ts/process/memory/hypamemory'))

vi.mock(import('src/ts/process/embedding/addinfo'), () => ({
    additionalInformations: vi.fn(async () => ''),
}) as unknown as typeof import('src/ts/process/embedding/addinfo'))

vi.mock(import('src/ts/process/files/inlays'), () => ({
    getInlayAsset: vi.fn(),
    getInlayAssetBlob: vi.fn(async () => undefined),
    writeInlayImage: vi.fn(async () => 'inlay-id'),
    postInlayAsset: vi.fn(),
}) as unknown as typeof import('src/ts/process/files/inlays'))

vi.mock(import('src/ts/process/models/modelString'), () => ({
    getGenerationModelString: vi.fn(() => undefined),
}) as unknown as typeof import('src/ts/process/models/modelString'))

vi.mock(import('src/ts/process/inlayScreen'), () => ({
    runInlayScreen: vi.fn((_char: unknown, text: string) => ({ text, promise: undefined })),
}) as unknown as typeof import('src/ts/process/inlayScreen'))

vi.mock(import('src/ts/process/prereroll'), () => ({
    addRerolls: vi.fn(),
    Prereroll: vi.fn(() => undefined),
    PreUnreroll: vi.fn(() => undefined),
}) as unknown as typeof import('src/ts/process/prereroll'))

vi.mock(import('src/ts/process/transformers'), () => ({
    runImageEmbedding: vi.fn(),
}) as unknown as typeof import('src/ts/process/transformers'))

vi.mock(import('src/ts/process/memory/hanuraiMemory'), () => ({
    hanuraiMemory: vi.fn(),
}) as unknown as typeof import('src/ts/process/memory/hanuraiMemory'))

vi.mock(import('src/ts/process/memory/hypav2'), () => ({
    hypaMemoryV2: vi.fn(),
}) as unknown as typeof import('src/ts/process/memory/hypav2'))

vi.mock(import('src/ts/process/memory/hypav3'), () => ({
    hypaMemoryV3: vi.fn(),
}) as unknown as typeof import('src/ts/process/memory/hypav3'))

// Lua is not part of this suite: wasmoon's loader cannot start under happy-dom.
vi.mock(import('src/ts/process/scriptings'), () => ({
    runLuaEditTrigger: vi.fn(async (_char: unknown, _type: string, formated: unknown) => formated),
    runScripted: vi.fn(async () => undefined),
    runLuaButtonTrigger: vi.fn(async () => undefined),
}) as unknown as typeof import('src/ts/process/scriptings'))

vi.mock(import('src/ts/model/modellist'), () => ({
    getModelInfo: vi.fn(() => ({ id: 'test-model', flags: [] })),
    LLMFlags: {},
}) as unknown as typeof import('src/ts/model/modellist'))

vi.mock(import('src/ts/process/modules'), () => ({
    getModuleAssets: vi.fn(() => []),
    getModuleToggles: vi.fn(() => ''),
    getModuleLorebooks: vi.fn(() => []),
    getModuleTriggers: vi.fn(() => []),
    getModuleRegexScripts: vi.fn(() => []),
    getModules: vi.fn(() => []),
}) as unknown as typeof import('src/ts/process/modules'))

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    readImage: vi.fn(),
    fetchNative: vi.fn(),
    downloadFile: downloadFileMock,
    checkCharOrder: vi.fn(),
    getFetchLogs: vi.fn(),
    aiWatermarkingLawApplies: vi.fn(() => false),
    getFileSrc: vi.fn(async () => ''),
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/translator/translator'), () => ({
    isExpTranslator: vi.fn(() => false),
    translate: vi.fn(async () => ''),
    getLLMCache: vi.fn(),
    searchLLMCache: vi.fn(),
}) as unknown as typeof import('src/ts/translator/translator'))

vi.mock(import('src/ts/plugins/plugins.svelte'), () => ({
    allowedDbKeys: [],
    customProviderStore: { providers: new Map() },
    getV2PluginAPIs: () => ({}),
    handlePluginInstallViaPlugin: vi.fn(),
    pluginV2: { providers: new Map(), chatOutput: new Set() },
}) as unknown as typeof import('src/ts/plugins/plugins.svelte'))

vi.mock(import('src/ts/gui/colorscheme'), () => ({
    changeColorScheme: vi.fn(),
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('src/ts/gui/colorscheme'))

vi.mock(import('src/ts/process/mcp/pluginmcp'), () => ({
    registerMCPModule: vi.fn(),
    unregisterMCPModule: vi.fn(),
}) as unknown as typeof import('src/ts/process/mcp/pluginmcp'))

vi.mock(import('src/ts/process/coldstorage.svelte'), () => ({
    setColdStorageItem: vi.fn(),
    readColdStorageItem: vi.fn(),
}) as unknown as typeof import('src/ts/process/coldstorage.svelte'))

//#endregion

import { processMultiCommand } from 'src/ts/process/command'
import { sendChat, doingChat } from 'src/ts/process/index.svelte'
import { send, runAutoMode, abortChat, resetComposerActionsForTests, type ComposerActionsSource } from 'src/ts/process/composerActions.svelte'
import * as composerDrafts from 'src/ts/process/composerDrafts.svelte'
import { postChatFile } from 'src/ts/process/files/multisend'
import { runTrigger } from 'src/ts/process/triggers'
import { beginWork } from 'src/ts/process/chatOrigin'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import { getCurrentCharacter, getCurrentChat } from 'src/ts/storage/database.svelte'
import { sayTTS } from 'src/ts/process/tts'
import { loadLoreBookV3Prompt } from 'src/ts/process/lorebook.svelte'
import { alertInput } from 'src/ts/alert'
import { DBState, selectedCharID } from 'src/ts/stores.svelte'
import { resetLocalDraftsForTest } from 'src/ts/localDrafts'
import { clearRunningSends } from './activeUnits.test-helpers'

//#region fixtures

type CharacterFixture = Database['characters'][number]

function msg(role: 'user' | 'char', data: string, extra: Record<string, unknown> = {}): Message {
    return { role, data, time: 1, ...extra } as unknown as Message
}

function makeChat(id: string, message: Message[], extra: Record<string, unknown> = {}): Chat {
    return { id, note: '', name: '', localLore: [], fmIndex: -1, message, scriptstate: {}, ...extra } as unknown as Chat
}

function makeCharacter(chaId: string, chats: Chat[], extra: Record<string, unknown> = {}): CharacterFixture {
    return {
        chaId,
        name: chaId,
        type: 'character',
        chatPage: 0,
        firstMessage: 'Hello!',
        alternateGreetings: [],
        desc: `${chaId} description`,
        bias: [],
        replaceGlobalNote: undefined,
        systemPrompt: undefined,
        utilityBot: false,
        inlayViewScreen: false,
        viewScreen: undefined,
        depth_prompt: undefined,
        reloadKeys: 0,
        supaMemory: false,
        triggerscript: [],
        customscript: [],
        globalLore: [],
        chats,
        ...extra,
    } as unknown as CharacterFixture
}

function makeGroup(chaId: string, chats: Chat[]): CharacterFixture {
    return makeCharacter(chaId, chats, {
        type: 'group',
        characters: [],
        characterActive: [],
        characterTalks: [],
    })
}

function installDb(characters: CharacterFixture[]): void {
    DBState.db = {
        formatversion: 5,
        botPresetsId: 0,
        botPresets: [],
        modules: [],
        loadouts: [],
        plugins: [],
        pluginCustomStorage: {},
        characterOrder: characters.map((c) => c.chaId),
        characters,
        statics: { messages: 0 },
        aiModel: 'gpt-3.5-turbo',
        maxContext: 999999,
        maxResponse: 500,
        bias: [],
        mainPrompt: '',
        globalNote: '',
        jailbreakToggle: false,
        chainOfThought: false,
        personaPrompt: false,
        promptPreprocess: false,
        additionalPrompt: '',
        descriptionPrefix: '',
        formatingOrder: ['main', 'description', 'personaPrompt', 'chats', 'lastChat', 'jailbreak', 'lorebook', 'globalNote', 'authorNote'],
        promptTemplate: undefined,
        promptInfoInsideChat: false,
        autoContinueMinTokens: 0,
        autoContinueChat: false,
        igpPrompt: '',
        notification: false,
        removeIncompleteResponse: false,
        streamingDisplayOptimizationMode: 'off',
        ttsAutoSpeech: false,
        presetChain: '',
        outputImageModal: false,
        rememberToolUsage: false,
        supaModelType: 'none',
        hypav2: false,
        hypaV3: false,
        hanuraiEnable: false,
        inlayErrorResponse: false,
        templateDefaultVariables: '',
        personas: [],
        selectedPersona: 0,
        presetRegex: [],
        useSayNothing: false,
        playMessage: false,
        useAutoTranslateInput: false,
        translatorType: '',
    } as unknown as Database
    selectedCharID.set(0)
}

/** One character, `char-0`, whose chat `chat-0` holds one user message, `Hi`. */
function installWorld(): void {
    installDb([makeCharacter('char-0', [makeChat('chat-0', [msg('user', 'Hi')])])])
}

/** Adds `chat-1`, holding `B last`, after `chat-0` of `char-0`. */
function addSecondChat(): void {
    DBState.db.characters[0].chats.push(makeChat('chat-1', [msg('char', 'B last')]))
}

/** Adds `char-1` with one chat, `other-0`, holding `O1` and `O2`; not selected. */
function addSecondCharacter(): void {
    DBState.db.characters.push(makeCharacter('char-1', [makeChat('other-0', [msg('user', 'O1'), msg('char', 'O2')])]))
}

/** Moves the chat on screen to `chat-1` of `char-0`. */
function switchToSecondChat(): void {
    DBState.db.characters[0].chatPage = 1
}

function goHome(): void {
    selectedCharID.set(-1)
}

function texts(chatIndex: number, charIndex = 0): string[] {
    return DBState.db.characters[charIndex].chats[chatIndex].message.map((m) => m.data)
}

function theChat(): Chat {
    return DBState.db.characters[0].chats[0]
}

function contents(): string[] {
    return texts(0)
}

function vars(chatIndex: number, charIndex = 0): Record<string, unknown> {
    return DBState.db.characters[charIndex].chats[chatIndex].scriptstate as Record<string, unknown>
}

function draftKey() {
    return { chaId: 'char-0', chatId: 'chat-0' }
}

function seedDraft(text: string): void {
    composerDrafts.write(draftKey(), (record) => { record.messageInput = text })
}

function draftText(): string {
    return composerDrafts.peek(draftKey()).messageInput
}

type TriggerKind = 'start' | 'manual' | 'output' | 'input'

interface TriggerFixture {
    comment: string
    type: TriggerKind
    conditions: unknown[]
    effect: unknown[]
}

/** A `command` effect of the first trigger format, or a `v2Command` effect of the second. */
type CommandEffectFormat = 'command' | 'v2Command'

const COMMAND_EFFECT_FORMATS: CommandEffectFormat[] = ['command', 'v2Command']

function commandEffect(format: CommandEffectFormat, line: string): unknown {
    return format === 'command'
        ? { type: 'command', value: line }
        : { type: 'v2Command', indent: 0, valueType: 'value', value: line }
}

function trigger(comment: string, type: TriggerKind, effect: unknown[]): TriggerFixture {
    return { comment, type, conditions: [], effect }
}

function setTriggers(charIndex: number, ...triggers: TriggerFixture[]): void {
    ;(DBState.db.characters[charIndex] as unknown as { triggerscript: TriggerFixture[] }).triggerscript = triggers
}

function makeSource(): ComposerActionsSource {
    return { closeMenu: () => {} }
}

/**
 * Runs `onTickEnd` at the end of every generation the composer hands over,
 * after the generation has settled and before the next auto-mode tick starts:
 * the composer plays its send sound there when `playMessage` is on. Returns
 * the restore for the stubbed `Audio` and the original `playMessage`.
 */
function onEveryTickEnd(onTickEnd: () => void): () => void {
    const playMessage = DBState.db.playMessage
    const originalAudio = globalThis.Audio
    DBState.db.playMessage = true
    vi.stubGlobal('Audio', class {
        play(): Promise<void> {
            onTickEnd()
            return Promise.resolve()
        }
    })
    return () => {
        vi.stubGlobal('Audio', originalAudio)
        DBState.db.playMessage = playMessage
    }
}

async function settle(): Promise<void> {
    await new Promise<void>((res) => setTimeout(res, 0))
}

async function until(condition: () => boolean, what: string): Promise<void> {
    for (let i = 0; i < 200; i++) {
        if (condition()) {
            return
        }
        await settle()
    }
    throw new Error(`timed out waiting for: ${what}`)
}

/** Waits for `condition`, and reports whether it held instead of throwing. */
async function reaches(condition: () => boolean): Promise<boolean> {
    for (let i = 0; i < 60; i++) {
        if (condition()) {
            return true
        }
        await settle()
    }
    return condition()
}

interface ControlledStream {
    stream: ReadableStream<{ data: string }>
    push(text: string): void
    close(): void
}

function controlledStream(): ControlledStream {
    let controller: ReadableStreamDefaultController<{ data: string }> | undefined
    const stream = new ReadableStream<{ data: string }>({
        start(c) { controller = c },
    })
    return {
        stream,
        push(text) {
            try { controller?.enqueue({ data: text }) } catch { /* the reader cancelled it */ }
        },
        close() {
            try { controller?.close() } catch { /* the reader cancelled it */ }
        },
    }
}

interface HeldRequest {
    signal: AbortSignal | undefined
    source: ControlledStream
}

const held: HeldRequest[] = []

/**
 * Every provider request from now on returns a stream that already carries
 * `reply N` (N counts the requests) and stays open until the test closes it,
 * or `drain` does.
 */
function holdEveryRequest(): void {
    requestChatDataMock.mockImplementation(async (_arg: unknown, _mode: string, signal?: AbortSignal) => {
        const source = controlledStream()
        held.push({ signal, source })
        source.push(`reply ${held.length}`)
        return { type: 'streaming', result: source.stream }
    })
}

function closeEveryHeldStream(): void {
    for (const request of held) {
        request.source.close()
    }
}

function mockReply(text: string): void {
    requestChatDataMock.mockResolvedValueOnce({ type: 'success', result: text })
}

/** The prompt each provider request was built from, as text. */
function promptOf(callIndex: number): string {
    const arg = requestChatDataMock.mock.calls[callIndex]?.[0] as { formated?: unknown } | undefined
    return JSON.stringify(arg?.formated ?? null)
}

/**
 * Closes every held stream, again and again, until `promise` settles; calls
 * `stop` part-way so a loop that would never end on its own is ended.
 */
async function drain(promise: Promise<unknown>, stop: () => void = () => {}): Promise<void> {
    let done = false
    void promise.then(() => { done = true }, () => { done = true })
    for (let i = 0; i < 80 && !done; i++) {
        closeEveryHeldStream()
        await settle()
        if (i === 25) {
            stop()
        }
    }
    if (!done) {
        throw new Error('the call did not settle although every stream was closed')
    }
}

function settledOutcome<T>(promise: Promise<T>): Promise<T | Error> {
    return promise.then(
        (value) => value,
        (error: unknown) => (error instanceof Error ? error : new Error(String(error))),
    )
}

function makeLatch() {
    let release: () => void = () => {}
    const latch = new Promise<void>((res) => { release = res })
    let markReached: () => void = () => {}
    const reached = new Promise<void>((res) => { markReached = res })
    return { latch, release, reached, markReached }
}

/** The next `/speak` parks until `release`. */
function holdNextSpeak() {
    const { latch, release, reached, markReached } = makeLatch()
    vi.mocked(sayTTS).mockImplementationOnce(async () => { markReached(); await latch })
    return { release, reached }
}

/** The next prompt shown by `/input` parks until `release`, then answers `answer`. */
function holdNextInput(answer: string) {
    const { latch, release, reached, markReached } = makeLatch()
    vi.mocked(alertInput).mockImplementationOnce(async () => { markReached(); await latch; return answer })
    return { release, reached }
}

/** The next lorebook scan parks until `release`, then finds nothing. */
function holdNextScan() {
    const { latch, release, reached, markReached } = makeLatch()
    vi.mocked(loadLoreBookV3Prompt).mockImplementationOnce(async () => { markReached(); await latch; return { actives: [] } as never })
    return { release, reached }
}

/** A trigger `v2Wait` of `seconds` parks until `release`. */
function holdWait(seconds: number) {
    const { latch, release, reached, markReached } = makeLatch()
    interceptedSleeps.set(seconds * 1000, { latch, markReached })
    return { release, reached }
}

/**
 * The trigger button's click, as the chat screen's handler runs it: the chat
 * on screen is read once, at the click, and the run is registered against it.
 * This mirrors the handler; it does not mount it.
 */
async function clickTriggerButton(name: string): Promise<unknown> {
    const char = getCurrentCharacter()
    const chat = getCurrentChat()
    const workHandle = beginWork(char, chat)
    if (!workHandle) {
        throw new Error('the button could not begin work')
    }
    try {
        return await runTrigger(char as character, 'manual', { chat, manualName: name, origin: workHandle.origin })
    } finally {
        workHandle.end()
    }
}

/** A `.po` file with one entry per text, each ended by a blank line. */
function poBody(texts: string[]): string {
    return texts.map((text) => `msgid "${text}"\nmsgstr ""\n\n`).join('')
}

function poFile(...texts: string[]): { name: string, data: Uint8Array } {
    return { name: 'job.po', data: new TextEncoder().encode(poBody(texts)) }
}

/** What the picker answers: the File itself, unread; `postChatFile` reads the text itself. */
function pickedPoFile(...texts: string[]): File {
    return new File([poBody(texts)], 'job.po')
}

/**
 * The chat-screen caller of Post File: it takes the composer record's key and
 * the objects it read that chat through at the click, and hands both on.
 * `postChatFile` is called with the key as its second argument and the hint
 * `{owner, chat}` as its third: the chat the click was made in.
 */
function clickPostFile(query: string | { name: string, data: Uint8Array }): ReturnType<typeof postChatFile> {
    const char = getCurrentCharacter()
    const chat = getCurrentChat()
    const key = { chaId: char.chaId as string, chatId: chat.id as string }
    return postChatFile(query, key, { owner: char, chat })
}

const marks = { tracker: { character: [] as string[] } }

beforeEach(() => {
    requestChatDataMock.mockReset()
    requestChatDataMock.mockResolvedValue({ type: 'success', result: 'unexpected request.' })
    alertErrorMock.mockReset()
    downloadFileMock.mockReset()
    downloadFileMock.mockImplementation(async () => {})
    selectMultipleFileMock.mockReset()
    setDatabaseMock.mockClear()
    vi.mocked(loadLoreBookV3Prompt).mockClear()
    vi.mocked(sayTTS).mockReset()
    vi.mocked(alertInput).mockReset()
    vi.mocked(alertInput).mockImplementation(async () => '')
    platformBox.isTauri = false
    isLastCharPunctuationMock.mockReset()
    isLastCharPunctuationMock.mockReturnValue(true)
    interceptedSleeps.clear()
    held.length = 0
    resetLocalDraftsForTest()
    resetCharacterSaveMarksForTest()
    marks.tracker = { character: [] }
    installCharacterSaveMarks({ tracker: marks.tracker as unknown as toSaveType, schedule: () => {} })
    clearRunningSends()
})

afterEach(() => {
    closeEveryHeldStream()
    resetComposerActionsForTests()
    resetCharacterSaveMarksForTest()
    selectedCharID.set(-1)
})

//#endregion

//#region slash S1 fixtures

/** A group `grp` of members `bob` (Bob) and `amy` (Amy), with `messages` in its chat `chat-0`. */
function installGroup(messages: Message[]): void {
    installDb([
        makeCharacter('grp', [makeChat('chat-0', messages)], {
            type: 'group',
            characters: ['bob', 'amy'],
            characterActive: [true, true],
            characterTalks: [1, 1],
        }),
        makeCharacter('bob', [], { name: 'Bob' }),
        makeCharacter('amy', [], { name: 'Amy' }),
    ])
}

function groupTexts(): Message[] {
    return DBState.db.characters[0].chats[0].message
}

function seedDraftOf(chaId: string, text: string): void {
    composerDrafts.write({ chaId, chatId: 'chat-0' }, (record) => { record.messageInput = text })
}

function draftOf(chaId: string): string {
    return composerDrafts.peek({ chaId, chatId: 'chat-0' }).messageInput
}

const line0 = { chaId: 'char-0', chatId: 'chat-0' }

function triggerCharacter(): character {
    return DBState.db.characters[0] as unknown as character
}

//#endregion

describe('T1.1 /setinput replaces the draft', () => {
    test('typed in the composer, the draft becomes the text and nothing is sent', async () => {
        installWorld()
        seedDraft('/setinput hi there')
        await send(makeSource())

        expect(draftText()).toBe('hi there')
        expect(contents()).toEqual(['Hi'])
        expect(requestChatDataMock).not.toHaveBeenCalled()
    })

    test.each(COMMAND_EFFECT_FORMATS)('run by a %s trigger effect, the origin chat\'s draft becomes the text', async (format) => {
        installWorld()
        setTriggers(0, trigger('t', 'manual', [commandEffect(format, '/setinput from trigger')]))
        await clickTriggerButton('t')

        expect(draftText()).toBe('from trigger')
        expect(contents()).toEqual(['Hi'])
    })

    test('a trigger writes the draft of its own chat, not the one on screen', async () => {
        installWorld()
        addSecondChat()
        setTriggers(0, trigger('t', 'manual', [{ type: 'v2Wait', indent: 0, valueType: 'value', value: '5' }, commandEffect('command', '/setinput later')]))
        const wait = holdWait(5)
        const run = clickTriggerButton('t')
        await wait.reached
        switchToSecondChat()
        wait.release()
        await run

        expect(composerDrafts.peek({ chaId: 'char-0', chatId: 'chat-0' }).messageInput).toBe('later')
        expect(composerDrafts.peek({ chaId: 'char-0', chatId: 'chat-1' }).messageInput).toBe('')
    })

    test('the last /setinput of the line wins, and an empty argument takes the pipe', async () => {
        installWorld()
        seedDraft('/setinput a|/setinput b')
        await send(makeSource())
        expect(draftText()).toBe('b')

        seedDraft('/pass kept|/setinput')
        await send(makeSource())
        expect(draftText()).toBe('kept')
    })

    test('reproducer: /setinput passes the incoming pipe on unchanged', async () => {
        installWorld()
        const result = await processMultiCommand('/pass kept|/setinput other', { origin: line0 })
        expect(result).toBe('kept')
    })
})

describe('T1.6 a failing line after /setinput', () => {
    test('/setinput x | /foo leaves the draft x and sends nothing', async () => {
        installWorld()
        seedDraft('/setinput x | /foo')
        await send(makeSource())

        expect(draftText()).toBe('x')
        expect(contents()).toEqual(['Hi'])
        expect(requestChatDataMock).not.toHaveBeenCalled()
    })
})

describe('F2 the /setinput value is the draft on every put-back path', () => {
    test('a line cancelled with the busy button during a later command leaves the /setinput value', async () => {
        installWorld()
        const input = holdNextInput('answer')
        seedDraft('/setinput keep | /input q')
        const sending = send(makeSource())
        await input.reached
        abortChat()
        input.release()
        await sending

        expect(draftText()).toBe('keep')
        expect(contents()).toEqual(['Hi'])
    })

    test('the value is the last /setinput of the line', async () => {
        installWorld()
        const input = holdNextInput('answer')
        seedDraft('/setinput one|/setinput two|/input q')
        const sending = send(makeSource())
        await input.reached
        abortChat()
        input.release()
        await sending

        expect(draftText()).toBe('two')
    })

    test('a failing command after /setinput leaves the value (the finally put-back)', async () => {
        installWorld()
        vi.mocked(sayTTS).mockImplementationOnce(async () => { throw new Error('speech failed') })
        seedDraft('/setinput keep | /speak x')
        await send(makeSource()).catch(() => {})

        expect(draftText()).toBe('keep')
    })

    test('guard: a late draft write during the line survives a later /setinput', async () => {
        installWorld()
        const input = holdNextInput('answer')
        seedDraft('/input q|/setinput keep')
        const sending = send(makeSource())
        await input.reached
        composerDrafts.write(line0, (record) => { record.messageInput = record.messageInput + 'LATE' })
        input.release()
        await sending

        expect(draftText()).toBe('keepLATE')
    })

    test('guard: a writing line without /setinput cancelled the same way still leaves an empty draft', async () => {
        installWorld()
        const input = holdNextInput('answer')
        seedDraft('/send a | /input q')
        const sending = send(makeSource())
        await input.reached
        abortChat()
        input.release()
        await sending

        expect(draftText()).toBe('')
    })

    test('guard: a line without a writing command cancelled the same way puts its own text back', async () => {
        installWorld()
        const input = holdNextInput('answer')
        seedDraft('/echo a|/input q')
        const sending = send(makeSource())
        await input.reached
        abortChat()
        input.release()
        await sending

        expect(draftText()).toBe('/echo a|/input q')
    })
})

describe('T1.2 and T1.8 /sendas name=', () => {
    test('in a group, a member\'s name posts as that member', async () => {
        installGroup([msg('user', 'q')])
        seedDraftOf('grp', '/sendas name=Bob hello there')
        await send(makeSource())

        expect(groupTexts().at(-1)).toEqual({ role: 'char', data: 'hello there', saying: 'bob' })
    })

    test('in a group, a name that is no member posts under that name', async () => {
        installGroup([msg('user', 'q')])
        seedDraftOf('grp', '/sendas name=Zed hello')
        await send(makeSource())

        expect(groupTexts().at(-1)).toEqual({ role: 'char', data: 'hello', name: 'Zed' })
    })

    test('in a single character\'s chat the name is a label', async () => {
        installWorld()
        seedDraft('/sendas name=Bob hello')
        await send(makeSource())

        expect(theChat().message.at(-1)).toEqual({ role: 'char', data: 'hello', name: 'Bob' })
    })

    test('guard: without name= the message is exactly the base\'s', async () => {
        installGroup([msg('user', 'q')])
        seedDraftOf('grp', '/sendas just text')
        await send(makeSource())

        expect(groupTexts().at(-1)).toEqual({ role: 'char', data: 'just text' })
    })

    test('T1.8 name="Bob Smith" keeps the space: a group member of that name speaks, anyone else is a label', async () => {
        installGroup([msg('user', 'q')])
        ;(DBState.db.characters[1] as unknown as { name: string }).name = 'Bob Smith'
        seedDraftOf('grp', '/sendas name="Bob Smith" hi')
        await send(makeSource())
        expect(groupTexts().at(-1)).toEqual({ role: 'char', data: 'hi', saying: 'bob' })

        installWorld()
        seedDraft('/sendas name="Carl Jones" hi')
        await send(makeSource())
        expect(theChat().message.at(-1)).toEqual({ role: 'char', data: 'hi', name: 'Carl Jones' })
    })

    test('T1.9 a pipe inside the quoted name does not split the line', async () => {
        installWorld()
        seedDraft('/sendas name="a|b" hi')
        await send(makeSource())

        expect(theChat().message.at(-1)).toEqual({ role: 'char', data: 'hi', name: 'a|b' })
    })

    test('with two members of the same name the first in the group\'s order speaks', async () => {
        installGroup([msg('user', 'q')])
        ;(DBState.db.characters[2] as unknown as { name: string }).name = 'Bob'
        seedDraftOf('grp', '/sendas name=Bob hi')
        await send(makeSource())

        expect(groupTexts().at(-1)).toMatchObject({ saying: 'bob' })
    })
})

describe('T1.3 group /speak', () => {
    const lastReplies = () => [msg('user', 'q'), msg('char', 'first words', { saying: 'bob' }), msg('char', 'last words', { saying: 'amy' })]

    test('an argument is spoken in the voice of the member who said the last reply', async () => {
        installGroup(lastReplies())
        seedDraftOf('grp', '/speak hello there')
        await send(makeSource())

        expect(sayTTS).toHaveBeenCalledTimes(1)
        expect(vi.mocked(sayTTS).mock.calls[0][0]).toBe(DBState.db.characters[2])
        expect(vi.mocked(sayTTS).mock.calls[0][1]).toBe('hello there')
    })

    test('an empty argument speaks the last reply\'s text, thoughts stripped', async () => {
        installGroup([msg('user', 'q'), msg('char', 'plan <Thoughts>secret</Thoughts> spoken', { saying: 'bob' })])
        seedDraftOf('grp', '/speak')
        await send(makeSource())

        expect(vi.mocked(sayTTS).mock.calls[0][0]).toBe(DBState.db.characters[1])
        expect(vi.mocked(sayTTS).mock.calls[0][1]).not.toContain('secret')
        expect(vi.mocked(sayTTS).mock.calls[0][1]).toContain('spoken')
    })

    test('an empty argument with a pipe speaks the pipe', async () => {
        installGroup(lastReplies())
        seedDraftOf('grp', '/pass piped|/speak')
        await send(makeSource())

        expect(vi.mocked(sayTTS).mock.calls[0][1]).toBe('piped')
    })

    test.each([
        ['no reply at all', [msg('user', 'q')]],
        ['a reply with no member', [msg('char', 'orphan')]],
        ['a reply whose member is gone', [msg('char', 'ghost', { saying: 'nobody' })]],
    ])('%s: nothing is spoken (guard) and the pipe passes on after /setinput (reproducer)', async (_name, messages) => {
        installGroup(messages)
        seedDraftOf('grp', '/pass kept|/speak x|/setinput')
        await send(makeSource())

        expect(sayTTS).not.toHaveBeenCalled()
        expect(draftOf('grp')).toBe('kept')
    })

    test('guard: a single character speaks as before', async () => {
        installWorld()
        seedDraft('/speak hello')
        await send(makeSource())

        expect(vi.mocked(sayTTS).mock.calls[0][0]).toBe(DBState.db.characters[0])
        expect(vi.mocked(sayTTS).mock.calls[0][1]).toBe('hello')
    })
})

describe('T1.5 noteWrite', () => {
    const WRITING = [
        '/send a', '/sendas a', '/comment a', '/cut 0', '/del 1', '/setvar key=k v', '/addvar key=k 1', '/multisend a',
        '/trigger nothing', '/test_lorebook',
    ]
    const READING = ['/input a', '/echo a', '/popup a', '/pass a', '/buttons labels=["a"]', '/speak a', '/len [1]', '/getvar key=k', '/?', '/nonsense a']

    test.each(WRITING)('guard: %s calls noteWrite once, before anything is awaited', async (line) => {
        installWorld()
        const noteWrite = vi.fn()
        const running = processMultiCommand(line, { origin: line0, noteWrite })

        expect(noteWrite).toHaveBeenCalledTimes(1)
        await running
    })

    test('/setinput a calls noteWrite once, before anything is awaited (a writing command only since this stage)', async () => {
        installWorld()
        const noteWrite = vi.fn()
        const running = processMultiCommand('/setinput a', { origin: line0, noteWrite })

        expect(noteWrite).toHaveBeenCalledTimes(1)
        await running
    })

    test.each(READING)('guard: %s never calls noteWrite', async (line) => {
        installWorld()
        const noteWrite = vi.fn()
        await processMultiCommand(line, { origin: line0, noteWrite })

        expect(noteWrite).not.toHaveBeenCalled()
    })

    test('the slashless forms of the writing commands note the write too (/setinput is the stage\'s change)', async () => {
        installWorld()
        const noteWrite = vi.fn()
        await processMultiCommand('send a|del 1|setinput b', { origin: line0, noteWrite })

        expect(noteWrite).toHaveBeenCalledTimes(3)
    })
})

describe('T1.4 upstream lines through the line itself', () => {
    test('guard: a slashless command as a later segment runs', async () => {
        installWorld()
        await processMultiCommand('/pass x|send hi', { origin: line0 })

        expect(contents()).toEqual(['Hi', 'hi'])
    })

    test('guard: a slashless command as the whole trigger line runs', async () => {
        installWorld()
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', 'send via trigger')]))
        await clickTriggerButton('t')

        expect(contents()).toEqual(['Hi', 'via trigger'])
    })

    test('guard: a wrongly cased or unknown name runs nothing and fails the line', async () => {
        installWorld()
        expect(await processMultiCommand('/Send hi', { origin: line0 })).toBe(false)
        expect(await processMultiCommand('/foo hi', { origin: line0 })).toBe(false)
        expect(await processMultiCommand('/pass a|/foo', { origin: line0 })).toBe(false)
        expect(contents()).toEqual(['Hi'])
    })

    test('guard: /multisend keeps its ||| segments and a || leaves an empty command', async () => {
        installWorld()
        await processMultiCommand('/multisend a|||b', { origin: line0 })
        expect(contents().filter((text) => text === 'a' || text === 'b')).toEqual(['a', 'b'])
        expect(await processMultiCommand('/pass a||/pass b', { origin: line0 })).toBe(false)
    })

    test('guard: a name=value argument is not part of the text', async () => {
        installWorld()
        await processMultiCommand('/send hi k=v there', { origin: line0 })
        expect(contents().at(-1)).toBe('hi there')
    })
})

