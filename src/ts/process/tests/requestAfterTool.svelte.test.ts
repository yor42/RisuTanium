/**
 * Once a tool round of a reply was charged, the attempt's answer is final: a refused follow-up is retried by the tool loop
 * alone, and the whole request is never repeated, rotated to another key line or sent to a fallback model. A banned
 * script or a blank reply does not repeat it either. A follow-up that stays refused carries the text of the finished
 * rounds in `keptText`.
 *
 * Drives the real `requestChatData`, `requestChatDataMain` and the real provider request modules. Only the network
 * (`globalFetch`), the tool path (`callTool` is a spy), the tokenizer and the platform packages are recording fakes, so
 * nothing here says anything about a native backend or a live provider reply. Tests whose title starts with `guard:`
 * pass with or without the rule.
 */
import { describe, test, expect, vi, beforeAll, beforeEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'
import '../../polyfill'
import { absorbLegacyForTest } from '../../connections/tests/legacyFixture'
import { newToolLoop } from '../request/toolLoop'

//#region module mocks

type Recorded = { url: string, headers: Record<string, string>, body: Record<string, unknown> }

const h = vi.hoisted(() => ({
    requests: [] as Array<{ url: string, headers: Record<string, string>, body: Record<string, unknown> }>,
    /** The answer to a request. */
    responder: null as null | ((index: number, body: Record<string, unknown>) => unknown),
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
    fetchNative: vi.fn(),
    globalFetch: vi.fn(async (url: string, options: { headers: Record<string, string>, body: Record<string, unknown> }) => {
        const body = structuredClone(options.body)
        h.requests.push({ url, headers: { ...options.headers }, body })
        return h.responder!(h.requests.length - 1, body)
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

vi.mock('../transformers', () => ({
    runTransformers: vi.fn(async () => ({ generated_text: '' })),
    runImageEmbedding: vi.fn(),
}))

vi.mock('../../util', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../util')>()),
    sleep: async () => {},
}))

vi.mock('../../storage/database.svelte', async () => {
    const stores = await import('../../stores.svelte')
    const state = stores.DBState as unknown as { db: { characters?: Array<{ chatPage: number, chats?: unknown[] }> } }
    let selected = -1
    stores.selectedCharID.subscribe((v: number) => { selected = v })
    const getCurrentCharacter = () => state.db.characters?.[selected]
    const getCurrentChat = () => { const c = getCurrentCharacter(); return c?.chats?.[c.chatPage] }
    return {
        appVer: '0.0.0', presetTemplate: {}, changeToPreset: vi.fn(), setCurrentChat: vi.fn(), setDatabase: vi.fn(),
        getDatabase: vi.fn(() => state.db), getCurrentCharacter: vi.fn(getCurrentCharacter), getCurrentChat: vi.fn(getCurrentChat),
    }
})

//#endregion

//#region fixtures

type Msg = { role: string, content: string }
type Result = { type: string, result: unknown, keptText?: string, model?: string }
type Kind = 'claude' | 'openai' | 'responses'

let requestChatData: (arg: Record<string, unknown>, model: string, abortSignal?: AbortSignal | null) => Promise<Result>
let risuEscape: (text: string) => string
let httpError = ''
let DBState: { db: Database }

beforeAll(async () => {
    requestChatData = (await import('../request/request')).requestChatData as never
    risuEscape = (await import('../../parser/parser.svelte')).risuEscape
    httpError = (await import('../../../lang')).language.errors.httpError
    DBState = (await import('../../stores.svelte')).DBState as unknown as { db: Database }
}, 60_000)

const mark = (id: string) => `<tool_call>${id}\uf100lookup</tool_call>\n\n`

beforeEach(() => {
    h.requests.length = 0
    h.responder = null
    m.callTool.mockReset()
    m.callTool.mockResolvedValue([{ type: 'text', text: 'tool-out' }])
    m.encodeToolCall.mockReset()
    m.encodeToolCall.mockImplementation(async (call: { call: { id: string } }) => mark(call.call.id))
})

const MODELS: Record<Kind, string> = { claude: 'claude-3-5-sonnet-20241022', openai: 'gpt4o', responses: 'gpt4o-response-api' }

function install(kind: Kind, extra: Record<string, unknown> = {}): void {
    DBState.db = {
        characters: [], enabledModules: [], modules: [], templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 2, banCharacterset: [],
        aiModel: MODELS[kind], subModel: MODELS[kind], claudeAPIKey: 'k1', openAIKey: 'k1', thinkingType: 'off', maxResponse: 100, temperature: 80,
        maxContext: 4000, seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, customModels: [], additionalParams: [],
        modelTools: [], cipherChat: false, newOAIHandle: false, useStreaming: false, useInstructPrompt: false,
        ...extra,
    } as unknown as Database
    absorbLegacyForTest(DBState.db)
}

const TOOLS = [{ name: 'lookup', description: 'd', inputSchema: { type: 'object', properties: { q: { type: 'number' } } }, mcpURL: 'https://u.test/mcp' }]
const ARGS = '{"q":1}'

const ok = (data: unknown) => ({ ok: true, status: 200, data })

/** A reply that writes `text` and asks for one call of `lookup`. */
function toolAnswer(kind: Kind, id: string, text = ''): unknown {
    switch (kind) {
        case 'claude': return ok({ id: 'msg_1', type: 'message', role: 'assistant', content: [{ type: 'text', text }, { type: 'tool_use', id, name: 'lookup', input: { q: 1 } }], stop_reason: 'tool_use', usage: { input_tokens: 1, output_tokens: 1 } })
        case 'openai': return ok({ choices: [{ message: { role: 'assistant', content: text || null, tool_calls: [{ id, type: 'function', function: { name: 'lookup', arguments: ARGS } }] } }] })
        case 'responses': return ok({ output: [
            { id: 'msg_1', type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text }] },
            { id: `fc_${id}`, type: 'function_call', call_id: id, name: 'lookup', arguments: ARGS, status: 'completed' },
        ] })
    }
}

function textAnswer(kind: Kind, text: string): unknown {
    switch (kind) {
        case 'claude': return ok({ id: 'msg_2', type: 'message', role: 'assistant', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } })
        case 'openai': return ok({ choices: [{ message: { role: 'assistant', content: text } }] })
        case 'responses': return ok({ output: [{ id: 'msg_2', type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text }] }] })
    }
}

