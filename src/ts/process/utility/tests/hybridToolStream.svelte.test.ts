// @vitest-environment jsdom

/**
 * A Utility or Hybrid send whose reply streams while it runs tools. Test ids are the plan's (T1, T4, T5, T19, T28, T29,
 * T37, T39; A-T2 to A-T4, A-T11 and A-T12 for an Anthropic reply; G-T24, G-T29 and G-T37 for a Google reply). (RR) reproduces a fault of the engine that sends such a reply unstreamed; NEW checks a rule that has no base;
 * `guard:` passes with or without the change.
 *
 * REAL: the conversation engine and writer, the Utility screen, the request code with its OpenAI, Claude and Gemini tool
 * loops, `callTool` and the gate. MOCKED: the network (`fetchNative`, with bodies in the shape of OpenAI's, Anthropic's or
 * Google's stream; a Google request for a whole reply gets the same round as one JSON answer;
 * `globalFetch`, which answers a request for a whole reply with the same round as one JSON answer), the pure tool client's
 * `callTool`, the tokenizer, the model context limit, alerts, platform packages and `DBState` (a `$state` object).
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../storage/database.svelte'
import '../../../polyfill'

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })

//#region module mocks

const h = vi.hoisted(() => ({
    bodies: [] as string[],
    urls: [] as string[],
    /** The answer to request number `index`. */
    responder: null as null | ((index: number) => unknown),
    /** The stream bodies of the script, for a request that asks for a whole reply. */
    script: [] as unknown[],
    /** Every argument object the engine handed to the request. */
    args: [] as Array<{ liveRunStream?: boolean, formated: Array<{ content: string }> }>,
    tool: null as null | ((name: string) => Promise<unknown>),
    toolCalls: [] as string[],
    limit: vi.fn(),
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../../storage/characterSaveMarks', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/characterSaveMarks')>()), markCharacterForSave: () => {} }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: h.limit,
}))
vi.mock('../../../stores.svelte', () => {
    const state = $state({ db: {} as unknown as Database })
    const popUpEditorStore = $state({ open: false, value: '', mode: 'default', language: 'markdown' })
    return {
        DBState: state, popUpEditorStore, disableHighlight: writable(true), settingsOpen: writable(false), CharEmotion: writable({}),
        selectedCharID: writable(-1), selIdState: { selId: -1 }, CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}),
        ReloadGUIPointer: writable(0), HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''), bodyIntercepterStore: [] as unknown[],
        alertStore: writable({ type: 'none', msg: '' }), OpenRealmStore: writable(false), RealmInitialOpenChar: writable(null),
        MobileGUI: writable(false), SettingsMenuIndex: writable(-1), clearCharEmotionCache: () => {},
    }
})
vi.mock('../../../alert', () => ({
    alertError: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(),
}))
vi.mock('../../../globalApi.svelte', () => ({
    fetchNative: vi.fn(async (url: string, options: { body: string, signal?: AbortSignal | null }) => {
        const index = h.bodies.length
        h.bodies.push(options.body)
        h.urls.push(url)
        if (options.signal?.aborted) {
            throw new Error('aborted')
        }
        return h.responder!(index)
    }),
    // A request that asks for a whole reply gets the same round as one JSON answer.
    globalFetch: vi.fn(async (url: string, options: { body: unknown }) => {
        const index = h.bodies.length
        h.bodies.push(JSON.stringify(options.body))
        h.urls.push(url)
        if (url.includes('anthropic.com')) {
            const scripted = h.script[Math.min(index, h.script.length - 1)] as string
            if (scripted === '') {
                return { ok: false, status: 500, headers: {}, data: { error: { message: 'refused' } } }
            }
            const blocks: Array<{ type: string, id?: string, name?: string, text?: string, input?: unknown, json?: string }> = []
            let stopReason: string | null = null
            for (const part of scripted.split('\n\n').filter((value) => value.includes('\ndata: '))) {
                const event = JSON.parse(part.slice(part.indexOf('data: ') + 6)) as { type: string, index?: number, content_block?: { type: string, id?: string, name?: string }, delta?: { text?: string, partial_json?: string, stop_reason?: string } }
                if (event.type === 'content_block_start') {
                    blocks[event.index!] = event.content_block!.type === 'text' ? { type: 'text', text: '' } : { ...event.content_block!, json: '' }
                }
                else if (event.type === 'content_block_delta') {
                    const block = blocks[event.index!]
                    if (block.type === 'text') { block.text += event.delta!.text ?? '' }
                    else { block.json += event.delta!.partial_json ?? '' }
                }
                else if (event.type === 'message_delta') {
                    stopReason = event.delta!.stop_reason ?? null
                }
            }
            const content = blocks.map(({ json, ...block }) => json === undefined ? block : { ...block, input: JSON.parse(json || '{}') as unknown })
            return { ok: true, status: 200, headers: {}, data: { id: 'msg_1', type: 'message', role: 'assistant', content, stop_reason: stopReason, usage: { input_tokens: 7, output_tokens: 3 } } }
        }
        const reply = h.script[Math.min(index, h.script.length - 1)] as string
        const choice = { content: '', tool_calls: [] as Array<{ id: string, type: string, function: { name: string, arguments: string } }> }
        for (const part of reply.split('\n\n').filter((value) => value.startsWith('data: {'))) {
            const delta = (JSON.parse(part.slice(6)) as { choices?: Array<{ delta: { content?: string, tool_calls?: Array<{ id?: string, function: { name?: string, arguments: string } }> } }> }).choices?.[0]?.delta
            choice.content += delta?.content ?? ''
            for (const call of delta?.tool_calls ?? []) {
                if (call.id === undefined) {
                    choice.tool_calls.at(-1)!.function.arguments += call.function.arguments
                }
                else {
                    choice.tool_calls.push({ id: call.id, type: 'function', function: { name: call.function.name!, arguments: call.function.arguments } })
                }
            }
        }
        const message = { role: 'assistant', content: choice.content, ...(choice.tool_calls.length > 0 ? { tool_calls: choice.tool_calls } : {}) }
        return { ok: true, status: 200, headers: {}, data: { choices: [{ message, finish_reason: choice.tool_calls.length > 0 ? 'tool_calls' : 'stop' }] } }
    }),
    addFetchLog: vi.fn(), textifyReadableStream: vi.fn((stream: ReadableStream<Uint8Array>) => new Response(stream).text()),
    readImage: vi.fn(), aiWatermarkingLawApplies: vi.fn(() => false), getFileSrc: vi.fn(async () => ''), getSaveMarkCount: () => 0, requestSaveNow: () => {},
    forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
    AppendableBuffer: class {}, LocalWriter: class {}, VirtualWriter: class {}, downloadFile: vi.fn(), saveAsset: vi.fn(async () => ''),
    openURL: vi.fn(), getVersionString: () => 'test',
}))
vi.mock('../../../tokenizer', () => ({
    ChatTokenizer: class { constructor(_a: number, _b: string) {} async tokenizeChat(message: { content: string }) { return message.content.length } },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)), tokenizeNum: vi.fn(async (s: string) => new Array<number>(s.length).fill(0)),
}))
vi.mock('../../mcp/pureclient', async (importOriginal) => {
    const original = await importOriginal<typeof import('../../mcp/pureclient')>()
    class HeldPureClient extends original.PureClient {
        async callTool(name: string) {
            h.toolCalls.push(name)
            return (await h.tool!(name)) as never
        }
    }
    return { ...original, PureClient: HeldPureClient }
})
vi.mock('../../request/request', async (importOriginal) => {
    const original = await importOriginal<typeof import('../../request/request')>()
    return {
        ...original,
        requestChatDataMain: (...args: Parameters<typeof original.requestChatDataMain>) => {
            h.args.push(args[0] as never)
            return original.requestChatDataMain(...args)
        },
    }
})
vi.mock('../../../../lib/UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))

//#endregion

import { alertError } from '../../../alert'
import { language } from '../../../../lang'
import { fillLang } from '../../../../lang/fill'
import { assistantStatusLabel } from '../../../manager/assistantImageText'
import { getModelInfo, LLMModels } from '../../../model/modellist'
import { LLMFormat, LLMProvider } from '../../../model/types'
import { absorbLegacyForTest } from '../../../connections/tests/legacyFixture'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { capTextFor, newToolLoop, TOOL_LOOP_MAX_CONSECUTIVE_ERRORS } from '../../request/toolLoop'
import { requestChatDataMain } from '../../request/request'
import { setBuiltinToolsEnabled } from '../builtinToolsPref.svelte'
import { getSavedConversation, resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import { streamsWithTools } from '../turnScope'
import { newUtilityConversation, sendUtility, setUtilityCap, setUtilityPrompts, setUtilityWorkspace, stopUtility, utilityConversation, utilitySelection } from '../utilityConversation.svelte'
import { replyLineOf } from '../runActivity'
import UtilityScreen from '../../../../lib/Utility/UtilityScreen.svelte'

const toolsLine = () => assistantStatusLabel('working')

const line = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`
const base = { id: 'chatcmpl-1', object: 'chat.completion.chunk', created: 1731000000, model: 'gpt-4o' }
const role = line({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }] })
const text = (content: string) => line({ ...base, choices: [{ index: 0, delta: { content }, finish_reason: null }] })
const finish = (reason: string) => line({ ...base, choices: [{ index: 0, delta: {}, finish_reason: reason }] })
const usage = line({ ...base, choices: [], usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 } })
const DONE = 'data: [DONE]\n\n'
const failure = line({ error: { message: 'boom', type: 'server_error' } })
function calls(id: string, args: string): string {
    return line({ ...base, choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id, type: 'function', function: { name: 'calculate', arguments: '' } }] }, finish_reason: null }] })
        + line({ ...base, choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: args } }] }, finish_reason: null }] })
}
let callIds = 0
const toolRound = (said = '', args = '{"expression":"1+1"}') => role + (said ? text(said) : '') + calls(`call-${++callIds}`, args) + finish('tool_calls') + usage + DONE
const textRound = (said: string) => role + text(said) + finish('stop') + usage + DONE

// Anthropic's stream events, in the order its API sends them.
const event = (name: string, data: Record<string, unknown>) => `event: ${name}\ndata: ${JSON.stringify({ type: name, ...data })}\n\n`
const claudeStart = () => event('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', content: [], model: 'claude-3-5-sonnet-20241022', usage: { input_tokens: 7, output_tokens: 1 } } })
const claudePing = () => event('ping', {})
const claudeText = (index: number, said: string) => event('content_block_start', { index, content_block: { type: 'text', text: '' } })
    + event('content_block_delta', { index, delta: { type: 'text_delta', text: said } }) + event('content_block_stop', { index })
const claudeCall = (index: number, id: string) => event('content_block_start', { index, content_block: { type: 'tool_use', id, name: 'calculate', input: {} } })
    + event('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: '{"expression":"1+1"}' } }) + event('content_block_stop', { index })
const claudeEnd = (stop_reason: string) => event('message_delta', { delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 3 } }) + event('message_stop', {})
const claudeToolRound = (said: string) => claudeStart() + claudeText(0, said) + claudeCall(1, `toolu_${++callIds}`) + claudeEnd('tool_use')
const claudeTextRound = (said: string) => claudeStart() + claudeText(0, said) + claudeEnd('end_turn')

const encoder = new TextEncoder()
const sse = (body: string) => ({
    status: 200,
    headers: { get: () => 'text/event-stream' },
    body: new ReadableStream<Uint8Array>({ start(c) { c.enqueue(encoder.encode(body)); c.close() } }),
})
/** A body the test writes itself. */
function written() {
    let controller!: ReadableStreamDefaultController<Uint8Array>
    const response = {
        status: 200,
        headers: { get: () => 'text/event-stream' },
        body: new ReadableStream<Uint8Array>({ start(c) { controller = c } }),
    }
    return { response, send: (body: string) => controller.enqueue(encoder.encode(body)), close: () => controller.close() }
}
const refused = () => ({
    status: 500,
    headers: { get: () => 'application/json' },
    body: new ReadableStream<Uint8Array>({ start(c) { c.enqueue(encoder.encode('{"error":{"message":"refused"}}')); c.close() } }),
})
/** Request number n gets `replies[n]`; the last one repeats. A string is one stream body, made fresh for each request. */
function answer(...replies: Array<string | (() => unknown)>): void {
    h.script = replies.map((reply) => typeof reply === 'string' ? reply : '')
    h.responder = (index) => {
        const reply = replies[Math.min(index, replies.length - 1)]
        if (typeof reply !== 'string') {
            return reply()
        }
        return h.urls[index].includes(':generateContent') ? geminiWhole(reply) : sse(reply)
    }
}
const gate = <T = void>() => {
    let release!: (value: T) => void
    const promise = new Promise<T>((resolve) => { release = resolve })
    return { promise, release }
}
const toolOutput = [{ type: 'text', text: '2' }]

type GeminiPart = { text?: string, thought?: boolean, functionCall?: { name: string, args: unknown, id: string } }
type GeminiFields = { finishReason?: string, promptFeedback?: object }
type GeminiPayload = { promptFeedback?: object, candidates?: Array<{ content?: { role: string, parts: GeminiPart[] }, finishReason?: string }>, usageMetadata: object }
/** One event of Google's stream. `parts` null leaves the candidate without content; a prompt block leaves no candidate. */
function gemini(parts: GeminiPart[] | null, fields: GeminiFields = {}): string {
    const payload: GeminiPayload = {
        ...(fields.promptFeedback ? { promptFeedback: fields.promptFeedback } : {}),
        ...(fields.promptFeedback ? {} : { candidates: [{ ...(parts === null ? {} : { content: { role: 'model', parts } }), ...(fields.finishReason ? { finishReason: fields.finishReason } : {}) }] }),
        usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3, totalTokenCount: 10 },
    }
    return line(payload)
}
/** The same round as one JSON answer. */
function geminiWhole(body: string): Response {
    const events = body.split('\n\n').filter((value) => value.startsWith('data: ')).map((value) => JSON.parse(value.slice(6)) as GeminiPayload)
    const parts = events.flatMap((value) => value.candidates?.[0]?.content?.parts ?? [])
    const merged = events.reduce((all, value) => ({ ...all, ...value }), events[0])
    const candidate = merged.candidates?.[0]
    return new Response(JSON.stringify({ ...merged, ...(candidate === undefined ? {} : { candidates: [{ ...candidate, ...(candidate.content ? { content: { role: 'model', parts } } : {}) }] }) }), { status: 200 })
}
const geminiCall = () => ({ functionCall: { name: 'calculate', args: { expression: '1+1' }, id: `g-${++callIds}` } })
const geminiToolRound = (said: string) => gemini([...(said ? [{ text: said }] : []), geminiCall()], { finishReason: 'STOP' })
const geminiTextRound = (said: string) => gemini([{ text: said }], { finishReason: 'STOP' })
const geminiFailure = line({ error: { code: 503, message: 'overloaded', status: 'UNAVAILABLE' } })
const blockedPrompt = () => gemini(null, { promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } })
const emptyStop = () => gemini(null, { finishReason: 'STOP' })
const emptyMessage = (ending: object) => fillLang(language.errors.googleEmptyResponse, { response: JSON.stringify(ending) })

const PRESETS = [
    { id: 'p1', name: 'OpenAI', instructions: 'Fix it.', model: 'gpt4o' },
    { id: 'p2', name: 'Custom', instructions: 'Fix it.', model: 'reverse_proxy' },
    { id: 'p3', name: 'Claude', instructions: 'Fix it.', model: 'claude-3-5-sonnet-latest' },
    { id: 'p4', name: 'Gemini', instructions: 'Fix it.', model: 'gemini-2.5-flash' },
]
function seed(extra: Record<string, unknown> = {}): void {
    DBState.db = {
        characters: [], enabledModules: [], modules: [], templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 2, banCharacterset: [],
        aiModel: 'gpt4o', subModel: 'gpt4o', customProxyRequestModel: 'm1', proxyConnectionId: 'conn-1',
        connections: [{ id: 'conn-1', name: 'Other', provider: 'reverse_proxy', url: 'https://other.test/v1/chat/completions', key: 'k' }], maxResponse: 100, temperature: 80, maxContext: 200_000, username: 'User',
        personas: [{ id: 'p', name: 'Persona', personaPrompt: '', icon: '' }], selectedPersona: 0,
        seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, additionalParams: [],
        customModels: [],
        cipherChat: false, newOAIHandle: false, useStreaming: true, openAIKey: 'k', claudeAPIKey: 'k', thinkingType: 'off', useInstructPrompt: false, customAPIFormat: 0,
        google: { accessToken: 'k', projectId: 'proj' }, vertexRegion: 'us-central1', streamGeminiThoughts: false,
        taskPresets: PRESETS, utilityWorkspaces: [], hideAllImages: false,
        ...extra,
    } as unknown as Database
}

const mounted: Array<{ instance: object, target: HTMLElement }> = []
function openScreen(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(UtilityScreen as never, { target, props: {} }), target })
    flushSync()
    return target
}

const last = () => utilityConversation.turns[utilityConversation.turns.length - 1]
const stored = () => getSavedConversation(utilityConversation.conversationId)!.turns.at(-1)!
/** The reply card of the screen: the line is looked for by its text inside the card, never in the whole screen. */
const cardText = (root: HTMLElement) => Array.from(root.querySelectorAll('[data-testid="utility-turn-text"]')).at(-1)!.parentElement!.textContent ?? ''

beforeAll(async () => {
    await import('../../../../lib/Utility/UtilityScreen.svelte')
}, 120_000)

beforeEach(async () => {
    h.bodies.length = 0
    h.urls.length = 0
    h.args.length = 0
    h.toolCalls.length = 0
    h.responder = null
    h.script = []
    h.tool = async () => toolOutput
    h.limit.mockReset()
    h.limit.mockReturnValue(undefined)
    setBuiltinToolsEnabled(true)
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: () => {}, fetchLogRedactor: () => (_field, value) => value })
    seed()
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.mode = 'utility'
    await newUtilityConversation(async () => true)
    utilityConversation.mode = 'hybrid'
    utilitySelection.presetId = 'p1'
})

afterEach(async () => {
    stopUtility()
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
    utilityConversation.mode = 'utility'
    setConversationHooks(null)
    resetConversationWriter()
})

describe('a streamed reply with tools', () => {
    test('T1 (RR) the text is on screen while the tool runs, and the reply goes on in the same text', async () => {
        const held = gate<unknown>()
        h.tool = () => held.promise
        answer(toolRound('A'), textRound('B'))

        const sending = sendUtility('p1', 'go')
        await vi.waitFor(() => expect(h.toolCalls).toHaveLength(1))
        await vi.waitFor(() => expect(last().content).toBe('A'))
        expect(last().state).toBe('streaming')
        expect(h.bodies).toHaveLength(1)

        held.release(toolOutput)
        await sending

        expect(last()).toMatchObject({ state: 'done', content: 'A\n\nB' })
        expect(h.bodies).toHaveLength(2)
        expect(stored()).toMatchObject({ state: 'done', content: 'A\n\nB' })
        expect(stored().steps).toHaveLength(1)
    })

    test('T5 (RR) Stop while the tool runs stores the text and the stopped step before the tool ends', async () => {
        h.tool = () => new Promise(() => {})
        answer(toolRound('A'), textRound('B'))

        const sending = sendUtility('p1', 'go')
        await vi.waitFor(() => expect(h.toolCalls).toHaveLength(1))
        await vi.waitFor(() => expect(last().content).toBe('A'))
        stopUtility()
        await sending

        expect(stored()).toMatchObject({ state: 'stopped', content: 'A' })
        expect(stored().steps).toEqual([expect.objectContaining({ outcome: 'stopped' })])
        expect(h.bodies).toHaveLength(1)
    })

    test.each([['p1', 'OpenAI'], ['p2', 'the Custom API']])('T19 (RR) without tools, a server error inside the stream fails the reply and keeps its text (%s: %s)', async (presetId) => {
        setBuiltinToolsEnabled(false)
        answer(role + text('Half') + failure + DONE)

        await sendUtility(presetId, 'go')

        expect(h.bodies, last().error).toHaveLength(1)
        expect(last()).toMatchObject({ state: 'failed', content: 'Half' })
        expect(last().error).toContain('boom')
    })

    test('T28 (RR) the round cap ends a streamed reply with its text and the cap text', async () => {
        seed({ utilityToolRounds: 4 })
        answer(toolRound('R'))

        await sendUtility('p1', 'go')

        const loop = newToolLoop(null)
        loop.maxRounds = 4
        expect(last()).toMatchObject({ state: 'failed', capped: 'rounds', error: capTextFor(loop) })
        expect(last().content).toContain('R')
    })

    test('T28 (RR) the error cap ends a streamed reply with its text and its own text', async () => {
        h.tool = async () => { throw new Error('no such sum') }
        answer(toolRound('E'))

        await sendUtility('p1', 'go')

        expect(last()).toMatchObject({ state: 'failed', capped: 'errors', error: fillLang(language.utility.errorCapped, { errors: TOOL_LOOP_MAX_CONSECUTIVE_ERRORS }) })
        expect(last().content).toContain('E')
    })

    test('T29 guard: the summary request does not carry the option, the main request does', async () => {
        setBuiltinToolsEnabled(false)
        const long = 'u'.repeat(200)
        answer(textRound('a'.repeat(900)))
        await sendUtility('p1', `1${long}`)
        await sendUtility('p1', `2${long}`)
        h.args.length = 0
        h.limit.mockReturnValue(1000)

        await sendUtility('p1', 'q')

        const summaries = h.args.filter((arg) => arg.formated[0]?.content.startsWith('Summarize the conversation'))
        const mains = h.args.filter((arg) => !summaries.includes(arg))
        expect(summaries.length, JSON.stringify(h.args.map((arg) => arg.formated[0]?.content.slice(0, 40)))).toBeGreaterThan(0)
        expect(summaries.map((arg) => arg.liveRunStream)).toEqual(summaries.map(() => undefined))
        expect(mains.map((arg) => arg.liveRunStream)).toEqual([true])
    })

    test('T4 and A-T11 (RR) every listed model the rule lets stream with tools calls its provider\'s own host', async () => {
        seed({ openrouterKey: 'k', openrouterRequestModel: 'anthropic/claude-sonnet-4', OaiCompAPIKeys: { deepseek: 'k' }, nanogptKey: 'k', nanogptRequestModel: 'nano/model' })
        absorbLegacyForTest(DBState.db)
        const allowed = LLMModels.filter((model) => streamsWithTools({ pin: null, model }))
        expect(allowed.map((model) => model.id)).toContain('gpt4o')
        expect(allowed.map((model) => model.id)).toContain('claude-3-5-sonnet-latest')
        expect(allowed.map((model) => model.id)).toContain('gemini-2.5-flash')
        expect(allowed.map((model) => model.id)).toContain('gemini-2.5-flash-vertex')
        // Vertex puts the region in front of its host, or none for a model served only globally.
        const hosts: Partial<Record<LLMProvider, RegExp>> = {
            [LLMProvider.OpenAI]: /^api\.openai\.com$/, [LLMProvider.Anthropic]: /^api\.anthropic\.com$/,
            [LLMProvider.GoogleCloud]: /^generativelanguage\.googleapis\.com$/, [LLMProvider.VertexAI]: /^(us-central1-)?aiplatform\.googleapis\.com$/,
            [LLMProvider.DeepSeek]: /^api\.deepseek\.com$/, [LLMProvider.AsIs]: /^openrouter\.ai$/, [LLMProvider.NanoGPT]: /^nano-gpt\.com$/,
        }

        for (const model of allowed) {
            expect(getModelInfo(model.id).id).toBe(model.id)
            const result = await requestChatDataMain({ formated: [{ role: 'user', content: 'hi' }], bias: {}, useStreaming: true, noMultiGen: true, previewBody: true, staticModel: model.id }, 'model', null)
            expect(result.type).toBe('success')
            const url = (JSON.parse(result.result as string) as { url: string }).url
            expect(new URL(url).host, model.id).toMatch(hosts[model.provider]!)
        }
    })
})

describe('the tool line', () => {
    test('T37 (RR) Using tools, then Waiting for a reply, then none at the first text of the next round', async () => {
        const held = gate<unknown>()
        const followUp = gate<unknown>()
        const second = written()
        h.tool = () => held.promise
        answer(toolRound('A'), () => followUp.promise.then(() => second.response))
        const root = openScreen()

        const sending = sendUtility('p1', 'go')
        await vi.waitFor(() => expect(h.toolCalls).toHaveLength(1))
        await vi.waitFor(() => expect(cardText(root)).toContain(toolsLine()))
        expect(cardText(root).indexOf(toolsLine())).toBeGreaterThan(cardText(root).indexOf('A'))
        expect(cardText(root)).not.toContain(language.utility.waiting)

        held.release(toolOutput)
        await vi.waitFor(() => expect(h.bodies).toHaveLength(2))
        await vi.waitFor(() => expect(cardText(root)).toContain(language.utility.waiting))
        expect(cardText(root)).not.toContain(toolsLine())

        followUp.release(null)
        second.send(role)
        await new Promise((resolve) => setTimeout(resolve, 30))
        flushSync()
        expect(cardText(root)).toContain(language.utility.waiting)

        second.send(text('B'))
        await vi.waitFor(() => expect(last().content).toBe('A\n\nB'))
        await vi.waitFor(() => expect(cardText(root)).not.toContain(language.utility.waiting))
        expect(cardText(root)).not.toContain(toolsLine())
        expect(last().state).toBe('streaming')

        second.send(finish('stop') + DONE)
        second.close()
        await sending
    })

    test.each([
        ['a refused follow-up', () => answer(toolRound('A'), refused)],
        ['a server error in round 2', () => answer(toolRound('A'), role + text('B') + failure + DONE)],
        ['the round cap', () => { seed({ utilityToolRounds: 4 }); answer(() => sse(toolRound('A'))) }],
    ])('T39 %s ends with no line, and the next reply starts without one', async (_name, arrange) => {
        arrange()

        await sendUtility('p1', 'go')

        expect(last().state).toBe('failed')
        expect(last().content).toContain('A')
        expect(utilityConversation.activity).toBeNull()
        expect(replyLineOf(last(), utilityConversation.activity)).toBeNull()

        const held = written()
        answer(() => held.response)
        const next = sendUtility('p1', 'again')
        await vi.waitFor(() => expect(h.responder).not.toBeNull())
        held.send(role + text('N'))
        await vi.waitFor(() => expect(last().content).toBe('N'))
        expect(replyLineOf(last(), utilityConversation.activity)).toBeNull()
        held.send(finish('stop') + DONE)
        held.close()
        await next
    })
})

describe('a streamed Anthropic reply with tools', () => {
    test('A-T2 (RR) the text is on screen while the tool runs, and the reply goes on in the same text', async () => {
        const held = gate<unknown>()
        h.tool = () => held.promise
        answer(claudeToolRound('A'), claudeTextRound('B'))

        const sending = sendUtility('p3', 'go')
        await vi.waitFor(() => expect(h.toolCalls).toHaveLength(1))
        await vi.waitFor(() => expect(last().content).toBe('A'))
        expect(last().state).toBe('streaming')
        expect(h.bodies).toHaveLength(1)

        held.release(toolOutput)
        await sending

        expect(last()).toMatchObject({ state: 'done', content: 'A\n\nB' })
        expect(h.bodies).toHaveLength(2)
        expect(h.bodies.map((body) => (JSON.parse(body) as { stream?: boolean }).stream)).toEqual([true, true])
        expect(h.toolCalls).toHaveLength(1)
        expect(stored()).toMatchObject({ state: 'done', content: 'A\n\nB' })
    })

    test('A-T3 (RR) Stop while the tool runs stores the text and the stopped step', async () => {
        h.tool = () => new Promise(() => {})
        answer(claudeToolRound('A'), claudeTextRound('B'))

        const sending = sendUtility('p3', 'go')
        await vi.waitFor(() => expect(h.toolCalls).toHaveLength(1))
        await vi.waitFor(() => expect(last().content).toBe('A'))
        stopUtility()
        await sending

        expect(stored()).toMatchObject({ state: 'stopped', content: 'A' })
        expect(stored().steps).toEqual([expect.objectContaining({ outcome: 'stopped' })])
        expect(h.bodies).toHaveLength(1)
    })

    test('A-T4 (RR) Using tools, then Waiting for a reply through textless events, then none at the next text', async () => {
        const held = gate<unknown>()
        const followUp = gate<unknown>()
        const second = written()
        h.tool = () => held.promise
        answer(claudeToolRound('A'), () => followUp.promise.then(() => second.response))
        const root = openScreen()

        const sending = sendUtility('p3', 'go')
        await vi.waitFor(() => expect(h.toolCalls).toHaveLength(1))
        await vi.waitFor(() => expect(cardText(root)).toContain(toolsLine()))
        expect(cardText(root).indexOf(toolsLine())).toBeGreaterThan(cardText(root).indexOf('A'))
        expect(cardText(root)).not.toContain(language.utility.waiting)

        held.release(toolOutput)
        await vi.waitFor(() => expect(h.bodies).toHaveLength(2))
        await vi.waitFor(() => expect(cardText(root)).toContain(language.utility.waiting))
        expect(cardText(root)).not.toContain(toolsLine())

        followUp.release(null)
        second.send(claudeStart())
        second.send(claudePing())
        await new Promise((resolve) => setTimeout(resolve, 30))
        flushSync()
        expect(cardText(root)).toContain(language.utility.waiting)

        second.send(claudeText(0, 'B'))
        await vi.waitFor(() => expect(last().content).toBe('A\n\nB'))
        await vi.waitFor(() => expect(cardText(root)).not.toContain(language.utility.waiting))
        expect(cardText(root)).not.toContain(toolsLine())
        expect(last().state).toBe('streaming')

        second.send(claudeEnd('end_turn'))
        second.close()
        await sending
    })

    test('A-T12 guard: a refused follow-up fails the reply with its text and the server message, and the tool ran once', async () => {
        seed({ requestRetrys: 0 })
        answer(claudeToolRound('A'), refused)

        await sendUtility('p3', 'go')

        expect(last().state).toBe('failed')
        expect(last().content).toContain('A')
        expect(last().error).toContain('refused')
        expect(h.toolCalls).toHaveLength(1)
    })
})

describe('a streamed Google reply with tools', () => {
    test('G-T24 (RR) the text is on screen while the tool runs, and the reply goes on in the same text', async () => {
        const held = gate<unknown>()
        h.tool = () => held.promise
        answer(geminiToolRound('A'), geminiTextRound('B'))

        const sending = sendUtility('p4', 'go')
        await vi.waitFor(() => expect(h.toolCalls).toHaveLength(1))
        await vi.waitFor(() => expect(last().content).toBe('A'))
        expect(last().state).toBe('streaming')
        expect(h.urls[0]).toContain(':streamGenerateContent')

        held.release(toolOutput)
        await sending

        expect(last()).toMatchObject({ state: 'done', content: 'A\n\nB' })
        expect(h.bodies).toHaveLength(2)
        expect(stored()).toMatchObject({ state: 'done', content: 'A\n\nB' })
        expect(stored().steps).toHaveLength(1)
    })

    test('G-T24 (RR) Stop while the tool runs stores the text and the stopped step', async () => {
        h.tool = () => new Promise(() => {})
        answer(geminiToolRound('A'), geminiTextRound('B'))

        const sending = sendUtility('p4', 'go')
        await vi.waitFor(() => expect(h.toolCalls).toHaveLength(1))
        await vi.waitFor(() => expect(last().content).toBe('A'))
        stopUtility()
        await sending

        expect(stored()).toMatchObject({ state: 'stopped', content: 'A' })
        expect(stored().steps).toEqual([expect.objectContaining({ outcome: 'stopped' })])
        expect(h.bodies).toHaveLength(1)
    })

    test('G-T24 (RR) a server error in round 2 fails the reply with its text and the message', async () => {
        answer(geminiToolRound('A'), gemini([{ text: 'B' }]) + geminiFailure)

        await sendUtility('p4', 'go')

        expect(last()).toMatchObject({ state: 'failed', content: 'A\n\nB' })
        expect(last().error).toContain('overloaded')
        expect(h.toolCalls).toHaveLength(1)
    })

    test.each<[string, () => string, object]>([
        ['a blocked prompt', blockedPrompt, { promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } }],
        ['an empty candidate', emptyStop, { finishReason: 'STOP' }],
    ])('G-T29 (RR) without tools, %s is a failed turn that names the reason', async (_name, body, ending) => {
        setBuiltinToolsEnabled(false)
        answer(body())

        await sendUtility('p4', 'go')

        expect(last()).toMatchObject({ state: 'failed', error: emptyMessage(ending) })
        expect(stored()).toMatchObject({ state: 'failed', error: emptyMessage(ending) })
    })

    test.each<[string, () => string, object]>([
        ['a blocked prompt', blockedPrompt, { promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } }],
        ['an empty candidate', emptyStop, { finishReason: 'STOP' }],
    ])('G-T29 (RR) with tools offered, %s is a failed turn after one streamed request', async (_name, body, ending) => {
        answer(body())

        await sendUtility('p4', 'go')

        expect(h.urls).toHaveLength(1)
        expect(h.urls[0]).toContain(':streamGenerateContent')
        expect(last()).toMatchObject({ state: 'failed', error: emptyMessage(ending) })
    })

    test('G-T37 (RR) text, a tool and a normal end without another word is a finished reply', async () => {
        answer(geminiToolRound('A'), emptyStop())

        await sendUtility('p4', 'go')

        expect(last(), last().error).toMatchObject({ state: 'done', content: 'A\n\n' })
        expect(last().error ?? null).toBeNull()
        expect(stored()).toMatchObject({ state: 'done', content: 'A\n\n' })
        expect(stored().steps).toHaveLength(1)
        expect(h.bodies).toHaveLength(2)
        expect(alertError).not.toHaveBeenCalled()
        expect(replyLineOf(last(), utilityConversation.activity)).toBeNull()
    })

    test('G-T37 (RR) a tool and a normal end without any text is a failed reply that names STOP', async () => {
        answer(geminiToolRound(''), emptyStop())

        await sendUtility('p4', 'go')

        expect(last()).toMatchObject({ state: 'failed', error: emptyMessage({ finishReason: 'STOP' }) })
        expect(h.bodies).toHaveLength(2)
        expect(alertError).not.toHaveBeenCalled()
    })

    test('guard: G-T31 a Stop before any text is a stopped turn without an error', async () => {
        setBuiltinToolsEnabled(false)
        const held = written()
        answer(() => held.response)

        const sending = sendUtility('p4', 'go')
        await vi.waitFor(() => expect(h.bodies).toHaveLength(1))
        stopUtility()
        await sending

        expect(stored()).toMatchObject({ state: 'stopped' })
        expect(stored().error ?? null).toBeNull()
    })
})

const OPENAI_HOSTS = { deepseek: 'api.deepseek.com', openrouter: 'openrouter.ai', own: 'other.test' }
const deepSeekModels = () => LLMModels.filter((model) => model.provider === LLMProvider.DeepSeek)
const route = (id: string, extra: Partial<Parameters<typeof streamsWithTools>[0]> = {}) => ({ pin: null, model: getModelInfo(id), proxyFormat: LLMFormat.OpenAICompatible, ...extra })
const customModel = (id: string, format: LLMFormat) => ({ id, internalId: 'mine', name: 'Mine', format, flags: [], tokenizer: 0, url: 'https://other.test/v1/chat/completions', key: 'k' })

describe('DeepSeek, OpenRouter, the Custom API and custom models stream with tools', () => {
    beforeEach(() => {
        seed({ customModels: [customModel('xcustom:::o', LLMFormat.OpenAICompatible), customModel('xcustom:::a', LLMFormat.Anthropic), customModel('xcustom:::g', LLMFormat.GoogleCloud)] })
    })

    test('every DeepSeek entry, OpenRouter, NanoGPT, and the Custom API and custom models in OpenAI format are allowed', () => {
        expect(deepSeekModels().length).toBeGreaterThan(1)
        for (const model of deepSeekModels()) {
            expect(streamsWithTools(route(model.id)), model.id).toBe(true)
        }
        for (const id of ['openrouter', 'nanogpt', 'reverse_proxy', 'xcustom:::o']) {
            expect(streamsWithTools(route(id)), id).toBe(true)
        }
        for (const id of ['reverse_proxy', 'xcustom:::o']) {
            expect(streamsWithTools(route(id, { pin: {} })), `pinned ${id}`).toBe(true)
        }
    })

    test('guard: other formats, other servers, unknown ids, a pin on OpenRouter and Simplified tool usage are refused', () => {
        for (const format of [LLMFormat.Anthropic, LLMFormat.GoogleCloud]) {
            expect(streamsWithTools(route('reverse_proxy', { proxyFormat: format }))).toBe(false)
        }
        for (const id of ['xcustom:::a', 'xcustom:::g', 'an-unresolved-id', LLMModels.find((model) => model.provider === LLMProvider.DeepInfra)!.id]) {
            expect(streamsWithTools(route(id)), id).toBe(false)
        }
        const deepSeek = deepSeekModels()[0]
        expect(streamsWithTools(route(deepSeek.id, { model: { ...deepSeek, endpoint: 'https://other.test/v1/chat/completions' } }))).toBe(false)
        expect(streamsWithTools(route('openrouter', { pin: {} }))).toBe(false)
        for (const id of [deepSeek.id, 'openrouter', 'reverse_proxy', 'xcustom:::o']) {
            expect(streamsWithTools(route(id, { simplifiedToolUse: true })), id).toBe(false)
        }
    })
})

describe('a Hybrid send on the new routes', () => {
    const PINNED = { id: 'p9', name: 'Pinned', instructions: 'Fix it.', model: 'reverse_proxy', connectionId: 'conn-1', proxyFormat: LLMFormat.OpenAICompatible }
    const rows: Array<[string, Record<string, unknown>, string, boolean]> = [
        ['DeepSeek', { id: 'p5', name: 'DeepSeek', instructions: 'Fix it.', model: 'deepseek-v4-flash' }, OPENAI_HOSTS.deepseek, false],
        ['OpenRouter', { id: 'p6', name: 'Router', instructions: 'Fix it.', model: 'openrouter' }, OPENAI_HOSTS.openrouter, false],
        ['the Custom API', { id: 'p7', name: 'Custom', instructions: 'Fix it.', model: 'reverse_proxy' }, OPENAI_HOSTS.own, true],
        ['a custom model', { id: 'p8', name: 'Mine', instructions: 'Fix it.', model: 'xcustom:::o' }, OPENAI_HOSTS.own, true],
        ['a pinned preset in OpenAI format while the global format is Anthropic', PINNED, OPENAI_HOSTS.own, true],
    ]

    function arrange(preset: Record<string, unknown>, workspace: boolean): void {
        seed({
            openrouterKey: 'k', openrouterRequestModel: 'anthropic/claude-sonnet-4', OaiCompAPIKeys: { deepseek: 'k' }, deepseekThinkingType: 'disabled',
            proxyRequestModel: 'm1', customAPIFormat: preset === PINNED ? LLMFormat.Anthropic : LLMFormat.OpenAICompatible,
            customModels: [customModel('xcustom:::o', LLMFormat.OpenAICompatible)], taskPresets: [preset],
            utilityWorkspaces: workspace ? [{ id: 'w1', name: 'W', createdAt: 1, files: [] }] : [],
        })
        absorbLegacyForTest(DBState.db)
        utilitySelection.presetId = preset.id as string
        if (workspace) {
            expect(setUtilityWorkspace('w1')).toBe(true)
        }
    }

    test.each(rows)('%s: the text is on screen before the reply is complete', async (_name, preset, host, workspace) => {
        arrange(preset, workspace)
        const followUp = gate()
        answer(toolRound('A'), () => followUp.promise.then(() => sse(textRound('B'))))

        const sending = sendUtility(preset.id as string, 'go')
        await vi.waitFor(() => expect(h.bodies).toHaveLength(2))
        await vi.waitFor(() => expect(last().content).toBe('A'))
        expect(last().state).toBe('streaming')
        expect(new URL(h.urls[0]).host).toBe(host)
        expect((JSON.parse(h.bodies[0]) as { stream?: boolean }).stream).toBe(true)

        followUp.release()
        await sending
        expect(last()).toMatchObject({ state: 'done', content: 'A\n\nB' })
    })

    test('the token limit of a custom server without usage asks before the second round\'s tool, and the prompt size stays one prompt', async () => {
        arrange(rows[2][1], true)
        const confirmCap = vi.fn(async () => false)
        setUtilityPrompts({ confirmCap })
        const listing = () => role + calls(`call-${++callIds}`, '{}').replace('"calculate"', '"list_files"') + finish('tool_calls') + DONE
        answer(listing(), listing(), role + text('B') + finish('stop') + DONE)
        expect(setUtilityCap(1500)).toBe(true)

        await sendUtility('p7', 'x'.repeat(4000))

        expect(confirmCap).toHaveBeenCalledTimes(1)
        expect(confirmCap.mock.calls[0]).toEqual([expect.objectContaining({ phase: 'in-run' })])
        expect(h.bodies).toHaveLength(2)
        expect(last().state).toBe('stopped')
        const prompt = h.args[0].formated.reduce((sum, chat) => sum + chat.content.length, 0)
        await vi.waitFor(() => expect(utilityConversation.lastPrompt).toEqual({ tokens: prompt, source: 'estimate' }))
        setUtilityPrompts(null)
    })
})
