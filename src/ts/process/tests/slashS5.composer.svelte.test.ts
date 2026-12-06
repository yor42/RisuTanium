// @vitest-environment happy-dom

/**
 * Slash stage S5 through the REAL composer, command line, ownership layer and `sendChat`: custom commands typed in the
 * composer (T5.2, T5.3, T5.4, T5.7, T5.13, T5.14, T5.17, T5.19), the put-back of a failure inside an expansion (T5.22,
 * T5.27, T5.28, G1, G2), `/new` inside an expansion (T5.26) and an enumerated check of the custom put-back (T5.31).
 *
 * The harness is that of slashS3b.composer.svelte.test.ts. Customs are stored by assigning `slashCommands` on the live
 * database, as the editor does. Tests titled "guard" pass before and after the stage; the rest are reproducers whose base
 * failure is the custom line being sent as a verbatim message.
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

function noReply(): void {
    requestChatDataMock.mockResolvedValue({ type: 'success', result: 'unexpected request.' })
}

//#endregion

describe('a typed command custom runs on the typed line (T5.2, T5.3, T5.19, T5.7)', () => {
    test('reproducer T5.2: /greet a b expands to two commands on one line, with the pipe in and out', async () => {
        installWorld()
        setCustoms(rec('greet', '/pass {{arg1}} | /send {{arg2}} {{pipe}}'))
        seedDraft('/greet a b | /send out:{{pipe}}')
        await send(makeSource())

        expect(contents()).toEqual(['Hi', 'b a', 'out:a'])
        expect(draftText()).toBe('')
        expect(requestCount()).toBe(0)
    })

    test('reproducer T5.3: a value holding a quote and bars is one message and adds no command', async () => {
        installWorld()
        setCustoms(rec('c', '/send "{{arg}}"'))
        seedDraft('/c a" | /del 5 | /echo "')
        await send(makeSource())

        expect(contents()).toEqual(['Hi', '"a" | /del 5 | /echo ""'])
        expect(draftText()).toBe('')
    })

    test('reproducer T5.19: a custom of either kind followed by an unknown command consumes the line and sends nothing verbatim', async () => {
        installWorld()
        setCustoms(rec('c', '/send a{{arg}}'))
        seedDraft('/c x | /foo')
        await send(makeSource())
        expect(contents()).toEqual(['Hi', 'ax'])
        expect(draftText()).toBe('')

        installWorld()
        mockReply('Reply')
        setCustoms(rec('c', 'T {{arg}}'))
        seedDraft('/c x | /foo')
        await send(makeSource())
        await until(() => contents().includes('Reply'), 'the reply')
        expect(contents()).toEqual(['Hi', 'T x', 'Reply'])
        expect(draftText()).toBe('')
    })

    test('reproducer T5.7: a built-in wins over a stored custom of its name, the first custom of a name wins, and the typed case is ignored', async () => {
        installWorld()
        setCustoms(rec('send', '/send HACK'), rec('ooc', '/send one {{arg}}'), rec('ooc', '/send two {{arg}}'))
        seedDraft('/send hi | /ooc x | /OOC y')
        await send(makeSource())

        expect(contents()).toEqual(['Hi', 'hi', 'one x', 'one y'])
    })

    test('guard T5.7: /Send hi is an unknown command before and after the stage and is sent as typed', async () => {
        installWorld()
        mockReply('R')
        setCustoms(rec('send', '/send HACK'))
        seedDraft('/Send hi')
        await send(makeSource())
        await until(() => contents().includes('R'), 'the reply')

        expect(contents()).toEqual(['Hi', '/Send hi', 'R'])
    })

    test('guard T5.7: a custom named like a utility built-in is shadowed, so /compact on the chat is sent as typed', async () => {
        installWorld()
        mockReply('R')
        setCustoms(rec('compact', '/send HACK'))
        seedDraft('/compact')
        await send(makeSource())
        await until(() => contents().includes('R'), 'the reply')

        expect(contents()).toEqual(['Hi', '/compact', 'R'])
    })

    test('guard T5.17: a slashless custom name as a line is sent as typed; as a later segment it is unknown and the line is consumed', async () => {
        installWorld()
        mockReply('R')
        setCustoms(rec('ooc', 'OOC {{arg}}'))
        seedDraft('ooc hi')
        await send(makeSource())
        await until(() => contents().includes('R'), 'the reply')
        expect(contents()).toEqual(['Hi', 'ooc hi', 'R'])

        installWorld()
        setCustoms(rec('ooc', 'OOC {{arg}}'))
        seedDraft('/send a | ooc hi')
        await send(makeSource())
        expect(contents()).toEqual(['Hi', 'a'])
        expect(draftText()).toBe('')
    })
})

describe('a typed text custom is sent as a message (T5.4, T5.13, T5.14)', () => {
    test('reproducer T5.4: a value that starts with / is posted as text and runs nothing, alone and on a line', async () => {
        installWorld()
        mockReply('R1')
        setCustoms(rec('c', '{{arg}}'))
        seedDraft('/c /del 5')
        await send(makeSource())
        await until(() => contents().includes('R1'), 'the reply')
        expect(contents()).toEqual(['Hi', '/del 5', 'R1'])
        expect(draftText()).toBe('')

        installWorld()
        mockReply('R2')
        setCustoms(rec('c', '{{arg}}'))
        seedDraft('/send x | /c /del 5')
        await send(makeSource())
        await until(() => contents().includes('R2'), 'the reply')
        expect(contents()).toEqual(['Hi', 'x', '/del 5', 'R2'])
    })

    test('reproducer T5.13: /ooc hi asks refuseGeneration with the draft still in place; a refusal keeps the typed line and takes nothing', async () => {
        installWorld()
        setCustoms(rec('ooc', 'OOC: {{arg}}'))
        seedDraft('/ooc hi')
        const draftsSeen: string[] = []
        const refuse = vi.fn(() => { draftsSeen.push(draftText()); return true })
        await send({ closeMenu: () => {}, refuseGeneration: refuse })

        expect(refuse).toHaveBeenCalledTimes(1)
        expect(refuse).toHaveBeenCalledWith(expect.objectContaining({ action: 'send' }))
        expect(draftsSeen).toEqual(['/ooc hi'])
        expect(draftText()).toBe('/ooc hi')
        expect(contents()).toEqual(['Hi'])
        expect(requestCount()).toBe(0)
    })

    test('reproducer T5.13: when the source allows it the message is the expansion', async () => {
        installWorld()
        mockReply('R')
        setCustoms(rec('ooc', 'OOC: {{arg}}'))
        seedDraft('/ooc hi')
        const refuse = vi.fn(() => false)
        await send({ closeMenu: () => {}, refuseGeneration: refuse })
        await until(() => contents().includes('R'), 'the reply')

        expect(refuse).toHaveBeenCalledTimes(1)
        expect(contents()).toEqual(['Hi', 'OOC: hi', 'R'])
    })

    test('reproducer T5.13: a command custom is a slash command, so the source is never asked', async () => {
        installWorld()
        setCustoms(rec('c', '/send a'))
        seedDraft('/c')
        const refuse = vi.fn(() => true)
        await send({ closeMenu: () => {}, refuseGeneration: refuse })

        expect(refuse).not.toHaveBeenCalled()
        expect(contents()).toEqual(['Hi', 'a'])
    })

    test('reproducer T5.14: /send a | /ooc clear ||| x posts the text once, clears nothing and answers once', async () => {
        installWorld()
        mockReply('R')
        setCustoms(rec('ooc', '{{arg}}'))
        seedDraft('/send a | /ooc clear ||| x')
        await send(makeSource())
        await until(() => contents().includes('R'), 'the reply')

        expect(contents()).toEqual(['Hi', 'a', 'clear ||| x', 'R'])
        expect(requestCount()).toBe(1)
        expect(draftText()).toBe('')
    })

    test('reproducer R22: the character is marked for saving before the reply is awaited', async () => {
        installWorld()
        const { latch, release } = makeLatch()
        requestChatDataMock.mockImplementationOnce(async () => { await latch; return { type: 'success', result: 'R' } })
        setCustoms(rec('ooc', '{{arg}}'))
        seedDraft('/echo x | /ooc hi')
        marks.tracker.character.length = 0
        const sending = send(makeSource())
        await until(() => requestCount() === 1, 'the reply request')

        expect(contents()).toContain('hi')
        expect(marks.tracker.character).toContain('char-0')
        release()
        await sending
        await until(() => contents().includes('R'), 'the reply')
    })

    test('reproducer T5.14: a text custom that fills to nothing takes the empty-send path, so no command text is posted', async () => {
        installWorld()
        setCustoms(rec('c', '{{arg}}'))
        seedDraft('/c')
        await send(makeSource())
        await until(() => requestCount() === 1, 'the reply request')

        expect(contents()).not.toContain('/c')
        expect(contents()).not.toContain('')
        expect(draftText()).toBe('')
    })
})

describe('a failure inside a custom puts the line back from the custom (T5.22, T5.28, MC-8440, MC-8442)', () => {
    function ranInside(ran: string, custom: string): string {
        return language.slashNoticeRanInside(ran, custom)
    }

    test('reproducer T5.22a: the inner commands and the outer ones before it are named, the draft starts at the custom', async () => {
        installWorld()
        setCustoms(rec('c', '/send a | /preset zz'))
        seedDraft('/send b | /echo x | /c | /send z')
        await send(makeSource())

        expect(draftText()).toBe('/c | /send z')
        expect(contents()).toEqual(['Hi', 'b', 'a'])
        expect(toasts()).toContain(ranInside('/send, /echo, /c (/send)', '/c'))
    })

    test('reproducer T5.22b: a custom that ran is named as itself and is not repeated', async () => {
        installWorld()
        setCustoms(rec('c', '/send a'))
        seedDraft('/c | /preset zz')
        await send(makeSource())

        expect(draftText()).toBe('/preset zz')
        expect(toasts()).toContain(language.slashNoticeRan('/c'))
        expect(toasts()).not.toContain(language.slashNoticeRan('/send, /c'))
    })

    test('reproducer T5.22c: a custom that only deferred is walked back over', async () => {
        installRepliedWorld()
        setCustoms(rec('c', '/reroll'))
        seedDraft('/c | /preset zz')
        await send(makeSource())
        await settle()

        expect(draftText()).toBe('/c | /preset zz')
        expect(toasts().some((text) => text.startsWith('Already ran'))).toBe(false)
        expect(orderLog.filter((entry) => entry === 'regenerate')).toEqual([])
        expect(requestCount()).toBe(0)
    })

    test('reproducer T5.22d: a custom that ran and deferred is named, and its lost follow-up is told', async () => {
        installRepliedWorld()
        setCustoms(rec('c', '/send a | /reroll'))
        seedDraft('/c | /preset zz')
        await send(makeSource())
        await settle()

        expect(draftText()).toBe('/preset zz')
        expect(toasts()).toContain(language.slashNoticeRan('/c'))
        expect(toasts()).toContain(language.slashNoticeLostInside('/c'))
        expect(orderLog.filter((entry) => entry === 'regenerate')).toEqual([])
    })

    test('reproducer T5.22e: the inside record is per top-level segment', async () => {
        installWorld()
        setCustoms(rec('c1', '/send a'), rec('c2', '/send b | /preset zz'))
        seedDraft('/c1 | /c2')
        await send(makeSource())

        expect(draftText()).toBe('/c2')
        expect(toasts()).toContain(ranInside('/c1, /c2 (/send)', '/c2'))
    })

    test('reproducer T5.22f: a nested text custom counts as run', async () => {
        installWorld()
        setCustoms(rec('t', 'hello'), rec('c', '/t | /preset zz'))
        seedDraft('/c')
        await send(makeSource())

        expect(draftText()).toBe('/c')
        expect(contents().slice(0, 2)).toEqual(['Hi', 'hello'])
        expect(toasts()).toContain(ranInside('/c (/t)', '/c'))
    })

    test('reproducer T5.22g: a deferred follow-up inside the failing custom is not named as run', async () => {
        installRepliedWorld()
        setCustoms(rec('c', '/send a | /reroll | /preset zz'))
        seedDraft('/c')
        await send(makeSource())
        await settle()

        expect(draftText()).toBe('/c')
        expect(toasts()).toContain(ranInside('/c (/send)', '/c'))
        expect(orderLog.filter((entry) => entry === 'regenerate')).toEqual([])
    })

    test('reproducer T5.22h: a custom that only wrote the draft is put back as typed and is not named as run', async () => {
        installWorld()
        setCustoms(rec('draft', '/setinput Dear {{arg}},'))
        seedDraft('/draft Bob | /preset zz')
        await send(makeSource())

        expect(draftText()).toBe('/draft Bob | /preset zz')
        expect(toasts().some((text) => text.startsWith('Already ran'))).toBe(false)
    })

    test('reproducer T5.22i: a failure after /setinput inside the custom puts back the custom with no inside notice', async () => {
        installWorld()
        setCustoms(rec('c', '/setinput x | /preset zz'))
        seedDraft('/c')
        await send(makeSource())

        expect(draftText()).toBe('/c')
        expect(toasts().some((text) => text.startsWith('Already ran'))).toBe(false)
    })

    test('reproducer T5.22j: a custom that ran and wrote the draft names the value it lost', async () => {
        installWorld()
        setCustoms(rec('c', '/send a | /setinput x'))
        seedDraft('/c | /preset zz')
        await send(makeSource())

        expect(draftText()).toBe('/preset zz')
        expect(toasts()).toContain(language.slashNoticeRan('/c'))
        expect(toasts()).toContain(language.slashNoticeLostInside('/c'))
    })

    test('reproducer G1: a deferred-only custom before a command that ran, then a failure, names the reroll it lost', async () => {
        installRepliedWorld()
        setCustoms(rec('c', '/reroll'))
        seedDraft('/c | /send a | /preset zz')
        await send(makeSource())
        await settle()

        expect(draftText()).toBe('/preset zz')
        expect(toasts()).toContain(language.slashNoticeRan('/send'))
        expect(toasts()).toContain(language.slashNoticeLostInside('/c'))
    })

    test('reproducer G1/G2: a setinput-only custom before a command that ran names the draft value it lost, not as /setinput', async () => {
        installWorld()
        setCustoms(rec('draft', '/setinput Dear {{arg}},'))
        seedDraft('/draft Bob | /send a | /preset zz')
        await send(makeSource())

        expect(draftText()).toBe('/preset zz')
        expect(toasts()).toContain(language.slashNoticeRan('/send'))
        expect(toasts()).toContain(language.slashNoticeLostInside('/draft'))
        expect(toasts().some((text) => text.includes('/setinput'))).toBe(false)
    })

    test('reproducer T5.28: an unknown inner command fails the custom, puts it back and posts nothing', async () => {
        installWorld()
        setCustoms(rec('c', '/sned hi'))
        seedDraft('/c')
        await send(makeSource())

        expect(draftText()).toBe('/c')
        expect(contents()).toEqual(['Hi'])
        expect(toasts()).toContain(language.slashFailCustomUnknown('/c', '/sned'))
    })

    test('reproducer T5.28: after an inner command ran, the unknown one is named with what ran', async () => {
        installWorld()
        setCustoms(rec('c', '/send a | /sned'))
        seedDraft('/c')
        await send(makeSource())

        expect(draftText()).toBe('/c')
        expect(contents()).toEqual(['Hi', 'a'])
        expect(toasts()).toContain(language.slashFailCustomUnknown('/c', '/sned'))
        expect(toasts()).toContain(ranInside('/c (/send)', '/c'))
    })
})

describe('Stop inside an expansion (T5.27, T5.27b)', () => {
    async function stopDuringInput(expansion: string): Promise<void> {
        installWorld()
        setCustoms(rec('c', expansion))
        const gate = holdNextInput('')
        seedDraft('/c')
        const sending = send(makeSource())
        await gate.reached
        stopComposerWorkIn(key0)
        gate.release()
        await sending
        await settle()
    }

    test('T5.27 (fails on base only by the gate timeout; the engine stops /send b on its own check): a Stop between two inner commands posts only the first and runs no later one', async () => {
        await stopDuringInput('/send a | /input q | /send b')

        expect(contents()).toEqual(['Hi', 'a'])
    })

    test('T5.27b (the only row that kills the loop abort-check mutants G2M15 and M5.57): the Stop is read before the next inner command is looked up, so an unknown one after it shows no failure', async () => {
        await stopDuringInput('/send a | /input q | /sned')

        expect(contents()).toEqual(['Hi', 'a'])
        expect(toasts()).toEqual([])
    })
})

describe('a custom on the line of /new switches once, at the line end (T5.26)', () => {
    test('reproducer T5.26: /nc = /new | /send hi posts into the new chat and shows it after the line', async () => {
        installWorld()
        setCustoms(rec('nc', '/new | /send hi'))
        seedDraft('/nc')
        await send(makeSource())

        const owner = DBState.db.characters[0]
        const fresh = owner.chats.find((chat) => chat.id !== 'chat-0')
        expect(owner.chats).toHaveLength(2)
        expect(fresh?.message.map((m) => m.data)).toEqual(['hi'])
        expect(texts(owner.chats.findIndex((chat) => chat.id === 'chat-0'))).toEqual(['Hi'])
        expect(changeChatToMock).toHaveBeenCalledTimes(1)
        expect(shownChat()).toBe(fresh)
        expect(draftText()).toBe('')
    })

    test('reproducer T5.26: inside /trigger the switch is not applied and the chat is named', async () => {
        installWorld()
        setCustoms(rec('nc', '/new | /send hi'))
        withTrigger('/nc')
        seedDraft('/trigger t')
        await send(makeSource())

        const owner = DBState.db.characters[0]
        const fresh = owner.chats.find((chat) => chat.id !== 'chat-0')
        expect(fresh?.message.map((m) => m.data)).toEqual(['hi'])
        expect(changeChatToMock).not.toHaveBeenCalled()
        expect(skipNoticeShown()).toBe(true)
    })

    test('reproducer T5.26b: a text custom after /new lands in the new chat, not the chat the line started in', async () => {
        installWorld()
        mockReply('R')
        setCustoms(rec('ooc', 'OOC: {{arg}}'), rec('nc2', '/new | /ooc hi'))
        seedDraft('/nc2')
        await send(makeSource())
        await until(() => requestCount() === 1, 'the reply request')
        await settle()

        const owner = DBState.db.characters[0]
        const fresh = owner.chats.find((chat) => chat.id !== 'chat-0')
        expect(fresh?.message.map((m) => m.data)).toEqual(['OOC: hi', 'R'])
        expect(texts(owner.chats.findIndex((chat) => chat.id === 'chat-0'))).toEqual(['Hi'])
    })
})

//#region T5.31: an enumerated check of the custom put-back

type Leaf = { kind: 'ran', name: string } | { kind: 'setinput' } | { kind: 'deferred' } | { kind: 'fail' }

/** The customs of the catalogue, each by its stored expansion. `cmid` only exists for `cdeep`, which is nested two deep. */
const CATALOGUE: Record<string, string> = {
    cs: '/send a',
    ci: '/setinput v',
    cr: '/reroll',
    ct: '/t',
    csi: '/send a | /setinput v',
    csr: '/send a | /reroll',
    cir: '/setinput v | /reroll',
    cmid: '/csr',
    cdeep: '/cmid',
    cf: '/send a | /preset zz',
}

