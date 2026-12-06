// @vitest-environment happy-dom

/**
 * Slash stage S3a through the REAL composer, command line, ownership layer and `sendChat`: the draft put-back
 * of a failed line (T3a.5, T3a.6, T3a.7), the typed /reroll and /continue (T3a.8) and the wake that starts a
 * follow-up after a real send (T3a.9).
 *
 * The harness is that of slashS1.svelte.test.ts: the provider request, scripts, Lua and the modules they
 * import are mocked; the composer, the command line, the generation ownership and the send are real, over a
 * real $state database. The two spies in the composer actions and the reply notice call through; they only
 * record the order. Tests titled "guard" pass before and after the stage.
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
const toastMock = vi.hoisted(() => vi.fn())
const orderLog = vi.hoisted(() => [] as string[])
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
        settingsOpen: writable(false),
        DynamicGUI: writable(false),
        sideBarStore: writable(false),
        ShowRealmFrameStore: writable(''),
        hypaV3ModalOpen: writable(false),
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
    alertToast: toastMock,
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
    getModelList: vi.fn(() => [{ id: 'x', name: 'x' }]),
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
vi.mock(import('src/ts/persona'), () => ({
    changeUserPersona: vi.fn(),
}) as unknown as typeof import('src/ts/persona'))

// The shell's source refuses a generation that has no provider key; the follow-up runs through the real composer
// actions, so the source here refuses nothing.
vi.mock(import('src/ts/chatShell/sendFailure.svelte'), () => ({
    shellGenerationSource: vi.fn((closeMenu: () => void) => ({ closeMenu })),
}) as unknown as typeof import('src/ts/chatShell/sendFailure.svelte'))

// Wraps the two calls the follow-up's order is read from; both call through.
vi.mock(import('src/ts/process/composerActions.svelte'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        regenerateNewest: vi.fn((source: Parameters<typeof actual.regenerateNewest>[0]) => {
            orderLog.push('regenerate')
            return actual.regenerateNewest(source)
        }),
        sendContinue: vi.fn((source: Parameters<typeof actual.sendContinue>[0]) => {
            orderLog.push('continue')
            return actual.sendContinue(source)
        }),
    }
})

vi.mock(import('src/ts/process/replyNotice'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        announceReply: vi.fn((...args: Parameters<typeof actual.announceReply>) => {
            orderLog.push('announce')
            return actual.announceReply(...args)
        }),
    }
})

//#endregion

import { sendChat } from 'src/ts/process/index.svelte'
import { send, resetComposerActionsForTests, stopComposerWorkIn, type ComposerActionsSource } from 'src/ts/process/composerActions.svelte'
import * as composerDrafts from 'src/ts/process/composerDrafts.svelte'
import { hasFollowUp, postFollowUp, resetFollowUpsForTests } from 'src/ts/process/commandFollowUps'
import { notifyChatReleased, openComposerWindow } from 'src/ts/process/generationOwnership.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import { alertInput } from 'src/ts/alert'
import { DBState, selIdState, selectedCharID } from 'src/ts/stores.svelte'
import { resetLocalDraftsForTest } from 'src/ts/localDrafts'
import { clearRunningSends, simulateRunningSend } from './activeUnits.test-helpers'
import { installChatOnScreen, holdChatView, resetChatOnScreenForTests } from 'src/ts/process/chatOnScreen.svelte'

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

function mockReply(text: string): void {
    requestChatDataMock.mockResolvedValueOnce({ type: 'success', result: text })
}

function makeLatch() {
    let release: () => void = () => {}
    const latch = new Promise<void>((res) => { release = res })
    let markReached: () => void = () => {}
    const reached = new Promise<void>((res) => { markReached = res })
    return { latch, release, reached, markReached }
}

/** The next prompt shown by `/input` parks until `release`, then answers `answer`. */
function holdNextInput(answer: string) {
    const { latch, release, reached, markReached } = makeLatch()
    vi.mocked(alertInput).mockImplementationOnce(async () => { markReached(); await latch; return answer })
    return { release, reached }
}

const key0 = { chaId: 'char-0', chatId: 'chat-0' }

