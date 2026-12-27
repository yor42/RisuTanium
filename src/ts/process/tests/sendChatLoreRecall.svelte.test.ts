// @vitest-environment node

/**
 * Lore Plus recall on the send path (`../index.svelte`).
 *
 * With the owner's `lorePlus` and `useExperimental` on (any memory engine or none) and the lore index built, a lore
 * entry whose key missed but whose text matches the newest sent message is placed like normal-position lore and
 * counted with lore, up to three entries. Step 1 of the context trim gives recalled lore up first, one entry at a
 * time, lowest-ranked first.
 *
 * - `guard:` tests pin that a send which recalls nothing is the engine-off request (passes before and after).
 * - `regression reproducer:` tests fail on a send that never recalls (the tap is not wired) or never shrinks.
 *
 * Drives the REAL `sendChat` with the real lorebook scan, the real lore index and the real recall step; the provider
 * request, the memory systems, the trigger engine and the platform/IO packages are mocked as in
 * `sendChatContextTrim.svelte.test.ts`, and the tokenizer is a deterministic counting stand-in (a quarter of the
 * content length, rounded up, plus the per-chat extra). The fixtures use no random CBS, so request equality holds.
 */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { describe, test, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { COLD_TRANSFORM_HOOK_MS } from '../../tests/coldTransform.test-helpers'
import { writable, get } from 'svelte/store'
import type { Writable } from 'svelte/store'
import type { character, groupChat, Chat, Message, Database } from '../../storage/database.svelte'
import type { SendChatArg } from '../index.svelte'
import type { WorkHandle } from '../chatOrigin'
// Installs the real `globalThis.safeStructuredClone`, the same way
// `src/main.ts` does (`import "./ts/polyfill"`): the setup file's stand-in
// throws on `undefined`, which the script pass clones.
import '../../polyfill'
import { clearRunningSends } from './activeUnits.test-helpers'

//#region module mocks

const h = vi.hoisted(() => ({
    request: vi.fn(),
    onAddInfo: null as null | (() => void),
    /** The content of every chat the tokenizer stand-in counted, in call order. */
    tokenCalls: [] as string[],
    /** A chat whose content holds this text is counted as NaN by the tokenizer stand-in. */
    nanMarker: null as null | string,
    /** Answers a chat's count for a test that needs a count to change between two calls; undefined falls through. */
    countOverride: null as null | ((content: string) => number | undefined),
    /** Fields the model-info stand-in returns on top of its placeholder model. */
    modelInfo: {} as Record<string, unknown>,
    /** Runs inside every model-info lookup (the send looks the model up once before the prompt loop, and once per message that holds an inlay). */
    onModelInfo: null as null | (() => void),
    /** What the platform stand-in answers for a phone page. */
    mobile: false,
    /** The floor the lore dense stand-in answers; null (no floor) keeps every S1 row lexical. */
    loreFloor: vi.fn((_modelKey: string): number | null => null),
    /** Every document batch the hypamemory stand-in embedded. */
    embedCalls: [] as string[][],
    /** Every query the hypamemory stand-in embedded. */
    queryCalls: [] as string[],
    /** Set by the dense rows: the vector function and the in-flight wrapper the stand-in uses. */
    vec: null as null | ((text: string) => Float32Array),
    inflight: null as null | (<T>(kind: 'embed', fn: () => Promise<T>) => Promise<T>),
    /** What the Android-transport stand-in answers. */
    android: false,
}))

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

vi.mock('@tauri-apps/plugin-dialog', () => ({
    open: vi.fn(async () => null),
}))

vi.mock('@tauri-apps/api/path', () => ({
    basename: vi.fn(async (p: string) => p.split('/').pop()),
}))

vi.mock('@tauri-apps/api/webviewWindow', () => ({
    getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })),
}))

vi.mock('src/lib/UI/PopupList.svelte', () => ({
    default: class {},
}))

// Inert passthrough: real DOMPurify needs `document`, real wasmoon needs it
// absent, and sanitization is not what this suite tests.
vi.mock('dompurify', () => ({
    default: { addHook: vi.fn(), sanitize: (html: string) => html },
}))

vi.mock(import('../../storage/tauriByteTransport'), async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, isAndroidTransport: () => h.android }
})

vi.mock(import('../../platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    get isMobile() { return h.mobile },
}) as unknown as typeof import('../../platform'))

vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        CharEmotion: writable({}),
        selectedCharID: writable(-1),
        selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null),
        ReloadChatPointer: writable({}),
        ReloadGUIPointer: writable(0),
        HideIconStore: writable(false),
        moduleBackgroundEmbedding: writable(''),
    } as unknown as typeof import('../../stores.svelte')
})

vi.mock(import('../../alert'), () => ({
    alertError: vi.fn(),
    alertToast: vi.fn(),
    alertInput: vi.fn(async () => ''),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true),
    alertClear: vi.fn(),
    alertModuleSelect: vi.fn(async () => -1),
    alertStore: writable({ type: '', msg: '' }),
    alertWait: vi.fn(),
}) as unknown as typeof import('../../alert'))

vi.mock(import('../../globalApi.svelte'), () => ({
    fetchNative: vi.fn(),
    readImage: vi.fn(async () => undefined),
    aiWatermarkingLawApplies: vi.fn(() => false),
    getFileSrc: vi.fn(async () => ''),
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
    AppendableBuffer: class {},
    LocalWriter: class {},
    VirtualWriter: class {},
    downloadFile: vi.fn(),
    saveAsset: vi.fn(async () => ''),
}) as unknown as typeof import('../../globalApi.svelte'))

// Deterministic counting stand-in: a chat costs a quarter of its content
// length, rounded up, plus the per-chat extra the send passes in.
vi.mock(import('../../tokenizer'), () => ({
    ChatTokenizer: class {
        extra: number
        constructor(extra: number, _mode: string) { this.extra = extra }
        async tokenizeChat(chat: { content: string, multimodals?: unknown[] }) {
            h.tokenCalls.push(chat.content)
            const overridden = h.countOverride?.(chat.content)
            if (overridden !== undefined) {
                return overridden
            }
            if (h.nanMarker !== null && chat.content.includes(h.nanMarker)) {
                return NaN
            }
            // Each multimodal part costs a flat 50 on top of the text.
            return Math.ceil(chat.content.length / 4) + this.extra + (chat.multimodals?.length ?? 0) * 50
        }
    },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)),
    tokenizeNum: vi.fn(async () => [] as number[]),
}) as unknown as typeof import('../../tokenizer'))

vi.mock(import('../../characters'), () => ({
    createBlankChar: vi.fn(() => ({ name: '', chaId: '' })),
    getCharImage: vi.fn(),
}) as unknown as typeof import('../../characters'))

vi.mock(import('../command'), () => ({
    processMultiCommand: vi.fn(async () => {}),
}) as unknown as typeof import('../command'))

vi.mock(import('../files/inlays'), () => ({
    getInlayAsset: vi.fn(),
    getInlaySummary: vi.fn(),
    getInlayAssetBlob: vi.fn(async () => undefined),
    writeInlayImage: vi.fn(async () => 'inlay-id'),
}) as unknown as typeof import('../files/inlays'))

