// @vitest-environment happy-dom
/**
 * The size rule during a send: a self-referencing variable stops growing a stored message and the prompt over sends,
 * a refused message changes no chat variable, and a large text without tags is stored in full.
 *
 * Drives the REAL `sendChat` (`../index.svelte`) with the real scripts and parsers, RapidCBS from the pinned wasm and
 * the legacy parser. The provider request, the memory systems, the trigger engine and the platform/IO packages are
 * mocked, so nothing here says anything about a native backend.
 *
 * Tests titled `regression reproducer:` fail on the pre-fix base; tests titled `guard:` pass before and after. Rows with
 * neither prefix pin the sizes of the size rule: the pre-fix base already differs from them after the first send, so
 * their failure there is not the growth over sends that their title names.
 */
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { describe, test, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { writable, get } from 'svelte/store'
import type { Writable } from 'svelte/store'
import type { character, customscript, Chat, Message, Database } from '../../storage/database.svelte'
import type { OpenAIChat, SendChatArg } from '../index.svelte'
// Installs the real `globalThis.safeStructuredClone`, as `src/main.ts` does: the setup file's stand-in throws on
// `undefined`, which the script pass clones.
import '../../polyfill'
import { clearRunningSends } from './activeUnits.test-helpers'

//#region module mocks
vi.mock('@panpka/rapidcbs/rcbs.wasm?url', () => ({ default: '' }))

const h = vi.hoisted(() => ({
    request: vi.fn(),
    marks: [] as string[],
}))

vi.mock(import('../../storage/characterSaveMarks'), async (orig) => { const m = await orig(); return { ...m, markCharacterForSave: vi.fn((id: unknown, chat?: object) => { h.marks.push(chat ? 'chat' : 'all'); m.markCharacterForSave(id, chat) }) } })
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

// Inert passthrough: sanitization is not what this suite tests.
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
    readImage: vi.fn(async () => new Uint8Array([1, 2, 3])),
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

vi.mock(import('../../tokenizer'), () => ({
    ChatTokenizer: class {
        constructor(_extra: number, _mode: string) {}
        async tokenizeChat(_chat: unknown) { return 1 }
    },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)),
    tokenizeNum: vi.fn(async () => [] as number[]),
}) as unknown as typeof import('../../tokenizer'))

vi.mock(import('../../characters'), () => ({
    createBlankChar: vi.fn(() => ({ name: '', chaId: '' })),
    getCharImage: vi.fn(),
}) as unknown as typeof import('../../characters'))

vi.mock(import('../../process/command'), () => ({
    processMultiCommand: vi.fn(async () => {}),
}) as unknown as typeof import('../../process/command'))

vi.mock(import('../../process/files/inlays'), () => ({
    getInlayAsset: vi.fn(),
    getInlaySummary: vi.fn(async () => ({ type: 'image', name: 'pic.png', ext: 'png', size: 1024 })),
    getInlayAssetBlob: vi.fn(async () => undefined),
    writeInlayImage: vi.fn(async () => 'inlay-id'),
}) as unknown as typeof import('../../process/files/inlays'))

vi.mock(import('../../process/memory/hypamemory'), () => ({
    HypaProcesser: class {
        async addText() {}
        async similaritySearch() { return [] as string[] }
    },
}) as unknown as typeof import('../../process/memory/hypamemory'))

vi.mock(import('../../process/request/request'), () => ({
    requestChatData: h.request,
}) as unknown as typeof import('../../process/request/request'))

vi.mock(import('../../process/stableDiff'), () => ({
    stableDiff: vi.fn(),
    generateAIImage: vi.fn(async () => null),
}) as unknown as typeof import('../../process/stableDiff'))

vi.mock(import('../../model/modellist'), () => ({
    getModelInfo: vi.fn(() => ({
        id: 'placeholder', name: 'Placeholder Model', shortName: 'Placeholder',
        internalID: 'placeholder', format: 0, provider: 0, tokenizer: 0, flags: [],
    })),
    LLMFlags: {},
}) as unknown as typeof import('../../model/modellist'))

