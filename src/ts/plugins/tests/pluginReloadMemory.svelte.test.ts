// @vitest-environment node

/**
 * A plugin reload and the requests a send makes without a signal: the memory summaries and the model calls of its
 * triggers and Lua scripts. Drives the real `sendChat`, `sendCharacterMessage`, memory engines (HypaV3, HypaV2,
 * SupaMemory), `triggers.ts`, `scriptings.ts` with the real wasmoon engine, and the real `requestChatData`. The
 * providers are stubs, so a "sent" request here is one that reached a provider; nothing says anything about a network.
 * No plugin hook is waited on, so the reload is seen only through the stamps.
 *
 * R = regression reproducer, G = guard.
 */
import { describe, test, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { fileURLToPath } from 'node:url'
import { writable } from 'svelte/store'
import type { Database, Chat, Message } from '../../storage/database.svelte'
import '../../polyfill'

//#region module mocks

const h = vi.hoisted(() => ({
    /** The mode and text of every request that reached a provider, in order. */
    sent: [] as Array<{ mode: string, text: string }>,
    onSent: null as null | ((mode: string) => unknown),
    onTokenize: null as null | (() => unknown),
}))

const alertErrorMock = vi.hoisted(() => vi.fn())

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook() {}, sanitize: (html: string) => html } }))
vi.mock('../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../storage/characterSaveMarks', () => ({ markCharacterForSave: vi.fn(), installCharacterSaveMarks: vi.fn(), appendIfAbsent: vi.fn(), getSaveMarkCount: vi.fn(() => 0) }))

