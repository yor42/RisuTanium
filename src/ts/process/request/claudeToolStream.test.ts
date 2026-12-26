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

import { language } from 'src/lang'
import { alertError } from '../../alert'
import { fetchNative, globalFetch } from '../../globalApi.svelte'
import { callTool, decodeToolCall, encodeToolCall } from '../mcp/mcp'
import { LLMFlags, LLMFormat, LLMProvider, LLMTokenizer } from '../../model/types'
import type { TokenUsage, UsageMeterState } from '../../usage/usageTypes'
import { requestClaude } from './anthropic'
import { TOOL_ROUND_KEY } from './finishReason'

/**
 * Claude's tool loop for a streamed reply. Fixtures follow the event order of Anthropic's streaming docs: `message_start`,
 * a text or `tool_use` block with its deltas and stop, `message_delta`, `message_stop`; a shape Anthropic does not send is
 * labelled synthetic in the title. The real `requestClaude` runs. Mocked: the transport, the tool path, `sleep`, the
 * database, store and plugin modules, so nothing here says anything about a live provider or a native backend.
 */

const fetchNativeMock = vi.mocked(fetchNative)
const globalFetchMock = vi.mocked(globalFetch)
const callToolMock = vi.mocked(callTool)
const encodeMock = vi.mocked(encodeToolCall)
const encoder = new TextEncoder()

beforeEach(() => {
    for (const key of Object.keys(h.db)) { delete h.db[key] }
    Object.assign(h.db, {
        claudeAPIKey: 'plain-key', proxyKey: 'plain-key', gptVisionQuality: 'low', additionalParams: [], customModels: [], modelTools: [],
        OaiCompAPIKeys: {}, requestRetrys: 0, temperature: 70, top_p: 0.9, thinkingType: 'adaptive',
    })
    h.sleepGate = undefined
    fetchNativeMock.mockReset()
    globalFetchMock.mockReset()
    callToolMock.mockReset()
    callToolMock.mockResolvedValue([{ type: 'text', text: 'tool-out' }])
    encodeMock.mockReset()
    encodeMock.mockImplementation(async (call) => `<tool_call>${call.call.id}\uf100${call.call.name}</tool_call>\n\n`)
    vi.mocked(decodeToolCall).mockReset()
    vi.mocked(alertError).mockClear()
})

// ---- fixtures ----

const ev = (event: string, data: Record<string, unknown>) => `event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`
const messageStart = () => ev('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', content: [], model: 'claude-3-5-sonnet-20241022', usage: { input_tokens: 10, output_tokens: 1 } } })
const blockStart = (index: number, content_block: Record<string, unknown>) => ev('content_block_start', { index, content_block })
const delta = (index: number, value: Record<string, unknown>) => ev('content_block_delta', { index, delta: value })
const blockStop = (index: number) => ev('content_block_stop', { index })
const ping = () => ev('ping', {})
const textBlock = (index: number, ...pieces: string[]) => blockStart(index, { type: 'text', text: '' }) + ping() + pieces.map((text) => delta(index, { type: 'text_delta', text })).join('') + blockStop(index)
const toolStart = (index: number, id: string, name = 'lookup') => blockStart(index, { type: 'tool_use', id, name, input: {} })
const inputDelta = (index: number, partial_json: string) => delta(index, { type: 'input_json_delta', partial_json })
/** A tool call as the API streams it: an empty first piece, then the JSON in pieces. The first piece alone is not JSON. */
const toolBlock = (index: number, id: string, pieces: string[] = ['{"q"', ':1}'], name = 'lookup') =>
    toolStart(index, id, name) + inputDelta(index, '') + pieces.map((piece) => inputDelta(index, piece)).join('') + blockStop(index)
const messageEnd = (stop_reason: string | null = 'end_turn', output_tokens = 5) =>
    ev('message_delta', { delta: { stop_reason, stop_sequence: null }, usage: { output_tokens } }) + ev('message_stop', {})
const errorEvent = (type: string, message: string) => ev('error', { error: { type, message } })
const OVERLOAD = errorEvent('overloaded_error', 'Overloaded')

const textReply = (text: string) => messageStart() + textBlock(0, text) + messageEnd()
const toolReply = (text: string, id: string) => messageStart() + textBlock(0, text) + toolBlock(1, id) + messageEnd('tool_use')

function sse(body: string, status = 200): Response {
    let sent = false
    return new Response(new ReadableStream<Uint8Array>({
        pull(controller) {
            if (sent) { controller.close(); return }
            sent = true
            controller.enqueue(encoder.encode(body))
        },
    }), { status, headers: { 'Content-Type': 'text/event-stream' } })
}

