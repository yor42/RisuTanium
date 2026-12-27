/**
 * Tool rounds of the four request builders that run tools (Claude, OpenAI-compatible, Responses, Google/Vertex), streamed
 * and not. The golden bodies in `toolRoundGoldens.json` are those of requests whose tool results hold text only; they are
 * compared as serialized text, so a key order or a value that changes fails. `RECORD_GOLDENS=1` rewrites them, which is
 * only right when the request shape is changed on purpose. Every builder is real; the transport, the tool path, `sleep`
 * and the database, store and plugin modules are mocked, so nothing here says anything about a live provider.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import { absorbLegacyForTest } from '../../../connections/tests/legacyFixture'

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
}))

vi.mock('../../../globalApi.svelte', () => ({
    fetchNative: vi.fn(), globalFetch: vi.fn(),
    addFetchLog: vi.fn(), textifyReadableStream: vi.fn(async () => ''),
    readImage: vi.fn(), aiWatermarkingLawApplies: vi.fn(() => false), getFileSrc: vi.fn(async () => ''),
    forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
    AppendableBuffer: class {}, LocalWriter: class {}, VirtualWriter: class {}, downloadFile: vi.fn(), saveAsset: vi.fn(async () => ''),
}))
vi.mock('../../../tokenizer', () => ({
    ChatTokenizer: class { constructor(_a: number, _b: string) {} async tokenizeChat() { return 1 } },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)), tokenizeNum: vi.fn(async () => [] as number[]), strongBan: vi.fn(),
}))
vi.mock('../../../characters', () => ({ createBlankChar: vi.fn(() => ({ name: '', chaId: '' })), getCharImage: vi.fn() }))
vi.mock('../../command', () => ({ processMultiCommand: vi.fn(async () => {}) }))
vi.mock('../../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../../tts', () => ({ sayTTS: vi.fn() }))
vi.mock('../../../storage/database.svelte', () => ({ getDatabase: () => absorbLegacyForTest(h.db), setDatabase: vi.fn() }))
vi.mock('../../../stores.svelte', () => ({
    get DBState() { return { db: absorbLegacyForTest(h.db) } },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    bodyIntercepterStore: [],
}))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../alert', () => ({ alertError: vi.fn(), alertToast: vi.fn() }))
vi.mock('../../files/inlays', () => ({
    saveInlayedSignature: vi.fn(), setInlayAsset: vi.fn(), writeInlayImage: vi.fn(), supportsInlayImage: vi.fn(() => false),
}))
vi.mock('../../mcp/mcp', () => ({ callTool: vi.fn(), decodeToolCall: vi.fn(), encodeToolCall: vi.fn() }))
vi.mock('../../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../../plugins/plugins.svelte', () => ({
    customProviderStore: writable([]),
    pluginV2: { providerOptions: new Map(), providers: new Map() },
}))
vi.mock('../../../plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: [] }))
vi.mock('../../../model/modelData/modelDataStore', () => ({
    startModelData: vi.fn(), refreshModelDataNow: vi.fn(), loadProviderLists: vi.fn(), saveProviderLists: vi.fn(async () => {}),
}))
vi.mock('../../../util', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../util')>()),
    sleep: async () => {},
}))

import { fetchNative, globalFetch } from '../../../globalApi.svelte'
import { LLMFlags, LLMFormat, LLMProvider, LLMTokenizer } from '../../../model/types'
import { callTool, decodeToolCall, encodeToolCall } from '../../mcp/mcp'
import { requestClaude } from '../anthropic'
import { attachResultImages } from '../toolResultImages'
import { requestGoogleCloudVertex } from '../google'
import { requestOpenAI, requestOpenAIResponseAPI } from '../openAI/requests'

const GOLDENS = resolve(process.cwd(), 'src/ts/process/request/tests/toolRoundGoldens.json')
const recording = process.env.RECORD_GOLDENS === '1'
const recorded: Record<string, unknown[]> = {}

type Builder = 'claude' | 'openai' | 'responses' | 'google'
const BUILDERS: readonly Builder[] = ['claude', 'openai', 'responses', 'google']

interface CallSpec { id: string, args: Record<string, unknown> }
const CALLS: readonly CallSpec[] = [{ id: 'call_1', args: { q: 1 } }, { id: 'call_2', args: { q: 2 } }]

const TOOLS = [{ name: 'lookup', description: 'd', inputSchema: { type: 'object', properties: { q: { type: 'number' } } }, mcpURL: 'https://u.test/mcp' }]

const sse = (body: string) => new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
const ev = (event: string, data: Record<string, unknown>) => `event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`
const data = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`

/** One provider response of a builder: a turn with tool calls, or the final text, as its API writes it. */
function providerReply(builder: Builder, stream: boolean, calls: readonly CallSpec[], text: string): unknown {
    if (builder === 'claude') {
        const blocks = [{ type: 'text', text }, ...calls.map((call) => ({ type: 'tool_use', id: call.id, name: 'lookup', input: call.args }))]
        const stop_reason = calls.length > 0 ? 'tool_use' : 'end_turn'
        if (!stream) {
            return { ok: true, status: 200, data: { id: 'msg_1', type: 'message', role: 'assistant', content: blocks, stop_reason, usage: { input_tokens: 10, output_tokens: 5 } } }
        }
        let body = ev('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', content: [], usage: { input_tokens: 10, output_tokens: 1 } } })
        body += ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
        body += ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text } })
        body += ev('content_block_stop', { index: 0 })
        calls.forEach((call, index) => {
            body += ev('content_block_start', { index: index + 1, content_block: { type: 'tool_use', id: call.id, name: 'lookup', input: {} } })
            body += ev('content_block_delta', { index: index + 1, delta: { type: 'input_json_delta', partial_json: JSON.stringify(call.args) } })
            body += ev('content_block_stop', { index: index + 1 })
        })
        body += ev('message_delta', { delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 5 } }) + ev('message_stop', {})
        return sse(body)
    }
    if (builder === 'openai') {
        const toolCalls = calls.map((call) => ({ id: call.id, type: 'function', function: { name: 'lookup', arguments: JSON.stringify(call.args) } }))
        const finish_reason = calls.length > 0 ? 'tool_calls' : 'stop'
        if (!stream) {
            return { ok: true, status: 200, data: { choices: [{ index: 0, message: { role: 'assistant', content: text, ...(calls.length > 0 ? { tool_calls: toolCalls } : {}) }, finish_reason }] } }
        }
        let body = data({ choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })
        if (calls.length > 0) {
            body += data({ choices: [{ index: 0, delta: { tool_calls: toolCalls.map((call, index) => ({ index, ...call })) }, finish_reason: null }] })
        }
        body += data({ choices: [{ index: 0, delta: {}, finish_reason }] }) + 'data: [DONE]\n\n'
        return sse(body)
    }
    if (builder === 'responses') {
        const items = calls.map((call) => ({ type: 'function_call', id: `fc_${call.id}`, call_id: call.id, name: 'lookup', arguments: JSON.stringify(call.args), status: 'completed' }))
        const message = { type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] }
        const output = [message, ...items]
        if (!stream) {
            return { ok: true, status: 200, data: { status: 'completed', output } }
        }
        let body = data({ type: 'response.output_text.delta', delta: text })
        for (const item of items) {
            body += data({ type: 'response.output_item.done', item })
        }
        body += data({ type: 'response.completed', response: { status: 'completed', output } })
        return sse(body)
    }
    const parts = [{ text }, ...calls.map((call) => ({ functionCall: { id: call.id, name: 'lookup', args: call.args } }))]
    const reply = { candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }] }
    if (!stream) {
        return { ok: true, status: 200, json: async () => reply, text: async () => JSON.stringify(reply) }
    }
    return sse(data(reply))
}

