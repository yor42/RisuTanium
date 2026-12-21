/**
 * The finish reason of an OpenAI-compatible reply at the request level: the streamed chunk that reaches the consumer
 * carries `__finish_reason` beside its generation keys, including after a tool round, and the non-streamed Mistral and
 * OpenAI-compatible replies carry `finishReason`. Drives the real `requestChatData` over the module mocks of
 * `nativeReplyProviderStreams.test.ts` (copied: each suite mocks its own graph). `fetchNative` and `globalFetch` are
 * mocks, so nothing here says anything about native behaviour.
 */
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'
import '../../polyfill'
import { resetKeyRings } from './keyRing'
import type { fetchNative as FetchNative, globalFetch as GlobalFetch } from '../../globalApi.svelte'

type FetchArg = NonNullable<Parameters<typeof FetchNative>[1]>

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../storage/characterSaveMarks', () => ({ markCharacterForSave: vi.fn() }))
vi.mock('../../stores.svelte', () => ({
    DBState: { db: {} },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    bodyIntercepterStore: [],
}))
vi.mock('../../alert', () => ({
    alertError: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(),
}))
vi.mock('../../globalApi.svelte', () => ({
    fetchNative: vi.fn(),
    globalFetch: vi.fn(),
    addFetchLog: vi.fn(), textifyReadableStream: vi.fn(async (body: ReadableStream<Uint8Array>) => new Response(body).text()),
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
    saveInlayedSignature: vi.fn(), setInlayAsset: vi.fn(),
}))
vi.mock('../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../tts', () => ({ sayTTS: vi.fn() }))
vi.mock('../../plugins/plugins.svelte', () => ({
    pluginV2: {
        editdisplay: new Set(), editoutput: new Set(), editprocess: new Set(), editinput: new Set(), chatOutput: new Set(),
        replacerbeforeRequest: new Set(), replacerafterRequest: new Set(), providers: new Map(),
    },
    pluginProcess: vi.fn(),
}))
vi.mock('../mcp/mcp', () => ({ getTools: vi.fn(async () => []), callTool: vi.fn(), decodeToolCall: vi.fn(), encodeToolCall: vi.fn() }))
vi.mock('../../storage/database.svelte', async () => {
    const stores = await import('../../stores.svelte')
    const state = stores.DBState as unknown as { db: object }
    return {
        appVer: '0.0.0', presetTemplate: {}, changeToPreset: vi.fn(), setCurrentChat: vi.fn(), setDatabase: vi.fn(),
        getDatabase: vi.fn(() => state.db), getCurrentCharacter: vi.fn(() => undefined), getCurrentChat: vi.fn(() => undefined),
    }
})

type Result = { type: string, result: unknown, finishReason?: string }
let requestChatData: (arg: Record<string, unknown>, model: string, abortSignal?: AbortSignal | null) => Promise<Result>
let DBState: { db: Database }
let fetchNativeMock: typeof FetchNative
let globalFetchMock: typeof GlobalFetch

