/**
 * With Claude Batching on, only a request whose caller wants a stream is sent as a batch: the main chat send, a chat
 * reply shown elsewhere (`shownReply`) and a caller that asked for a stream. Every other caller is sent as one normal
 * request, and places system messages as a request without batching does.
 *
 * Drives the real `requestChatData`, `requestChatDataMain` and `requestClaude`. Mocked: the transport, the database,
 * store and plugin modules, so nothing here says anything about a live provider or a native backend. Tests whose title
 * starts with `guard:` pass with or without the rule.
 */
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'
import '../../polyfill'

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
    /** Every provider request, `globalFetch` and `fetchNative` together, with the body as it was sent. */
    sent: [] as Array<{ url: string, body: Record<string, unknown> }>,
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../storage/characterSaveMarks', () => ({ markCharacterForSave: () => {} }))
vi.mock('../../stores.svelte', () => ({
    get DBState() { return { db: h.db } },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''), bodyIntercepterStore: [],
}))
vi.mock('../../alert', () => ({
    alertError: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(),
}))
vi.mock('../../globalApi.svelte', () => ({
    fetchNative: vi.fn(async (url: string, options: { body: string }) => {
        const parsed = JSON.parse(options.body) as { requests?: Array<{ params: Record<string, unknown> }> }
        h.sent.push({ url, body: parsed.requests?.[0].params ?? parsed })
        return new Response(JSON.stringify({ id: 'batch-1' }), { status: 200 })
    }),
    globalFetch: vi.fn(async (url: string, options: { body: Record<string, unknown> }) => {
        h.sent.push({ url, body: structuredClone(options.body) })
        return { ok: true, status: 200, data: { content: [{ type: 'text', text: 'done' }], stop_reason: 'end_turn' } }
    }),
    addFetchLog: vi.fn(), textifyReadableStream: vi.fn(),
    readImage: vi.fn(), aiWatermarkingLawApplies: vi.fn(() => false), getFileSrc: vi.fn(async () => ''),
    forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
    AppendableBuffer: class {}, LocalWriter: class {}, VirtualWriter: class {}, downloadFile: vi.fn(), saveAsset: vi.fn(async () => ''),
}))
vi.mock('../../tokenizer', () => ({
    ChatTokenizer: class { constructor(_a: number, _b: string) {} async tokenizeChat() { return 1 } },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)), tokenizeNum: vi.fn(async () => [] as number[]),
}))
vi.mock('../../characters', () => ({ createBlankChar: vi.fn(() => ({ name: '', chaId: '' })), getCharImage: vi.fn() }))
vi.mock('../command', () => ({ processMultiCommand: vi.fn(async () => {}) }))
vi.mock('../files/inlays', () => ({
    getInlayAsset: vi.fn(), getInlayAssetBlob: vi.fn(async () => undefined), writeInlayImage: vi.fn(async () => 'x'), supportsInlayImage: vi.fn(() => false),
}))
vi.mock('../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../tts', () => ({ sayTTS: vi.fn() }))
vi.mock('../../plugins/plugins.svelte', () => ({
    pluginV2: {
        editdisplay: new Set(), editoutput: new Set(), editprocess: new Set(), editinput: new Set(), chatOutput: new Set(),
        replacerbeforeRequest: new Set(), replacerafterRequest: new Set(), providers: new Map(),
    },
    pluginProcess: vi.fn(),
    customProviderStore: writable([]),
}))
vi.mock('../mcp/mcp', () => ({ getTools: vi.fn(async () => []), callTool: vi.fn(), decodeToolCall: vi.fn(), encodeToolCall: vi.fn(async () => '') }))
vi.mock('../transformers', () => ({ runTransformers: vi.fn(async () => ({ generated_text: '' })), runImageEmbedding: vi.fn() }))
vi.mock('../../storage/database.svelte', () => ({
    appVer: '0.0.0', presetTemplate: {}, changeToPreset: vi.fn(), setCurrentChat: vi.fn(), setDatabase: vi.fn(),
    getDatabase: vi.fn(() => h.db), getCurrentCharacter: vi.fn(), getCurrentChat: vi.fn(),
}))

type Msg = { role: string, content: string }
type Result = { type: string, result: unknown }
type Send = (arg: Record<string, unknown>, model: string) => Promise<Result>

let requestChatData: Send
let requestChatDataMain: Send

beforeAll(async () => {
    const request = await import('./request')
    requestChatData = request.requestChatData as never
    requestChatDataMain = request.requestChatDataMain as never
}, 60_000)