/** Answers the requests in order and returns the bodies, serialized as they were sent. */
function respondWith(replies: ReadonlyArray<() => unknown>): string[] {
    const sent: string[] = []
    const next = () => {
        const make = replies[sent.length - 1]
        if (!make) {
            throw new Error('unexpected extra request')
        }
        return make()
    }
    vi.mocked(fetchNative).mockImplementation(async (_url: unknown, options: unknown) => {
        sent.push(String((options as { body: string }).body))
        return next() as never
    })
    vi.mocked(globalFetch).mockImplementation(async (_url: unknown, options: unknown) => {
        sent.push(JSON.stringify((options as { body: unknown }).body))
        return next() as never
    })
    return sent
}

const MODELS: Record<Builder, { aiModel: string, format: LLMFormat, provider: LLMProvider, tokenizer: LLMTokenizer }> = {
    claude: { aiModel: 'claude-3-5-sonnet-20241022', format: LLMFormat.Anthropic, provider: LLMProvider.Anthropic, tokenizer: LLMTokenizer.Claude },
    openai: { aiModel: 'gpt4o', format: LLMFormat.OpenAICompatible, provider: LLMProvider.OpenAI, tokenizer: LLMTokenizer.tiktokenO200Base },
    responses: { aiModel: 'gpt4o-response-api', format: LLMFormat.OpenAIResponseAPI, provider: LLMProvider.OpenAI, tokenizer: LLMTokenizer.tiktokenO200Base },
    google: { aiModel: 'gemini-3.8-flash', format: LLMFormat.GoogleCloud, provider: LLMProvider.GoogleCloud, tokenizer: LLMTokenizer.GoogleCloud },
}

