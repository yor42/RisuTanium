// @vitest-environment happy-dom

/**
 * A plugin reload while a send waits: on a trigger whose own model call passes no signal, on a step of a reply that has
 * arrived (the output scripts, the chat output listeners, the speech translation and the speech), and on a wait with no
 * plugin in it. Drives the REAL `sendChat` over a real `$state` database with the
 * module graph mocked as in `sendChatHookStall.svelte.test.ts` (copied: each suite mocks its own graph). The request
 * mock refuses a send the way `requestChatData` does, which `bodyInterceptors.stop.svelte.test.ts` covers on the real one.
 *
 * R = regression reproducer, G = guard.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database, Chat, Message } from '../../storage/database.svelte'
// Installs the real `globalThis.safeStructuredClone`, the same way
// `src/main.ts` does (`import "./ts/polyfill"`).
import '../../polyfill'

//#region module mocks

interface ChatOutputArg {
    messageIndex: number
}

const requestChatDataMock = vi.hoisted(() => vi.fn())
const alertErrorMock = vi.hoisted(() => vi.fn())
const runTriggerMock = vi.hoisted(() => vi.fn())
const sayTTSMock = vi.hoisted(() => vi.fn())
const translateMock = vi.hoisted(() => vi.fn())
const parserSpy = vi.hoisted(() => vi.fn())
const parserBox = vi.hoisted(() => ({ actual: null as null | ((...args: unknown[]) => string) }))
const ttsBox = vi.hoisted(() => ({ useReal: false, real: null as null | ((...args: unknown[]) => Promise<void>) }))
const processScriptFullMock = vi.hoisted(() => vi.fn())
const chatOutputListeners = vi.hoisted(() => new Set<(arg: ChatOutputArg) => unknown>())
const tokenizeMock = vi.hoisted(() => vi.fn())
const loreMock = vi.hoisted(() => vi.fn())
const stableDiffMock = vi.hoisted(() => vi.fn())
const runInlayMock = vi.hoisted(() => vi.fn())
const supaMock = vi.hoisted(() => vi.fn())
const hanuraiMock = vi.hoisted(() => vi.fn())
const hypa2Mock = vi.hoisted(() => vi.fn())
const hypa3Mock = vi.hoisted(() => vi.fn())
const hypaBox = vi.hoisted(() => ({ addText: vi.fn(), similaritySearch: vi.fn(), similaritySearchScored: vi.fn() }))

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
    default: { addHook: vi.fn(), sanitize: (value: string) => value },
}))

vi.mock(import('../../platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('../../platform'))

vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        CharEmotion: writable({}),
        selectedCharID: writable(-1),
        selIdState: { selId: 0 },
        ReloadChatPointer: writable({} as Record<number, number>),
        ReloadGUIPointer: writable(0),
        CurrentTriggerIdStore: writable(null),
    } as unknown as typeof import('../../stores.svelte')
})

vi.mock(import('../../storage/database.svelte'), async () => {
    const stores = await import('../../stores.svelte')
    const live = stores.DBState as unknown as { db: unknown }
    return {
        appVer: '0.0.0',
        changeToPreset: vi.fn(),
        setCurrentChat: vi.fn(),
        getDatabase: vi.fn(() => live.db),
        presetTemplate: { name: 'test-preset' },
    } as unknown as typeof import('../../storage/database.svelte')
})

vi.mock(import('../../tokenizer'), () => ({
    ChatTokenizer: class {
        constructor(_extra: number, _mode: string) {}
        async tokenizeChat(_chat: unknown) { return 1 }
    },
    tokenize: tokenizeMock,
    tokenizeNum: vi.fn(async () => [] as number[]),
}) as unknown as typeof import('../../tokenizer'))

vi.mock(import('../../alert'), () => ({
    alertError: alertErrorMock,
    alertToast: vi.fn(),
}) as unknown as typeof import('../../alert'))

vi.mock(import('../../parser/chatML'), () => ({
    parseChatML: vi.fn(() => []),
}) as unknown as typeof import('../../parser/chatML'))

vi.mock(import('../../process/lorebook.svelte'), () => ({
    loadLoreBookV3Prompt: loreMock,
}) as unknown as typeof import('../../process/lorebook.svelte'))

vi.mock(import('../../util'), async () => {
    const realPunctuation = await vi.importActual<typeof import('../../util')>('../../util')
    const stores = await import('../../stores.svelte')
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
        BufferToText: (data: Uint8Array) => new TextDecoder().decode(data),
        isLastCharPunctuation: realPunctuation.isLastCharPunctuation,
        trimUntilPunctuation: realPunctuation.trimUntilPunctuation,
        parseToggleSyntax: vi.fn(() => []),
        prebuiltAssetCommand: vi.fn(() => ''),
        sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    } as unknown as typeof import('../../util')
})

vi.mock(import('../../process/request/request'), () => ({
    requestChatData: requestChatDataMock,
    requestChatDataMain: vi.fn(),
}) as unknown as typeof import('../../process/request/request'))

vi.mock(import('../../process/stableDiff'), () => ({
    stableDiff: stableDiffMock,
    generateAIImage: vi.fn(async () => null),
}) as unknown as typeof import('../../process/stableDiff'))

// The parser is the real one, observed through a spy.
vi.mock(import('../../process/scripts'), async () => {
    const parser = await vi.importActual<typeof import('../../parser/parser.svelte')>('../../parser/parser.svelte')
    parserBox.actual = parser.risuChatParser as (...args: unknown[]) => string
    parserSpy.mockImplementation(parserBox.actual)
    return {
        processScript: vi.fn(async (_char: unknown, text: string) => text),
        processScriptFull: processScriptFullMock,
        risuChatParser: parserSpy,
    } as unknown as typeof import('../../process/scripts')
})

vi.mock(import('../../process/exampleMessages'), () => ({
    exampleMessage: vi.fn(() => []),
}) as unknown as typeof import('../../process/exampleMessages'))

// The real text filter and Stop behaviour of `tts.ts`, with `sayTTS` a spy unless a test asks for the real one.
vi.mock(import('../../process/tts'), async (importOriginal) => {
    const actual = await importOriginal()
    ttsBox.real = actual.sayTTS as unknown as (...args: unknown[]) => Promise<void>
    return {
        ...actual,
        sayTTS: (...args: unknown[]) => (ttsBox.useReal ? ttsBox.real!(...args) : sayTTSMock(...args)),
    } as unknown as typeof import('../../process/tts')
})

vi.mock(import('../../process/memory/supaMemory'), () => ({
    supaMemory: supaMock,
}) as unknown as typeof import('../../process/memory/supaMemory'))

vi.mock(import('../../process/group'), () => ({
    groupOrder: vi.fn((order: unknown) => order),
}) as unknown as typeof import('../../process/group'))

vi.mock(import('../../process/triggers'), () => ({
    runTrigger: runTriggerMock,
}) as unknown as typeof import('../../process/triggers'))

vi.mock(import('../../process/memory/hypamemory'), () => ({
    HypaProcesser: class {
        addText = hypaBox.addText
        similaritySearch = hypaBox.similaritySearch
        similaritySearchScored = hypaBox.similaritySearchScored
    },
}) as unknown as typeof import('../../process/memory/hypamemory'))

// The real search, over the mocked HypaProcesser.
vi.mock(import('../../process/embedding/addinfo'), async (importOriginal) => await importOriginal())

vi.mock(import('../../process/files/inlays'), () => ({
    getInlayAsset: vi.fn(),
    getInlayAssetBlob: vi.fn(async () => undefined),
}) as unknown as typeof import('../../process/files/inlays'))

vi.mock(import('../../process/models/modelString'), () => ({
    getGenerationModelString: vi.fn(() => undefined),
}) as unknown as typeof import('../../process/models/modelString'))

vi.mock(import('../../process/inlayScreen'), () => ({
    runInlayScreen: runInlayMock,
}) as unknown as typeof import('../../process/inlayScreen'))

vi.mock(import('../../process/prereroll'), async (importOriginal) => ({
    renameContinuedMessage: (await importOriginal()).renameContinuedMessage,
    addRerolls: vi.fn(),
}) as unknown as typeof import('../../process/prereroll'))

vi.mock(import('../../process/transformers'), () => ({
    runImageEmbedding: vi.fn(),
    runVITS: vi.fn(),
}) as unknown as typeof import('../../process/transformers'))

vi.mock(import('../../process/memory/hanuraiMemory'), () => ({
    hanuraiMemory: hanuraiMock,
}) as unknown as typeof import('../../process/memory/hanuraiMemory'))

vi.mock(import('../../process/memory/hypav2'), () => ({
    hypaMemoryV2: hypa2Mock,
}) as unknown as typeof import('../../process/memory/hypav2'))

vi.mock(import('../../process/scriptings'), () => ({
    runLuaEditTrigger: vi.fn(async (_char: unknown, _type: string, formated: unknown) => formated),
}) as unknown as typeof import('../../process/scriptings'))

vi.mock(import('../../model/modellist'), () => ({
    getModelInfo: vi.fn(() => ({ id: 'test-model', flags: [] })),
    LLMFlags: {},
}) as unknown as typeof import('../../model/modellist'))

vi.mock(import('../../process/memory/hypav3'), () => ({
    hypaMemoryV3: hypa3Mock,
}) as unknown as typeof import('../../process/memory/hypav3'))

vi.mock(import('../../process/modules'), () => ({
    getModuleAssets: vi.fn(() => []),
    getModuleToggles: vi.fn(() => ''),
    getModuleLorebooks: vi.fn(() => []),
    getModuleTriggers: vi.fn(() => []),
    getModuleRegexScripts: vi.fn(() => []),
    getModules: vi.fn(() => []),
}) as unknown as typeof import('../../process/modules'))

vi.mock(import('../../globalApi.svelte'), () => ({
    readImage: vi.fn(),
    fetchNative: vi.fn(),
    getFileSrc: vi.fn(async () => ''),
    aiWatermarkingLawApplies: vi.fn(() => false),
    globalFetch: vi.fn(),
    loadAsset: vi.fn(),
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
}) as unknown as typeof import('../../globalApi.svelte'))

vi.mock(import('../../translator/translator'), () => ({
    isExpTranslator: vi.fn(() => false),
    translate: vi.fn(async () => ''),
    translateWholeText: translateMock,
    runTranslator: vi.fn(async (text: string) => text),
    translateVox: vi.fn(async (text: string) => text),
    getLLMCache: vi.fn(),
    searchLLMCache: vi.fn(),
}) as unknown as typeof import('../../translator/translator'))

vi.mock(import('../../plugins/plugins.svelte'), () => ({
    allowedDbKeys: [],
    customProviderStore: { providers: new Map() },
    getV2PluginAPIs: () => ({}),
    pluginV2: { providers: new Map(), chatOutput: chatOutputListeners },
}) as unknown as typeof import('../../plugins/plugins.svelte'))

vi.mock(import('../../gui/colorscheme'), () => ({
    changeColorScheme: vi.fn(),
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('../../gui/colorscheme'))

vi.mock(import('../../process/mcp/pluginmcp'), () => ({
    registerMCPModule: vi.fn(),
    unregisterMCPModule: vi.fn(),
}) as unknown as typeof import('../../process/mcp/pluginmcp'))

vi.mock(import('../../process/coldstorage.svelte'), () => ({
    setColdStorageItem: vi.fn(),
    readColdStorageItem: vi.fn(),
}) as unknown as typeof import('../../process/coldstorage.svelte'))

vi.mock('../../process/coldMemberRestore', () => ({
    restoreColdCharacterByChaId: vi.fn(async () => false),
}))

//#endregion

import { sendChat } from '../../process/index.svelte'
import { awaitPluginHook, notePluginReload, sendBlockedByReload, stampSendStart } from '../pluginReload'
import { language } from 'src/lang'
import { DBState, selectedCharID } from '../../stores.svelte'
import { clearRunningSends } from '../../process/tests/activeUnits.test-helpers'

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
        chats,
        ...extra,
    } as unknown as CharacterFixture
}

function makeGroup(chaId: string, name: string, memberIds: string[], chats: Chat[]): CharacterFixture {
    return {
        chaId,
        name,
        type: 'group',
        chatPage: 0,
        image: '',
        characters: [...memberIds],
        characterActive: memberIds.map(() => true),
        characterTalks: memberIds.map(() => 1),
        orderByOrder: true,
        reloadKeys: 0,
        supaMemory: false,
        chats,
    } as unknown as CharacterFixture
}

function installDb(characters: CharacterFixture[], overrides: Record<string, unknown> = {}): void {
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
        username: 'User',
        ...overrides,
    } as unknown as Database
}

function charById(chaId: string): CharacterFixture {
    return DBState.db.characters.find((c) => c.chaId === chaId)!
}

function chatById(chaId: string, chatId: string): Chat {
    return charById(chaId).chats.find((c) => c.id === chatId)!
}

function datas(chat: Chat): string[] {
    return chat.message.map((m) => m.data)
}

async function settle(): Promise<void> {
    await new Promise<void>((res) => setTimeout(res, 0))
}

async function until(condition: () => boolean, what: string): Promise<void> {
    for (let i = 0; i < 400; i++) {
        if (condition()) {
            return
        }
        await settle()
    }
    throw new Error(`timed out waiting for: ${what}`)
}

/** A stream whose chunks are all available at once; each chunk is the whole text so far. */
function streamOf(...chunks: string[]): ReadableStream<{ data: string }> {
    let i = 0
    return new ReadableStream<{ data: string }>({
        pull(controller) {
            if (i < chunks.length) {
                controller.enqueue({ data: chunks[i] })
                i++
            } else {
                controller.close()
            }
        },
    })
}

