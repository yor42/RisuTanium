import { beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
    sleepCalls: [] as number[],
    onSleep: null as ((ms: number) => void) | null,
}))

vi.mock('../../globalApi.svelte', () => ({
    fetchNative: vi.fn(), globalFetch: vi.fn(),
    addFetchLog: vi.fn(), textifyReadableStream: vi.fn(async () => ''),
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
    saveInlayedSignature: vi.fn(),
    setInlayAsset: vi.fn(),
    writeInlayImage: vi.fn(),
    supportsInlayImage: vi.fn(() => false),
}))
vi.mock('../mcp/mcp', () => ({ callTool: vi.fn(), decodeToolCall: vi.fn(), encodeToolCall: vi.fn() }))
vi.mock('../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../plugins/plugins.svelte', () => ({
    customProviderStore: writable([]),
    pluginV2: { providerOptions: new Map(), providers: new Map() },
}))
vi.mock('../../plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: [] }))
vi.mock('../../model/modelData/modelDataStore', () => ({
    startModelData: vi.fn(),
    refreshModelDataNow: vi.fn(),
    loadProviderLists: vi.fn(),
    saveProviderLists: vi.fn(async () => {}),
}))
// Only `sleep` is replaced: the retry wait must not cost real time, and the test observes how long it was asked to wait.
vi.mock('../../util', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../util')>()),
    sleep: async (ms: number) => {
        h.sleepCalls.push(ms)
        h.onSleep?.(ms)
    },
}))

import { fetchNative, globalFetch, textifyReadableStream } from '../../globalApi.svelte'
import { LLMFormat, LLMProvider, LLMTokenizer } from '../../model/types'
import { requestClaude } from './anthropic'

/**
 * Bedrock `invoke-with-response-stream` answers with binary AWS event-stream frames; each `chunk` frame carries one
 * Anthropic event as base64. The fixtures below are built like the producer's frames (valid CRCs, the three headers the
 * service sends); the transport, `sleep` and the database are mocked, so a pass says nothing about native behaviour.
 */
const fetchNativeMock = vi.mocked(fetchNative)
const globalFetchMock = vi.mocked(globalFetch)
const textifyMock = vi.mocked(textifyReadableStream)
const encoder = new TextEncoder()

beforeEach(() => {
    for (const key of Object.keys(h.db)) { delete h.db[key] }
    Object.assign(h.db, { additionalParams: [], customModels: [], modelTools: [], OaiCompAPIKeys: {}, requestRetrys: 0, temperature: 70, top_p: 0.9 })
    fetchNativeMock.mockReset()
    globalFetchMock.mockReset()
    textifyMock.mockReset()
    textifyMock.mockImplementation(async () => 'FAILBODY')
})

function crc32(bytes: Uint8Array): number {
    let crc = 0xFFFFFFFF
    for (const byte of bytes) {
        crc ^= byte
        for (let k = 0; k < 8; k++) { crc = (crc & 1) ? (0xEDB88320 ^ (crc >>> 1)) : (crc >>> 1) }
    }
    return (crc ^ 0xFFFFFFFF) >>> 0
}

function stringHeader(name: string, value: string): number[] {
    const n = encoder.encode(name), v = encoder.encode(value)
    return [n.length, ...n, 7, (v.length >> 8) & 255, v.length & 255, ...v]
}

function frame(headers: Record<string, string>, payload: Uint8Array): Uint8Array {
    const headerBytes = Uint8Array.from(Object.entries(headers).flatMap(([k, v]) => stringHeader(k, v)))
    const total = 12 + headerBytes.length + payload.length + 4
    const out = new Uint8Array(total)
    const view = new DataView(out.buffer)
    view.setUint32(0, total)
    view.setUint32(4, headerBytes.length)
    view.setUint32(8, crc32(out.subarray(0, 8)))
    out.set(headerBytes, 12)
    out.set(payload, 12 + headerBytes.length)
    view.setUint32(total - 4, crc32(out.subarray(0, total - 4)))
    return out
}

function b64(text: string): string {
    return btoa(Array.from(encoder.encode(text), (b) => String.fromCharCode(b)).join(''))
}

/** One `chunk` frame of an Anthropic event, the way Bedrock wraps it. */
function chunk(event: unknown): Uint8Array {
    return frame(
        { ':event-type': 'chunk', ':content-type': 'application/json', ':message-type': 'event' },
        encoder.encode(JSON.stringify({ bytes: b64(JSON.stringify(event)) })),
    )
}
function exception(name: string, message: string): Uint8Array {
    return frame(
        { ':exception-type': name, ':content-type': 'application/json', ':message-type': 'exception' },
        encoder.encode(JSON.stringify({ message })),
    )
}
function join(frames: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(frames.reduce((n, f) => n + f.length, 0))
    let at = 0
    for (const f of frames) { out.set(f, at); at += f.length }
    return out
}