const refused = (status = 500, message = 'boom') => ({ ok: false, status, data: { type: 'error', error: { type: 'api_error', message } } })

const FOLLOW_UP_MARKERS: Record<Kind, string> = { claude: '"tool_result"', openai: '"role":"tool"', responses: '"function_call_output"' }
const isFollowUp = (kind: Kind, body: Record<string, unknown>) => JSON.stringify(body).includes(FOLLOW_UP_MARKERS[kind])

/** A first request of a reply is answered with a tool turn, every follow-up with `status`. */
function toolThenRefused(kind: Kind, status = 500, text = ''): void {
    let calls = 0
    h.responder = (_index, body) => isFollowUp(kind, body) ? refused(status) : toolAnswer(kind, `c${++calls}`, text)
}

const prompt = (): Msg[] => [{ role: 'system', content: 'ORIG' }, { role: 'user', content: 'hi' }]

function ask(extra: Record<string, unknown> = {}): Promise<Result> {
    return requestChatData({ formated: prompt(), bias: {}, noMultiGen: true, tools: TOOLS, useStreaming: false, ...extra }, 'model', null)
}

/** The server's message of the `refused` answer, as each provider puts it into a failure. */
const serverMessage = (kind: Kind, status = 500) => (kind === 'responses' ? httpError : '') + JSON.stringify(refused(status).data)

const keyOf = (request: Recorded) => request.headers['x-api-key'] ?? request.headers['Authorization']
const modelOf = (request: Recorded) => request.body.model as string

//#endregion

describe.each(['claude', 'responses'] as const)('%s: a refused follow-up does not repeat the request', (kind) => {
    const tag = kind === 'claude' ? 'T11' : 'T12'

    test(`${tag}: with retries`, async () => {
        install(kind)
        toolThenRefused(kind)

        const result = await ask()

        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(h.requests).toHaveLength(4)
        expect(result).toMatchObject({ type: 'fail', result: serverMessage(kind) })
    })

    test(`${tag}: with a second key line and a 429`, async () => {
        install(kind, { claudeAPIKey: 'k1\nk2', openAIKey: 'k1\nk2' })
        toolThenRefused(kind, 429)

        const result = await ask()

        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(new Set(h.requests.map(keyOf)).size).toBe(1)
        expect(h.requests.map(keyOf)[0]).toMatch(/k[12]$/)
        expect(result).toMatchObject({ type: 'fail', result: serverMessage(kind, 429) })
    })

    test(`${tag}: with a fallback model`, async () => {
        install(kind, { fallbackModels: { model: [kind === 'claude' ? 'claude-opus-5' : 'gpt4om'] }, requestRetrys: 0 })
        toolThenRefused(kind)

        const result = await ask()

        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(new Set(h.requests.map(modelOf)).size).toBe(1)
        expect(h.requests).toHaveLength(2)
        expect(result).toMatchObject({ type: 'fail', result: serverMessage(kind) })
    })
})