/** One chat, `chat-0`: a user message `Hi` and the character's reply `Hello`. */
function installRepliedWorld(): void {
    installDb([makeCharacter('char-0', [makeChat('chat-0', [msg('user', 'Hi'), msg('char', 'Hello')])])])
    DBState.db.personas = [{ name: 'x' }] as never
    DBState.db.botPresets = [{ name: 'x' }] as never
}

function requestCount(): number {
    return requestChatDataMock.mock.calls.length
}

const marks = { tracker: { character: [] as string[] } }

let stopOnScreen: () => void = () => {}
let releaseView: () => void = () => {}

beforeEach(() => {
    requestChatDataMock.mockReset()
    requestChatDataMock.mockResolvedValue({ type: 'success', result: 'unexpected request.' })
    alertErrorMock.mockReset()
    toastMock.mockReset()
    orderLog.length = 0
    setDatabaseMock.mockClear()
    vi.mocked(alertInput).mockReset()
    vi.mocked(alertInput).mockImplementation(async () => '')
    isLastCharPunctuationMock.mockReset()
    isLastCharPunctuationMock.mockReturnValue(true)
    interceptedSleeps.clear()
    resetLocalDraftsForTest()
    resetCharacterSaveMarksForTest()
    marks.tracker = { character: [] }
    installCharacterSaveMarks({ tracker: marks.tracker as unknown as toSaveType, schedule: () => {} })
    clearRunningSends()
    resetFollowUpsForTests()
    stopOnScreen = installChatOnScreen()
    releaseView = holdChatView()
})

afterEach(() => {
    resetComposerActionsForTests()
    resetCharacterSaveMarksForTest()
    resetFollowUpsForTests()
    releaseView()
    stopOnScreen()
    resetChatOnScreenForTests()
    selectedCharID.set(-1)
    selIdState.selId = 0
})

