/**
 * NanoGPT, OpenAI Responses (catalog and Custom API), Ollama (local, and cloud in its four request formats), Mistral, AWS
 * Bedrock Claude and Cohere in Utility and Hybrid. NanoGPT and Responses carry tools; Ollama, Mistral, Bedrock and Cohere
 * are text only. Each body is what a Roleplay request sends for the same messages.
 *
 * Drives the real `sendUtility`, `requestChatDataMain` and provider request paths. Mocked: as in `interceptorSkip.test.ts`;
 * the page's `fetch` answers every request with a fake reply of the format it was sent in.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { LLMFormat as Format } from '../../../model/types'
import type { Database } from '../../../storage/database.svelte'
import '../../../polyfill'

//#region module mocks

const h = vi.hoisted(() => ({
    interceptors: [] as Array<{ id: string, callback: (body: unknown, type: string) => Promise<unknown> }>,
    seen: [] as string[],
    sent: [] as Array<{ url: string, body: string }>,
    formated: [] as unknown[],
    signals: [] as Array<AbortSignal | undefined>,
    reply: '' as string,
    queue: [] as Array<(body: unknown) => unknown>,
    hang: false,
    release: [] as Array<() => void>,
}))

// The token service is not under test here: a Vertex request gets a fixed token.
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
vi.mock('../../../observer.svelte', () => ({ startObserveDom: vi.fn() }))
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
vi.mock('../../mcp/mcp', () => ({ getTools: vi.fn(async () => []), callTool: vi.fn(async () => [{ type: 'text', text: 'listing' }]), decodeToolCall: vi.fn(async () => undefined), encodeToolCall: vi.fn() }))
vi.mock('../../utility/workspace/workspaceModel.svelte', () => ({ hasWorkspace: vi.fn(() => true) }))
vi.mock('../../utility/workspace/instructionSources', () => ({ buildWorkspaceInstructions: vi.fn(async () => ({ text: '' })) }))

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

vi.mock('../request', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../request')>()
    return {
        ...actual,
        // Records the messages of each request the conversation engine makes, so a Roleplay request can send the same ones.
        requestChatDataMain: (...args: Parameters<typeof actual.requestChatDataMain>) => {
            h.formated.push(structuredClone(args[0].formated))
            return actual.requestChatDataMain(...args)
        },
    }
})
//#endregion

let DBState: { db: Database }
let setPageStorageMode: (typeof import('../../../storage/pageStorageMode'))['setPageStorageMode']
let setBuiltinToolsEnabled: (typeof import('../../utility/builtinToolsPref.svelte'))['setBuiltinToolsEnabled']
let utility: typeof import('../../utility/utilityConversation.svelte')
let request: typeof import('../request')
let LLMFormat: (typeof import('../../../model/modellist'))['LLMFormat']
let language: (typeof import('../../../../lang'))['language']

beforeAll(async () => {
    DBState = (await import('../../../stores.svelte')).DBState as unknown as { db: Database }
    setPageStorageMode = (await import('../../../storage/pageStorageMode')).setPageStorageMode
    setBuiltinToolsEnabled = (await import('../../utility/builtinToolsPref.svelte')).setBuiltinToolsEnabled
    utility = await import('../../utility/utilityConversation.svelte')
    request = await import('../request')
    LLMFormat = (await import('../../../model/modellist')).LLMFormat
    language = (await import('../../../../lang')).language
}, 60000)

const realFetch = globalThis.fetch

/** The format of a fake reply follows the URL the request went to. */
function replyFor(url: string): unknown {
    const text = h.reply || 'ok'
    if (url.includes('/api/chat')) {
        return { model: 'm', message: { role: 'assistant', content: text }, done: true }
    }
    if (url.includes('/v1/responses')) {
        return { status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }] }
    }
    if (url.includes('api.cohere.com')) {
        return { text }
    }
    if (url.includes('/v1/messages') || url.includes('bedrock-runtime')) {
        return { content: [{ type: 'text', text }] }
    }
    return { choices: [{ message: { role: 'assistant', content: text } }] }
}

function responsesStreamReply(text: string): Response {
    const events = [
        { type: 'response.output_text.delta', delta: text },
        { type: 'response.completed', response: { status: 'completed' } },
    ]
    return new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
}