// The real plugin module reads `document` at load time.
vi.mock(import('../../plugins/plugins.svelte'), () => ({
    pluginV2: {
        editdisplay: new Set(),
        editoutput: new Set(),
        editprocess: new Set(),
        editinput: new Set(),
        chatOutput: new Set(),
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

vi.mock(import('../../process/tts'), () => ({
    sayTTS: vi.fn(),
}) as unknown as typeof import('../../process/tts'))

vi.mock(import('../../process/memory/hanuraiMemory'), () => ({
    hanuraiMemory: vi.fn(),
}) as unknown as typeof import('../../process/memory/hanuraiMemory'))

// The memory systems are not exercised here and hand the chats back untouched.
vi.mock(import('../../process/memory/hypav2'), () => ({
    hypaMemoryV2: vi.fn(async (chats: OpenAIChat[], currentTokens: number, ..._rest: Array<object | number>) => ({ chats, currentTokens })),
}) as unknown as typeof import('../../process/memory/hypav2'))

vi.mock(import('../../process/memory/hypav3'), () => ({
    hypaMemoryV3: vi.fn(async (chats: OpenAIChat[], currentTokens: number, ..._rest: Array<object | number>) => ({ chats, currentTokens })),
}) as unknown as typeof import('../../process/memory/hypav3'))

vi.mock(import('../../process/group'), () => ({
    groupOrder: vi.fn((order: unknown) => order),
}) as unknown as typeof import('../../process/group'))

vi.mock(import('../../process/triggers'), () => ({
    runTrigger: vi.fn(async () => undefined),
}) as unknown as typeof import('../../process/triggers'))

vi.mock(import('../../process/models/modelString'), () => ({
    getGenerationModelString: vi.fn(() => undefined),
}) as unknown as typeof import('../../process/models/modelString'))

vi.mock(import('../../process/inlayScreen'), () => ({
    runInlayScreen: vi.fn((_char: unknown, text: string) => ({ text, promise: undefined })),
}) as unknown as typeof import('../../process/inlayScreen'))

vi.mock(import('../../process/prereroll'), () => ({
    addRerolls: vi.fn(), renameContinuedMessage: vi.fn(),
}) as unknown as typeof import('../../process/prereroll'))

vi.mock(import('../../process/transformers'), () => ({
    runImageEmbedding: vi.fn(),
}) as unknown as typeof import('../../process/transformers'))

// Real: `../../util`, `../scripts`, `../scriptings` (wasmoon), `../modules`,
// `../lorebook.svelte`, `../../parser/parser.svelte`, `../../parser/chatML`,
// `../../cbs`, `../../parser/chatVar.svelte`, `../chatOrigin`,
// `../exampleMessages`, `../embedding/addinfo`, `../memory/supaMemory`,
// `../index.svelte`.

//#endregion

//#region fixtures and helpers

type Selection = Writable<number>

interface PromptEntry {
    role: string
    content: string
}

interface RequestBody {
    formated?: PromptEntry[]
}

let sendChat: typeof import('../index.svelte').sendChat
let resetScriptCache: typeof import('../scripts').resetScriptCache
let refreshModules: typeof import('../modules').refreshModules
let clearFailureCache: typeof import('../../parser/rcbs/negativeCache').clearCache
let DBState: { db: Database }
let selectedCharID: Selection

beforeAll(async () => {
    const jsonLua = await readFile(resolve(process.cwd(), 'public/lua/json.lua'), 'utf8')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(jsonLua, { status: 200 })))

    sendChat = (await import('../index.svelte')).sendChat
    resetScriptCache = (await import('../scripts')).resetScriptCache
    refreshModules = (await import('../modules')).refreshModules
    clearFailureCache = (await import('../../parser/rcbs/negativeCache')).clearCache
    const stores = await import('../../stores.svelte')
    DBState = stores.DBState as unknown as { db: Database }
    selectedCharID = stores.selectedCharID as unknown as Selection
    const { initRapidCBS } = await import('../../parser/rapidcbs')
    const { wasmBytes } = await import('../../parser/rcbs/tests/realEngine.test-helpers')
    await initRapidCBS(wasmBytes() as unknown as Parameters<typeof initRapidCBS>[0])
}, 60_000)

beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    h.request.mockReset()
    h.marks.length = 0
    clearRunningSends()
    clearCaches()
    refreshModules()
})

afterEach(() => {
    selectedCharID.set(-1)
    vi.restoreAllMocks()
})

/** A script result or an engine failure an earlier send cached must not answer a later case. */
function clearCaches(): void {
    resetScriptCache()
    clearFailureCache()
}

function msg(role: 'user' | 'char', data: string, extra: Partial<Message> = {}): Message {
    return { role, data, time: 1, ...extra } as Message
}

function makeChat(id: string, message: Message[], extra: Record<string, unknown> = {}): Chat {
    return {
        id, note: '', name: '', localLore: [], fmIndex: -1, message,
        scriptstate: {}, GLGlobalVariables: {}, modules: [], ...extra,
    } as unknown as Chat
}