describe('a failed typed line goes back into the draft (T3a.5, T3a.6, T3a.7)', () => {
    test('reproducer T3a.5: /preset zz puts "/preset zz" back, names the failure and sends nothing', async () => {
        installWorld()
        seedDraft('/preset zz')
        await send(makeSource())

        expect(draftText()).toBe('/preset zz')
        expect(contents()).toEqual(['Hi'])
        expect(requestChatDataMock).not.toHaveBeenCalled()
        expect(toastMock).toHaveBeenCalledTimes(1)
        expect(toastMock.mock.calls[0][0]).toContain('zz')
    })

    test('reproducer T3a.6: /send a | /preset zz posts a once, puts back only "/preset zz" and names /send', async () => {
        installWorld()
        seedDraft('/send a | /preset zz')
        await send(makeSource())

        expect(contents()).toEqual(['Hi', 'a'])
        expect(draftText()).toBe('/preset zz')
        expect(toastMock).toHaveBeenCalledTimes(2)
        expect(toastMock.mock.calls.some((call) => String(call[0]).includes('/send'))).toBe(true)
        expect(requestChatDataMock).not.toHaveBeenCalled()
    })

    test('reproducer: a failure puts back the staged translation and files with the text', async () => {
        installWorld()
        composerDrafts.write(draftKey(), (record) => {
            record.messageInput = '/preset zz'
            record.messageInputTranslate = 'translated'
            record.fileInput = ['file-1']
        })
        await send(makeSource())

        const record = composerDrafts.peek(draftKey())
        expect(record.messageInput).toBe('/preset zz')
        expect(record.messageInputTranslate).toBe('translated')
        expect(record.fileInput).toEqual(['file-1'])
    })

    test.each([
        ['/persona x | /foo'],
        ['/preset x | /foo'],
        ['/model x | /foo'],
        ['/memory rebuild | /foo'],
    ])('reproducer T3a.7: %s is consumed and nothing is sent', async (line) => {
        installWorld()
        DBState.db.personas = [{ name: 'x' }] as never
        DBState.db.botPresets = [{ name: 'x' }] as never
        seedDraft(line)
        await send(makeSource())

        expect(draftText()).toBe('')
        expect(contents()).toEqual(['Hi'])
        expect(requestChatDataMock).not.toHaveBeenCalled()
    })

    test('reproducer F1: /setinput x | /preset zz puts the whole line back and names nothing as ran', async () => {
        installWorld()
        seedDraft('/setinput x | /preset zz')
        await send(makeSource())

        expect(draftText()).toBe('/setinput x | /preset zz')
        expect(toastMock.mock.calls.some((call) => String(call[0]).includes('Already ran'))).toBe(false)
        expect(requestChatDataMock).not.toHaveBeenCalled()
    })

    test('reproducer F1: /send a | /setinput x | /preset zz puts back from /setinput and names only /send', async () => {
        installWorld()
        seedDraft('/send a | /setinput x | /preset zz')
        await send(makeSource())

        expect(contents()).toEqual(['Hi', 'a'])
        expect(draftText()).toBe('/setinput x | /preset zz')
        const notice = toastMock.mock.calls.map((call) => String(call[0])).find((text) => text.includes('Already ran'))
        expect(notice).toContain('/send')
        expect(notice).not.toContain('/setinput')
    })

    test('reproducer R2-F1: /setinput x | /send a | /preset zz puts back only /preset zz, names /setinput and /send, and resending posts nothing twice', async () => {
        installWorld()
        seedDraft('/setinput x | /send a | /preset zz')
        await send(makeSource())

        expect(contents()).toEqual(['Hi', 'a'])
        expect(draftText()).toBe('/preset zz')
        const notice = toastMock.mock.calls.map((call) => String(call[0])).find((text) => text.includes('Already ran'))
        expect(notice).toContain('/setinput')
        expect(notice).toContain('/send')

        DBState.db.botPresets = [{ name: 'zz' }] as never
        await send(makeSource())
        expect(contents()).toEqual(['Hi', 'a'])
    })

    test('reproducer R2-F1: /send a | /setinput x | /send b | /preset zz puts back only /preset zz and names all three that ran', async () => {
        installWorld()
        seedDraft('/send a | /setinput x | /send b | /preset zz')
        await send(makeSource())

        expect(contents()).toEqual(['Hi', 'a', 'b'])
        expect(draftText()).toBe('/preset zz')
        const notice = toastMock.mock.calls.map((call) => String(call[0])).find((text) => text.includes('Already ran'))
        expect(notice).toContain('/send, /setinput, /send')
    })

    test('reproducer R2-F1: /setinput a | /setinput b | /preset zz puts back from the first of the run and names nothing', async () => {
        installWorld()
        seedDraft('/setinput a | /setinput b | /preset zz')
        await send(makeSource())

        expect(draftText()).toBe('/setinput a | /setinput b | /preset zz')
        expect(toastMock.mock.calls.some((call) => String(call[0]).includes('Already ran'))).toBe(false)
    })

    test('reproducer R2-F1: /setinput a | /send b | /setinput c | /preset zz puts back from the second /setinput', async () => {
        installWorld()
        seedDraft('/setinput a | /send b | /setinput c | /preset zz')
        await send(makeSource())

        expect(contents()).toEqual(['Hi', 'b'])
        expect(draftText()).toBe('/setinput c | /preset zz')
        const notice = toastMock.mock.calls.map((call) => String(call[0])).find((text) => text.includes('Already ran'))
        expect(notice).toContain('/setinput, /send')
    })

    test('reproducer R3-F1: /send a | setinput x | /preset zz puts back a slashed command line, and resending posts nothing and requests nothing', async () => {
        installRepliedWorld()
        seedDraft('/send a | setinput x | /preset zz')
        await send(makeSource())
        await settle()

        expect(draftText()).toBe('/setinput x | /preset zz')
        expect(texts(0)).toEqual(['Hi', 'Hello', 'a'])

        DBState.db.botPresets = [{ name: 'zz' }] as never
        await send(makeSource())
        await settle()
        expect(texts(0)).toEqual(['Hi', 'Hello', 'a'])
        expect(requestCount()).toBe(0)
        expect(draftText()).toBe('x')
    })

    test('guard: /setinput x | /foo still gives the draft x (an unknown command is not a failure)', async () => {
        installWorld()
        seedDraft('/setinput x | /foo')
        await send(makeSource())

        expect(draftText()).toBe('x')
    })

    test('guard: /send a | /foo still gives an empty draft and sends nothing', async () => {
        installWorld()
        seedDraft('/send a | /foo')
        await send(makeSource())

        expect(draftText()).toBe('')
        expect(contents()).toEqual(['Hi', 'a'])
        expect(requestChatDataMock).not.toHaveBeenCalled()
    })

    test('guard: an unknown /foo alone falls through to a normal send', async () => {
        installWorld()
        mockReply('ok')
        seedDraft('/foo')
        await send(makeSource())

        expect(contents()).toEqual(['Hi', '/foo', 'ok'])
    })
})