const MODEL = 'claude-3-5-sonnet-20241022'
const FLAGGED = 'claude-opus-5'
const MESSAGES = 'https://api.anthropic.com/v1/messages'
const BATCHES = MESSAGES + '/batches'

function install(extra: Record<string, unknown> = {}): void {
    for (const key of Object.keys(h.db)) { delete h.db[key] }
    Object.assign(h.db, {
        characters: [], enabledModules: [], modules: [], templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 0, banCharacterset: [],
        aiModel: MODEL, subModel: MODEL, claudeAPIKey: 'k', thinkingType: 'off', maxResponse: 100, temperature: 80, maxContext: 4000,
        seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, customModels: [], additionalParams: [], modelTools: [],
        cipherChat: false, newOAIHandle: false, useStreaming: true, useInstructPrompt: false, claudeBatching: true,
        ...extra,
    } as unknown as Database)
}

beforeEach(() => {
    h.sent.length = 0
    install()
})

const prompt = (): Msg[] => [{ role: 'user', content: 'hi' }]
const ask = (send: Send, extra: Record<string, unknown>, formated: Msg[] = prompt()) =>
    send({ formated, bias: {}, noMultiGen: true, ...extra }, 'model')
const urls = () => h.sent.map((request) => request.url)

describe('a background request is not sent as a batch', () => {
    const ROWS: Array<[string, Record<string, unknown>, boolean]> = []
    for (const wrapper of ['requestChatData', 'requestChatDataMain']) {
        for (const useStreaming of [false, undefined]) {
            for (const setting of [true, false]) {
                ROWS.push([wrapper, { useStreaming }, setting])
            }
        }
    }

    test.each(ROWS)('T1: %s with %j and Response streaming %s sends one normal request and returns the text', async (wrapper, extra, setting) => {
        install({ useStreaming: setting })

        const result = await ask(wrapper === 'requestChatData' ? requestChatData : requestChatDataMain, extra)

        expect(urls()).toEqual([MESSAGES])
        expect(result).toMatchObject({ type: 'success', result: 'done' })
    })
})

describe('a request that wants a stream is still sent as a batch', () => {
    test.each([false, true])('guard: T2: the main chat send with Response streaming off, escape %s', async (escape) => {
        install({ useStreaming: false })

        const result = await ask(requestChatData, { mainSend: true, useStreaming: true, escape })

        expect(urls()).toEqual([BATCHES])
        expect(result.type).toBe('streaming')
    })

    test('guard: T2: the main chat send without a stream wish of its own', async () => {
        const result = await ask(requestChatData, { mainSend: true })

        expect(urls()).toEqual([BATCHES])
        expect(result.type).toBe('streaming')
    })

    test('guard: T3: a chat reply shown elsewhere with no stream wish', async () => {
        const result = await ask(requestChatDataMain, { shownReply: true, useStreaming: false })

        expect(urls()).toEqual([BATCHES])
        expect(result.type).toBe('streaming')
    })

    test('guard: T4: a caller that asks for a stream with Response streaming off', async () => {
        install({ useStreaming: false })

        const result = await ask(requestChatData, { useStreaming: true })

        expect(urls()).toEqual([BATCHES])
        expect(result.type).toBe('streaming')
    })
})

describe('mid-conversation system messages follow the decision of the attempt', () => {
    const system = (): Msg[] => [
        { role: 'system', content: 'L' }, { role: 'user', content: 'U1' }, { role: 'system', content: 'S' }, { role: 'assistant', content: 'A1' },
    ]
    const systems = () => (h.sent[0].body.messages as Array<{ role: string }>).filter((message) => message.role === 'system')

    test('T5: a background request on a flagged model places the system message', async () => {
        install({ aiModel: FLAGGED, subModel: FLAGGED })

        await ask(requestChatData, { useStreaming: false }, system())

        expect(systems()).toHaveLength(1)
        expect(JSON.stringify(h.sent[0].body.messages)).not.toContain('system: S')
    })

    test('guard: T5: a batched request on a flagged model carries none', async () => {
        install({ aiModel: FLAGGED, subModel: FLAGGED })

        await ask(requestChatData, { mainSend: true }, system())

        expect(urls()).toEqual([BATCHES])
        expect(systems()).toEqual([])
        expect(JSON.stringify(h.sent[0].body.messages)).toContain('system: S')
    })
})