const KEY = '0b9c1a7e-0000-4000-8000-000000000001'
const event = (choice: Record<string, unknown>) => 'data: ' + JSON.stringify({ id: 'chatcmpl-abc123', object: 'chat.completion.chunk', model: 'gpt-4o', choices: [choice] }) + '\n\n'
const textEvent = (text: string) => event({ index: 0, delta: { content: text }, finish_reason: null })
const finishEvent = (reason: string) => event({ index: 0, delta: {}, finish_reason: reason })
const toolEvent = event({ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'f', arguments: '{}' } }] }, finish_reason: null })
const sseOf = (...events: string[]) => new Response(events.join('') + 'data: [DONE]\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
const calls: FetchArg[] = []

beforeAll(async () => {
    const requestModule = await import('./request')
    requestChatData = requestModule.requestChatData as never
    DBState = (await import('../../stores.svelte')).DBState as unknown as { db: Database }
    const api = await import('../../globalApi.svelte')
    fetchNativeMock = api.fetchNative
    globalFetchMock = api.globalFetch
}, 60_000)

function installDb(extra: Record<string, unknown> = {}): void {
    DBState.db = {
        characters: [], enabledModules: [], modules: [], templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 0, banCharacterset: [],
        aiModel: 'gpt4o', subModel: 'gpt4o', maxResponse: 100, temperature: 80, maxContext: 4000, username: 'GlobalUser', personas: [], selectedPersona: 0,
        seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, customModels: [], additionalParams: [],
        cipherChat: false, newOAIHandle: false, useStreaming: true, openAIKey: 'sk-test',
        instructChatTemplate: 'chatml', localStopStrings: ['{{char}}:', '{{user}}:'],
        google: { accessToken: '', projectId: 'proj' }, vertexRegion: 'us-central1', vertexAccessTokenExpires: 0, vertexAccessToken: '',
        claudeAPIKey: '', mistralKey: 'mk', cohereAPIKey: '', ollamaApiKey: '', nanogptKey: '', openrouterKey: '', proxyKey: '',
        OaiCompAPIKeys: {}, ollamaCloudModel: 'cloud-m', ollamaModel: 'local-m', ollamaThinkingMode: 'default',
        modelTools: [], customAPIFormat: 0,
        ...extra,
    } as unknown as Database
}

function script(answer: (n: number) => Response): void {
    vi.mocked(fetchNativeMock).mockImplementation(async (_url: string, arg: FetchArg) => {
        calls.push(arg)
        return answer(calls.length)
    })
}

function ask(extra: Record<string, unknown> = {}) {
    return requestChatData({
        formated: [{ role: 'system', content: 'ORIG' }, { role: 'user', content: 'hi' }], bias: {}, useStreaming: true, noMultiGen: true, tools: [],
        chatId: KEY, usageInputEstimate: 7, ...extra,
    }, 'model', null).catch((error: unknown) => ({ type: 'threw', result: error }) as Result)
}

/** Every chunk of the stream, in order: the consumer reads the whole object, not only generation 0. */
async function drainChunks(out: Result): Promise<Record<string, string>[]> {
    expect(out.type).toBe('streaming')
    const reader = (out.result as ReadableStream<Record<string, string>>).getReader()
    const chunks: Record<string, string>[] = []
    for (;;) {
        const { done, value } = await reader.read()
        if (done) { return chunks }
        chunks.push({ ...value })
    }
}

beforeEach(() => {
    calls.length = 0
    resetKeyRings()
    installDb()
    script(() => sseOf(textEvent('Hello'), finishEvent('length')))
})

describe('a streamed OpenAI-compatible reply', () => {
    test('the last chunk carries the finish reason beside generation 0', async () => {
        const chunks = await drainChunks(await ask())
        const last = chunks[chunks.length - 1]
        expect(last['0']).toBe('Hello')
        expect(last['__finish_reason']).toBe('length')
    })

    test('after a tool round the last chunk carries the reason of the follow-up round', async () => {
        script((n) => (n === 1 ? sseOf(toolEvent, finishEvent('tool_calls')) : sseOf(textEvent('Done'), finishEvent('length'))))
        const chunks = await drainChunks(await ask())
        expect(calls).toHaveLength(2)
        const last = chunks[chunks.length - 1]
        expect(last['0']).toContain('Done')
        expect(last['__finish_reason']).toBe('length')
    })

    test('a stream that never names a reason carries no key', async () => {
        script(() => sseOf(textEvent('Hello')))
        const chunks = await drainChunks(await ask())
        expect(Object.keys(chunks[chunks.length - 1])).toEqual(['0'])
    })
})

describe('a non-streamed reply', () => {
    test('Mistral carries the finish reason of its first choice', async () => {
        installDb({ aiModel: 'mistral-small-latest', subModel: 'mistral-small-latest' })
        vi.mocked(globalFetchMock).mockResolvedValue({ ok: true, status: 200, headers: {}, data: { choices: [{ message: { content: 'Hello' }, finish_reason: 'length' }] } } as never)
        const out = await ask({ useStreaming: false })
        expect(out).toMatchObject({ type: 'success', result: 'Hello', finishReason: 'length' })
    })

    test('an OpenAI-compatible body carries the finish reason of its first choice', async () => {
        vi.mocked(globalFetchMock).mockResolvedValue({ ok: true, status: 200, headers: {}, data: { choices: [{ message: { content: 'Hello' }, finish_reason: 'length' }] } } as never)
        const out = await ask({ useStreaming: false })
        expect(out).toMatchObject({ type: 'success', result: 'Hello', finishReason: 'length' })
    })
})
