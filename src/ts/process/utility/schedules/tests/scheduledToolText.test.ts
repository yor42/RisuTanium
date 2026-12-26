// @vitest-environment jsdom

/**
 * A scheduled run with tools asks for no stream, so it is never a batch, and its finished reply keeps the text written
 * before each tool. REAL: the request fields of the run, `requestChatDataMain` and `requestClaude`. MOCKED: the transport,
 * the tool path, the database, store and plugin modules; the runner itself is not driven, so the request is made with the
 * same object `requestWithPreset` builds from those fields.
 */
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../../../storage/database.svelte'
import '../../../../polyfill'

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
    /** The URL of every provider request. */
    sent: [] as string[],
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../../../storage/characterSaveMarks', () => ({ markCharacterForSave: () => {} }))
vi.mock('../../../../stores.svelte', () => ({
    get DBState() { return { db: h.db } },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''), bodyIntercepterStore: [],
}))
vi.mock('../../../../alert', () => ({
    alertError: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(),
}))
vi.mock('../../../../globalApi.svelte', () => ({
    fetchNative: vi.fn(async (url: string) => {
        h.sent.push(url)
        return new Response(JSON.stringify({ id: 'batch-1' }), { status: 200 })
    }),
    globalFetch: vi.fn(async (url: string) => {
        h.sent.push(url)
        const content = h.sent.length === 1
            ? [{ type: 'text', text: 'Let me count.' }, { type: 'tool_use', id: 'toolu_1', name: 'lookup', input: {} }]
            : [{ type: 'text', text: 'It is 4.' }]
        return { ok: true, status: 200, data: { content, stop_reason: h.sent.length === 1 ? 'tool_use' : 'end_turn' } }
    }),
    addFetchLog: vi.fn(), textifyReadableStream: vi.fn(),
    readImage: vi.fn(), aiWatermarkingLawApplies: vi.fn(() => false), getFileSrc: vi.fn(async () => ''),
    forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
    AppendableBuffer: class {}, LocalWriter: class {}, VirtualWriter: class {}, downloadFile: vi.fn(), saveAsset: vi.fn(async () => ''),
}))
vi.mock('../../../../tokenizer', () => ({
    ChatTokenizer: class { constructor(_a: number, _b: string) {} async tokenizeChat() { return 1 } },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)), tokenizeNum: vi.fn(async () => [] as number[]),
}))
vi.mock('../../../../characters', () => ({ createBlankChar: vi.fn(() => ({ name: '', chaId: '' })), getCharImage: vi.fn() }))
vi.mock('../../../command', () => ({ processMultiCommand: vi.fn(async () => {}) }))
vi.mock('../../../files/inlays', () => ({
    getInlayAsset: vi.fn(), getInlayAssetBlob: vi.fn(async () => undefined), writeInlayImage: vi.fn(async () => 'x'), supportsInlayImage: vi.fn(() => false),
}))
vi.mock('../../../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../../../tts', () => ({ sayTTS: vi.fn() }))
vi.mock('../../../../plugins/plugins.svelte', () => ({
    pluginV2: {
        editdisplay: new Set(), editoutput: new Set(), editprocess: new Set(), editinput: new Set(), chatOutput: new Set(),
        replacerbeforeRequest: new Set(), replacerafterRequest: new Set(), providers: new Map(),
    },
    pluginProcess: vi.fn(),
    customProviderStore: writable([]),
}))
vi.mock('../../../mcp/mcp', () => ({
    getTools: vi.fn(async () => []), callTool: vi.fn(async () => [{ type: 'text', text: '4' }]), decodeToolCall: vi.fn(), encodeToolCall: vi.fn(async () => ''),
}))
vi.mock('../../../transformers', () => ({ runTransformers: vi.fn(async () => ({ generated_text: '' })), runImageEmbedding: vi.fn() }))
vi.mock('../../../../storage/database.svelte', () => ({
    appVer: '0.0.0', presetTemplate: {}, changeToPreset: vi.fn(), setCurrentChat: vi.fn(), setDatabase: vi.fn(),
    getDatabase: vi.fn(() => h.db), getCurrentCharacter: vi.fn(), getCurrentChat: vi.fn(),
}))

import { newToolLoop } from '../../../request/toolLoop'
import { scheduledRequestRest } from '../scheduledRequestRest'

type Result = { type: string, result: unknown }

let requestChatDataMain: (arg: Record<string, unknown>, model: string, signal: AbortSignal | null) => Promise<Result>

beforeAll(async () => {
    requestChatDataMain = (await import('../../../request/request')).requestChatDataMain as never
}, 60_000)

const MODEL = 'claude-3-5-sonnet-20241022'
const MESSAGES = 'https://api.anthropic.com/v1/messages'
const TOOLS = [{ name: 'lookup', description: 'd', inputSchema: { type: 'object', properties: {} }, mcpURL: 'https://u.test/mcp' }]

function install(claudeBatching: boolean): void {
    for (const key of Object.keys(h.db)) { delete h.db[key] }
    Object.assign(h.db, {
        characters: [], enabledModules: [], modules: [], templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 0, banCharacterset: [],
        aiModel: MODEL, subModel: MODEL, claudeAPIKey: 'k', thinkingType: 'off', maxResponse: 100, temperature: 80, maxContext: 4000,
        seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, customModels: [], additionalParams: [], modelTools: [],
        cipherChat: false, newOAIHandle: false, useStreaming: true, useInstructPrompt: false, claudeBatching,
    } as unknown as Database)
}

beforeEach(() => {
    h.sent.length = 0
})

describe('a scheduled run with tools', () => {
    test.each([false, true])('T26s: with Claude Batching %s it goes to the messages endpoint and keeps the text before the tool', async (batching) => {
        install(batching)
        const rest = scheduledRequestRest({
            formated: [{ role: 'user', content: 'hi' }], maxTokens: 100, temperature: undefined,
            toolLoop: newToolLoop(new AbortController().signal), usagePurpose: 'utility', tools: TOOLS,
        })

        const result = await requestChatDataMain({ ...rest, staticModel: MODEL }, 'model', null)

        expect(h.sent).toEqual([MESSAGES, MESSAGES])
        expect(result).toMatchObject({ type: 'success', result: 'Let me count.\n\nIt is 4.' })
    })
})