vi.mock(import('../memory/hypamemory'), () => ({
    localModels: {
        models: {
            MiniLM: 'Xenova/all-MiniLM-L6-v2', MiniLMGPU: 'Xenova/all-MiniLM-L6-v2', nomic: 'nomic-ai/nomic-embed-text-v1.5', nomicGPU: 'nomic-ai/nomic-embed-text-v1.5',
            bgeSmallEn: 'Xenova/bge-small-en-v1.5', bgeSmallEnGPU: 'Xenova/bge-small-en-v1.5', bgem3: 'Xenova/bge-m3', bgem3GPU: 'Xenova/bge-m3',
            multiMiniLM: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', multiMiniLMGPU: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
            bgeM3Ko: 'HyperBlaze/BGE-m3-ko', bgeM3KoGPU: 'HyperBlaze/BGE-m3-ko', multiE5Small: 'Xenova/multilingual-e5-small',
        },
        gpuModels: ['MiniLMGPU', 'nomicGPU', 'bgeSmallEnGPU', 'bgem3GPU', 'multiMiniLMGPU', 'bgeM3KoGPU'],
    },
    HypaProcesser: class {
        async addText() {}
        async similaritySearch() { return [] }
        async getEmbeds(input: string | string[], _type?: 'query' | 'document') {
            const text = Array.isArray(input) ? input.join(' ') : input
            h.queryCalls.push(text)
            return [Array.from(h.vec?.(text) ?? new Float32Array(1))]
        }
        async embedDocuments(texts: string[]) {
            h.embedCalls.push(texts)
            const run = async () => texts.map((t) => h.vec?.(t) ?? new Float32Array(1))
            return h.inflight ? h.inflight('embed', run) : run()
        }
    },
}) as unknown as typeof import('../memory/hypamemory'))

vi.mock(import('../request/request'), () => ({
    requestChatData: h.request,
}) as unknown as typeof import('../request/request'))

vi.mock(import('../stableDiff'), () => ({
    stableDiff: vi.fn(),
    generateAIImage: vi.fn(async () => null),
}) as unknown as typeof import('../stableDiff'))

vi.mock(import('../../model/modellist'), () => ({
    getModelInfo: vi.fn(() => {
        h.onModelInfo?.()
        return {
            id: 'placeholder', name: 'Placeholder Model', shortName: 'Placeholder',
            internalID: 'placeholder', format: 0, provider: 0, tokenizer: 0, flags: [],
            ...h.modelInfo,
        }
    }),
    LLMFlags: { hasImageInput: 0 },
}) as unknown as typeof import('../../model/modellist'))

// The real plugin module reads `document` at load time. The script pass reads
// `pluginV2[mode]` per call, so a test adds and removes hooks on these sets.
vi.mock(import('../../plugins/plugins.svelte'), () => ({
    pluginV2: {
        editdisplay: new Set(),
        editoutput: new Set(),
        editprocess: new Set(),
        editinput: new Set(),
        chatOutput: new Set(),
        providerOptions: new Map(),
    },
}) as unknown as typeof import('../../plugins/plugins.svelte'))

vi.mock(import('../../media'), () => ({
    compressImage: vi.fn(async (v: unknown) => v),
}) as unknown as typeof import('../../media'))

vi.mock(import('../../rpack/rpack_js'), () => ({
    decodeRPack: vi.fn(async () => new Uint8Array()),
    encodeRPack: vi.fn(async () => new Uint8Array()),
}) as unknown as typeof import('../../rpack/rpack_js'))

vi.mock(import('../../interchangeability'), () => ({
    convertCharacterToModule: vi.fn(),
    convertModuleToCharacter: vi.fn(),
}) as unknown as typeof import('../../interchangeability'))

vi.mock(import('../../characterCards'), () => ({
    exportCharacterCard: vi.fn(),
    importCharacterProcess: vi.fn(),
}) as unknown as typeof import('../../characterCards'))

// Real-shaped selection accessors over the same mocked `DBState` and
// `selectedCharID` the send reads.
vi.mock(import('../../storage/database.svelte'), async () => {
    const stores = await import('../../stores.svelte')
    const state = stores.DBState as unknown as { db: { characters?: Array<{ chatPage: number, chats?: unknown[] }> } }
    const getCurrentCharacter = () => state.db.characters?.[get(stores.selectedCharID)]
    const getCurrentChat = () => {
        const current = getCurrentCharacter()
        return current?.chats?.[current.chatPage]
    }
    return {
        appVer: '0.0.0',
        presetTemplate: {},
        changeToPreset: vi.fn(),
        setCurrentChat: vi.fn(),
        setDatabase: vi.fn(),
        getDatabase: vi.fn(() => state.db),
        getCurrentCharacter: vi.fn(getCurrentCharacter),
        getCurrentChat: vi.fn(getCurrentChat),
    } as unknown as typeof import('../../storage/database.svelte')
})

// Collaborators of `sendChat` that touch the network, memory systems, media or
// the trigger engine.
vi.mock(import('../../parser/chatML'), () => ({
    parseChatML: vi.fn(() => []),
}) as unknown as typeof import('../../parser/chatML'))

vi.mock(import('../exampleMessages'), () => ({
    exampleMessage: vi.fn(() => []),
}) as unknown as typeof import('../exampleMessages'))

vi.mock(import('../tts'), () => ({
    sayTTS: vi.fn(),
}) as unknown as typeof import('../tts'))

vi.mock(import('../memory/supaMemory'), () => ({
    supaMemory: vi.fn(),
}) as unknown as typeof import('../memory/supaMemory'))

vi.mock(import('../memory/hanuraiMemory'), () => ({
    hanuraiMemory: vi.fn(),
}) as unknown as typeof import('../memory/hanuraiMemory'))

vi.mock(import('../memory/hypav2'), () => ({
    hypaMemoryV2: vi.fn(),
}) as unknown as typeof import('../memory/hypav2'))

vi.mock(import('../memory/hypav3'), () => ({
    hypaMemoryV3: vi.fn(),
}) as unknown as typeof import('../memory/hypav3'))

vi.mock(import('../group'), () => ({
    groupOrder: vi.fn((order: unknown) => order),
}) as unknown as typeof import('../group'))

vi.mock(import('../triggers'), () => ({
    runTrigger: vi.fn(async () => undefined),
}) as unknown as typeof import('../triggers'))

vi.mock(import('../embedding/addinfo'), () => ({
    additionalInformations: vi.fn(async () => { h.onAddInfo?.(); return '' }),
}) as unknown as typeof import('../embedding/addinfo'))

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
}) as unknown as typeof import('../transformers'))

// Real: `../../util`, `../scripts`, `../scriptings` (wasmoon), `../modules`,
// `../lorebook.svelte`, `../../parser/parser.svelte`, `../../cbs`,
// `../../parser/chatVar.svelte`, `../chatOrigin`, `../index.svelte`.


vi.mock(import('../memory/chroMemory/loreRecall'), async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, createLoreRecallStep: vi.fn(actual.createLoreRecallStep) } as typeof actual
})

// A floor row per test: S1 rows keep `null` (no floor, so lexical only); the dense rows set 0.5. The factory tolerates a
// missing module, so the base still loads this file.
vi.mock('../memory/chroMemory/loreDense', async (importOriginal) => {
    try {
        const actual = await importOriginal<typeof import('../memory/chroMemory/loreDense')>()
        return { ...actual, loreDenseFloor: (modelKey: string) => h.loreFloor(modelKey), loreFloorOf: (modelKey: string, customFloor: number | null) => customFloor === null ? h.loreFloor(modelKey) : actual.loreFloorOf(modelKey, customFloor) }
    } catch {
        return {}
    }
})

//#endregion
//#region fixtures and helpers

type Owner = character | groupChat
type Selection = Writable<number>

interface PromptEntry {
    role: string
    content: string
}

let sendChat: typeof import('../index.svelte').sendChat
let beginWork: typeof import('../chatOrigin').beginWork
let resetScriptCache: typeof import('../scripts').resetScriptCache
let refreshModules: typeof import('../modules').refreshModules
let DBState: { db: Database }
let selectedCharID: Selection
let alertErrorMock: ReturnType<typeof vi.fn>
let supaMemoryMock: ReturnType<typeof vi.fn>
let hanuraiMemoryMock: ReturnType<typeof vi.fn>
let hypaV2Mock: ReturnType<typeof vi.fn>
let hypaV3Mock: ReturnType<typeof vi.fn>
let runTriggerMock: ReturnType<typeof vi.fn>
let exampleMessageMock: ReturnType<typeof vi.fn>
let getInlayAssetMock: ReturnType<typeof vi.fn>
let getInlaySummaryMock: ReturnType<typeof vi.fn>
let alertToastMock: ReturnType<typeof vi.fn>
let providerOptions: Map<string, { tokenizer?: string }>
let editprocessHooks: Set<(data: string) => Promise<string | null>>

