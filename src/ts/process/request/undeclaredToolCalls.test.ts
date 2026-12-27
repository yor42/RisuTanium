/**
 * A stored tool call goes out as a tool block only when the outgoing request declares its tool; otherwise it goes out
 * as text. Drives the real `requestChatData`, the real request builders and the real tool call records over the module
 * mocks of `chatTools.test.ts` (copied: each suite mocks its own graph). `fetchNative`, `globalFetch` and the tool
 * listing are mocks, so no provider is reached and nothing here says anything about native behaviour.
 */
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'
import '../../polyfill'
import { resetKeyRings } from './keyRing'
import { LLMFormat } from '../../model/types'
import type { fetchNative as FetchNative, globalFetch as GlobalFetch } from '../../globalApi.svelte'

const spies = vi.hoisted(() => ({
    getTools: vi.fn(),
    stores: new Map<string, Map<string, unknown>>(),
}))

vi.mock('localforage', () => ({
    default: {
        createInstance: (options: { name: string }) => {
            const items = spies.stores.get(options.name) ?? new Map<string, unknown>()
            spies.stores.set(options.name, items)
            return {
                getItem: async (key: string) => items.get(key) ?? null,
                setItem: async (key: string, value: unknown) => { items.set(key, value); return value },
                removeItem: async (key: string) => { items.delete(key) },
            }
        },
    },
}))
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
vi.mock('../mcp/mcp', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../mcp/mcp')>()), getTools: spies.getTools, callTool: vi.fn(),
}))
vi.mock('../../storage/database.svelte', async () => {
    const stores = await import('../../stores.svelte')
    const state = stores.DBState as unknown as { db: object }
    return {
        appVer: '0.0.0', presetTemplate: {}, changeToPreset: vi.fn(), setCurrentChat: vi.fn(), setDatabase: vi.fn(),
        getDatabase: vi.fn(() => state.db), getCurrentCharacter: vi.fn(() => undefined), getCurrentChat: vi.fn(() => undefined),
    }
})

type Result = { type: string, result: unknown }
type Sent = { messages?: unknown, input?: unknown, contents?: unknown, tools?: unknown }
type History = { role: string, content: string }[]

let requestChatData: (arg: Record<string, unknown>, model: string, abortSignal?: AbortSignal | null) => Promise<Result>
let encodeToolCall: typeof import('../mcp/mcp').encodeToolCall
let DBState: { db: Database }
let fetchNativeMock: typeof FetchNative
let globalFetchMock: typeof GlobalFetch

/** Every request body that left, parsed, from either transport. */
const sent: Sent[] = []

beforeAll(async () => {
    requestChatData = (await import('./request')).requestChatData as never
    encodeToolCall = (await import('../mcp/mcp')).encodeToolCall
    DBState = (await import('../../stores.svelte')).DBState as unknown as { db: Database }
    const api = await import('../../globalApi.svelte')
    fetchNativeMock = api.fetchNative
    globalFetchMock = api.globalFetch
}, 60_000)

function installDb(model: string, extra: Record<string, unknown> = {}): void {
    DBState.db = {
        characters: [], enabledModules: [], modules: [], templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 0, banCharacterset: [],
        aiModel: model, subModel: model, maxResponse: 100, temperature: 80, maxContext: 4000, username: 'GlobalUser', personas: [], selectedPersona: 0,
        seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, customModels: [], additionalParams: [],
        cipherChat: false, newOAIHandle: false, useStreaming: false, openAIKey: 'sk-test',
        instructChatTemplate: 'chatml', localStopStrings: [], PresensePenalty: 0, frequencyPenalty: 0,
        google: { accessToken: 'fake-google-key', projectId: 'proj' }, vertexRegion: 'us-central1', vertexAccessTokenExpires: 0, vertexAccessToken: '',
        claudeAPIKey: 'fake-claude-key', mistralKey: '', cohereAPIKey: '', ollamaApiKey: '', nanogptKey: '', openrouterKey: '', proxyKey: '',
        OaiCompAPIKeys: {}, modelTools: [], customAPIFormat: 0, currentPluginProvider: '', ollamaCloudModel: 'synthetic-model',
        ...extra,
    } as unknown as Database
}

