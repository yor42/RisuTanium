// @vitest-environment happy-dom

/**
 * Slash stage S5 through the REAL trigger runner, `askTrigger`, command line and run state: a custom run by a trigger asks
 * for what it does (T5.6, T5.14, T5.17, T5.28) and shares the run's nesting count and expansion budget with every nested
 * run (T5.5, T5.25).
 *
 * The harness is that of slashS3b.composer.svelte.test.ts. Tests titled "guard" pass before and after the stage; the rest
 * are reproducers whose base failure is the custom being an unknown command.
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
const confirmMock = vi.hoisted(() => vi.fn(async (_msg: string, _options?: unknown) => true))
const personaMock = vi.hoisted(() => vi.fn())
const presetMock = vi.hoisted(() => vi.fn())
const changeChatToMock = vi.hoisted(() => vi.fn())
const discardMock = vi.hoisted(() => vi.fn())
const moduleBox = vi.hoisted(() => ({ real: false, unlabelled: false }))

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
        changeToPreset: presetMock,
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
    alertConfirm: confirmMock,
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
    getModelList: vi.fn(() => [{ id: 'x', name: 'x' }, { id: 'xy', name: 'x=y' }]),
    LLMFlags: {},
}) as unknown as typeof import('src/ts/model/modellist'))

// `getModuleTriggers` reads the database's module rows through the real labelling (`getLabelledModuleTriggers`) once a
// test turns `moduleBox.real` on; `moduleBox.unlabelled` hands back the same rows as copies nothing labelled; otherwise no
// module trigger exists.
vi.mock(import('src/ts/process/modules'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        getModuleAssets: vi.fn(() => []),
        getModuleToggles: vi.fn(() => ''),
        getModuleLorebooks: vi.fn(() => []),
        getModuleTriggers: vi.fn((subject?: Parameters<typeof actual.getModuleTriggers>[0]) => {
            if (moduleBox.unlabelled) {
                const rows = DBState.db.modules as unknown as Array<{ lowLevelAccess?: boolean, trigger?: object[] }>
                return rows.flatMap((row) => (row.trigger ?? []).map((t) => ({ ...t, lowLevelAccess: row.lowLevelAccess })))
            }
            return moduleBox.real ? actual.getModuleTriggers(subject) : []
        }),
        getModuleRegexScripts: vi.fn(() => []),
        getModules: vi.fn(() => []),
    } as unknown as typeof import('src/ts/process/modules')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    readImage: vi.fn(),
    fetchNative: vi.fn(),
    downloadFile: downloadFileMock,
    changeChatTo: changeChatToMock,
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
    changeUserPersona: personaMock,
}) as unknown as typeof import('src/ts/persona'))

vi.mock(import('src/ts/process/memory/chroMemory/shadow'), async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, discardChroMemoryIndex: discardMock }
})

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
import { runTrigger } from 'src/ts/process/triggers'
import { openLineCount } from 'src/ts/process/runShared'
import { resetTriggerAsksForTests } from 'src/ts/process/triggerAsk'
import { language } from 'src/lang'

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

function makeGroup(chaId: string, chats: Chat[], members: string[] = []): CharacterFixture {
    return makeCharacter(chaId, chats, {
        type: 'group',
        characters: members,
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
    resetTriggerAsksForTests()
    confirmMock.mockReset()
    confirmMock.mockImplementation(async () => true)
    personaMock.mockReset()
    presetMock.mockReset()
    discardMock.mockReset()
    moduleBox.real = false
    moduleBox.unlabelled = false
    changeChatToMock.mockReset()
    changeChatToMock.mockImplementation((index: number) => { DBState.db.characters[0].chatPage = index })
    stopOnScreen = installChatOnScreen()
    releaseView = holdChatView()
})

afterEach(() => {
    // No command line stays open on the page, however a test ended.
    expect(openLineCount()).toBe(0)
    resetComposerActionsForTests()
    resetCharacterSaveMarksForTest()
    resetFollowUpsForTests()
    releaseView()
    stopOnScreen()
    resetChatOnScreenForTests()
    selectedCharID.set(-1)
    selIdState.selId = 0
})

/** The notice a skipped switch shows, whatever the chat's name. */
function skipNoticeShown(): boolean {
    const head = language.slashNoticeSwitchSkipped('@@NAME@@').split('@@NAME@@')[0]
    return toastMock.mock.calls.some((call) => String(call[0]).startsWith(head))
}