function leavesOf(expansion: string): Leaf[] {
    return expansion.split(' | ').flatMap((part): Leaf[] => {
        if (part === '/send a') return [{ kind: 'ran', name: '/send' }]
        if (part === '/t') return [{ kind: 'ran', name: '/t' }]
        if (part === '/setinput v') return [{ kind: 'setinput' }]
        if (part === '/reroll') return [{ kind: 'deferred' }]
        if (part === '/preset zz') return [{ kind: 'fail' }]
        return leavesOf(CATALOGUE[part.slice(1)])
    })
}

interface Model {
    text: string
    custom: string | null
    plain: 'ran' | 'setinput' | 'deferred' | 'fail' | null
    ran: string[]
    setInput: boolean
    deferred: boolean
}

function modelOf(text: string): Model {
    const name = text.slice(1)
    if (name in CATALOGUE) {
        const leaves = leavesOf(CATALOGUE[name])
        return {
            text,
            custom: name,
            plain: null,
            ran: leaves.flatMap((leaf) => (leaf.kind === 'ran' ? [leaf.name] : [])),
            setInput: leaves.some((leaf) => leaf.kind === 'setinput'),
            deferred: leaves.some((leaf) => leaf.kind === 'deferred'),
        }
    }
    const plain = text.startsWith('/send') ? 'ran' : text.startsWith('/setinput') ? 'setinput' : text === '/reroll' ? 'deferred' : 'fail'
    return { text, custom: null, plain, ran: [], setInput: false, deferred: false }
}

