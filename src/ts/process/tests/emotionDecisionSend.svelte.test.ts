/**
 * The decision-model emotion method inside the REAL `sendChat`: one request to the fixed Decisions URL with the first
 * OpenRouter connection's key, the picked label becomes the image, and every failure leaves the image alone, shows at most
 * one notice per failure class per page session and never carries the key or the response. The module graph is mocked as in
 * `sendChatHookStall.svelte.test.ts` (copied: each suite mocks its own graph); `globalFetch` is the observed transport.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { get, writable } from 'svelte/store'
import type { Database, Chat, Message } from '../../storage/database.svelte'
import '../../polyfill'

//#region module mocks

const requestChatDataMock = vi.hoisted(() => vi.fn())
const alertErrorMock = vi.hoisted(() => vi.fn())
const runTriggerMock = vi.hoisted(() => vi.fn())
const sayTTSMock = vi.hoisted(() => vi.fn())
const parserSpy = vi.hoisted(() => vi.fn())
const parserBox = vi.hoisted(() => ({ actual: null as null | ((...args: unknown[]) => string) }))
const processScriptFullMock = vi.hoisted(() => vi.fn())
const tokenizeMock = vi.hoisted(() => vi.fn())
const loreMock = vi.hoisted(() => vi.fn())
const keyBox = vi.hoisted(() => ({ value: 'k-1' }))
const OTHER_PROVIDER_KEY = vi.hoisted(() => 'OTHER-PROVIDER-KEY-MARKER')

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

vi.mock(import('../lorebook.svelte'), () => ({
    loadLoreBookV3Prompt: loreMock,
}) as unknown as typeof import('../lorebook.svelte'))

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

vi.mock(import('../request/request'), () => ({
    requestChatData: requestChatDataMock,
    requestChatDataMain: vi.fn(),
}) as unknown as typeof import('../request/request'))

// Only the key reader is replaced: the connection vault is not what is under test. The reference resolver stays real.
// The reader answers per slot: the OpenRouter slot holds the test key, every other provider's slot holds a marker
// that must never reach a request.
vi.mock(import('../request/secretKey'), async (importOriginal) => ({
    ...(await importOriginal()),
    currentKey: vi.fn(async (field: string) => field === 'openrouterKey' ? keyBox.value : OTHER_PROVIDER_KEY),
}) as unknown as typeof import('../request/secretKey'))

vi.mock(import('../stableDiff'), () => ({
    stableDiff: vi.fn(),
    generateAIImage: vi.fn(async () => null),
}) as unknown as typeof import('../stableDiff'))

vi.mock(import('../scripts'), async () => {
    const parser = await vi.importActual<typeof import('../../parser/parser.svelte')>('../../parser/parser.svelte')
    parserBox.actual = parser.risuChatParser as (...args: unknown[]) => string
    parserSpy.mockImplementation(parserBox.actual)
    return {
        processScript: vi.fn(async (_char: unknown, text: string) => text),
        processScriptFull: processScriptFullMock,
        risuChatParser: parserSpy,
    } as unknown as typeof import('../scripts')
})

vi.mock(import('../exampleMessages'), () => ({
    exampleMessage: vi.fn(() => []),
}) as unknown as typeof import('../exampleMessages'))

vi.mock(import('../tts'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        sayTTS: (...args: unknown[]) => sayTTSMock(...args),
    } as unknown as typeof import('../tts')
})

vi.mock(import('../memory/supaMemory'), () => ({
    supaMemory: vi.fn(),
}) as unknown as typeof import('../memory/supaMemory'))

vi.mock(import('../group'), () => ({
    groupOrder: vi.fn((order: unknown) => order),
}) as unknown as typeof import('../group'))

vi.mock(import('../triggers'), () => ({
    runTrigger: runTriggerMock,
}) as unknown as typeof import('../triggers'))

vi.mock(import('../memory/hypamemory'), () => ({
    HypaProcesser: class {
        addText = vi.fn(async () => {})
        similaritySearch = vi.fn(async () => [])
        similaritySearchScored = vi.fn(async () => [])
    },
}) as unknown as typeof import('../memory/hypamemory'))

vi.mock(import('../embedding/addinfo'), async (importOriginal) => await importOriginal())

vi.mock(import('../files/inlays'), () => ({
    getInlayAsset: vi.fn(),
    getInlayAssetBlob: vi.fn(async () => undefined),
}) as unknown as typeof import('../files/inlays'))

vi.mock(import('../models/modelString'), () => ({
    getGenerationModelString: vi.fn(() => undefined),
}) as unknown as typeof import('../models/modelString'))

vi.mock(import('../inlayScreen'), () => ({
    runInlayScreen: vi.fn((_char: unknown, text: string) => ({ text, promise: undefined })),
}) as unknown as typeof import('../inlayScreen'))

vi.mock(import('../prereroll'), async (importOriginal) => ({
    renameContinuedMessage: (await importOriginal()).renameContinuedMessage,
    addRerolls: vi.fn(),
}) as unknown as typeof import('../prereroll'))

vi.mock(import('../transformers'), () => ({
    runImageEmbedding: vi.fn(),
    runVITS: vi.fn(),
}) as unknown as typeof import('../transformers'))

vi.mock(import('../memory/hanuraiMemory'), () => ({
    hanuraiMemory: vi.fn(),
}) as unknown as typeof import('../memory/hanuraiMemory'))

vi.mock(import('../memory/hypav2'), () => ({
    hypaMemoryV2: vi.fn(),
}) as unknown as typeof import('../memory/hypav2'))

vi.mock(import('../scriptings'), () => ({
    runLuaEditTrigger: vi.fn(async (_char: unknown, _type: string, formated: unknown) => formated),
}) as unknown as typeof import('../scriptings'))

vi.mock(import('../../model/modellist'), () => ({
    getModelInfo: vi.fn(() => ({ id: 'test-model', flags: [] })),
    LLMFlags: {},
}) as unknown as typeof import('../../model/modellist'))

vi.mock(import('../memory/hypav3'), () => ({
    hypaMemoryV3: vi.fn(),
}) as unknown as typeof import('../memory/hypav3'))

vi.mock(import('../modules'), () => ({
    getModuleAssets: vi.fn(() => []),
    getModuleToggles: vi.fn(() => ''),
    getModuleLorebooks: vi.fn(() => []),
    getModuleTriggers: vi.fn(() => []),
    getModuleRegexScripts: vi.fn(() => []),
    getModules: vi.fn(() => []),
}) as unknown as typeof import('../modules'))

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
    runTranslator: vi.fn(async (text: string) => text),
    translateVox: vi.fn(async (text: string) => text),
    getLLMCache: vi.fn(),
    searchLLMCache: vi.fn(),
}) as unknown as typeof import('../../translator/translator'))

vi.mock(import('../../plugins/plugins.svelte'), () => ({
    allowedDbKeys: [],
    customProviderStore: { providers: new Map() },
    getV2PluginAPIs: () => ({}),
    pluginV2: { providers: new Map(), chatOutput: new Set() },
}) as unknown as typeof import('../../plugins/plugins.svelte'))

vi.mock(import('../../gui/colorscheme'), () => ({
    changeColorScheme: vi.fn(),
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('../../gui/colorscheme'))

vi.mock(import('../mcp/pluginmcp'), () => ({
    registerMCPModule: vi.fn(),
    unregisterMCPModule: vi.fn(),
}) as unknown as typeof import('../mcp/pluginmcp'))

vi.mock(import('../coldstorage.svelte'), () => ({
    setColdStorageItem: vi.fn(),
    readColdStorageItem: vi.fn(),
}) as unknown as typeof import('../coldstorage.svelte'))

vi.mock('../coldMemberRestore', () => ({
    restoreColdCharacterByChaId: vi.fn(async () => false),
}))

//#endregion

import { sendChat } from '../index.svelte'
import { stopAllReplyWork } from '../chatOrigin'
import { DBState, selectedCharID, CharEmotion } from '../../stores.svelte'
import { globalFetch } from '../../globalApi.svelte'
import { resetDecisionNotices } from '../emotionDecision'
import { clearRunningSends } from './activeUnits.test-helpers'

//#region fixtures

type CharacterFixture = Database['characters'][number]

const LITERAL_URL = 'https://openrouter.ai/api/alpha/decisions'
const EMOTIONS: Array<[string, string]> = [['happy', 'happy.png'], ['sad', 'sad.png']]

const fetchMock = vi.mocked(globalFetch)

function msg(role: 'user' | 'char', data: string, extra: Record<string, unknown> = {}): Message {
    return { role, data, time: 1, ...extra } as unknown as Message
}

function makeChat(id: string, message: Message[]): Chat {
    return { id, note: '', name: '', localLore: [], fmIndex: -1, message, scriptstate: {} } as unknown as Chat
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
        utilityBot: false,
        inlayViewScreen: false,
        reloadKeys: 0,
        supaMemory: false,
        chats,
        ...extra,
    } as unknown as CharacterFixture
}

function makeGroup(chaId: string, memberIds: string[], talks: number[], chats: Chat[]): CharacterFixture {
    return {
        chaId,
        name: chaId,
        type: 'group',
        chatPage: 0,
        image: '',
        characters: [...memberIds],
        characterActive: memberIds.map(() => true),
        characterTalks: talks,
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

/** One emotion-view character whose classifier method is `method` (the value is set by cast, as persisted data may hold any string). */
function installEmotion(method: string, extra: Record<string, unknown> = {}): void {
    installDb([makeCharacter('char-0', [makeChat('chat-origin', [msg('user', 'Hi')])], { viewScreen: 'emotion', emotionImages: EMOTIONS, ...extra })], { emotionProcesser: method })
    selectedCharID.set(0)
}

