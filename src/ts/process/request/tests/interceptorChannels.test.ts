/**
 * No plugin body interceptor is called for a request whose abort signal is registered through
 * `suppressInterceptorsFor`, on any channel or adapter: every `interceptor:` site of the request modules is a row
 * below, each driven twice. With a registered signal the row's kind is never recorded by the interceptor; with an
 * unregistered signal it is (proving the row reaches its site). The last block scans the sources so that a new
 * interceptor site without a row fails when written as an `interceptor` property (keyed or shorthand) or a direct
 * `notifyBodyInterceptors(` call; an aliased notify call or an assignment to `.interceptor` is not detected.
 *
 * Drives the real `requestChatDataMain`, the real provider request modules, the real `globalFetch` and `fetchNative`
 * and the real interceptor loop. Mocked: the platform packages, the page's `fetch` (a fake proxy that records what it
 * is sent and answers from a queue), `callTool`, the SigV4 signer (Bedrock), the stores and the collaborators of the
 * request path. Nothing here says anything about a native backend or a live provider.
 *
 * Tests whose title starts with `guard:` pass with or without the change and pin behaviour that must be preserved.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Database } from '../../../storage/database.svelte'
import '../../../polyfill'
import { LLMFormat } from '../../../model/types'
import { absorbLegacyForTest } from '../../../connections/tests/legacyFixture'
import { suppressInterceptorsFor } from '../interceptorSuppression'

//#region module mocks

const h = vi.hoisted(() => ({
    interceptors: [] as Array<{ id: string, callback: (body: unknown, type: string) => Promise<unknown> }>,
    seen: [] as string[],
    sent: [] as Array<{ url: string, body: string }>,
    replies: [] as Array<{ status: number, body?: unknown, sse?: string, after?: () => void }>,
}))

// The signer is not under test: the request keeps the headers it was built with.
vi.mock('@smithy/signature-v4', () => ({ SignatureV4: class { async sign(request: { headers: Record<string, string> }) { return { headers: request.headers } } } }))
vi.mock('../vertexToken', () => ({ vertexAccessToken: async () => ({ kind: 'token', token: 'cached-token' }), vertexTokenTicket: () => 0 }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/api/core', () => ({ convertFileSrc: vi.fn((p: string) => p), invoke: vi.fn() }))
vi.mock('@tauri-apps/api/path', () => ({ appDataDir: vi.fn(async () => '/appdata'), join: vi.fn(async (...p: string[]) => p.join('/')), basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/plugin-shell', () => ({ open: vi.fn(async () => {}) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: vi.fn() }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: vi.fn(async () => null), open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => vi.fn()) }))
vi.mock('src/ts/vendor/streamSaver', () => ({ default: { useBlobFallback: false, createWriteStream: () => ({ ready: Promise.resolve(), writable: { getWriter: () => ({ write: async () => {}, close: async () => {} }) } }) } }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
vi.mock('../../../storage/characterSaveMarks', () => ({ markCharacterForSave: vi.fn(), installCharacterSaveMarks: vi.fn(), appendIfAbsent: vi.fn() }))

vi.mock('../../../stores.svelte', () => ({
    DBState: { db: {} },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    botMakerMode: writable(false), LoadingStatusState: { text: '' }, savingStoppedReason: writable(null),
    frozenSaveKeysStore: writable([]), peerWaitingStatus: writable(null), MobileGUI: writable(false), loadedStore: writable(false),
    bodyIntercepterStore: h.interceptors,
}))

vi.mock('../../../alert', () => ({
    alertError: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(),
    alertMd: vi.fn(), waitAlert: vi.fn(async () => {}), alertNormalWait: vi.fn(), alertAddCharacter: vi.fn(),
}))

vi.mock('../../../storage/nodeStorage', () => ({ getNodeServerProxyAuth: vi.fn(async () => null) }))
vi.mock('../../../update', () => ({ checkRisuUpdate: vi.fn(async () => {}) }))
vi.mock('../../../plugins/plugins.svelte', () => ({
    loadPlugins: vi.fn(async () => {}),
    pluginV2: {
        editdisplay: new Set(), editoutput: new Set(), editprocess: new Set(), editinput: new Set(), chatOutput: new Set(),
        replacerbeforeRequest: new Set(), replacerafterRequest: new Set(), providers: new Map(),
    },
    pluginProcess: vi.fn(),
}))
vi.mock('../../../characterCards', () => ({ characterURLImport: vi.fn(), hubURL: 'https://example.invalid' }))
vi.mock('../../../storage/dbChangeEffects.svelte', () => ({ registerDbChangeEffects: vi.fn() }))
vi.mock('../../../storage/autoStorage', () => ({ AutoStorage: class { async getItem() { return null } async setItem() {} async keys() { return [] as string[] } async removeItem() {} } }))
vi.mock('../../../gui/animation', () => ({ updateAnimationSpeed: vi.fn() }))
vi.mock('../../../gui/colorscheme', () => ({ updateColorScheme: vi.fn(), updateTextThemeAndCSS: vi.fn() }))
vi.mock('../../../observer.svelte', () => ({ startObserveDom: vi.fn(), registerClaudeObserver: vi.fn() }))
vi.mock('../../../gui/guisize', () => ({ updateGuisize: vi.fn() }))
vi.mock('../../../hotkey', () => ({ initMobileGesture: vi.fn() }))
vi.mock('../../modules', () => ({ moduleUpdate: vi.fn(async () => {}) }))
vi.mock('../../coldstorage.svelte', () => ({ getColdStorageItem: vi.fn() }))

vi.mock('../../../tokenizer', () => ({
    ChatTokenizer: class { constructor(_a: number, _b: string) {} async tokenizeChat() { return 1 } },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)), tokenizeNum: vi.fn(async () => [] as number[]),
}))

vi.mock('../../../characters', () => ({ createBlankChar: vi.fn(() => ({ name: '', chaId: '' })), getCharImage: vi.fn(), updateLorebooks: vi.fn((v: unknown) => v) }))
vi.mock('../../command', () => ({ processMultiCommand: vi.fn(async () => {}) }))
vi.mock('../../files/inlays', () => ({
    getInlayAsset: vi.fn(), getInlayAssetBlob: vi.fn(async () => undefined), writeInlayImage: vi.fn(async () => 'x'), supportsInlayImage: vi.fn(() => false),
    saveInlayedSignature: vi.fn(), setInlayAsset: vi.fn(),
}))
vi.mock('../../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../../tts', () => ({ sayTTS: vi.fn() }))
vi.mock('../../mcp/mcp', () => ({ getTools: vi.fn(async () => []), callTool: vi.fn(async () => [{ type: 'text', text: 'listing' }]), decodeToolCall: vi.fn(), encodeToolCall: vi.fn() }))

vi.mock('../../../util', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../util')>()),
    sleep: async () => {},
}))

vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))

vi.mock('../../../storage/database.svelte', async () => {
    const stores = await import('../../../stores.svelte')
    const state = stores.DBState as unknown as { db: object }
    return {
        appVer: '0.0.0', appSubVer: '', presetTemplate: {}, defaultSdDataFunc: vi.fn(() => ({})), changeToPreset: vi.fn(), setCurrentChat: vi.fn(), setDatabase: vi.fn(),
        getDatabase: vi.fn(() => state.db), getCurrentCharacter: vi.fn(() => undefined), getCurrentChat: vi.fn(() => undefined),
    }
})

//#endregion

//#region harness

let DBState: { db: Database }
let setPageStorageMode: (typeof import('../../../storage/pageStorageMode'))['setPageStorageMode']
let requestChatDataMain: (arg: Record<string, unknown>, model: string, abortSignal?: AbortSignal | null) => Promise<{ type: string, result: unknown }>

beforeAll(async () => {
    DBState = (await import('../../../stores.svelte')).DBState as unknown as { db: Database }
    setPageStorageMode = (await import('../../../storage/pageStorageMode')).setPageStorageMode
    requestChatDataMain = (await import('../request')).requestChatDataMain as never
}, 60000)

function installDb(extra: Record<string, unknown>): void {
    DBState.db = {
        characters: [], enabledModules: [], modules: [], templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 0, banCharacterset: [],
        aiModel: 'gpt4o', subModel: 'gpt4o', maxResponse: 100, temperature: 80, maxContext: 4000, username: 'GlobalUser', personas: [], selectedPersona: 0,
        seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, customModels: [], additionalParams: [],
        cipherChat: false, newOAIHandle: false, useStreaming: false, openAIKey: 'k', claudeAPIKey: 'k', mistralKey: 'k', ollamaApiKey: 'k',
        google: { accessToken: 'k', projectId: 'proj' }, vertexRegion: 'us-central1', vertexAccessTokenExpires: 4102444800000, vertexAccessToken: 'cached-token',
        vertexClientEmail: 'sa@proj.iam.gserviceaccount.com', vertexPrivateKey: '',
        top_k: 1, top_p: 1, frequencyPenalty: 0, PresensePenalty: 0, reverseProxyOobaArgs: {}, reverseProxyOobaMode: false,
        modelTools: [], customAPIFormat: 0, customProxyRequestModel: 'proxy-m', forceReplaceUrl: 'http://proxy.test/v1/chat/completions',
        jsonSchemaEnabled: false, jsonSchema: '', extractJson: '', useInstructPrompt: false,
        ...extra,
    } as unknown as Database
    // The stored shape the key readers expect: a key typed into a legacy field is read through its connection.
    absorbLegacyForTest(DBState.db)
}

/** The fake proxy: records the target url and body of every request and answers from the queue, or with a 500. */
const realFetch = globalThis.fetch