function makeChar(chaId: string, name: string, chats: Chat[], extra: Record<string, unknown> = {}): character {
    return {
        chaId, name, type: 'character', chatPage: 0, firstMessage: 'Hello!', alternateGreetings: [],
        desc: `${name} desc`, personality: '', scenario: '', bias: [], utilityBot: false,
        inlayViewScreen: false, reloadKeys: 0, supaMemory: false, customscript: [], triggerscript: [],
        globalLore: [], emotionImages: [], additionalAssets: [], modules: [], exampleMessage: '', chats, ...extra,
    } as unknown as character
}

function installDb(characters: character[], extra: Record<string, unknown> = {}): void {
    DBState.db = {
        formatversion: 5, botPresets: [], modules: [], loadouts: [], plugins: [], pluginCustomStorage: {},
        personas: [], selectedPersona: 0, characterOrder: characters.map((c) => c.chaId), characters,
        statics: { messages: 0 }, aiModel: 'gpt-3.5-turbo', maxContext: 999999, maxResponse: 500,
        bias: [], mainPrompt: '', globalNote: '', jailbreakToggle: false, chainOfThought: false,
        personaPrompt: '', promptPreprocess: false, additionalPrompt: '', descriptionPrefix: '',
        promptTemplate: undefined, promptInfoInsideChat: false,
        formatingOrder: ['main', 'description', 'personaPrompt', 'chats', 'lastChat', 'jailbreak', 'lorebook', 'globalNote', 'authorNote'],
        autoContinueMinTokens: 0, autoContinueChat: false, igpPrompt: '', notification: false,
        removeIncompleteResponse: false, streamingDisplayOptimizationMode: 'off', ttsAutoSpeech: false,
        presetChain: '', outputImageModal: false, rememberToolUsage: false, supaModelType: 'none',
        supaMemoryPrompt: '', hypav2: false, hypaV3: false, hanuraiEnable: false, inlayErrorResponse: false,
        loreBookDepth: 20, loreBookToken: 999999, templateDefaultVariables: '', globalChatVariables: {},
        enabledModules: [], username: 'GlobalUser', userIcon: 'global.png', ...extra,
    } as unknown as Database
    ;(globalThis as unknown as { __risuTestDb: Database }).__risuTestDb = DBState.db
}
const Mi = 1024 * 1024
/** A function that calls itself, so the engine reports its call depth limit for the whole text. */
const REC = '{{#func f}}{{call::f}}{{/func}}{{call::f}}'
const SELF = '{{getvar::v}}'

let legacyEngine = false

function world(messages: Message[], state: Record<string, string | number> = {}, scripts: Partial<customscript>[] = [], extra: Record<string, unknown> = {}): Chat {
    installDb([makeChar('c', 'Alice', [makeChat('chat', messages, { scriptstate: state })], {
        customscript: scripts.map((s) => ({ comment: '', type: 'editprocess', ...s })),
        defaultVariables: '',
        ...extra,
    })], { useLegacyCBS: legacyEngine, rapidCbsEngine: false })
    selectedCharID.set(0)
    const chat = DBState.db.characters[0].chats[0]
    // The undo acts on Svelte state: in an environment where `$state` returns the plain object these rows prove nothing.
    expect(chat.scriptstate !== state).toBe(true)
    return chat
}

/** One send whose model reply is `reply`: what it returned, or the error it failed with. */
async function send(reply: string, arg: SendChatArg = {}): Promise<string> {
    h.request.mockResolvedValueOnce({ type: 'success', result: reply })
    try {
        return String(await sendChat(-1, arg))
    } catch (error) {
        return String(error)
    }
}

const entries = (): PromptEntry[] => (h.request.mock.calls.at(-1)?.[0] as RequestBody | undefined)?.formated ?? []
const prompt = () => entries().map((m) => m.content).join('\n@@\n')
const longestEntry = () => Math.max(0, ...entries().map((m) => m.content.length))
const texts = (chat: Chat) => chat.message.map((m) => m.data)
const hidden = () => msg('user', 'hidden one', { disabled: true })

/** Equality of long texts without printing them in a failure. */
function expectSame(actual: string, expected: string): void {
    expect(actual.length).toBe(expected.length)
    expect(actual === expected).toBe(true)
}

const ENGINES = [['RapidCBS', false], ['legacy', true]] as const

/** A variable that adds itself and 3 Mi characters at each parse. */
const SLOW = 'x'.repeat(3 * Mi) + SELF
const INJECT: Partial<customscript>[] = [{ in: 'ZZ', out: '@@inject', flag: 'g', ableFlag: true }]