describe('typed /reroll and /continue (T3a.8)', () => {
    test('reproducer: /reroll posts one follow-up that runs once after the window closes', async () => {
        installRepliedWorld()
        mockReply('Again')
        seedDraft('/reroll')
        await send(makeSource())

        expect(draftText()).toBe('')
        expect(requestCount()).toBe(0)
        await until(() => requestCount() === 1, 'the reroll request')
        await until(() => texts(0).at(-1) === 'Again', 'the new reply')
        expect(orderLog.filter((entry) => entry === 'regenerate')).toHaveLength(1)
        expect(texts(0)).toEqual(['Hi', 'Again'])
        expect(hasFollowUp(key0)).toBe(false)
    })

    test('reproducer: /continue runs through sendContinue once', async () => {
        installRepliedWorld()
        mockReply(' more')
        seedDraft('/continue')
        await send(makeSource())

        await until(() => requestCount() === 1, 'the continue request')
        expect(orderLog.filter((entry) => entry === 'continue')).toHaveLength(1)
        expect(orderLog.filter((entry) => entry === 'regenerate')).toHaveLength(0)
    })

    test('reproducer: a second post while one waits is dropped with a notice', async () => {
        installRepliedWorld()
        mockReply('Again')
        seedDraft('/reroll | /reroll')
        await send(makeSource())

        await until(() => requestCount() === 1, 'the reroll request')
        await settle()
        expect(orderLog.filter((entry) => entry === 'regenerate')).toHaveLength(1)
        expect(toastMock.mock.calls.some((call) => String(call[0]).includes('already waiting'))).toBe(true)
    })

    test('reproducer: a line that fails afterwards posts nothing', async () => {
        installRepliedWorld()
        seedDraft('/reroll | /preset zz')
        await send(makeSource())
        await settle()

        expect(hasFollowUp(key0)).toBe(false)
        expect(requestCount()).toBe(0)
        expect(draftText()).toBe('/reroll | /preset zz')
        expect(toastMock.mock.calls.some((call) => String(call[0]).includes('Already ran'))).toBe(false)
    })

    test('reproducer F2: /send a | /reroll | /preset zz puts back from /reroll and names only /send', async () => {
        installRepliedWorld()
        seedDraft('/send a | /reroll | /preset zz')
        await send(makeSource())
        await settle()

        expect(draftText()).toBe('/reroll | /preset zz')
        expect(texts(0)).toEqual(['Hi', 'Hello', 'a'])
        expect(requestCount()).toBe(0)
        const notice = toastMock.mock.calls.map((call) => String(call[0])).find((text) => text.includes('Already ran'))
        expect(notice).toContain('/send')
        expect(notice).not.toContain('/reroll')
    })

    test('reproducer R2-F1: /reroll | /send a | /preset zz puts back only /preset zz, names /send and not /reroll, and requests nothing', async () => {
        installRepliedWorld()
        seedDraft('/reroll | /send a | /preset zz')
        await send(makeSource())
        await settle()

        expect(draftText()).toBe('/preset zz')
        expect(texts(0)).toEqual(['Hi', 'Hello', 'a'])
        expect(requestCount()).toBe(0)
        const notice = toastMock.mock.calls.map((call) => String(call[0])).find((text) => text.includes('Already ran'))
        expect(notice).toContain('/send')
        expect(notice).not.toContain('/reroll')
    })

    test('reproducer: a line stopped by the user posts nothing', async () => {
        installRepliedWorld()
        const parked = holdNextInput('x')
        seedDraft('/input a | /reroll')
        const sending = send(makeSource())
        await parked.reached
        stopComposerWorkIn(key0)
        parked.release()
        await sending
        await settle()

        expect(hasFollowUp(key0)).toBe(false)
        expect(requestCount()).toBe(0)
    })

    test('reproducer: a chat that is no longer the selected one drops the follow-up with a notice', async () => {
        installRepliedWorld()
        await postFollowUp(key0, { action: 'reroll', source: 'user' })
        selectedCharID.set(-1)
        selIdState.selId = -1
        openComposerWindow(key0).close()
        await settle()

        expect(hasFollowUp(key0)).toBe(false)
        expect(requestCount()).toBe(0)
        expect(toastMock.mock.calls.some((call) => String(call[0]).includes('not on screen'))).toBe(true)
    })
})