beforeAll(async () => {
    const jsonLua = await readFile(resolve(process.cwd(), 'public/lua/json.lua'), 'utf8')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(jsonLua, { status: 200 })))

    const index = await import('../index.svelte')
    sendChat = index.sendChat
    beginWork = (await import('../chatOrigin')).beginWork
    resetScriptCache = (await import('../scripts')).resetScriptCache
    refreshModules = (await import('../modules')).refreshModules
    const stores = await import('../../stores.svelte')
    DBState = stores.DBState as unknown as { db: Database }
    selectedCharID = stores.selectedCharID as unknown as Selection
    alertErrorMock = (await import('../../alert')).alertError as unknown as ReturnType<typeof vi.fn>
    supaMemoryMock = (await import('../memory/supaMemory')).supaMemory as unknown as ReturnType<typeof vi.fn>
    hanuraiMemoryMock = (await import('../memory/hanuraiMemory')).hanuraiMemory as unknown as ReturnType<typeof vi.fn>
    hypaV2Mock = (await import('../memory/hypav2')).hypaMemoryV2 as unknown as ReturnType<typeof vi.fn>
    hypaV3Mock = (await import('../memory/hypav3')).hypaMemoryV3 as unknown as ReturnType<typeof vi.fn>
    runTriggerMock = (await import('../triggers')).runTrigger as unknown as ReturnType<typeof vi.fn>
    exampleMessageMock = (await import('../exampleMessages')).exampleMessage as unknown as ReturnType<typeof vi.fn>
    getInlayAssetMock = (await import('../files/inlays')).getInlayAsset as unknown as ReturnType<typeof vi.fn>
    getInlaySummaryMock = (await import('../files/inlays')).getInlaySummary as unknown as ReturnType<typeof vi.fn>
    alertToastMock = (await import('../../alert')).alertToast as unknown as ReturnType<typeof vi.fn>
    providerOptions = (await import('../../plugins/plugins.svelte')).pluginV2.providerOptions as unknown as Map<string, { tokenizer?: string }>
    editprocessHooks = (await import('../../plugins/plugins.svelte')).pluginV2.editprocess as unknown as Set<(data: string) => Promise<string | null>>
}, COLD_TRANSFORM_HOOK_MS)

function msg(role: 'user' | 'char', data: string, extra: Partial<Message> = {}): Message {
    return { role, data, time: 1, ...extra } as Message
}

function makeChat(id: string, message: Message[], extra: Record<string, unknown> = {}): Chat {
    return {
        id, note: '', name: '', localLore: [], fmIndex: -1, message,
        scriptstate: {}, GLGlobalVariables: {}, modules: [], ...extra,
    } as unknown as Chat
}

function lore(comment: string, content: string): Record<string, unknown> {
    return { comment, content, mode: 'normal', insertorder: 100, alwaysActive: true, key: '', secondkey: '', selective: false }
}

function regexScript(inp: string, out: string, type: 'editprocess'): Record<string, unknown> {
    return { comment: `${inp}->${out}`, in: inp, out, type, ableFlag: false }
}

function makeChar(chaId: string, name: string, chats: Chat[], extra: Record<string, unknown> = {}): character {
    return {
        chaId, name, type: 'character', chatPage: 0, firstMessage: 'Hello!', alternateGreetings: [],
        desc: `${name} desc`, personality: '', scenario: '', bias: [], utilityBot: false,
        inlayViewScreen: false, reloadKeys: 0, supaMemory: false, customscript: [], triggerscript: [],
        globalLore: [], emotionImages: [], additionalAssets: [], modules: [], chats, ...extra,
    } as unknown as character
}

function makeGroup(chaId: string, memberIds: string[], chats: Chat[], extra: Record<string, unknown> = {}): groupChat {
    return {
        chaId, name: chaId, type: 'group', chatPage: 0, image: '', characters: [...memberIds],
        characterActive: memberIds.map((_, i) => i === 0), characterTalks: memberIds.map(() => 1),
        orderByOrder: true, reloadKeys: 0, supaMemory: false, customscript: [], globalLore: [],
        firstMessage: '', alternateGreetings: [], modules: [], emotionImages: [], defaultVariables: '',
        chats, ...extra,
    } as unknown as groupChat
}

function installDb(characters: Owner[], extra: Record<string, unknown> = {}): void {
    DBState.db = {
        formatversion: 5, botPresets: [], modules: [], loadouts: [], plugins: [], pluginCustomStorage: {},
        personas: [], selectedPersona: 0, characterOrder: characters.map((c) => c.chaId), characters,
        statics: { messages: 0 }, aiModel: 'gpt-3.5-turbo', maxContext: 999999, maxResponse: 500,
        bias: [], mainPrompt: '', globalNote: '', jailbreakToggle: false, chainOfThought: false,
        personaPrompt: false, promptPreprocess: false, additionalPrompt: '', descriptionPrefix: '',
        promptTemplate: undefined, promptInfoInsideChat: false,
        formatingOrder: ['main', 'description', 'personaPrompt', 'chats', 'lastChat', 'jailbreak', 'lorebook', 'globalNote', 'authorNote'],
        autoContinueMinTokens: 0, autoContinueChat: false, igpPrompt: '', notification: false,
        removeIncompleteResponse: false, streamingDisplayOptimizationMode: 'off', ttsAutoSpeech: false,
        presetChain: '', outputImageModal: false, rememberToolUsage: false, supaModelType: 'none',
        hypav2: false, hypaV3: false, hanuraiEnable: false, inlayErrorResponse: false,
        loreBookDepth: 20, loreBookToken: 999999, templateDefaultVariables: '', globalChatVariables: {},
        enabledModules: [], ...extra,
    } as unknown as Database
    ;(globalThis as unknown as { __risuTestDb: Database }).__risuTestDb = DBState.db
}

/** One non-streamed send; resolves to what `sendChat` returned. */
async function sendOnce(owner: Owner, chat: Chat, extraArg: Partial<SendChatArg> = {}): Promise<boolean | Error> {
    const handle = beginWork(owner, chat)!
    h.request.mockResolvedValueOnce({ type: 'success', result: 'reply' })
    try {
        return await sendChat(-1, { origin: handle.origin, originHint: { owner, chat }, ...extraArg })
    } catch (error) {
        return error instanceof Error ? error : new Error(String(error))
    } finally {
        handle.end()
    }
}

interface RequestBody {
    formated?: PromptEntry[]
}

/** The body of the last provider request, as the provider layer receives it. */
function lastBody(): RequestBody | undefined {
    return h.request.mock.calls.at(-1)?.[0] as RequestBody | undefined
}

function hashOf(value: unknown): string {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16)
}

/** The request fields the prompt depends on; `currentChar`, `subject` and `chatId` are per-run objects or random ids, `mainSend` only marks the main send for the exit net, and `usageInputEstimate` only feeds the usage statistics. */
function stableBody(): unknown {
    const body = (lastBody() ?? {}) as Record<string, unknown>
    const { currentChar: _currentChar, subject: _subject, chatId: _chatId, mainSend: _mainSend, usageInputEstimate: _usageInputEstimate, ...rest } = body
    return withoutMemos(rest)
}

/** Copy of `value` without the per-run random `memo` ids the send gives its chats. */
function withoutMemos(value: unknown): unknown {
    return JSON.parse(JSON.stringify(value), (key, v) => (key === 'memo' ? undefined : v))
}

/** Hash of the stable request fields, the number of prompt entries, and their text. */
function requestFacts() {
    const body = lastBody()
    const formated = body?.formated ?? []
    return {
        bodyHash: hashOf(stableBody()),
        entries: formated.length,
        formatedHash: hashOf(withoutMemos(formated)),
    }
}

