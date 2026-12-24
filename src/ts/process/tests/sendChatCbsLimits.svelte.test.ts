// @vitest-environment happy-dom
/**
 * Engine errors during a send: a message, reply or continued reply for which the engine returns its error sentence
 * keeps its tags in storage and in the prompt, its chat variable writes are undone, and accepted messages are stored and
 * marked as before.
 *
 * Drives the REAL `sendChat` (`../index.svelte`) with the real scripts and parsers, RapidCBS from the pinned wasm and
 * the legacy parser. The provider request, the memory systems, the trigger engine and the platform/IO packages are
 * mocked, so nothing here says anything about a native backend.
 *
 * Tests titled `regression reproducer:` fail on the pre-fix base; tests titled `guard:` pass before and after.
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

function world(messages: Message[], state: Record<string, string | number | boolean> = {}, scripts: Partial<customscript>[] = [], extra: Record<string, unknown> = {}): Chat {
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

describe.each(ENGINES)('an engine error during a send (%s)', { timeout: 60_000 }, (_engine, legacy) => {
    beforeEach(() => {
        legacyEngine = legacy
    })

    test('regression reproducer: a failing message keeps its text at send entry and the others are still expanded', async () => {
        const chat = world([msg('user', 'a {{user}}'), msg('char', REC), msg('user', 'b {{user}}')])

        expect(await send('ok')).toBe('true')
        expect(texts(chat)).toEqual(['a GlobalUser', REC, 'b GlobalUser', 'ok'])
    })

    test('regression reproducer: a failing reply is stored with its tags', async () => {
        const chat = world([msg('user', 'hi')])

        expect(await send(REC)).toBe('true')
        expect(texts(chat)).toEqual(['hi', REC])
    })

    test('regression reproducer: a failing continued reply is stored with its tags', async () => {
        const old = legacy ? '' : 'old '
        const chat = world([msg('user', 'hi'), msg('char', old)])

        expect(await send(REC, { continue: true })).toBe('true')
        expect(texts(chat)).toEqual(['hi', old + REC])
    })

    test.skipIf(legacy)('regression reproducer: a message over the allocation limit keeps its tags in storage and in the prompt', async () => {
        const data = SELF.repeat(120)
        const chat = world([msg('user', 'hi'), msg('char', data), msg('user', 'n')], { $v: 'x'.repeat(1e6) })

        expect(await send('ok')).toBe('true')
        expectSame(chat.message[1].data, data)
        expect(prompt().includes(data)).toBe(true)
        expect(prompt().includes('ERROR')).toBe(false)
    })

    test('guard: messages that quote or equal the sentence are treated as ordinary text', async () => {
        const sentence = 'ERROR: Call stack limit reached'
        const chat = world([msg('user', `x ${sentence} {{user}}`), msg('char', sentence), msg('user', 'q')])

        expect(await send('ok')).toBe('true')
        expect(texts(chat)).toEqual([`x ${sentence} GlobalUser`, sentence, 'q', 'ok'])
        expect(prompt()).toContain(`x ${sentence} GlobalUser`)
    })

    test.each(['{{lastmessage}}', '{{previouschatlog::3}}', '{{history}}', '{{userhistory}}', 'none'])('regression reproducer: a failing message changes no chat variable (%s)', async (macro) => {
        const failing = '{{addvar::n::1}}{{setvar::made::1}}{{setvar::a::NEW}}{{setdefaultvar::d::5}}{{addvar::num::1}}{{#if {{equal::' + macro + '::zz}}}}q{{/if}}' + REC
        const chat = world(
            [msg('user', 'hi{{setvar::early::1}}'), msg('char', failing), msg('user', 'n{{getvar::a}}{{addvar::late::1}}'), hidden()],
            { $n: '0', $a: 'old', $num: 5, $late: '0' },
        )

        for(const reply of ['ok', 'ok2']){
            expect(await send(reply)).toBe('true')
            expect(chat.scriptstate).toStrictEqual({ $n: '0', $a: 'old', $num: 5, $late: '1', $early: '1' })
        }
        expect(chat.message[1].data).toBe(failing)
        expect(chat.message[2].data).toBe('nold')
    })

    test.runIf(legacy)('regression reproducer: a parse that throws undoes only the writes of its own message', async () => {
        const failing = '{{addvar::n::1}}{{setvar::made::1}}' + SELF.repeat(600)
        const chat = world([msg('user', 'hi{{addvar::e::1}}'), msg('char', failing), msg('user', 'n{{addvar::late::1}}')], { $n: '0', $e: '0', $late: '0', $v: 'x'.repeat(1e6) })

        for(let i = 0; i < 2; i++){
            expect(await send('ok')).toBe('RangeError: Invalid string length')
        }

        const state = { ...chat.scriptstate }
        delete state.$v
        expect(state).toStrictEqual({ $n: '0', $e: '1', $late: '0' })
        expectSame(chat.message[1].data, failing)
        expect(chat.message[0].data).toBe('hi')
        expect(chat.message[2].data).toBe('n{{addvar::late::1}}')
    })

    test('guard: accepted messages keep their variable writes and save marks', async () => {
        const chat = world(
            [msg('user', 'hi'), msg('char', 'a{{addvar::n::1}}{{addvar::n::1}}{{setvar::q::z}}{{setdefaultvar::q::no}}'), msg('user', 'k{{getvar::q}}')],
            { $n: '0' },
        )

        expect(await send('r{{addvar::n::1}}')).toBe('true')
        expect(chat.scriptstate).toStrictEqual({ $n: '3', $q: 'z' })
        expect(texts(chat)).toEqual(['hi', 'a', 'kz', 'r'])
        expect(h.marks.filter((m) => m === 'chat').length).toBe(legacy ? 5 : 4)
    })

    test('regression reproducer: the model gets a failing earlier message as its raw tags', async () => {
        world([msg('user', 'hi'), msg('char', 'q {{user}}'), msg('char', REC), msg('user', 'n')])

        expect(await send('ok')).toBe('true')
        expect(prompt()).toContain(REC)
        expect(prompt()).not.toContain('ERROR')
        expect(prompt()).toContain('q GlobalUser')
    })

    test('regression reproducer: the model gets a failing first message as its raw tags', async () => {
        const chat = world([msg('user', 'hi')], {}, [], { firstMessage: REC })

        expect(await send('ok')).toBe('true')
        expect(prompt()).toContain(REC)
        expect(prompt()).not.toContain('ERROR')
        expect((DBState.db.characters[0] as character).firstMessage).toBe(REC)
        expect(texts(chat)).toEqual(['hi', 'ok'])
    })

    test.runIf(legacy)('regression reproducer: an overflowing reply is kept and the sends that follow fail', async () => {
        const reply = SELF.repeat(600)
        const chat = world([msg('user', 'hi')], { $v: 'x'.repeat(1e6) })

        expect(await send(reply)).toBe('RangeError: Invalid string length')
        expect(chat.message.length).toBe(2)
        expect(await send('second')).toBe('RangeError: Invalid string length')
        expectSame(chat.message.at(-1)!.data, reply)
    })

    test('regression reproducer: a prompt @@inject on a failing message stores its own text', async () => {
        const chat = world([msg('user', 'hi'), msg('char', REC), msg('user', 'n')], {}, [{ in: '\\{\\{call::f\\}\\}', out: '@@inject', flag: 'g', ableFlag: true }])

        expect(await send('ok')).toBe('true')
        expect(chat.message[1].data).toBe(REC)
        expect(prompt()).toContain('{{#func f}}{{/func}}')
        expect(prompt()).not.toContain('ERROR')
    })
})

/** The chat's variables held in an object that counts the descriptor reads and key listings made through Svelte's proxy. */
function countingState(chat: Chat, state: Record<string, string>): { reads: number, listings: number } {
    const counter = { reads: 0, listings: 0 }
    chat.scriptstate = new Proxy(state, {
        getOwnPropertyDescriptor(target, key) {
            counter.reads++
            return Reflect.getOwnPropertyDescriptor(target, key)
        },
        ownKeys(target) {
            counter.listings++
            return Reflect.ownKeys(target)
        },
    })
    return counter
}