type Mode = 'streaming' | 'non-streaming'

/** One reply of `text` delivered in the given mode (a streamed reply arrives in two cumulative chunks). */
function mockReplyIn(mode: Mode, text: string): void {
    if (mode === 'streaming') {
        requestChatDataMock.mockResolvedValueOnce({ type: 'streaming', result: streamOf(text.slice(0, 2), text) })
    } else {
        requestChatDataMock.mockResolvedValueOnce({ type: 'success', result: text })
    }
}

function settled(call: () => Promise<boolean>): Promise<boolean | Error> {
    return call().then(
        (value) => value,
        (error: unknown) => (error instanceof Error ? error : new Error(String(error))),
    )
}

function installSingle(extra: Record<string, unknown> = {}, messages: Message[] = [msg('user', 'Hi')], overrides: Record<string, unknown> = {}): void {
    installDb([makeCharacter('char-0', [makeChat('chat-origin', messages)], extra)], overrides)
    selectedCharID.set(0)
}

//#endregion

/** The requests that went out: a refused one is not among them. */
let sent: string[] = []
let replies: string[] = []
let mode: Mode = 'non-streaming'

const reloadEnded = { type: 'fail', result: language.pluginsPage.reloadEndedSend, endsTurn: true }

beforeEach(() => {
    sent = []
    replies = []
    mode = 'non-streaming'
    requestChatDataMock.mockReset()
    requestChatDataMock.mockImplementation(async (arg: { subject?: { origin: object } }, model: string, signal?: AbortSignal) => {
        if (sendBlockedByReload(signal, arg.subject?.origin)) return reloadEnded
        sent.push(model)
        const text = replies.shift() ?? 'Done.'
        return mode === 'streaming' ? { type: 'streaming', result: streamOf(text) } : { type: 'success', result: text }
    })
    alertErrorMock.mockReset()
    runTriggerMock.mockReset()
    runTriggerMock.mockResolvedValue(undefined)
    sayTTSMock.mockReset()
    translateMock.mockReset()
    translateMock.mockImplementation(async (text: string) => text)
    parserSpy.mockReset()
    parserSpy.mockImplementation(parserBox.actual!)
    processScriptFullMock.mockReset()
    processScriptFullMock.mockImplementation(async (_char: unknown, text: string) => ({ data: text, emoChanged: false }))
    chatOutputListeners.clear()
    tokenizeMock.mockReset()
    tokenizeMock.mockImplementation(async (text: string) => text.length)
    loreMock.mockReset()
    loreMock.mockImplementation(async () => ({ actives: [] }))
    runInlayMock.mockReset()
    runInlayMock.mockImplementation((_char: unknown, text: string) => ({ text, promise: undefined }))
    clearRunningSends()
})

