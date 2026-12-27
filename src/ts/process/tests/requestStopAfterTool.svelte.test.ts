/**
 * A Stop after a tool keeps the text written so far and the finished calls (`keptText`, or the last chunk of a stream). A
 * call that is still running at the Stop is never remembered, and a finished reply has the same text as before.
 *
 * Drives the real `requestChatData`, `requestChatDataMain` and the real provider request modules. Only the network
 * (`globalFetch`, `fetchNative`), the tool path (`callTool` is a spy), the tokenizer and the platform packages are
 * recording fakes, so nothing here says anything about a native backend or a live provider reply. A provider is one row
 * of `PROVIDERS`; the scenarios do not depend on it. Tests whose title starts with `guard:` pass with or without the rule.
 */
import { describe, test, expect, vi, beforeAll, beforeEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'
import '../../polyfill'
import { absorbLegacyForTest } from '../../connections/tests/legacyFixture'
import type { ToolLoopState } from '../request/toolLoop'

//#region module mocks

const h = vi.hoisted(() => ({
    requests: [] as string[],
    /** The answer to a request of either transport. */
    responder: null as null | ((index: number) => unknown),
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

vi.mock('../../stores.svelte', () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''), bodyIntercepterStore: [] as unknown[],
    }
})

vi.mock('../../alert', () => ({
    alertError: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(),
}))

vi.mock('../../globalApi.svelte', () => ({
    fetchNative: vi.fn(async (url: string) => {
        h.requests.push(url)
        return h.responder!(h.requests.length - 1)
    }),
    globalFetch: vi.fn(async (url: string) => {
        h.requests.push(url)
        return h.responder!(h.requests.length - 1)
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
}))

const m = vi.hoisted(() => ({ callTool: vi.fn(), encodeToolCall: vi.fn() }))

vi.mock('../mcp/mcp', () => ({ getTools: vi.fn(async () => []), callTool: m.callTool, decodeToolCall: vi.fn(), encodeToolCall: m.encodeToolCall }))

vi.mock('../transformers', () => ({ runTransformers: vi.fn(async () => ({ generated_text: '' })), runImageEmbedding: vi.fn() }))

vi.mock('../../util', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../util')>()),
    sleep: async () => {},
}))

vi.mock('../../storage/database.svelte', async () => {
    const stores = await import('../../stores.svelte')
    const state = stores.DBState as unknown as { db: Record<string, unknown> }
    return {
        appVer: '0.0.0', presetTemplate: {}, changeToPreset: vi.fn(), setCurrentChat: vi.fn(), setDatabase: vi.fn(),
        getDatabase: vi.fn(() => state.db), getCurrentCharacter: vi.fn(() => undefined), getCurrentChat: vi.fn(() => undefined),
    }
})

//#endregion

//#region fixtures

type Result = { type: string, result: unknown, keptText?: string, model?: string, endsTurn?: boolean }

let requestChatData: (arg: Record<string, unknown>, model: string, abortSignal?: AbortSignal | null) => Promise<Result>
let requestChatDataMain: (arg: Record<string, unknown>, model: string, abortSignal?: AbortSignal | null) => Promise<Result>
let risuEscape: (text: string) => string
let DBState: { db: Database }
let afterRequest: Set<(text: string) => unknown>
let alertError: ReturnType<typeof vi.fn>

beforeAll(async () => {
    const request = await import('../request/request')
    requestChatData = request.requestChatData as never
    requestChatDataMain = request.requestChatDataMain as never
    risuEscape = (await import('../../parser/parser.svelte')).risuEscape
    DBState = (await import('../../stores.svelte')).DBState as unknown as { db: Database }
    afterRequest = (await import('../../plugins/plugins.svelte')).pluginV2.replacerafterRequest as never
    alertError = (await import('../../alert')).alertError as never
}, 60_000)

const mark = (id: string) => `<tool_call>${id}\uf100lookup</tool_call>\n\n`
const BARE = { type: 'fail', result: 'Aborted' }

/** The two answers a tool gives when a Stop reaches it: the client's (nothing) and the approval gate's. */
const STOPPED_ANSWERS: Array<[string, Array<{ type: string, text: string }>]> = [
    ['an empty answer', []],
    ['the approval refusal', [{ type: 'text', text: 'Stopped before lookup ran.' }]],
]

interface Provider {
    name: string
    model: string
    fallback: string
    db: Record<string, unknown>
    /** A whole reply that writes `text` and calls `lookup` once per id; `thought` is a thought part before it. */
    toolAnswer: (text: string, ids: string[], thought?: string) => unknown
    textAnswer: (text: string, thought?: string) => unknown
    refused: () => unknown
    /** What the transport does when the Stop reaches a request in flight. */
    stopped: () => unknown
    /** The kept text after two rounds: `A` with call c1, then `B` with call c2. */
    twoRounds: string
    /** The same with "Simplified tool usage" on. */
    twoRoundsSimplified: string
    stream?: {
        toolAnswer: (text: string, ids: string[], thought?: string) => unknown
        textAnswer: (text: string, thought?: string) => unknown
        refused: () => unknown
    }
}

const claudeMessage = (content: unknown[], stopReason: string) => ({ ok: true, status: 200, data: { id: 'msg_1', type: 'message', role: 'assistant', content, stop_reason: stopReason, usage: { input_tokens: 1, output_tokens: 1 } } })

const geminiParts = (text: string, ids: string[], thought?: string) => [
    ...(thought === undefined ? [] : [{ text: thought, thought: true }]),
    ...(text === '' ? [] : [{ text }]),
    ...ids.map((id) => ({ functionCall: { id, name: 'lookup', args: { q: 1 } } })),
]
const geminiAnswer = (parts: unknown[]) => new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1 } }), { status: 200 })
const geminiStream = (parts: unknown[]) => ({
    status: 200,
    body: new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ candidates: [{ content: { parts } }] })}\n\n`)); c.close() } }),
})

const ARGS = '{"q":1}'
const encoder = new TextEncoder()

const openaiMessage = (message: Record<string, unknown>) => ({ ok: true, status: 200, data: { choices: [{ message: { role: 'assistant', ...message } }] } })
const openaiToolCalls = (ids: string[]) => ids.map((id) => ({ id, type: 'function', function: { name: 'lookup', arguments: ARGS } }))
const sse = (body: string) => ({
    status: 200,
    headers: { get: () => 'text/event-stream' },
    body: new ReadableStream<Uint8Array>({ start(c) { c.enqueue(encoder.encode(body)); c.close() } }),
})
const refusedHead = () => ({ status: 500, headers: { get: () => 'application/json' }, body: null })
const openaiLine = (choice: Record<string, unknown>) => `data: ${JSON.stringify({ id: 'chatcmpl-1', object: 'chat.completion.chunk', created: 1731000000, model: 'gpt-4o', choices: [{ index: 0, finish_reason: null, ...choice }] })}\n\n`
const openaiStream = (text: string, ids: string[]) => sse([
    openaiLine({ delta: { role: 'assistant', content: '' } }),
    ...(text === '' ? [] : [openaiLine({ delta: { content: text } })]),
    ...openaiToolCalls(ids).flatMap((call, index) => [
        openaiLine({ delta: { tool_calls: [{ index, id: call.id, type: 'function', function: { name: 'lookup', arguments: '' } }] } }),
        openaiLine({ delta: { tool_calls: [{ index, function: { arguments: ARGS } }] } }),
    ]),
    openaiLine({ delta: {}, finish_reason: ids.length === 0 ? 'stop' : 'tool_calls' }),
    'data: [DONE]\n\n',
].join(''))

const responsesMessage = (text: string) => ({ id: 'msg_1', type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text }] })
const responsesCalls = (ids: string[]) => ids.map((id) => ({ id: `fc_${id}`, type: 'function_call', call_id: id, name: 'lookup', arguments: ARGS, status: 'completed' }))
const responsesOutput = (text: string, ids: string[]) => [...(text === '' ? [] : [responsesMessage(text)]), ...responsesCalls(ids)]
const responsesAnswer = (text: string, ids: string[]) => ({ ok: true, status: 200, data: { output: responsesOutput(text, ids) } })
const responsesEvent = (event: { type: string } & Record<string, unknown>) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
const responsesStream = (text: string, ids: string[]) => sse([
    ...(text === '' ? [] : [responsesEvent({ type: 'response.output_text.delta', delta: text })]),
    ...responsesCalls(ids).map((item) => responsesEvent({ type: 'response.output_item.done', item })),
    responsesEvent({ type: 'response.completed', response: { status: 'completed', output: responsesOutput(text, ids) } }),
].join(''))

const openaiRefused = () => ({ ok: false, status: 500, data: { error: { message: 'boom' } } })

const PROVIDERS: Provider[] = [
    {
        name: 'OpenAI',
        model: 'gpt4o',
        fallback: 'gpt4om',
        db: { openAIKey: 'k' },
        toolAnswer: (text, ids) => openaiMessage({ content: text || null, tool_calls: openaiToolCalls(ids) }),
        textAnswer: (text) => openaiMessage({ content: text }),
        refused: openaiRefused,
        stopped: () => ({ ok: false, status: 400, data: 'aborted' }),
        twoRounds: `A\n\n${mark('c1')}\n\nB\n\n${mark('c2')}`,
        twoRoundsSimplified: `${mark('c1')}\n\nB\n\n${mark('c2')}`,
        stream: { toolAnswer: openaiStream, textAnswer: (text) => openaiStream(text, []), refused: refusedHead },
    },
    {
        name: 'Responses',
        model: 'gpt4o-response-api',
        fallback: 'gpt4om-response-api',
        db: { openAIKey: 'k' },
        toolAnswer: (text, ids) => responsesAnswer(text, ids),
        textAnswer: (text) => responsesAnswer(text, []),
        refused: openaiRefused,
        stopped: () => ({ ok: false, status: 400, data: 'aborted' }),
        twoRounds: `A\n\n${mark('c1')}\n\nB\n\n${mark('c2')}`,
        twoRoundsSimplified: `${mark('c1')}\n\nB\n\n${mark('c2')}`,
        stream: { toolAnswer: responsesStream, textAnswer: (text) => responsesStream(text, []), refused: refusedHead },
    },
    {
        name: 'Claude',
        model: 'claude-3-5-sonnet-20241022',
        fallback: 'claude-opus-5',
        db: { claudeAPIKey: 'k1', thinkingType: 'off' },
        toolAnswer: (text, ids) => claudeMessage([...(text === '' ? [] : [{ type: 'text', text }]), ...ids.map((id) => ({ type: 'tool_use', id, name: 'lookup', input: { q: 1 } }))], 'tool_use'),
        textAnswer: (text) => claudeMessage([{ type: 'text', text }], 'end_turn'),
        refused: () => ({ ok: false, status: 500, data: { type: 'error', error: { type: 'api_error', message: 'boom' } } }),
        stopped: () => ({ ok: false, status: 400, data: 'aborted' }),
        // Claude puts nothing between a round and the next text.
        twoRounds: `A\n\n${mark('c1')}B\n\n${mark('c2')}`,
        twoRoundsSimplified: `A\n\n${mark('c1')}B\n\n${mark('c2')}`,
    },
    {
        name: 'Google',
        model: 'gemini-3.8-flash',
        fallback: 'gemini-2.5-flash',
        db: { google: { accessToken: 'k' }, streamGeminiThoughts: false },
        toolAnswer: (text, ids, thought) => geminiAnswer(geminiParts(text, ids, thought)),
        textAnswer: (text, thought) => geminiAnswer(geminiParts(text, [], thought)),
        refused: () => new Response('{"error":{"message":"boom"}}', { status: 500 }),
        stopped: () => { throw new DOMException('aborted', 'AbortError') },
        twoRounds: `A\n\n${mark('c1')}\n\nB\n\n${mark('c2')}`,
        twoRoundsSimplified: `${mark('c1')}\n\nB\n\n${mark('c2')}`,
        stream: {
            toolAnswer: (text, ids, thought) => geminiStream(geminiParts(text, ids, thought)),
            textAnswer: (text, thought) => geminiStream(geminiParts(text, [], thought)),
            refused: () => ({ status: 500, body: null }),
        },
    },
]

const STREAMING = PROVIDERS.filter((provider) => provider.stream !== undefined)

const TOOLS = [{ name: 'lookup', description: 'd', inputSchema: { type: 'object', properties: { q: { type: 'number' } } }, mcpURL: 'https://u.test/mcp' }]

function install(provider: Provider, extra: Record<string, unknown> = {}): void {
    DBState.db = {
        characters: [], enabledModules: [], modules: [], templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 0, banCharacterset: [],
        aiModel: provider.model, subModel: provider.model, maxResponse: 100, temperature: 80, maxContext: 4000, username: 'GlobalUser',
        personas: [], selectedPersona: 0, seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, customModels: [], additionalParams: [],
        modelTools: [], cipherChat: false, newOAIHandle: false, useStreaming: false, useInstructPrompt: false,
        simplifiedToolUse: false, ...provider.db, ...extra,
    } as unknown as Database
    absorbLegacyForTest(DBState.db)
}

const args = (extra: Record<string, unknown>) => ({
    formated: [{ role: 'system', content: 'ORIG' }, { role: 'user', content: 'hi' }],
    bias: {}, noMultiGen: true, tools: TOOLS, useStreaming: false, rememberToolUsage: true, ...extra,
})

const ask = (signal: AbortSignal | null, extra: Record<string, unknown> = {}) => requestChatData(args(extra), 'model', signal)

/** Answers each request with the next entry; an entry is called when its request arrives. */
function script(...answers: Array<() => unknown>): void {
    h.responder = (index) => {
        const answer = answers[index]
        if (!answer) {
            throw new Error(`unexpected request ${index}`)
        }
        return answer()
    }
}

/** A request in flight that the Stop ends: the signal fires and the transport answers as the app's does. */
function stopRequest(provider: Provider, controller: AbortController): () => unknown {
    return () => {
        controller.abort()
        return provider.stopped()
    }
}

/** The tool answers `outcomes` in order; a function outcome runs and gives the answer of that call. */
function tools(...outcomes: Array<(toolLoop: ToolLoopState | undefined) => unknown>): void {
    let call = 0
    m.callTool.mockImplementation(async (_name: string, _input: unknown, context: { toolLoop?: ToolLoopState }) => {
        const outcome = outcomes[call++]
        return outcome ? outcome(context.toolLoop) : [{ type: 'text', text: 'tool-out' }]
    })
}

const done = () => [{ type: 'text', text: 'tool-out' }]

/** The tool call during which the user presses Stop. */
const stopAt = (controller: AbortController, answer: unknown = []) => () => {
    controller.abort()
    return answer
}

/** A promise and its resolver. */
function gate<T = void>() {
    let open: (value: T) => void = () => {}
    let fail: (error: unknown) => void = () => {}
    const passed = new Promise<T>((resolve, reject) => { open = resolve; fail = reject })
    return { passed, open, fail }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 10))

/**
 * Reads a stream as the chat does: every chunk is taken as it comes, and the reader is cancelled when the signal fires.
 * `last` is the last chunk taken; `ended` resolves when the stream has ended.
 */
function watch(result: Result, signal: AbortSignal | null) {
    const reader = (result.result as ReadableStream<Record<string, string>>).getReader()
    const seen = { last: '', ended: Promise.resolve() }
    signal?.addEventListener('abort', () => { reader.cancel().catch(() => {}) })
    seen.ended = (async () => {
        for (;;) {
            const next = await reader.read().catch(() => ({ done: true, value: undefined }))
            if (next.done) {
                break
            }
            seen.last = (next.value as Record<string, string>)['0'] ?? seen.last
        }
    })()
    return seen
}

beforeEach(() => {
    h.requests.length = 0
    h.responder = null
    afterRequest?.clear()
    alertError?.mockClear()
    m.callTool.mockReset()
    m.callTool.mockImplementation(async () => done())
    m.encodeToolCall.mockReset()
    m.encodeToolCall.mockImplementation(async (call: { call: { id: string } }) => mark(call.call.id))
})

//#endregion

describe.each(PROVIDERS)('$name, a reply that arrives whole', (provider) => {
    test.each(STOPPED_ANSWERS)('B-T1: Stop during the second call keeps the text and the first call only, with %s', async (_label, answer) => {
        install(provider)
        const controller = new AbortController()
        script(() => provider.toolAnswer('A', ['c1', 'c2']))
        tools(done, stopAt(controller, answer))

        const result = await ask(controller.signal)

        expect(result).toMatchObject({ type: 'fail', result: 'Aborted', keptText: `A\n\n${mark('c1')}` })
        expect(m.callTool).toHaveBeenCalledTimes(2)
        expect(h.requests).toHaveLength(1)
    })

    test('B-T2: Stop during a later follow-up keeps every finished round once, in order', async () => {
        install(provider)
        const controller = new AbortController()
        script(() => provider.toolAnswer('A', ['c1']), () => provider.toolAnswer('B', ['c2']), stopRequest(provider, controller))

        const result = await ask(controller.signal)

        expect(result).toMatchObject({ type: 'fail', result: 'Aborted', keptText: provider.twoRounds })
        expect(m.callTool).toHaveBeenCalledTimes(2)
    })

    test('guard: B-T4: Stop during the first request gives the bare result', async () => {
        install(provider)
        const controller = new AbortController()
        script(stopRequest(provider, controller))

        expect(await ask(controller.signal)).toEqual(BARE)
    })

    test('guard: B-T5: a Stop during the tool of a silent round, marks off, gives the bare result', async () => {
        install(provider)
        const controller = new AbortController()
        script(() => provider.toolAnswer('', ['c1']))
        tools(stopAt(controller))

        expect(await ask(controller.signal, { rememberToolUsage: false })).toEqual(BARE)
    })

    test('guard: B-T5: a Stop during the follow-up of a silent round, marks off, gives the bare result', async () => {
        install(provider)
        const controller = new AbortController()
        script(() => provider.toolAnswer('', ['c1']), stopRequest(provider, controller))

        expect(await ask(controller.signal, { rememberToolUsage: false })).toEqual(BARE)
        expect(m.callTool).toHaveBeenCalledTimes(1)
    })

    test.each([false, true])('B-T6: Stop during the first call keeps the text and no mark, "Simplified tool usage" %s', async (simplifiedToolUse) => {
        install(provider, { simplifiedToolUse })
        const controller = new AbortController()
        script(() => provider.toolAnswer('A', ['c1']))
        tools(stopAt(controller))

        const result = await ask(controller.signal)

        expect(result.keptText).toBe('A')
        expect(m.encodeToolCall).not.toHaveBeenCalled()
    })

    test('B-T7: "Simplified tool usage" on, Stop during the third request', async () => {
        install(provider, { simplifiedToolUse: true })
        const controller = new AbortController()
        script(() => provider.toolAnswer('A', ['c1']), () => provider.toolAnswer('B', ['c2']), stopRequest(provider, controller))

        const result = await ask(controller.signal)

        expect(result.keptText).toBe(provider.twoRoundsSimplified)
    })

    test('B-T8: the kept text is escaped as a reply is', async () => {
        install(provider)
        const controller = new AbortController()
        script(() => provider.toolAnswer('a {{b}}', ['c1']), stopRequest(provider, controller))

        const result = await ask(controller.signal, { escape: true, rememberToolUsage: false })

        expect(result.keptText).toBe(risuEscape('a {{b}}'))
        expect(result.keptText).not.toContain('{{')
    })

    test('B-T8: the fallback model that ran the tool is named', async () => {
        install(provider, { fallbackModels: { model: [provider.fallback] } })
        const controller = new AbortController()
        script(() => provider.refused(), () => provider.toolAnswer('A', ['c1']), stopRequest(provider, controller))

        const result = await ask(controller.signal)

        expect(result).toMatchObject({ keptText: `A\n\n${mark('c1')}`, model: provider.fallback })
    })

    test('B-T9: a Stop while an after-request hook runs on the last answer keeps the finished rounds, not that answer', async () => {
        install(provider)
        const controller = new AbortController()
        script(() => provider.toolAnswer('A', ['c1']), () => provider.textAnswer('LAST'))
        afterRequest.add(() => {
            controller.abort()
            return new Promise(() => {})
        })

        const result = await ask(controller.signal)

        expect(result).toMatchObject({ type: 'fail', result: 'Aborted', keptText: `A\n\n${mark('c1')}` })
    })

    test('B-T11: a tool that sends its own request with a tool round adds none of it to the kept text', async () => {
        install(provider)
        const controller = new AbortController()
        script(() => provider.toolAnswer('A', ['c1']), () => provider.toolAnswer('INNER', ['c9']), () => provider.textAnswer('INNER-FINAL'))
        tools(
            async (toolLoop) => {
                const inner = await requestChatData(args({ toolLoop }), 'model', controller.signal)
                expect(inner.type).toBe('success')
                controller.abort()
                return []
            },
            done,
        )

        const result = await ask(controller.signal)

        expect(result.keptText).toBe('A')
        expect(m.callTool).toHaveBeenCalledTimes(2)
    })

    // A transport that answers after the Stop, and one that throws for it.
    test.each(['returns', 'throws'] as const)('B-T3: requestChatDataMain keeps the text when the stopped transport %s', async (way) => {
        install(provider)
        const controller = new AbortController()
        script(() => provider.toolAnswer('A', ['c1']), () => {
            controller.abort()
            if (way === 'throws') {
                throw new DOMException('aborted', 'AbortError')
            }
            return provider.refused()
        })

        const result = await requestChatDataMain(args({}), 'model', controller.signal)

        expect(result).toMatchObject({ type: 'fail', result: 'Aborted', endsTurn: true, keptText: `A\n\n${mark('c1')}` })
        expect(m.callTool).toHaveBeenCalledTimes(1)
    })
})

describe('Google, a JSON extraction in a tool round', () => {
    test('guard: B-T10: the round text is extracted once in the success text', async () => {
        const google = PROVIDERS.find((provider) => provider.name === 'Google')!
        install(google, { jsonSchemaEnabled: true, jsonSchema: 'interface Schema { k: string }' })
        script(() => google.toolAnswer('{"k":"{\\"k\\":\\"inner\\"}"}', ['c1']), () => google.textAnswer('{"k":"done"}'))

        const result = await ask(null, { extractJson: 'k' })

        expect(result).toMatchObject({ type: 'success', result: `{"k":"inner"}\n\n${mark('c1')}\n\ndone` })
    })
})

describe('OpenAI, a JSON extraction in a tool round without content', () => {
    test('B-T10: the reply finishes, its tool runs and no blank lines lead it', async () => {
        const openai = PROVIDERS.find((provider) => provider.name === 'OpenAI')!
        install(openai, { jsonSchemaEnabled: true, jsonSchema: 'interface Schema { k: string }' })
        script(() => openai.toolAnswer('', ['c1']), () => openai.textAnswer('{"k":"done"}'))

        const result = await ask(null, { extractJson: 'k' })

        expect(result).toMatchObject({ type: 'success', result: `${mark('c1')}\n\ndone` })
        expect(m.callTool).toHaveBeenCalledTimes(1)
    })
})

describe.each(STREAMING)('$name, a streamed reply that nobody reads any more', (provider) => {
    test('a reader cancelled without a Stop during a call leaves that call unremembered and runs nothing more', async () => {
        install(provider, { useStreaming: true })
        const held = gate()
        const reached = gate()
        script(() => provider.stream!.toolAnswer('A', ['c1', 'c2']))
        tools(async () => {
            reached.open()
            await held.passed
            return done()
        })

        const result = await ask(null, { useStreaming: true })
        const reader = (result.result as ReadableStream<Record<string, string>>).getReader()
        const read = (async () => { while (!(await reader.read()).done) {} })()
        await reached.passed
        const cancel = reader.cancel()
        held.open()
        await cancel
        await read
        await settle()

        expect(m.encodeToolCall).not.toHaveBeenCalled()
        expect(m.callTool).toHaveBeenCalledTimes(1)
    })
})

describe.each(STREAMING)('$name, a streamed reply', (provider) => {
    const stream = provider.stream!

    test.each(STOPPED_ANSWERS)('S-T1: the first call is on screen while the second runs, and Stop keeps it, with %s', async (_label, answer) => {
        install(provider, { useStreaming: true })
        const controller = new AbortController()
        const held = gate()
        const reached = gate()
        script(() => stream.toolAnswer('A', ['c1', 'c2']))
        tools(done, async () => {
            reached.open()
            await held.passed
            return answer
        })

        const result = await ask(controller.signal, { useStreaming: true })
        const seen = watch(result, controller.signal)
        await reached.passed
        await settle()
        expect(seen.last).toBe(`A\n\n${mark('c1')}`)

        controller.abort()
        held.open()
        await seen.ended
        await settle()

        expect(seen.last).toBe(`A\n\n${mark('c1')}`)
        expect(m.encodeToolCall).toHaveBeenCalledTimes(1)
        expect(m.callTool).toHaveBeenCalledTimes(2)
        expect(h.requests).toHaveLength(1)
        expect(alertError).not.toHaveBeenCalled()
    })

    test.each(['Stop', 'refusal'] as const)('S-T2: a finished call is on screen while the follow-up is awaited, then a %s', async (end) => {
        install(provider, { useStreaming: true })
        const controller = new AbortController()
        const followUp = gate<unknown>()
        const reached = gate()
        script(() => stream.toolAnswer('A', ['c1']), () => {
            reached.open()
            return followUp.passed
        })

        const result = await ask(controller.signal, { useStreaming: true })
        const seen = watch(result, controller.signal)
        await reached.passed
        await settle()
        expect(seen.last).toBe(`A\n\n${mark('c1')}`)

        if (end === 'Stop') {
            controller.abort()
            followUp.fail(new DOMException('aborted', 'AbortError'))
        }
        else {
            followUp.open(stream.refused())
        }
        await seen.ended
        await settle()

        expect(seen.last).toBe(`A\n\n${mark('c1')}`)
        expect(alertError).toHaveBeenCalledTimes(end === 'refusal' ? 1 : 0)
    })

    test.each(STOPPED_ANSWERS)('S-T4: "Simplified tool usage" on, Stop during the second call keeps the text, with %s', async (_label, answer) => {
        install(provider, { simplifiedToolUse: true, useStreaming: true })
        const controller = new AbortController()
        script(() => stream.toolAnswer('A', ['c1', 'c2']))
        // A tap arrives in a later task than the chunk that left before the second call.
        tools(done, async () => {
            await settle()
            controller.abort()
            return answer
        })

        const result = await ask(controller.signal, { useStreaming: true })
        const seen = watch(result, controller.signal)
        await seen.ended
        await settle()

        expect(seen.last).toBe(`A\n\n${mark('c1')}`)
    })
})

describe('Google, the text of a finished reply with a thought in every round', () => {
    const google = PROVIDERS.find((provider) => provider.name === 'Google')!
    const t = (thought: string, text: string) => `<Thoughts>\n\n${thought}\n\n</Thoughts>\n\n${text}`
    const c1 = mark('c1')
    const c2 = mark('c2')

    test.each([
        ['on', false, false, `${t('T1', 'A')}\n\n${c1}\n\n${t('T2', 'B')}\n\n${c2}\n\n${t('T3', 'C')}`],
        ['off', false, false, `${t('T1', 'A')}\n\n${t('T2', 'B')}\n\n${t('T3', 'C')}`],
        ['on', true, false, `${c1}\n\n${c2}\n\n${t('T3', 'C')}`],
        ['off', true, false, t('T3', 'C')],
        ['on', false, true, `${t('T1', 'A')}\n\n${c1}${t('T2', 'B')}\n\n${c2}\n\n${t('T3', 'C')}`],
        ['off', false, true, `${t('T1', 'A')}\n\n${t('T2', 'B')}\n\n\n\n${t('T3', 'C')}`],
        ['on', true, true, `${c1}${c2}\n\n${t('T3', 'C')}`],
        ['off', true, true, t('T3', 'C')],
    ] as Array<[string, boolean, boolean, string]>)('S-T3: marks %s, simplified %s, streaming %s', async (marks, simplifiedToolUse, useStreaming, expected) => {
        install(google, { simplifiedToolUse, useStreaming })
        const answers = useStreaming ? google.stream! : google
        script(() => answers.toolAnswer('A', ['c1'], 'T1'), () => answers.toolAnswer('B', ['c2'], 'T2'), () => answers.textAnswer('C', 'T3'))

        const result = await ask(null, { useStreaming, rememberToolUsage: marks === 'on' })

        if (useStreaming) {
            const seen = watch(result, null)
            await seen.ended
            expect(seen.last).toBe(expected)
        }
        else {
            expect(result.result).toBe(expected)
        }
        expect(m.callTool).toHaveBeenCalledTimes(2)
    })
})

const c1 = mark('c1')
const c2 = mark('c2')

/** The text of a finished reply of two tool rounds, `A` with call c1 then `B` with call c2, then `C`. */
const FINISHED: Array<[string, string, boolean, boolean, string]> = [
    ['OpenAI', 'on', false, false, `A\n\n${c1}\n\nB\n\n${c2}\n\nC`],
    ['OpenAI', 'off', false, false, `A\n\nB\n\nC`],
    ['OpenAI', 'on', true, false, `${c1}\n\n${c2}\n\nC`],
    ['OpenAI', 'off', true, false, `C`],
    ['OpenAI', 'on', false, true, `A\n\n${c1}B\n\n${c2}\n\nC`],
    ['OpenAI', 'off', false, true, `A\n\nB\n\n\n\nC`],
    ['OpenAI', 'on', true, true, `${c1}${c2}\n\nC`],
    ['OpenAI', 'off', true, true, `C`],
    ['Responses', 'on', false, false, `A\n\n${c1}\n\nB\n\n${c2}\n\nC`],
    ['Responses', 'off', false, false, `A\n\nB\n\nC`],
    ['Responses', 'on', true, false, `${c1}\n\n${c2}\n\nC`],
    ['Responses', 'off', true, false, `C`],
    ['Responses', 'on', false, true, `A\n\n${c1}\n\nB\n\n${c2}\n\nC`],
    ['Responses', 'off', false, true, `A\n\nB\n\nC`],
    ['Responses', 'on', true, true, `${c1}\n\n${c2}\n\nC`],
    ['Responses', 'off', true, true, `C`],
]

describe.each(PROVIDERS)('$name, a later round', (provider) => {
    test.each([true, false])('Stop during the first call of round 2 keeps the earlier round, marks %s', async (rememberToolUsage) => {
        install(provider)
        const controller = new AbortController()
        script(() => provider.toolAnswer('A', ['c1']), () => provider.toolAnswer('B', ['c2']))
        tools(done, stopAt(controller))

        const result = await ask(controller.signal, { rememberToolUsage })

        const gap = provider.name === 'Claude' ? '' : '\n\n'
        expect(result.keptText).toBe(rememberToolUsage ? `A\n\n${mark('c1')}${gap}B` : 'A\n\nB')
        expect(m.callTool).toHaveBeenCalledTimes(2)
        expect(h.requests).toHaveLength(2)
    })
})

describe.each(STREAMING)('$name streamed, a later round', (provider) => {
    const stream = provider.stream!

    test('Stop during the second call of round 2 keeps the earlier round and the finished call', async () => {
        install(provider, { useStreaming: true })
        const controller = new AbortController()
        script(() => stream.toolAnswer('A', ['c1']), () => stream.toolAnswer('B', ['c2', 'c3']))
        tools(done, done, async () => { await settle(); controller.abort(); return [] })

        const seen = watch(await ask(controller.signal, { useStreaming: true }), controller.signal)
        await seen.ended
        await settle()

        expect(seen.last.startsWith(`A\n\n${mark('c1')}`)).toBe(true)
        expect(seen.last.endsWith(`B\n\n${mark('c2')}`)).toBe(true)
        expect(m.callTool).toHaveBeenCalledTimes(3)
    })
})

describe('the text of a finished reply', () => {
    test.each(FINISHED)('S-T3: %s, marks %s, simplified %s, streaming %s', async (name, marks, simplifiedToolUse, useStreaming, expected) => {
        const provider = PROVIDERS.find((row) => row.name === name)!
        install(provider, { simplifiedToolUse, useStreaming })
        const answers = useStreaming ? provider.stream! : provider
        script(() => answers.toolAnswer('A', ['c1']), () => answers.toolAnswer('B', ['c2']), () => answers.textAnswer('C'))

        const result = await ask(null, { useStreaming, rememberToolUsage: marks === 'on' })

        if (useStreaming) {
            const seen = watch(result, null)
            await seen.ended
            expect(seen.last).toBe(expected)
        }
        else {
            expect(result.result).toBe(expected)
        }
        expect(m.callTool).toHaveBeenCalledTimes(2)
    })
})

describe.each(PROVIDERS.filter((provider) => provider.name === 'OpenAI' || provider.name === 'Google'))('$name, a reply that arrives whole with empty parts', (provider) => {
    test('two silent rounds before the answer leave no blank lines', async () => {
        install(provider)
        script(() => provider.toolAnswer('', ['c1']), () => provider.toolAnswer('', ['c2']), () => provider.textAnswer('C'))

        const result = await ask(null, { rememberToolUsage: false })

        expect(result.result).toBe('C')
    })

    test.each([
        ['text', 'A', 'A'],
        ['nothing', '', ''],
    ])('a refused follow-up after a round with %s ends the reply without trailing blank lines', async (_name, said, expected) => {
        install(provider)
        script(() => provider.toolAnswer(said, ['c1']), () => provider.refused())

        const result = await ask(null, { rememberToolUsage: false })

        expect(result).toMatchObject({ type: 'success', result: expected })
    })
})