function shownChat(): Chat {
    const owner = DBState.db.characters[0]
    return owner.chats[owner.chatPage]
}

function nameChat(index: number, name: string): void {
    DBState.db.characters[0].chats[index].name = name
}

async function runManual(name = 't', signal?: AbortSignal): Promise<unknown> {
    const char = DBState.db.characters[0] as character
    return runTrigger(char, 'manual', { chat: char.chats[0], manualName: name, origin: key0, signal })
}

function withTrigger(line: string, format: CommandEffectFormat = 'command'): void {
    setTriggers(0, trigger('t', 'manual', [commandEffect(format, line)]))
}

function promptTexts(): string[] {
    return confirmMock.mock.calls.map((call) => String(call[0]))
}

function withPersonasAndPresets(): void {
    DBState.db.personas = [{ name: 'x' }] as never
    DBState.db.botPresets = [{ name: 'x' }] as never
}

//#region custom command fixtures

type Rec = Record<string, unknown>

function rec(name: string, expansion: string, extra: Rec = {}): Rec {
    return { v: 1, id: `id-${name}`, name, expansion, ...extra }
}

/** Stores the customs the way the editor does: by assigning the config-root field of the live database. */
function setCustoms(...records: unknown[]): void {
    Reflect.set(DBState.db, 'slashCommands', records)
}

function toasts(): string[] {
    return toastMock.mock.calls.map((call) => String(call[0]))
}

//#endregion

