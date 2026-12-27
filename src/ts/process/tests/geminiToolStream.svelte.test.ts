/**
 * The Gemini tool loop, streamed and whole: what goes back to the model after a round, one answer per call, the text of a
 * streamed reply, its `cancel()`, its failures, and the rule for a reply without any text.
 *
 * Drives the real `requestChatDataMain` and `google.ts` with the real stream reader. The network (`fetchNative`), the tool
 * path (`callTool`), the tokenizer, the platform packages and the reply-record functions are fakes, so nothing here says
 * anything about a native backend or a real Gemini server. Response bodies follow the shape of Google's stream.
 *
 * Tests whose title starts with `guard:` pass with or without the change and pin behaviour that must be preserved.
 */
import { describe, test, expect, vi, beforeAll, beforeEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'
import '../../polyfill'
import { language } from '../../../lang'
import { fillLang } from '../../../lang/fill'

//#region module mocks

type Part = { text?: string, thought?: boolean, thoughtSignature?: string, functionCall?: { name: string, args?: unknown, id?: string }, functionResponse?: { name: string, id?: string, response: unknown } }
type Sent = { contents: Array<{ role?: string, parts: Part[] }> }

const h = vi.hoisted(() => ({
    bodies: [] as string[],
    urls: [] as string[],
    /** The answer to request number `index`. */
    responder: null as null | ((index: number, signal: AbortSignal | null | undefined) => unknown),
    alerts: [] as string[],
    log: [] as string[],
    owner: null as null | { key: string },
    retired: [] as string[],
    interceptors: [] as Array<{ id: string, callback: (body: unknown, type: string) => Promise<unknown> }>,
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
    endOwnedRead: vi.fn(),
    retireOwnedStream: vi.fn(async (key: string) => { h.retired.push(key); return 'consumed' }),
}))

vi.mock('../../stores.svelte', () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''), bodyIntercepterStore: h.interceptors,
    }
})

vi.mock('../../alert', () => ({
    alertError: vi.fn((message: string) => { h.alerts.push(message) }), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(),
}))