function chatOf(chaId: string, chatId: string): Chat {
    return DBState.db.characters.find((c) => c.chaId === chaId)!.chats.find((c) => c.id === chatId)!
}

function pickAnswer(choice: string) {
    return { ok: true, status: 200, headers: {}, data: { answers: { emotion: { type: 'choice', choice } } } }
}

function failure(status: number, data: unknown = 'failure body') {
    return { ok: false, status, headers: {}, data }
}

function mockReply(text = 'Hello.'): void {
    requestChatDataMock.mockResolvedValueOnce({ type: 'success', result: text })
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

interface Run {
    state: { done: boolean, value: boolean | Error | undefined }
}

function startSend(): Run {
    const state: Run['state'] = { done: false, value: undefined }
    void sendChat(-1).then(
        (value) => { state.done = true; state.value = value },
        (error: unknown) => { state.done = true; state.value = error instanceof Error ? error : new Error(String(error)) },
    )
    return { state }
}

/** One full send with a plain reply; resolves when the send ends. */
async function sendOnce(): Promise<Run> {
    mockReply()
    const run = startSend()
    await until(() => run.state.done, 'the send to end')
    return run
}

function emotionHistory(chaId = 'char-0'): Array<[string, string, number]> {
    return (get(CharEmotion) as Record<string, Array<[string, string, number]>>)[chaId] ?? []
}

function classifierRequests(): number {
    return requestChatDataMock.mock.calls.filter((call) => call[1] === 'emotion').length
}

function shown(): string[] {
    return alertErrorMock.mock.calls.map((call) => String(call[0]))
}

function warned(): unknown[][] {
    return vi.mocked(console.warn).mock.calls
}

//#endregion

beforeEach(() => {
    requestChatDataMock.mockReset()
    requestChatDataMock.mockResolvedValue({ type: 'success', result: 'unexpected request.' })
    alertErrorMock.mockReset()
    runTriggerMock.mockReset()
    runTriggerMock.mockResolvedValue(undefined)
    sayTTSMock.mockReset()
    parserSpy.mockReset()
    parserSpy.mockImplementation(parserBox.actual!)
    processScriptFullMock.mockReset()
    processScriptFullMock.mockImplementation(async (_char: unknown, text: string) => ({ data: text, emoChanged: false }))
    tokenizeMock.mockReset()
    tokenizeMock.mockImplementation(async (text: string) => text.length)
    loreMock.mockReset()
    loreMock.mockImplementation(async () => ({ actives: [] }))
    fetchMock.mockReset()
    keyBox.value = 'k-1'
    CharEmotion.set({})
    resetDecisionNotices()
    clearRunningSends()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
    selectedCharID.set(-1)
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('the decision method picks the image with one request', () => {
    test('T20: one POST to the literal URL with the resolved key; the label sets the image; no classifier chat request', async () => {
        installEmotion('decision')
        fetchMock.mockResolvedValue(pickAnswer('sad'))

        await sendOnce()

        expect(fetchMock).toHaveBeenCalledTimes(1)
        const [url, args] = fetchMock.mock.calls[0]
        expect(url).toBe('https://openrouter.ai/api/alpha/decisions')
        expect(args.method).toBe('POST')
        expect(args.headers?.Authorization).toBe('Bearer k-1')
        const body = args.body as { questions: { emotion: { criteria: Record<string, string> } } }
        expect(Object.keys(body.questions.emotion.criteria)).toEqual(['happy', 'sad'])
        expect(JSON.stringify(body)).not.toContain('k-1')
        // Only the OpenRouter slot is read: another provider's key never reaches any request argument.
        expect(JSON.stringify(fetchMock.mock.calls)).not.toContain(OTHER_PROVIDER_KEY)
        expect(classifierRequests()).toBe(0)
        expect(emotionHistory().map((e) => [e[0], e[1]])).toEqual([['sad', 'sad.png']])
    })

    test('T28: a regeneration sends its own decision request', async () => {
        installEmotion('decision')
        fetchMock.mockResolvedValue(pickAnswer('happy'))

        await sendOnce()
        chatOf('char-0', 'chat-origin').message.pop()
        await sendOnce()

        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(fetchMock.mock.calls.every((call) => call[0] === LITERAL_URL)).toBe(true)
    })

    test('T29: a group member that speaks brings its own labels', async () => {
        installDb([
            makeGroup('group-1', ['member-a', 'member-b'], [0, 1], [makeChat('chat-origin', [msg('user', 'Hi')])]),
            makeCharacter('member-a', [makeChat('a-chat', [])], { viewScreen: 'emotion', emotionImages: [['alpha', 'a.png']] }),
            makeCharacter('member-b', [makeChat('b-chat', [])], { viewScreen: 'emotion', emotionImages: [['beta', 'b.png'], ['gamma', 'g.png']] }),
        ], { emotionProcesser: 'decision' })
        selectedCharID.set(0)
        fetchMock.mockResolvedValue(pickAnswer('gamma'))

        await sendOnce()

        expect(fetchMock).toHaveBeenCalledTimes(1)
        const body = fetchMock.mock.calls[0][1].body as { questions: { emotion: { criteria: Record<string, string> } } }
        expect(Object.keys(body.questions.emotion.criteria)).toEqual(['beta', 'gamma'])
        expect(emotionHistory('member-b').map((e) => e[0])).toEqual(['gamma'])
    })

    test('T27: the history is re-read after the wait, so an update made during it survives and the history keeps at most 5', async () => {
        installEmotion('decision')
        const seeded: Array<[string, string, number]> = [0, 1, 2, 3].map((i) => [`e${i}`, `e${i}.png`, i])
        CharEmotion.set({ 'char-0': seeded })
        fetchMock.mockImplementation(async () => {
            // A fresh 5-entry history replaces the character's own during the wait.
            const fresh: Array<[string, string, number]> = [0, 1, 2, 3, 4].map((i) => [`e${i}`, `e${i}.png`, i])
            CharEmotion.set({ ...get(CharEmotion), 'char-0': fresh, other: [['x', 'x.png', 1]] })
            return pickAnswer('sad')
        })

        await sendOnce()

        const all = get(CharEmotion) as Record<string, Array<[string, string, number]>>
        expect(all.other).toEqual([['x', 'x.png', 1]])
        expect(all['char-0'].map((e) => e[0])).toEqual(['e1', 'e2', 'e3', 'e4', 'sad'])
    })
})

describe('every failure leaves the image alone and notices once per class', () => {
    test('T21: 500, 500, 404 notice once per status and warn each time; no second classifier call', async () => {
        installEmotion('decision')
        fetchMock.mockResolvedValueOnce(failure(500)).mockResolvedValueOnce(failure(500)).mockResolvedValueOnce(failure(404))

        await sendOnce()
        await sendOnce()
        await sendOnce()

        expect(fetchMock).toHaveBeenCalledTimes(3)
        const notices = shown()
        expect(notices).toHaveLength(2)
        expect(notices[0]).toContain('(500)')
        expect(notices[1]).toContain('(404)')
        expect(warned().filter((args) => String(args[0]).includes('emotion decision'))).toHaveLength(3)
        expect(classifierRequests()).toBe(0)
        expect(emotionHistory()).toEqual([])
    })

    test('T21b: an offline-style 400 shows one notice with the status and never the error text', async () => {
        installEmotion('decision')
        fetchMock.mockResolvedValue(failure(400, 'TypeError: Failed to fetch'))

        await sendOnce()

        expect(shown()).toHaveLength(1)
        expect(shown()[0]).toContain('(400)')
        expect(JSON.stringify([shown(), warned()])).not.toContain('Failed to fetch')
        expect(emotionHistory()).toEqual([])
    })

    test('T25: the key and the response data never reach a notice or a console argument', async () => {
        installEmotion('decision')
        fetchMock.mockResolvedValue(failure(401, 'echo k-1 RESPONSE-MARKER'))

        await sendOnce()

        expect(shown()).toHaveLength(1)
        const surfaces = JSON.stringify([alertErrorMock.mock.calls, warned()])
        expect(surfaces).not.toContain('k-1')
        expect(surfaces).not.toContain('RESPONSE-MARKER')
    })

    test('T24: an unresolvable ${MISSING} key reference sends nothing and notices once over two sends', async () => {
        installEmotion('decision')
        keyBox.value = '${MISSING}'

        await sendOnce()
        await sendOnce()

        expect(fetchMock).not.toHaveBeenCalled()
        expect(classifierRequests()).toBe(0)
        expect(shown().filter((text) => text.includes('MISSING'))).toHaveLength(1)
        expect(shown()).toHaveLength(1)
    })

    test('a blank key sends nothing and notices once', async () => {
        installEmotion('decision')
        keyBox.value = ''

        await sendOnce()
        await sendOnce()

        expect(fetchMock).not.toHaveBeenCalled()
        expect(shown()).toHaveLength(1)
    })

    test('a refusal or a label outside the set changes nothing and shows nothing', async () => {
        installEmotion('decision')
        fetchMock.mockResolvedValueOnce(pickAnswer('nonexistent')).mockResolvedValueOnce({ ok: true, status: 200, headers: {}, data: { answers: { emotion: { type: 'refusal' } } } })

        await sendOnce()
        await sendOnce()

        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(shown()).toEqual([])
        expect(emotionHistory()).toEqual([])
    })
})

describe('Stop and hangs end the step', () => {
    test('T22: a request that never settles ends with false at the Stop', async () => {
        installEmotion('decision')
        fetchMock.mockImplementation(() => new Promise<never>(() => {}))
        mockReply()

        const run = startSend()
        await until(() => fetchMock.mock.calls.length > 0, 'the decision request to start')
        stopAllReplyWork()
        await until(() => run.state.done, 'the send to end after the Stop')

        expect(run.state.value).toBe(false)
        expect(emotionHistory()).toEqual([])
    })

    test('T23: a request that ignores its signal ends by the ceiling with no notice and no image change', async () => {
        installEmotion('decision')
        fetchMock.mockImplementation(() => new Promise<never>(() => {}))
        mockReply()
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

        const run = startSend()
        // The request is allowed its full deadline: nothing ends the step before 8000 ms have passed since it started.
        let elapsed = 0
        for (let i = 0; i < 15 && !fetchMock.mock.calls.length; i++) {
            await vi.advanceTimersByTimeAsync(1)
            elapsed += 1
        }
        expect(fetchMock).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(7500)
        elapsed += 7500
        expect(run.state.done).toBe(false)
        // The whole step is bounded by 8000 + 2000 ms: still pending just before 10000 ms, finished right after it.
        await vi.advanceTimersByTimeAsync(9999 - elapsed)
        elapsed = 9999
        expect(run.state.done).toBe(false)
        for (let i = 0; i < 60 && !run.state.done; i++) {
            await vi.advanceTimersByTimeAsync(1)
        }

        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(run.state.done).toBe(true)
        expect(run.state.value).toBe(true)
        expect(shown()).toEqual([])
        expect(emotionHistory()).toEqual([])
        expect(warned().some((args) => String(args[0]).includes('emotion decision'))).toBe(true)
    })
})

describe('the other methods are unchanged', () => {
    // Compatibility guard: passes before and after the decision branch exists.
    test.each([['submodel'], ['llm']])('T26: %s still makes the classifier request and no decision request', async (method) => {
        installEmotion(method)
        requestChatDataMock.mockImplementation(async (_data: unknown, model: string) => ({ type: 'success', result: model === 'emotion' ? 'sad' : 'Hello.' }))

        await sendOnce()

        expect(classifierRequests()).toBe(1)
        expect(fetchMock).not.toHaveBeenCalled()
    })
})