function sseEveryByte(body: string): Response {
    const bytes = encoder.encode(body)
    let at = 0
    return new Response(new ReadableStream<Uint8Array>({
        pull(controller) {
            if (at >= bytes.length) { controller.close(); return }
            controller.enqueue(bytes.slice(at, ++at))
        },
    }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
}

type Make = () => Response
function respondWith(...responses: Make[]): void {
    let next = 0
    fetchNativeMock.mockImplementation(async () => {
        const make = responses[next++]
        if (!make) { throw new Error('unexpected extra fetch') }
        return make()
    })
}
const reply = (body: string, status = 200): Make => () => sse(body, status)

interface SentBody {
    messages: { role: string, content: unknown }[]
    system?: unknown
    tools?: unknown
    thinking?: unknown
    stream?: boolean
}
const sentBody = (index: number): SentBody => JSON.parse(String((fetchNativeMock.mock.calls[index][1] as { body: string }).body)) as SentBody
const sentKinds = () => fetchNativeMock.mock.calls.map((call) => (call[1] as { interceptor?: string }).interceptor)

const TOOLS = [{ name: 'lookup', description: 'd', inputSchema: { type: 'object', properties: { q: { type: 'number' } } }, mcpURL: 'https://u.test/mcp' }]

/** The argument object of the last request, which is the one the request writes to. */
let sentArg: Record<string, unknown> = {}

function ask(extra: Record<string, unknown> = {}) {
    sentArg = {
        formated: [{ role: 'system', content: 'SYS' }, { role: 'user', content: 'hello', cachePoint: true }],
        aiModel: 'claude-3-5-sonnet-20241022',
        maxTokens: 100,
        mode: 'model',
        useStreaming: true,
        bias: {},
        tools: TOOLS,
        modelInfo: {
            id: 'claude-3-5-sonnet-20241022', name: 'claude', internalID: 'claude-3-5-sonnet-20241022',
            provider: LLMProvider.Anthropic, format: LLMFormat.Anthropic, flags: [LLMFlags.hasStreaming, LLMFlags.claudeAdaptiveThinking],
            parameters: ['temperature'], tokenizer: LLMTokenizer.Claude,
        },
        ...extra,
    }
    return requestClaude(sentArg as unknown as Parameters<typeof requestClaude>[0])
}

async function streamOf(extra: Record<string, unknown> = {}): Promise<ReadableStream<Record<string, string>>> {
    const response = await ask(extra)
    expect(response.type).toBe('streaming')
    return response.result as ReadableStream<Record<string, string>>
}

interface Outcome { chunks: Record<string, string>[], texts: string[], error: Error | null }

async function collect(stream: ReadableStream<Record<string, string>>): Promise<Outcome> {
    const reader = stream.getReader()
    const chunks: Record<string, string>[] = []
    let error: Error | null = null
    try {
        for (;;) {
            const { done, value } = await reader.read()
            if (done) { break }
            chunks.push(value)
        }
    }
    catch (thrown) {
        error = thrown as Error
    }
    return { chunks, texts: chunks.map((chunk) => chunk['0']), error }
}

const run = async (extra: Record<string, unknown> = {}) => collect(await streamOf(extra))
const last = (outcome: Outcome) => outcome.texts[outcome.texts.length - 1]

/** A tool call that ends only when the run is aborted, as an approval wait does. */
const heldCall = (signal: AbortSignal) => new Promise<{ type: 'text', text: string }[]>((resolve) => {
    signal.addEventListener('abort', () => resolve([{ type: 'text', text: 'stopped' }]), { once: true })
})

const settlesSoon = (work: Promise<unknown>) => Promise.race([work.then(() => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1000))])

// ---- tools run ----

describe('a streamed tool turn is answered and the reply goes on', () => {
    test('T1: text and one call: the tool runs and the follow-up carries the turn', async () => {
        respondWith(reply(toolReply('Let me look.', 'toolu_1')), reply(textReply('done')))

        const outcome = await run()

        expect(outcome.error).toBeNull()
        expect(callToolMock).toHaveBeenCalledTimes(1)
        expect(callToolMock.mock.calls[0].slice(0, 2)).toEqual(['lookup', { q: 1 }])
        expect(fetchNativeMock).toHaveBeenCalledTimes(2)
        const first = sentBody(0)
        const second = sentBody(1)
        expect(second.stream).toBe(true)
        expect([second.system, second.tools, second.thinking]).toEqual([first.system, first.tools, first.thinking])
        expect(second.messages[0]).toEqual(first.messages[0])
        expect(second.messages.slice(1)).toEqual([
            { role: 'assistant', content: [{ type: 'text', text: 'Let me look.' }, { type: 'tool_use', id: 'toolu_1', name: 'lookup', input: { q: 1 } }] },
            { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: [{ type: 'text', text: 'tool-out' }] }] },
        ])
        expect(last(outcome)).toBe('Let me look.\n\ndone')
        expect(sentKinds()).toEqual(['anthropic_streaming', 'anthropic_tool'])
    })

    test('T2: two calls, one not offered: one user message, results in order, the second refused', async () => {
        respondWith(
            reply(messageStart() + toolBlock(0, 'toolu_1') + toolBlock(1, 'toolu_2', ['{}'], 'other') + messageEnd('tool_use')),
            reply(textReply('done')),
        )

        await run()

        expect(callToolMock).toHaveBeenCalledTimes(1)
        const results = sentBody(1).messages.at(-1)!
        expect(results).toEqual({
            role: 'user',
            content: [
                { type: 'tool_result', tool_use_id: 'toolu_1', content: [{ type: 'text', text: 'tool-out' }] },
                { type: 'tool_result', tool_use_id: 'toolu_2', content: [{ type: 'text', text: 'Tool other is not available.' }] },
            ],
        })
    })

    test.each([
        ['only an empty partial_json', toolStart(0, 'toolu_1') + inputDelta(0, '') + blockStop(0)],
        ['no delta at all', toolStart(0, 'toolu_1') + blockStop(0)],
    ])('T3: a call with %s gets an empty object', async (_name, block) => {
        respondWith(reply(messageStart() + block + messageEnd('tool_use')), reply(textReply('done')))

        await run()

        expect(callToolMock.mock.calls[0]?.[1]).toEqual({})
    })

    const THINKING_TURN = messageStart()
        + blockStart(0, { type: 'thinking', thinking: '', signature: '' })
        + delta(0, { type: 'thinking_delta', thinking: 'first ' })
        + delta(0, { type: 'thinking_delta', thinking: 'idea' })
        + delta(0, { type: 'signature_delta', signature: 'Eq+a/b=c==' })
        + blockStop(0)
        + blockStart(1, { type: 'thinking', thinking: '', signature: '' })
        + delta(1, { type: 'signature_delta', signature: 'Zz+/9=' })
        + blockStop(1)
        + blockStart(2, { type: 'redacted_thinking', data: 'EmwKAhgBEgy3va3pzix/LafPsn4aDFIT2Xlxh0L5L8rL' })
        + delta(2, { type: 'redacted_thinking', estimated_tokens: 40 })
        + blockStop(2)
        + toolBlock(3, 'toolu_1')
        + messageEnd('tool_use')

    test.each([
        ['one read', sse],
        ['every byte its own read', sseEveryByte],
    ])('T4: thinking, signatures and redacted thinking go back unchanged, in order (%s)', async (_name, make) => {
        respondWith(() => make(THINKING_TURN), reply(textReply('done')))

        await run()

        expect(sentBody(1).messages.at(-2)).toEqual({
            role: 'assistant',
            content: [
                { type: 'thinking', thinking: 'first idea', signature: 'Eq+a/b=c==' },
                { type: 'thinking', thinking: '', signature: 'Zz+/9=' },
                { type: 'redacted_thinking', data: 'EmwKAhgBEgy3va3pzix/LafPsn4aDFIT2Xlxh0L5L8rL' },
                { type: 'tool_use', id: 'toolu_1', name: 'lookup', input: { q: 1 } },
            ],
        })
    })

    test('T5: two tool rounds with remembered calls keep every earlier text', async () => {
        respondWith(reply(toolReply('A', 'toolu_1')), reply(toolReply('B', 'toolu_2')), reply(textReply('C')))
        const outcome = await run({ rememberToolUsage: true })

        const mark = (id: string) => `<tool_call>${id}\uf100lookup</tool_call>\n\n`
        expect(last(outcome)).toBe(`A\n\n${mark('toolu_1')}B\n\n${mark('toolu_2')}C`)
        for (let i = 1; i < outcome.texts.length; i++) {
            expect(outcome.texts[i].startsWith(outcome.texts[i - 1]), `chunk ${i}`).toBe(true)
        }
        expect(sentArg.additionalOutput).toBeUndefined()
    })

    test('T6: one usage report per round, the first before the tool runs', async () => {
        const reports: TokenUsage[] = []
        const meter: UsageMeterState = { report: (usage) => { reports.push(usage) }, markFailed: vi.fn(), reported: () => null, failed: () => false }
        let atCall = -1
        callToolMock.mockImplementation(async () => { atCall = reports.length; return [{ type: 'text', text: 'tool-out' }] })
        respondWith(
            reply(messageStart() + toolBlock(0, 'toolu_1') + messageEnd('tool_use', 7)),
            reply(messageStart() + textBlock(0, 'done') + messageEnd('end_turn', 9)),
        )

        await run({ usageMeter: meter })

        expect(atCall).toBe(1)
        expect(reports).toHaveLength(2)
        expect(reports.reduce((sum, usage) => sum + usage.output, 0)).toBe(16)
        expect(reports.reduce((sum, usage) => sum + usage.input, 0)).toBe(20)
    })
})