function installFetch(): void {
    globalThis.fetch = (vi.fn(async (target: unknown, init: { body?: unknown, headers?: Record<string, string> }) => {
        const proxied = init.headers?.['risu-url']
        const url = proxied ? decodeURIComponent(proxied) : String(target)
        const body = typeof init.body === 'string' ? init.body : init.body instanceof Uint8Array ? new TextDecoder().decode(init.body) : ''
        h.sent.push({ url, body })
        const reply = h.replies.shift() ?? { status: 500, body: {} }
        reply.after?.()
        if (reply.sse !== undefined) {
            const bytes = new TextEncoder().encode(reply.sse)
            return new Response(new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(bytes); controller.close() } }), { status: reply.status, headers: { 'Content-Type': 'text/event-stream' } })
        }
        return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'Content-Type': 'application/json' } })
    }) as unknown as typeof fetch)
}

beforeEach(() => {
    h.seen.length = 0
    h.sent.length = 0
    h.replies.length = 0
    h.interceptors.length = 0
    h.interceptors.push({ id: 'spy', callback: async (body, type) => { h.seen.push(type); return body } })
    setPageStorageMode({ kind: 'store2' })
    installFetch()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
    globalThis.fetch = realFetch
    vi.restoreAllMocks()
})

//#endregion

