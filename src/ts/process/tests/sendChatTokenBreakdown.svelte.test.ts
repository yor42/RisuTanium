// @vitest-environment node

/**
 * The input token breakdown by prompt source (generationInfo.tokenBreakdown).
 *
 * - sendChat records which prompt block each sent message came from in side tables only, splits the per-message
 *   token counts after the last context check, and stores the result on the reply. Zero entries are omitted, the
 *   entries sum to inputTokens, and a preview send stores nothing and tokenizes nothing for it.
 * - guard: tests pass before and after the change and pin what must stay as it was: the messages handed to the
 *   provider carry no attribution.
 *
 * Drives the REAL sendChat with the real scripts, lorebook, parser and Lua editRequest; the provider request, the
 * memory systems and the trigger engine are mocked, and the tokenizer is a counting stand-in (one token per
 * character), so nothing here says anything about real encoding cost.
 */
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { describe, test, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { writable, get } from 'svelte/store'
import type { Writable } from 'svelte/store'
import type { character, Chat, Message, Database } from '../../storage/database.svelte'
import type { SendChatArg } from '../index.svelte'
// Installs the real `globalThis.safeStructuredClone`, the same way
// `src/main.ts` does (`import "./ts/polyfill"`): the setup file's stand-in
// throws on `undefined`, which the script pass clones.
import '../../polyfill'
import { clearRunningSends } from './activeUnits.test-helpers'

//#region module mocks

const h = vi.hoisted(() => ({
    request: vi.fn(),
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

// Deterministic counting stand-in: a chat costs one token per character of its content, so every expected count is a length.

vi.mock(import('../../tokenizer'), () => ({
    ChatTokenizer: class {
        extra: number
        constructor(extra: number, _mode: string) { this.extra = extra }
        async tokenizeChat(chat: { content: string, multimodals?: unknown[] }) {
            return chat.content.length + (chat.multimodals?.length ?? 0) * 50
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
    getInlayAssetBlob: vi.fn(async () => undefined),
    writeInlayImage: vi.fn(async () => 'inlay-id'),
}) as unknown as typeof import('../files/inlays'))

vi.mock(import('../memory/hypamemory'), () => ({
    HypaProcesser: class {
        async addText() {}
        async similaritySearch() { return [] }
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
    getModelInfo: vi.fn(() => ({
        id: 'placeholder', name: 'Placeholder Model', shortName: 'Placeholder',
        internalID: 'placeholder', format: 0, provider: 0, tokenizer: 0, flags: [],
    })),
    LLMFlags: { hasImageInput: 0 },
}) as unknown as typeof import('../../model/modellist'))

// The real plugin module reads `document` at load time.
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
    additionalInformations: vi.fn(async () => ''),
}) as unknown as typeof import('../embedding/addinfo'))

vi.mock(import('../models/modelString'), () => ({
    getGenerationModelString: vi.fn(() => undefined),
}) as unknown as typeof import('../models/modelString'))

vi.mock(import('../inlayScreen'), () => ({
    runInlayScreen: vi.fn((_char: unknown, text: string) => ({ text, promise: undefined })),
}) as unknown as typeof import('../inlayScreen'))

vi.mock(import('../prereroll'), () => ({
    addRerolls: vi.fn(),
}) as unknown as typeof import('../prereroll'))

vi.mock(import('../transformers'), () => ({
    runImageEmbedding: vi.fn(),
}) as unknown as typeof import('../transformers'))

// Real: `../../util`, `../scripts`, `../scriptings` (wasmoon), `../modules`,
// `../lorebook.svelte`, `../../parser/parser.svelte`, `../../cbs`,
// `../../parser/chatVar.svelte`, `../chatOrigin`, `../index.svelte`.

//#endregion
//#region fixtures and helpers

type Selection = Writable<number>

let sendChat: typeof import('../index.svelte').sendChat
let beginWork: typeof import('../chatOrigin').beginWork
let resetScriptCache: typeof import('../scripts').resetScriptCache
let refreshModules: typeof import('../modules').refreshModules
let DBState: { db: Database }
let selectedCharID: Selection
let runTriggerMock: ReturnType<typeof vi.fn>
let supaMemoryMock: ReturnType<typeof vi.fn>
let tokenizeMock: ReturnType<typeof vi.fn>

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
    runTriggerMock = (await import('../triggers')).runTrigger as unknown as ReturnType<typeof vi.fn>
    supaMemoryMock = (await import('../memory/supaMemory')).supaMemory as unknown as ReturnType<typeof vi.fn>
    tokenizeMock = (await import('../../tokenizer')).tokenize as unknown as ReturnType<typeof vi.fn>
})

beforeEach(() => {
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'unexpected' })
    runTriggerMock.mockReset()
    runTriggerMock.mockImplementation(async () => undefined)
    supaMemoryMock.mockReset()
    tokenizeMock.mockClear()
    clearRunningSends()
    resetScriptCache()
    // `getModules` remembers its last result by module ids alone.
    refreshModules()
})