afterEach(() => {
    selectedCharID.set(-1)
    vi.restoreAllMocks()
})

/** A step that waits until the test lets it go. */
function gate() {
    let open: () => void = () => {}
    let entered = false
    const closed = new Promise<void>((resolve) => { open = resolve })
    return {
        wait: () => { entered = true; return closed },
        /** Waits for the step, reloads the plugins and lets the step answer. */
        async reload() {
            await until(() => entered, 'the step to be waited on')
            notePluginReload()
            open()
        },
    }
}

/** The output script pass waits on its `nth` call. */
function waitingPass(step: ReturnType<typeof gate>, nth = 1) {
    let calls = 0
    processScriptFullMock.mockImplementation(async (_char: unknown, text: string, pass: string) => {
        if (pass === 'editoutput' && ++calls === nth) await step.wait()
        return { data: text, emoChanged: false }
    })
}

function expectEndedOnce(count = 1) {
    expect(sent).toEqual(Array(count).fill('model'))
    expect(alertErrorMock).toHaveBeenCalledTimes(1)
    expect(alertErrorMock.mock.calls[0][0]).toBe(language.pluginsPage.reloadEndedSend)
}

/** A send after the ended one has nothing held against it. */
async function expectNextSendGoesOut() {
    const before = sent.length
    chatById('char-0', 'chat-origin').message.push(msg('user', 'again'))
    await sendChat()
    expect(sent.length).toBeGreaterThan(before)
}