describe.each(ENGINES)('the undo of chat variable writes (%s)', { timeout: 60_000 }, (_engine, legacy) => {
    beforeEach(() => {
        legacyEngine = legacy
    })

    test('guard: a refused message that wrote one key several times leaves each value as the message before it left it', async () => {
        const failing = '{{addvar::n::1}}{{addvar::n::1}}{{setvar::n::9}}{{setvar::new::1}}{{setvar::new::2}}{{setvar::num::6}}'
            + '{{setvar::empty::x}}{{setvar::zero::x}}{{setvar::no::x}}' + REC
        const chat = world([msg('user', 'a{{addvar::n::1}}'), msg('char', failing), msg('user', 'b{{addvar::n::1}}')], { $n: '0', $num: 5, $empty: '', $zero: 0, $no: false })

        expect(await send('ok')).toBe('true')
        expect(chat.scriptstate).toStrictEqual({ $n: '2', $num: 5, $empty: '', $zero: 0, $no: false })
    })

    test('guard: a key a refused message created can be created by a later message', async () => {
        const chat = world([msg('user', '{{setvar::k::lost}}' + REC), msg('char', 'x{{setdefaultvar::k::kept}}'), msg('user', 'n')])

        expect(await send('ok')).toBe('true')
        expect(chat.scriptstate).toStrictEqual({ $k: 'kept' })
        expect(texts(chat)[1]).toBe('x')
    })

    test('guard: a refused message that creates the first variable of a chat without scriptstate', async () => {
        const chat = world([msg('user', '{{setvar::k::1}}' + REC)])
        delete chat.scriptstate

        expect(await send('ok')).toBe('true')
        // RapidCBS buffers writes, so a failed render writes nothing and creates no record.
        expect(chat.scriptstate).toStrictEqual(legacy ? {} : undefined)
    })

    test('guard: a send that writes no variable in a chat without scriptstate', async () => {
        const chat = world([msg('user', 'plain {{user}}')])
        delete chat.scriptstate

        expect(await send('ok')).toBe('true')
        expect(chat.scriptstate).toStrictEqual(undefined)
    })

    test.runIf(legacy)('regression reproducer: an undo keeps the variable record the chat already holds', async () => {
        const chat = world([msg('user', 'a{{setvar::a::1}}'), msg('char', '{{setvar::b::1}}' + REC), msg('user', 'c{{setvar::c::1}}')], { $s: 'v' })
        const held = chat.scriptstate

        expect(await send('ok')).toBe('true')
        expect(chat.scriptstate === held).toBe(true)
        expect(held).toStrictEqual({ $s: 'v', $a: '1', $c: '1' })
    })

    test.runIf(legacy)('guard: the chat marks requested through the send subject, with a refused message that wrote', async () => {
        const chat = world([msg('user', 'hi'), msg('char', '{{addvar::n::1}}{{setvar::made::1}}' + REC), msg('user', 'n')], { $n: '0' })

        expect(await send('ok')).toBe('true')
        expect(chat.scriptstate).toStrictEqual({ $n: '0' })
        expect(h.marks.filter((m) => m === 'chat').length).toBe(5)
    })

    test.runIf(legacy)('guard: a write made by a parse nested in a refused message is undone', async () => {
        const chat = world([msg('user', 'hi'), msg('char', '{{personality}}' + REC)], { $n: '0' }, [], { personality: '{{setvar::nest::1}}' })

        expect(await send('ok')).toBe('true')
        expect(chat.scriptstate).toStrictEqual({ $n: '0' })
    })

    test('regression reproducer: the variable reads of a send do not grow with writing messages times stored variables', async () => {
        const stored = 2000
        const readsFor = async (messages: number): Promise<{ reads: number, listings: number }> => {
            const chat = world(Array.from({ length: messages }, (_, i) => msg(i % 2 ? 'char' : 'user', `m{{setvar::w${i % 3}::${i}}}`)))
            const counter = countingState(chat, Object.fromEntries(Array.from({ length: stored }, (_, i) => [`$s${i}`, 'v'])))
            expect(await send('ok')).toBe('true')
            expect(chat.scriptstate?.[`$w${(messages - 1) % 3}`]).toBe(String(messages - 1))
            return { ...counter }
        }

        const few = await readsFor(5)
        const many = await readsFor(45)

        expect(many.reads - few.reads).toBeLessThan(stored)
        expect(many.listings).toBe(few.listings)
    })
})