//#region fixtures shaped like the producers

const TOOL = 'list_files'
const WORKSPACE_TOOLS = [{ name: TOOL, description: 'd', inputSchema: { type: 'object', properties: {} }, mcpURL: 'internal:mcp' }]

const data = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`
const event = (name: string, value: unknown) => `event: ${name}\ndata: ${JSON.stringify(value)}\n\n`
const json = (body: unknown) => ({ status: 200, body })
const stream = (sse: string) => ({ status: 200, sse })

const geminiUsage = { promptTokenCount: 3, candidatesTokenCount: 4, totalTokenCount: 7 }
const geminiText = (text: string) => data({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: geminiUsage })
const geminiToolCall = data({ candidates: [{ content: { parts: [{ functionCall: { name: TOOL, args: {} } }] } }] })

const openAIText = data({ choices: [{ delta: { content: 'done' } }] }) + 'data: [DONE]\n\n'
const openAIToolCall = data({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: TOOL, arguments: '{}' } }] } }] }) + 'data: [DONE]\n\n'

const responsesText = data({ type: 'response.completed', response: { output_text: 'done', output: [{ type: 'message', content: [{ type: 'output_text', text: 'done' }] }] } })
const responsesToolCall = data({ type: 'response.completed', response: { output_text: '', output: [{ id: 'fc_c1', type: 'function_call', call_id: 'c1', name: TOOL, arguments: '{}', status: 'completed' }] } })

const claudeStart = event('message_start', { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', content: [], model: 'claude-3-5-sonnet-20241022', usage: { input_tokens: 1, output_tokens: 1 } } })
    + event('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
const claudeDelta = event('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'done' } })
const claudeEnd = event('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } }) + event('message_stop', { type: 'message_stop' })
const claudeText = claudeStart + claudeDelta + claudeEnd
const claudeToolCall = event('message_start', { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', content: [], usage: { input_tokens: 1, output_tokens: 1 } } })
    + event('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_1', name: TOOL, input: {} } })
    + event('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{}' } })
    + event('content_block_stop', { type: 'content_block_stop', index: 0 })
    + event('message_delta', { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 5 } }) + event('message_stop', { type: 'message_stop' })
const claudeOverload = claudeStart + claudeDelta + event('error', { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } })

const OPENAI = 'gpt4o'
const RESPONSES = 'gpt4o-response-api'
const CLAUDE = 'claude-3-5-sonnet-latest'
const BEDROCK = 'anthropic.claude-opus-4-6-v1'
const GEMINI = 'gemini-2.5-flash'
const VERTEX = 'gemini-2.5-flash-vertex'

//#endregion

//#region the table

type Drive = {
    model: string
    streaming: boolean
    db?: Record<string, unknown>
    tools?: boolean
    /** Stops the run when the first reply is served, as a Stop during the batch poll does. */
    stopAfterFirstReply?: boolean
    replies: Array<{ status: number, body?: unknown, sse?: string }>
}

type Row = { kind: string, name: string, channel?: 'notify', drive: Drive } | { kind: string, name: string, exempt: string }

/** The kinds whose registered leg fails on the pre-change base; the registered leg of every other row is a guard. */
const REGRESSION_KINDS = new Set(['anthropic_bedrock', 'ollama_sdk', 'meta_gemini', 'meta_gemini_stream', 'anthropic_batching_cancel'])

const ROWS: Row[] = [
    // Regression rows: the request or its notification did not carry the run's signal, or its entry point did not check it.
    { kind: 'anthropic_bedrock', name: 'Bedrock', drive: { model: BEDROCK, streaming: false, db: { claudeAPIKey: 'AKID:SECRET:us-east-1' }, replies: [json({ content: [{ type: 'text', text: 'done' }] })] } },
    { kind: 'ollama_sdk', name: 'Ollama cloud', drive: { model: 'ollama-cloud', streaming: false, db: { ollamaCloudModel: 'cloud-m', ollamaRequestFormat: LLMFormat.Ollama }, replies: [json({ message: { role: 'assistant', content: 'done' }, done: true })] } },
    { kind: 'meta_gemini', channel: 'notify', name: 'GoogleCloud non-streamed reply with usage metadata', drive: { model: GEMINI, streaming: false, replies: [json({ candidates: [{ content: { parts: [{ text: 'done' }] } }], usageMetadata: geminiUsage, modelStatus: 'ok' })] } },
    { kind: 'meta_gemini_stream', channel: 'notify', name: 'GoogleCloud streamed', drive: { model: GEMINI, streaming: true, replies: [stream(geminiText('done'))] } },
    { kind: 'meta_gemini_stream', channel: 'notify', name: 'Vertex streamed', drive: { model: VERTEX, streaming: true, replies: [stream(geminiText('done'))] } },

    // Guard rows: these sites already pass the run's signal to `globalFetch` or `fetchNative`.
    { kind: 'openai_basic', name: 'OpenAI-compatible', drive: { model: OPENAI, streaming: false, replies: [json({ choices: [{ message: { role: 'assistant', content: 'done' } }] })] } },
    { kind: 'openai_streaming', name: 'OpenAI-compatible streamed', drive: { model: OPENAI, streaming: true, replies: [stream(openAIText)] } },
    { kind: 'openai_tool', name: 'OpenAI-compatible streamed tool follow-up', drive: { model: OPENAI, streaming: true, tools: true, replies: [stream(openAIToolCall), stream(openAIText)] } },
    { kind: 'mistral', name: 'Mistral', drive: { model: 'mistral-small-latest', streaming: false, replies: [json({ choices: [{ message: { role: 'assistant', content: 'done' } }] })] } },
    { kind: 'anthropic_http', name: 'Anthropic', drive: { model: CLAUDE, streaming: false, replies: [json({ content: [{ type: 'text', text: 'done' }] })] } },
    { kind: 'anthropic_streaming', name: 'Anthropic streamed', drive: { model: CLAUDE, streaming: true, replies: [stream(claudeText)] } },
    { kind: 'anthropic_streaming_retry', name: 'Anthropic streamed overload retry', drive: { model: CLAUDE, streaming: true, db: { antiServerOverloads: true, requestRetrys: 1 }, replies: [stream(claudeOverload), stream(claudeText)] } },
    { kind: 'anthropic_tool', name: 'Anthropic streamed tool follow-up', drive: { model: CLAUDE, streaming: true, tools: true, replies: [stream(claudeToolCall), stream(claudeText)] } },
    { kind: 'anthropic_batching', name: 'Anthropic batching', drive: { model: CLAUDE, streaming: false, db: { claudeBatching: true }, replies: [json({ id: 'batch-1' })] } },
    { kind: 'gemini_base', name: 'GoogleCloud', drive: { model: GEMINI, streaming: false, replies: [json({ candidates: [{ content: { parts: [{ text: 'done' }] } }] })] } },
    { kind: 'gemini_base_stream', name: 'GoogleCloud streamed', drive: { model: GEMINI, streaming: true, replies: [stream(geminiText('done'))] } },
    { kind: 'gemini_tool', name: 'GoogleCloud streamed tool follow-up', drive: { model: GEMINI, streaming: true, tools: true, replies: [stream(geminiToolCall), stream(geminiText('done'))] } },
    { kind: 'openai_response_api', name: 'Responses API', drive: { model: RESPONSES, streaming: false, replies: [json({ status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'done' }] }] })] } },
    { kind: 'openai_response_api_streaming', name: 'Responses API streamed', drive: { model: RESPONSES, streaming: true, replies: [stream(responsesText)] } },
    { kind: 'openai_response_api_tool', name: 'Responses API streamed tool follow-up', drive: { model: RESPONSES, streaming: true, tools: true, replies: [stream(responsesToolCall), stream(responsesText)] } },

    // Exempt rows: a request that is never part of a run, or that no interceptor can see.
    { kind: 'ollama_models', name: 'Ollama model list', exempt: 'the settings model-list GET: it is never sent in a run and has no run signal' },
    // The cancel carries no signal so that it outlives the Stop: a registered run still sends it, without the kind.
    { kind: 'anthropic_batching_cancel', name: 'Anthropic batching cancel after a Stop', drive: { model: CLAUDE, streaming: false, db: { claudeBatching: true }, stopAfterFirstReply: true, replies: [json({ id: 'batch-1' })] } },

    { kind: 'anthropic_batching_status', name: 'Anthropic batching status poll', exempt: 'a GET: fetchNative calls no interceptor for GET' },
    { kind: 'anthropic_batching_results', name: 'Anthropic batching results fetch', exempt: 'a GET: fetchNative calls no interceptor for GET' },
]

/** Runs the row's request on `signal`; a streamed reply is read to its end, a stream error is part of the scenario. */
async function run(drive: Drive, controller: AbortController): Promise<void> {
    const signal = controller.signal
    installDb({ useStreaming: drive.streaming, ...drive.db })
    h.replies.push(...drive.replies.map((reply, index) => (index === 0 && drive.stopAfterFirstReply ? { ...reply, after: () => controller.abort() } : reply)))
    const result = await requestChatDataMain({
        formated: [{ role: 'user', content: 'hi' }], bias: {}, useStreaming: drive.streaming, noMultiGen: true,
        ...(drive.tools ? { tools: WORKSPACE_TOOLS } : {}),
        staticModel: drive.model,
    }, 'model', signal)
    if (result.type !== 'streaming') {
        return
    }
    try {
        const reader = (result.result as ReadableStream<unknown>).getReader()
        while (!(await reader.read()).done) { /* drain */ }
    }
    catch {
        // a stream that ends in an error has already sent its requests
    }
}

//#endregion

describe('a registered signal reaches no body interceptor on any channel', () => {
    for (const row of ROWS) {
        if ('exempt' in row) {
            continue
        }
        test(`${REGRESSION_KINDS.has(row.kind) ? '' : 'guard: '}${row.kind} (${row.name}): the registered run records nothing`, async () => {
            const controller = new AbortController()
            suppressInterceptorsFor(controller.signal)

            await run(row.drive, controller)

            expect(h.sent.length, 'the request was sent').toBeGreaterThan(0)
            if (row.kind === 'anthropic_batching_cancel') {
                expect(h.sent.some((request) => request.url.endsWith('/cancel')), 'the cancel was still sent').toBe(true)
            }
            expect(h.seen).not.toContain(row.kind)
        })

        test(`guard: ${row.kind} (${row.name}): an unregistered run is intercepted`, async () => {
            await run(row.drive, new AbortController())

            expect(h.seen).toContain(row.kind)
        })
    }
})

describe('every exempt row names its reason', () => {
    test('guard: only requests that never reach an interceptor in a run are exempt', () => {
        const exempt = ROWS.filter((row) => 'exempt' in row)
        expect(exempt.map((row) => row.kind)).toEqual(['ollama_models', 'anthropic_batching_status', 'anthropic_batching_results'])
        for (const row of exempt) {
            expect('exempt' in row && row.exempt.length).toBeGreaterThan(20)
        }
    })
})

//#region the source scan

function sourceFiles(directory: string, found: string[] = []): string[] {
    for (const entry of readdirSync(directory)) {
        const path = join(directory, entry)
        if (statSync(path).isDirectory()) {
            if (entry !== 'tests' && entry !== 'node_modules') {
                sourceFiles(path, found)
            }
        }
        else if (/\.(ts|svelte)$/.test(entry) && !/\.test\.ts$/.test(entry)) {
            found.push(path)
        }
    }
    return found
}

describe('every interceptor site has a row', () => {
    const sources = sourceFiles(join(process.cwd(), 'src')).map((path) => readFileSync(path, 'utf8'))

    test('guard: the interceptor and notify kinds of the sources are the kinds of the table', () => {
        const interceptorKinds = new Set<string>()
        const notifyKinds = new Set<string>()
        const nonLiteral: string[] = []
        for (const text of sources) {
            // A property named `interceptor`, quoted or not; the optional `interceptor?:` of a type is not a site.
            for (const match of text.matchAll(/["']?\binterceptor["']?\s*:\s*([^\r\n]*)/g)) {
                const literal = /^(['"])([a-z0-9_]+)\1[\s,})]*$/.exec(match[1].trim())
                if (literal) {
                    interceptorKinds.add(literal[2])
                }
                else if (!/^(string|string \| undefined)\b/.test(match[1].trim())) {
                    nonLiteral.push(match[0])
                }
            }
            // A shorthand property carries a variable, never a literal kind.
            for (const match of text.matchAll(/[{,]\s*interceptor\s*(?=[,}\r\n])/g)) {
                nonLiteral.push(match[0])
            }
            // The kind is the trailing string-literal argument of a call (not the declaration), which may open lines earlier.
            for (const match of text.matchAll(/(?<!function\s+)\bnotifyBodyInterceptors\(/g)) {
                let depth = 1
                let end = match.index + match[0].length
                while (end < text.length && depth > 0) {
                    depth += text[end] === '(' ? 1 : text[end] === ')' ? -1 : 0
                    end++
                }
                const call = /,\s*(['"])([a-z0-9_]+)\1\s*,\s*[^,()]+\)$/.exec(text.slice(match.index + match[0].length, end))
                if (call) {
                    notifyKinds.add(call[2])
                }
                else {
                    nonLiteral.push(text.slice(match.index, end))
                }
            }
        }

        expect(nonLiteral, 'an interceptor property or notify kind that is not a string literal').toEqual([])
        const tableKinds = (notify: boolean) => [...new Set(ROWS.filter((row) => ('channel' in row && row.channel === 'notify') === notify).map((row) => row.kind))].sort()
        expect([...interceptorKinds].sort()).toEqual(tableKinds(false))
        expect([...notifyKinds].sort()).toEqual(tableKinds(true))
    })
})

//#endregion