describe('the follow-up wake after a real send (T3a.9)', () => {
    test('Gn (a): the follow-up starts only after the reply notice was posted', async () => {
        installRepliedWorld()
        await postFollowUp(key0, { action: 'reroll', source: 'user' })
        mockReply('first')
        mockReply('second')
        const sent = await sendChat(-1, { origin: key0 })
        expect(sent).toBe(true)

        await until(() => orderLog.includes('regenerate'), 'the follow-up')
        expect(orderLog.indexOf('announce')).toBeGreaterThanOrEqual(0)
        expect(orderLog.indexOf('announce')).toBeLessThan(orderLog.indexOf('regenerate'))
    })

    test('Gn (b): a send started before the microtask keeps the slot', async () => {
        installRepliedWorld()
        await postFollowUp(key0, { action: 'reroll', source: 'user' })
        openComposerWindow(key0).close()
        // Another send takes the chat before the queued drain runs.
        simulateRunningSend(key0)
        await settle()

        expect(orderLog).not.toContain('regenerate')
        expect(hasFollowUp(key0)).toBe(true)

        clearRunningSends()
        mockReply('later')
        notifyChatReleased(key0)
        await until(() => orderLog.includes('regenerate'), 'the follow-up after the chat is free')
        expect(hasFollowUp(key0)).toBe(false)
    })

    test('Gn (c): many releases while the chat keeps changing start the follow-up once', async () => {
        installRepliedWorld()
        await postFollowUp(key0, { action: 'reroll', source: 'user' })
        mockReply('once')
        for (let i = 0; i < 5; i++) {
            notifyChatReleased(key0)
        }
        await until(() => orderLog.includes('regenerate'), 'the follow-up')
        await settle()
        expect(orderLog.filter((entry) => entry === 'regenerate')).toHaveLength(1)
    })
})

/**
 * The generated invariants of a failed command line (MC-8250, MC-8251). Every line is built from the segment
 * kinds below, ends in the failing `/preset zz` (no such preset) and is sent through the real composer. The
 * lines are enumerated, never random.
 *
 * No segment reads the pipe: the put-back part of a failed line runs on resend with an empty pipe, so a later
 * command that reads the pipe acts on empty text. That is the accepted limit of MC-8252, kept out of the
 * generated set on purpose.
 */
type GeneratedKind = 'setinput' | 'setinputBare' | 'send' | 'sendBare' | 'pass' | 'reroll'

const GENERATED_FIRST_KINDS: GeneratedKind[] = ['setinput', 'send', 'pass', 'reroll']
const GENERATED_KINDS: GeneratedKind[] = ['setinput', 'setinputBare', 'send', 'sendBare', 'pass', 'reroll']

interface GeneratedSegment {
    kind: GeneratedKind
    text: string
    /** The payload the segment carries, unique to its position; empty for a /reroll. */
    payload: string
}

function generatedSegment(kind: GeneratedKind, position: number): GeneratedSegment {
    const payload = kind === 'reroll' ? '' : `${kind.startsWith('setinput') ? 'v' : kind.startsWith('send') ? 'm' : 'p'}${position}`
    const text = {
        setinput: `/setinput ${payload}`,
        setinputBare: `setinput ${payload}`,
        send: `/send ${payload}`,
        sendBare: `send ${payload}`,
        pass: `/pass ${payload}`,
        reroll: '/reroll',
    }[kind]
    return { kind, text, payload }
}