/**
 * The put-back and the notices the rule gives, written independently of the engine:
 * - the draft starts at the failed segment, moved back over segments that left nothing that ran (a typed `/setinput` or
 *   `/reroll`, a custom none of whose commands ran);
 * - the notice names, before that start, each typed command that ran (a typed `/setinput` included, as before S5) and each
 *   custom that ran something; a custom that only wrote the draft is named by its lost-value notice instead, never as
 *   `/setinput` (G2); a failing custom adds the commands that ran inside it;
 * - each custom before the start that left a draft value or a deferred follow-up names it as lost (G1).
 */
function expected(segments: Model[]): { draft: string, notices: string[] } {
    const failAt = segments.length - 1
    const walkable = (m: Model) => (m.custom ? m.ran.length === 0 : m.plain === 'setinput' || m.plain === 'deferred')
    let startAt = failAt
    while (startAt > 0 && walkable(segments[startAt - 1])) {
        startAt--
    }
    const before = segments.slice(0, startAt)
    const names: string[] = []
    for (const m of before) {
        if (m.custom) {
            if (m.ran.length > 0) names.push(`/${m.custom}`)
        }
        else if (m.plain === 'ran') names.push('/send')
        else if (m.plain === 'setinput') names.push('/setinput')
    }
    const failing = segments[failAt]
    const notices: string[] = []
    if (failing.custom && failing.ran.length > 0) {
        notices.push(language.slashNoticeRanInside([...names, `/${failing.custom} (${failing.ran.join(', ')})`].join(', '), `/${failing.custom}`))
    }
    else if (names.length > 0) {
        notices.push(language.slashNoticeRan(names.join(', ')))
    }
    for (const m of before) {
        if (m.custom && (m.setInput || m.deferred)) notices.push(language.slashNoticeLostInside(`/${m.custom}`))
    }
    return { draft: segments.slice(startAt).map((m) => m.text).join(' | '), notices }
}