// ---- the follow-up ----

describe('the follow-up request', () => {
    test('T8: a refused follow-up is repeated without running the tool again', async () => {
        h.db.requestRetrys = 1
        respondWith(reply(toolReply('A', 'toolu_1')), reply('', 500), reply(textReply('done')))

        const outcome = await run()

        expect(outcome.error).toBeNull()
        expect(callToolMock).toHaveBeenCalledTimes(1)
        expect(fetchNativeMock).toHaveBeenCalledTimes(3)
        expect(sentBody(2)).toEqual(sentBody(1))
        expect(last(outcome)).toBe('A\n\ndone')
    })

    test('the retry count starts again in each round', async () => {
        h.db.requestRetrys = 1
        respondWith(
            reply(toolReply('A', 'toolu_1')), reply('', 500),
            reply(toolReply('B', 'toolu_2')), reply('', 500),
            reply(textReply('done')),
        )

        const outcome = await run()

        expect(outcome.error).toBeNull()
        expect(last(outcome)).toBe('A\n\nB\n\ndone')
        expect(fetchNativeMock).toHaveBeenCalledTimes(5)
    })

    test('T9: a follow-up that stays refused fails the reply with the server answer and keeps the text', async () => {
        h.db.requestRetrys = 2
        respondWith(reply(toolReply('A', 'toolu_1')), reply('', 500), reply('', 500), reply('', 500))

        const outcome = await run()

        expect(outcome.error?.message).toBe('FAILBODY')
        expect(last(outcome)).toBe('A\n\n')
        expect(callToolMock).toHaveBeenCalledTimes(1)
        expect(fetchNativeMock).toHaveBeenCalledTimes(4)
        expect(alertError).not.toHaveBeenCalled()
    })

    test('T10: an overload in a later round keeps the text and runs no tool again', async () => {
        Object.assign(h.db, { antiServerOverloads: true, requestRetrys: 1 })
        respondWith(
            reply(toolReply('A', 'toolu_1')),
            reply(messageStart() + textBlock(0, 'lost') + OVERLOAD),
            reply(textReply('done')),
        )

        const outcome = await run()

        expect(callToolMock).toHaveBeenCalledTimes(1)
        expect(sentBody(2)).toEqual(sentBody(1))
        expect(outcome.texts).toContain('A\n\nOverload detected, retrying...')
        expect(last(outcome)).toBe('A\n\ndone')
        expect(sentKinds()).toEqual(['anthropic_streaming', 'anthropic_tool', 'anthropic_streaming_retry'])
    })

    test('T12: an error in the second round keeps the text and the first round usage', async () => {
        const reports: TokenUsage[] = []
        const markFailed = vi.fn()
        const meter: UsageMeterState = { report: (usage) => { reports.push(usage) }, markFailed, reported: () => null, failed: () => false }
        respondWith(reply(toolReply('A', 'toolu_1')), reply(messageStart() + textBlock(0, 'B') + errorEvent('api_error', 'Bad thing')))

        const outcome = await run({ usageMeter: meter })

        expect(outcome.error?.message).toBe('api_error: Bad thing')
        expect(last(outcome)).toBe('A\n\nB')
        expect(reports).toHaveLength(1)
        expect(markFailed).toHaveBeenCalledTimes(1)
        expect(callToolMock).toHaveBeenCalledTimes(1)
    })

    test('T12: an error after a complete call runs no tool', async () => {
        respondWith(reply(messageStart() + textBlock(0, 'A') + toolBlock(1, 'toolu_1') + errorEvent('api_error', 'Bad thing')))

        const outcome = await run()

        expect(outcome.error?.message).toBe('api_error: Bad thing')
        expect(last(outcome)).toBe('A')
        expect(callToolMock).not.toHaveBeenCalled()
        expect(fetchNativeMock).toHaveBeenCalledTimes(1)
    })
})