function generatedLines(): { name: string, before: GeneratedSegment[], tail: GeneratedSegment[] }[] {
    const prefixes: GeneratedKind[][] = [[]]
    for (let length = 1; length <= 3; length++) {
        const shorter = prefixes.filter((prefix) => prefix.length === length - 1)
        for (const prefix of shorter) {
            for (const kind of prefix.length === 0 ? GENERATED_FIRST_KINDS : GENERATED_KINDS) {
                const next = [...prefix, kind]
                if (next.filter((one) => one === 'reroll').length <= 1) {
                    prefixes.push(next)
                }
            }
        }
    }
    const tails: (GeneratedKind | null)[] = [null, 'send', 'setinput']
    const lines: { name: string, before: GeneratedSegment[], tail: GeneratedSegment[] }[] = []
    for (const prefix of prefixes) {
        for (const tailKind of tails) {
            const before = prefix.map((kind, at) => generatedSegment(kind, at + 1))
            const tail = tailKind === null ? [] : [generatedSegment(tailKind, tailKind === 'send' ? 8 : 9)]
            const text = [...before, ...tail].map((one) => one.text)
            text.splice(before.length, 0, '/preset zz')
            lines.push({ name: text.join(' | '), before, tail })
        }
    }
    return lines
}

describe('generated invariants of a failed command line', () => {
    for (const { name, before, tail } of generatedLines()) {
        test(name, async () => {
            installRepliedWorld()
            const typed = [...before.map((one) => one.text), '/preset zz', ...tail.map((one) => one.text)]
            seedDraft(typed.join(' | '))
            await send(makeSource())
            await settle()

            const draft = draftText()
            const notice = toastMock.mock.calls.map((call) => String(call[0])).find((text) => text.includes('Already ran'))

            // I1: the draft is a command line.
            expect(draft.startsWith('/')).toBe(true)
            // I2: the failed send asked for no reply.
            expect(requestCount()).toBe(0)
            // I3: nothing that already acted is inside the draft except a /setinput or a deferred follow-up, the
            // failed segment is inside it, and every other command that ran is named in the notice.
            const inDraft = before.map((one) => draft.includes(one.text))
            before.forEach((one, at) => {
                if (one.kind === 'send' || one.kind === 'sendBare' || one.kind === 'pass') {
                    expect(inDraft[at]).toBe(false)
                }
            })
            expect(draft).toContain('/preset zz')
            const named = notice === undefined ? [] : notice.match(/\/[a-z]+/g)
            const droppedRan = before
                .filter((one, at) => !inDraft[at] && one.kind !== 'reroll')
                .map((one) => one.kind.startsWith('setinput') ? '/setinput' : one.kind.startsWith('send') ? '/send' : '/pass')
            expect(named === null ? [] : named).toEqual(droppedRan)
            // R1: the draft is the line from the failed segment, moved back over the run of /setinput and
            // /reroll segments directly before it, with a leading slash.
            let start = before.length
            while (start > 0 && (before[start - 1].kind === 'reroll' || before[start - 1].kind.startsWith('setinput'))) {
                start--
            }
            const expectedDraft = [...before.slice(start).map((one) => one.text), '/preset zz', ...tail.map((one) => one.text)].join(' | ')
            expect(draft).toBe(expectedDraft.startsWith('/') ? expectedDraft : `/${expectedDraft}`)
            // R2: no notice when nothing ran before the start.
            if (droppedRan.length === 0) {
                expect(notice).toBeUndefined()
            }

            DBState.db.botPresets = [{ name: 'zz' }] as never
            await send(makeSource())
            await settle()
            await settle()

            // I4: every /send payload of the original line is in the chat exactly once, in order.
            const payloads = [...before, ...tail].filter((one) => one.kind === 'send' || one.kind === 'sendBare').map((one) => one.payload)
            expect(texts(0).filter((text) => payloads.includes(text))).toEqual(payloads)
            // R3: the draft is the last /setinput value in the put-back part, or empty.
            const kept = [...before.slice(start), ...tail].filter((one) => one.kind.startsWith('setinput')).map((one) => one.payload)
            expect(draftText()).toBe(kept.length > 0 ? kept[kept.length - 1] : '')
        })
    }
})