/** The text of the first message sent to the alert layer, if any. */
function alertedErrors(): string[] {
    return alertErrorMock.mock.calls.map((call) => String(call[0]))
}

interface MemoryRecord {
    currentTokens: number
    contents: string[]
}

const memoryRecords: MemoryRecord[] = []

function record(chats: Array<{ content: string }>, currentTokens: number): void {
    memoryRecords.push({ currentTokens, contents: chats.map((c) => c.content) })
}

beforeEach(() => {
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'unexpected' })
    h.onAddInfo = null
    h.tokenCalls.length = 0
    h.nanMarker = null
    h.countOverride = null
    h.modelInfo = {}
    h.onModelInfo = null
    h.android = false
    providerOptions.clear()
    editprocessHooks.clear()
    runTriggerMock.mockReset()
    runTriggerMock.mockImplementation(async () => undefined)
    exampleMessageMock.mockReset()
    exampleMessageMock.mockImplementation(() => [])
    getInlayAssetMock.mockReset()
    getInlaySummaryMock.mockReset()
    getInlaySummaryMock.mockImplementation(async () => ({ type: 'image', name: 'pic.png', ext: 'png', size: 1024 }))
    memoryRecords.length = 0
    alertErrorMock.mockClear()
    alertToastMock.mockClear()
    for (const fn of [supaMemoryMock, hanuraiMemoryMock, hypaV2Mock, hypaV3Mock]) {
        fn.mockReset()
    }
    supaMemoryMock.mockImplementation(async (chats: Array<{ content: string }>, currentTokens: number) => {
        record(chats, currentTokens)
        return { currentTokens, chats }
    })
    hypaV2Mock.mockImplementation(async (chats: Array<{ content: string }>, currentTokens: number) => {
        record(chats, currentTokens)
        return { currentTokens, chats }
    })
    hypaV3Mock.mockImplementation(async (chats: Array<{ content: string }>, currentTokens: number) => {
        record(chats, currentTokens)
        return { currentTokens, chats }
    })
    hanuraiMemoryMock.mockImplementation(async (chats: Array<{ content: string }>, arg: { currentTokens: number }) => {
        record(chats, arg.currentTokens)
        return { chats, tokens: arg.currentTokens }
    })
    clearRunningSends()
    resetScriptCache()
    // `getModules` remembers its last result by module ids alone.
    refreshModules()
})

afterEach(() => {
    selectedCharID.set(-1)
    h.onAddInfo = null
    h.nanMarker = null
    h.countOverride = null
    h.modelInfo = {}
    h.onModelInfo = null
})

/** Message numbers (the `[Mnnnn]` tag) present in the last request's prompt, in order. */
function keptNumbers(): number[] {
    const formated = lastBody()?.formated ?? []
    const out: number[] = []
    for (const entry of formated) {
        for (const match of entry.content.matchAll(/\[M(\d{4})\]/g)) {
            out.push(Number(match[1]))
        }
    }
    return out
}

const SCRIPTED_MAX_CONTEXT = 1500
const COUNT = 61

/** About 100 bytes of deterministic text, tagged with the message number. */
function body100(i: number): string {
    return `[M${String(i).padStart(4, '0')}] ` + 'lorem ipsum dolor sit amet '.repeat(4)
}