vi.mock('../../globalApi.svelte', () => ({
    fetchNative: vi.fn(async (url: string, options: { body: string, signal?: AbortSignal | null }) => {
        const index = h.bodies.length
        h.bodies.push(options.body)
        h.urls.push(url)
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
    saveInlayedSignature: vi.fn(async () => ''), setInlayAsset: vi.fn(),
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
let newToolLoop: typeof import('../request/toolLoop').newToolLoop
let DBState: { db: Database }

beforeAll(async () => {
    requestChatDataMain = (await import('../request/request')).requestChatDataMain as never
    newToolLoop = (await import('../request/toolLoop')).newToolLoop
    DBState = (await import('../../stores.svelte')).DBState as unknown as { db: Database }
}, 60000)

const MARK = '__tool_round'
const REASON = '__finish_reason'
const TOOLS = [{ name: 'lookup', description: 'd', inputSchema: { type: 'object', properties: { q: { type: 'number' } } }, mcpURL: 'https://u.test/mcp' }]

function setDb(extra: Record<string, unknown> = {}): void {
    DBState.db = {
        characters: [], enabledModules: [], modules: [], templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 2, banCharacterset: [],
        aiModel: 'gemini-3.8-flash', subModel: 'gemini-3.8-flash', maxResponse: 100, temperature: 80, maxContext: 4000, username: 'User',
        personas: [{ id: 'p', name: 'Persona', personaPrompt: '', icon: '' }], selectedPersona: 0,
        seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, customModels: [], additionalParams: [],
        cipherChat: false, useStreaming: true, google: { accessToken: 'k' }, useInstructPrompt: false,
        simplifiedToolUse: false, streamGeminiThoughts: false,
        ...extra,
    } as unknown as Database
}

beforeEach(() => {
    h.bodies.length = 0
    h.urls.length = 0
    h.responder = null
    h.alerts.length = 0
    h.log.length = 0
    h.owner = null
    h.retired.length = 0
    h.interceptors.length = 0
    m.callTool.mockReset()
    m.callTool.mockResolvedValue([{ type: 'text', text: 'tool-out' }])
    m.encodeToolCall.mockReset()
    m.encodeToolCall.mockImplementation(async (call: { call: { id?: string } }) => markOf(call.call.id ?? ''))
    setDb()
})

const markOf = (id: string) => `<tool_call>${id}</tool_call>\n\n`

const usageMetadata = { promptTokenCount: 3, candidatesTokenCount: 4, totalTokenCount: 7 }
type Fields = { finishReason?: string, finishMessage?: string, promptFeedback?: object, usageOnly?: boolean }
const payload = (parts: Part[] | null, fields: Fields = {}) => ({
    ...(fields.promptFeedback ? { promptFeedback: fields.promptFeedback } : {}),
    ...(fields.usageOnly ? {} : {
        candidates: [{
            ...(parts === null ? {} : { content: { role: 'model', parts } }),
            ...(fields.finishReason ? { finishReason: fields.finishReason } : {}),
            ...(fields.finishMessage ? { finishMessage: fields.finishMessage } : {}),
        }],
    }),
    usageMetadata,
    modelVersion: 'gemini-3.8-flash',
})
const event = (parts: Part[] | null, fields: Fields = {}) => `data: ${JSON.stringify(payload(parts, fields))}\n\n`
const usageEvent = () => event(null, { usageOnly: true })
const errorEvent = (message = 'The model is overloaded.') => `data: ${JSON.stringify({ error: { code: 503, message, status: 'UNAVAILABLE' } })}\n\n`
const bareError = (message = 'The model is overloaded.') => JSON.stringify({ error: { code: 503, message, status: 'UNAVAILABLE' } }, null, 2) + '\n'

const T = (text: string): Part => ({ text, thought: true })
const X = (text: string): Part => ({ text })
const C = (id: string, extra: Part = {}): Part => ({ functionCall: { name: 'lookup', args: { q: 1 }, ...(id ? { id } : {}) }, ...extra })

const encoder = new TextEncoder()
/** A body that arrives in one network chunk per string. */
const sse = (...chunks: string[]) => ({
    status: 200,
    body: new ReadableStream<Uint8Array>({ start(c) { for (const chunk of chunks) c.enqueue(encoder.encode(chunk)); c.close() } }),
})
/** A body that sends `body` and then stays open; the test ends it, and `state.cancelled` says whether it was cancelled. */
function held(body: string, status = 200) {
    const state = { cancelled: false }
    let controller!: ReadableStreamDefaultController<Uint8Array>
    return {
        state,
        close: () => controller.close(),
        response: {
            status,
            body: new ReadableStream<Uint8Array>({
                start(c) { controller = c; if (body) c.enqueue(encoder.encode(body)) },
                cancel() { state.cancelled = true },
            }),
        },
    }
}
const refused = (body: string, status = 500) => ({
    status,
    body: new ReadableStream<Uint8Array>({ start(c) { if (body) c.enqueue(encoder.encode(body)); c.close() } }),
})
/** The answer to a request for a whole reply. */
const whole = (parts: Part[]) => new Response(JSON.stringify(payload(parts, { finishReason: 'STOP' })), { status: 200 })

/** Request number n gets `replies[n]`; the last one repeats. A string is one stream body, made fresh for each request. */
function answer(...replies: Array<(() => unknown) | string>) {
    h.responder = (index) => {
        const reply = replies[Math.min(index, replies.length - 1)]
        return typeof reply === 'string' ? sse(reply) : reply()
    }
}

async function send(extra: Record<string, unknown> = {}, signal: AbortSignal | null = null): Promise<Result> {
    return requestChatDataMain({
        formated: [{ role: 'user', content: 'hi' }], bias: {}, useStreaming: true, noMultiGen: true, tools: TOOLS, rememberToolUsage: true, ...extra,
    }, 'model', signal)
}
const live = (extra: Record<string, unknown> = {}, signal: AbortSignal | null = null) => send({ liveRunStream: true, ...extra }, signal)

const readerOf = (result: Result) => {
    expect(result.type, String(result.result)).toBe('streaming')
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
/** The model turns and the answer turns of a request, in order. */
const modelTurns = (index: number) => sent(index).contents.filter((content) => content.role === 'model').map((content) => content.parts)
const answerTurns = (index: number) => sent(index).contents.filter((content) => content.role === undefined).map((content) => content.parts)
const tick = () => new Promise((resolve) => setTimeout(resolve, 5))
const gate = () => {
    let release!: () => void
    const promise = new Promise<void>((resolve) => { release = resolve })
    return { promise, release }
}
const httpError = (message: string) => language.errors.httpError + message
const emptyMessage = (ending: object) => fillLang(language.errors.googleEmptyResponse, { response: JSON.stringify(ending) })

/** The calls of the plugin hook, in order. */
function hooks(): Array<Record<string, unknown>> {
    const seen: Array<Record<string, unknown>> = []
    h.interceptors.push({ id: 'spy', callback: async (body, type) => { if (type === 'meta_gemini_stream') seen.push(body as Record<string, unknown>); return body } })
    return seen
}

//#endregion

const ROUND_PARTS = [
    T('I should look.'),
    X('Alpha. '),
    X('Beta.'),
    { ...C('call-1'), thoughtSignature: 'sig-one' },
    { text: '', thoughtSignature: 'sig-empty' },
    { ...C('call-2'), thoughtSignature: 'sig-two' },
] satisfies Part[]

describe('what goes back to the model', () => {
    test('T7 (RR) streamed, every part is sent back as it was received, in order', async () => {
        const body = event(ROUND_PARTS.slice(0, 2)) + event(ROUND_PARTS.slice(2, 4)) + event(ROUND_PARTS.slice(4))
        const cut = body.indexOf('sig-one') + 3
        answer(() => sse(body.slice(0, cut), body.slice(cut)), event([X('Done')], { finishReason: 'STOP' }))

        const out = await drain(await send())

        expect(out.error).toBeNull()
        expect(modelTurns(1)).toEqual([ROUND_PARTS])
    })

    test('T8 (RR) with streaming off, every part is sent back as it was received, in order', async () => {
        answer(() => whole(ROUND_PARTS), () => whole([X('Done')]))

        const result = await send({ useStreaming: false })

        expect(result.type, String(result.result)).toBe('success')
        expect(modelTurns(1)).toEqual([ROUND_PARTS])
    })

    test.each([
        ['with no line end at all', []],
        ['with its line end in the next read', ['\n\n']],
    ])('T9 (RR) a call in a last event %s runs once and is sent once', async (_name, rest) => {
        answer(() => sse(`data: ${JSON.stringify(payload([C('call-9')]))}`, ...rest), event([X('Done')], { finishReason: 'STOP' }))

        const out = await drain(await send())

        expect(out.error).toBeNull()
        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(h.bodies).toHaveLength(2)
        expect(modelTurns(1)).toEqual([[C('call-9')]])
        expect(answerTurns(1)).toHaveLength(1)
    })

    test.each([true, false])('T10 (RR) one answer per call, with its id if one came, streaming %s', async (useStreaming) => {
        const calls = [C('call-1'), C(''), { functionCall: { name: 'missing', args: {}, id: 'call-3' } } as Part, C('call-4')]
        m.callTool
            .mockResolvedValueOnce([{ type: 'text', text: '{"a":1}' }, { type: 'text', text: 'plain' }])
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([{ type: 'text', text: 'last' }])
        if (useStreaming) {
            answer(event(calls), event([X('Done')], { finishReason: 'STOP' }))
            await drain(await send())
        }
        else {
            answer(() => whole(calls), () => whole([X('Done')]))
            await send({ useStreaming: false })
        }

        const [answers] = answerTurns(1)
        expect(answers).toStrictEqual([
            { functionResponse: { name: 'lookup', id: 'call-1', response: { data: [{ a: 1 }, 'plain'] } } },
            { functionResponse: { name: 'lookup', response: { data: 'No response from tool.' } } },
            { functionResponse: { name: 'missing', id: 'call-3', response: { data: 'Tool missing not found.' } } },
            { functionResponse: { name: 'lookup', id: 'call-4', response: { data: 'last' } } },
        ])
    })

    test.each([true, false])('T11 (RR) "Simplified tool usage" sends the call parts only, with signature and id, streaming %s', async (useStreaming) => {
        setDb({ simplifiedToolUse: true })
        const parts = [T('t'), X('text'), { ...C('call-1'), thoughtSignature: 'sig-one' }, { ...C('call-2'), thoughtSignature: 'sig-two' }]
        if (useStreaming) {
            answer(event(parts), event([X('Done')], { finishReason: 'STOP' }))
            await drain(await send())
        }
        else {
            answer(() => whole(parts), () => whole([X('Done')]))
            await send({ useStreaming: false })
        }

        expect(modelTurns(1)).toStrictEqual([[parts[2], parts[3]]])
    })

    test('T12 (RR) the third request holds both model turns and both answers in order', async () => {
        const first = [T('one'), { ...C('call-1'), thoughtSignature: 's1' }]
        const second = [X('two'), { ...C('call-2'), thoughtSignature: 's2' }]
        answer(event(first), event(second), event([X('Done')], { finishReason: 'STOP' }))

        await drain(await send())

        expect(modelTurns(2)).toEqual([first, second])
        expect(answerTurns(2).map((parts) => parts[0].functionResponse?.id)).toEqual(['call-1', 'call-2'])
    })
})

describe('a server error in the stream', () => {
    test.each([true, false])('T13 (RR) in round 1 beside a call: the text, then the message, and no tool, liveRunStream %s', async (liveRunStream) => {
        const seen = hooks()
        answer(event([X('Half'), C('call-1')]) + errorEvent())

        const out = await drain(await send({ liveRunStream }))

        expect(out.error?.message).toBe(httpError('The model is overloaded.'))
        expect(out.chunks.at(-1)?.['0']).toBe('Half')
        expect(m.callTool).not.toHaveBeenCalled()
        expect(seen).toHaveLength(0)
        expect(h.bodies).toHaveLength(1)
    })

    test.each([
        ['a data line', errorEvent()],
        ['bare JSON', bareError()],
    ])('T14 (RR) in round 2, as %s: the text of both rounds is kept and the first tool ran once', async (_name, error) => {
        answer(event([X('One'), C('call-1')]), event([X('Two')]) + error)

        const out = await drain(await live())

        expect(out.error?.message).toBe(httpError('The model is overloaded.'))
        expect(out.last).toContain('One')
        expect(out.last).toContain('Two')
        expect(m.callTool).toHaveBeenCalledTimes(1)
    })
})

describe('text that is queued when the reply fails', () => {
    const brokenOff = () => ({
        status: 200,
        body: new ReadableStream<Uint8Array>({
            start(c) {
                c.enqueue(encoder.encode(event([X('Half')])))
                setTimeout(() => c.error(new Error('transport lost')), 5)
            },
        }),
    })
    const capped = () => {
        const toolLoop = newToolLoop(null)
        toolLoop.maxRounds = 1
        return toolLoop
    }

    test.each<[string, () => void, () => Record<string, unknown>, string]>([
        ['a server error', () => answer(event([X('Half')]) + errorEvent()), () => ({}), 'Half'],
        ['a transport failure', () => answer(brokenOff), () => ({}), 'Half'],
        ['the round cap', () => answer(event([X('Half'), C('c1')])), () => ({ toolLoop: capped() }), 'Half'],
    ])('T14 (RR) %s reaches a reader that reads late after the text', async (_name, arrange, extra, kept) => {
        arrange()
        const reader = readerOf(await live({ rememberToolUsage: false, ...extra() }))
        await new Promise((resolve) => setTimeout(resolve, 60))
        let last = ''
        let failed = false
        try {
            for (;;) {
                const step = await reader.read()
                if (step.done) break
                last = step.value['0']
            }
        }
        catch (error) {
            failed = true
        }

        expect(failed).toBe(true)
        expect(last).toContain(kept)
    })
})

describe('the round limit of the turn', () => {
    test('a limit other than the default stops the reply after that many rounds, and the error names it', async () => {
        const toolLoop = newToolLoop(null)
        toolLoop.maxRounds = 3
        answer(event([X('One'), C('c1')]), event([X('Two'), C('c2')]), event([X('Three'), C('c3')]), event([X('Four'), C('c4')]))

        const out = await drain(await live({ toolLoop }))

        expect(out.error?.message).toBe(fillLang(language.errors.toolLoopLimit, { rounds: 3 }))
        expect(out.last).toContain('Four')
        expect(m.callTool).toHaveBeenCalledTimes(3)
        expect(h.bodies).toHaveLength(4)
    })
})

describe('a refused follow-up', () => {
    test.each([
        ['an object body', '{"error":{"message":"quota spent"}}', 'quota spent'],
        ['an array body', '[{"error":{"message":"quota spent"}}]', 'quota spent'],
        ['a plain body', 'upstream down', 'upstream down'],
        ['no body', '', 'HTTP 500'],
    ])('T15 (RR) with liveRunStream, %s: the reply fails with the server\'s text and keeps its own', async (_name, body, message) => {
        answer(event([X('Half'), C('call-1')]), () => refused(body))

        const out = await drain(await live())

        expect(out.error?.message).toBe(httpError(message))
        expect(out.last).toContain('Half')
        expect(h.alerts).toEqual([])
        expect(h.bodies).toHaveLength(1 + 3)
        expect(m.callTool).toHaveBeenCalledTimes(1)
    })

    test('guard: T16 without liveRunStream: the alert and a normal end', async () => {
        answer(event([X('Half'), C('call-1')]), () => refused('{"error":{"message":"quota spent"}}'))

        const out = await drain(await send())

        expect(out.error).toBeNull()
        expect(h.alerts).toEqual(['Failed to fetch model response after tool execution'])
    })
})

describe('the text of a live reply', () => {
    const block = (thought: string) => `<Thoughts>\n\n${thought}\n\n</Thoughts>\n\n`
    const round1 = `${block('T1')}A`
    const round2 = block('T2')

    test.each([
        ['marks on, each ending with a blank line', true, markOf],
        ['marks on, without one', true, (id: string) => `<tool_call>${id}</tool_call>`],
        ['marks off', false, markOf],
    ])('T17 (RR) %s', async (_name, remembered, markText) => {
        m.encodeToolCall.mockImplementation(async (call: { call: { id: string } }) => markText(call.call.id))
        answer(
            event([T('T1'), X('A'), C('c1')]),
            event([T('T2'), C('c2')]),
            event([C('c3')]),
            event([X('Z')], { finishReason: 'STOP' }),
        )
        const sep = (text: string) => text === '' || text.endsWith('\n\n') ? '' : '\n\n'
        const chunks: Array<[string, boolean]> = []
        let prefix = ''
        const round = (text: string, id: string, shown: boolean) => {
            chunks.push([prefix + text, shown])
            chunks.push([prefix + text, true])
            const before = prefix + text + sep(text)
            const marks = remembered ? markText(id) : ''
            if (remembered) {
                chunks.push([before + marks, true])
            }
            prefix = before + marks + sep(marks)
            chunks.push([prefix, true])
        }
        round(round1, 'c1', false)
        round(round2, 'c2', false)
        round('', 'c3', true)
        chunks.push([prefix + 'Z', false])

        const out = await drain(await live({ rememberToolUsage: remembered }))

        expect(out.error).toBeNull()
        expect(out.chunks.map((chunk) => [chunk['0'], chunk[MARK] === '1'])).toEqual(chunks)
    })
})

describe('cancel of the tool loop', () => {
    test('T19 (RR) abort and cancel during a tool settle after the step, and no later call or request starts', async () => {
        const controller = new AbortController()
        const tool = gate()
        m.callTool.mockImplementation(async () => {
            await tool.promise
            h.log.push('step')
            return [{ type: 'text', text: 'tool-out' }]
        })
        answer(event([X('Half'), C('c1'), C('c2')]), event([X('later')]))
        const reader = readerOf(await live({}, controller.signal))
        await vi.waitFor(() => expect(m.callTool).toHaveBeenCalledTimes(1))
        controller.abort()
        const cancelled = reader.cancel().then(() => { h.log.push('cancel') })
        await tick()
        tool.release()
        await cancelled
        await tick()

        expect(h.log).toEqual(['step', 'cancel'])
        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(m.encodeToolCall).not.toHaveBeenCalled()
        expect(h.bodies).toHaveLength(1)
    })

    test('T19 (RR) a cancel without an abort waits for the call and starts nothing more', async () => {
        const tool = gate()
        m.callTool.mockImplementation(async () => {
            await tool.promise
            h.log.push('step')
            return [{ type: 'text', text: 'tool-out' }]
        })
        answer(event([C('c1'), C('c2')]), event([X('later')]))
        const reader = readerOf(await live())
        await vi.waitFor(() => expect(m.callTool).toHaveBeenCalledTimes(1))
        const cancelled = reader.cancel().then(() => { h.log.push('cancel') })
        await tick()
        tool.release()
        await cancelled
        await tick()

        expect(h.log).toEqual(['step', 'cancel'])
        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(m.encodeToolCall).not.toHaveBeenCalled()
        expect(h.bodies).toHaveLength(1)
    })

    test('T19 (RR) a cancel during the first text cancels the source', async () => {
        const first = held(event([X('Half')]))
        answer(() => first.response)
        const reader = readerOf(await live())
        expect((await reader.read()).value?.['0']).toBe('Half')
        await reader.cancel()

        await vi.waitFor(() => expect(first.state.cancelled).toBe(true))
    })

    test('T19 (RR) a cancel during the follow-up text cancels its source', async () => {
        const next = held(event([X('More')]))
        answer(event([X('Half'), C('c1')]), () => next.response)
        const reader = readerOf(await live())
        await vi.waitFor(async () => expect((await reader.read()).value?.['0']).toContain('More'))
        await reader.cancel()

        await vi.waitFor(() => expect(next.state.cancelled).toBe(true))
    })

    test('T19 (RR) a cancel while a refused body is read cancels that body and ends the loop', async () => {
        const body = held('{"error":', 500)
        answer(event([C('c1')]), () => body.response)
        const reader = readerOf(await live())
        await vi.waitFor(() => expect(h.bodies).toHaveLength(2))
        await tick()
        await reader.cancel()

        await vi.waitFor(() => expect(body.state.cancelled).toBe(true))
        await tick()
        expect(h.bodies).toHaveLength(2)
        expect(h.alerts).toEqual([])
    })

    test('guard: T19 an owned stream cancelled by its reader settles at once and leaves the source alone', async () => {
        h.owner = { key: 'owned-1' }
        const first = held(event([X('Half')]))
        answer(() => first.response)
        const reader = readerOf(await send({ tools: [] }))
        expect((await reader.read()).value?.['0']).toBe('Half')
        await reader.cancel()
        await tick()

        expect(first.state.cancelled).toBe(false)
    })
})

describe('the plugin hook', () => {
    const KEYS = ['0', '__finish_reason', '__last_thought', '__sign_function', '__sign_text', '__thoughts', '__tool_calls', '__usageMetadata']

    test.each([
        ['without a tool round', [event([X('Done')], { finishReason: 'STOP', finishMessage: 'msg' })], 1],
        ['with a tool round', [event([X('A'), C('c1')]), event([X('Done')], { finishReason: 'STOP', finishMessage: 'msg' })], 2],
    ])('guard: T25 %s, it comes once with exactly the reader\'s keys', async (_name, replies, requests) => {
        const seen = hooks()
        answer(...replies)

        await drain(await send())

        expect(h.bodies).toHaveLength(requests)
        expect(seen).toHaveLength(1)
        expect(Object.keys(seen[0]).sort()).toEqual(KEYS)
    })
})

const blocked = { promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } }

describe('a live reply without any text', () => {
    test.each<[string, string, object]>([
        ['a blocked prompt', event(null, { usageOnly: true, ...blocked }), blocked],
        ['a blocked prompt, then usage only', event(null, { usageOnly: true, ...blocked }) + usageEvent(), blocked],
        ['a malformed call with a message', event([], { finishReason: 'MALFORMED_FUNCTION_CALL', finishMessage: 'bad call' }), { finishReason: 'MALFORMED_FUNCTION_CALL', finishMessage: 'bad call' }],
        ['a malformed call with a message, then usage only', event([], { finishReason: 'MALFORMED_FUNCTION_CALL', finishMessage: 'bad call' }) + usageEvent(), { finishReason: 'MALFORMED_FUNCTION_CALL', finishMessage: 'bad call' }],
        ['a token limit without parts', event(null, { finishReason: 'MAX_TOKENS' }), { finishReason: 'MAX_TOKENS' }],
        ['an empty text part', event([X('')], { finishReason: 'STOP' }), { finishReason: 'STOP' }],
        ['a last event without a line end', `data: ${JSON.stringify(payload(null, { finishReason: 'SAFETY' }))}`, { finishReason: 'SAFETY' }],
        ['a body without any event', '', {}],
    ])('T28 (RR) %s fails with the reason', async (_name, body, ending) => {
        const seen = hooks()
        answer(body)

        const out = await drain(await live())

        expect(out.error?.message).toBe(emptyMessage(ending))
        expect(seen).toHaveLength(0)
        expect(h.bodies).toHaveLength(1)
        expect(h.alerts).toEqual([])
    })

    test.each<[string, string, object]>([
        ['a blocked follow-up', event(null, { usageOnly: true, ...blocked }), blocked],
        ['usage only, no finish reason', usageEvent(), {}],
        ['a malformed call with a message', event([], { finishReason: 'MALFORMED_FUNCTION_CALL', finishMessage: 'bad call' }), { finishReason: 'MALFORMED_FUNCTION_CALL', finishMessage: 'bad call' }],
        ['a token limit without parts', event(null, { finishReason: 'MAX_TOKENS' }), { finishReason: 'MAX_TOKENS' }],
    ])('T30 (RR) after a tool, %s fails with the reason of that round and keeps the text', async (_name, followUp, ending) => {
        const seen = hooks()
        answer(event([X('A'), C('c1')], { finishReason: 'STOP' }), followUp)

        const out = await drain(await live())

        expect(out.error?.message).toBe(emptyMessage(ending))
        expect(out.last).toBe(`A\n\n${markOf('c1')}`)
        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(h.bodies).toHaveLength(2)
        expect(h.alerts).toEqual([])
        expect(seen).toHaveLength(0)
    })

    test('a follow-up of zero bytes after a tool fails: the text of the round before is not its text', async () => {
        answer(event([X('A'), C('c1')], { finishReason: 'STOP' }), () => sse())

        const out = await drain(await live({ rememberToolUsage: false }))

        expect(out.error?.message).toBe(emptyMessage({}))
        expect(out.last).toBe('A\n\n')
        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(h.bodies).toHaveLength(2)
    })

    test('without liveRunStream a follow-up of zero bytes ends normally and the hook gets an empty text', async () => {
        const seen = hooks()
        answer(event([X('A'), C('c1')], { finishReason: 'STOP' }), () => sse())

        const out = await drain(await send({ rememberToolUsage: false }))

        expect(out.error).toBeNull()
        expect(seen).toHaveLength(1)
        expect(seen[0]['0']).toBe('')
        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(h.bodies).toHaveLength(2)
    })

    test('T30 (RR) a blocked follow-up after thoughts and no text fails too', async () => {
        answer(event([T('t'), C('c1')], { finishReason: 'STOP' }), event(null, { usageOnly: true, ...blocked }))

        const out = await drain(await live())

        expect(out.error?.message).toBe(emptyMessage(blocked))
    })

    test('guard: T31 a Stop with the body closed without text ends normally', async () => {
        const controller = new AbortController()
        const first = held('')
        answer(() => first.response)
        const result = await live({}, controller.signal)
        const reader = readerOf(result)
        controller.abort()
        first.close()

        await expect(reader.read().then(async (step) => { while (!step.done) step = await reader.read() })).resolves.toBeUndefined()
    })

    test('guard: T31 a cancel while the failure waits for the queue settles without a rejection', async () => {
        answer(event(null, { usageOnly: true, ...blocked }))
        const reader = readerOf(await live())
        await tick()

        await expect(reader.cancel()).resolves.toBeUndefined()
        await expect(reader.read()).resolves.toEqual({ done: true, value: undefined })
    })

    test.each<[string, Record<string, unknown>, string]>([
        ['a thought only, "Stream Gemini thoughts" on', { streamGeminiThoughts: true }, event([T('t')], { finishReason: 'STOP' })],
        ['a thought only, "Stream Gemini thoughts" off', {}, event([T('t')], { finishReason: 'STOP' })],
        ['white space only', {}, event([X(' ')], { finishReason: 'STOP' })],
        ['text with a malformed call', {}, event([X('text')], { finishReason: 'MALFORMED_FUNCTION_CALL' })],
    ])('guard: T32 %s ends normally', async (_name, extra, body) => {
        setDb(extra)
        answer(body)

        const out = await drain(await live())

        expect(out.error).toBeNull()
    })

    test.each<[string, string[]]>([
        ['a blocked prompt', [event(null, { usageOnly: true, ...blocked })]],
        ['an empty candidate', [event(null, { finishReason: 'STOP' })]],
        ['a body without any event', ['']],
        ['a blocked follow-up', [event([X('A'), C('c1')]), event(null, { usageOnly: true, ...blocked })]],
        ['a silent round with no earlier text', [event([C('c1')]), event(null, { finishReason: 'STOP' })]],
    ])('guard: T32 without liveRunStream, %s ends normally with one hook', async (_name, replies) => {
        const seen = hooks()
        answer(...replies)

        const out = await drain(await send())

        expect(out.error).toBeNull()
        expect(seen).toHaveLength(1)
        expect(h.alerts).toEqual([])
    })

    const malformed = `${event([C('c1')])}data: {bad\n\n`

    test.each([false, true])('T33 (%s) a call committed by a read that emits nothing does not run', async (liveRunStream) => {
        answer(malformed)

        const out = await drain(await send({ liveRunStream }))

        expect(m.callTool).not.toHaveBeenCalled()
        expect(h.bodies).toHaveLength(1)
        expect(out.error?.message ?? null).toBe(liveRunStream ? emptyMessage({}) : null)
    })
})

describe('a normal end after a tool without another word', () => {
    const silentStop = () => event(null, { finishReason: 'STOP' }) + usageEvent()

    test('T34 (RR) the reply is finished: the text once more without the round mark, then one hook', async () => {
        const hold = gate()
        const seen: Array<Record<string, unknown>> = []
        h.interceptors.push({ id: 'spy', callback: async (body, type) => { if (type === 'meta_gemini_stream') { seen.push(body as Record<string, unknown>); await hold.promise } return body } })
        answer(event([X('A'), C('c1')], { finishReason: 'STOP' }), silentStop())
        const reader = readerOf(await live({ rememberToolUsage: false }))
        const chunks: Chunk[] = []
        let ended = false
        const reading = (async () => {
            for (;;) {
                const step = await reader.read()
                if (step.done) break
                chunks.push(step.value)
            }
            ended = true
        })()
        // The hook holds the end of the stream: every chunk that leaves before it has been read by the time it is called.
        await vi.waitFor(() => expect(seen).toHaveLength(1))
        await tick()
        const beforeClose = [...chunks]
        expect(ended).toBe(false)
        hold.release()
        await reading

        expect(chunks).toEqual(beforeClose)
        const [before, lastChunk] = chunks.slice(-2)
        expect(before).toMatchObject({ '0': 'A\n\n', [MARK]: '1' })
        expect(lastChunk).toEqual({ '0': 'A\n\n', [REASON]: 'STOP' })
        expect(seen).toHaveLength(1)
        expect(seen[0]['0']).toBe('')
        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(h.bodies).toHaveLength(2)
        expect(h.alerts).toEqual([])
    })

    test.each([true, false])('T35 (RR) without any text in any round, it fails with STOP, marks %s', async (rememberToolUsage) => {
        const seen = hooks()
        answer(event([C('c1')], { finishReason: 'STOP' }), event(null, { finishReason: 'STOP' }))

        const out = await drain(await live({ rememberToolUsage }))

        expect(out.error?.message).toBe(emptyMessage({ finishReason: 'STOP' }))
        expect(out.last).toBe(rememberToolUsage ? markOf('c1') : '')
        expect(seen).toHaveLength(0)
        expect(h.alerts).toEqual([])
    })

    test('T36 (RR) any earlier round counts, not only the one before', async () => {
        const seen = hooks()
        answer(event([X('A'), C('c1')]), event([C('c2')]), event(null, { finishReason: 'STOP' }))

        const out = await drain(await live({ rememberToolUsage: false }))

        expect(out.error).toBeNull()
        expect(out.chunks.at(-1)).toEqual({ '0': 'A\n\n', [REASON]: 'STOP' })
        expect(seen).toHaveLength(1)
    })

    test.each([true, false])('T36 (RR) an earlier thought counts, "Stream Gemini thoughts" %s', async (streamGeminiThoughts) => {
        setDb({ streamGeminiThoughts })
        answer(event([T('t'), C('c1')]), event(null, { finishReason: 'STOP' }))

        const out = await drain(await live({ rememberToolUsage: false }))

        expect(out.error).toBeNull()
        expect(out.chunks.at(-1)).toEqual({ '0': '<Thoughts>\n\nt\n\n</Thoughts>\n\n', [REASON]: 'STOP' })
    })
})