const reply = {
    choices: [{ message: { content: 'ok' } }],
    content: [{ type: 'text', text: 'ok' }],
    candidates: [{ content: { parts: [{ text: 'ok' }] } }],
    output: [],
    text: 'ok',
}

const tool = (name: string) => ({
    name, description: 'A synthetic tool', inputSchema: { type: 'object', properties: {} }, mcpURL: 'internal:dice',
})
/** The chat's switched-on tools, as the main send lists them. */
const switchedOn = (...names: string[]) => spies.getTools.mockImplementation(async () => names.map(tool))

beforeEach(() => {
    sent.length = 0
    spies.getTools.mockReset()
    switchedOn()
    resetKeyRings()
    vi.mocked(globalFetchMock).mockReset().mockImplementation(async (_url: string, arg?: { body?: unknown }) => {
        sent.push(structuredClone(arg?.body) as Sent)
        return { ok: true, status: 200, headers: {}, data: reply } as never
    })
    vi.mocked(fetchNativeMock).mockReset().mockImplementation(async (_url: string, arg?: { body?: unknown }) => {
        sent.push(JSON.parse(typeof arg?.body === 'string' ? arg.body : new TextDecoder().decode(arg?.body as Uint8Array)) as Sent)
        return new Response(JSON.stringify(reply), { status: 200, headers: { 'Content-Type': 'application/json' } })
    })
})

const record = (id: string, name: string, result: string) => encodeToolCall({
    call: { id, name, arg: '{"sides":6}' },
    response: [{ type: 'text', text: result }],
})

const historyWith = (markers: string): History => [
    { role: 'user', content: 'roll for me' },
    { role: 'assistant', content: `Rolling.\n\n${markers}Done.` },
    { role: 'user', content: 'summarize' },
]

const send = (formated: History, extra: Record<string, unknown> = {}) => requestChatData(
    { formated, bias: {}, useStreaming: false, noMultiGen: true, mainSend: true, ...extra },
    'model', null,
)

const asText = (name: string, result: string) => `[Tool call: ${name}\nArguments: {"sides":6}\nResult: ${result}]`
const escaped = (text: string) => JSON.stringify(text).slice(1, -1)
const toolBlocks = /tool_use|tool_result|tool_calls|tool_call_id|function_call|functionCall|functionResponse|<tool_call>/

function expectText(body: unknown): void {
    const json = JSON.stringify(body)
    expect(json).toContain(escaped(asText('roll_dice', 'rolled a four')))
    expect(json).not.toMatch(toolBlocks)
}

const CLAUDE = 'claude-3-5-sonnet-20241022'
const OPENAI = 'gpt4o'
const RESPONSES = 'gpt4o-response-api'
const GOOGLE = 'gemini-2.5-flash'
const BEDROCK = 'anthropic.claude-3-5-sonnet-20241022-v2:0'
const BEDROCK_KEY = 'AKIDSYNTHETIC:synthetic-secret:us-east-1'

const formats = [
    { name: 'Claude', model: CLAUDE },
    { name: 'OpenAI-compatible', model: OPENAI },
    { name: 'OpenAI Responses', model: RESPONSES },
    { name: 'Google', model: GOOGLE },
    { name: 'Mistral', model: 'mistral-large-latest' },
    { name: 'Cohere', model: 'cohere-command-r' },
]