afterEach(() => {
    selectedCharID.set(-1)
})

const defaultOrder = ['main', 'description', 'personaPrompt', 'chats', 'lastChat', 'jailbreak', 'lorebook', 'globalNote', 'authorNote']

function installDb(characters: character[], extra: Record<string, unknown> = {}): void {
    DBState.db = {
        formatversion: 5, botPresets: [], modules: [], loadouts: [], plugins: [], pluginCustomStorage: {},
        personas: [], selectedPersona: 0, characterOrder: characters.map((c) => c.chaId), characters,
        statics: { messages: 0 }, aiModel: 'custom', maxContext: 999999, maxResponse: 500,
        bias: [], mainPrompt: '', globalNote: '', jailbreakToggle: false, chainOfThought: false,
        personaPrompt: false, promptPreprocess: false, additionalPrompt: '', descriptionPrefix: '',
        promptTemplate: undefined, promptInfoInsideChat: false,
        formatingOrder: defaultOrder,
        autoContinueMinTokens: 0, autoContinueChat: false, igpPrompt: '', notification: false,
        removeIncompleteResponse: false, streamingDisplayOptimizationMode: 'off', ttsAutoSpeech: false,
        presetChain: '', outputImageModal: false, rememberToolUsage: false, supaModelType: 'none',
        hypav2: false, hypaV3: false, hanuraiEnable: false, inlayErrorResponse: false,
        loreBookDepth: 20, loreBookToken: 999999, templateDefaultVariables: '', globalChatVariables: {},
        enabledModules: [], ...extra,
    } as unknown as Database
}

function msg(role: 'user' | 'char', data: string): Message {
    return { role, data, time: 1 } as Message
}

function makeChat(message: Message[], extra: Record<string, unknown> = {}): Chat {
    return {
        id: 'chat-A', note: '', name: '', localLore: [], fmIndex: -1, message,
        scriptstate: {}, GLGlobalVariables: {}, modules: [], ...extra,
    } as unknown as Chat
}

function makeChar(chat: Chat, extra: Record<string, unknown> = {}): character {
    return {
        chaId: 'char-A', name: 'Alice', type: 'character', chatPage: 0, firstMessage: 'Hello!', alternateGreetings: [],
        desc: 'Alice desc', personality: '', scenario: '', bias: [], utilityBot: false,
        inlayViewScreen: false, reloadKeys: 0, supaMemory: false, customscript: [], triggerscript: [],
        globalLore: [], emotionImages: [], additionalAssets: [], modules: [], chats: [chat], ...extra,
    } as unknown as character
}

/** An always-active lore entry as the lorebook editor writes it: decorators first, then the text. */
function loreEntry(content: string): Record<string, unknown> {
    return {
        comment: content, content, mode: 'normal', insertorder: 100, alwaysActive: true, key: '', secondkey: '', selective: false,
    }
}