// ---- what runs and what does not ----

describe('the stop reason decides whether tools run', () => {
    test.each([
        ['max_tokens inside the input', messageStart() + textBlock(0, 'A') + toolStart(1, 'toolu_1') + inputDelta(1, '{"q') + messageEnd('max_tokens'), 'max_tokens'],
        ['synthetic max_tokens after a closed block with cut JSON', messageStart() + textBlock(0, 'A') + toolBlock(1, 'toolu_1', ['{"q']) + messageEnd('max_tokens'), 'max_tokens'],
        ['refusal with a closed call', messageStart() + textBlock(0, 'A') + toolBlock(1, 'toolu_1') + messageEnd('refusal'), 'refusal'],
    ])('T15: guard: %s runs no tool and closes with the reason', async (_name, body, reason) => {
        respondWith(reply(body))

        const outcome = await run()

        expect(outcome.error).toBeNull()
        expect(callToolMock).not.toHaveBeenCalled()
        expect(fetchNativeMock).toHaveBeenCalledTimes(1)
        expect(outcome.chunks.at(-1)).toEqual({ '0': 'A', __finish_reason: reason })
    })

    test('T16: a stream cut after the call fails the reply and runs no tool', async () => {
        respondWith(reply(messageStart() + textBlock(0, 'A') + toolBlock(1, 'toolu_1')))

        const outcome = await run()

        expect(outcome.error?.message).toBe(language.errors.incompleteResponse)
        expect(last(outcome)).toBe('A')
        expect(callToolMock).not.toHaveBeenCalled()
    })

    test.each([
        ['end_turn with a closed call', toolBlock(0, 'toolu_1') + messageEnd('end_turn'), 1],
        ['no reason but message_stop', toolBlock(0, 'toolu_1') + messageEnd(null), 1],
        ['end_turn with an open call', toolStart(0, 'toolu_1') + inputDelta(0, '{"q":1}') + messageEnd('end_turn'), 0],
    ])('T17: synthetic %s', async (_name, rest, calls) => {
        respondWith(reply(messageStart() + rest), reply(textReply('done')))

        const outcome = await run()

        expect(outcome.error).toBeNull()
        expect(callToolMock).toHaveBeenCalledTimes(calls)
        expect(fetchNativeMock).toHaveBeenCalledTimes(calls + 1)
    })

    test('T18: a call with cut JSON is answered as an error and the good one runs', async () => {
        respondWith(
            reply(messageStart() + toolBlock(0, 'toolu_1') + toolBlock(1, 'toolu_2', ['{"q":']) + messageEnd('tool_use')),
            reply(textReply('done')),
        )

        await run({ rememberToolUsage: true })

        expect(callToolMock).toHaveBeenCalledTimes(1)
        expect(encodeMock).toHaveBeenCalledTimes(1)
        expect(sentBody(1).messages.at(-2)!.content).toEqual([
            { type: 'tool_use', id: 'toolu_1', name: 'lookup', input: { q: 1 } },
            { type: 'tool_use', id: 'toolu_2', name: 'lookup', input: {} },
        ])
        expect((sentBody(1).messages.at(-1)!.content as unknown[])[1]).toEqual({
            type: 'tool_result', tool_use_id: 'toolu_2', is_error: true,
            content: [{ type: 'text', text: JSON.stringify({ INVALID_JSON: '{"q":' }) }],
        })
    })
})