function installFetch(): void {
    globalThis.fetch = (vi.fn(async (input: string, init: { body?: unknown, headers?: Record<string, string>, signal?: AbortSignal }) => {
        const proxied = init.headers?.['risu-url']
        const url = proxied === undefined ? String(input) : decodeURIComponent(proxied)
        const body = typeof init.body === 'string' ? init.body : init.body instanceof Uint8Array ? new TextDecoder().decode(init.body) : ''
        h.sent.push({ url, body })
        h.signals.push(init.signal)
        if (h.hang) {
            await new Promise<void>((resolve, reject) => {
                h.release.push(resolve)
                init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
            })
        }
        const queued = h.queue.shift()
        if (queued === undefined && url.includes('/v1/responses') && JSON.parse(body).stream === true) {
            return responsesStreamReply(h.reply || 'ok')
        }
        const reply = queued === undefined ? replyFor(url) : queued(JSON.parse(body))
        return new Response(JSON.stringify(reply), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }) as unknown as typeof fetch)
}

type Row = { name: string, db: Record<string, unknown>, model: string }

const ROWS: Row[] = [
    { name: 'NanoGPT', model: 'nanogpt', db: {} },
    { name: 'Ollama local', model: 'ollama-hosted', db: {} },
    { name: 'Ollama Cloud, OpenAI format', model: 'ollama-cloud', db: { ollamaRequestFormat: 0 } },
    { name: 'Ollama Cloud, Responses format', model: 'ollama-cloud', db: { ollamaRequestFormat: 18 } },
    { name: 'Ollama Cloud, Anthropic format', model: 'ollama-cloud', db: { ollamaRequestFormat: 2 } },
    { name: 'Ollama Cloud, Ollama format', model: 'ollama-cloud', db: { ollamaRequestFormat: 15 } },
    { name: 'Mistral', model: 'mistral-small-latest', db: {} },
    { name: 'Mistral through the Custom API', model: 'reverse_proxy', db: { customAPIFormat: 4 } },
    { name: 'Responses', model: 'gpt4o-response-api', db: {} },
    {
        name: 'Responses through the Custom API', model: 'reverse_proxy',
        db: {
            customAPIFormat: 18, forceReplaceUrl: 'http://proxy.test/v1/responses',
            connections: [{ id: 'conn-1', name: 'C', provider: 'reverse_proxy', url: 'http://proxy.test/v1/responses', key: 'pk' }],
        },
    },
    {
        name: 'Bedrock', model: 'anthropic.claude-3-5-sonnet-20241022-v2:0',
        db: { connections: [{ id: 'conn-3', name: 'A', provider: 'anthropic', key: 'AKIDTEST:SECRETTEST:us-east-1' }] },
    },
    { name: 'Cohere', model: 'cohere-command-r-08-2024', db: { connections: [{ id: 'conn-4', name: 'Co', provider: 'cohere', key: 'ck' }] } },
]

const WITH_TOOLS = ['NanoGPT', 'Responses', 'Responses through the Custom API']
const TEXT_ONLY = ROWS.filter((row) => !WITH_TOOLS.includes(row.name))
const row = (name: string): Row => ROWS.find((candidate) => candidate.name === name)!
/** Bedrock names its model in the URL, and a Cohere request names none in Roleplay either. */
const NO_BODY_MODEL = ['Bedrock', 'Cohere']

function installDb(row: Row, extra: Record<string, unknown> = {}): void {
    DBState.db = {
        characters: [], enabledModules: [], modules: [], templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 0, banCharacterset: [],
        aiModel: row.model, subModel: row.model, maxResponse: 100, temperature: 80, maxContext: 4000, username: 'GlobalUser', personas: [], selectedPersona: 0,
        seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, customModels: [], additionalParams: [],
        cipherChat: false, newOAIHandle: false, useStreaming: false, openAIKey: 'k', claudeAPIKey: 'k', mistralKey: 'mk', nanogptKey: 'nk', proxyKey: 'pk', ollamaApiKey: 'ok',
        nanogptRequestModel: 'nano/model', ollamaURL: 'http://ollama.test', ollamaModel: 'local-m', ollamaCloudModel: 'cloud-m', ollamaThinkingMode: 'default',
        top_k: 1, top_p: 1, frequencyPenalty: 0, PresensePenalty: 0, reverseProxyOobaArgs: {}, reverseProxyOobaMode: false,
        modelTools: [], customAPIFormat: 0, customProxyRequestModel: 'proxy-m', forceReplaceUrl: 'http://proxy.test/v1/chat/completions',
        proxyConnectionId: 'conn-1', connections: [{ id: 'conn-1', name: 'C', provider: 'reverse_proxy', url: 'http://proxy.test/v1/chat/completions', key: 'pk' }],
        jsonSchemaEnabled: false, jsonSchema: '', extractJson: '', useInstructPrompt: false,
        utilityWorkspaces: [{ id: 'ws-1', name: 'W', createdAt: 1, files: [] }],
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix text', model: row.model, temperature: 0.3 }],
        ...row.db,
        ...extra,
    } as unknown as Database
}

beforeEach(async () => {
    h.sent.length = 0
    h.signals.length = 0
    h.formated.length = 0
    h.release.length = 0
    h.reply = ''
    h.queue.length = 0
    h.hang = false
    h.seen.length = 0
    h.interceptors.length = 0
    setPageStorageMode({ kind: 'store2' })
    setBuiltinToolsEnabled(false)
    installFetch()
})

afterEach(() => {
    globalThis.fetch = realFetch
    setBuiltinToolsEnabled(false)
    utility.setUtilityMode('utility')
})

async function send(row: Row, extra: Record<string, unknown> = {}, workspaceId: string | null = null, mode = 'utility'): Promise<void> {
    installDb(row, extra)
    await utility.newUtilityConversation(async () => true)
    utility.setUtilityMode(mode)
    utility.setUtilityWorkspace(workspaceId)
    await utility.sendUtility('p1', 'hello')
}

type Body = Record<string, any>
const bodies = (): Body[] => h.sent.map((sent) => JSON.parse(sent.body) as Body)
/** The turns of a body, in one shape: Cohere keeps its history and its last message apart. */
const messagesOf = (body: Body): Body[] => body.chat_history === undefined
    ? (body.messages ?? body.input) as Body[]
    : [...(body.chat_history as Body[]).map((entry) => ({ role: entry.role, content: entry.message })), { role: 'user', content: body.message }]
const temperatureOf = (body: Body): unknown => body.options?.temperature ?? body.temperature
const lastReply = () => utility.utilityConversation.turns[utility.utilityConversation.turns.length - 1]

describe.each(ROWS)('$name', (current) => {
    test('T1 and T2: a Utility send goes where a Roleplay request goes, with the same messages and model, and the preset temperature', async () => {
        await send(current)
        expect(h.sent).toHaveLength(1)
        const utilitySent = { url: h.sent[0].url, body: bodies()[0] }
        const formated = h.formated[0]
        h.sent.length = 0

        const result = await request.requestChatDataMain({ formated: formated as never, bias: {}, useStreaming: false, noMultiGen: true, maxTokens: 100 }, 'model', null)

        expect(result.type).toBe('success')
        const roleplay = bodies()[0]
        expect(utilitySent.url).toBe(h.sent[0].url)
        expect(utilitySent.body.model).toBe(roleplay.model)
        if (NO_BODY_MODEL.includes(current.name)) {
            expect(utilitySent.body.model).toBeUndefined()
        }
        else {
            expect(utilitySent.body.model).toBeTruthy()
        }
        expect(messagesOf(utilitySent.body)).toEqual(messagesOf(roleplay))
        expect(messagesOf(utilitySent.body).length).toBeGreaterThan(0)
        expect(utilitySent.body.message).toEqual(roleplay.message)
        expect(utilitySent.body.preamble).toEqual(roleplay.preamble)
        expect(utilitySent.body.system).toEqual(roleplay.system)
        expect(temperatureOf(utilitySent.body)).toBe(0.3)
        expect(temperatureOf(roleplay)).not.toBe(0.3)
    })
})

test('the Custom API names its own model to Mistral, in Utility and in Roleplay', async () => {
    await send(ROWS.find((row) => row.name === 'Mistral through the Custom API')!)

    expect(bodies()[0].model).toBe('proxy-m')
})

test('a custom model names its own model to Mistral', async () => {
    const id = 'xcustom:::m1'
    await send({ name: 'custom Mistral', model: id, db: {} }, {
        customModels: [{ id, internalId: 'cm-internal', format: LLMFormat.Mistral, tokenizer: 0, name: 'C', params: '', flags: [], connectionId: 'conn-2' }],
        connections: [{ id: 'conn-2', name: 'M', provider: 'custom', url: 'http://custom.test/v1/chat/completions', key: 'ck' }],
    })

    expect(h.sent).toHaveLength(1)
    expect(bodies()[0].model).toBe('cm-internal')
})

describe('the preset sampler values reach the body', () => {
    const preset = (model: string) => [{ id: 'p1', name: 'Fixer', instructions: 'Fix text', model, temperature: 0.3, topP: 0.25, topK: 7, frequencyPenalty: 0.5 }]

    test('Ollama sends them in options', async () => {
        await send(ROWS[1], { taskPresets: preset(ROWS[1].model) })

        expect(bodies()[0].options).toMatchObject({ top_p: 0.25, top_k: 7, frequency_penalty: 0.5 })
    })

    test('Mistral sends them in the body', async () => {
        const mistral = row('Mistral')

        await send(mistral, { taskPresets: preset(mistral.model) })

        expect(bodies()[0]).toMatchObject({ top_p: 0.25, frequency_penalty: 0.5 })
    })

    test('Cohere sends them under its own names', async () => {
        const cohere = row('Cohere')

        await send(cohere, { taskPresets: preset(cohere.model) })

        expect(bodies()[0]).toMatchObject({ temperature: 0.3, p: 0.25, k: 7, frequency_penalty: 0.5 })
    })
})

test('Ollama Cloud in the Responses format carries no JSON schema in Utility', async () => {
    const row = ROWS.find((row) => row.name === 'Ollama Cloud, Responses format')!

    await send(row, { jsonSchemaEnabled: true, jsonSchema: 'interface Schema { answer: string }' })

    expect(h.sent).toHaveLength(1)
    expect(bodies()[0].text?.format).toBeUndefined()
})

describe('T3: Hybrid with a workspace and the built-in tools switched on', () => {
    test.each(TEXT_ONLY)('$name offers no tool and says so once', async (row) => {
        setBuiltinToolsEnabled(true)

        await send(row, { modelTools: ['search'] }, 'ws-1', 'hybrid')

        expect(utility.utilityConversation.mode).toBe('hybrid')
        expect(h.sent).toHaveLength(1)
        const body = bodies()[0]
        expect(body.tools).toBeUndefined()
        for (const message of messagesOf(body)) {
            expect(message.role).not.toBe('tool')
            expect(message.tool_calls).toBeUndefined()
            expect(message.type).not.toBe('function_call')
            expect(message.content).not.toBe('')
        }
        expect(utility.utilityConversation.serverNotices).toEqual([{ key: 'model-type-no-tools', text: language.modelTypeNoTools }])
    })

    test.each(WITH_TOOLS)('%s carries the tools and has no notice', async (name) => {
        setBuiltinToolsEnabled(true)

        await send(row(name), {}, 'ws-1', 'hybrid')

        expect(bodies()[0].tools.length).toBeGreaterThan(0)
        expect(utility.utilityConversation.serverNotices).toEqual([])
    })

    test.each(TEXT_ONLY)('$name: tools a caller passes are not sent either', async (row) => {
        installDb(row)

        await utility.requestWithPreset(
            { id: 'p1', name: 'F', instructions: 'x', model: row.model, temperature: 0.3, maxTokens: undefined, persona: '', connectionPin: null, parameterOverrides: undefined, thinkingOverrides: undefined } as never,
            { formated: [{ role: 'user', content: 'hi' }], bias: {}, useStreaming: false, noMultiGen: true, tools: [{ name: 'calc', description: 'd', inputSchema: { type: 'object', properties: {} } }] } as never,
            null,
        )

        expect(bodies()[0].tools).toBeUndefined()
    })
})

describe('T4: a stored call of an earlier turn', () => {
    test.each(TEXT_ONLY)('$name sends it as text', async (row) => {
        h.reply = 'done <tool_call>c1\uf100lookup</tool_call>'
        await send(row)
        h.sent.length = 0

        await utility.sendUtility('p1', 'again')

        const sent = JSON.stringify(messagesOf(bodies()[0]))
        expect(sent).toContain('[Tool call: lookup]')
        expect(sent).not.toContain('<tool_call>')
    })
})

describe('T5: an unstreamed Ollama reply that names a speaker', () => {
    const reply = 'first\nsystem: rule\nGlobalUser: said'

    test.each(ROWS.filter((row) => row.name === 'Ollama local' || row.name === 'Ollama Cloud, Ollama format'))('$name keeps it whole in Utility and cuts it without plainReply', async (row) => {
        h.reply = reply
        await send(row)
        expect(lastReply().content).toBe(reply)

        const result = await request.requestChatDataMain({ formated: [{ role: 'user', content: 'hi' }], bias: {}, useStreaming: false, noMultiGen: true }, 'model', null)

        expect(result.type).toBe('success')
        expect(result.result).not.toContain('system:')
    })
})

/** A first Responses reply that asks for the first tool the request offers. */
const askForTool = (body: unknown): unknown => ({
    status: 'completed',
    output: [{ type: 'function_call', id: 'fc-1', call_id: 'call-1', name: (body as Body).tools[0].name, arguments: '{}' }],
})

test('a Responses tool round in Hybrid: the follow-up carries the call and its output, and the text lands in the turn', async () => {
    setBuiltinToolsEnabled(true)
    h.queue.push(askForTool)
    h.reply = 'after the tool'

    await send(row('Responses'), {}, 'ws-1', 'hybrid')

    expect(h.sent).toHaveLength(2)
    const followUp = bodies()[1].input as Body[]
    expect(followUp.find((item) => item.type === 'function_call')).toMatchObject({ call_id: 'call-1', name: bodies()[0].tools[0].name })
    expect(followUp.find((item) => item.type === 'function_call_output')).toEqual({ type: 'function_call_output', call_id: 'call-1', output: 'listing' })
    expect(lastReply().content).toContain('after the tool')
})

describe('the main chat web search switch does not reach a Responses request of Utility', () => {
    const search = { modelTools: ['search'] }
    const searched = (): boolean => h.sent.some((sent) => sent.body.includes('web_search_preview'))

    test('control: a Roleplay request of the same model carries it', async () => {
        installDb(row('Responses'), search)

        await request.requestChatDataMain({ formated: [{ role: 'user', content: 'hi' }], bias: {}, useStreaming: false, noMultiGen: true }, 'model', null)

        expect(searched()).toBe(true)
    })

    test('not in Utility', async () => {
        await send(row('Responses'), search)

        expect(h.sent).toHaveLength(1)
        expect(searched()).toBe(false)
    })

    test('not in Hybrid with tools, the follow-up after a tool included', async () => {
        setBuiltinToolsEnabled(true)
        h.queue.push(askForTool)

        await send(row('Responses'), search, 'ws-1', 'hybrid')

        expect(h.sent).toHaveLength(2)
        expect(bodies()[0].tools.length).toBeGreaterThan(0)
        expect(searched()).toBe(false)
    })

    test('not in a scheduled request', async () => {
        installDb(row('Responses'), search)
        const { scheduledRequestRest } = await import('../../utility/schedules/scheduledRequestRest')
        const { newToolLoop } = await import('../toolLoop')

        const result = await utility.requestWithPreset(
            { id: 'p1', name: 'F', instructions: 'x', model: 'gpt4o-response-api', temperature: 0.3, maxTokens: undefined, persona: '', connectionPin: null, parameterOverrides: undefined, thinkingOverrides: undefined } as never,
            scheduledRequestRest({ formated: [{ role: 'user', content: 'hi' }], maxTokens: 100, temperature: 0.3, toolLoop: newToolLoop(null), usagePurpose: 'utility' }),
            null,
        )

        expect(result.type).not.toBe('fail')
        expect(h.sent).toHaveLength(1)
        expect(bodies()[0].stream).toBe(true)
        expect(bodies()[0].tools).toBeUndefined()
        expect(searched()).toBe(false)
    })
})

test.each(['Ollama local', 'Bedrock', 'Cohere'])('T6: Stop aborts the signal the %s request received', async (name) => {
    const stopped = row(name)
    h.hang = true
    installDb(stopped)
    await utility.newUtilityConversation(async () => true)
    const sending = utility.sendUtility('p1', 'hello')
    await vi.waitFor(() => expect(h.sent).toHaveLength(1))

    utility.stopUtility()

    try {
        await vi.waitFor(() => expect(h.signals[0]?.aborted).toBe(true))
    }
    finally {
        h.release.forEach((release) => release())
        await sending
    }
})

test('T7: every format that was refused stays refused, a new one included', () => {
    const accepted: Format[] = [LLMFormat.OpenAICompatible, LLMFormat.Anthropic, LLMFormat.GoogleCloud, LLMFormat.VertexAIGemini, LLMFormat.NanoGPT, LLMFormat.Ollama, LLMFormat.Mistral, LLMFormat.OpenAIResponseAPI, LLMFormat.AWSBedrockClaude, LLMFormat.Cohere]
    const formats = Object.entries(LLMFormat)
    const refused = formats.filter(([, format]) => !accepted.includes(format))
    expect(refused.length).toBeGreaterThan(5)
    for (const [name, format] of refused) {
        expect(utility.utilityRefusal({ model: 'reverse_proxy' }, { customAPIFormat: format, useInstructPrompt: false }), name).toBe(language.utility.refusalFormat)
    }
    for (const [name, format] of formats.filter(([, format]) => accepted.includes(format))) {
        expect(utility.utilityRefusal({ model: 'reverse_proxy' }, { customAPIFormat: format, useInstructPrompt: false }), name).toBeNull()
    }
    expect(utility.utilityRefusal({ model: 'openrouter' }, { customAPIFormat: 0, useInstructPrompt: true })).toBe(language.utility.refusalOpenRouterInstruct)
})