interface Scenario {
    db?: Record<string, unknown>
    char?: Record<string, unknown>
    chat?: Record<string, unknown>
    /** Lore entry contents (decorators included), set on the character. */
    lore?: string[]
    arg?: Partial<SendChatArg>
    messages?: number
    /** Text appended to every chat message, so the chat dominates the token count. */
    pad?: string
}

interface Sent {
    formated: Array<{ role: string, content: string, [key: string]: unknown }>
    info: Record<string, unknown> | undefined
    breakdown: Record<string, number> | undefined
    previewFormated?: unknown
}

/** One real `sendChat` over M1..Mn; returns the messages the provider received and the stored reply's generationInfo. */
async function runSend(scenario: Scenario = {}): Promise<Sent> {
    const count = scenario.messages ?? 5
    const messages = Array.from({ length: count }, (_, i) => msg(i % 2 === 0 ? 'user' : 'char', `M${i + 1}${scenario.pad ?? ''}`))
    const chat = makeChat(messages, scenario.chat)
    const owner = makeChar(chat, { ...(scenario.lore ? { globalLore: [...scenario.lore].reverse().map(loreEntry) } : {}), ...scenario.char })
    installDb([owner], scenario.db)
    selectedCharID.set(0)

    const handle = beginWork(owner, chat)!
    h.request.mockResolvedValueOnce({ type: 'success', result: 'reply' })
    const previewResult: Record<string, unknown> = {}
    let result: boolean | Error
    try {
        const arg: Partial<SendChatArg> = { origin: handle.origin, originHint: { owner, chat }, ...scenario.arg }
        if (arg.preview || arg.previewPrompt) {
            arg.previewResult = previewResult
        }
        result = await sendChat(-1, arg)
    } catch (error) {
        result = error instanceof Error ? error : new Error(String(error))
    } finally {
        handle.end()
    }
    if (result instanceof Error) {
        throw result
    }
    const body = h.request.mock.calls.at(-1)?.[0] as { formated?: Sent['formated'] } | undefined
    const info = chat.message.at(-1)?.generationInfo as Record<string, unknown> | undefined
    return {
        formated: body?.formated ?? [],
        info,
        breakdown: info?.tokenBreakdown as Record<string, number> | undefined,
        previewFormated: previewResult.formated,
    }
}

const sum = (breakdown: Record<string, number> | undefined) => Object.values(breakdown ?? {}).reduce((a, b) => a + b, 0)

/** The breakdown a send must report when every sent message is a single block: its length (the stand-in counts characters) under the label of its text. */
function expectedBySingleBlocks(formated: Sent['formated'], labels: Record<string, string>): Record<string, number> {
    const out: Record<string, number> = {}
    for (const entry of formated) {
        if (entry.content.length === 0) {
            continue
        }
        const source = labels[entry.content] ?? 'chat'
        out[source] = (out[source] ?? 0) + entry.content.length
    }
    return out
}

const labels: Record<string, string> = {
    MAINP: 'prompt', JAILP: 'prompt', GNOTE: 'prompt',
    'Alice desc': 'description',
    PERSONAP: 'persona',
    ANOTE: 'authorNote',
    LORE1: 'lorebook', DLORE: 'lorebook', POSTLORE: 'lorebook', DEPTHLORE: 'lorebook',
    DEPTHCARD: 'description',
}

const baseDb = { mainPrompt: 'MAINP', globalNote: 'GNOTE', personaPrompt: 'PERSONAP' }
const loreAll = ['LORE1', '@@position after_desc\nDLORE', '@@depth 0\nPOSTLORE', '@@depth 1\nDEPTHLORE']

//#endregion