// ---- Stop ----

describe('Stop', () => {
    test('T20: guard: a cancel without an abort runs no tool even when the source then delivers a tool turn', async () => {
        const unhandled: unknown[] = []
        const onUnhandled = (reason: unknown) => { unhandled.push(reason) }
        process.on('unhandledRejection', onUnhandled)
        let pending: ((value: ReadableStreamReadResult<Uint8Array>) => void) | null = null
        let reads = 0
        const source = {
            getReader: () => ({
                read: (): Promise<ReadableStreamReadResult<Uint8Array>> => {
                    reads++
                    if (reads === 1) { return Promise.resolve({ done: false, value: encoder.encode(messageStart()) }) }
                    if (reads === 2) { return new Promise((resolve) => { pending = resolve }) }
                    return Promise.resolve({ done: true, value: undefined })
                },
                cancel: async () => {
                    pending?.({ done: false, value: encoder.encode(toolBlock(0, 'toolu_1') + messageEnd('tool_use')) })
                },
            }),
        }
        fetchNativeMock.mockImplementation(async () => ({ status: 200, headers: new Headers(), body: source }) as unknown as Response)
        const stream = await streamOf()
        const reader = stream.getReader()

        await reader.read()
        expect(await settlesSoon(reader.cancel())).toBe(true)
        await new Promise((resolve) => setTimeout(resolve, 20))
        process.off('unhandledRejection', onUnhandled)

        expect(callToolMock).not.toHaveBeenCalled()
        expect(fetchNativeMock).toHaveBeenCalledTimes(1)
        expect(unhandled).toEqual([])
    })

    test.each([['with', true], ['without', false]])('T28: a finished call is in the reply after a Stop, a running one is not (%s a reader cancel)', async (_name, cancel) => {
        const abort = new AbortController()
        callToolMock
            .mockImplementationOnce(async () => [{ type: 'text', text: 'one' }])
            .mockImplementationOnce(() => heldCall(abort.signal))
        respondWith(reply(messageStart() + toolBlock(0, 'toolu_1') + toolBlock(1, 'toolu_2') + messageEnd('tool_use')))
        const reader = (await streamOf({ rememberToolUsage: true, abortSignal: abort.signal })).getReader()
        const texts: string[] = []
        const pump = (async () => {
            for (;;) {
                const { done, value } = await reader.read()
                if (done) { return }
                texts.push(value['0'])
            }
        })()

        await vi.waitFor(() => expect(callToolMock).toHaveBeenCalledTimes(2))
        const mark = `<tool_call>toolu_1\uf100lookup</tool_call>\n\n`
        expect(texts.at(-1)).toBe(mark)
        abort.abort()
        if (cancel) {
            expect(await settlesSoon(reader.cancel())).toBe(true)
        }
        expect(await settlesSoon(pump)).toBe(true)

        expect(texts.at(-1)).toBe(mark)
        expect(fetchNativeMock).toHaveBeenCalledTimes(1)
        expect(encodeMock).toHaveBeenCalledTimes(1)
    })

    test('T29: with "remember tool usage" off the tools run and no mark is written', async () => {
        respondWith(reply(toolReply('A', 'toolu_1')), reply(textReply('done')))

        const outcome = await run({ rememberToolUsage: false })

        expect(callToolMock).toHaveBeenCalledTimes(1)
        expect(outcome.texts.join('')).not.toContain('<tool_call>')
        expect(encodeMock).not.toHaveBeenCalled()
    })

    test('T31: cancel() ends a wait for an overload retry and nothing is sent afterwards', async () => {
        Object.assign(h.db, { antiServerOverloads: true, requestRetrys: 1 })
        let wake = () => {}
        h.sleepGate = () => new Promise<void>((resolve) => { wake = resolve })
        respondWith(reply(messageStart() + textBlock(0, 'a') + OVERLOAD), reply(textReply('late')))
        const reader = (await streamOf()).getReader()
        for (;;) {
            const { value } = await reader.read()
            if (value?.['0'] === 'Overload detected, retrying...') { break }
        }

        expect(await settlesSoon(reader.cancel())).toBe(true)
        wake()
        await new Promise((resolve) => setTimeout(resolve, 20))

        expect(fetchNativeMock).toHaveBeenCalledTimes(1)
    })
})

