import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
    /** Bumped after each test, so a poll loop that outlives its test stops at its next wait. */
    generation: 0,
    /** Runs at each mocked wait; it may move the mocked clock. */
    onSleep: undefined as ((ms: number) => void) | undefined,
}))

vi.mock('../../globalApi.svelte', () => ({
    fetchNative: vi.fn(), globalFetch: vi.fn(),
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
// A wait costs one macrotask, so a pending batch can be polled without starving the test's timers.
vi.mock('../../util', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../util')>()),
    sleep: async (ms: number) => {
        const generation = h.generation
        h.onSleep?.(ms)
        await new Promise((resolve) => setTimeout(resolve, 0))
        if (generation !== h.generation) {
            await new Promise(() => {})
        }
    },
}))

import { language } from 'src/lang'
import { fetchNative } from '../../globalApi.svelte'
import { callTool, encodeToolCall } from '../mcp/mcp'
import { LLMFlags, LLMFormat, LLMProvider, LLMTokenizer } from '../../model/types'
import type { TokenUsage, UsageMeterState } from '../../usage/usageTypes'
import { requestClaude } from './anthropic'
import { TOOL_ROUND_KEY } from './finishReason'

/**
 * Claude's tool loop for a batched reply: each round is its own batch. The batch answers are JSONL lines with `custom_id`
 * and `result`, shaped like the existing batch fixture of `usageNonStream.test.ts` and the code that reads them. The real
 * `requestClaude` runs. Mocked: the transport, the tool path, `sleep`, the database, store and plugin modules, so nothing
 * here says anything about a live provider or a native backend.
 */

const fetchNativeMock = vi.mocked(fetchNative)
const callToolMock = vi.mocked(callTool)
const encodeMock = vi.mocked(encodeToolCall)

beforeEach(() => {
    for (const key of Object.keys(h.db)) { delete h.db[key] }
    Object.assign(h.db, {
        claudeAPIKey: 'plain-key', gptVisionQuality: 'low', additionalParams: [], customModels: [], modelTools: [],
        OaiCompAPIKeys: {}, requestRetrys: 0, temperature: 70, top_p: 0.9, claudeBatching: true,
    })
    h.onSleep = undefined
    fetchNativeMock.mockReset()
    callToolMock.mockReset()
    callToolMock.mockResolvedValue([{ type: 'text', text: 'tool-out' }])
    encodeMock.mockReset()
    encodeMock.mockImplementation(async (call) => `<tool_call>${call.call.id}\uf100${call.call.name}</tool_call>\n\n`)
})

afterEach(() => {
    h.generation++
    vi.restoreAllMocks()
})

// ---- the fake batch API ----

interface SentRequest { custom_id: string, params: { messages: { role: string, content: unknown }[], stream?: boolean } }

interface World {
    urls: string[]
    creations: SentRequest[]
    cancels: string[]
    statusPolls: string[]
    resultFetches: string[]
}

type Created = (id: string) => Response | Promise<Response>

interface Script {
    /** One answer per creation; the default answers with an id. */
    creations?: Created[]
    /** The `result` of each batch, by id (`b1`, `b2`, ...); a batch without one stays in progress. */
    results?: Record<string, unknown>
    status?: (id: string) => Response | Promise<Response>
    cancel?: () => Promise<Response>
}

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
const created: Created = (id) => json({ id })

function serve(script: Script): World {
    const world: World = { urls: [], creations: [], cancels: [], statusPolls: [], resultFetches: [] }
    fetchNativeMock.mockImplementation(async (url: unknown, init: unknown) => {
        const target = String(url)
        world.urls.push(target)
        if (target.endsWith('/batches')) {
            const body = JSON.parse((init as { body: string }).body) as { requests: SentRequest[] }
            world.creations.push(body.requests[0])
            const n = world.creations.length
            return await (script.creations?.[n - 1] ?? created)(`b${n}`)
        }
        if (target.endsWith('/cancel')) {
            world.cancels.push(target.split('/').at(-2)!)
            return script.cancel ? await script.cancel() : json({})
        }
        if (target.endsWith('/results')) {
            const id = target.split('/').at(-2)!
            world.resultFetches.push(id)
            return new Response(JSON.stringify({ custom_id: 'x', result: script.results?.[id] }) + '\n', { status: 200 })
        }
        const id = target.split('/').at(-1)!
        world.statusPolls.push(id)
        if (script.status) { return await script.status(id) }
        return json({ processing_status: script.results?.[id] === undefined ? 'in_progress' : 'ended' })
    })
    return world
}

const succeeded = (content: unknown[], stop_reason: string | null = 'end_turn') => ({ type: 'succeeded', message: { content, stop_reason, usage: { input_tokens: 10, output_tokens: 7 } } })
const textTurn = (text: string) => succeeded([{ type: 'text', text }])
const toolUse = (id: string) => ({ type: 'tool_use', id, name: 'lookup', input: { q: 1 } })
const toolTurn = (text: string, id: string) => succeeded([{ type: 'text', text }, toolUse(id)], 'tool_use')

const TOOLS = [{ name: 'lookup', description: 'd', inputSchema: { type: 'object', properties: { q: { type: 'number' } } }, mcpURL: 'https://u.test/mcp' }]

async function streamOf(extra: Record<string, unknown> = {}): Promise<ReadableStream<Record<string, string>>> {
    const response = await requestClaude({
        formated: [{ role: 'user', content: 'hello' }],
        aiModel: 'claude-3-5-sonnet-20241022',
        maxTokens: 100,
        mode: 'model',
        useStreaming: false,
        claudeBatched: true,
        bias: {},
        tools: TOOLS,
        modelInfo: {
            id: 'claude-3-5-sonnet-20241022', name: 'claude', internalID: 'claude-3-5-sonnet-20241022',
            provider: LLMProvider.Anthropic, format: LLMFormat.Anthropic, flags: [LLMFlags.hasStreaming],
            parameters: ['temperature'], tokenizer: LLMTokenizer.Claude,
        },
        ...extra,
    } as unknown as Parameters<typeof requestClaude>[0])
    expect(response.type).toBe('streaming')
    return response.result as ReadableStream<Record<string, string>>
}

interface Outcome { texts: string[], chunks: Record<string, string>[], error: Error | null }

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
const later = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))
const settlesSoon = (work: Promise<unknown>) => Promise.race([work.then(() => true), later(1000).then(() => false)])