describe.each(['claude', 'openai'] as const)('%s: a reply after a tool is accepted as it is', (kind) => {
    test('T13: in a banned script', async () => {
        install(kind, { banCharacterset: ['Hangul'] })
        let given = false
        h.responder = (_index, body) => {
            if (isFollowUp(kind, body)) {
                return textAnswer(kind, '\uc548\ub155')
            }
            if (!given) {
                given = true
                return toolAnswer(kind, 'c1')
            }
            return textAnswer(kind, 'plain')
        }

        const result = await ask()

        expect(m.callTool).toHaveBeenCalledTimes(1)
        expect(h.requests).toHaveLength(2)
        // The OpenAI-compatible loop puts blank lines before the text of the round after a silent tool round.
        expect(result.type).toBe('success')
        expect((result.result as string).trim()).toBe('\uc548\ub155')
    })

    test('T14: blank, with "fallback when blank" on', async () => {
        install(kind, { fallbackWhenBlankResponse: true, fallbackModels: { model: [kind === 'claude' ? 'claude-opus-5' : 'gpt4om'] } })
        h.responder = (index) => index === 0 ? toolAnswer(kind, 'c1') : textAnswer(kind, '  ')

        const result = await ask()

        expect(h.requests).toHaveLength(2)
        expect(new Set(h.requests.map(modelOf)).size).toBe(1)
        expect(result.type).toBe('success')
        expect((result.result as string).trim()).toBe('')
    })
})

describe('a request that charged no round behaves as before', () => {
    test('guard: T15: a turn that already spent rounds still retries its own first request', async () => {
        install('claude')
        const toolLoop = newToolLoop(null)
        toolLoop.rounds = 3
        h.responder = (index) => index === 0 ? refused() : textAnswer('claude', 'done')

        const result = await ask({ toolLoop })

        expect(h.requests).toHaveLength(2)
        expect(result).toMatchObject({ type: 'success', result: 'done' })
    })

    test('guard: T16: a refused first request is retried', async () => {
        install('claude')
        h.responder = (index) => index === 0 ? refused() : textAnswer('claude', 'done')

        expect(await ask()).toMatchObject({ type: 'success' })
        expect(h.requests).toHaveLength(2)
    })

    test('guard: T16: a 429 rotates to the next key line', async () => {
        install('claude', { claudeAPIKey: 'k1\nk2' })
        h.responder = (index) => index === 0 ? refused(429) : textAnswer('claude', 'done')

        expect(await ask()).toMatchObject({ type: 'success' })
        expect(new Set(h.requests.map(keyOf)).size).toBe(2)
    })

    test('guard: T16: a banned reply is requested again', async () => {
        install('claude', { banCharacterset: ['Hangul'] })
        h.responder = (index) => textAnswer('claude', index === 0 ? '\uc548' : 'done')

        expect(await ask()).toMatchObject({ type: 'success', result: 'done' })
        expect(h.requests).toHaveLength(2)
    })

    test('guard: T16: a blank reply goes to the fallback model', async () => {
        install('claude', { fallbackWhenBlankResponse: true, fallbackModels: { model: ['claude-opus-5'] } })
        h.responder = (index) => textAnswer('claude', index === 0 ? '' : 'done')

        expect(await ask()).toMatchObject({ type: 'success', result: 'done', model: 'claude-opus-5' })
    })
})

describe('the kept text of a failed reply', () => {
    test('T17: is escaped as a reply is', async () => {
        install('claude', { requestRetrys: 0 })
        toolThenRefused('claude', 500, 'a {{b}}')

        const result = await ask({ escape: true, rememberToolUsage: false })

        expect(result.keptText).toBe(risuEscape('a {{b}}\n\n'))
        expect(result.keptText).not.toContain('{{')
    })

    test('T17: names the fallback model that ran the tool', async () => {
        install('claude', { requestRetrys: 0, fallbackModels: { model: ['claude-opus-5'] } })
        let given = false
        h.responder = (_index, body) => {
            if (isFollowUp('claude', body) || !given) {
                given = true
                return refused()
            }
            return toolAnswer('claude', 'c1', 'A')
        }

        const result = await ask()

        expect(result).toMatchObject({ type: 'fail', keptText: 'A\n\n', model: 'claude-opus-5' })
        expect(m.callTool).toHaveBeenCalledTimes(1)
    })
})

describe('the Responses API keeps the text and calls of every finished round', () => {
    const kept = [`A\n\n${mark('c1')}`, `B\n\n${mark('c2')}`].join('\n\n')

    test('T24: a follow-up that stays refused carries each round once, in order', async () => {
        install('responses', { requestRetrys: 1 })
        h.responder = (index) => index === 0 ? toolAnswer('responses', 'c1', 'A') : index === 1 ? toolAnswer('responses', 'c2', 'B') : refused()

        const result = await ask({ rememberToolUsage: true })

        expect(m.callTool).toHaveBeenCalledTimes(2)
        expect(h.requests).toHaveLength(4)
        expect(result).toMatchObject({ type: 'fail', result: serverMessage('responses') })
        expect(result.keptText).toBe(kept)
    })

    test('guard: T25: follow-ups refused once and then answered give the same success text', async () => {
        install('responses', { requestRetrys: 1 })
        const answers = [toolAnswer('responses', 'c1', 'A'), refused(), toolAnswer('responses', 'c2', 'B'), refused(), textAnswer('responses', 'final')]
        h.responder = (index) => answers[index]

        const result = await ask({ rememberToolUsage: true })

        expect(h.requests).toHaveLength(5)
        expect(result).toMatchObject({ type: 'success', result: `${kept}\n\nfinal` })
    })
})