vi.mock('../../stores.svelte', () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''), hypaV3ProgressStore: writable({}),
    }
})
vi.mock('../../alert', () => ({
    alertError: alertErrorMock, alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(),
}))
vi.mock('../../globalApi.svelte', () => ({
    fetchNative: vi.fn(),
    // The direct summary route of the old OpenAI models.
    globalFetch: vi.fn(async (url: string) => {
        h.sent.push({ mode: 'legacy', text: url })
        await h.onSent?.('legacy')
        return { ok: true, headers: {}, status: 200, data: { choices: [{ text: 'S' }] } }
    }), readImage: vi.fn(), aiWatermarkingLawApplies: vi.fn(() => false), getFileSrc: vi.fn(async () => ''),
    forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
    AppendableBuffer: class {}, LocalWriter: class {}, VirtualWriter: class {}, downloadFile: vi.fn(), saveAsset: vi.fn(async () => ''), loadAsset: vi.fn(),
}))
vi.mock('../../tokenizer', () => ({
    ChatTokenizer: class {
        constructor(_a: number, _b: string) {}
        async tokenizeChat() {
            await h.onTokenize?.()
            return 10
        }
    },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)), tokenizeNum: vi.fn(async () => [] as number[]),
}))
vi.mock('../../characters', () => ({ createBlankChar: vi.fn(() => ({ name: '', chaId: '' })), getCharImage: vi.fn() }))
vi.mock('../../process/command', () => ({ processMultiCommand: vi.fn(async () => {}) }))
vi.mock('../../process/files/inlays', () => ({ getInlayAsset: vi.fn(), getInlayAssetBlob: vi.fn(async () => undefined), writeInlayImage: vi.fn(async () => 'x') }))
vi.mock('../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../../process/tts', () => ({ sayTTS: vi.fn(), isTTSVoiceMode: vi.fn(() => false) }))
vi.mock('../../characterCards', () => ({ exportCharacterCard: vi.fn(), importCharacterProcess: vi.fn() }))
vi.mock('../../rpack/rpack_js', () => ({ decodeRPack: vi.fn(), encodeRPack: vi.fn() }))
vi.mock('../../interchangeability', () => ({ convertCharacterToModule: vi.fn(), convertModuleToCharacter: vi.fn() }))
vi.mock('../../plugins/plugins.svelte', () => ({
    allowedDbKeys: [],
    customProviderStore: { providers: new Map() },
    getV2PluginAPIs: () => ({}),
    pluginV2: { editdisplay: new Set(), editoutput: new Set(), editprocess: new Set(), editinput: new Set(), chatOutput: new Set(), replacerbeforeRequest: new Set(), replacerafterRequest: new Set(), providers: new Map() },
    pluginProcess: vi.fn(),
}))
vi.mock('../../process/mcp/mcp', () => ({ getTools: vi.fn(async () => []), callTool: vi.fn() }))
vi.mock('../../process/mcp/pluginmcp', () => ({ registerMCPModule: vi.fn(), unregisterMCPModule: vi.fn() }))
vi.mock('../../process/transformers', () => ({ runTransformers: vi.fn(), runImageEmbedding: vi.fn(), runSummarizer: vi.fn(), runVITS: vi.fn() }))
vi.mock('../../process/webllm', () => ({ chatCompletion: vi.fn(async () => ''), unloadEngine: vi.fn() }))
vi.mock('../../model/modellist', async () => {
    const types = await import('../../model/types')
    return {
        LLMFlags: types.LLMFlags, LLMFormat: types.LLMFormat, LLMProvider: types.LLMProvider,
        getModelInfo: (id: string) => ({ id, name: id, shortName: id, internalID: id, format: types.LLMFormat.OpenAICompatible, provider: types.LLMProvider.OpenAI, tokenizer: 0, flags: [types.LLMFlags.hasFullSystemPrompt], parameters: [] }),
    }
})
vi.mock(import('../../process/request/secretKey'), async (importOriginal) => ({ ...(await importOriginal()), currentKey: vi.fn(async () => 'synthetic') }))
vi.mock('../../process/request/anthropic', () => ({ requestClaude: vi.fn() }))
vi.mock('../../process/request/google', () => ({ requestGoogleCloudVertex: vi.fn() }))
vi.mock('../../process/request/openAI/requests', () => {
    const provider = async (arg: { formated: Array<{ content: string }>, mode?: string }) => {
        const mode = arg.mode ?? '?'
        h.sent.push({ mode, text: arg.formated.map((m) => m.content).join('|') })
        await h.onSent?.(mode)
        return { type: 'success', result: 'S' }
    }
    return { requestOpenAI: provider, requestOpenAILegacyInstruct: provider, requestOpenAIResponseAPI: provider }
})
vi.mock('../../storage/database.svelte', async () => {
    const stores = await import('../../stores.svelte')
    const state = stores.DBState as unknown as { db: { characters?: Array<{ chatPage: number, chats?: unknown[] }> } }
    const current = () => state.db.characters?.[0]
    return { appVer: '0.0.0', presetTemplate: {}, changeToPreset: vi.fn(), setCurrentChat: vi.fn(), setDatabase: vi.fn(), getDatabase: vi.fn(() => state.db), getCurrentCharacter: vi.fn(current), getCurrentChat: vi.fn(() => { const c = current(); return c?.chats?.[c.chatPage] }) }
})
vi.mock('../../process/memory/hypamemory', () => ({
    HypaProcesser: class { vectors = []; async addText() {} async similaritySearch() { return [] } async similaritySearchScored() { return [] } },
    similarity: () => 0,
}))
vi.mock('../../process/stableDiff', () => ({ stableDiff: vi.fn(), generateAIImage: vi.fn(async () => null) }))
vi.mock('../../process/lorebook.svelte', () => ({ loadLoreBookV3Prompt: vi.fn(async () => ({ actives: [] })) }))
vi.mock('../../translator/translator', () => ({
    isExpTranslator: vi.fn(() => false), translate: vi.fn(async () => ''), translateWholeText: vi.fn(async (t: string) => t),
    runTranslator: vi.fn(async (t: string) => t), translateVox: vi.fn(async (t: string) => t), getLLMCache: vi.fn(), searchLLMCache: vi.fn(),
}))
vi.mock('../../gui/colorscheme', () => ({ changeColorScheme: vi.fn(), updateColorScheme: vi.fn(), updateTextThemeAndCSS: vi.fn() }))
vi.mock('../../process/coldstorage.svelte', () => ({ setColdStorageItem: vi.fn(), readColdStorageItem: vi.fn(), getColdStorageItem: vi.fn() }))
vi.mock('../../process/coldMemberRestore', () => ({ restoreColdCharacterByChaId: vi.fn(async () => false) }))