describe('input token breakdown by prompt source', () => {
    test('R1-S1 a non-merging send splits the input tokens by block, and the entries sum to inputTokens', async () => {
        const sent = await runSend({
            db: baseDb, lore: loreAll, chat: { note: 'ANOTE' }, char: { depth_prompt: { prompt: 'DEPTHCARD', depth: 1 } },
        })
        const expected = expectedBySingleBlocks(sent.formated, labels)
        expect(sent.breakdown).toEqual(expected)
        // every source of the scenario appears, so a missing attribution cannot hide behind the default
        expect(Object.keys(expected).sort()).toEqual(['authorNote', 'chat', 'description', 'lorebook', 'persona', 'prompt'])
        expect(sent.breakdown!.lorebook).toBe('LORE1'.length + 'DLORE'.length + 'POSTLORE'.length + 'DEPTHLORE'.length)
        expect(sent.breakdown!.description).toBe('Alice desc'.length + 'DEPTHCARD'.length)
        expect(sum(sent.breakdown)).toBe(sent.info!.inputTokens)
    })

    test('R1-S1 a prompt-template send: lore cloned into the description card and lore in the lorebook and post cards count as lorebook', async () => {
        const template = [
            { type: 'plain', type2: 'main', text: 'MAINP', role: 'system' },
            { type: 'persona' }, { type: 'description' }, { type: 'authornote' }, { type: 'lorebook' },
            { type: 'chat', rangeStart: 0, rangeEnd: 'end' },
            { type: 'postEverything' },
        ]
        const sent = await runSend({
            db: { promptTemplate: template, promptSettings: {}, personaPrompt: 'PERSONAP' }, lore: loreAll, chat: { note: 'ANOTE' },
        })
        const expected = expectedBySingleBlocks(sent.formated, labels)
        expect(sent.breakdown).toEqual(expected)
        expect(Object.keys(expected).sort()).toEqual(['authorNote', 'chat', 'description', 'lorebook', 'persona', 'prompt'])
        expect(sent.breakdown!.description).toBe('Alice desc'.length)
        expect(sum(sent.breakdown)).toBe(sent.info!.inputTokens)
    })

    // Pre-fix: no field is stored at all.
    test('R1-S2 a merging model splits a merged message by the part sizes and keeps the total', async () => {
        const sent = await runSend({ db: { aiModel: 'gpt-3.5-turbo', mainPrompt: 'MAINP' } })
        // MAINP and the description merge into one system message
        const merged = sent.formated[0].content
        expect(merged).toBe('MAINP\n\nAlice desc')
        // 17 tokens split 5:10 is 5 and 11, and the remaining token goes to the larger part
        expect(sent.breakdown).toEqual({ prompt: 5, description: 12, chat: '[Start a new chat]'.length + 'Hello!'.length + 10 })
        expect(sum(sent.breakdown)).toBe(sent.info!.inputTokens)
    })

    // Two lorebook cards around a system card push the already merged message again, so its recorded parts are
    // copied (not tagged as one block) and the second push adds them once more.
    test('R1-S2 a message pushed twice into a merging prompt keeps the parts it was built from', async () => {
        const template = [
            { type: 'lorebook' },
            { type: 'plain', type2: 'main', text: 'SS', role: 'system' },
            { type: 'lorebook' },
        ]
        const sent = await runSend({ db: { aiModel: 'gpt-3.5-turbo', promptTemplate: template, promptSettings: {} }, lore: ['LA'] })
        expect(sent.formated.map((entry) => entry.content)).toEqual(['LA\n\nSS\n\nLA\n\nSS'])
        // four parts of 2 tokens share 14 tokens: 3 each, and the 2 left over go to the first of the largest
        expect(sent.breakdown).toEqual({ lorebook: 8, prompt: 6 })
        expect(sum(sent.breakdown)).toBe(sent.info!.inputTokens)
    })

    // The trimming before the request leaves room for the reply and counts the prompt as built; an editRequest script that
    // adds a message afterwards makes the last check drop the oldest chats, which sit before the lore and the notes.
    test('R1-S3 messages the recheck drops count nowhere and the rest keep their sources', async () => {
        const pad = 'p'.repeat(30)
        const grow = 'listenEdit("editRequest", function(triggerId, data) table.insert(data, 1, {role = "system", content = string.rep("X", 900)}) return data end)'
        const triggerscript = [{ comment: 'lua', type: 'start', conditions: [], effect: [{ type: 'triggerlua', code: grow }] }]
        const plain = await runSend({ messages: 30, pad, db: baseDb, lore: ['LORE1'], chat: { note: 'ANOTE' } })
        const total = plain.info!.inputTokens as number
        const fits = { ...baseDb, maxContext: 500 + total + 50 }
        const grown = await runSend({ messages: 30, pad, db: fits, lore: ['LORE1'], chat: { note: 'ANOTE' }, char: { triggerscript } })
        const kept = grown.formated.map((entry) => entry.content)
        expect(kept[0]).toBe('X'.repeat(900))
        expect(kept.some((content) => content.startsWith('M1' + pad.slice(0, 3)))).toBe(false)
        expect(kept).toContain('LORE1')
        expect(grown.formated.length).toBeLessThan(plain.formated.length + 1)
        expect(grown.info!.inputTokens as number).toBeLessThanOrEqual(500 + total + 50)
        expect(grown.breakdown).toEqual(expectedBySingleBlocks(grown.formated, { ...labels, ['X'.repeat(900)]: 'other' }))
        expect(grown.breakdown!.lorebook).toBe('LORE1'.length)
        expect(grown.breakdown!.authorNote).toBe('ANOTE'.length)
        expect(grown.breakdown!.other).toBe(900)
        expect(sum(grown.breakdown)).toBe(grown.info!.inputTokens)
    })
    test('R1-S4 a rewritten message counts as other and untouched ones keep their sources', async () => {
        const code = 'listenEdit("editRequest", function(triggerId, data) data[1].content = "REWRITTEN" return data end)'
        const triggerscript = [{ comment: 'lua', type: 'start', conditions: [], effect: [{ type: 'triggerlua', code }] }]
        const sent = await runSend({ db: baseDb, char: { triggerscript } })
        expect(sent.formated[0].content).toBe('REWRITTEN')
        expect(sent.breakdown).toMatchObject({ other: 'REWRITTEN'.length, description: 'Alice desc'.length, persona: 'PERSONAP'.length })
        expect(sent.breakdown!.prompt).toBe('GNOTE'.length)
        expect(sum(sent.breakdown)).toBe(sent.info!.inputTokens)
    })

    test('R1-S5 a summary entry counts as memory and a character depth prompt as description', async () => {
        supaMemoryMock.mockImplementation(async (chats: unknown[], currentTokens: number) => ({
            currentTokens,
            chats: [{ role: 'system', content: 'SUMMARY', memo: 'supaMemory' }, ...chats],
        }))
        const sent = await runSend({
            db: { supaModelType: 'distilbart', mainPrompt: 'MAINP' }, char: { supaMemory: true, depth_prompt: { prompt: 'DEPTHCARD', depth: 1 } },
        })
        const memoryEntry = '<Previous Conversation>SUMMARY</Previous Conversation>'
        expect(sent.formated.map((entry) => entry.content)).toContain(memoryEntry)
        expect(sent.breakdown!.memory).toBe(memoryEntry.length)
        expect(sent.breakdown!.description).toBe('Alice desc'.length + 'DEPTHCARD'.length)
        expect(sum(sent.breakdown)).toBe(sent.info!.inputTokens)
    })

    test('R1-S6 a non-template send follows the format order sources, and a last-chat lore entry counts as lorebook', async () => {
        const order = ['main', 'description', 'chats', 'lastChat', 'jailbreak', 'lorebook', 'globalNote', 'authorNote', 'personaPrompt']
        const sent = await runSend({ db: { ...baseDb, formatingOrder: order }, lore: loreAll, chat: { note: 'ANOTE' } })
        expect(sent.breakdown).toEqual(expectedBySingleBlocks(sent.formated, labels))
        expect(sent.breakdown!.persona).toBe('PERSONAP'.length)
        expect(sent.breakdown!.lorebook).toBe('LORE1'.length + 'DLORE'.length + 'POSTLORE'.length + 'DEPTHLORE'.length)
        expect(sum(sent.breakdown)).toBe(sent.info!.inputTokens)
    })

    test('R1-S6 a trigger start text counts as chat', async () => {
        runTriggerMock.mockImplementation(async (_char: unknown, mode: string) => mode === 'start'
            ? { tokens: 0, stopSending: false, additonalSysPrompt: { start: 'TRIGSTART', historyend: 'TRIGEND' } }
            : undefined)
        const template = [{ type: 'chat', rangeStart: 0, rangeEnd: 'end' }]
        const sent = await runSend({ db: { promptTemplate: template, promptSettings: {} } })
        expect(sent.formated.map((entry) => entry.content)).toContain('TRIGSTART')
        expect(Object.keys(sent.breakdown!)).toEqual(['chat'])
        expect(sum(sent.breakdown)).toBe(sent.info!.inputTokens)
    })

    test('R1-S9 a preview send tokenizes nothing for the breakdown', async () => {
        const countPartCalls = () => tokenizeMock.mock.calls.filter((call) => call[0] === 'MAINP').length
        const db = { aiModel: 'gpt-3.5-turbo', mainPrompt: 'MAINP' }
        await runSend({ db })
        const real = countPartCalls()
        tokenizeMock.mockClear()
        const preview = await runSend({ db, arg: { preview: true } })
        const previewCalls = countPartCalls()
        tokenizeMock.mockClear()
        const promptPreview = await runSend({ db, arg: { previewPrompt: true } })
        expect(real).toBeGreaterThan(previewCalls)
        expect(countPartCalls()).toBe(previewCalls)
        expect(preview.breakdown).toBeUndefined()
        expect(promptPreview.breakdown).toBeUndefined()
    })

    test('every stored entry is positive, so a source that sent nothing has no key', async () => {
        const sent = await runSend()
        expect(sent.breakdown).toBeDefined()
        for (const entry of sent.breakdown ? Object.values(sent.breakdown) : []) {
            expect(entry).toBeGreaterThan(0)
        }
    })
})

