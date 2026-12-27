/**
 * The streamed tool loop of the OpenAI-compatible request: its `cancel()`, one answer per tool call, the failure of a
 * stream with its text kept, and the two rules that only a caller with `liveRunStream` gets (text already shown stays,
 * and the round mark).
 *
 * Drives the real `requestChatDataMain` and request code. The network (`fetchNative`), the tool path (`callTool`), the
 * tokenizer, the platform packages and the reply-record functions are fakes, so nothing here says anything about a
 * native backend, a real MCP server or a live provider reply. Response bodies follow the shape of OpenAI's stream.
 *
 * Tests whose title starts with `guard:` pass with or without the change and pin behaviour that must be preserved.
 */
import { describe, test, expect, vi, beforeAll, beforeEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'
import '../../polyfill'
import { language } from '../../../lang'

//#region module mocks

type Sent = { messages: Array<{ role: string, content: unknown, tool_calls?: Array<{ id: string, function: { name: string, arguments: string } }>, tool_call_id?: string }> }

const h = vi.hoisted(() => ({
    bodies: [] as string[],
    /** The answer to request number `index`. */
    responder: null as null | ((index: number, signal: AbortSignal | null | undefined) => unknown),
    alerts: [] as string[],
    log: [] as string[],
    owner: null as null | { key: string },
    retired: [] as string[],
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
vi.mock('../../nativeReply/grant', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../nativeReply/grant')>()),
    bindStreamGrant: vi.fn(() => h.owner),
}))
vi.mock('../../nativeReply/ownedStream', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../nativeReply/ownedStream')>()),
    createStreamProbe: vi.fn(() => ({ stamp: null })),
    endOwnedRead: vi.fn(),
    retireOwnedStream: vi.fn(async (key: string) => { h.retired.push(key); return 'consumed' }),
}))

vi.mock('../../stores.svelte', () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''), bodyIntercepterStore: [] as unknown[],
    }
})

vi.mock('../../alert', () => ({
    alertError: vi.fn((message: string) => { h.alerts.push(message) }), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(),
}))