//#endregion

import { language } from 'src/lang'
import { notePluginReload, stampSendStart } from '../pluginReload'
import { generateAIImage } from '../../process/stableDiff'
import { HypaProcesser } from '../../process/memory/hypamemory'
import { createHypaV3Preset } from '../../process/memory/hypaV3Presets'
import { beginWork } from '../../process/chatOrigin'
import { clearRunningSends } from '../../process/tests/activeUnits.test-helpers'

let sendChat: typeof import('../../process/index.svelte').sendChat
let sendCharacterMessage: typeof import('../../process/sendCharacterMessage').sendCharacterMessage
let runTrigger: typeof import('../../process/triggers').runTrigger
let DBState: { db: Database }

beforeAll(async () => {
    const { readFile } = await import('node:fs/promises')
    const jsonLua = await readFile(fileURLToPath(new URL('../../../../public/lua/json.lua', import.meta.url)), 'utf8')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(jsonLua, { status: 200 })))
    await (await import('../../process/sendChunk')).loadRequestModule()
    sendChat = (await import('../../process/index.svelte')).sendChat
    sendCharacterMessage = (await import('../../process/sendCharacterMessage')).sendCharacterMessage
    runTrigger = (await import('../../process/triggers')).runTrigger
    DBState = (await import('../../stores.svelte')).DBState as unknown as { db: Database }
    const stores = await import('../../stores.svelte')
    ;(stores.selectedCharID as unknown as { set(v: number): void }).set(0)
}, 60000)

//#region fixtures

type Engine = 'hypaV3' | 'hypaV2' | 'supaMemory' | 'none'

const ENGINES: Record<Engine, Record<string, unknown>> = {
    hypaV3: {
        hypaV3: true, supaModelType: 'subModel',
        hypaV3Presets: [createHypaV3Preset('p', { maxChatsPerSummary: 2, queryChatCount: 1, recentMemoryRatio: 0, similarMemoryRatio: 0, summarizationRequestsPerMinute: 1000 })],
        hypaV3PresetId: 0,
    },
    hypaV2: { hypav2: true, supaModelType: 'subModel', hypaChunkSize: 20, hypaAllocatedTokens: 0 },
    supaMemory: { supaModelType: 'subModel', maxSupaChunkSize: 20 },
    none: { supaModelType: 'none' },
}

/** A chat long enough that every engine has to summarise several times. */
function story(): Message[] {
    return Array.from({ length: 16 }, (_, i): Message => ({
        role: i % 2 ? 'char' : 'user', data: `message ${i}`, chatId: `m${i}`, time: 1,
    } as unknown as Message))
}

function install(engine: Engine, trigger: unknown[] = [], overrides: Record<string, unknown> = {}): void {
    const long = engine !== 'none'
    const character = {
        chaId: 'char-0', name: 'c', type: 'character', chatPage: 0, firstMessage: 'Hello!', alternateGreetings: [], desc: '', bias: [],
        supaMemory: long, lowLevelAccess: true, triggerscript: trigger, customscript: [], globalLore: [], modules: [], defaultVariables: '', exampleMessage: '',
        emotionImages: [], reloadKeys: 0, utilityBot: false, inlayViewScreen: false,
        chats: [{ id: 'chat-origin', note: '', name: '', localLore: [], fmIndex: -1, message: long ? story() : [{ role: 'user', data: 'Hi', time: 1 }], scriptstate: {}, modules: [] }],
    }
    DBState.db = {
        formatversion: 5, botPresetsId: 0, botPresets: [], modules: [], enabledModules: [], loadouts: [], plugins: [], pluginCustomStorage: {},
        characterOrder: ['char-0'], characters: [character], statics: { messages: 0 }, aiModel: 'gpt-3.5-turbo', subModel: 'gpt-3.5-turbo',
        maxContext: long ? 140 : 100000, maxResponse: 10, temperature: 80, bias: [], mainPrompt: '', globalNote: '', jailbreakToggle: false,
        chainOfThought: false, personaPrompt: false, promptPreprocess: false, additionalPrompt: '', descriptionPrefix: '',
        formatingOrder: ['main', 'description', 'personaPrompt', 'chats', 'lastChat', 'jailbreak', 'lorebook', 'globalNote', 'authorNote'],
        promptInfoInsideChat: false, autoContinueMinTokens: 0, autoContinueChat: false, igpPrompt: '', notification: false,
        removeIncompleteResponse: false, streamingDisplayOptimizationMode: 'off', ttsAutoSpeech: false, presetChain: '', outputImageModal: false,
        rememberToolUsage: false, hypav2: false, hypaV3: false, hanuraiEnable: false, inlayErrorResponse: false, username: 'User',
        supaMemoryPrompt: '', supaModelType: 'none', templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 2, banCharacterset: [],
        personas: [], selectedPersona: 0, seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, useStreaming: false,
        ...ENGINES[engine],
        ...overrides,
    } as unknown as Database
}