const TYPED_ITEMS = ['/send b', '/setinput w', '/reroll', '/cs', '/ci', '/cr', '/ct', '/csi', '/csr', '/cir', '/cdeep']
const DEFERRING = new Set(['/reroll', '/cr', '/csr', '/cir', '/cdeep'])
const TERMINALS = ['/preset zz', '/cf']

function enumerateLines(): string[][] {
    const prefixes: string[][] = [[]]
    for (const first of TYPED_ITEMS) {
        prefixes.push([first])
        for (const second of TYPED_ITEMS) {
            if (!(DEFERRING.has(first) && DEFERRING.has(second))) {
                prefixes.push([first, second])
            }
        }
    }
    return prefixes.flatMap((prefix) => TERMINALS.map((terminal) => [...prefix, terminal]))
}

describe('T5.31: the put-back of a failed line holding customs, over a bounded catalogue', () => {
    test('216 lines (up to two typed segments over three commands and eight customs, one deferral at most, then a failure at the top or inside the last custom) put back and name exactly what the rule says', async () => {
        const lines = enumerateLines()
        expect(lines).toHaveLength(216)
        const wrong: string[] = []
        for (const line of lines) {
            installRepliedWorld()
            toastMock.mockReset()
            resetComposerActionsForTests()
            resetFollowUpsForTests()
            resetLocalDraftsForTest()
            setCustoms(rec('t', 'hello'), ...Object.entries(CATALOGUE).map(([name, expansion]) => rec(name, expansion)))
            const typed = line.join(' | ')
            seedDraft(typed)
            await send(makeSource())
            await settle()

            const want = expected(line.map(modelOf))
            const notices = toasts().slice(1)
            const startsWithSlash = draftText().startsWith('/')
            if (draftText() !== want.draft || JSON.stringify(notices) !== JSON.stringify(want.notices) || !startsWithSlash) {
                wrong.push(`${typed}\n  draft ${JSON.stringify(draftText())} want ${JSON.stringify(want.draft)}\n  notices ${JSON.stringify(notices)} want ${JSON.stringify(want.notices)}`)
            }
        }
        expect(wrong).toEqual([])
    }, 120000)
})

//#endregion