describe('a main send whose history calls an undeclared tool', () => {
    test.each(formats)('R: $name with no tools sends the call as text', async ({ model }) => {
        installDb(model)

        await send(historyWith(await record('call_1', 'roll_dice', 'rolled a four')))

        expect(sent).toHaveLength(1)
        expectText(sent[0])
    })

    test.each(formats)('R: $name with another tool switched on sends the call as text', async ({ model }) => {
        installDb(model)
        switchedOn('other_tool')

        await send(historyWith(await record('call_1', 'roll_dice', 'rolled a four')))

        expect(sent).toHaveLength(1)
        expectText(sent[0])
    })

    test('R: Bedrock never declares tools, so even a switched-on tool\'s call goes as text', async () => {
        installDb(BEDROCK)
        switchedOn('roll_dice')

        await send(historyWith(await record('call_1', 'roll_dice', 'rolled a four')), { key: BEDROCK_KEY })

        expect(sent).toHaveLength(1)
        expect(sent[0].tools).toBeUndefined()
        expectText(sent[0])
    })

    test('R: Ollama Cloud in a format of its own without tools sends a switched-on tool\'s call as text', async () => {
        installDb('ollama-cloud', { ollamaRequestFormat: LLMFormat.Ollama })
        switchedOn('roll_dice')

        const response = await send(historyWith(await record('call_1', 'roll_dice', 'rolled a four')), { previewBody: true })

        expectText(JSON.parse(response.result as string).body)
    })
})

describe('literal tool call tags in a message', () => {
    const literalFormats = [{ name: 'Claude', model: CLAUDE }, { name: 'Cohere', model: 'cohere-command-r' }]

    test.each(literalFormats)('R: $name keeps a multi-line literal block byte for byte', async ({ model }) => {
        installDb(model)
        const block = 'The format is:\n<tool_call>\n{"name": "roll_dice"}\n</tool_call>\nThat is all.'

        await send([{ role: 'user', content: 'how?' }, { role: 'assistant', content: block }, { role: 'user', content: 'thanks' }])

        expect(JSON.stringify(sent[0])).toContain(escaped(block))
        expect(JSON.stringify(sent[0])).not.toContain('[Tool call:')
    })

    test.each(literalFormats)('R: $name keeps a tag mentioned before a real call, and the text between', async ({ model }) => {
        installDb(model)
        const mention = 'I write <tool_call> tags. Watch:\n\n'
        const marker = await record('call_1', 'roll_dice', 'rolled a four')

        await send(historyWith(mention + marker))

        expect(JSON.stringify(sent[0])).toContain(escaped(`Rolling.\n\n${mention}${asText('roll_dice', 'rolled a four')}\n\nDone.`))
    })
})

const rolled = 'rolled a four'
const claudeMessages = [
    { role: 'user', content: [{ type: 'text', text: 'roll for me' }] },
    { role: 'assistant', content: [{ type: 'tool_use', id: 'call_1', name: 'roll_dice', input: '{"sides":6}' }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call_1', content: [{ type: 'text', text: rolled }] }] },
    { role: 'assistant', content: [{ type: 'text', text: 'Rolling.\n\n\n\nDone.' }] },
    { role: 'user', content: [{ type: 'text', text: 'summarize' }] },
]
const openAIMessages = [
    { role: 'user', content: 'roll for me' },
    {
        role: 'assistant', content: 'Rolling.\n\n',
        tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'roll_dice', arguments: '{"sides":6}' } }],
    },
    { role: 'tool', content: rolled, tool_call_id: 'call_1' },
    { role: 'assistant', content: '\n\nDone.' },
    { role: 'user', content: 'summarize' },
]
const responsesInput = [
    { role: 'user', content: [{ type: 'input_text', text: 'roll for me' }] },
    { role: 'assistant', content: [{ type: 'output_text', text: 'Rolling.\n\n', annotations: [] }], status: 'completed', type: 'message' },
    { type: 'function_call', call_id: 'call_1', name: 'roll_dice', arguments: '{"sides":6}', status: 'completed' },
    { type: 'function_call_output', call_id: 'call_1', output: rolled },
    { role: 'assistant', content: [{ type: 'output_text', text: '\n\nDone.', annotations: [] }], status: 'completed', type: 'message' },
    { role: 'user', content: [{ type: 'input_text', text: 'summarize' }] },
]