const liveChat = (): Chat => (DBState.db.characters[0] as unknown as { chats: Chat[] }).chats[0]
const modes = () => h.sent.map((s) => s.mode)
const memoryRequests = () => modes().filter((mode) => mode === 'memory').length

/** Raises the reload counter while the first request of `mode` is out, as a reload during that request does. */
function reloadDuringFirst(mode: string): void {
    let done = false
    h.onSent = (sentMode) => {
        if (!done && sentMode === mode) {
            done = true
            notePluginReload()
        }
    }
}

function expectEndedOnce() {
    expect(alertErrorMock).toHaveBeenCalledTimes(1)
    expect(alertErrorMock.mock.calls[0][0]).toBe(language.pluginsPage.reloadEndedSend)
}

beforeEach(() => {
    h.sent.length = 0
    h.onSent = null
    h.onTokenize = null
    alertErrorMock.mockReset()
    clearRunningSends()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'debug').mockImplementation(() => {})
})

afterEach(() => {
    vi.restoreAllMocks()
})

//#endregion

const ENGINE_NAMES = [['hypaV3'], ['hypaV2'], ['supaMemory']] as const

describe('a reload while a send makes its memory summaries', () => {
    test.each(ENGINE_NAMES)('G: %s with no reload summarises several times and sends the reply request', async (engine) => {
        install(engine)

        expect(await sendChat()).toBe(true)

        expect(memoryRequests()).toBeGreaterThan(1)
        expect(modes().filter((mode) => mode === 'model')).toHaveLength(1)
        expect(alertErrorMock).not.toHaveBeenCalled()
    })

    test.each(ENGINE_NAMES)('R24: %s: a reload during the first summary leaves no further request, one error and the message', async (engine) => {
        install(engine)
        const before = liveChat().message.map((m) => m.data)
        reloadDuringFirst('memory')

        expect(await sendChat()).toBe(false)

        expect(modes()).toEqual(['memory'])
        expectEndedOnce()
        expect(liveChat().message.map((m) => m.data)).toEqual(before)
    })

    test.each(ENGINE_NAMES)('R24: %s: a reload before the first summary leaves no request at all', async (engine) => {
        install(engine)
        let done = false
        h.onTokenize = () => {
            if (!done) {
                done = true
                notePluginReload()
            }
        }

        expect(await sendChat()).toBe(false)

        expect(modes()).toEqual([])
        expectEndedOnce()
    })

    test('R24: the auto-continue of a send that was reloaded during its reply makes no summary', async () => {
        install('hypaV3', [], { autoContinueChat: true })
        reloadDuringFirst('model')

        await sendChat()

        expect(modes().slice(modes().indexOf('model') + 1)).toEqual([])
        expectEndedOnce()
    })

    test.each(ENGINE_NAMES)('G: %s: a send after the reload, with the same chat, summarises and goes out', async (engine) => {
        install(engine)
        reloadDuringFirst('memory')
        await sendChat()
        h.sent.length = 0
        h.onSent = null
        alertErrorMock.mockClear()

        expect(await sendChat()).toBe(true)

        expect(modes().filter((mode) => mode === 'model')).toHaveLength(1)
        expect(alertErrorMock).not.toHaveBeenCalled()
    })

    test('G: an origin object a caller uses for two sends is not held by the reload between them', async () => {
        install('hypaV3')
        const origin = { chaId: 'char-0', chatId: 'chat-origin' }
        expect(await sendChat(-1, { origin })).toBe(true)
        notePluginReload()
        install('hypaV3')
        h.sent.length = 0

        expect(await sendChat(-1, { origin })).toBe(true)

        expect(memoryRequests()).toBeGreaterThan(1)
        expect(modes().filter((mode) => mode === 'model')).toHaveLength(1)
        expect(alertErrorMock).not.toHaveBeenCalled()
    })

    test('G: a Stop during a summary shows no reload error, and a later send goes out', async () => {
        install('hypaV3')
        const controller = new AbortController()
        h.onSent = () => { controller.abort() }

        expect(await sendChat(-1, { signal: controller.signal })).toBe(false)

        expect(alertErrorMock).not.toHaveBeenCalled()
        h.onSent = null
        expect(await sendChat()).toBe(true)
    })
})

