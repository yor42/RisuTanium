// @vitest-environment happy-dom

/**
 * Slash stage S3b through the REAL composer, command line, trigger runner, ownership layer and run settling: trigger
 * asks (T3b.8-T3b.12, T3b.16, T3b.17, T3b.24, T3b.34), `/new` and `/chat` with the one switch at the run's end
 * (T3b.1, T3b.6, T3b.22, T3b.23, T3b.25, T3b.31, T3b.33, T3b.36), follow-ups tied to their chat (T3b.32, T3b.35) and
 * the name argument (T3b.18, T3b.18g).
 *
 * The harness is that of slashS3a.composer.svelte.test.ts: the provider request, scripts, Lua and the modules they
 * import are mocked; the composer, the command line, `runTrigger`, `askTrigger`, `settleRun`, the ownership layer
 * and the follow-up slots are real over a real $state database. `changeChatTo` moves `chatPage` the way the
 * shell's own switch does; the confirm answers are the test's. Tests titled "guard" pass before and after the stage.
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
import { coldStorageHeader } from 'src/ts/process/coldstorageData'
import { generatedHelp } from 'src/ts/process/commandShortcuts'
import { BUILTIN_COMMANDS } from 'src/ts/process/commandRegistry'
import { language } from 'src/lang'
import { chroMemoryDiscarded, chroMemoryTrace } from 'src/ts/process/memory/chroMemory/traceStore'
import type { ChroMemoryTrace } from 'src/ts/process/memory/chroMemory/shadow'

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

//#region typed lines: /new, /chat and the one switch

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

describe('a typed /new and /chat switch once, when the line ends (T3b.1, T3b.22, T3b.25, T3b.31c, T3b.36, G5)', () => {
    test('reproducer T3b.1: /new | /send hi posts into the new chat and then shows it', async () => {
        installWorld()
        seedDraft('/new | /send hi')
        await send(makeSource())

        const owner = DBState.db.characters[0]
        expect(owner.chats).toHaveLength(2)
        const fresh = owner.chats.find((chat) => chat.id !== 'chat-0')
        expect(fresh?.message.at(-1)?.data).toBe('hi')
        expect(texts(owner.chats.findIndex((chat) => chat.id === 'chat-0'))).toEqual(['Hi'])
        expect(changeChatToMock).toHaveBeenCalledTimes(1)
        expect(shownChat()).toBe(fresh)
        expect(draftText()).toBe('')
    })

    test('reproducer T3b.22: /chat b | /send x posts into b and then shows it', async () => {
        installWorld()
        addSecondChat()
        nameChat(1, 'b')
        seedDraft('/chat b | /send x')
        await send(makeSource())

        expect(texts(1)).toEqual(['B last', 'x'])
        expect(contents()).toEqual(['Hi'])
        expect(changeChatToMock).toHaveBeenCalledTimes(1)
        expect(DBState.db.characters[0].chatPage).toBe(1)
    })

    test('reproducer T3b.25: /chat of a chat still in storage fails, names it and puts the line back', async () => {
        installWorld()
        addSecondChat()
        nameChat(1, 'cold')
        DBState.db.characters[0].chats[1].message = [msg('char', `${coldStorageHeader}abc`)]
        seedDraft('/chat cold | /send x')
        await send(makeSource())

        expect(changeChatToMock).not.toHaveBeenCalled()
        expect(draftText()).toBe('/chat cold | /send x')
        expect(toastMock.mock.calls.some((call) => String(call[0]).includes('cold') && String(call[0]).includes('storage'))).toBe(true)
        expect(contents()).toEqual(['Hi'])
    })

    test('reproducer T3b.31c: /new | /chat zz fails, so the new chat is not shown and the draft is /chat zz', async () => {
        installWorld()
        seedDraft('/new | /chat zz')
        await send(makeSource())

        expect(changeChatToMock).not.toHaveBeenCalled()
        expect(DBState.db.characters[0].chats).toHaveLength(2)
        expect(shownChat().id).toBe('chat-0')
        expect(draftText()).toBe('/chat zz')
    })

    test('reproducer T3b.36: /chat b of a chat with no id gives it an id, marks the character and shows it', async () => {
        installWorld()
        addSecondChat()
        nameChat(1, 'b')
        delete (DBState.db.characters[0].chats[1] as { id?: string }).id
        marks.tracker.character.length = 0
        seedDraft('/chat b')
        await send(makeSource())

        expect(DBState.db.characters[0].chats[1].id).toBeTruthy()
        expect(marks.tracker.character).toContain('char-0')
        expect(changeChatToMock).toHaveBeenCalledTimes(1)
        expect(DBState.db.characters[0].chatPage).toBe(1)
    })

    test('guard G5: /chat of the chat on screen changes nothing', async () => {
        installWorld()
        nameChat(0, 'own')
        seedDraft('/chat own')
        await send(makeSource())

        expect(changeChatToMock).not.toHaveBeenCalled()
        expect(toastMock).not.toHaveBeenCalled()
        expect(draftText()).toBe('')
    })

    test('reproducer G5: /chat of the chat on screen before /multisend still generates the reply there and moves nothing', async () => {
        installWorld()
        nameChat(0, 'own')
        mockReply('Reply')
        seedDraft('/chat own | /multisend hi')
        await send(makeSource())
        await until(() => contents().includes('Reply'), 'the reply')

        expect(contents()).toEqual(['Hi', 'hi', 'Reply'])
        expect(requestCount()).toBe(1)
        expect(changeChatToMock).not.toHaveBeenCalled()
        expect(draftText()).toBe('')
    })

    test('reproducer: /chat with no name fails and names the missing chat name', async () => {
        installWorld()
        seedDraft('/chat')
        await send(makeSource())

        expect(changeChatToMock).not.toHaveBeenCalled()
        expect(draftText()).toBe('/chat')
        expect(toastMock).toHaveBeenCalledTimes(1)
    })
})

//#endregion

//#region trigger asks and run settling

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

describe('a trigger line asks before an asking command acts (T3b.8-T3b.12, T3b.16, T3b.17, T3b.24, T3b.34)', () => {
    test.each(COMMAND_EFFECT_FORMATS)('reproducer T3b.11 (%s): a No stops /persona, names the trigger and the line, and runs nothing', async (format) => {
        installWorld()
        withPersonasAndPresets()
        withTrigger('/persona x', format)
        confirmMock.mockImplementation(async () => false)
        await runManual()

        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(promptTexts()[0]).toContain('The character "char-0"')
        expect(promptTexts()[0]).toContain('/persona x')
        expect(personaMock).not.toHaveBeenCalled()
    })

    test('reproducer T3b.11: a Yes runs /persona', async () => {
        installWorld()
        withPersonasAndPresets()
        withTrigger('/persona x')
        await runManual()

        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(personaMock).toHaveBeenCalledTimes(1)
    })

    test.each([
        ['/preset x', () => expect(presetMock).not.toHaveBeenCalled()],
        ['/model x', () => expect(DBState.db.aiModel).toBe('gpt-3.5-turbo')],
        ['/new', () => expect(DBState.db.characters[0].chats).toHaveLength(1)],
    ])('reproducer T3b.11: a No stops %s', async (line, unchanged) => {
        installWorld()
        withPersonasAndPresets()
        withTrigger(line)
        confirmMock.mockImplementation(async () => false)
        await runManual()

        expect(confirmMock).toHaveBeenCalledTimes(1)
        unchanged()
        expect(changeChatToMock).not.toHaveBeenCalled()
    })

    test('reproducer T3b.11: a No stops /chat, and silences the source for the rest of the run', async () => {
        installWorld()
        addSecondChat()
        nameChat(1, 'b')
        withPersonasAndPresets()
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', '/chat b'), commandEffect('command', '/persona x')]))
        confirmMock.mockImplementation(async () => false)
        await runManual()

        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(changeChatToMock).not.toHaveBeenCalled()
        expect(DBState.db.characters[0].chatPage).toBe(0)
        expect(personaMock).not.toHaveBeenCalled()
    })

    test.each(['/reroll', '/continue'])('reproducer T3b.11: a No stops %s, posts no follow-up and silences the run', async (line) => {
        installRepliedWorld()
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', line), commandEffect('command', '/persona x')]))
        confirmMock.mockImplementation(async () => false)
        await runManual()
        await settle()

        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(hasFollowUp(key0)).toBe(false)
        expect(requestCount()).toBe(0)
        expect(orderLog).toEqual([])
        expect(personaMock).not.toHaveBeenCalled()
    })

    test('reproducer T3b.11: a No stops a trigger /memory rebuild and silences the run', async () => {
        installWorld()
        withPersonasAndPresets()
        DBState.db.ltmEngine = true
        chroMemoryTrace.set({ chatKey: 'char-0:chat-0', index: { units: 3, churn: 0 } } as unknown as Readonly<ChroMemoryTrace>)
        chroMemoryDiscarded.set(null)
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', '/memory rebuild'), commandEffect('command', '/persona x')]))
        confirmMock.mockImplementation(async () => false)
        await runManual()

        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(discardMock).not.toHaveBeenCalled()
        expect(personaMock).not.toHaveBeenCalled()
        chroMemoryTrace.set(null)
    })

    test('reproducer T3b.8: a trigger /memory rebuild asks once and skips the engine confirm', async () => {
        installWorld()
        DBState.db.ltmEngine = true
        chroMemoryTrace.set({ chatKey: 'char-0:chat-0', index: { units: 3, churn: 0 } } as unknown as Readonly<ChroMemoryTrace>)
        chroMemoryDiscarded.set(null)
        withTrigger('/memory rebuild')
        await runManual()

        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(discardMock).toHaveBeenCalledTimes(1)
        chroMemoryTrace.set(null)
    })

    test('guard T3b.8: a typed /memory rebuild still confirms once through the engine', async () => {
        installWorld()
        DBState.db.ltmEngine = true
        chroMemoryTrace.set({ chatKey: 'char-0:chat-0', index: { units: 3, churn: 0 } } as unknown as Readonly<ChroMemoryTrace>)
        chroMemoryDiscarded.set(null)
        seedDraft('/memory rebuild')
        await send(makeSource())

        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(promptTexts()[0]).toBe(language.slashConfirmRebuild)
        expect(discardMock).toHaveBeenCalledTimes(1)
        chroMemoryTrace.set(null)
    })

    test.each(['/memory', '/memory zzz'])('guard T3b.12: a trigger %s never asks', async (line) => {
        installWorld()
        withTrigger(line)
        await runManual()

        expect(confirmMock).not.toHaveBeenCalled()
        expect(discardMock).not.toHaveBeenCalled()
    })

    test('reproducer T3b.17: two /new in one trigger line prompt twice and show only the last chat once', async () => {
        installWorld()
        withTrigger('/new | /new')
        await runManual()

        expect(confirmMock).toHaveBeenCalledTimes(2)
        expect(changeChatToMock).toHaveBeenCalledTimes(1)
        expect(shownChat().id).not.toBe('chat-0')
    })

    test('reproducer T3b.17a: /persona, /preset and /new in one line prompt three times', async () => {
        installWorld()
        withPersonasAndPresets()
        withTrigger('/persona x | /preset x | /new')
        await runManual()

        expect(confirmMock).toHaveBeenCalledTimes(3)
        expect(personaMock).toHaveBeenCalledTimes(1)
        expect(presetMock).toHaveBeenCalledTimes(1)
    })

    test('reproducer T3b.17a: the same /persona line twice in a run asks once', async () => {
        installWorld()
        withPersonasAndPresets()
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', '/persona x'), commandEffect('command', '/persona x')]))
        await runManual()

        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(personaMock).toHaveBeenCalledTimes(2)
    })

    test('reproducer T3b.9: after a No, the rest of the run and the next run of that trigger prompt nothing', async () => {
        installWorld()
        withPersonasAndPresets()
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', '/persona x'), commandEffect('command', '/preset x')]))
        confirmMock.mockImplementation(async () => false)
        await runManual()
        await runManual()

        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(personaMock).not.toHaveBeenCalled()
        expect(presetMock).not.toHaveBeenCalled()
    })

    test('reproducer T3b.10: with the origin chat off screen nothing is prompted and the refusal is told', async () => {
        installWorld()
        withPersonasAndPresets()
        withTrigger('/persona x')
        goHome()
        await runManual()

        expect(confirmMock).not.toHaveBeenCalled()
        expect(personaMock).not.toHaveBeenCalled()
        expect(toastMock.mock.calls.some((call) => String(call[0]).includes('not on screen'))).toBe(true)
    })

    test('reproducer T3b.34: an answer that arrives after the chat left the screen counts for nothing', async () => {
        installWorld()
        withPersonasAndPresets()
        withTrigger('/persona x')
        confirmMock.mockImplementation(async () => { goHome(); return true })
        await runManual()

        expect(personaMock).not.toHaveBeenCalled()
        expect(toastMock.mock.calls.some((call) => String(call[0]).includes('not on screen'))).toBe(true)
        selectedCharID.set(0)
        confirmMock.mockImplementation(async () => true)
        await runManual()
        expect(personaMock).toHaveBeenCalledTimes(1)
    })

    test('reproducer T3b.24: a prompt ended by Stop is not a No', async () => {
        installWorld()
        withPersonasAndPresets()
        withTrigger('/persona x')
        const controller = new AbortController()
        confirmMock.mockImplementationOnce(async () => { controller.abort(); return false })
        await runManual('t', controller.signal)
        expect(personaMock).not.toHaveBeenCalled()

        await runManual()
        expect(confirmMock).toHaveBeenCalledTimes(2)
        expect(personaMock).toHaveBeenCalledTimes(1)
    })

    test('reproducer G4b: the prompt carries a predicate that is false once the origin chat is off screen', async () => {
        installWorld()
        withPersonasAndPresets()
        withTrigger('/persona x')
        let stillWanted: (() => boolean) | undefined
        confirmMock.mockImplementation(async (_msg: string, options?: unknown) => {
            stillWanted = (options as { stillWanted?: () => boolean }).stillWanted
            return true
        })
        await runManual()

        expect(stillWanted?.()).toBe(true)
        goHome()
        expect(stillWanted?.()).toBe(false)
    })
})

describe('a typed line that runs a trigger that switches (T3b.23, T3b.33)', () => {
    test('reproducer T3b.23: /trigger t whose effect is /new makes the chat but does not switch, and says so', async () => {
        installWorld()
        withTrigger('/new')
        seedDraft('/trigger t')
        await send(makeSource())

        expect(DBState.db.characters[0].chats).toHaveLength(2)
        expect(changeChatToMock).not.toHaveBeenCalled()
        expect(shownChat().id).toBe('chat-0')
        expect(skipNoticeShown()).toBe(true)
    })

    test('reproducer E1: a nested /new that reused the shown empty chat gives no skipped-switch notice', async () => {
        installWorld()
        DBState.db.characters[0].chats[0].message = []
        withTrigger('/new')
        seedDraft('/trigger t')
        await send(makeSource())

        expect(DBState.db.characters[0].chats).toHaveLength(1)
        expect(changeChatToMock).not.toHaveBeenCalled()
        expect(skipNoticeShown()).toBe(false)
    })
    test('reproducer T3b.33: a trigger run that ends while a typed line is open on the page does not switch', async () => {
        installWorld()
        withTrigger('/new')
        const gate = makeLatch()
        vi.mocked(alertInput).mockImplementationOnce(async () => { gate.markReached(); await gate.latch; return '' })
        seedDraft('/input q')
        const sending = send(makeSource())
        await gate.reached
        expect(openLineCount()).toBe(1)
        await runManual()
        expect(changeChatToMock).not.toHaveBeenCalled()
        gate.release()
        await sending
    })
})

describe('follow-ups tied to their chat (T3b.32, T3b.35)', () => {
    test('reproducer T3b.32: /reroll | /new drops the reroll with the off-screen notice', async () => {
        installRepliedWorld()
        seedDraft('/reroll | /new')
        await send(makeSource())
        await settle()

        expect(changeChatToMock).toHaveBeenCalledTimes(1)
        expect(requestCount()).toBe(0)
        expect(hasFollowUp(key0)).toBe(false)
        expect(toastMock.mock.calls.some((call) => String(call[0]) === language.slashNoticeFollowUpOffScreen)).toBe(true)
    })

    test('reproducer T3b.35: a run stopped after its trigger posted /reroll withdraws it', async () => {
        installRepliedWorld()
        withPersonasAndPresets()
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', '/reroll'), commandEffect('command', '/persona x')]))
        const controller = new AbortController()
        let waitingAtAsk = false
        confirmMock.mockImplementation(async () => {
            // The first ask is the /reroll's own; the second, for /persona, is where the run is stopped.
            if (confirmMock.mock.calls.length < 2) {
                return true
            }
            waitingAtAsk = hasFollowUp(key0)
            controller.abort()
            return true
        })
        await runManual('t', controller.signal)
        await settle()

        expect(waitingAtAsk).toBe(true)
        expect(hasFollowUp(key0)).toBe(false)
        expect(requestCount()).toBe(0)
        expect(personaMock).not.toHaveBeenCalled()
    })

    test('reproducer T3b.13: a trigger /reroll with nothing wrong is released and runs once', async () => {
        installRepliedWorld()
        withTrigger('/reroll')
        mockReply('Again')
        await runManual()
        await until(() => requestCount() === 1, 'the reroll request')
        expect(orderLog.filter((entry) => entry === 'regenerate')).toHaveLength(1)
    })
})

//#endregion

describe('the name argument (T3b.18, T3b.18g, T3b.21)', () => {
    function threePersonas(): void {
        installWorld()
        DBState.db.personas = [{ name: 'My P' }, { name: 'My Q' }, { name: 'My' }] as never
    }

    test.each([
        ['/persona My P', 0],
        ['/persona   My    P  ', 0],
        ['/persona "My P"', 0],
        ['/persona "My Q"', 1],
        ['/persona My', 2],
        ['/persona "My"', 2],
        ['/pass My Q | /persona', 1],
    ])('T3b.18g (unquoted lines are guards, quoted ones reproducers): %s picks persona %i', async (line, index) => {
        threePersonas()
        seedDraft(line)
        await send(makeSource())

        expect(personaMock).toHaveBeenCalledTimes(1)
        expect(personaMock.mock.calls[0][0]).toBe(index)
        expect(draftText()).toBe('')
    })

    test('reproducer T3b.18: a quoted name holding | stays one name', async () => {
        installWorld()
        addSecondChat()
        nameChat(1, 'a|b')
        seedDraft('/chat "a|b"')
        await send(makeSource())

        expect(DBState.db.characters[0].chatPage).toBe(1)
    })

    test('reproducer T3b.18: a quoted model name holding = picks that model', async () => {
        installWorld()
        seedDraft('/model "x=y"')
        await send(makeSource())

        expect(draftText()).toBe('')
        expect(toastMock).not.toHaveBeenCalled()
    })

    test('reproducer T3b.21: the help lists /new and /chat with their descriptions', () => {
        const help = generatedHelp(BUILTIN_COMMANDS)
        expect(help).toContain('# /new')
        expect(help).toContain(language.slashDescNew)
        expect(help).toContain('# /chat')
        expect(help).toContain(language.slashDescChat)
    })
})

describe('a failure after a /new or /chat (T3b.31a, T3b.31b)', () => {
    test('reproducer T3b.31a: /new | /persona zz fails, the chat exists, nothing is shown and the notice names it', async () => {
        installWorld()
        DBState.db.personas = [{ name: 'x' }] as never
        seedDraft('/new | /persona zz')
        await send(makeSource())

        expect(DBState.db.characters[0].chats).toHaveLength(2)
        expect(changeChatToMock).not.toHaveBeenCalled()
        expect(draftText()).toBe('/persona zz')
        expect(skipNoticeShown()).toBe(true)
    })

    test('reproducer T3b.31b: a trigger /new then a failing line gives the skip notice and no switch', async () => {
        installWorld()
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', '/new | /preset zz')]))
        await runManual()

        expect(changeChatToMock).not.toHaveBeenCalled()
        expect(skipNoticeShown()).toBe(true)
    })

    test('reproducer G5b: /new on an empty chat reuses it, says so and does not switch', async () => {
        installWorld()
        DBState.db.characters[0].chats[0].message = []
        seedDraft('/new')
        await send(makeSource())

        expect(DBState.db.characters[0].chats).toHaveLength(1)
        expect(toastMock.mock.calls.some((call) => String(call[0]).includes('is empty'))).toBe(true)
        expect(changeChatToMock).not.toHaveBeenCalled()
    })

    test('guard: /new on an archived character is refused', async () => {
        installWorld()
        ;(DBState.db.characters[0] as unknown as { coldstorage?: string }).coldstorage = 'cold'
        seedDraft('/new')
        await send(makeSource())

        expect(DBState.db.characters[0].chats).toHaveLength(1)
        expect(draftText()).toBe('/new')
    })
})

describe('more trigger run rules (T3b.9, T3b.13, T3b.16, T3b.17, T3b.31b)', () => {
    test('reproducer T3b.9: after a No a later effect /new in the same run prompts nothing', async () => {
        installWorld()
        withPersonasAndPresets()
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', '/persona x'), commandEffect('command', '/new')]))
        confirmMock.mockImplementation(async () => false)
        await runManual()

        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(DBState.db.characters[0].chats).toHaveLength(1)
    })

    test('guard T3b.16: with the origin chat off screen a trigger /new prompts nothing and makes no chat', async () => {
        installWorld()
        withTrigger('/new')
        goHome()
        await runManual()

        expect(confirmMock).not.toHaveBeenCalled()
        expect(DBState.db.characters[0].chats).toHaveLength(1)
    })

    test('reproducer T3b.16: /new | /persona x asks for the persona with the origin chat still on screen, naming the chat it acts on', async () => {
        installWorld()
        withPersonasAndPresets()
        withTrigger('/new | /persona x')
        await runManual()

        expect(confirmMock).toHaveBeenCalledTimes(2)
        expect(promptTexts()[1]).toContain('It acts on')
        expect(personaMock).toHaveBeenCalledTimes(1)
    })

    test('reproducer T3b.17: two effects that each run /new show the last chat made', async () => {
        installWorld()
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', '/new'), commandEffect('command', '/new')]))
        await runManual()

        expect(confirmMock).toHaveBeenCalledTimes(2)
        expect(changeChatToMock).toHaveBeenCalledTimes(1)
        expect(shownChat()).toBe(DBState.db.characters[0].chats[0])
        expect(DBState.db.characters[0].chats).toHaveLength(3)
    })

    test('reproducer T3b.31b: a trigger whose later effect fails shows no chat and says so', async () => {
        installWorld()
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', '/new'), commandEffect('command', '/preset zz')]))
        await runManual()

        expect(changeChatToMock).not.toHaveBeenCalled()
        expect(skipNoticeShown()).toBe(true)
    })

    test('reproducer T3b.13: a trigger /reroll is posted for a busy chat, where a typed one is refused', async () => {
        installRepliedWorld()
        withTrigger('/reroll')
        simulateRunningSend(key0)
        await runManual()

        expect(hasFollowUp(key0)).toBe(true)
        expect(requestCount()).toBe(0)
    })

    test('guard: a typed /reroll for a busy chat is refused', async () => {
        installRepliedWorld()
        simulateRunningSend(key0)
        seedDraft('/reroll')
        await send(makeSource())

        expect(hasFollowUp(key0)).toBe(false)
        expect(draftText()).toBe('/reroll')
    })
})

describe('/new and /chat read the line\'s own chat and move the whole line (T3b.2, T3b.4, T3b.7)', () => {
    test('reproducer T3b.2: /new after the user left the character makes the chat in the line\'s own owner', async () => {
        installWorld()
        const hold = holdNextInput('')
        seedDraft('/input q | /new')
        const sending = send(makeSource())
        await hold.reached
        goHome()
        hold.release()
        await sending

        const owner = DBState.db.characters[0]
        expect(owner.chats).toHaveLength(2)
        expect(owner.chats[owner.chatPage].id).toBe('chat-0')
        expect(changeChatToMock).not.toHaveBeenCalled()
    })

    test('reproducer T3b.2: /new after the user moved to another chat keeps the page on the chat that is open then', async () => {
        installWorld()
        addSecondChat()
        const hold = holdNextInput('')
        seedDraft('/input q | /new')
        const sending = send(makeSource())
        await hold.reached
        switchToSecondChat()
        hold.release()
        await sending

        const owner = DBState.db.characters[0]
        expect(owner.chats).toHaveLength(3)
        expect(owner.chats[owner.chatPage].id).toBe('chat-1')
        expect(changeChatToMock).not.toHaveBeenCalled()
    })

    test('reproducer T3b.4: /new | /multisend x posts and answers in the new chat, not the old one', async () => {
        installWorld()
        mockReply('R')
        seedDraft('/new | /multisend x')
        await send(makeSource())
        await until(() => requestCount() === 1, 'the reply request')
        await settle()

        const owner = DBState.db.characters[0]
        const fresh = owner.chats.find((chat) => chat.id !== 'chat-0')
        expect(fresh?.message.map((m) => m.data)).toEqual(['x', 'R'])
        expect(texts(owner.chats.findIndex((chat) => chat.id === 'chat-0'))).toEqual(['Hi'])
    })

    test.each(['/new | /foo', '/chat b | /foo'])('reproducer T3b.7: %s is consumed and sends nothing', async (line) => {
        installWorld()
        addSecondChat()
        nameChat(1, 'b')
        seedDraft(line)
        await send(makeSource())
        await settle()

        expect(requestCount()).toBe(0)
        expect(DBState.db.characters[0].chats.flatMap((chat) => chat.message.map((m) => m.data))).toEqual(['Hi', 'B last'])
        expect(draftText()).toBe('')
    })
})

describe('more trigger asks (T3b.9, T3b.12, T3b.13, T3b.15, T3b.16, T3b.22)', () => {
    test('reproducer T3b.9: two /chat lines of one run with different names prompt twice', async () => {
        installWorld()
        addSecondChat()
        DBState.db.characters[0].chats.push(makeChat('chat-2', [msg('char', 'C last')]))
        nameChat(1, 'a=b')
        nameChat(2, 'c=d')
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', '/chat "a=b"'), commandEffect('command', '/chat "c=d"')]))
        await runManual()

        expect(confirmMock).toHaveBeenCalledTimes(2)
        expect(promptTexts()[0]).toContain('/chat a=b')
        expect(promptTexts()[1]).toContain('/chat c=d')
    })

    test('reproducer T3b.9 nested: a yes carries into a nested /trigger run, so the same line asks once', async () => {
        installWorld()
        withPersonasAndPresets()
        setTriggers(
            0,
            trigger('t', 'manual', [commandEffect('command', '/persona x'), commandEffect('command', '/trigger u')]),
            trigger('u', 'manual', [commandEffect('command', '/persona x')]),
        )
        seedDraft('/trigger t')
        await send(makeSource())

        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(personaMock).toHaveBeenCalledTimes(2)
    })

    test.each([
        ['runtrigger', { type: 'runtrigger', value: 'u' }],
        ['v2RunTrigger', { type: 'v2RunTrigger', target: 'u' }],
    ])('reproducer T3b.9 nested: a yes carries into a %s effect run, so the same line asks once', async (_name, effect) => {
        installWorld()
        withPersonasAndPresets()
        setTriggers(
            0,
            trigger('t', 'manual', [commandEffect('command', '/persona x'), effect]),
            trigger('u', 'manual', [commandEffect('command', '/persona x')]),
        )
        await runManual()

        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(personaMock).toHaveBeenCalledTimes(2)
    })

    test('guard T3b.12: a trigger /multisend never asks', async () => {
        installWorld()
        mockReply('R')
        withTrigger('/multisend hi')
        await runManual()
        await settle()

        expect(confirmMock).not.toHaveBeenCalled()
        expect(texts(0)[1]).toBe('hi')
    })

    test('guard T3b.15: slashless new and chat lines of a trigger are unknown commands and do nothing', async () => {
        installWorld()
        addSecondChat()
        nameChat(1, 'b')
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', 'new x'), commandEffect('command', 'chat b')]))
        await runManual()

        expect(confirmMock).not.toHaveBeenCalled()
        expect(DBState.db.characters[0].chats).toHaveLength(2)
        expect(changeChatToMock).not.toHaveBeenCalled()
    })

    test('reproducer T3b.16: typed /new | /trigger t asks for the trigger\'s persona line with the origin chat still on screen', async () => {
        installWorld()
        withPersonasAndPresets()
        withTrigger('/persona x')
        seedDraft('/new | /trigger t')
        await send(makeSource())

        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(promptTexts()[0]).toContain('It acts on')
        expect(personaMock).toHaveBeenCalledTimes(1)
        expect(toastMock.mock.calls.some((call) => String(call[0]).includes('not on screen'))).toBe(false)
    })

    test('reproducer T3b.13: a trigger /reroll does not start before the trigger\'s later effect has finished', async () => {
        installRepliedWorld()
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', '/reroll'), commandEffect('command', '/input q')]))
        const hold = holdNextInput('')
        mockReply('Again')
        const running = runManual()
        await hold.reached
        await settle()
        expect(requestCount()).toBe(0)
        expect(orderLog).toEqual([])
        hold.release()
        await running
        await until(() => requestCount() === 1, 'the reroll request')
        expect(orderLog.filter((entry) => entry === 'regenerate')).toHaveLength(1)
    })

    test('reproducer T3b.22: /chat b | /continue switches to b first and then continues b once', async () => {
        installWorld()
        addSecondChat()
        nameChat(1, 'b')
        mockReply('More')
        seedDraft('/chat b | /continue')
        await send(makeSource())
        await until(() => requestCount() === 1, 'the continue request')
        await settle()

        expect(DBState.db.characters[0].chatPage).toBe(1)
        expect(orderLog.filter((entry) => entry === 'continue')).toHaveLength(1)
        expect(toastMock.mock.calls.some((call) => String(call[0]) === language.slashNoticeFollowUpOffScreen)).toBe(false)
        expect(contents()).toEqual(['Hi'])
    })
})

describe('rows that tell the line\'s window, hint and open-line rules apart (T3b.4, T3b.33)', () => {
    test('reproducer T3b.4: /chat b | /multisend hi does not generate in b while another window is open there', async () => {
        installWorld()
        addSecondChat()
        nameChat(1, 'b')
        const foreign = openComposerWindow({ chaId: 'char-0', chatId: 'chat-1' })
        try {
            seedDraft('/chat b | /multisend hi')
            await send(makeSource())
            await settle()

            expect(texts(1)).toEqual(['B last', 'hi'])
            expect(requestCount()).toBe(0)
        }
        finally {
            foreign.close()
        }
    })

    test('reproducer T3b.4: /chat b with two chats of one id posts into the chat that was named, not the first of that id', async () => {
        installWorld()
        DBState.db.characters[0].chats.push(makeChat('dup', [msg('char', 'first dup')], { name: 'a' }))
        DBState.db.characters[0].chats.push(makeChat('dup', [msg('char', 'second dup')], { name: 'b' }))
        seedDraft('/chat b | /send x')
        await send(makeSource())
        await settle()

        expect(texts(1)).toEqual(['first dup'])
        expect(texts(2)).toEqual(['second dup', 'x'])
    })

    test('reproducer T3b.33: a trigger run that ends while another line is open on the page does not switch', async () => {
        installWorld()
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', '/new'), commandEffect('command', '/input q')]))
        const first = holdNextInput('')
        const running = runManual()
        await first.reached
        const second = holdNextInput('')
        seedDraft('/input z')
        const sending = send(makeSource())
        await second.reached
        first.release()
        await running

        expect(changeChatToMock).not.toHaveBeenCalled()
        expect(skipNoticeShown()).toBe(true)
        second.release()
        await sending
    })
})

describe('a /chat target that shares the shown chat\'s id is a different chat (S1)', () => {
    test('reproducer: /chat b | /send x lands in b and switches to it when b has the id of the shown chat', async () => {
        installWorld()
        addSecondChat()
        nameChat(1, 'b')
        DBState.db.characters[0].chats[1].id = 'chat-0'
        seedDraft('/chat b | /send x')
        await send(makeSource())

        expect(texts(1)).toEqual(['B last', 'x'])
        expect(contents()).toEqual(['Hi'])
        expect(changeChatToMock).toHaveBeenCalledTimes(1)
        expect(DBState.db.characters[0].chatPage).toBe(1)
    })
})

describe('a run with a character trigger and a module trigger keeps one denial and names each source (T3b.9, T3b.12)', () => {
    function installModule(lines: string[], labelled = true): void {
        moduleBox.real = labelled
        moduleBox.unlabelled = !labelled
        const db = DBState.db as unknown as { modules: unknown[], enabledModules: string[] }
        db.modules = [{
            id: 'm1',
            name: 'Mod One',
            lowLevelAccess: false,
            trigger: [trigger('m', 'manual', lines.map((line) => commandEffect('command', line)))],
        }]
        db.enabledModules = ['m1']
    }

    test('reproducer T3b.9: a No to the character\'s ask silences the module trigger\'s asking command in the same run', async () => {
        installWorld()
        withPersonasAndPresets()
        installModule(['/preset x'])
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', '/persona x'), commandEffect('command', '/trigger m')]))
        confirmMock.mockImplementation(async () => false)
        await runManual('t')

        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(promptTexts()[0]).toContain(language.slashSourceCharacter('char-0'))
        expect(personaMock).not.toHaveBeenCalled()
        expect(presetMock).not.toHaveBeenCalled()
    })

    test('reproducer T3b.9: a No to the module\'s ask silences the character trigger\'s asking command in the same run', async () => {
        installWorld()
        withPersonasAndPresets()
        installModule(['/persona x'])
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', '/trigger m'), commandEffect('command', '/preset x')]))
        confirmMock.mockImplementation(async () => false)
        await runManual('t')

        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(promptTexts()[0]).toContain(language.slashSourceModule('Mod One'))
        expect(personaMock).not.toHaveBeenCalled()
        expect(presetMock).not.toHaveBeenCalled()
    })

    test('reproducer T3b.12: a module trigger copy with no source label is refused without a prompt', async () => {
        installWorld()
        withPersonasAndPresets()
        installModule(['/persona x'], false)
        await runManual('m')

        expect(confirmMock).not.toHaveBeenCalled()
        expect(personaMock).not.toHaveBeenCalled()
    })

    test('reproducer T3b.12: a module trigger\'s ask names the module and a Yes runs the command', async () => {
        installWorld()
        withPersonasAndPresets()
        installModule(['/persona x'])
        await runManual('m')

        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(promptTexts()[0]).toContain(language.slashSourceModule('Mod One'))
        expect(promptTexts()[0]).not.toContain(language.slashSourceCharacter('char-0'))
        expect(personaMock).toHaveBeenCalledTimes(1)
    })
})

describe('a Stop of a typed line withdraws the follow-up its trigger posted (T3b.35)', () => {
    test('reproducer T3b.35: /trigger t | /multisend x, stopped while the send is pending, never runs the trigger\'s /reroll', async () => {
        installRepliedWorld()
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', '/reroll')]))
        const gate = makeLatch()
        requestChatDataMock.mockImplementationOnce(async () => {
            await gate.latch
            return { type: 'success', result: 'R' }
        })
        seedDraft('/trigger t | /multisend x')
        const sending = send(makeSource())
        await until(() => requestCount() === 1, 'the pending send request')
        expect(hasFollowUp(key0)).toBe(true)

        // The generation is the only hold on the chat: its unwind releases the chat and would drain a parked slot, so
        // the Stop itself must already have withdrawn it.
        stopComposerWorkIn(key0)
        expect(hasFollowUp(key0)).toBe(false)
        gate.release()
        await sending
        await settle()
        await settle()

        expect(orderLog.filter((entry) => entry === 'regenerate')).toEqual([])
        expect(requestCount()).toBe(1)
    })
})
describe('/new in a group and in a trigger during a send (T3b.3, T3b.14)', () => {
    function installGroupWorld(messages: Message[]): void {
        installDb([
            makeGroup('char-0', [makeChat('chat-0', messages)], ['member-1']),
            makeCharacter('member-1', [], { firstMessage: 'Greetings' }),
        ])
    }
    const greeting = () => msg('char', 'Greetings', { saying: 'member-1' })

    test('reproducer T3b.3: /new on a group chat holding only greetings reuses it', async () => {
        installGroupWorld([greeting()])
        seedDraft('/new')
        await send(makeSource())

        expect(DBState.db.characters[0].chats).toHaveLength(1)
        expect(toastMock.mock.calls.some((call) => String(call[0]).includes('is empty'))).toBe(true)
    })

    test('reproducer T3b.3: /new on a group chat with a user message makes a chat holding the greetings and keeps the open chat', async () => {
        installGroupWorld([greeting(), msg('user', 'Hi')])
        seedDraft('/new | /chat zz')
        await send(makeSource())

        const owner = DBState.db.characters[0]
        expect(owner.chats).toHaveLength(2)
        expect(owner.chats[0].message.map((m) => m.data)).toEqual(['Greetings'])
        expect(owner.chats[owner.chatPage].id).toBe('chat-0')
        expect(changeChatToMock).not.toHaveBeenCalled()
    })

    test('reproducer T3b.14: a trigger /new during a send keeps the page on the origin chat, the reply lands there and the run end shows the new chat', async () => {
        installWorld()
        setTriggers(0, trigger('t', 'manual', [commandEffect('command', '/new'), commandEffect('command', '/input q')]))
        const gate = makeLatch()
        requestChatDataMock.mockImplementationOnce(async () => {
            await gate.latch
            return { type: 'success', result: 'Reply' }
        })
        seedDraft('hello')
        const sending = send(makeSource())
        await until(() => requestCount() === 1, 'the pending send request')
        const hold = holdNextInput('')
        const running = runManual()
        await hold.reached

        expect(DBState.db.characters[0].chats).toHaveLength(2)
        expect(shownChat().id).toBe('chat-0')
        gate.release()
        await sending
        await until(() => texts(1).includes('Reply'), 'the reply in the origin chat')
        expect(texts(0)).toEqual([])
        expect(shownChat().id).toBe('chat-0')
        hold.release()
        await running

        expect(changeChatToMock).toHaveBeenCalledTimes(1)
        expect(shownChat()).toBe(DBState.db.characters[0].chats[0])
    })
})