vi.mock('../../globalApi.svelte', () => ({
    fetchNative: vi.fn(async (_url: string, options: { body: string, signal?: AbortSignal | null }) => {
        const index = h.bodies.length
        h.bodies.push(options.body)
        if (options.signal?.aborted) {
            throw new Error('aborted')
        }
        return h.responder!(index, options.signal)
    }),
    globalFetch: vi.fn(),
    addFetchLog: vi.fn(), textifyReadableStream: vi.fn((stream: ReadableStream<Uint8Array>) => new Response(stream).text()),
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
    const state = stores.DBState as unknown as { db: object }
    return {
        appVer: '0.0.0', presetTemplate: {}, changeToPreset: vi.fn(), setCurrentChat: vi.fn(), setDatabase: vi.fn(),
        getDatabase: vi.fn(() => state.db), getCurrentCharacter: vi.fn(() => undefined), getCurrentChat: vi.fn(() => undefined),
    }
})

//#endregion

//#region fixtures

type Chunk = Record<string, string>
type Result = { type: string, result: unknown }

let requestChatDataMain: (arg: Record<string, unknown>, model: string, abortSignal?: AbortSignal | null) => Promise<Result>
let capTextFor: typeof import('../request/toolLoop').capTextFor
let newToolLoop: typeof import('../request/toolLoop').newToolLoop
let reportToolStep: typeof import('../request/toolLoop').reportToolStep
let DBState: { db: Database }

beforeAll(async () => {
    requestChatDataMain = (await import('../request/request')).requestChatDataMain as never
    ;({ capTextFor, newToolLoop, reportToolStep } = await import('../request/toolLoop'))
    DBState = (await import('../../stores.svelte')).DBState as unknown as { db: Database }
}, 60000)

const MARK = '__tool_round'
const OTHER_HOST = 'https://other.test/v1/chat/completions'
const TOOLS = [{ name: 'lookup', description: 'd', inputSchema: { type: 'object', properties: { q: { type: 'number' } } }, mcpURL: 'https://u.test/mcp' }]

beforeEach(() => {
    h.bodies.length = 0
    h.responder = null
    h.alerts.length = 0
    h.log.length = 0
    h.owner = null
    h.retired.length = 0
    m.callTool.mockReset()
    m.callTool.mockResolvedValue([{ type: 'text', text: 'tool-out' }])
    m.encodeToolCall.mockReset()
    m.encodeToolCall.mockResolvedValue('<tool_call>mark</tool_call>\n\n')
    DBState.db = {
        characters: [], enabledModules: [], modules: [], templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 2, banCharacterset: [],
        aiModel: 'gpt4o', subModel: 'gpt4o', maxResponse: 100, temperature: 80, maxContext: 4000, username: 'User',
        personas: [{ id: 'p', name: 'Persona', personaPrompt: '', icon: '' }], selectedPersona: 0,
        seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, customModels: [], additionalParams: [],
        cipherChat: false, newOAIHandle: false, useStreaming: true, openAIKey: 'k', useInstructPrompt: false,
    } as unknown as Database
})

const line = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`
const base = { id: 'chatcmpl-1', object: 'chat.completion.chunk', created: 1731000000, model: 'gpt-4o' }
const role = line({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }] })
const text = (content: string) => line({ ...base, choices: [{ index: 0, delta: { content }, finish_reason: null }] })
const reasoning = (content: string) => line({ ...base, choices: [{ index: 0, delta: { reasoning_content: content }, finish_reason: null }] })
const finish = (reason: string) => line({ ...base, choices: [{ index: 0, delta: {}, finish_reason: reason }] })
const usage = line({ ...base, choices: [], usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 } })
const DONE = 'data: [DONE]\n\n'
const failure = line({ error: { message: 'boom', type: 'server_error' } })
/** An error beside a choice that finishes with `error`, as a router sends it in the middle of a stream. */
const routedFailure = line({ ...base, provider: 'p', error: { code: 'server_error', message: 'boom' }, choices: [{ index: 0, delta: { content: '' }, finish_reason: 'error' }] })

type Call = { id: string, name?: string, args: string }
/** The chunks of the calls: id and name with empty arguments first, then the argument pieces. */
function calls(list: Call[]): string {
    let out = ''
    list.forEach((call, index) => {
        out += line({ ...base, choices: [{ index: 0, delta: { tool_calls: [{ index, id: call.id, type: 'function', function: { ...(call.name === undefined ? {} : { name: call.name }), arguments: '' } }] }, finish_reason: null }] })
        for (const piece of [call.args.slice(0, 3), call.args.slice(3)]) {
            if (piece) {
                out += line({ ...base, choices: [{ index: 0, delta: { tool_calls: [{ index, function: { arguments: piece } }] }, finish_reason: null }] })
            }
        }
    })
    return out
}
const lookup = (id: string, args = '{"q":1}'): Call => ({ id, name: 'lookup', args })
const toolRound = (list: Call[], said = '') => role + (said ? text(said) : '') + calls(list) + finish('tool_calls') + usage + DONE
const textRound = (said: string) => role + text(said) + finish('stop') + usage + DONE

const encoder = new TextEncoder()
const sse = (body: string) => ({
    status: 200,
    headers: { get: () => 'text/event-stream' },
    body: new ReadableStream<Uint8Array>({ start(c) { c.enqueue(encoder.encode(body)); c.close() } }),
})
/** A body that arrives in separate network chunks, one per part. */
const sseParts = (parts: string[]) => ({
    ...sse(''),
    body: new ReadableStream<Uint8Array>({ start(c) { for (const part of parts) c.enqueue(encoder.encode(part)); c.close() } }),
})
/** A body that sends `body` and then stays open; `state.cancelled` says whether it was cancelled. */
function held(body: string, status = 200, type = 'text/event-stream') {
    const state = { cancelled: false }
    return {
        state,
        response: {
            status,
            headers: { get: () => type },
            body: new ReadableStream<Uint8Array>({
                start(c) { if (body) c.enqueue(encoder.encode(body)) },
                cancel() { state.cancelled = true },
            }),
        },
    }
}
const refused = (body: string, status = 500, type = 'application/json') => ({
    status,
    headers: { get: () => type },
    body: new ReadableStream<Uint8Array>({ start(c) { if (body) c.enqueue(encoder.encode(body)); c.close() } }),
})

/** Request number n gets `replies[n]`; the last one repeats. */
function answer(...replies: Array<(() => unknown) | string>) {
    h.responder = (index) => {
        const reply = replies[Math.min(index, replies.length - 1)]
        return typeof reply === 'string' ? sse(reply) : reply()
    }
}

async function send(extra: Record<string, unknown> = {}, signal: AbortSignal | null = null): Promise<Result> {
    return requestChatDataMain({
        formated: [{ role: 'user', content: 'hi' }], bias: {}, useStreaming: true, noMultiGen: true, tools: TOOLS, liveRunStream: true, ...extra,
    }, 'model', signal)
}
const readerOf = (result: Result) => {
    expect(result.type).toBe('streaming')
    return (result.result as ReadableStream<Chunk>).getReader()
}

async function drain(result: Result): Promise<{ chunks: Chunk[], error: Error | null, last: string }> {
    const reader = readerOf(result)
    const chunks: Chunk[] = []
    let error: Error | null = null
    try {
        for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            chunks.push(value)
        }
    }
    catch (e) {
        error = e as Error
    }
    return { chunks, error, last: chunks.at(-1)?.['0'] ?? '' }
}

const sent = (index: number): Sent => JSON.parse(h.bodies[index]) as Sent
const assistantCalls = (index: number) => sent(index).messages.find((message) => message.tool_calls)?.tool_calls ?? []
const answers = (index: number) => sent(index).messages.filter((message) => message.role === 'tool')
const tick = () => new Promise((resolve) => setTimeout(resolve, 5))
const gate = () => {
    let release!: () => void
    const promise = new Promise<void>((resolve) => { release = resolve })
    return { promise, release }
}
const httpError = (message: string) => language.errors.httpError + message

//#endregion

describe('cancel of the tool loop', () => {
    test('T8 abort and cancel during a tool settle after the step, and no later call or request starts', async () => {
        const controller = new AbortController()
        const tool = gate()
        m.callTool.mockImplementation(async () => {
            await tool.promise
            h.log.push('step')
            return [{ type: 'text', text: 'tool-out' }]
        })
        answer(toolRound([lookup('a'), lookup('b')], 'Half'), textRound('later'))
        const reader = readerOf(await send({}, controller.signal))
        await vi.waitFor(() => expect(m.callTool).toHaveBeenCalledTimes(1))
        controller.abort()
        const cancelled = reader.cancel().then(() => { h.log.push('cancel') })
        await tick()
        tool.release()
        await cancelled
        await tick()
        expect(h.log).toEqual(['step', 'cancel'])
        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(h.bodies).toHaveLength(1)
    })

    test('T8 a cancel without an abort waits for the call and starts nothing more', async () => {
        const tool = gate()
        m.callTool.mockImplementation(async () => {
            await tool.promise
            h.log.push('step')
            return [{ type: 'text', text: 'tool-out' }]
        })
        answer(toolRound([lookup('a'), lookup('b')]), textRound('later'))
        const reader = readerOf(await send())
        await vi.waitFor(() => expect(m.callTool).toHaveBeenCalledTimes(1))
        const cancelled = reader.cancel().then(() => { h.log.push('cancel') })
        await tick()
        tool.release()
        await cancelled
        await tick()
        expect(h.log).toEqual(['step', 'cancel'])
        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(h.bodies).toHaveLength(1)
    })

    test('T9 cancel during the first text cancels the source', async () => {
        const controller = new AbortController()
        const first = held(role + text('Half'))
        answer(() => first.response)
        const reader = readerOf(await send({}, controller.signal))
        expect((await reader.read()).value?.['0']).toBe('Half')
        controller.abort()
        await reader.cancel()
        await vi.waitFor(() => expect(first.state.cancelled).toBe(true))
    })

    test('T9 cancel during the follow-up text cancels its source', async () => {
        const next = held(role + text('More'))
        answer(toolRound([lookup('a')], 'Half'), () => next.response)
        const reader = readerOf(await send())
        await vi.waitFor(async () => expect((await reader.read()).value?.['0']).toContain('More'))
        await reader.cancel()
        await vi.waitFor(() => expect(next.state.cancelled).toBe(true))
    })

    test('T9 cancel while a refused body is being read cancels that body and ends the loop', async () => {
        const body = held('{"error":', 500, 'application/json')
        answer(toolRound([lookup('a')]), () => body.response)
        const reader = readerOf(await send())
        await vi.waitFor(() => expect(h.bodies).toHaveLength(2))
        await tick()
        await reader.cancel()
        await vi.waitFor(() => expect(body.state.cancelled).toBe(true))
        await tick()
        expect(h.bodies).toHaveLength(2)
        expect(h.alerts).toEqual([])
    })

    test('guard: T10 a Stop between retries ends without an alert or an error', async () => {
        const controller = new AbortController()
        answer(toolRound([lookup('a')], 'Half'), () => { controller.abort(); return refused('{}') })
        const out = await drain(await send({ liveRunStream: false }, controller.signal))
        expect(out.error).toBeNull()
        expect(h.alerts).toEqual([])
        expect(h.bodies).toHaveLength(2)
    })

    test('guard: T10 a Stop that makes the follow-up throw leaves the cancelled reader without an alert or an error', async () => {
        const controller = new AbortController()
        answer(toolRound([lookup('a')], 'Half'), () => new Promise((_resolve, reject) => {
            controller.signal.addEventListener('abort', () => reject(new Error('aborted')))
        }))
        const reader = readerOf(await send({}, controller.signal))
        await vi.waitFor(() => expect(h.bodies).toHaveLength(2))
        const rest = (async () => {
            while (!(await reader.read()).done) { /* drain */ }
        })()
        controller.abort()
        await reader.cancel()
        await expect(rest).resolves.toBeUndefined()
        expect(h.alerts).toEqual([])
    })

    test('guard: T25 an owned stream cancelled by its reader settles at once and leaves the source alone', async () => {
        h.owner = { key: 'owned-1' }
        const first = held(role + text('Half'))
        answer(() => first.response)
        const reader = readerOf(await send({ liveRunStream: false, tools: [] }))
        expect((await reader.read()).value?.['0']).toBe('Half')
        await reader.cancel()
        await tick()
        expect(first.state.cancelled).toBe(false)
    })

    test('a reply whose calls all lack a name keeps the owned record', async () => {
        h.owner = { key: 'owned-1' }
        answer(toolRound([{ id: 'x', args: '{}' }], 'Done'))
        const out = await drain(await send({ liveRunStream: false, tools: [] }))
        expect(out.last).toBe('Done')
        expect(h.retired).toEqual([])
        expect(h.bodies).toHaveLength(1)
    })

    test('guard: a reply with a named call removes the owned record before the follow-up', async () => {
        h.owner = { key: 'owned-1' }
        answer(toolRound([lookup('a')]), textRound('Done'))
        await drain(await send({ liveRunStream: false, tools: [] }))
        expect(h.retired).toEqual(['owned-1'])
    })
})

describe('tool calls get exactly one answer', () => {
    test.each([['empty', ''], ['blank', '   ']])('T11 %s arguments run with {} and are sent back as {}', async (_name, args) => {
        answer(toolRound([lookup('a', args)]), textRound('Done'))
        const out = await drain(await send({ liveRunStream: false }))
        expect(out.error).toBeNull()
        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(m.callTool.mock.calls[0][1]).toEqual({})
        expect(assistantCalls(1)[0].function.arguments).toBe('{}')
        expect(answers(1)).toHaveLength(1)
        expect(answers(1)[0]).toMatchObject({ tool_call_id: 'a', content: 'tool-out' })
    })

    test('T11 a call cut at the token limit with empty arguments runs', async () => {
        answer(role + calls([lookup('a', '')]) + finish('length') + DONE, textRound('Done'))
        await drain(await send())
        expect(m.callTool).toHaveBeenCalledTimes(1)
    })

    test('T12 valid, invalid, unknown and unnamed calls answer one to one', async () => {
        answer(toolRound([
            lookup('ok'), lookup('bad', '{"q":'), { id: 'other', name: 'nothing', args: '{}' }, { id: 'noname', args: '{}' },
            { id: 'otherbad', name: 'nothing', args: 'x' },
        ]), textRound('Done'))
        const out = await drain(await send())
        expect(out.error).toBeNull()
        const ids = assistantCalls(1).map((call) => call.id)
        expect(ids).toEqual(['ok', 'bad', 'other', 'otherbad'])
        expect(answers(1).map((message) => message.tool_call_id)).toEqual(ids)
        for (const call of assistantCalls(1)) {
            expect(() => JSON.parse(call.function.arguments)).not.toThrow()
        }
        expect(answers(1)[1].content).toContain('not valid JSON')
        expect(answers(1)[1].content).toContain('{"q":')
        expect(answers(1)[2].content).toBe('No tool found with name: nothing')
        expect(m.callTool).toHaveBeenCalledTimes(1)
    })

    test('T12 a call to an offered tool with no tool list answers', async () => {
        answer(toolRound([lookup('a')]), textRound('Done'))
        await drain(await send({ tools: [] }))
        expect(answers(1)).toHaveLength(1)
        expect(answers(1)[0].content).toBe('No tool found with name: lookup')
    })

    test('T12 a round with only unnamed calls ends the reply with one request', async () => {
        answer(toolRound([{ id: 'x', args: '{}' }], 'Half'), textRound('later'))
        const out = await drain(await send())
        expect(out.error).toBeNull()
        expect(out.last).toBe('Half')
        expect(h.bodies).toHaveLength(1)
    })

    test('T14 a failed remembered mark leaves one answer', async () => {
        m.encodeToolCall.mockRejectedValue(new Error('store'))
        answer(toolRound([lookup('a')]), textRound('Done'))
        const out = await drain(await send({ rememberToolUsage: true }))
        expect(out.error).toBeNull()
        expect(answers(1)).toHaveLength(1)
        expect(answers(1)[0].content).toBe('tool-out')
    })

    test('a remembered mark stores the corrected arguments', async () => {
        answer(toolRound([lookup('a', '')]), textRound('Done'))
        await drain(await send({ rememberToolUsage: true }))
        expect(m.encodeToolCall.mock.calls[0][0].call.arg).toBe('{}')
    })

    test('guard: a tool that throws is answered as failed', async () => {
        m.callTool.mockRejectedValue(new Error('nope'))
        answer(toolRound([lookup('a')]), textRound('Done'))
        await drain(await send())
        expect(answers(1)).toHaveLength(1)
        expect(answers(1)[0].content).toContain('Tool call failed with error')
    })
})

describe('a failed reply keeps its text', () => {
    test('T17 a server error after text and a collected call fails the reply and runs nothing', async () => {
        answer(role + text('Half') + calls([lookup('a')]) + failure, textRound('later'))
        const out = await drain(await send())
        expect(out.error?.message).toBe(httpError('boom'))
        expect(out.last).toBe('Half')
        expect(m.callTool).not.toHaveBeenCalled()
        expect(h.bodies).toHaveLength(1)
    })

    test('T17 an error before any text fails the reply', async () => {
        answer(role + failure)
        const out = await drain(await send())
        expect(out.error?.message).toBe(httpError('boom'))
        expect(out.last).toBe('')
    })

    test('T17 an open thought part stays closed', async () => {
        answer(role + reasoning('abc') + failure)
        const out = await drain(await send())
        expect(out.error?.message).toBe(httpError('boom'))
        expect(out.last).toBe('<Thoughts>\nabc\n</Thoughts>\n')
    })

    test('a reader that attaches late still gets the text before the error', async () => {
        answer(role + text('Half') + failure)
        const result = await send()
        await new Promise((resolve) => setTimeout(resolve, 30))
        const out = await drain(result)
        expect(out.error?.message).toBe(httpError('boom'))
        expect(out.last).toBe('Half')
    })

    test('guard: a failed reply that nobody reads leaves no unhandled rejection, and a cancel ends its wait', async () => {
        answer(role + text('Half') + failure)
        const reader = readerOf(await send())
        await new Promise((resolve) => setTimeout(resolve, 30))
        await expect(reader.cancel()).resolves.toBeUndefined()
    })

    test('T18 an error in round 2 keeps the text of both rounds and runs the first tool once', async () => {
        answer(toolRound([lookup('a')], 'A'), role + text('B') + failure)
        const out = await drain(await send())
        expect(out.error?.message).toBe(httpError('boom'))
        expect(out.last).toBe('A\n\nB')
        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(h.bodies).toHaveLength(2)
    })

    test('T20 a follow-up refused on every attempt fails with the server message and does not run tools again', async () => {
        answer(toolRound([lookup('a')], 'A'), () => refused('{"error":{"message":"no quota"}}'))
        const out = await drain(await send())
        expect(out.error?.message).toBe(httpError('no quota'))
        expect(out.last).toBe('A')
        expect(h.bodies).toHaveLength(1 + 1 + 2)
        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(h.alerts).toEqual([])
    })

    test.each([
        ['a body that is not JSON', () => refused('upstream is down', 502, 'text/plain'), 'upstream is down'],
        ['an empty body', () => refused('', 500), 'HTTP 500'],
        ['a 200 that is not a stream', () => refused('{"ok":true}', 200), '{"ok":true}'],
    ])('T20 %s is the message', async (_name, reply, message) => {
        answer(toolRound([lookup('a')], 'A'), reply)
        const out = await drain(await send())
        expect(out.error?.message).toBe(httpError(message))
        expect(out.last).toBe('A')
        expect(h.alerts).toEqual([])
    })

    test('guard: a follow-up that throws fails with its error and keeps the text', async () => {
        answer(toolRound([lookup('a')], 'A'), () => { throw new Error('network down') })
        const out = await drain(await send())
        expect(out.error?.message).toBe('network down')
        expect(out.last).toBe('A')
        expect(h.bodies).toHaveLength(2)
    })

    test('T21 a follow-up refused once and then accepted goes on', async () => {
        answer(toolRound([lookup('a')], 'A'), () => refused('{}'), textRound('B'))
        const out = await drain(await send())
        expect(out.error).toBeNull()
        expect(out.last).toBe('A\n\nB')
        expect(m.callTool).toHaveBeenCalledTimes(1)
    })

    const rejected = () => refused('{"error":{"message":"bad key"}}', 401)

    test('T22 a refused first request on OpenAI shows the message and is not repeated', async () => {
        answer(rejected)
        const result = await send()
        expect(result).toMatchObject({ type: 'fail', result: httpError('bad key') })
        expect(h.bodies).toHaveLength(1)
    })

    test.each([
        ['another host', { customURL: OTHER_HOST }],
        ['the option unset', { liveRunStream: false }],
    ])('guard: T22 %s keeps the raw body', async (_name, extra) => {
        answer(rejected)
        const result = await send(extra)
        expect(result).toMatchObject({ type: 'fail', result: '{"error":{"message":"bad key"}}' })
    })

    test('a stream error fails the reply without the option too, with its text kept', async () => {
        answer(role + text('Half') + routedFailure + DONE)
        const out = await drain(await send({ liveRunStream: false }))
        expect(out.error?.message).toBe(httpError('boom'))
        expect(out.last).toBe('Half')
    })

    test('without the option, an error after a tool round fails the reply and keeps the text of both rounds', async () => {
        answer(toolRound([lookup('a')], 'A'), role + text('B') + routedFailure + DONE)
        const out = await drain(await send({ liveRunStream: false }))
        expect(out.error?.message).toBe(httpError('boom'))
        expect(out.last).toBe('A\n\n\n\nB')
        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(h.bodies).toHaveLength(2)
    })

    test.each([
        ['without the option', { liveRunStream: false }],
        ['on another host', { customURL: OTHER_HOST }],
    ])('guard: T23 %s a refused follow-up alerts and closes', async (_name, extra) => {
        answer(toolRound([lookup('a')], 'A'), () => refused('{"error":{"message":"no quota"}}'))
        const out = await drain(await send(extra))
        expect(out.error).toBeNull()
        expect(h.alerts).toEqual(['Failed to fetch model response after tool execution'])
    })

    test('guard: T26 the round cap ends with the text of the last round kept', async () => {
        const loop = newToolLoop(null)
        loop.maxRounds = 1
        answer(toolRound([lookup('a')], 'A'), toolRound([lookup('b')], 'B'))
        const out = await drain(await send({ toolLoop: loop }))
        expect(out.error?.message).toBe(capTextFor(loop))
        expect(out.error?.message).not.toContain('25')
        expect(out.last.startsWith('A')).toBe(true)
        expect(out.last.endsWith('B')).toBe(true)
        expect(m.callTool).toHaveBeenCalledTimes(1)
    })

    test('guard: T26 five failed calls in a row end with the text kept', async () => {
        const loop = newToolLoop(null)
        loop.maxConsecutiveErrors = 5
        m.callTool.mockImplementation(async () => {
            reportToolStep(loop, 'lookup', {}, 'error')
            return [{ type: 'text', text: 'failed' }]
        })
        answer(toolRound([1, 2, 3, 4, 5, 6].map((n) => lookup(`c${n}`)), 'A'), textRound('later'))
        const out = await drain(await send({ toolLoop: loop }))
        expect(out.error).not.toBeNull()
        expect(out.last).toBe('A')
        expect(m.callTool).toHaveBeenCalledTimes(5)
        expect(h.bodies).toHaveLength(1)
    })
})

describe('text already shown and the round mark', () => {
    const threeRounds = () => answer(toolRound([lookup('a')], 'A'), toolRound([lookup('b')], 'B'), textRound('C'))

    test('T31 with the option every chunk starts the next one and rounds are one empty line apart', async () => {
        threeRounds()
        const out = await drain(await send())
        const texts = out.chunks.map((chunk) => chunk['0'])
        for (let i = 1; i < texts.length; i++) {
            expect(texts[i].startsWith(texts[i - 1])).toBe(true)
        }
        expect(out.last).toBe('A\n\nB\n\nC')
    })

    test('T31 with the option marks stay in the text already shown', async () => {
        threeRounds()
        const out = await drain(await send({ rememberToolUsage: true }))
        const texts = out.chunks.map((chunk) => chunk['0'])
        for (let i = 1; i < texts.length; i++) {
            expect(texts[i].startsWith(texts[i - 1])).toBe(true)
        }
    })

    test.each([
        [false, ['A', 'A\n\n', 'A\n\n\n\nB', 'A\n\nB\n\n', 'A\n\nB\n\n\n\nC']],
        [true, ['A', 'A\n\n<tool_call>mark</tool_call>\n\n', 'A\n\n<tool_call>mark</tool_call>\n\n\n\nB', 'A\n\n<tool_call>mark</tool_call>\n\nB\n\n<tool_call>mark</tool_call>\n\n', 'A\n\n<tool_call>mark</tool_call>\n\nB\n\n<tool_call>mark</tool_call>\n\n\n\nC']],
    ])('guard: T31 without the option the joins are unchanged (marks: %s)', async (marks, expected) => {
        threeRounds()
        const out = await drain(await send({ liveRunStream: false, rememberToolUsage: marks }))
        const texts = out.chunks.map((chunk) => chunk['0']).filter((value, i, all) => i === 0 || value !== all[i - 1])
        expect(texts).toEqual(expected)
    })

    test('guard: S-T5: with the option and remembered calls every chunk extends the one before and stays marked until the next text', async () => {
        m.encodeToolCall.mockImplementation(async (call: { call: { id: string } }) => `<tool_call>${call.call.id}</tool_call>\n\n`)
        answer(toolRound([lookup('a'), lookup('b')], 'A'), textRound('C'))
        const out = await drain(await send({ rememberToolUsage: true }))
        const texts = out.chunks.map((chunk) => chunk['0'])
        for (let i = 1; i < texts.length; i++) {
            expect(texts[i].startsWith(texts[i - 1])).toBe(true)
        }
        const first = out.chunks.findIndex((chunk) => chunk[MARK] !== undefined)
        const resumed = out.chunks.findIndex((chunk) => chunk['0'].endsWith('C'))
        expect(first).toBeGreaterThan(-1)
        expect(resumed).toBeGreaterThan(first + 1)
        expect(out.chunks.slice(first, resumed).every((chunk) => chunk[MARK] !== undefined)).toBe(true)
        expect(out.last).toBe('A\n\n<tool_call>a</tool_call>\n\n\n\n<tool_call>b</tool_call>\n\n\n\nC')
    })

    test('T36 marks stand from the call until the next text', async () => {
        answer(toolRound([lookup('a')], 'A'), () => sseParts([role, finish('stop'), text('B'), DONE]))
        const out = await drain(await send())
        const seen = out.chunks.map((chunk) => [chunk['0'], chunk[MARK] !== undefined])
        const first = seen.findIndex(([, marked]) => marked)
        expect(seen[first][0]).toBe('A')
        const after = seen.slice(first)
        const resumed = after.findIndex(([value]) => (value as string).endsWith('B'))
        expect(resumed).toBeGreaterThan(1)
        expect(after.slice(0, resumed).every(([, marked]) => marked)).toBe(true)
        expect(after.slice(resumed).every(([, marked]) => !marked)).toBe(true)
        expect(after.some(([value]) => value === 'A\n\n')).toBe(true)
    })

    test('T36 the follow-up chunks without text are marked', async () => {
        const next = held('')
        answer(toolRound([lookup('a')], 'A'), () => next.response)
        const reader = readerOf(await send())
        const seen: Chunk[] = []
        while (!seen.some((chunk) => chunk['0'] === 'A\n\n')) {
            seen.push((await reader.read()).value as Chunk)
        }
        expect(seen.at(-1)?.[MARK]).toBeDefined()
        await reader.cancel()
    })

    test('T36 a round with an unknown tool only is marked', async () => {
        answer(toolRound([{ id: 'x', name: 'nothing', args: '{}' }], 'A'), textRound('B'))
        const out = await drain(await send())
        expect(out.chunks.some((chunk) => chunk[MARK] !== undefined)).toBe(true)
    })

    test.each([
        ['without the option', { liveRunStream: false }, () => threeRounds()],
        ['in a reply without calls', {}, () => answer(textRound('A'))],
        ['in a round refused by the cap', { toolLoop: 'capped' }, () => answer(toolRound([lookup('a')], 'A'))],
    ])('guard: T36 no mark %s', async (_name, extra, setup) => {
        setup()
        const options: Record<string, unknown> = { ...extra }
        if (options.toolLoop === 'capped') {
            const loop = newToolLoop(null)
            loop.capped = true
            options.toolLoop = loop
        }
        const out = await drain(await send(options))
        expect(out.chunks.every((chunk) => chunk[MARK] === undefined)).toBe(true)
    })
})