describe('a reload while a send makes its summaries with an old OpenAI model', () => {
    const LEGACY = [['hypaV2'], ['supaMemory']] as const
    const model = { supaModelType: 'instruct35', supaMemoryKey: 'synthetic' }

    test.each(LEGACY)('G: %s with no reload summarises several times and sends the reply request', async (engine) => {
        install(engine, [], model)

        expect(await sendChat()).toBe(true)

        expect(modes().filter((mode) => mode === 'legacy').length).toBeGreaterThan(1)
        expect(modes().filter((mode) => mode === 'model')).toHaveLength(1)
        expect(alertErrorMock).not.toHaveBeenCalled()
    })

    test.each(LEGACY)('R26: %s: a reload during the first summary leaves no further request, one error and the message', async (engine) => {
        install(engine, [], model)
        const before = liveChat().message.map((m) => m.data)
        reloadDuringFirst('legacy')

        expect(await sendChat()).toBe(false)

        expect(modes()).toEqual(['legacy'])
        expectEndedOnce()
        expect(liveChat().message.map((m) => m.data)).toEqual(before)
    })
})

const luaStart = [{
    comment: 'lua', type: 'start', conditions: [],
    effect: [{ type: 'triggerlua', code: 'onStart = async(function(id) LLM(id, {{role="user", content="one"}}) LLM(id, {{role="user", content="two"}}) end)' }],
}]
const llmStart = (type: string) => [{
    comment: 'llm', type, conditions: [], lowLevelAccess: true,
    effect: [
        { type: 'runLLM', value: 'one', inputVar: 'a', indent: 0 },
        { type: 'runLLM', value: 'two', inputVar: 'b', indent: 0 },
    ],
}]

const imageStart = (type: string, image: Record<string, unknown>) => [{
    comment: 'img', type, conditions: [], lowLevelAccess: true,
    effect: [{ type: 'runLLM', value: 'one', inputVar: 'a', indent: 0 }, image],
}]
const IMAGE = { type: 'runImgGen', value: 'scene', negValue: '', inputVar: 'b', indent: 0 }
const IMAGE_V2 = { type: 'v2ImgGen', value: 'scene', valueType: 'value', negValue: '', negValueType: 'value', outputVar: 'b', indent: 0 }
const luaImage = [{
    comment: 'lua', type: 'start', conditions: [],
    effect: [{ type: 'triggerlua', code: 'onStart = async(function(id) LLM(id, {{role="user", content="one"}}) generateImage(id, "scene"):await() end)' }],
}]