interface AskOptions { builder: Builder, stream: boolean, flags?: LLMFlags[], formated?: unknown[], extra?: Record<string, unknown> }

/** Sends one reply through the real builder and drains a streamed one. */
async function ask(options: AskOptions): Promise<{ type: string, result: unknown }> {
    const model = MODELS[options.builder]
    const arg = {
        formated: structuredClone(options.formated ?? [{ role: 'system', content: 'SYS' }, { role: 'user', content: 'hello' }]),
        aiModel: model.aiModel,
        maxTokens: 100,
        temperature: 0.7,
        mode: 'model',
        useStreaming: options.stream,
        bias: {},
        biasString: [],
        tools: TOOLS,
        rememberToolUsage: true,
        modelInfo: {
            id: model.aiModel, name: model.aiModel, internalID: model.aiModel, provider: model.provider, format: model.format,
            flags: options.flags ?? [LLMFlags.hasImageInput, LLMFlags.hasStreaming, LLMFlags.hasFullSystemPrompt],
            parameters: ['temperature'], tokenizer: model.tokenizer,
        },
        ...options.extra,
    } as unknown as Parameters<typeof requestClaude>[0]
    const request = options.builder === 'claude' ? requestClaude(arg)
        : options.builder === 'openai' ? requestOpenAI(arg)
            : options.builder === 'responses' ? requestOpenAIResponseAPI(arg)
                : requestGoogleCloudVertex(arg)
    const response = await request
    if (response.type === 'streaming') {
        const reader = (response.result as ReadableStream<unknown>).getReader()
        while (!(await reader.read()).done) { /* drained */ }
    }
    return response as { type: string, result: unknown }
}

const SETTINGS = {
    roleplay: {},
    utility: { liveRunStream: true },
} as const

/** A tool round of two calls, then the final text. */
async function toolRound(builder: Builder, stream: boolean, extra: Record<string, unknown> = {}, flags?: LLMFlags[]): Promise<string[]> {
    const sent = respondWith([() => providerReply(builder, stream, CALLS, 'Let me look.'), () => providerReply(builder, stream, [], 'done')])
    await ask({ builder, stream, extra, flags })
    return sent
}

const STORED = 'stored_1\uf100lookup'
const REPLAY = [
    { role: 'system', content: 'SYS' },
    { role: 'user', content: 'hello' },
    { role: 'assistant', content: `before\n\n<tool_call>${STORED}</tool_call>\n\nafter` },
    { role: 'user', content: 'again' },
]

/** The next message after a remembered tool call. */
async function replay(builder: Builder, stream: boolean): Promise<string[]> {
    const sent = respondWith([() => providerReply(builder, stream, [], 'done')])
    await ask({ builder, stream, formated: REPLAY })
    return sent
}

