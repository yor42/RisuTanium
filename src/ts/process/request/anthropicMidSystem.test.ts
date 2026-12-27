/**
 * Mid-conversation system messages on the Anthropic wire (flag `claudeMidSystem`).
 *
 * A flagged model sends a system group that the placement rules accept as one real `role: 'system'` message; every
 * other group, and every unflagged model, keeps the body it had before: the system text merged into the user turn
 * as `system: ...` (or `System: ...` for a model with a full system prompt).
 *
 * Drives the real `requestChatDataMain` through a request preview, so the gate that `requestChatDataByFormat`
 * computes, `reformater` and `requestClaude` run as in production. Mocked: the transports, the database and store
 * modules, inlays, the tool store and the plugin modules the catalog imports. The module under change is never
 * imported here, and the legality oracle is written from the published placement rules, so a defect in the
 * module cannot make the oracle agree with it. Nothing here says anything about the live API: acceptance of the
 * body by the provider is unverified.
 *
 * Tests whose title starts with `guard:` pass with or without the change; the rest fail on the unchanged code.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import { LLMFlags, LLMFormat, LLMProvider, LLMTokenizer, type LLMModel } from '../../model/types'

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
    sent: [] as unknown[],
    replies: [] as unknown[],
    tools: new Map<string, unknown>(),
}))

vi.mock('../../globalApi.svelte', () => ({
    fetchNative: vi.fn(),
    globalFetch: vi.fn(async (_url: string, options: { body: unknown }) => {
        h.sent.push(JSON.parse(JSON.stringify(options.body)))
        return h.replies.shift() ?? { ok: true, status: 200, data: { content: [{ type: 'text', text: 'done' }] } }
    }),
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
    bodyIntercepterStore: writable(null),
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
vi.mock('../mcp/mcp', () => ({
    callTool: vi.fn(async () => [{ type: 'text', text: 'tool-out' }]),
    decodeToolCall: vi.fn(async (text: string) => h.tools.get(text.split('')[0])),
    encodeToolCall: vi.fn(async () => ''),
}))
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

import { requestChatDataMain, type RequestDataArgumentExtended } from './request'
import { requestClaude } from './anthropic'
import { fetchNative } from '../../globalApi.svelte'
import { getModelInfo, LLMModels } from '../../model/modellist'
import type { OpenAIChat } from '../index.svelte'

//#region fixtures

/** The flag under test. */
const MID = LLMFlags.claudeMidSystem

type Block = { type: string, text?: string, cache_control?: { type: string, ttl?: string } }
type Message = { role: string, content: string | Block[] }
type Body = { system?: string, messages: Message[], anthropic_version?: string }

const u = (content: string, extra: Partial<OpenAIChat> = {}): OpenAIChat => ({ role: 'user', content, ...extra })
const a = (content: string, extra: Partial<OpenAIChat> = {}): OpenAIChat => ({ role: 'assistant', content, ...extra })
const s = (content: string, extra: Partial<OpenAIChat> = {}): OpenAIChat => ({ role: 'system', content, ...extra })
const IMAGE = [{ type: 'image' as const, base64: 'data:image/png;base64,AAAA' }]
const IMAGE_BLOCK = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }

/** The tool-call marker the way `encodeToolCall` writes it into a stored assistant message. */
function encodeCall(id: string, name: string): string {
    h.tools.set(id, { call: { id, name, arg: { q: 1 } }, response: [{ type: 'text', text: 'out' }] })
    return `<tool_call>${id}${name}</tool_call>\n\n`
}

const text = (role: string, value: string, cache?: Block['cache_control']): Message =>
    ({ role, content: [cache ? { type: 'text', text: value, cache_control: cache } : { type: 'text', text: value }] })

function baseDb(): Record<string, unknown> {
    return {
        aiModel: 'claude-opus-5', subModel: 'claude-opus-5', maxResponse: 100, temperature: 80, seperateModels: {},
        seperateModelsForAxModels: false, customModels: [], additionalParams: [], connections: [], thinkingType: 'off',
        requestRetrys: 0, enableCustomFlags: false, customFlags: [], claudeBatching: false, claude1HourCaching: false,
        fallbackModels: {}, useStreaming: false, genTime: 1, modelTools: [], OaiCompAPIKeys: {},
    }
}