const textDelta = (text: string) => chunk({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } })
const thinkingDelta = (thinking: string) => chunk({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking } })
const start = () => chunk({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', content: [], usage: { input_tokens: 9, output_tokens: 1 } } })
const end = () => join([
    chunk({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } }),
    chunk({ type: 'message_stop', 'amazon-bedrock-invocationMetrics': { inputTokenCount: 9 } }),
])

function chunkedResponse(bytes: Uint8Array, size: number, status = 200): Response {
    let at = 0
    const body = new ReadableStream<Uint8Array>({
        pull(controller) {
            if (at < bytes.length) { controller.enqueue(bytes.slice(at, at + size)); at += size } else { controller.close() }
        },
    })
    return new Response(body, { status })
}

async function collect(stream: ReadableStream<unknown>): Promise<string[]> {
    const reader = stream.getReader()
    const values: string[] = []
    while (true) {
        const { done, value } = await reader.read()
        if (done) { return values }
        values.push((value as Record<string, string>)['0'])
    }
}

const MODEL_ID = 'anthropic.claude-3-5-sonnet-20241022-v2:0'
function ask(extra: Record<string, unknown> = {}) {
    return requestClaude({
        formated: [{ role: 'user', content: 'hello' }],
        aiModel: MODEL_ID,
        key: 'AKIDEXAMPLE:secretexample:us-east-1',
        maxTokens: 100,
        mode: 'model',
        useStreaming: true,
        bias: {},
        modelInfo: {
            id: MODEL_ID, name: 'bedrock', internalID: MODEL_ID, provider: LLMProvider.AWS, format: LLMFormat.AWSBedrockClaude,
            flags: [], parameters: ['temperature'], tokenizer: LLMTokenizer.Claude,
        },
        ...extra,
    } as unknown as Parameters<typeof requestClaude>[0])
}

async function finalText(bytes: Uint8Array, size: number): Promise<string> {
    fetchNativeMock.mockResolvedValueOnce(chunkedResponse(bytes, size))
    const response = await ask()
    expect(response.type).toBe('streaming')
    const values = await collect((response as { result: ReadableStream<unknown> }).result)
    return values[values.length - 1]
}

describe('Bedrock streaming request', () => {
    test('calls the response-stream endpoint, signed, accepting the event stream', async () => {
        fetchNativeMock.mockResolvedValueOnce(chunkedResponse(join([start(), textDelta('Hi'), end()]), 1000))
        await ask()
        expect(globalFetchMock).not.toHaveBeenCalled()
        const [url, init] = fetchNativeMock.mock.calls[0] as [string, { headers: Record<string, string>, body: string }]
        expect(url).toBe('https://bedrock-runtime.us-east-1.amazonaws.com/model/us.anthropic.claude-3-5-sonnet-20241022-v2:0/invoke-with-response-stream')
        const lower = Object.fromEntries(Object.entries(init.headers).map(([k, v]) => [k.toLowerCase(), v]))
        expect(lower.accept).toBe('application/vnd.amazon.eventstream')
        expect(lower.authorization).toMatch(/^AWS4-HMAC-SHA256 /)
        expect(lower.authorization).toContain('accept')
        expect(JSON.parse(init.body).stream).toBeUndefined()
        expect(JSON.parse(init.body).anthropic_version).toBe('bedrock-2023-05-31')
    })

    test('a non-streaming request still uses the invoke endpoint', async () => {
        globalFetchMock.mockResolvedValueOnce({ ok: true, status: 200, data: { content: [{ type: 'text', text: 'hi' }] } } as never)
        const response = await ask({ useStreaming: false })
        expect(response.type).toBe('success')
        expect(fetchNativeMock).not.toHaveBeenCalled()
        expect(String(globalFetchMock.mock.calls[0][0])).toMatch(/\/invoke$/)
    })

    test.each([1, 3, 7, 64, 100000])('text arrives whole whatever the read size (%i bytes)', async (size) => {
        const bytes = join([start(), thinkingDelta('plan'), textDelta('Hel'), textDelta('lo 가😀'), end()])
        expect(await finalText(bytes, size)).toBe('<Thoughts>\nplan</Thoughts>\n\nHello 가😀')
    })

    test('an in-band exception fails the stream and keeps the text', async () => {
        const bytes = join([start(), textDelta('a'), exception('throttlingException', 'Too many requests')])
        fetchNativeMock.mockResolvedValueOnce(chunkedResponse(bytes, 50))
        const response = await ask()
        const reader = (response as { result: ReadableStream<Record<string, string>> }).result.getReader()
        let last: string | undefined
        let message: string | undefined
        try {
            for (;;) {
                const { done, value } = await reader.read()
                if (done) { break }
                last = value['0']
            }
        }
        catch (error) {
            message = (error as Error).message
        }
        expect(last).toBe('a')
        expect(message).toBe('throttlingException: Too many requests')
    })

    test('guard: a tool_use block makes no second request', async () => {
        const call = [
            chunk({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 't1', name: 'lookup', input: {} } }),
            chunk({ type: 'content_block_stop', index: 0 }),
            chunk({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 5 } }),
            chunk({ type: 'message_stop' }),
        ]
        fetchNativeMock.mockResolvedValueOnce(chunkedResponse(join([start(), ...call]), 1000))
        const response = await ask()
        // A second request has no answer here and fails the read; the count is the assertion.
        await collect((response as { result: ReadableStream<unknown> }).result).catch(() => {})
        expect(fetchNativeMock).toHaveBeenCalledTimes(1)
    })

    test('a corrupt frame errors the stream instead of yielding text', async () => {
        const bad = join([start(), textDelta('a')])
        bad[bad.length - 1] ^= 0xFF
        fetchNativeMock.mockResolvedValueOnce(chunkedResponse(bad, 1000))
        const response = await ask()
        await expect(collect((response as { result: ReadableStream<unknown> }).result)).rejects.toThrow(/checksum/)
    })

    test('a failed head returns the provider body as a failure', async () => {
        fetchNativeMock.mockResolvedValueOnce(chunkedResponse(encoder.encode('{"message":"denied"}'), 100, 403))
        const response = await ask()
        expect(response).toMatchObject({ type: 'fail', result: 'FAILBODY' })
    })

    test('usage of the stream is reported once', async () => {
        const reports: unknown[] = []
        fetchNativeMock.mockResolvedValueOnce(chunkedResponse(join([start(), textDelta('x'), end()]), 33))
        const response = await ask({ usageMeter: { report: (u: unknown) => reports.push(u), markFailed: vi.fn() } })
        await collect((response as { result: ReadableStream<unknown> }).result)
        expect(reports).toHaveLength(1)
        expect(reports[0]).toMatchObject({ input: 9, output: 5 })
    })

    test('an overload frame refetches and the retried stream starts from a clean decoder', async () => {
        Object.assign(h.db, { antiServerOverloads: true, requestRetrys: 1 })
        // The first attempt dies inside a frame: its tail must not prefix the retried stream.
        const cut = join([start(), exception('serviceUnavailableException', 'Overloaded')])
        const half = textDelta('lost').slice(0, 20)
        fetchNativeMock.mockResolvedValueOnce(chunkedResponse(join([cut, half]), 1000))
        fetchNativeMock.mockResolvedValueOnce(chunkedResponse(join([start(), textDelta('ok'), end()]), 1000))
        const response = await ask()
        const values = await collect((response as { result: ReadableStream<unknown> }).result)
        expect(fetchNativeMock).toHaveBeenCalledTimes(2)
        expect(values[values.length - 1]).toBe('ok')
    })

    test('the last chunk carries the stop reason of the message_delta frame', async () => {
        const cutOff = join([
            chunk({ type: 'message_delta', delta: { stop_reason: 'max_tokens' }, usage: { output_tokens: 5 } }),
            chunk({ type: 'message_stop' }),
        ])
        fetchNativeMock.mockResolvedValueOnce(chunkedResponse(join([start(), textDelta('Hi'), cutOff]), 33))
        const response = await ask()
        const reader = (response as { result: ReadableStream<Record<string, string>> }).result.getReader()
        let last: Record<string, string> | undefined
        while (true) {
            const { done, value } = await reader.read()
            if (done) { break }
            last = value
        }
        expect(last).toEqual({ '0': 'Hi', __finish_reason: 'max_tokens' })
    })

    test('a stop before the read ends the stream without error', async () => {
        const controller = new AbortController()
        fetchNativeMock.mockResolvedValueOnce(chunkedResponse(join([start(), textDelta('a'), end()]), 10))
        const response = await ask({ abortSignal: controller.signal })
        controller.abort()
        await expect(collect((response as { result: ReadableStream<unknown> }).result)).resolves.toBeDefined()
    })
})