beforeEach(() => {
    for (const key of Object.keys(h.db)) { delete h.db[key] }
    Object.assign(h.db, {
        claudeAPIKey: 'plain-key', openAIKey: 'openai-key', google: { accessToken: 'gk', projectId: 'proj' },
        gptVisionQuality: 'high', additionalParams: [], customModels: [], modelTools: [], OaiCompAPIKeys: {},
        requestRetrys: 0, temperature: 70, top_p: 0.9, thinkingType: 'off', newOAIHandle: true,
    })
    vi.mocked(fetchNative).mockReset()
    vi.mocked(globalFetch).mockReset()
    vi.mocked(callTool).mockReset()
    vi.mocked(callTool).mockImplementation(async (name: string, args: unknown) => [{ type: 'text', text: JSON.stringify({ ran: name, args }) }])
    vi.mocked(encodeToolCall).mockReset()
    vi.mocked(encodeToolCall).mockImplementation(async (call) => `<tool_call>${call.call.id}\uf100${call.call.name}</tool_call>\n\n`)
    vi.mocked(decodeToolCall).mockReset()
})

function compare(name: string, sent: string[]): void {
    const bodies = sent.map((body) => JSON.parse(body) as unknown)
    if (recording) {
        recorded[name] = bodies
        writeFileSync(GOLDENS, `${JSON.stringify(recorded, null, 1)}\n`)
        return
    }
    const golden = JSON.parse(readFileSync(GOLDENS, 'utf8')) as Record<string, unknown[]>
    expect(golden[name], name).toBeDefined()
    expect(sent).toEqual(golden[name].map((body) => JSON.stringify(body)))
}

describe('requests whose tool results hold text only', () => {
    for (const builder of BUILDERS) {
        for (const stream of [false, true]) {
            const label = `${builder} ${stream ? 'streamed' : 'unstreamed'}`
            for (const [setting, extra] of Object.entries(SETTINGS)) {
                test(`${label}, ${setting}: a tool round`, async () => {
                    compare(`${label} ${setting} round`, await toolRound(builder, stream, extra))
                })
            }
            test(`${label}: a tool round with simplified tool usage`, async () => {
                h.db.simplifiedToolUse = true
                compare(`${label} simplified round`, await toolRound(builder, stream))
            })
            test(`${label}: a replayed stored call`, async () => {
                vi.mocked(decodeToolCall).mockImplementation(async () => ({
                    call: { id: 'stored_1', name: 'lookup', arg: builder === 'openai' || builder === 'responses' ? '{"q":1}' : { q: 1 } },
                    response: [{ type: 'text', text: 'stored-out' }],
                }))
                compare(`${label} replay`, await replay(builder, stream))
            })
        }
    }
})

const PICTURE = 'QkFTRTY0LVBJQ1RVUkU='
const CAPTION = 'Pictures from the tool results above, in order: a.png'

/** The first call answers with a picture when the request says it shows pictures, the second with text only. */
function onePicture(): void {
    vi.mocked(callTool).mockImplementation(async (_name: string, args: unknown, ctx?: { showsImages?: boolean }) => {
        const first = (args as { q: number }).q === 1
        const result = [{ type: 'text' as const, text: JSON.stringify({ args }) }]
        return first && ctx?.showsImages ? attachResultImages(result, [{ label: 'a.png', mimeType: 'image/png', data: PICTURE }]) : result
    })
}

type Json = Record<string, any>

/** What holds the pictures of the follow-up of a round in each format, and the results beside it. */
function pictureParts(builder: Builder, body: Json): unknown {
    if (builder === 'claude') {
        const results = body.messages[body.messages.length - 1].content as Json[]
        return results.map((result) => (result.content as Json[]).map((part) => part.type === 'image' ? `image:${part.source.media_type}:${part.source.data}` : 'text'))
    }
    if (builder === 'openai') {
        return (body.messages.slice(-3) as Json[]).map((message) => [message.role, ...(Array.isArray(message.content) ? (message.content as Json[]).map((part) => part.type === 'text' ? part.text : `${part.image_url.url} ${part.image_url.detail}`) : [])])
    }
    if (builder === 'responses') {
        return (body.input.slice(-3) as Json[]).map((item) => item.type === 'function_call_output' ? 'output' : [item.role, ...(item.content as Json[]).map((part) => part.type === 'input_text' ? part.text : `${part.image_url} ${part.detail}`)])
    }
    return (body.contents[body.contents.length - 1].parts as Json[]).map((part) => part.inlineData ? `inline:${part.inlineData.mimeType}:${part.inlineData.data}` : 'response')
}