beforeEach(() => {
    for (const key of Object.keys(h.db)) { delete h.db[key] }
    Object.assign(h.db, baseDb())
    h.sent.length = 0
    h.replies.length = 0
    h.tools.clear()
})

interface SendOptions {
    model?: string
    db?: Record<string, unknown>
    /** Ask for a stream, as a chat does. */
    useStreaming?: boolean
}

/** The parsed preview of a request for `formated`, sent through the real request entry. */
async function sendPreview(formated: OpenAIChat[], options: SendOptions = {}): Promise<Body> {
    for (const key of Object.keys(h.db)) { delete h.db[key] }
    Object.assign(h.db, baseDb(), options.db ?? {})
    // A stored call goes out as a tool block only when its tool is declared.
    const tools = [...h.tools.values()].length > 0
        ? [{ name: 'lookup', description: 'd', inputSchema: { type: 'object', properties: {} }, mcpURL: 'internal:lookup' }]
        : undefined
    const response = await requestChatDataMain({
        formated, staticModel: options.model ?? 'claude-opus-5', previewBody: true, useStreaming: options.useStreaming ?? false, bias: {}, noMultiGen: true,
        tools,
    }, 'model')
    expect(response.type).toBe('success')
    return (JSON.parse(String(response.result)) as { body: Body }).body
}

/** The catalog flags of a model, read from the list and not through the database, without the flag under test, as the user override stores them. */
function flagsWithout(id: string): number[] {
    return LLMModels.find((model) => model.id === id)!.flags.filter((flag) => flag !== MID)
}
const overrideDb = (flags: number[]): Record<string, unknown> => ({ enableCustomFlags: true, customFlags: flags })

/** A custom model as the settings page stores it. */
function xcustom(flags: number[], format: number = LLMFormat.Anthropic): { model: string, db: Record<string, unknown> } {
    const id = 'xcustom:::m1'
    return {
        model: id,
        db: { customModels: [{ internalId: 'claude-x', tokenizer: LLMTokenizer.Claude, format, id, name: 'm1', params: '', flags }] },
    }
}

/** The request of the same prompt on the same model, with and without the flag. */
async function pair(formated: () => OpenAIChat[], build: (flagged: boolean) => SendOptions): Promise<{ on: Body, off: Body }> {
    const on = await sendPreview(formated(), build(true))
    const off = await sendPreview(formated(), build(false))
    return { on, off }
}

/** Claude catalog model `id`, flagged through the catalog or, with `flagged` false, with the flag removed by the override. */
const catalog = (id: string) => (flagged: boolean): SendOptions =>
    ({ model: id, db: flagged ? {} : overrideDb(flagsWithout(id)) })

const roles = (body: Body): string[] => body.messages.map((m) => m.role)
const systems = (body: Body): Message[] => body.messages.filter((m) => m.role === 'system')
const cacheCount = (body: Body): number =>
    body.messages.reduce((n, m) => n + (Array.isArray(m.content) ? m.content.filter((b) => b.cache_control).length : 0), 0)

/**
 * The placement rules of mid-conversation system messages as published: a system run is not the first message, follows
 * a user turn, ends the list or is followed by an assistant turn, and carries plain non-blank text with no image and no
 * `cache_control`.
 */
function assertLegal(messages: Message[]): void {
    for (let i = 0; i < messages.length; i++) {
        const m = messages[i]
        if (m.role !== 'system') {
            continue
        }
        expect(i, 'a system message is not the first message').toBeGreaterThan(0)
        let first = i
        while (first > 0 && messages[first - 1].role === 'system') { first-- }
        expect(first, 'a system run is not the first message').toBeGreaterThan(0)
        expect(messages[first - 1].role, 'a system run follows a user turn').toBe('user')
        let last = i
        while (last + 1 < messages.length && messages[last + 1].role === 'system') { last++ }
        if (last + 1 < messages.length) {
            expect(messages[last + 1].role, 'a system run is followed by an assistant turn').toBe('assistant')
        }
        const blocks = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content
        expect(blocks.length).toBeGreaterThan(0)
        for (const block of blocks) {
            expect(block.type, 'a system message carries text only').toBe('text')
            expect(block.cache_control, 'a system message carries no cache_control').toBeUndefined()
            expect((block.text ?? '').trim(), 'a system message is not blank').not.toBe('')
        }
    }
}

