/**
 * Claude's tool loop for a reply that is not streamed. A refused follow-up is sent again, and a follow-up that stays
 * refused fails with the text and remembered calls of the finished rounds. A chat reply keeps that text in its answer;
 * any other caller gets only the marks and the last answer. Fixtures are full Messages API objects. The real
 * `requestClaude` runs. Mocked: the transport, the tool path, `sleep`, the database, store and plugin modules, so nothing
 * here says anything about a live provider or a native backend. Tests whose title starts with `guard:` pass with or
 * without the rule.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
    /** When set, `sleep` waits for it instead of resolving at once. */
    sleepGate: undefined as ((ms: number) => Promise<void>) | undefined,
}))

vi.mock('../../globalApi.svelte', () => ({
    fetchNative: vi.fn(), globalFetch: vi.fn(),
    addFetchLog: vi.fn(), textifyReadableStream: vi.fn(async () => 'FAILBODY'),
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
vi.mock('../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../tts', () => ({ sayTTS: vi.fn() }))
vi.mock('../../storage/database.svelte', () => ({ getDatabase: () => h.db, setDatabase: vi.fn() }))
vi.mock('../../stores.svelte', () => ({
    get DBState() { return { db: h.db } },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    bodyIntercepterStore: [],
}))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../alert', () => ({ alertError: vi.fn() }))
vi.mock('../files/inlays', () => ({
    saveInlayedSignature: vi.fn(), setInlayAsset: vi.fn(), writeInlayImage: vi.fn(), supportsInlayImage: vi.fn(() => false),
}))
vi.mock('../mcp/mcp', () => ({ callTool: vi.fn(), decodeToolCall: vi.fn(), encodeToolCall: vi.fn() }))
vi.mock('../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../plugins/plugins.svelte', () => ({
    customProviderStore: writable([]),
    pluginV2: { providerOptions: new Map(), providers: new Map() },
}))
vi.mock('../../plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: [] }))
vi.mock('../../model/modelData/modelDataStore', () => ({
    startModelData: vi.fn(), refreshModelDataNow: vi.fn(), loadProviderLists: vi.fn(), saveProviderLists: vi.fn(async () => {}),
}))
vi.mock('../../util', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../util')>()),
    sleep: async (ms: number) => { await h.sleepGate?.(ms) },
}))

import { globalFetch } from '../../globalApi.svelte'
import { callTool, encodeToolCall } from '../mcp/mcp'
import { LLMFlags, LLMFormat, LLMProvider, LLMTokenizer } from '../../model/types'
import { requestClaude } from './anthropic'

const globalFetchMock = vi.mocked(globalFetch)
const callToolMock = vi.mocked(callTool)
const encodeMock = vi.mocked(encodeToolCall)

beforeEach(() => {
    for (const key of Object.keys(h.db)) { delete h.db[key] }
    Object.assign(h.db, {
        claudeAPIKey: 'plain-key', gptVisionQuality: 'low', additionalParams: [], customModels: [], modelTools: [],
        OaiCompAPIKeys: {}, requestRetrys: 2, temperature: 70, top_p: 0.9, thinkingType: 'off',
    })
    h.sleepGate = undefined
    globalFetchMock.mockReset()
    callToolMock.mockReset()
    callToolMock.mockResolvedValue([{ type: 'text', text: 'tool-out' }])
    encodeMock.mockReset()
    encodeMock.mockImplementation(async (call) => `<tool_call>${call.call.id}\uf100${call.call.name}</tool_call>\n\n`)
})

const mark = (id: string) => `<tool_call>${id}\uf100lookup</tool_call>\n\n`

// ---- fixtures: whole Messages API objects ----

const message = (content: unknown[], stop_reason: string) => ({
    ok: true, status: 200,
    data: { id: 'msg_1', type: 'message', role: 'assistant', content, stop_reason, usage: { input_tokens: 10, output_tokens: 5 } },
})
const textReply = (text: string) => message([{ type: 'text', text }], 'end_turn')
const emptyReply = () => message([], 'end_turn')
const toolReply = (text: string, id: string) => message([{ type: 'text', text }, { type: 'tool_use', id, name: 'lookup', input: { q: 1 } }], 'tool_use')
const refused = (text = 'Internal server error') => ({ ok: false, status: 500, data: { type: 'error', error: { type: 'api_error', message: text } } })

type Sent = { messages: unknown[] }

/** Answers the requests in order; the last answer repeats. Returns the bodies as they were sent. */
function respondWith(...responses: Array<() => unknown>): Sent[] {
    const sent: Sent[] = []
    globalFetchMock.mockImplementation(async (_url: unknown, options: unknown) => {
        sent.push(structuredClone((options as { body: Sent }).body))
        return (responses[sent.length - 1] ?? responses[responses.length - 1])() as never
    })
    return sent
}

const TOOLS = [{ name: 'lookup', description: 'd', inputSchema: { type: 'object', properties: { q: { type: 'number' } } }, mcpURL: 'https://u.test/mcp' }]

function ask(extra: Record<string, unknown> = {}) {
    return requestClaude({
        formated: [{ role: 'user', content: 'hello' }],
        aiModel: 'claude-3-5-sonnet-20241022',
        maxTokens: 100,
        mode: 'model',
        useStreaming: false,
        bias: {},
        tools: TOOLS,
        rememberToolUsage: true,
        modelInfo: {
            id: 'claude-3-5-sonnet-20241022', name: 'claude', internalID: 'claude-3-5-sonnet-20241022',
            provider: LLMProvider.Anthropic, format: LLMFormat.Anthropic, flags: [LLMFlags.hasStreaming],
            parameters: ['temperature'], tokenizer: LLMTokenizer.Claude,
        },
        ...extra,
    } as unknown as Parameters<typeof requestClaude>[0])
}

describe('a refused follow-up', () => {
    test('T6: is sent again with the same body, with no signal, and the tool runs once', async () => {
        const sent = respondWith(() => toolReply('A', 'toolu_1'), () => refused(), () => refused(), () => textReply('done'))

        const result = await ask({ abortSignal: null })

        expect(result).toMatchObject({ type: 'success' })
        expect(callToolMock).toHaveBeenCalledTimes(1)
        expect(sent).toHaveLength(4)
        expect(sent[2]).toEqual(sent[1])
        expect(sent[3]).toEqual(sent[1])
    })

    test('T7: each round has its own retries', async () => {
        h.db.requestRetrys = 1
        const sent = respondWith(
            () => toolReply('A', 'toolu_1'), () => refused(), () => toolReply('B', 'toolu_2'), () => refused(), () => textReply('done'),
        )

        const result = await ask()

        expect(result).toMatchObject({ type: 'success' })
        expect(callToolMock).toHaveBeenCalledTimes(2)
        expect(sent).toHaveLength(5)
    })

    test('T8: that stays refused fails with the server message and the finished rounds in order', async () => {
        const sent = respondWith(() => toolReply('A', 'toolu_1'), () => toolReply('B', 'toolu_2'), () => refused('boom'))

        const result = await ask()

        expect(result).toMatchObject({ type: 'fail', result: JSON.stringify(refused('boom').data) })
        expect((result as { keptText?: string }).keptText).toBe(`A\n\n${mark('toolu_1')}B\n\n${mark('toolu_2')}`)
        expect(callToolMock).toHaveBeenCalledTimes(2)
        expect(sent).toHaveLength(5)
    })

    test('T9: a follow-up with no content blocks is a blank reply', async () => {
        const sent = respondWith(() => toolReply('A', 'toolu_1'), () => emptyReply())

        const result = await ask({ rememberToolUsage: false })

        expect(result).toEqual({ type: 'success', result: '', finishReason: 'end_turn' })
        expect(sent).toHaveLength(2)
    })

    test('guard: T9: a first reply with no content blocks still fails', async () => {
        const sent = respondWith(() => emptyReply())

        const result = await ask()

        expect(result.type).toBe('fail')
        expect('keptText' in result).toBe(false)
        expect(sent).toHaveLength(1)
    })

    test('T10: a Stop during the wait ends the reply silently, with no further request', async () => {
        const controller = new AbortController()
        h.sleepGate = async () => { controller.abort() }
        const sent = respondWith(() => toolReply('A', 'toolu_1'), () => refused())

        const result = await ask({ abortSignal: controller.signal })

        expect(result).toEqual({ type: 'fail', result: 'Aborted', endsTurn: true })
        expect(sent).toHaveLength(2)
    })

    test('T10: a wait that never ends does not hold a stopped reply', async () => {
        const controller = new AbortController()
        h.sleepGate = () => new Promise(() => {})
        const sent = respondWith(() => toolReply('A', 'toolu_1'), () => {
            queueMicrotask(() => setTimeout(() => controller.abort(), 0))
            return refused()
        })

        const result = await ask({ abortSignal: controller.signal })

        expect(result).toEqual({ type: 'fail', result: 'Aborted', endsTurn: true })
        expect(sent).toHaveLength(2)
    })

    test('guard: a first request that is refused is not repeated here and keeps no text', async () => {
        const sent = respondWith(() => refused('Overloaded'))

        const result = await ask()

        expect(result).toMatchObject({ type: 'fail', failByServerError: true })
        expect('keptText' in result).toBe(false)
        expect(sent).toHaveLength(1)
    })
})

describe('a finished reply keeps the text written before each tool', () => {
    const script = () => respondWith(() => toolReply('A', 'toolu_1'), () => toolReply('B', 'toolu_2'), () => textReply('done'))
    const kept = `A\n\n${mark('toolu_1')}B\n\n${mark('toolu_2')}`

    test.each([['mainSend'], ['shownReply'], ['keepToolText']])('T21: for a caller that sets %s', async (flag) => {
        script()

        const result = await ask({ [flag]: true })

        expect(result).toEqual({ type: 'success', result: kept + 'done', finishReason: 'end_turn' })
    })

    test('T21: and stores a reply whose last answer is blank', async () => {
        respondWith(() => toolReply('A', 'toolu_1'), () => toolReply('B', 'toolu_2'), () => emptyReply())

        const result = await ask({ shownReply: true })

        expect(result).toEqual({ type: 'success', result: kept, finishReason: 'end_turn' })
    })

    test('guard: T22: a background caller gets the marks and the last answer only', async () => {
        script()

        const result = await ask()

        expect(result).toMatchObject({ type: 'success', result: mark('toolu_1') + mark('toolu_2') + 'done' })
    })

    test('guard: T22: an extraction keeps only the marks and the extracted value', async () => {
        h.db.jsonSchemaEnabled = true
        respondWith(() => toolReply('A', 'toolu_1'), () => textReply('{"name":"Bob"}'))

        const result = await ask({ shownReply: true, extractJson: 'name' })

        expect(result).toMatchObject({ type: 'success', result: mark('toolu_1') + 'Bob' })
    })

    test('guard: a reply with no tool round is the answer alone', async () => {
        respondWith(() => textReply('done'))

        const result = await ask({ shownReply: true })

        expect(result).toMatchObject({ type: 'success', result: 'done' })
    })
})