const EXPECTED: Record<Builder, unknown> = {
    claude: [['text', `image:image/png:${PICTURE}`], ['text']],
    openai: [['tool'], ['tool'], ['user', CAPTION, `data:image/png;base64,${PICTURE} high`]],
    responses: ['output', 'output', ['user', CAPTION, `data:image/png;base64,${PICTURE} high`]],
    google: ['response', 'response', `inline:image/png:${PICTURE}`],
}

const times = (text: string, part: string) => text.split(part).length - 1

describe('a tool result with a picture', () => {
    for (const builder of BUILDERS) {
        for (const stream of [false, true]) {
            const label = `${builder} ${stream ? 'streamed' : 'unstreamed'}`

            test(`${label}: the follow-up carries it where the format takes it, once`, async () => {
                onePicture()

                const sent = await toolRound(builder, stream)

                expect(times(sent[0], PICTURE)).toBe(0)
                expect(times(sent[1], PICTURE)).toBe(1)
                expect(pictureParts(builder, JSON.parse(sent[1]) as Json)).toEqual(EXPECTED[builder])
            })

            test(`${label}: a follow-up sent again carries it again`, async () => {
                onePicture()
                h.db.requestRetrys = 1
                const refusal = builder === 'claude' && !stream
                    ? { ok: false, status: 500, data: { type: 'error', error: { type: 'api_error', message: 'x' } } }
                    : null
                const failed = () => refusal ?? (stream ? new Response('x', { status: 500, headers: { 'Content-Type': 'text/plain' } }) : { ok: false, status: 500, data: { error: { message: 'x' } }, text: async () => 'x' })
                const sent = respondWith([() => providerReply(builder, stream, CALLS, 'Let me look.'), failed, () => providerReply(builder, stream, [], 'done')])

                await ask({ builder, stream })

                expect(sent).toHaveLength(3)
                expect(sent[2]).toBe(sent[1])
                expect(times(sent[2], PICTURE)).toBe(1)
            })

            test(`${label}: what is remembered and the next message hold no picture, and the text is still there`, async () => {
                onePicture()
                const remembered: Parameters<typeof encodeToolCall>[0][] = []
                vi.mocked(encodeToolCall).mockImplementation(async (call) => {
                    remembered.push(structuredClone(call))
                    return `<tool_call>${call.call.id}\uf100${call.call.name}</tool_call>\n\n`
                })
                await toolRound(builder, stream)
                const first = remembered[0]

                expect(JSON.stringify(remembered)).not.toContain(PICTURE)
                vi.mocked(decodeToolCall).mockImplementation(async () => first)
                const sent = await replay(builder, stream)

                expect(sent[0]).not.toContain(PICTURE)
                expect(sent[0]).toContain('q')
                expect(sent[0]).toContain('args')
            })

            test(`${label}: a model without image input is sent no picture`, async () => {
                onePicture()
                const flags = [LLMFlags.hasStreaming, LLMFlags.hasFullSystemPrompt]

                const sent = await toolRound(builder, stream, {}, flags)

                expect(sent).toHaveLength(2)
                expect(sent[1]).not.toContain(PICTURE)
                expect(vi.mocked(callTool).mock.calls[0][2]).not.toHaveProperty('showsImages')
            })
        }
    }

    test('a round leaves the messages of the send as they were, so another attempt starts without the picture', async () => {
        for (const builder of BUILDERS) {
            onePicture()
            const formated = [{ role: 'user', content: 'hello' }]
            const sent = respondWith([() => providerReply(builder, false, CALLS, 'x'), () => providerReply(builder, false, [], 'done')])

            await ask({ builder, stream: false, formated })

            expect(times(sent[1], PICTURE), builder).toBe(1)
            expect(JSON.stringify(formated), builder).not.toContain(PICTURE)
        }
    })
})