/** A flagged request: the body must also meet the published placement rules. */
async function flaggedPreview(formated: OpenAIChat[], options: SendOptions = {}): Promise<Body> {
    const body = await sendPreview(formated, options)
    assertLegal(body.messages)
    return body
}

//#endregion

describe('the catalog flag', () => {
    const FLAGGED = ['claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5', 'claude-opus-4-8']

    test('exactly the six models of the published list carry the flag', () => {
        const carrying = LLMModels.filter((model) => model.flags.includes(MID)).map((model) => model.id)
        expect(carrying.sort()).toEqual([...FLAGGED].sort())
    })

    test.each(FLAGGED)('%s carries it', (id) => {
        expect(getModelInfo(id).flags).toContain(MID)
    })

    test.each(['claude-opus-4-7', 'claude-opus-4-6', 'claude-sonnet-4-6', 'claude-haiku-4-5-20251001', 'claude-3-5-sonnet-latest'])('guard: %s does not carry it', (id) => {
        expect(getModelInfo(id).flags).not.toContain(MID)
    })
})

describe('a placed group', () => {
    test('a system message after the last user is sent as a system message', async () => {
        const body = await flaggedPreview([s('L'), u('U1'), a('A1'), u('U2'), s('S')])
        expect(body.system).toBe('L')
        expect(body.messages).toEqual([text('user', 'U1'), text('assistant', 'A1'), text('user', 'U2'), text('system', 'S')])
    })

    test('a system message between a user and an assistant is sent as a system message', async () => {
        const body = await flaggedPreview([s('L'), u('U1'), s('S'), a('A1'), u('U2')])
        expect(body.messages).toEqual([text('user', 'U1'), text('system', 'S'), text('assistant', 'A1'), text('user', 'U2')])
    })

    test('a group of system messages is one message with its members joined by a blank line', async () => {
        const body = await flaggedPreview([s('L'), u('U1'), s('S1'), s('S2'), a('A1')])
        expect(body.messages).toEqual([text('user', 'U1'), text('system', 'S1\n\nS2'), text('assistant', 'A1')])
    })

    test('a leading system run stays the top-level system field and a later group is placed', async () => {
        const model = xcustom([LLMFlags.hasFullSystemPrompt, LLMFlags.hasStreaming, MID])
        const body = await flaggedPreview([s('S0'), u('U1'), s('S1'), a('A1')], model)
        expect(body.system).toBe('S0')
        expect(roles(body)).toEqual(['user', 'system', 'assistant'])
    })

    test('a conversation that starts with an assistant turn gets the Start turn first', async () => {
        const body = await flaggedPreview([s('L'), a('A0'), u('U1'), s('S')])
        expect(body.messages).toEqual([text('user', 'Start'), text('assistant', 'A0'), text('user', 'U1'), text('system', 'S')])
    })

    test.each([
        ['an undefined content replacement', undefined],
        ['an empty content replacement', ''],
        ['the default content replacement', 'system: {{slot}}'],
    ])('%s counts as the default setting', async (_name, replacement) => {
        const body = await flaggedPreview([s('L'), u('U1'), s('S'), a('A1')], {
            db: { systemContentReplacement: replacement, systemRoleReplacement: 'user' },
        })
        expect(systems(body)).toEqual([text('system', 'S')])
    })

    test.each([
        ['an undefined role replacement', undefined],
        ['an empty role replacement', ''],
    ])('%s counts as the default setting', async (_name, role) => {
        const body = await flaggedPreview([s('L'), u('U1'), s('S'), a('A1')], { db: { systemRoleReplacement: role } })
        expect(systems(body)).toEqual([text('system', 'S')])
    })

    test('a tool call in the history does not keep a group after it from being placed', async () => {
        const tag = encodeCall('t1', 'lookup')
        const after = await flaggedPreview([s('L'), u('U1'), a(`${tag}r`), u('U2'), s('S')])
        expect(roles(after)).toEqual(['user', 'assistant', 'user', 'assistant', 'user', 'system'])
        expect(after.messages[after.messages.length - 1]).toEqual(text('system', 'S'))
        const before = await flaggedPreview([s('L'), u('U1'), s('S'), a(`${tag}r`), u('U2')])
        expect(roles(before)).toEqual(['user', 'system', 'assistant', 'user', 'assistant', 'user'])
        expect(before.messages[1]).toEqual(text('system', 'S'))
    })

    test('a Bedrock model sends it inside the Bedrock body', async () => {
        const id = 'anthropic.claude-opus-4-6-v1'
        const db = {
            ...overrideDb([...flagsWithout(id), MID]),
            connections: [{ id: 'c1', name: 'Claude', provider: 'anthropic', key: 'A:S:us-east-1' }],
        }
        const body = await flaggedPreview([s('L'), u('U1'), s('S'), a('A1')], { model: id, db })
        expect(body.anthropic_version).toBe('bedrock-2023-05-31')
        expect(body.system).toBe('L')
        expect(body.messages).toEqual([text('user', 'U1'), text('system', 'S'), text('assistant', 'A1')])
    })

    test('a reverse proxy sends the system message with string content', async () => {
        const db = (flagged: boolean) => ({
            customProxyRequestModel: 'm', customAPIFormat: LLMFormat.Anthropic, autofillRequestUrl: false,
            ...overrideDb([LLMFlags.hasFullSystemPrompt, LLMFlags.hasStreaming, ...(flagged ? [MID] : [])]),
        })
        const flagged = await flaggedPreview([u('U1'), s('S'), a('A1')], { model: 'reverse_proxy', db: db(true) })
        expect(flagged.messages).toEqual([{ role: 'user', content: 'U1' }, { role: 'system', content: 'S' }, { role: 'assistant', content: 'A1' }])
        const plain = await sendPreview([u('U1'), s('S'), a('A1')], { model: 'reverse_proxy', db: db(false) })
        expect(plain.messages).toEqual([{ role: 'user', content: 'U1\n\nSystem: S' }, { role: 'assistant', content: 'A1' }])
    })

    test('a custom model with a full system prompt: the flag decides between a message and System: text', async () => {
        const make = (flagged: boolean) => xcustom([LLMFlags.hasFullSystemPrompt, LLMFlags.hasStreaming, ...(flagged ? [MID] : [])])
        const flagged = await flaggedPreview([s('S0'), u('U1'), s('S1'), a('A1')], make(true))
        expect(flagged.system).toBe('S0')
        expect(flagged.messages).toEqual([text('user', 'U1'), text('system', 'S1'), text('assistant', 'A1')])
        const plain = await sendPreview([s('S0'), u('U1'), s('S1'), a('A1')], make(false))
        expect(plain.system).toBe('S0')
        expect(plain.messages).toEqual([text('user', 'U1\n\nSystem: S1'), text('assistant', 'A1')])
    })
})