const autoContinue = { autoContinueChat: true }
const MODE_NAMES = [['streaming'], ['non-streaming']] as const

describe('a reload while a send waits on a step of an arrived reply', () => {
    test.each(MODE_NAMES)('R17: the output script pass of a %s reply: the reply is kept and the auto-continue is not sent', async (name) => {
        mode = name
        installSingle({}, [msg('user', 'Hi')], autoContinue)
        replies = ['Hello']
        const step = gate()
        waitingPass(step)

        const sending = sendChat()
        await step.reload()
        await sending

        expect(datas(chatById('char-0', 'chat-origin'))).toEqual(['Hi', 'Hello'])
        expectEndedOnce()
        replies = ['Fine.']
        await expectNextSendGoesOut()
    })

    test('R17: the second output script pass of a continue: the next auto-continue is not sent', async () => {
        installSingle({}, [msg('user', 'Hi'), msg('char', 'One', { chatId: 'reply-id', saying: 'char-0' })], autoContinue)
        replies = [' two']
        const step = gate()
        waitingPass(step, 2)

        const sending = sendChat(-1, { continue: true })
        await step.reload()
        await sending

        expect(chatById('char-0', 'chat-origin').message).toHaveLength(2)
        expectEndedOnce()
    })

    test.each(MODE_NAMES)('R18: a chat output listener of a %s reply: the reply is kept and the auto-continue is not sent', async (name) => {
        mode = name
        installSingle({}, [msg('user', 'Hi')], autoContinue)
        replies = ['Hello']
        const step = gate()
        chatOutputListeners.add(() => step.wait())

        const sending = sendChat()
        await step.reload()
        await sending

        expect(datas(chatById('char-0', 'chat-origin'))).toEqual(['Hi', 'Hello'])
        expectEndedOnce()
        chatOutputListeners.clear()
        replies = ['Fine.']
        await expectNextSendGoesOut()
    })

    test('R18: a listener that rejects during the reload blocks the send too', async () => {
        installSingle({}, [msg('user', 'Hi')], autoContinue)
        replies = ['Hello']
        const step = gate()
        chatOutputListeners.add(async () => { await step.wait(); throw new Error('unloaded') })
        vi.spyOn(console, 'error').mockImplementation(() => {})

        const sending = sendChat()
        await step.reload()
        await sending

        expectEndedOnce()
    })

    test.each([['the speech translation'], ['the speech']] as const)('R17: %s: the auto-continue is not sent', async (name) => {
        installSingle({ ttsMode: 'webspeech' }, [msg('user', 'Hi')], { ...autoContinue, ttsAutoSpeech: true, autoTranslate: name === 'the speech translation' })
        replies = ['Hello']
        const step = gate()
        if (name === 'the speech') sayTTSMock.mockImplementation(() => step.wait())
        else translateMock.mockImplementation(async (text: string) => { await step.wait(); return text })

        const sending = sendChat()
        await step.reload()
        await sending

        expect(datas(chatById('char-0', 'chat-origin'))).toEqual(['Hi', 'Hello'])
        expectEndedOnce()
    })

    test('R17: a group turn with an emotion request shows the error once', async () => {
        const emotion = { viewScreen: 'emotion', emotionImages: [['happy', 'a.png']] }
        installDb([
            makeGroup('group-0', 'g', ['char-0', 'char-1'], [makeChat('chat-origin', [msg('user', 'Hi')])]),
            makeCharacter('char-0', [makeChat('c0', [])], emotion),
            makeCharacter('char-1', [makeChat('c1', [])], emotion),
        ])
        selectedCharID.set(0)
        replies = ['Hello.']
        const step = gate()
        waitingPass(step)

        const sending = sendChat()
        await step.reload()

        expect(await sending).toBe(false)
        expect(datas(chatById('group-0', 'chat-origin'))).toEqual(['Hi', 'Hello.'])
        expectEndedOnce()
    })

    test('G: with no reload the auto-continue goes out and nothing is shown', async () => {
        installSingle({}, [msg('user', 'Hi')], autoContinue)
        replies = ['Hello']
        chatOutputListeners.add(async () => {})

        expect(await sendChat()).toBe(true)

        expect(sent).toEqual(['model', 'model'])
        expect(alertErrorMock).not.toHaveBeenCalled()
    })
})