describe('lore recall on the send path', () => {
    let tokenizeMock: ReturnType<typeof vi.fn>
    let shadow: typeof import('../memory/chroMemory/shadow')
    let loreTraceStore: typeof import('../memory/chroMemory/traceStore').chroLoreTrace
    let createStepMock: ReturnType<typeof vi.fn>
    const ceil4 = async (s: string) => Math.ceil((s?.length ?? 0) / 4)

    beforeAll(async () => {
        tokenizeMock = (await import('../../tokenizer')).tokenize as unknown as ReturnType<typeof vi.fn>
        shadow = await import('../memory/chroMemory/shadow')
        loreTraceStore = (await import('../memory/chroMemory/traceStore')).chroLoreTrace
        createStepMock = (await import('../memory/chroMemory/loreRecall')).createLoreRecallStep as unknown as ReturnType<typeof vi.fn>
    })

    beforeEach(() => {
        shadow.resetChroMemoryShadowForTests()
        tokenizeMock.mockReset()
        tokenizeMock.mockImplementation(ceil4)
        loreTraceStore.set(null)
    })

    afterEach(() => {
        tokenizeMock.mockReset()
        tokenizeMock.mockImplementation(async (s: string) => (s?.length ?? 0))
    })

    const TARGET_TEXT = 'roostline sky citadel ancient wyvern roost'

    function loreEntry(comment: string, content: string, over: Record<string, unknown> = {}): Record<string, unknown> {
        return { comment, content, mode: 'normal', insertorder: 100, alwaysActive: false, key: 'unmatchedkey ' + comment, secondkey: '', selective: false, ...over }
    }

    /** Fillers share no term with the query, so the target is the only candidate the index can rank. */
    function loreSet(fillers = 5, target: string = TARGET_TEXT): Array<Record<string, unknown>> {
        return [
            loreEntry('target', target),
            ...Array.from({ length: fillers }, (_, i) => loreEntry(`filler${i}`, `filler number ${i} market weather harvest road`)),
        ]
    }

    function messagesFor(count: number, query: boolean): Message[] {
        return Array.from({ length: count }, (_, i) => msg(i % 2 === 0 ? 'user' : 'char', body100(i) + (query && i === count - 1 ? ' roostline' : '')))
    }

    const entries = () => lastBody()?.formated ?? []
    const requestHas = (text: string) => entries().some((e) => e.content.includes(text))
    const settled = () => new Promise<void>((done) => setTimeout(done, 25))

    async function sendWith(db: Record<string, unknown>, charExtra: Record<string, unknown>, messages: Message[], lores: Array<Record<string, unknown>>) {
        const A = makeChar('char-A', 'Alice', [makeChat('chat-A', messages.map((m) => ({ ...m })))], { supaMemory: true, globalLore: lores.map((l) => ({ ...l })), ...charExtra })
        installDb([A], { maxContext: 999999, ...db })
        selectedCharID.set(0)
        h.request.mockReset()
        shadow.resetChroMemoryShadowForTests()
        loreTraceStore.set(null)
        const result = await sendOnce(A, A.chats[0])
        const chat = (DBState.db.characters[0] as character).chats[0]
        return {
            ok: result === true,
            result,
            chat,
            trace: shadow.getLastChroMemoryTrace(),
            lore: get(loreTraceStore),
            facts: requestFacts(),
            body: withoutMemos(entries()),
            kept: keptNumbers(),
        }
    }

    /** One send to start the index build, a pause for its timers, then the send under test. */
    async function recallSend(db: Record<string, unknown>, charExtra: Record<string, unknown>, messages: Message[], lores: Array<Record<string, unknown>>) {
        await sendWith(db, charExtra, messages, lores)
        await settled()
        return await sendWith(db, charExtra, messages, lores)
    }

    /** The experimental switch the recall gate reads, with no memory engine. */
    const onDb = { useExperimental: true }
    /** The same switch with the ChroMemory engine on. */
    const onChro = { ...onDb, ltmEngine: true }
    /** The owner's Lore Plus switch. */
    const onChar = { lorePlus: true }

    test('T22 regression reproducer: a recalled entry is in the request, counted with lore, and traced as placed', async () => {
        const off = await sendWith({}, {}, messagesFor(COUNT, true), loreSet())
        expect(off.ok).toBe(true)
        expect(requestHas('sky citadel')).toBe(false)
        const inj = await recallSend(onChro, onChar, messagesFor(COUNT, true), loreSet())
        expect(inj.ok).toBe(true)
        expect(requestHas('sky citadel')).toBe(true)
        expect(inj.lore).not.toBeNull()
        expect(inj.lore!.outcome).toBe('placed')
        expect(inj.lore!.items).toHaveLength(1)
        expect(inj.lore!.budget.used).toBe(Math.ceil(TARGET_TEXT.length / 4))
    })

    describe('the recall gate is the owner lorePlus plus useExperimental, under any memory engine', () => {
        test('R1 regression reproducer: no memory engine recalls', async () => {
            const inj = await recallSend(onDb, onChar, messagesFor(COUNT, true), loreSet())
            expect(requestHas('sky citadel')).toBe(true)
            expect(inj.lore).not.toBeNull()
            expect(inj.lore!.outcome).toBe('placed')
        })

        test('R2 regression reproducer: a legacy engine and ChroMemory with no saved settings recall', async () => {
            const legacy = await recallSend({ ...onDb, hypaV3: true }, onChar, messagesFor(COUNT, true), loreSet())
            expect(requestHas('sky citadel')).toBe(true)
            expect(legacy.lore).not.toBeNull()
            expect(legacy.lore!.outcome).toBe('placed')
            const chro = await recallSend({ ...onChro, ltmSettings: {} }, onChar, messagesFor(COUNT, true), loreSet())
            expect(requestHas('sky citadel')).toBe(true)
            expect(chro.lore).not.toBeNull()
            expect(chro.lore!.outcome).toBe('placed')
        })

        test('R3 regression reproducer: ChroMemory shadow mode does not turn the recall into a trace', async () => {
            const settings = { searchLore: true, shadow: true }
            const before = JSON.stringify(settings)
            const inj = await recallSend({ ...onChro, ltmSettings: settings }, onChar, messagesFor(COUNT, true), loreSet())
            expect(requestHas('sky citadel')).toBe(true)
            expect(inj.lore).not.toBeNull()
            expect(inj.lore!.outcome).toBe('placed')
            // G4 compatibility guard: the gate reads and rewrites nothing in the saved settings.
            expect(JSON.stringify((DBState.db as unknown as { ltmSettings: unknown }).ltmSettings)).toBe(before)
        })

        test('R4 regression reproducer: searchLore alone, with lorePlus absent or false, recalls nothing', async () => {
            const off = await sendWith({}, {}, messagesFor(COUNT, true), loreSet())
            for (const charExtra of [{}, { lorePlus: false }]) {
                const inj = await recallSend({ ...onChro, ltmSettings: { searchLore: true } }, charExtra, messagesFor(COUNT, true), loreSet())
                expect(requestHas('sky citadel')).toBe(false)
                expect(inj.lore).toBeNull()
                expect(inj.facts).toEqual(off.facts)
            }
        })

        test('G1 guard: lorePlus with useExperimental absent or false recalls nothing, with or without ChroMemory', async () => {
            const off = await sendWith({}, {}, messagesFor(COUNT, true), loreSet())
            for (const db of [{}, { useExperimental: false }, { ltmEngine: true }, { ltmEngine: true, useExperimental: false }]) {
                const inj = await recallSend(db, onChar, messagesFor(COUNT, true), loreSet())
                expect(requestHas('sky citadel')).toBe(false)
                expect(inj.lore).toBeNull()
                expect(inj.facts).toEqual(off.facts)
            }
        })

        test('G2 regression reproducer: the per-chat memory switch off still recalls', async () => {
            const inj = await recallSend(onChro, { ...onChar, supaMemory: false }, messagesFor(COUNT, true), loreSet())
            expect(requestHas('sky citadel')).toBe(true)
            expect(inj.lore).not.toBeNull()
            expect(inj.lore!.outcome).toBe('placed')
        })
    })

    describe('picks and group owners', () => {
        // Four targets each carry their own rare query token, so each stays under the admission threshold in a small book.
        const TOKENS = ['aardwolf', 'bramblet', 'cindrel', 'dovetail']
        const loreSetMany = (): Array<Record<string, unknown>> => [
            ...TOKENS.map((t, i) => loreEntry(`target${i}`, `${t} marker text number ${i}`)),
            ...Array.from({ length: 5 }, (_, i) => loreEntry(`filler${i}`, `filler number ${i} market weather harvest road`)),
        ]
        const manyMessages = (): Message[] => Array.from({ length: COUNT }, (_, i) => msg(i % 2 === 0 ? 'user' : 'char', body100(i) + (i === COUNT - 1 ? ' ' + TOKENS.join(' ') : '')))

        test('R7 regression reproducer: four matching entries place at most three, all in the request', async () => {
            const inj = await recallSend(onDb, onChar, manyMessages(), loreSetMany())
            // The entry text, not the query token, which the newest message also carries.
            const placed = TOKENS.filter((_, i) => requestHas(`marker text number ${i}`))
            expect(placed).toHaveLength(3)
            expect(inj.lore).not.toBeNull()
            expect(inj.lore).not.toBeNull()
            expect(inj.lore!.items).toHaveLength(3)
        })

        // Six matching entries, each with its own rare query token.
        const SIX = [...TOKENS, 'emberwick', 'fenwater']
        const loreSetSix = (): Array<Record<string, unknown>> => [
            ...SIX.map((t, i) => loreEntry(`target${i}`, `${t} marker text number ${i}`)),
            ...Array.from({ length: 5 }, (_, i) => loreEntry(`filler${i}`, `filler number ${i} market weather harvest road`)),
        ]
        const sixMessages = (): Message[] => Array.from({ length: COUNT }, (_, i) => msg(i % 2 === 0 ? 'user' : 'char', body100(i) + (i === COUNT - 1 ? ' ' + SIX.join(' ') : '')))
        const placedOfSix = () => SIX.filter((_, i) => requestHas(`marker text number ${i}`)).length

        test('T1 regression reproducer: the owner loreMaxPicks caps the recalled entries (1 places one, 5 places five of six)', async () => {
            const one = await recallSend(onDb, { ...onChar, loreMaxPicks: 1 }, sixMessages(), loreSetSix())
            expect(placedOfSix()).toBe(1)
            expect(one.lore!.items).toHaveLength(1)
            const five = await recallSend(onDb, { ...onChar, loreMaxPicks: 5 }, sixMessages(), loreSetSix())
            expect(placedOfSix()).toBe(5)
            expect(five.lore!.items).toHaveLength(5)
        })

        test('T5 guard (passes before and after): an absent or unusable loreMaxPicks keeps three picks', async () => {
            for (const extra of [{}, { loreMaxPicks: null }, { loreMaxPicks: 'x' }]) {
                const r = await recallSend(onDb, { ...onChar, ...extra }, sixMessages(), loreSetSix())
                expect(placedOfSix()).toBe(3)
                expect(r.lore!.items).toHaveLength(3)
            }
        })

        async function groupSend(group: Record<string, unknown>, memberExtra: Record<string, unknown>, lores: Array<Record<string, unknown>> = loreSet(), messages: Message[] = messagesFor(COUNT, true)) {
            const loreCopies = lores.map((l) => ({ ...l }))
            const member = makeChar('m1', 'Member', [makeChat('chat-M', [])], { supaMemory: true, ...memberExtra })
            const chat = makeChat('chat-G', messages.map((m) => ({ ...m })))
            const grp = makeGroup('group-1', ['m1'], [chat], { supaMemory: true, globalLore: loreCopies, ...group })
            installDb([grp, member], { maxContext: 999999, ...onDb })
            selectedCharID.set(0)
            h.request.mockReset()
            shadow.resetChroMemoryShadowForTests()
            loreTraceStore.set(null)
            expect(await sendOnce(grp, grp.chats[0])).toBe(true)
        }

        test('R5 regression reproducer: the group lorePlus drives the recall, not the speaking member', async () => {
            await groupSend({ lorePlus: true }, {})
            await settled()
            await groupSend({ lorePlus: true }, {})
            expect(requestHas('sky citadel')).toBe(true)
            expect(get(loreTraceStore)).not.toBeNull()
            expect(get(loreTraceStore)!.outcome).toBe('placed')
        })

        test('T2 regression reproducer: a group chat reads the group loreMaxPicks, not the speaking member', async () => {
            await groupSend({ lorePlus: true, loreMaxPicks: 1 }, { loreMaxPicks: 5 }, loreSetSix(), sixMessages())
            await settled()
            await groupSend({ lorePlus: true, loreMaxPicks: 1 }, { loreMaxPicks: 5 }, loreSetSix(), sixMessages())
            expect(placedOfSix()).toBe(1)
            expect(get(loreTraceStore)!.items).toHaveLength(1)
        })

        test('G5 guard: a member lorePlus with the group switch off recalls nothing', async () => {
            await groupSend({}, { lorePlus: true })
            await settled()
            await groupSend({}, { lorePlus: true })
            expect(requestHas('sky citadel')).toBe(false)
            expect(get(loreTraceStore)).toBeNull()
        })
    })

    describe('T21 I1: recalling nothing sends the engine-off request', () => {
        test('guard: no candidate matches the query', async () => {
            const off = await sendWith({}, {}, messagesFor(COUNT, false), loreSet())
            const inj = await recallSend(onChro, onChar, messagesFor(COUNT, false), loreSet())
            expect(inj.lore).not.toBeNull()
            expect(inj.lore!.outcome).toBe('no-candidates')
            expect(inj.facts).toEqual(off.facts)
        })

        test('guard: the index is still building on the first send', async () => {
            const lores = loreSet(7)
            const off = await sendWith({}, {}, messagesFor(COUNT, true), lores)
            const first = await sendWith(onChro, onChar, messagesFor(COUNT, true), lores)
            expect(first.lore).not.toBeNull()
            expect(first.lore!.outcome).toBe('index-building')
            expect(first.facts).toEqual(off.facts)
            await settled()
        })

        test('row NLC guard: a template with no lorebook card places a recalled entry that is never sent, and the request is the engine-off one', async () => {
            const cards = [
                { type: 'plain', type2: 'main', text: 'TEMPLATE-MAIN', role: 'system' },
                { type: 'chat', rangeStart: 0, rangeEnd: 'end' },
            ]
            const template = { promptTemplate: cards, promptSettings: {} }
            const off = await sendWith({ ...template }, {}, messagesFor(COUNT, true), loreSet())
            const inj = await recallSend({ ...template, ...onChro }, onChar, messagesFor(COUNT, true), loreSet())
            expect(inj.lore).not.toBeNull()
            expect(inj.lore!.outcome).toBe('placed')
            expect(requestHas('sky citadel')).toBe(false)
            expect(inj.facts).toEqual(off.facts)
        })
    })

    describe('T26 gating', () => {
        test('T26b guard: a step that throws while it is built leaves the engine-off request', async () => {
            const off = await sendWith({}, {}, messagesFor(COUNT, true), loreSet())
            await sendWith(onChro, onChar, messagesFor(COUNT, true), loreSet())
            await settled()
            createStepMock.mockImplementationOnce(() => { throw new Error('construction failed') })
            const inj = await sendWith(onChro, onChar, messagesFor(COUNT, true), loreSet())
            expect(inj.ok).toBe(true)
            expect(inj.lore).toBeNull()
            expect(inj.facts).toEqual(off.facts)
        })
    })

    test('T25 guard: a turn whose lore budget cut an entry recalls nothing', async () => {
        const lores = [...loreSet(), loreEntry('always', 'y'.repeat(60), { alwaysActive: true, key: '' })]
        const off = await sendWith({ loreBookToken: 10 }, {}, messagesFor(COUNT, true), lores)
        const inj = await recallSend({ ...onChro, loreBookToken: 10 }, onChar,messagesFor(COUNT, true), lores)
        expect(inj.lore).not.toBeNull()
        expect(inj.lore!.outcome).toBe('budget-cut')
        expect(requestHas('sky citadel')).toBe(false)
        expect(inj.facts).toEqual(off.facts)
    })

    // Step 1 of the context trim takes recalled lore back one entry at a time, lowest-ranked first.
    describe('step 1 of the trim', () => {
        // Many tokens, so BM25 length normalization ranks it below the short target.
        // Wide enough that the two entries sharing the rare term stay under the shipped admission threshold.
        const WIDE_BOOK = 150
        const HUGE = 'roostline ' + 'wwwwwwww '.repeat(445)
        const trimmedOf = (r: { lore: { trimmed: { removed: number } | null } | null }) => r.lore!.trimmed

        /** The smallest context at which the engine-off send keeps every message. */
        async function smallestContext(messages: Message[], lores: Array<Record<string, unknown>>): Promise<number> {
            let lo = 40
            let hi = 3000
            while (lo < hi) {
                const mid = (lo + hi) >> 1
                const r = await sendWith({ maxContext: mid, maxResponse: 10 }, {}, messages, lores)
                if (r.ok && r.kept.length === messages.length) hi = mid
                else lo = mid + 1
            }
            return lo
        }

        test('T23 regression reproducer: lore that cannot fit is removed, the send succeeds, and the request is the engine-off one', async () => {
            const lores = loreSet(5, HUGE)
            const db = { maxContext: 400, maxResponse: 10 }
            const off = await sendWith(db, {}, messagesFor(6, true), lores)
            const inj = await recallSend({ ...db, ...onChro }, onChar, messagesFor(6, true), lores)
            expect(inj.ok).toBe(true)
            expect(inj.lore).not.toBeNull()
            expect(inj.lore!.outcome).toBe('placed')
            expect(trimmedOf(inj)).toEqual({ removed: 1 })
            expect(requestHas('wwwwwwww')).toBe(false)
            expect(inj.facts).toEqual(off.facts)
        })

        test('T23 regression reproducer: only the lowest-ranked entry is removed when the rest fits', async () => {
            const lores = [loreEntry('target', TARGET_TEXT), loreEntry('huge', HUGE), ...loreSet(WIDE_BOOK).slice(1)]
            const db = { maxContext: 400, maxResponse: 10 }
            const inj = await recallSend({ ...db, ...onChro }, onChar, messagesFor(6, true), lores)
            expect(inj.ok).toBe(true)
            expect(inj.lore).not.toBeNull()
            expect(inj.lore!.items).toHaveLength(2)
            expect(trimmedOf(inj)).toEqual({ removed: 1 })
            expect(requestHas('sky citadel')).toBe(true)
            expect(requestHas('wwwwwwww')).toBe(false)
        })

        test('T23 variant: a varying counter shrinks the same way', async () => {
            providerOptions.set('plug', { tokenizer: 'custom' })
            const varying = { aiModel: 'custom', currentPluginProvider: 'plug', maxContext: 400, maxResponse: 10 }
            const inj = await recallSend({ ...varying, ...onChro }, onChar, messagesFor(6, true), loreSet(5, HUGE))
            expect(inj.ok).toBe(true)
            expect(inj.lore).not.toBeNull()
            expect(trimmedOf(inj)).toEqual({ removed: 1 })
            expect(requestHas('wwwwwwww')).toBe(false)
        })

        test('T24 new rule: with recalled lore the trim keeps the history floor, or the lore goes', async () => {
            const messages = messagesFor(6, true)
            const lores = loreSet(5, 'roostline ' + 'q'.repeat(590))
            const fitting = await smallestContext(messages, lores)
            const inj = await recallSend({ ...onChro, maxContext: fitting + 3, maxResponse: 10 }, onChar, messages, lores)
            expect(inj.ok).toBe(true)
            expect(inj.lore).not.toBeNull()
            expect(inj.lore!.outcome).toBe('placed')
            expect(inj.kept.length).toBeGreaterThanOrEqual(4)
            expect(requestHas('qqqqqqqq')).toBe(false)
            expect(trimmedOf(inj)).toEqual({ removed: 1 })
        })

        const template = {
            promptTemplate: [
                { type: 'plain', type2: 'main', text: 'TEMPLATE-MAIN', role: 'system' },
                { type: 'memory', innerFormat: '', role2: 'user' },
                { type: 'chat', rangeStart: 0, rangeEnd: 'end' },
            ],
            promptSettings: {},
        }

        test('T23 row NLC regression reproducer: a recalled chat no card counts is removed at a floor break without disturbing make-room', async () => {
            const db = { ltmEngine: true, ...template, maxContext: 150, maxResponse: 10 }
            const lores = loreSet()
            const without = await recallSend({ ...db, useExperimental: true }, {}, messagesFor(14, true), lores)
            const withLore = await recallSend({ ...db, useExperimental: true }, onChar, messagesFor(14, true), lores)
            expect(without.ok).toBe(true)
            expect(withLore.ok).toBe(true)
            // The engine-off trim keeps fewer than the floor, so the floored trim fails and the lore goes.
            expect(without.kept.length).toBeLessThan(4)
            expect(withLore.lore).not.toBeNull()
            expect(withLore.lore!.outcome).toBe('placed')
            expect(trimmedOf(withLore)).toEqual({ removed: 1 })
            expect(without.trace!.outcome).toBe('injected')
            expect(withLore.trace!.outcome).toBe('injected')
            expect(Number.isFinite(withLore.trace!.makeRoom!.room)).toBe(true)
            expect(withLore.trace!.makeRoom).toEqual(without.trace!.makeRoom)
            expect(withLore.facts).toEqual(without.facts)
        })

        test('T30 regression reproducer: make-room sees the fixed part without the removed lore (no random CBS in the fixture)', async () => {
            const lores = [loreEntry('target', TARGET_TEXT), loreEntry('huge', HUGE), ...loreSet(WIDE_BOOK).slice(1)]
            const base = { ...onChro, maxContext: 300, maxResponse: 10 }
            const a = await recallSend(base, onChar, messagesFor(14, true), lores)
            const capOfFirst = Math.ceil(TARGET_TEXT.length / 4)
            const b = await recallSend({ ...base, ltmSettings: { loreRecallCap: capOfFirst } }, onChar, messagesFor(14, true), lores)
            expect(a.lore).not.toBeNull()
            expect(a.lore!.items).toHaveLength(2)
            expect(b.lore).not.toBeNull()
            expect(b.lore!.items).toHaveLength(1)
            expect(trimmedOf(a)).toEqual({ removed: 1 })
            expect(a.trace!.outcome).toBe('injected')
            expect(b.trace!.outcome).toBe('injected')
            expect(a.trace!.makeRoom).toEqual(b.trace!.makeRoom)
            expect(a.facts).toEqual(b.facts)
        })

        test('T23 row template with a lorebook card regression reproducer: lore that cannot fit is removed and the request is the engine-off one', async () => {
            const lorebookTemplate = {
                promptTemplate: [
                    { type: 'plain', type2: 'main', text: 'TEMPLATE-MAIN', role: 'system' },
                    { type: 'lorebook' },
                    { type: 'chat', rangeStart: 0, rangeEnd: 'end' },
                ],
                promptSettings: {},
            }
            const db = { ...lorebookTemplate, maxContext: 400, maxResponse: 10 }
            const off = await sendWith(db, {}, messagesFor(6, true), loreSet(5, HUGE))
            expect(off.ok).toBe(true)
            const inj = await recallSend({ ...db, ...onChro }, onChar, messagesFor(6, true), loreSet(5, HUGE))
            expect(inj.ok).toBe(true)
            expect(inj.lore).not.toBeNull()
            expect(inj.lore!.outcome).toBe('placed')
            expect(trimmedOf(inj)).toEqual({ removed: 1 })
            expect(requestHas('wwwwwwww')).toBe(false)
            expect(inj.facts).toEqual(off.facts)
        })

        test('T23 used: a placed recall is in the reply lore-use list and a recall step 1 removed is not', async () => {
            const latest = (await import('../loreUse')).latestLoreUse
            const placed = await recallSend(onChro, onChar, messagesFor(COUNT, true), loreSet())
            expect(placed.lore).not.toBeNull()
            expect(placed.lore!.outcome).toBe('placed')
            expect(get(latest)!.entries.map((e) => e.name)).toContain('target')
            const removed = await recallSend({ maxContext: 400, maxResponse: 10, ...onChro }, onChar, messagesFor(6, true), loreSet(5, HUGE))
            expect(removed.ok).toBe(true)
            expect(trimmedOf(removed)).toEqual({ removed: 1 })
            expect((get(latest)?.entries ?? []).map((e) => e.name)).not.toContain('target')
        })
    })

    describe('a send that runs no recall', () => {
        test('G3 regression reproducer: the lore trace of an earlier send is cleared when lorePlus is turned off', async () => {
            const first = await recallSend(onChro, onChar, messagesFor(COUNT, true), loreSet())
            expect(first.lore).not.toBeNull()
            expect(first.lore!.outcome).toBe('placed')
            const A = makeChar('char-A', 'Alice', [makeChat('chat-A', messagesFor(COUNT, true))], { supaMemory: true, globalLore: loreSet(), lorePlus: false })
            installDb([A], { maxContext: 999999, ...onChro })
            selectedCharID.set(0)
            h.request.mockReset()
            shadow.resetChroMemoryShadowForTests()
            expect(await sendOnce(A, A.chats[0])).toBe(true)
            expect(requestHas('sky citadel')).toBe(false)
            expect(get(loreTraceStore)).toBeNull()
        })
    })

    describe('S2 dense recall on the send path (guard unless named a reproducer)', () => {
        let dense: typeof import('../memory/chroMemory/dense')
        let injectStore: typeof import('../../storage/store/appStore').injectAppStore
        let pageMode: typeof import('../../storage/pageStorageMode')
        let memStore: ReturnType<typeof import('../files/tests/memoryByteStore').createMemoryByteStore>
        let fixtures: typeof import('../memory/chroMemory/tests/denseFixtures')

        // The dense-only pair: the entry shares no token with the query, the concept vectors put them together.
        const DENSE_TARGET = 'hound kennel canine pack'
        const DENSE_QUERY = 'puppy'
        const denseLores = () => [loreEntry('hound', DENSE_TARGET), ...Array.from({ length: 5 }, (_, i) => loreEntry(`filler${i}`, `filler number ${i} market weather harvest road`))]
        const denseMessages = () => Array.from({ length: COUNT }, (_, i) => msg(i % 2 === 0 ? 'user' : 'char', body100(i) + (i === COUNT - 1 ? ` ${DENSE_QUERY}` : '')))
        const denseDb = { ...onDb, hypaModel: 'MiniLM' }

        beforeAll(async () => {
            dense = await import('../memory/chroMemory/dense')
            injectStore = (await import('../../storage/store/appStore')).injectAppStore
            pageMode = await import('../../storage/pageStorageMode')
            fixtures = await import('../memory/chroMemory/tests/denseFixtures')
        })

        async function resetSingletons(): Promise<void> {
            // The lore vector singletons live in the send module; a reset exported from anywhere else would be a silent no-op.
            const mod = await import('../index.svelte') as { resetLoreVectorsForTests?: () => void }
            mod.resetLoreVectorsForTests?.()
        }

        beforeEach(async () => {
            const { createMemoryByteStore } = await import('../files/tests/memoryByteStore')
            memStore = createMemoryByteStore()
            injectStore(memStore, 'tauri')
            pageMode.setPageStorageMode({ kind: 'store2' } as Parameters<typeof pageMode.setPageStorageMode>[0])
            dense.resetDensePauseForTests()
            await resetSingletons()
            h.mobile = false
            h.loreFloor.mockImplementation(() => 0.5)
            h.vec = fixtures.conceptVector
            h.embedCalls.length = 0
            h.queryCalls.length = 0
            h.inflight = null
        })

        afterEach(async () => {
            vi.useRealTimers()
            await resetSingletons()
            injectStore(null)
            pageMode.resetPageStorageModeForTests()
            h.mobile = false
            h.loreFloor.mockImplementation(() => null)
            h.vec = null
            h.inflight = null
        })

        test('R3 dense recall: a dense-only entry is placed on a later send once the idle fill has stored its vector', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
            await sendWith(denseDb, onChar, denseMessages(), denseLores())
            await vi.advanceTimersByTimeAsync(dense.DENSE_IDLE_MS + 1000)
            vi.useRealTimers()
            await settled()
            const second = await sendWith(denseDb, onChar, denseMessages(), denseLores())
            expect(second.ok).toBe(true)
            expect(requestHas(DENSE_TARGET)).toBe(true)
            expect(second.lore).not.toBeNull()
            expect(second.lore!.outcome).toBe('placed')
        })

        const loreKeys = (): string[] => [...memStore.files.keys()].filter((k) => k.startsWith('derived/lore-vectors/'))
        const openaiKey = { connections: [{ id: 'conn-oai', name: 'Memory (OpenAI)', provider: 'memory_openai', key: 'SYN-oai' }] }

        test('T20a regression reproducer: a keyed hosted model embeds the entries at idle and the query on a later send', async () => {
            const hosted = { ...onDb, hypaModel: 'openai3small', ...openaiKey }
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
            await sendWith(hosted, onChar, denseMessages(), denseLores())
            await vi.advanceTimersByTimeAsync(dense.DENSE_IDLE_MS + 1000)
            vi.useRealTimers()
            await settled()
            expect(h.embedCalls.length).toBeGreaterThan(0)
            expect(loreKeys().length).toBeGreaterThan(0)
            const second = await sendWith(hosted, onChar, denseMessages(), denseLores())
            expect(second.ok).toBe(true)
            expect(h.queryCalls.length).toBeGreaterThan(0)
            expect(requestHas(DENSE_TARGET)).toBe(true)
        })

        test('T20b guard: the custom model embeds nothing, reads no query and writes no lore key, whatever the key', async () => {
            const custom = { ...onDb, hypaModel: 'custom', hypaCustomSettings: { url: 'http://example.invalid/v1', model: 'm', key: 'SYN-custom' }, ...openaiKey }
            h.loreFloor.mockImplementation((modelKey: string) => (modelKey.startsWith('custom') ? null : 0.5))
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
            await sendWith(custom, onChar, denseMessages(), denseLores())
            await vi.advanceTimersByTimeAsync(dense.DENSE_IDLE_MS + 1000)
            vi.useRealTimers()
            await settled()
            const r = await sendWith(custom, onChar, denseMessages(), denseLores())
            expect(r.ok).toBe(true)
            expect(h.embedCalls).toHaveLength(0)
            expect(h.queryCalls).toHaveLength(0)
            expect(loreKeys()).toEqual([])
            expect(requestHas(DENSE_TARGET)).toBe(false)
        })

        test('T20c guard (on the base only the trace reason differs): a hosted model with no key embeds nothing, reads no query and writes no lore key', async () => {
            const keyless = { ...onDb, hypaModel: 'openai3small', connections: [] }
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
            await sendWith(keyless, onChar, denseMessages(), denseLores())
            await vi.advanceTimersByTimeAsync(dense.DENSE_IDLE_MS + 1000)
            vi.useRealTimers()
            await settled()
            const r = await sendWith(keyless, onChar, denseMessages(), denseLores())
            expect(r.ok).toBe(true)
            expect(h.embedCalls).toHaveLength(0)
            expect(h.queryCalls).toHaveLength(0)
            expect(loreKeys()).toEqual([])
            expect(r.lore!.dense).toMatchObject({ state: 'off', reason: 'no-key' })
            expect(requestHas(DENSE_TARGET)).toBe(false)
        })

        test.each([[0.5, true], [undefined, false], [1, false]])('a custom embedding server with threshold %s places by meaning: %s', async (floor, placed) => {
            const custom = { ...onDb, hypaModel: 'custom', hypaCustomSettings: { url: 'http://example.invalid/v1', model: 'm', key: '' }, connections: [], ltmSettings: floor === undefined ? {} : { customLoreFloor: floor } }
            h.loreFloor.mockImplementation(() => null)
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
            await sendWith(custom, onChar, denseMessages(), denseLores())
            await vi.advanceTimersByTimeAsync(dense.DENSE_IDLE_MS + 1000)
            vi.useRealTimers()
            await settled()
            const r = await sendWith(custom, onChar, denseMessages(), denseLores())
            expect(r.ok).toBe(true)
            expect(h.embedCalls.length > 0).toBe(floor !== undefined)
            expect(h.queryCalls.length > 0).toBe(floor !== undefined)
            expect(requestHas(DENSE_TARGET)).toBe(placed)
        })

        test('T22b regression reproducer: turning Lore Plus off before the idle fill runs embeds nothing', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
            await sendWith(denseDb, onChar, denseMessages(), denseLores())
            ;(DBState.db.characters[0] as character).lorePlus = false
            await vi.advanceTimersByTimeAsync(dense.DENSE_IDLE_MS + 1000)
            vi.useRealTimers()
            await settled()
            expect(h.embedCalls).toHaveLength(0)
            expect(loreKeys()).toEqual([])
        })

        test('T22b regression reproducer: turning the experimental switch off before the idle fill runs embeds nothing', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
            await sendWith(denseDb, onChar, denseMessages(), denseLores())
            DBState.db.useExperimental = false
            await vi.advanceTimersByTimeAsync(dense.DENSE_IDLE_MS + 1000)
            vi.useRealTimers()
            await settled()
            expect(h.embedCalls).toHaveLength(0)
            expect(loreKeys()).toEqual([])
        })

        test('G4 phone: the dense leg is off and embeds nothing', async () => {
            h.mobile = true
            const phone = await recallSend(denseDb, onChar, denseMessages(), denseLores())
            expect(phone.ok).toBe(true)
            expect(h.embedCalls).toHaveLength(0)
            expect(h.queryCalls).toHaveLength(0)
            expect(requestHas(DENSE_TARGET)).toBe(false)
        })

        test('G21 Lore Plus off: no lore vector key is listed, read, written or deleted', async () => {
            await sendWith(denseDb, {}, denseMessages(), denseLores())
            await settled()
            await sendWith(denseDb, {}, denseMessages(), denseLores())
            expect(h.embedCalls).toHaveLength(0)
            expect([...memStore.files.keys()].filter((k) => k.startsWith('derived/lore-vectors/'))).toEqual([])
        })

        test('G35 order: a hung list does not stop a fresh fill after the singletons reset', async () => {
            const realList = memStore.list.bind(memStore)
            let hung = true
            memStore.list = ((...args: Parameters<typeof memStore.list>) => hung ? new Promise<never>(() => {}) : realList(...args)) as typeof memStore.list
            await sendWith(denseDb, onChar, denseMessages(), denseLores())
            await settled()
            hung = false
            await resetSingletons()
            dense.resetDensePauseForTests()
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
            await sendWith(denseDb, onChar, denseMessages(), denseLores())
            await vi.advanceTimersByTimeAsync(dense.DENSE_IDLE_MS + 1000)
            vi.useRealTimers()
            await settled()
            expect(h.embedCalls.length).toBeGreaterThan(0)
        })

        test('S22 parity: a model with no floor row reports dense off and touches no store key', async () => {
            h.loreFloor.mockImplementation(() => null)
            const r = await recallSend(denseDb, onChar, denseMessages(), denseLores())
            expect(r.ok).toBe(true)
            expect(h.embedCalls).toHaveLength(0)
            expect(memStore.files.size).toBe(0)
            expect(r.lore).not.toBeNull()
            expect(r.lore!.dense).toMatchObject({ state: 'off', reason: 'no-floor' })
        })
    })})