describe('a custom run by a trigger asks for what it does (T5.6, T5.14, T5.17)', () => {
    test.each(COMMAND_EFFECT_FORMATS)('reproducer T5.6 (%s): /new inside a custom asks, /echo does not, and the answer decides', async (format) => {
        installWorld()
        setCustoms(rec('x', '/new | /echo y'))
        withTrigger('/x', format)
        await runManual()

        expect(promptTexts()).toHaveLength(1)
        expect(promptTexts()[0]).toContain('/new')
        expect(DBState.db.characters[0].chats).toHaveLength(2)
    })

    test.each(COMMAND_EFFECT_FORMATS)('reproducer T5.6 (%s): a No stops the custom silently and creates nothing', async (format) => {
        installWorld()
        setCustoms(rec('x', '/new | /send never'))
        withTrigger('/x', format)
        confirmMock.mockImplementation(async () => false)
        await runManual()

        expect(promptTexts()).toHaveLength(1)
        expect(DBState.db.characters[0].chats).toHaveLength(1)
        expect(contents()).toEqual(['Hi'])
        expect(toastMock).not.toHaveBeenCalled()
    })

    test('reproducer T5.14: a text custom from a trigger asks first, then posts and answers once', async () => {
        installWorld()
        mockReply('R')
        setCustoms(rec('ooc', 'OOC: {{arg}}'))
        withTrigger('/ooc hi')
        await runManual()
        await until(() => contents().includes('R'), 'the reply')

        expect(promptTexts()).toHaveLength(1)
        expect(promptTexts()[0]).toContain('/ooc hi')
        expect(promptTexts()[0]).toContain('The character "char-0"')
        expect(contents()).toEqual(['Hi', 'OOC: hi', 'R'])
    })

    test('guard: a trigger that asks while the window is in the tray waits for the answer there', async () => {
        const { setInTray } = await import('src/ts/desktopShell/trayState.svelte')
        installWorld()
        mockReply('R')
        setCustoms(rec('ooc', 'OOC: {{arg}}'))
        withTrigger('/ooc hi')
        setInTray(true)
        try {
            await runManual()
            await until(() => contents().includes('R'), 'the reply')
        } finally {
            setInTray(false)
        }

        expect(promptTexts()).toHaveLength(1)
        expect(contents()).toEqual(['Hi', 'OOC: hi', 'R'])
    })

    test('reproducer T5.14: a No to a text custom posts nothing, answers nothing and is silent', async () => {
        installWorld()
        setCustoms(rec('ooc', 'OOC: {{arg}}'))
        withTrigger('/ooc hi')
        confirmMock.mockImplementation(async () => false)
        await runManual()
        await settle()

        expect(promptTexts()).toHaveLength(1)
        expect(contents()).toEqual(['Hi'])
        expect(requestCount()).toBe(0)
        expect(toastMock).not.toHaveBeenCalled()
    })

    test('reproducer T5.14: a command custom with no asking command runs without a prompt', async () => {
        installWorld()
        setCustoms(rec('c', '/send a'))
        withTrigger('/c')
        await runManual()

        expect(promptTexts()).toHaveLength(0)
        expect(contents()).toEqual(['Hi', 'a'])
    })

    test('reproducer R22: the chat a line acts on, deleted while its trigger ask is open, gets no post and no throw', async () => {
        installWorld()
        setCustoms(rec('ooc', 'OOC: {{arg}}'), rec('x', '/new | /ooc hi'))
        withTrigger('/x')
        // The run's origin chat stays on screen; only the chat that `/new` moved the line to goes away, during the second ask.
        confirmMock.mockImplementation(async () => {
            if (confirmMock.mock.calls.length === 2) {
                const chats = DBState.db.characters[0].chats
                chats.splice(chats.findIndex((chat) => chat.id !== 'chat-0'), 1)
                // A delete in the app keeps the page on the chat that was shown.
                DBState.db.characters[0].chatPage = chats.findIndex((chat) => chat.id === 'chat-0')
            }
            return true
        })
        await runManual()
        await settle()

        expect(promptTexts()).toHaveLength(2)
        expect(DBState.db.characters[0].chats.map((chat) => chat.id)).toEqual(['chat-0'])
        expect(contents()).toEqual(['Hi'])
        expect(requestCount()).toBe(0)
        expect(toasts()).toEqual([language.slashNoticeSwitchSkipped('New Chat 2')])
    })

    test('guard T5.17: a slashless custom name in a trigger line is unknown and asks nothing', async () => {
        installWorld()
        setCustoms(rec('ooc', 'OOC: {{arg}}'))
        withTrigger('ooc hi')
        await runManual()
        await settle()

        expect(promptTexts()).toHaveLength(0)
        expect(contents()).toEqual(['Hi'])
    })

    test.each(COMMAND_EFFECT_FORMATS)('reproducer T5.28 (%s): an unknown inner command fails the custom with a toast and posts nothing', async (format) => {
        installWorld()
        setCustoms(rec('c', '/sned hi'))
        withTrigger('/c', format)
        await runManual()

        expect(toasts()).toContain(language.slashFailCustomUnknown('/c', '/sned'))
        expect(contents()).toEqual(['Hi'])
    })
})

describe('the run state is shared with the expansion (T5.5, T5.25)', () => {
    test('reproducer T5.25: the nesting count of /trigger spans a custom, so six runs before and six inside it stop at ten', async () => {
        installWorld()
        setCustoms(rec('c', Array.from({ length: 6 }, () => '/trigger t').join(' | ')))
        withTrigger('/send t')
        seedDraft(`${Array.from({ length: 6 }, () => '/trigger t').join(' | ')} | /c`)
        await send(makeSource())

        expect(contents().filter((text) => text === 't')).toHaveLength(10)
    })

    test('reproducer T5.5: the sixteen-expansion budget spans the trigger runs of one typed line', async () => {
        installWorld()
        setCustoms(rec('e', '/send x'))
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', '/e'), commandEffect('command', '/e'), commandEffect('command', '/e')]))
        seedDraft(Array.from({ length: 6 }, () => '/trigger t').join(' | '))
        await send(makeSource())

        expect(contents().filter((text) => text === 'x')).toHaveLength(16)
        expect(toasts()).toContain(language.slashFailCustomLimit('e'))
    })

    test('reproducer T5.5: the depth limit spans nested trigger runs', async () => {
        installWorld()
        setCustoms(rec('c', '/trigger t'))
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', '/send in'), commandEffect('command', '/c')]))
        seedDraft('/c')
        await send(makeSource())

        expect(contents().filter((text) => text === 'in')).toHaveLength(3)
        expect(toasts()).toContain(language.slashFailCustomLimit('c'))
    })
})