// ---- failures ----

describe('a failed reply', () => {
    test('T30: an error inside a thought closes the thought, then fails', async () => {
        respondWith(reply(messageStart() + blockStart(0, { type: 'thinking', thinking: '', signature: '' }) + delta(0, { type: 'thinking_delta', thinking: 't' }) + errorEvent('api_error', 'Bad thing')))

        const outcome = await run()

        expect(last(outcome)).toBe('<Thoughts>\nt</Thoughts>\n\n')
        expect(outcome.error?.message).toBe('api_error: Bad thing')
    })

    test('T30: an error before any text fails with no chunk', async () => {
        respondWith(reply(messageStart() + errorEvent('api_error', 'Bad thing')))

        const outcome = await run()

        expect(outcome.chunks).toEqual([])
        expect(outcome.error?.message).toBe('api_error: Bad thing')
    })

    test.each([
        ['the refetch is refused', reply('', 529), 'FAILBODY'],
        ['the refetch opens and then errors', reply(messageStart() + errorEvent('api_error', 'Bad thing')), 'api_error: Bad thing'],
    ])('T53: an overload before any text, then %s: the notice never stays', async (_name, second, message) => {
        Object.assign(h.db, { antiServerOverloads: true, requestRetrys: 1 })
        respondWith(reply(messageStart() + OVERLOAD), second)

        const outcome = await run()

        expect(outcome.texts).toEqual(['Overload detected, retrying...', ''])
        expect(outcome.error?.message).toBe(message)
    })

    test('an overload inside a thought, then a refused refetch: the kept text closes the thought', async () => {
        Object.assign(h.db, { antiServerOverloads: true, requestRetrys: 1 })
        const parts = [
            messageStart() + blockStart(0, { type: 'thinking', thinking: '', signature: '' }) + delta(0, { type: 'thinking_delta', thinking: 'hmm' }),
            OVERLOAD,
        ]
        const overloaded = () => new Response(new ReadableStream<Uint8Array>({
            pull(controller) {
                const part = parts.shift()
                if (part === undefined) { controller.close() }
                else { controller.enqueue(encoder.encode(part)) }
            },
        }), { status: 200 })
        respondWith(overloaded, reply('', 529))

        const outcome = await run()

        expect(outcome.texts).toEqual(['<Thoughts>\nhmm', 'Overload detected, retrying...', '<Thoughts>\nhmm</Thoughts>\n\n'])
        expect(outcome.error?.message).toBe('FAILBODY')
    })
})

// ---- a stored reply that leaves no text once its calls are taken out ----

describe('a stored reply of remembered calls only', () => {
    const mark = (id: string) => `<tool_call>${id}\uf100lookup</tool_call>\n\n`
    const toolUse = (id: string) => ({ role: 'assistant', content: [{ type: 'tool_use', id, name: 'lookup', input: { q: 2 } }] })
    const toolResult = (id: string, cache?: object) => ({ role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text: 'old' }], ...cache }] })
    const textTurn = (role: string, text: string, proxy: boolean) => ({ role, content: proxy ? text : [{ type: 'text', text }] })

    const decodes = () => vi.mocked(decodeToolCall).mockImplementation(async (value: string) => ({
        call: { id: value.split('\uf100')[0], name: 'lookup', arg: { q: 2 } }, response: [{ type: 'text', text: 'old' }],
    }))

    /** Sends `hello`, the stored reply, `go on` and returns the messages of the request. */
    async function sent(stored: string, extra: Record<string, unknown> = {}, cachePoint = false) {
        respondWith(reply(textReply('done')))
        await run({
            tools: [],
            formated: [
                { role: 'user', content: 'hello' },
                { role: 'assistant', content: stored, cachePoint },
                { role: 'user', content: 'go on' },
            ],
            ...extra,
        })
        return sentBody(0).messages
    }

    const PROXY = { aiModel: 'reverse_proxy', customURL: 'https://api.example.invalid/v1/messages', key: 'plain-key' }

    test.each([
        ['one call, direct', ['toolu_1'], false],
        ['two calls, direct', ['toolu_1', 'toolu_2'], false],
        ['one call, reverse proxy', ['toolu_1'], true],
        ['two calls, reverse proxy', ['toolu_1', 'toolu_2'], true],
    ])('%s: no empty text block and no empty content is sent', async (_name, ids, proxy) => {
        decodes()

        const messages = await sent(ids.map(mark).join(''), proxy ? PROXY : {})

        expect(messages).toEqual([
            textTurn('user', 'hello', proxy),
            ...ids.flatMap((id) => [toolUse(id), toolResult(id)]),
            textTurn('user', 'go on', proxy),
        ])
    })

    test('the cache point of a dropped block moves to the result of its last call', async () => {
        decodes()

        const messages = await sent(mark('toolu_1') + mark('toolu_2'), {}, true)

        expect(messages[2]).toEqual(toolResult('toolu_1'))
        expect(messages[4]).toEqual(toolResult('toolu_2', { cache_control: { type: 'ephemeral' } }))
    })

    test('a mark that cannot be read leaves no empty message, and its cache point stays on the block before', async () => {
        vi.mocked(decodeToolCall).mockResolvedValue(undefined as never)

        const messages = await sent(mark('toolu_1'), {}, true)

        expect(messages).toEqual([
            { role: 'user', content: [{ type: 'text', text: 'hello', cache_control: { type: 'ephemeral' } }] },
            textTurn('user', 'go on', false),
        ])
    })

    test('guard: text beside a mark and a block without a mark go out unchanged', async () => {
        decodes()

        const beside = await sent('Before\n\n' + mark('toolu_1') + 'After')
        fetchNativeMock.mockReset()
        const blank = await sent('  ')

        expect(beside.at(-2)).toEqual(textTurn('assistant', 'Before\n\n\n\nAfter', false))
        expect(blank[1]).toEqual(textTurn('assistant', '  ', false))
    })
})