/**
 * The trigger of `mode` waits the way a model call of its own does: it passes no signal, a reload cuts its hook, and
 * the trigger swallows the error and lets the send go on.
 */
function waitingTrigger(step: ReturnType<typeof gate>, mode: 'start' | 'output') {
    let waited = false
    runTriggerMock.mockImplementation(async (_char: unknown, called: string) => {
        if (called === mode && !waited) {
            waited = true
            await awaitPluginHook(undefined, () => step.wait()).catch(() => {})
        }
        return undefined
    })
}

describe('a reload ends every send that had started', () => {
    test('R20: during the start trigger: no request goes out and the error shows once', async () => {
        installSingle({}, [msg('user', 'Hi')], autoContinue)
        const step = gate()
        waitingTrigger(step, 'start')

        const sending = sendChat()
        await step.reload()

        expect(await sending).toBe(false)
        expectEndedOnce(0)
        expect(datas(chatById('char-0', 'chat-origin'))).toEqual(['Hi'])
        await expectNextSendGoesOut()
    })

    test.each(MODE_NAMES)('R21: during the output trigger of a %s reply: the reply is kept and the auto-continue is not sent', async (name) => {
        mode = name
        installSingle({}, [msg('user', 'Hi')], autoContinue)
        replies = ['Hello']
        const step = gate()
        waitingTrigger(step, 'output')

        const sending = sendChat()
        await step.reload()
        await sending

        expect(datas(chatById('char-0', 'chat-origin'))).toEqual(['Hi', 'Hello'])
        expectEndedOnce()
        replies = ['Fine.']
        await expectNextSendGoesOut()
    })

    test('R23: during a wait with no plugin in it: the reply is kept and the auto-continue is not sent', async () => {
        installSingle({}, [msg('user', 'Hi')], autoContinue)
        const step = gate()
        requestChatDataMock.mockImplementationOnce(async (_arg: unknown, model: string) => {
            sent.push(model)
            await step.wait()
            return { type: 'success', result: 'Hello' }
        })

        const sending = sendChat()
        await step.reload()
        await sending

        expect(datas(chatById('char-0', 'chat-origin'))).toEqual(['Hi', 'Hello'])
        expectEndedOnce()
        replies = ['Fine.']
        await expectNextSendGoesOut()
    })

    test('R22: a caller whose own send started before the reload gets no request', async () => {
        installSingle()
        const caller = new AbortController()
        stampSendStart(caller.signal)
        notePluginReload()

        expect(await sendChat(-1, { signal: caller.signal })).toBe(false)

        expectEndedOnce(0)
        await expectNextSendGoesOut()
    })

    test('G: a send started after the reload completes, auto-continue included', async () => {
        installSingle({}, [msg('user', 'Hi')], autoContinue)
        replies = ['Hello']
        notePluginReload()

        expect(await sendChat()).toBe(true)

        expect(sent).toEqual(['model', 'model'])
        expect(alertErrorMock).not.toHaveBeenCalled()
    })

    test.each([['start'], ['output']] as const)('G: a %s trigger that waits with no reload ends nothing', async (name) => {
        installSingle({}, [msg('user', 'Hi')], autoContinue)
        replies = ['Hello']
        let open: () => void = () => {}
        const closed = new Promise<void>((resolve) => { open = resolve })
        let entered = false
        runTriggerMock.mockImplementation(async (_char: unknown, called: string) => {
            if (called === name) {
                entered = true
                await closed
            }
            return undefined
        })

        const sending = sendChat()
        await until(() => entered, 'the trigger')
        open()

        expect(await sending).toBe(true)
        expect(sent).toEqual(['model', 'model'])
        expect(alertErrorMock).not.toHaveBeenCalled()
    })
})