describe('a group that is not placed keeps the body it had', () => {
    const KEPT: Array<[string, () => OpenAIChat[]]> = [
        ['after an assistant, before a user', () => [s('L'), u('U1'), a('A1'), s('S'), u('U2')]],
        ['after an assistant, at the end', () => [s('L'), u('U1'), a('A1'), s('S')]],
        ['before a user', () => [s('L'), u('U1'), s('S'), u('U2'), a('A1')]],
        ['a group with an image member', () => [s('L'), u('U1'), s('S1', { multimodals: IMAGE }), s('S2'), a('A1')]],
        ['a group before a user', () => [s('L'), u('U1'), s('S1'), s('S2'), u('U2')]],
        ['a tool call inside the system text', () => [s('L'), u('U1'), s(`${encodeCall('t2', 'lookup')}s`), a('A1')]],
        ['a user that is only a tool call', () => [s('L'), u(encodeCall('t3', 'lookup')), s('S'), a('A1')]],
        ['a user with an image and no text', () => [s('L'), u('', { multimodals: IMAGE }), s('S'), a('A1')]],
        ['empty system text', () => [s('L'), u('U1'), s(''), a('A1')]],
        ['a cache point on a kept group', () => [s('L'), u('U1'), a('A1'), s('S', { cachePoint: true })]],
    ]

    test.each(KEPT)('guard: %s', async (_name, formated) => {
        const { on, off } = await pair(formated, catalog('claude-opus-5'))
        expect(on).toEqual(off)
        assertLegal(on.messages)
    })

    test('guard: a reverse proxy with a full system prompt keeps an unplaceable group as text', async () => {
        const db = (flagged: boolean) => ({
            customProxyRequestModel: 'm', customAPIFormat: LLMFormat.Anthropic, autofillRequestUrl: false,
            ...overrideDb([LLMFlags.hasFullSystemPrompt, LLMFlags.hasStreaming, ...(flagged ? [MID] : [])]),
        })
        const formated = (): OpenAIChat[] => [u('U1'), a('A1'), s('S'), u('U2')]
        const on = await sendPreview(formated(), { model: 'reverse_proxy', db: db(true) })
        const off = await sendPreview(formated(), { model: 'reverse_proxy', db: db(false) })
        assertLegal(on.messages)
        expect(on).toEqual(off)
    })

    test('guard: a custom full-system-prompt model keeps an unplaceable group as text next to a leading system run', async () => {
        const make = (flagged: boolean) => xcustom([LLMFlags.hasFullSystemPrompt, LLMFlags.hasStreaming, ...(flagged ? [MID] : [])])
        const formated = (): OpenAIChat[] => [s('S0'), u('U1'), a('A1'), s('S'), u('U2'), s('T'), u('U3'), a('A2')]
        const on = await sendPreview(formated(), make(true))
        const off = await sendPreview(formated(), make(false))
        assertLegal(on.messages)
        expect(on).toEqual(off)
    })

    test('guard: a kept group sends the system text merged into a turn', async () => {
        const body = await sendPreview([s('L'), u('U1'), a('A1'), s('S'), u('U2')])
        expect(JSON.stringify(body.messages)).toContain('system: S')
        expect(systems(body)).toEqual([])
    })

    test.each([
        ['a custom content replacement', { systemContentReplacement: '<s>{{slot}}</s>' }],
        ['a role replacement', { systemRoleReplacement: 'assistant' }],
    ])('guard: %s keeps the unflagged body', async (_name, extra) => {
        const { on, off } = await pair(() => [s('L'), u('U1'), s('S'), a('A1')], (flagged) => {
            const options = catalog('claude-opus-5')(flagged)
            return { ...options, db: { ...options.db, ...extra } }
        })
        expect(on).toEqual(off)
    })

    test('guard: batching keeps the unflagged body, so a batch never carries a system message', async () => {
        for (const formated of [() => [s('L'), u('U1'), s('S')], () => [s('L'), u('U1'), s('S'), a('A1')]]) {
            const { on, off } = await pair(formated, (flagged) => {
                const options = catalog('claude-opus-5')(flagged)
                return { ...options, useStreaming: true, db: { ...options.db, claudeBatching: true } }
            })
            expect(on).toEqual(off)
            expect(systems(on)).toEqual([])
        }
    })

    test('without batching the same prompt places the system message', async () => {
        for (const formated of [[s('L'), u('U1'), s('S')], [s('L'), u('U1'), s('S'), a('A1')]]) {
            const body = await flaggedPreview(formated, { db: { claudeBatching: false } })
            expect(systems(body)).toEqual([text('system', 'S')])
        }
    })

    test('guard: a model that is not flagged keeps its body, whatever the prompt holds', async () => {
        const id = 'claude-opus-4-7'
        const formated = (): OpenAIChat[] => [
            s('L'), u('look', { multimodals: IMAGE }), a('ok'), u('next', { cachePoint: true }), s('S'), a(`${encodeCall('t4', 'lookup')}r`), u('end'),
        ]
        const body = await sendPreview(formated(), { model: id })
        expect(body.system).toBe('L')
        expect(body.messages).toEqual([
            { role: 'user', content: [IMAGE_BLOCK, { type: 'text', text: 'look' }] },
            text('assistant', 'ok'),
            text('user', 'next\n\nsystem: S', { type: 'ephemeral' }),
            { role: 'assistant', content: [{ type: 'tool_use', id: 't4', name: 'lookup', input: { q: 1 } }] },
            { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't4', content: [{ type: 'text', text: 'out' }] }] },
            text('assistant', '\n\nr'),
            text('user', 'end'),
        ])
    })

    test('guard: a placeable group on an unflagged Bedrock model keeps its literal body', async () => {
        const id = 'anthropic.claude-opus-4-6-v1'
        const body = await sendPreview([s('L'), u('U1'), s('S'), a('A1')], {
            model: id, db: { connections: [{ id: 'c1', name: 'Claude', provider: 'anthropic', key: 'A:S:us-east-1' }] },
        })
        expect(body.system).toBe('L')
        expect(body.messages).toEqual([text('user', 'U1\n\nsystem: S'), text('assistant', 'A1')])
    })

    test('guard: the flag changes nothing for a Gemini model, whose body has no system message role', async () => {
        const id = 'gemini-flash-latest'
        const formated = (): OpenAIChat[] => [s('L'), u('U1'), s('S'), a('A1')]
        const db = { google: { accessToken: 'plain-key', projectId: 'proj' }, vertexRegion: 'us-central1', gptVisionQuality: 'low' }
        const off = await sendPreview(formated(), { model: id, db: { ...db, ...overrideDb(flagsWithout(id)) } })
        const on = await sendPreview(formated(), { model: id, db: { ...db, ...overrideDb([...flagsWithout(id), MID]) } })
        expect(on).toEqual(off)
    })

    test.each([
        ['an OpenAI-compatible custom model', LLMFormat.OpenAICompatible],
        ['an Ollama custom model', LLMFormat.Ollama],
    ])('guard: the flag changes nothing for %s', async (_name, format) => {
        const base = [LLMFlags.hasFirstSystemPrompt]
        const on = xcustom([...base, MID], format)
        const off = xcustom(base, format)
        const flagged = await sendPreview([s('L'), u('U1'), s('S'), a('A1')], on)
        const plain = await sendPreview([s('L'), u('U1'), s('S'), a('A1')], off)
        expect(flagged).toEqual(plain)
    })

    test('guard: a direct requestClaude call that leaves claudeMidSystem unset sends no system message, even for a flagged model', async () => {
        const info: LLMModel = {
            id: 'claude-opus-5', name: 'x', internalID: 'claude-opus-5', provider: LLMProvider.Anthropic, format: LLMFormat.Anthropic,
            flags: [LLMFlags.hasFullSystemPrompt, MID], parameters: [], tokenizer: LLMTokenizer.Claude,
        }
        Object.assign(h.db, { connections: [] })
        const response = await requestClaude({
            formated: [u('U1'), s('S'), a('A1')], aiModel: 'claude-opus-5', modelInfo: info, maxTokens: 100, previewBody: true,
            useStreaming: false, mode: 'model', bias: {},
        } as unknown as RequestDataArgumentExtended)
        const body = (JSON.parse(String(response.result)) as { body: Body }).body
        expect(body.messages).toEqual([text('user', 'U1\n\nSystem: S'), text('assistant', 'A1')])
    })

    test('the value decided for the attempt wins over the batching setting at send time', async () => {
        const info = getModelInfo('claude-opus-5')
        expect(info.flags).toContain(MID)
        Object.assign(h.db, { connections: [], claudeBatching: true })
        vi.mocked(fetchNative).mockClear()
        await requestClaude({
            formated: [u('U1'), s('S')], aiModel: 'claude-opus-5', modelInfo: info, maxTokens: 100, previewBody: false,
            useStreaming: false, mode: 'model', bias: {}, claudeMidSystem: true,
        } as unknown as RequestDataArgumentExtended)
        expect(fetchNative).not.toHaveBeenCalled()
        expect(h.sent).toHaveLength(1)
        expect((h.sent[0] as Body).messages).toEqual([text('user', 'U1'), text('system', 'S')])
    })
})