/** Reads a stream in the background so that the test can act while the loop runs. */
function pumped(stream: ReadableStream<Record<string, string>>) {
    const reader = stream.getReader()
    const texts: string[] = []
    const done = (async () => {
        try {
            for (;;) {
                const next = await reader.read()
                if (next.done) { return }
                texts.push(next.value['0'])
            }
        }
        catch {
            // a failed stream ends the pump
        }
    })()
    return { reader, texts, done }
}

// ---- rounds ----

describe('each tool round of a batched reply is its own batch', () => {
    test('T40: thinking, text and a call run, and the second batch carries them', async () => {
        const turn = [{ type: 'thinking', thinking: 't', signature: 'Sig+/=' }, { type: 'text', text: 'Let me look.' }, toolUse('toolu_1')]
        const world = serve({ results: { b1: succeeded(turn, 'tool_use'), b2: textTurn('done') } })

        const outcome = await run({ rememberToolUsage: true })

        expect(outcome.error).toBeNull()
        expect(callToolMock).toHaveBeenCalledTimes(1)
        expect(world.creations).toHaveLength(2)
        expect(world.creations[0].custom_id).not.toBe(world.creations[1].custom_id)
        expect(world.creations[1].params).not.toHaveProperty('stream')
        expect(world.creations[1].params.messages.slice(-2)).toEqual([
            { role: 'assistant', content: turn },
            { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: [{ type: 'text', text: 'tool-out' }] }] },
        ])
        expect(last(outcome)).toBe(`<Thoughts>\nt</Thoughts>\n\nLet me look.\n\n<tool_call>toolu_1\uf100lookup</tool_call>\n\ndone`)
    })

    test('T41: a refused second creation is repeated without the tool, and the first results are read once', async () => {
        h.db.requestRetrys = 1
        const world = serve({ creations: [created, () => json({ error: 'busy' }, 500), created], results: { b1: toolTurn('A', 'toolu_1'), b3: textTurn('done') } })

        const outcome = await run()

        expect(outcome.error).toBeNull()
        expect(callToolMock).toHaveBeenCalledTimes(1)
        expect(world.resultFetches.filter((id) => id === 'b1')).toHaveLength(1)
        expect(last(outcome)).toBe('A\n\ndone')
    })

    test('T41: a tool that throws fails the reply and the results are read once', async () => {
        // Once: a call that was answered again would succeed and be seen.
        callToolMock.mockRejectedValueOnce(new Error('tool broke'))
        const world = serve({ results: { b1: toolTurn('A', 'toolu_1'), b2: textTurn('done') } })

        const outcome = await run()
        await later()

        expect(outcome.error?.message).toBe('tool broke')
        expect(last(outcome)).toBe('A\n\n')
        expect(world.resultFetches).toEqual(['b1'])
        expect(callToolMock).toHaveBeenCalledTimes(1)
    })

    test.each([
        ['always 500', () => json({ error: 'busy' }, 500), 3, 'busy'],
        ['a 504', () => json({ error: 'gateway' }, 504), 1, 'gateway'],
        ['a 408', () => json({ error: 'timeout' }, 408), 1, 'timeout'],
        ['a 524', () => json({ error: 'edge' }, 524), 1, 'edge'],
        ['a throw', () => Promise.reject(new Error('offline')), 1, 'offline'],
        ['a 200 without an id', () => json({}), 1, language.errors.claudeBatchNoResultsUrl],
    ])('T42: a later creation that fails with %s keeps the text and repeats only when safe', async (_name, answer, attempts, message) => {
        h.db.requestRetrys = 2
        const world = serve({ creations: [created, answer, answer, answer], results: { b1: toolTurn('A', 'toolu_1') } })

        const outcome = await run()

        expect(outcome.error?.message).toContain(message)
        expect(last(outcome)).toBe('A\n\n')
        expect(world.creations).toHaveLength(1 + attempts)
        expect(callToolMock).toHaveBeenCalledTimes(1)
    })

    test.each([
        ['errored', { type: 'errored', error: { error: { type: 'api_error', message: 'Bad thing' } } }, 'api_error: Bad thing'],
        ['expired', { type: 'expired' }, language.errors.claudeBatchExpired],
        ['canceled', { type: 'canceled' }, language.errors.incompleteResponse],
    ])('T43: a second batch that ends %s fails the reply and keeps the text', async (_name, result, message) => {
        serve({ results: { b1: toolTurn('A', 'toolu_1'), b2: result } })

        const outcome = await run()

        expect(outcome.error?.message).toBe(message)
        expect(last(outcome)).toBe('A\n\n')
        expect(callToolMock).toHaveBeenCalledTimes(1)
    })

    test.each([
        ['errored', { type: 'errored', error: { error: { type: 'api_error', message: 'Bad thing' } } }, 'api_error: Bad thing', []],
        ['expired', { type: 'expired' }, language.errors.claudeBatchExpired, []],
        ['canceled', { type: 'canceled' }, null, []],
        ['cut at the token limit with a call', succeeded([{ type: 'text', text: 'A' }, toolUse('toolu_1')], 'max_tokens'), null, ['A']],
    ])('T44: guard: a first batch that ends %s', async (_name, result, message, texts) => {
        const world = serve({ results: { b1: result } })

        const outcome = await run()

        expect(outcome.error?.message ?? null).toBe(message)
        expect(outcome.texts).toEqual(texts)
        expect(world.creations).toHaveLength(1)
        expect(callToolMock).not.toHaveBeenCalled()
    })

    test('A-T10 (RR) a reply shown while it streams gets a marked chunk while the tool runs', async () => {
        let release: (value: { type: 'text', text: string }[]) => void = () => {}
        callToolMock.mockImplementationOnce(() => new Promise((resolve) => { release = resolve }))
        serve({ results: { b1: toolTurn('A', 'toolu_1'), b2: textTurn('done') } })
        const reader = (await streamOf({ liveRunStream: true })).getReader()
        const chunks: Record<string, string>[] = []
        const done = (async () => {
            for (;;) {
                const next = await reader.read()
                if (next.done) { return }
                chunks.push(next.value)
            }
        })()

        await vi.waitFor(() => expect(callToolMock).toHaveBeenCalledTimes(1))
        await vi.waitFor(() => expect(chunks.at(-1)).toEqual({ '0': 'A', [TOOL_ROUND_KEY]: '1' }))

        release([{ type: 'text', text: 'tool-out' }])
        await done
        expect(chunks.at(-1)).toMatchObject({ '0': 'A\n\ndone' })
        expect(chunks.at(-1)).not.toHaveProperty(TOOL_ROUND_KEY)
    })

    test('T49: the first round is reported before its tool runs', async () => {
        const reports: TokenUsage[] = []
        const meter: UsageMeterState = { report: (usage) => { reports.push(usage) }, markFailed: vi.fn(), reported: () => null, failed: () => false }
        let atCall = -1
        callToolMock.mockImplementation(async () => { atCall = reports.length; return [{ type: 'text', text: 'tool-out' }] })
        serve({ results: { b1: toolTurn('A', 'toolu_1'), b2: textTurn('done') } })

        await run({ usageMeter: meter })

        expect(atCall).toBe(1)
        expect(reports).toHaveLength(2)
    })

    test('T50: the time limit is per batch', async () => {
        let now = 1_000_000
        vi.spyOn(Date, 'now').mockImplementation(() => now)
        h.onSleep = (ms) => { if (ms === 3000) { now += 13 * 60 * 60 * 1000 } }
        serve({ results: { b1: toolTurn('A', 'toolu_1'), b2: textTurn('done') } })

        const outcome = await run()

        expect(outcome.error).toBeNull()
        expect(last(outcome)).toBe('A\n\ndone')

        h.onSleep = (ms) => { if (ms === 3000) { now += 25 * 60 * 60 * 1000 } }
        serve({ results: { b1: textTurn('late') } })
        expect((await run()).error?.message).toBe(language.errors.claudeBatchTimeout)
    })

    test('T52: guard: a status request that throws once is polled again', async () => {
        let polls = 0
        serve({
            results: { b1: textTurn('done') },
            status: () => {
                if (++polls === 1) { throw new Error('network') }
                return json({ processing_status: 'ended' })
            },
        })

        const outcome = await run()

        expect(last(outcome)).toBe('done')
        expect(polls).toBe(2)
    })
})

