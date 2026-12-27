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
import { absorbLegacyForTest } from '../../connections/tests/legacyFixture'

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
    /** With it on, no token count ever settles. */
    hang: false,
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
    ChatTokenizer: class { constructor(_a: number, _b: string) {} async tokenizeChat(chat: { content: string }) { return h.hang ? new Promise<number>(() => {}) : chat.content.length } },
    tokenize: vi.fn(async (s: string) => h.hang ? new Promise<number>(() => {}) : (s?.length ?? 0)), tokenizeNum: vi.fn(async () => [] as number[]),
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
        ['another host without tools', { customURL: OTHER_HOST, tools: [] }],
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

    test('guard: T23 without the option a refused follow-up alerts and closes', async () => {
        answer(toolRound([lookup('a')], 'A'), () => refused('{"error":{"message":"no quota"}}'))
        const out = await drain(await send({ liveRunStream: false }))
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

const delta = (value: Record<string, unknown>) => line({ ...base, choices: [{ index: 0, delta: value, finish_reason: null }] })
/** A call as one whole piece without `index`, as some servers send it. */
const whole = (id: string | null, args = '{"q":1}') => delta({ tool_calls: [{ ...(id === null ? {} : { id }), type: 'function', function: { name: 'lookup', arguments: args } }] })
const roundOf = (...pieces: string[]) => role + pieces.join('') + finish('tool_calls') + DONE

const assistantMessage = (index: number) => sent(index).messages.find((message) => message.tool_calls) as unknown as Record<string, unknown>
const callOf = (id: string | null, args = '{"q":1}') => ({ id, type: 'function', function: { name: 'lookup', arguments: args } })

/** Sets the app database to the route of a request. */
function route(model: string, extra: Record<string, unknown> = {}) {
    Object.assign(DBState.db, { aiModel: model, subModel: model, ...extra })
    absorbLegacyForTest(DBState.db)
}
const openRouter = () => route('openrouter', { openrouterKey: 'k', openrouterRequestModel: 'anthropic/claude-sonnet-4' })
const custom = () => route('reverse_proxy', { forceReplaceUrl: OTHER_HOST, proxyKey: 'k', customProxyRequestModel: 'm', proxyRequestModel: 'm', customAPIFormat: 0 })
const deepseek = (thinking = 'disabled', flash = 'deepseek-v4-flash') => route(flash, { OaiCompAPIKeys: { deepseek: 'k' }, deepseekThinkingType: thinking })

/** The follow-up to OpenAI's own host after one tool round, byte for byte. */
const OPENAI_FOLLOW_UP = '{"model":"gpt-4o","messages":[{"role":"user","content":"hi"},{"role":"assistant","content":"Half","tool_calls":[{"id":"a","type":"function","function":{"name":"lookup","arguments":"{\\"q\\":1}"}}]},{"role":"tool","content":"tool-out","tool_call_id":"a"}],"max_tokens":100,"stream":true,"temperature":0.8,"frequency_penalty":null,"presence_penalty":null,"tools":[{"type":"function","function":{"name":"lookup","description":"d","parameters":{"type":"object","properties":{"q":{"type":"number"}}}}}],"stream_options":{"include_usage":true}}'

describe('the follow-up sends back what the server sent', () => {
    const DETAIL = (value: Record<string, unknown>) => delta({ reasoning_details: [{ ...value, index: 0 }] })

    test('reasoning and reasoning_details go back as received, pieces joined and encrypted entries apart', async () => {
        openRouter()
        answer(roundOf(
            delta({ reasoning: 'Thin' }), delta({ reasoning: 'king' }),
            DETAIL({ type: 'reasoning.text', text: 'The ', format: 'anthropic-claude-v1' }),
            DETAIL({ type: 'reasoning.text', text: 'The end.' }),
            DETAIL({ type: 'reasoning.text', signature: 'sig-1' }),
            DETAIL({ type: 'reasoning.text', text: 'Again' }),
            DETAIL({ type: 'reasoning.summary', summary: 'Sum ' }),
            DETAIL({ type: 'reasoning.summary', summary: 'mary' }),
            DETAIL({ type: 'reasoning.encrypted', data: 'AAA' }),
            DETAIL({ type: 'reasoning.encrypted', data: 'BBB' }),
            text('Answer.'), calls([lookup('a')]),
        ), textRound('Done'))
        const out = await drain(await send())
        expect(out.error).toBeNull()
        expect(assistantMessage(1)).toEqual({
            role: 'assistant',
            content: 'Answer.',
            tool_calls: [callOf('a')],
            reasoning: 'Thinking',
            reasoning_details: [
                { type: 'reasoning.text', text: 'The The end.', format: 'anthropic-claude-v1', signature: 'sig-1', index: 0 },
                { type: 'reasoning.text', text: 'Again', index: 0 },
                { type: 'reasoning.summary', summary: 'Sum mary', index: 0 },
                { type: 'reasoning.encrypted', data: 'AAA', index: 0 },
                { type: 'reasoning.encrypted', data: 'BBB', index: 0 },
            ],
        })
    })

    test('each call keeps its own extra members, in the call and in the function', async () => {
        openRouter()
        const piece = (index: number, id: string, signature: string) => delta({
            tool_calls: [{ index, id, type: 'function', extra_content: { google: { thought_signature: signature } }, function: { name: 'lookup', arguments: '{"q":1}', thought: signature } }],
        })
        answer(roundOf(piece(0, 'a', 's1'), piece(1, 'b', 's2')), textRound('Done'))
        await drain(await send())
        expect(assistantCalls(1)).toEqual([
            { id: 'a', type: 'function', function: { name: 'lookup', arguments: '{"q":1}', thought: 's1' }, extra_content: { google: { thought_signature: 's1' } } },
            { id: 'b', type: 'function', function: { name: 'lookup', arguments: '{"q":1}', thought: 's2' }, extra_content: { google: { thought_signature: 's2' } } },
        ])
    })

    test.each([
        ['a Custom server with reasoning_content', custom, [delta({ reasoning_content: 'why' }), text('Answer.')], { content: 'Answer.', reasoning_content: 'why' }],
        ['a Custom server with reasoning', custom, [delta({ reasoning: 'why' }), text('Answer.')], { content: 'Answer.', reasoning: 'why' }],
        ['thoughts written as <think> in the text', () => deepseek('enabled'), [text('<think>why</think>'), text('Answer.')], { content: '<think>why</think>Answer.' }],
        ['an empty reasoning member', () => deepseek('enabled'), [delta({ reasoning_content: '' }), text('Answer.')], { content: 'Answer.', reasoning_content: '' }],
        ['guard: DeepSeek thoughts in reasoning_content', () => deepseek('enabled'), [delta({ reasoning_content: 'why' }), text('Answer.')], { content: 'Answer.', reasoning_content: 'why' }],
    ] as Array<[string, () => void, string[], Record<string, unknown>]>)('%s goes back as sent', async (_name, setup, pieces, expected) => {
        setup()
        answer(roundOf(...pieces, calls([lookup('a')])), textRound('Done'))
        await drain(await send())
        expect(assistantMessage(1)).toEqual({ role: 'assistant', tool_calls: [callOf('a')], ...expected })
    })

    test.each([true, false])('a round that only calls a tool runs it with the DeepSeek flag, live run %s', async (liveRunStream) => {
        deepseek()
        answer(roundOf(calls([lookup('a')])), textRound('Done'))
        const out = await drain(await send({ liveRunStream }))
        expect(out.error).toBeNull()
        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(h.bodies).toHaveLength(2)
        expect(out.last).toBe(liveRunStream ? 'Done' : 'Done')
    })

    test('guard: the follow-up to OpenAI is the same bytes, live and in a normal chat', async () => {
        for (const liveRunStream of [true, false]) {
            h.bodies.length = 0
            answer(toolRound([lookup('a')], 'Half'), textRound('Done'))
            await drain(await send({ liveRunStream }))
            expect(h.bodies[1]).toBe(OPENAI_FOLLOW_UP)
        }
    })

    test('a normal chat with a JSON extraction sends the raw text back and runs the tool', async () => {
        DBState.db.jsonSchemaEnabled = true
        DBState.db.jsonSchema = 'interface Schema { k: string }'
        answer(toolRound([lookup('a')], '{"k":"v"}'), textRound('{"k":"done"}'))
        await drain(await send({ liveRunStream: false, extractJson: 'k' }))
        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(assistantMessage(1).content).toBe('{"k":"v"}')
    })
})

describe('calls without index', () => {
    test('two whole calls with ids run as two calls, each with its own answer', async () => {
        custom()
        answer(roundOf(whole('a'), whole('b', '{"q":2}')), textRound('Done'))
        await drain(await send())
        expect(m.callTool.mock.calls.map((call) => call[1])).toEqual([{ q: 1 }, { q: 2 }])
        expect(assistantCalls(1)).toEqual([callOf('a'), callOf('b', '{"q":2}')])
        expect(answers(1).map((message) => message.tool_call_id)).toEqual(['a', 'b'])
    })

    test.each([['no id', null], ['an empty id', '']] as Array<[string, string | null]>)('two whole calls with %s stay two calls', async (_name, id) => {
        custom()
        answer(roundOf(whole(id), whole(id, '{"q":2}')), textRound('Done'))
        await drain(await send())
        expect(m.callTool.mock.calls.map((call) => call[1])).toEqual([{ q: 1 }, { q: 2 }])
        expect(answers(1)).toHaveLength(2)
    })

    test('a whole call sent twice with its id is one call', async () => {
        custom()
        answer(roundOf(whole('a'), whole('a')), textRound('Done'))
        await drain(await send())
        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(m.callTool.mock.calls[0][1]).toEqual({ q: 1 })
        expect(assistantCalls(1)).toEqual([callOf('a')])
    })

    test.each([
        ['the same id and name', delta({ tool_calls: [{ id: 'a', function: { name: 'lookup', arguments: '1}' } }] })],
        ['no id and no name', delta({ tool_calls: [{ function: { arguments: '1}' } }] })],
    ])('guard: later pieces with %s join the call', async (_name, later) => {
        custom()
        answer(roundOf(delta({ tool_calls: [{ id: 'a', type: 'function', function: { name: 'lookup', arguments: '{"q":' } }] }), later), textRound('Done'))
        await drain(await send())
        expect(assistantCalls(1)).toEqual([callOf('a')])
        expect(m.callTool).toHaveBeenCalledTimes(1)
    })
})

describe('a refusal on another server, in a reply that offers tools', () => {
    test('a refused follow-up fails the reply with the server message, keeps its text and runs the tool once', async () => {
        custom()
        answer(toolRound([lookup('a')], 'A'), () => refused('{"error":{"message":"no quota"}}'))
        const out = await drain(await send())
        expect(out.error?.message).toBe(httpError('no quota'))
        expect(out.last).toBe('A')
        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(h.alerts).toEqual([])
    })

    test('a refused first request with tools shows the server message', async () => {
        custom()
        answer(() => refused('{"error":{"message":"bad key"}}', 401))
        expect(await send()).toMatchObject({ type: 'fail', result: httpError('bad key') })
    })
})

/** A tool round and a text round whose server reports no usage. */
const silentToolRound = (list: Call[], said: string) => role + text(said) + calls(list) + finish('tool_calls') + DONE
const silentTextRound = (said: string) => role + text(said) + finish('stop') + DONE
/** A prompt of 400 characters, which the tokenizer mock counts as 400 tokens. */
const LONG_PROMPT = [{ role: 'user', content: 'x'.repeat(400) }]
type Entry = { reported: unknown, estimated: unknown, firstPrompt?: number }

describe('the estimate of a reply whose server reports no usage', () => {
    const entries: Entry[] = []
    const live = (extra: Record<string, unknown> = {}) => send({ formated: LONG_PROMPT.map((chat) => ({ ...chat })), usageSink: (entry: Entry) => { entries.push(entry) }, ...extra })
    const settled = async (expected: Record<string, unknown>) => {
        await vi.waitFor(() => expect(entries).toHaveLength(1))
        await tick()
        expect(entries).toEqual([expect.objectContaining(expected)])
    }
    const estimate = (input: number, output: number) => ({ reported: null, estimated: { input, output }, firstPrompt: 400 })
    const two = () => [silentToolRound([lookup('a')], 'A'), silentToolRound([lookup('b')], 'B'), silentTextRound('C')]
    /** Reads on without waiting, so that the reply is pulled while the test holds a tool or a text. */
    const pump = (reader: ReadableStreamDefaultReader<Chunk>) => {
        const seen: string[] = []
        const done = (async () => {
            for (;;) {
                const { done, value } = await reader.read()
                if (done) return
                seen.push(value['0'])
            }
        })().catch(() => {})
        return { seen, done }
    }

    beforeEach(() => {
        entries.length = 0
        custom()
        h.hang = false
    })

    test('the running sum of all requests arrives before each round\'s first tool, without waiting for the tokenizer', async () => {
        h.hang = true
        const order: unknown[] = []
        m.callTool.mockImplementation(async () => { order.push('tool'); return [{ type: 'text', text: 'tool-out' }] })
        answer(...two())
        const out = await drain(await live({ usageProgress: (soFar: unknown, estimated?: boolean) => { order.push([soFar, estimated]) } }))
        expect(out.error).toBeNull()
        expect(h.bodies).toHaveLength(3)
        expect(order).toEqual([
            [{ input: 100, output: 4, cacheRead: 0, cacheWrite: 0 }, true], 'tool',
            [{ input: 100 + 106, output: 8, cacheRead: 0, cacheWrite: 0 }, true], 'tool',
        ])
    }, 10_000)

    test('a finished reply counts every request once', async () => {
        answer(...two())
        await drain(await live())
        await settled(estimate(400 + 422 + 444, 14 + 14 + 1))
    })

    test('a Stop during a tool counts the finished requests and no open one', async () => {
        const controller = new AbortController()
        const tool = gate()
        m.callTool.mockResolvedValueOnce([{ type: 'text', text: 'tool-out' }]).mockImplementation(async () => { await tool.promise; return [{ type: 'text', text: 'tool-out' }] })
        answer(...two())
        const reader = readerOf(await send({ formated: [...LONG_PROMPT], usageSink: (entry: Entry) => { entries.push(entry) } }, controller.signal))
        const read = pump(reader)
        await vi.waitFor(() => expect(m.callTool).toHaveBeenCalledTimes(2))
        await vi.waitFor(() => expect(read.seen.at(-1)).toBe('A\n\nB'))
        controller.abort()
        const cancelled = reader.cancel()
        tool.release()
        await cancelled
        await settled(estimate(400 + 422, 14 + 14))
    })

    test('a Stop in the last text counts its request too', async () => {
        const next = held(role + text('C'))
        answer(silentToolRound([lookup('a')], 'A'), () => next.response)
        const reader = readerOf(await live())
        const read = pump(reader)
        await vi.waitFor(() => expect(read.seen.at(-1)).toBe('A\n\nC'))
        await reader.cancel()
        await settled(estimate(400 + 422, 14 + 1))
    })

    test.each([
        ['a refused follow-up', () => refused('{"error":{"message":"no quota"}}')],
        ['a server error in the last text', () => sse(role + text('C') + failure)],
    ])('%s records the finished rounds only', async (_name, reply) => {
        DBState.db.requestRetrys = 0
        answer(silentToolRound([lookup('a')], 'A'), reply)
        const out = await drain(await live())
        expect(out.error).not.toBeNull()
        await settled(estimate(400, 14))
    })

    test('guard: reported usage is recorded alone', async () => {
        answer(toolRound([lookup('a')], 'A'), textRound('C'))
        await drain(await live())
        await settled({ reported: { input: 14, output: 6, cacheRead: 0, cacheWrite: 0 }, estimated: null })
    })

    test.each([
        ['a normal chat with a tool round', false, () => answer(silentToolRound([lookup('a')], 'A'), silentTextRound('C')), 6],
        ['a live reply without tools', true, () => answer(silentTextRound('C')), 1],
    ] as Array<[string, boolean, () => void, number]>)('guard: %s keeps the first prompt and the visible text', async (_name, liveRunStream, arrange, output) => {
        arrange()
        await drain(await live({ liveRunStream }))
        await settled({ reported: null, estimated: { input: 400, output } })
        expect(entries[0].firstPrompt).toBeUndefined()
    })
})