describe('guard: the messages the provider receives carry no attribution', () => {
    // Compatibility guard (passes before and after): every own key of every sent message.
    test('G1 a non-merging send hands over exactly {role, content} per message', async () => {
        const sent = await runSend({ db: baseDb, lore: loreAll, chat: { note: 'ANOTE' }, char: { depth_prompt: { prompt: 'DEPTHCARD', depth: 1 } } })
        const sys = (content: string) => ({ role: 'system', content })
        const chatEntry = (role: string, content: string, last = false) => ({ role, content, memo: expect.any(String), attr: [], thoughts: [], ...(last ? {} : { removable: true }) })
        // every own key of every sent message, so a property added by the attribution fails
        expect(sent.formated).toEqual([
            sys('MAINP'), sys('Alice desc'), sys('DLORE'), sys('PERSONAP'),
            { role: 'system', content: '[Start a new chat]', memo: 'NewChat', removable: true },
            sys('DEPTHLORE'),
            { role: 'assistant', content: 'Hello!', removable: true },
            chatEntry('user', 'M1'), chatEntry('assistant', 'M2'), chatEntry('user', 'M3'), chatEntry('assistant', 'M4'), chatEntry('user', 'M5', true),
            sys('LORE1'), sys('GNOTE'), sys('ANOTE'), sys('DEPTHCARD'), sys('POSTLORE'),
        ])
    })

    test('G1 a merging send hands over the merged message with the same keys as before', async () => {
        const sent = await runSend({ db: { aiModel: 'gpt-3.5-turbo', mainPrompt: 'MAINP' } })
        expect(sent.formated[0]).toEqual({ role: 'system', content: 'MAINP\n\nAlice desc' })
    })
})