// ---- Stop ----

describe('Stop on a batched reply', () => {
    test.each([['answers', undefined], ['never answers', () => new Promise<Response>(() => {})]])('T45: a Stop while the batch is pending sends one cancel and ends the polls (the cancel %s)', async (_name, cancel) => {
        const world = serve({ cancel })
        const abort = new AbortController()
        const pump = pumped(await streamOf({ abortSignal: abort.signal }))
        await vi.waitFor(() => expect(world.statusPolls.length).toBeGreaterThan(1))

        abort.abort()
        expect(await settlesSoon(pump.reader.cancel())).toBe(true)
        const polls = world.statusPolls.length
        await later()

        expect(world.cancels).toEqual(['b1'])
        expect(world.statusPolls.length).toBe(polls)
    })

    test('T46: a Stop while a tool runs records the step before cancel() settles and creates nothing', async () => {
        const world = serve({ results: { b1: toolTurn('A', 'toolu_1') } })
        const abort = new AbortController()
        const order: string[] = []
        callToolMock.mockImplementation(() => new Promise((resolve) => {
            abort.signal.addEventListener('abort', () => setTimeout(() => {
                order.push('step')
                resolve([{ type: 'text', text: 'stopped' }])
            }, 10), { once: true })
        }))
        const pump = pumped(await streamOf({ abortSignal: abort.signal }))
        await vi.waitFor(() => expect(callToolMock).toHaveBeenCalledTimes(1))

        abort.abort()
        await pump.reader.cancel()
        order.push('settled')
        await later()

        expect(order).toEqual(['step', 'settled'])
        expect(world.creations).toHaveLength(1)
        expect(world.cancels).toEqual([])
    })

    test('T46: a Stop while the second batch is pending cancels that batch only', async () => {
        const world = serve({ results: { b1: toolTurn('A', 'toolu_1') } })
        const abort = new AbortController()
        const pump = pumped(await streamOf({ abortSignal: abort.signal }))
        await vi.waitFor(() => expect(world.statusPolls).toContain('b2'))

        abort.abort()
        await pump.reader.cancel()
        await later()

        expect(world.cancels).toEqual(['b2'])
    })

    test('T47: a Stop while the second creation is open cancels the batch it still returns', async () => {
        let answer: () => void = () => {}
        const world = serve({
            creations: [created, (id) => new Promise<Response>((resolve) => { answer = () => resolve(json({ id })) })],
            results: { b1: toolTurn('A', 'toolu_1') },
        })
        const abort = new AbortController()
        const pump = pumped(await streamOf({ abortSignal: abort.signal }))
        await vi.waitFor(() => expect(world.creations).toHaveLength(2))

        abort.abort()
        const cancelled = pump.reader.cancel()
        answer()
        expect(await settlesSoon(cancelled)).toBe(true)
        await later()

        expect(world.cancels).toEqual(['b2'])
        expect(world.statusPolls).not.toContain('b2')
    })

    test('a Stop while the first creation is open cancels the batch it still returns, and nothing is polled', async () => {
        let answer: () => void = () => {}
        const world = serve({
            creations: [(id) => new Promise<Response>((resolve) => { answer = () => resolve(json({ id })) })],
            results: { b1: textTurn('late') },
        })
        const abort = new AbortController()
        const pending = streamOf({ abortSignal: abort.signal })
        await vi.waitFor(() => expect(world.creations).toHaveLength(1))

        abort.abort()
        answer()
        const stream = await pending
        await later()

        expect(world.cancels).toEqual(['b1'])
        await stream.getReader().cancel()
        await later()
        expect(world.cancels).toEqual(['b1'])
        expect(world.statusPolls).toEqual([])
    })

    test('T48: guard: an abort that does not cancel the reader still delivers a finished text and runs no tool', async () => {
        const abort = new AbortController()
        serve({ results: { b1: toolTurn('A', 'toolu_1') }, status: () => { abort.abort(); return json({ processing_status: 'ended' }) } })

        const outcome = await run({ abortSignal: abort.signal })

        expect(outcome.error).toBeNull()
        expect(outcome.texts).toEqual(['A'])
        expect(callToolMock).not.toHaveBeenCalled()
    })

    test('T51: a stream nobody reads polls nothing and runs no tool; a later abort sends one cancel', async () => {
        const world = serve({ results: { b1: toolTurn('A', 'toolu_1') } })
        const abort = new AbortController()
        await streamOf({ abortSignal: abort.signal })

        await later()
        expect(world.urls).toHaveLength(1)
        expect(callToolMock).not.toHaveBeenCalled()

        abort.abort()
        await later()
        expect(world.cancels).toEqual(['b1'])
        expect(world.statusPolls).toEqual([])
    })
})