describe('the prompt cache', () => {
    test('a cache point on a placed group moves to the last block of the user turn before it', async () => {
        const formated = (): OpenAIChat[] => [s('L'), u('U1', { cachePoint: true }), u('U2'), s('S', { cachePoint: true }), a('A1')]
        const { on, off } = await pair(formated, catalog('claude-opus-5'))
        assertLegal(on.messages)
        expect(systems(on)).toEqual([text('system', 'S')])
        expect(on.messages[0]).toEqual(text('user', 'U1\n\nU2', { type: 'ephemeral' }))
        expect(cacheCount(on)).toBe(cacheCount(off))
    })

    test('a cache point on a placed group alone marks the user turn before it', async () => {
        const { on, off } = await pair(() => [s('L'), u('U1'), s('S', { cachePoint: true }), a('A1')], catalog('claude-opus-5'))
        assertLegal(on.messages)
        expect(on.messages).toEqual([text('user', 'U1', { type: 'ephemeral' }), text('system', 'S'), text('assistant', 'A1')])
        expect(cacheCount(on)).toBe(cacheCount(off))
        expect(cacheCount(on)).toBe(1)
    })

    test('a cache point on a placed group moves to the text block of a user turn that carries an image', async () => {
        const { on, off } = await pair(() => [s('L'), u('U1', { multimodals: IMAGE }), s('S', { cachePoint: true }), a('A1')], catalog('claude-opus-5'))
        assertLegal(on.messages)
        expect(on.messages[0]).toEqual({ role: 'user', content: [IMAGE_BLOCK, { type: 'text', text: 'U1', cache_control: { type: 'ephemeral' } }] })
        expect(cacheCount(on)).toBe(cacheCount(off))
    })

    test('a cache point on a later member of a group marks the user turn before the group', async () => {
        const body = await flaggedPreview([s('L'), u('U1'), s('S1'), s('S2', { cachePoint: true }), a('A1')])
        expect(body.messages).toEqual([text('user', 'U1', { type: 'ephemeral' }), text('system', 'S1\n\nS2'), text('assistant', 'A1')])
    })

    test('the one hour option puts the ttl on the same block', async () => {
        const body = await flaggedPreview([s('L'), u('U1'), s('S', { cachePoint: true }), a('A1')], { db: { claude1HourCaching: true } })
        expect(body.messages).toEqual([text('user', 'U1', { type: 'ephemeral', ttl: '1h' }), text('system', 'S'), text('assistant', 'A1')])
    })
})

describe('the tool loop', () => {
    test('the follow-up request keeps the system message between its user turn and the tool turn', async () => {
        h.replies.push({ ok: true, status: 200, data: { content: [{ type: 'tool_use', id: 'c1', name: 'lookup', input: { q: 1 } }] } })
        Object.assign(h.db, { connections: [] })
        const response = await requestChatDataMain({
            formated: [s('L'), u('U1'), s('S')], staticModel: 'claude-opus-5', previewBody: false, useStreaming: false, bias: {}, noMultiGen: true,
            tools: [{ name: 'lookup', description: 'd', inputSchema: { type: 'object', properties: { q: { type: 'number' } } }, mcpURL: 'https://u.test/mcp' }],
        }, 'model')
        expect(response.type).toBe('success')
        expect(h.sent).toHaveLength(2)
        for (const sent of h.sent as Body[]) {
            expect(systems(sent), 'the request carries the system message').toEqual([text('system', 'S')])
            assertLegal(sent.messages)
        }
        expect(roles(h.sent[1] as Body)).toEqual(['user', 'system', 'assistant', 'user'])
    })
})