describe.each(ENGINES)('the size rule during a send (%s)', { timeout: 60_000 }, (_engine, legacy) => {
    beforeEach(() => {
        legacyEngine = legacy
    })

    test('regression reproducer: a message refused for its size changes no chat variable', async () => {
        const data = '{{addvar::n::1}}{{setvar::made::1}}' + SELF.repeat(3)
        const chat = world([msg('user', 'hi'), msg('char', data), msg('user', 'n')], { $n: '0', $v: SLOW })

        expect(await send('ok')).toBe('true')
        const state = { ...chat.scriptstate }
        delete state.$v
        expect(state).toStrictEqual({ $n: '0' })
        expectSame(chat.message[1].data, data)
    })

    test.each([
        ['', 'ten references', 10, 1_300_000, false],
        ['', 'ten references and a disabled message', 10, 1_300_000, true],
        ['', 'sixty references', 60, 2_808_000, false],
        ['regression reproducer: ', 'three hundred references', 300, 1_170_000, false],
    ])('%sa self-referencing reply stops growing over sends and the prompt holds the same size (%s)', async (_kind, _name, count, size, withHidden) => {
        const chat = world([msg('user', 'hi'), ...(withHidden ? [hidden()] : [])], { $v: SELF.repeat(count) })
        const at = withHidden ? 2 : 1

        for(const [i, reply] of [SELF, 'a', 'b'].entries()){
            expect(await send(reply)).toBe('true')
            expect(chat.message[at].data.length).toBe(size)
            if(i){
                expect(longestEntry()).toBe(size)
            }
        }
        expect(chat.message[at].data.replaceAll(SELF, '') === '').toBe(true)
    })

    test('regression reproducer: a slowly growing stored message is not grown', async () => {
        const data = 'x'.repeat(6 * Mi) + SELF
        const chat = world([msg('char', data), msg('user', 'n')], { $v: SLOW })

        expect(await send('ok')).toBe('true')
        expectSame(chat.message[0].data, data)
    })

    test.skipIf(legacy)('guard: a large variable without tags is stored in full', async () => {
        const chat = world([msg('char', '{{getvar::big}}'), msg('user', 'n')], { $big: 'x'.repeat(9 * Mi) })

        expect(await send('ok')).toBe('true')
        expect(chat.message[0].data.length).toBe(9 * Mi)
    })

    test.each([
        ['', 'ten references', SELF.repeat(10), 1_300_002],
        ['regression reproducer: ', 'a slow growth', SLOW, 6 * Mi + 15],
    ])('%sa prompt @@inject does not grow the message over sends (%s)', async (_kind, _name, variable, size) => {
        const chat = world([msg('user', 'hi')], { $v: variable }, INJECT)

        for(const [i, reply] of ['ZZ' + SELF, 'a', 'b'].entries()){
            expect(await send(reply)).toBe('true')
            expect(chat.message[1].data.length).toBe(size)
            if(i){
                expect(longestEntry()).toBe(size - 2)
            }
        }
    })

    test('regression reproducer: a doubling message keeps its size in storage and in the prompt', async () => {
        const data = SELF.repeat(262_144)
        const chat = world([msg('user', 'hi'), msg('char', data), msg('user', 'n')], { $v: SELF.repeat(2) })

        expect(await send('ok')).toBe('true')
        expect(await send('ok')).toBe('true')
        expect(chat.message[1].data.length).toBe(6_815_744)
        expect(longestEntry()).toBe(6_815_744)
    })

    test.skipIf(legacy)('regression reproducer: Continues over a self-referencing message add only the new text', async () => {
        const chat = world([msg('user', 'hi')], { $v: SELF.repeat(60) })

        expect(await send(SELF)).toBe('true')
        for(let i = 1; i < 4; i++){
            expect(await send(' m', { continue: true })).toBe('true')
            expect(chat.message[1].data.length).toBe(2_808_000 + 2 * i)
        }
    })

    test('regression reproducer: a self-referencing first message is bounded in the prompt', async () => {
        world([msg('user', 'hi')], { $v: SELF.repeat(10) }, [], { firstMessage: SELF.repeat(100_000) })

        expect(await send('ok')).toBe('true')
        expect(longestEntry()).toBe(1_300_000)
    })

    test('regression reproducer: an ordinary chat with a slow growth stops at its first size', async () => {
        const chat = world([msg('user', 'hi')], { $v: SLOW })

        for(const [i, reply] of [SELF, 'a', 'b'].entries()){
            expect(await send(reply)).toBe('true')
            expect(chat.message[1].data.length).toBe(6 * Mi + 13)
            if(i){
                expect(longestEntry()).toBe(6 * Mi + 13)
            }
        }
    })
})