describe('a reload while a send runs a trigger or script that makes an image', () => {
    const CASES = [['a trigger', imageStart('start', IMAGE)], ['a v2 trigger', imageStart('start', IMAGE_V2)], ['a Lua script', luaImage]] as const

    beforeEach(() => {
        vi.mocked(generateAIImage).mockClear()
    })

    test.each(CASES)('G: %s with no reload asks for the image', async (_name, trigger) => {
        install('none', [...trigger])

        expect(await sendChat()).toBe(true)

        expect(generateAIImage).toHaveBeenCalledTimes(1)
    })

    test.each(CASES)('R28: %s: no image is asked for after the reload', async (_name, trigger) => {
        install('none', [...trigger])
        reloadDuringFirst('model')

        expect(await sendChat()).toBe(false)

        expect(generateAIImage).not.toHaveBeenCalled()
        expectEndedOnce()
    })

    test('G: a trigger run by hand after a reload still asks for the image', async () => {
        install('none', [...imageStart('start', IMAGE)])
        notePluginReload()

        await runTrigger(DBState.db.characters[0] as never, 'start', { chat: liveChat(), origin: { chaId: 'char-0', chatId: 'chat-origin' } })

        expect(generateAIImage).toHaveBeenCalledTimes(1)
    })
})

describe('a reload while the reply of a send with emotion images is on its way', () => {
    const METHODS = [['decision'], ['embedding'], ['submodel']] as const

    function installEmotion(method: string) {
        install('none', [], { emotionProcesser: method, openrouterKey: 'synthetic' })
        Object.assign(DBState.db.characters[0], { viewScreen: 'emotion', emotionImages: [['happy', 'a.png'], ['sad', 'b.png']] })
        // Every way a method asks: a direct request and a sub-model request reach `h.sent`, an embedding reaches this.
        const embedded = vi.spyOn(HypaProcesser.prototype, 'addText')
        return () => embedded.mock.calls.length + modes().filter((mode) => mode !== 'model').length
    }

    test.each(METHODS)('G: %s with no reload asks for the emotion once', async (method) => {
        const asked = installEmotion(method)

        await sendChat()

        expect(asked()).toBe(1)
    })

    test.each(METHODS)('R27: %s: the reply is kept and no emotion is asked for', async (method) => {
        const asked = installEmotion(method)
        reloadDuringFirst('model')

        await sendChat()

        expect(asked()).toBe(0)
        expect(liveChat().message.at(-1)?.data).toBe('S')
        expectEndedOnce()
    })
})

describe('a reload while a send runs a trigger or script that calls the model', () => {
    test.each([['a trigger', llmStart('start')], ['a Lua script', luaStart]] as const)('G: %s with no reload sends both calls and the reply request', async (_name, trigger) => {
        install('none', [...trigger])

        expect(await sendChat()).toBe(true)

        expect(h.sent).toHaveLength(3)
        expect(alertErrorMock).not.toHaveBeenCalled()
    })

    test.each([['a trigger', llmStart('start')], ['a Lua script', luaStart]] as const)('R25: %s: a call started after the reload is refused', async (_name, trigger) => {
        install('none', [...trigger])
        reloadDuringFirst('model')

        expect(await sendChat()).toBe(false)

        expect(h.sent.map((s) => s.text)).toEqual(['one'])
        expectEndedOnce()
    })

    test.each([['a trigger', llmStart('manual')], ['a Lua script', luaStart]] as const)('G: %s run by hand after a reload is not refused', async (name, trigger) => {
        install('none', [...trigger])
        notePluginReload()
        const owner = DBState.db.characters[0]
        const manual = name === 'a Lua script' ? { mode: 'start' as const } : { mode: 'manual' as const, manualName: 'llm' }

        await runTrigger(owner as never, manual.mode, { chat: liveChat(), origin: { chaId: 'char-0', chatId: 'chat-origin' }, manualName: 'manualName' in manual ? manual.manualName : undefined })

        expect(h.sent.map((s) => s.text)).toEqual(['one', 'two'])
    })

    test('R25: the input trigger of a composer take: a call started after the reload is refused', async () => {
        install('none', llmStart('input'))
        reloadDuringFirst('model')
        const owner = DBState.db.characters[0] as never
        const startChat = liveChat()
        const controller = new AbortController()
        stampSendStart(controller.signal)
        const workHandle = beginWork(owner, startChat)!

        await expect(sendCharacterMessage(workHandle, owner, startChat, 'typed', controller.signal, () => {})).rejects.toThrow(language.pluginsPage.reloadEndedSend)

        workHandle.end()
        expect(h.sent.map((s) => s.text)).toEqual(['one'])
    })
})