describe('a main send that declares the history\'s tool', () => {
    test.each([
        { name: 'Claude', model: CLAUDE, read: (body: Sent) => body.messages, expected: claudeMessages },
        { name: 'OpenAI chat', model: OPENAI, read: (body: Sent) => body.messages, expected: openAIMessages },
        { name: 'OpenAI Responses', model: RESPONSES, read: (body: Sent) => body.input, expected: responsesInput },
    ])('G: $name sends the tool blocks it sent before', async ({ model, read, expected }) => {
        installDb(model)
        switchedOn('roll_dice')

        await send(historyWith(await record('call_1', 'roll_dice', rolled)))

        expect(read(sent[0])).toEqual(expected)
    })

    test('G: Google sends the function call and its response as before', async () => {
        installDb(GOOGLE)
        switchedOn('roll_dice')

        await send(historyWith(await record('call_1', 'roll_dice', rolled)))

        expect(sent[0].contents).toMatchInlineSnapshot(`
          [
            {
              "parts": [
                {
                  "text": "roll for me",
                },
              ],
              "role": "user",
            },
            {
              "parts": [
                {
                  "text": "Rolling.",
                },
                {
                  "functionCall": {
                    "args": "{"sides":6}",
                    "name": "roll_dice",
                  },
                },
              ],
              "role": "model",
            },
            {
              "parts": [
                {
                  "functionResponse": {
                    "name": "roll_dice",
                    "response": {
                      "data": [
                        "rolled a four",
                      ],
                    },
                  },
                },
              ],
            },
            {
              "parts": [
                {
                  "text": "Done.",
                },
              ],
              "role": "model",
            },
            {
              "parts": [
                {
                  "text": "summarize",
                },
              ],
              "role": "user",
            },
          ]
        `)
    })

    test.each([
        { name: 'the reverse proxy in Bedrock format', model: 'reverse_proxy', extra: { customAPIFormat: LLMFormat.AWSBedrockClaude, forceReplaceUrl: 'https://proxy.invalid/v1/messages', customProxyRequestModel: 'synthetic-model' } },
        { name: 'Ollama Cloud as OpenAI chat', model: 'ollama-cloud', extra: { ollamaRequestFormat: LLMFormat.OpenAICompatible } },
        { name: 'Ollama Cloud as Claude', model: 'ollama-cloud', extra: { ollamaRequestFormat: LLMFormat.Anthropic } },
    ])('G: $name keeps the tool blocks', async ({ model, extra }) => {
        installDb(model, extra)
        switchedOn('roll_dice')

        await send(historyWith(await record('call_1', 'roll_dice', rolled)))

        expect(sent).toHaveLength(1)
        expect(JSON.stringify(sent[0].messages)).toMatch(/tool_use|tool_calls/)
        expect(JSON.stringify(sent[0].messages)).not.toContain('[Tool call:')
    })

    test.each(formats.slice(0, 4))('G: an unreadable record of a switched-on tool on $name is not written out', async ({ model }) => {
        installDb(model)
        switchedOn('roll_dice')

        await send(historyWith('<tool_call>never-stored\uf100roll_dice</tool_call>\n\n'))

        expect(JSON.stringify(sent[0])).not.toContain('[Tool call:')
    })
})

describe('a turn that calls a declared and an undeclared tool', () => {
    test.each([
        { name: 'Claude', model: CLAUDE, read: (body: Sent) => body.messages },
        { name: 'OpenAI chat', model: OPENAI, read: (body: Sent) => body.messages },
        { name: 'OpenAI Responses', model: RESPONSES, read: (body: Sent) => body.input },
        { name: 'Google', model: GOOGLE, read: (body: Sent) => body.contents },
    ])('R: $name keeps the declared pair and writes the other out', async ({ model, read }) => {
        installDb(model)
        switchedOn('roll_dice')
        const declared = await record('call_1', 'roll_dice', rolled)
        const undeclared = await record('call_2', 'old_tool', 'an old answer')
        const formated = historyWith(undeclared + declared)
        const before = structuredClone(formated)

        await send(formated)

        const json = JSON.stringify(read(sent[0]))
        expect(json).toContain(escaped(asText('old_tool', 'an old answer')))
        expect(json).not.toContain('call_2')
        expect(json).not.toContain('<tool_call>')
        if (model === GOOGLE) {
            expect(json).toContain('functionCall')
            expect(json).toContain('functionResponse')
        }
        else {
            expect(json.match(/call_1/g)).toHaveLength(2)
        }
        expect(formated, 'the caller\'s messages are unchanged').toStrictEqual(before)
    })
})