// ---- remembered calls through a reverse proxy, and the unstreamed path ----

describe('what is sent for a chat with a remembered call, and without streaming', () => {
    test('T25: a reverse proxy gets the stored call as block arrays and no null message', async () => {
        vi.mocked(decodeToolCall).mockResolvedValue({ call: { id: 'toolu_9', name: 'lookup', arg: { q: 2 } }, response: [{ type: 'text', text: 'old' }] })
        respondWith(reply(textReply('done')))

        await run({
            aiModel: 'reverse_proxy',
            customURL: 'https://api.example.invalid/v1/messages',
            key: 'plain-key',
            tools: [],
            formated: [
                { role: 'user', content: 'one' },
                { role: 'assistant', content: 'Sure.' },
                { role: 'user', content: 'two' },
                { role: 'assistant', content: '<tool_call>toolu_9\uf100lookup</tool_call>' },
                { role: 'user', content: 'three' },
            ],
        })

        const messages = sentBody(0).messages
        expect(messages).not.toContain(null)
        expect(messages.map((message) => typeof message.content)).toContain('string')
        expect(messages).toContainEqual({ role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_9', name: 'lookup', input: { q: 2 } }] })
        expect(messages).toContainEqual({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_9', content: [{ type: 'text', text: 'old' }] }] })
    })

    test('T26: guard: the unstreamed loop sends the same follow-up body and additional output', async () => {
        const turn = [
            { type: 'thinking', thinking: 'why', signature: 'S+/=' },
            { type: 'text', text: 'A' },
            { type: 'tool_use', id: 'toolu_1', name: 'lookup', input: { q: 1 } },
        ]
        const sent: SentBody[] = []
        globalFetchMock.mockImplementation(async (_url: unknown, options: unknown) => {
            sent.push(structuredClone((options as { body: SentBody }).body))
            return (sent.length === 1
                ? { ok: true, status: 200, data: { content: turn, stop_reason: 'tool_use' } }
                : { ok: true, status: 200, data: { content: [{ type: 'text', text: 'done' }], stop_reason: 'end_turn' } }) as never
        })
        const arg: Record<string, unknown> = { useStreaming: false, rememberToolUsage: true }

        const result = await ask(arg)

        const mark = `<tool_call>toolu_1\uf100lookup</tool_call>\n\n`
        expect(result).toEqual({ type: 'success', result: mark + 'done', finishReason: 'end_turn' })
        expect(sent[1].stream).toBe(false)
        expect(sent[1].messages.slice(1)).toEqual([
            { role: 'assistant', content: turn },
            { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: [{ type: 'text', text: 'tool-out' }] }] },
        ])
    })
})

// ---- a reply the caller shows while it streams (`liveRunStream`) ----

/** One part per read, so that each event is a report of its own. */
const inParts = (...parts: string[]): Make => () => {
    let at = 0
    return new Response(new ReadableStream<Uint8Array>({
        pull(controller) {
            if (at >= parts.length) { controller.close(); return }
            controller.enqueue(encoder.encode(parts[at++]))
        },
    }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
}

/** Reads in the background, so that the test can look at what has left while the loop waits. */
function watch(stream: ReadableStream<Record<string, string>>) {
    const reader = stream.getReader()
    const chunks: Record<string, string>[] = []
    const done = (async () => {
        for (;;) {
            const next = await reader.read()
            if (next.done) { return }
            chunks.push(next.value)
        }
    })()
    return { chunks, done }
}

const NOTICE = 'Overload detected, retrying...'
const marked = (text: string) => ({ '0': text, [TOOL_ROUND_KEY]: '1' })

/** Each text holds the one before it. */
function expectGrowing(texts: string[]) {
    for (let i = 1; i < texts.length; i++) {
        expect(texts[i].startsWith(texts[i - 1]), JSON.stringify(texts)).toBe(true)
    }
}

/** Round 1 says `A` and calls a tool; round 2 sends its opening, a ping and `B`, one event at a time. */
const twoRounds = () => respondWith(
    reply(toolReply('A', 'toolu_1')),
    inParts(messageStart(), ping(), blockStart(0, { type: 'text', text: '' }), delta(0, { type: 'text_delta', text: 'B' }), blockStop(0) + messageEnd()),
)

describe('a reply shown while it streams', () => {
    test('A-T5 (RR) a marked chunk leaves before the tool ends, textless reads stay marked, the next text does not', async () => {
        let release: (value: { type: 'text', text: string }[]) => void = () => {}
        callToolMock.mockImplementationOnce(() => new Promise((resolve) => { release = resolve }))
        twoRounds()
        const seen = watch(await streamOf({ liveRunStream: true }))

        await vi.waitFor(() => expect(callToolMock).toHaveBeenCalledTimes(1))
        await vi.waitFor(() => expect(seen.chunks.at(-1)).toEqual(marked('A')))
        expect(seen.chunks.filter((chunk) => TOOL_ROUND_KEY in chunk)).toHaveLength(1)
        const before = seen.chunks.length

        release([{ type: 'text', text: 'tool-out' }])
        await seen.done

        const later = seen.chunks.slice(before)
        const textAt = later.findIndex((chunk) => chunk['0'] !== 'A\n\n')
        expect(textAt).toBeGreaterThan(0)
        expect(later.slice(0, textAt)).toEqual(later.slice(0, textAt).map(() => marked('A\n\n')))
        expect(later.slice(textAt).every((chunk) => !(TOOL_ROUND_KEY in chunk))).toBe(true)
        expect(later.at(-1)!['0']).toBe('A\n\nB')
        expect(callToolMock).toHaveBeenCalledTimes(1)
    })

    test('A-T6 guard: the same reply without the option has the same chunks as before, none marked', async () => {
        twoRounds()

        const outcome = await run()

        expect(outcome.chunks).toEqual([
            { '0': 'A', '__finish_reason': 'tool_use' },
            { '0': 'A\n\n' },
            { '0': 'A\n\n' },
            { '0': 'A\n\n' },
            { '0': 'A\n\nB' },
            { '0': 'A\n\nB', '__finish_reason': 'end_turn' },
        ])
    })

    test('A-T7 (RR) an overload before any text of round 2 shows no notice, and each chunk holds the one before', async () => {
        Object.assign(h.db, { antiServerOverloads: true, requestRetrys: 1 })
        respondWith(reply(toolReply('A', 'toolu_1')), reply(messageStart() + OVERLOAD), reply(textReply('done')))

        const outcome = await run({ liveRunStream: true })

        expect(outcome.error).toBeNull()
        expect(outcome.texts.some((text) => text.includes(NOTICE))).toBe(false)
        expectGrowing(outcome.texts)
        expect(last(outcome)).toBe('A\n\ndone')
        expect(callToolMock).toHaveBeenCalledTimes(1)
    })

    test('A-T8 (RR) an overload after text takes the unfinished part away before the wait, marked', async () => {
        Object.assign(h.db, { antiServerOverloads: true, requestRetrys: 1 })
        let wake = () => {}
        let waiting = false
        h.sleepGate = () => new Promise<void>((resolve) => { waiting = true; wake = resolve })
        respondWith(reply(toolReply('A', 'toolu_1')), inParts(messageStart() + textBlock(0, 'lost'), OVERLOAD), reply(textReply('done')))
        const seen = watch(await streamOf({ liveRunStream: true }))

        await vi.waitFor(() => expect(waiting).toBe(true))
        await vi.waitFor(() => expect(seen.chunks.at(-1)).toEqual(marked('A\n\n')))
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(seen.chunks.at(-1)).toEqual(marked('A\n\n'))
        expect(seen.chunks.some((chunk) => chunk['0'] === 'A\n\nlost')).toBe(true)
        expect(fetchNativeMock).toHaveBeenCalledTimes(2)

        wake()
        await seen.done

        expect(seen.chunks.some((chunk) => chunk['0'].includes(NOTICE))).toBe(false)
        expect(seen.chunks.at(-1)!['0']).toBe('A\n\ndone')
        expect(callToolMock).toHaveBeenCalledTimes(1)
    })

    test('A-T9 (RR) without tools, the unfinished part goes at once and the reply is written again', async () => {
        Object.assign(h.db, { antiServerOverloads: true, requestRetrys: 1 })
        let wake = () => {}
        let waiting = false
        h.sleepGate = () => new Promise<void>((resolve) => { waiting = true; wake = resolve })
        respondWith(inParts(messageStart() + textBlock(0, 'lost'), OVERLOAD), reply(textReply('done')))
        const seen = watch(await streamOf({ liveRunStream: true, tools: [] }))

        await vi.waitFor(() => expect(waiting).toBe(true))
        await vi.waitFor(() => expect(seen.chunks.at(-1)?.['0']).toBe(''))
        wake()
        await seen.done

        expect(seen.chunks.some((chunk) => chunk['0'].includes(NOTICE))).toBe(false)
        expect(seen.chunks.at(-1)!['0']).toBe('done')
    })

    test('A-T9 (RR) a refused retry fails with the text that was shown', async () => {
        Object.assign(h.db, { antiServerOverloads: true, requestRetrys: 1 })
        respondWith(inParts(messageStart() + textBlock(0, 'lost'), OVERLOAD), reply('', 529))

        const outcome = await run({ liveRunStream: true, tools: [] })

        expect(outcome.texts.some((text) => text.includes(NOTICE))).toBe(false)
        expect(outcome.error?.message).toBe('FAILBODY')
        expect(last(outcome)).toBe('lost')
    })
})
