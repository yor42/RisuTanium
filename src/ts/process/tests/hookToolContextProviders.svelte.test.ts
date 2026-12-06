/**
 * An after-tool context rule reaches the model through each provider loop that reads a tool result (#1270 H2a): the
 * OpenAI chat `role: 'tool'` message, the Anthropic `tool_result` and the Gemini `functionResponse`. The Responses loop
 * takes the first text part like the OpenAI chat loop and is covered at the `callMCPTool` level.
 *
 * Drives the real `requestChatDataMain`, the real provider request modules, the real `mcp.ts` and the real gate with a
 * workspace-bound run; the rule is written by the real H1 mutator `addHookRule`. The network (`globalFetch`,
 * `fetchNative`), the MCP client, the prompt and the tokenizer are recording fakes, so nothing here says anything about a
 * native backend or a live provider reply. The Gemini request body is asserted as serialized text: a JSON first part
 * becomes `{data: string}` there, which is a known limitation and not asserted.
 *
 * (R) = regression reproducer: its first assertion is the base observable, so it fails by assertion before the hooks exist.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'
import '../../polyfill'
import { newToolLoop } from '../request/toolLoop'
import type { HookRuleInput } from '../utility/workspace/workspaceConfig'

//#region module mocks

const h = vi.hoisted(() => ({
    /** Every provider request, `globalFetch` and `fetchNative` together: the URL and the serialized body. */
    requests: [] as Array<{ url: string, body: string }>,
    /** The answer to request number `index`. */
    responder: null as null | ((index: number) => unknown),
    /** Every tool call a fake MCP client received. */
    calls: [] as string[],
}))

function serialized(body: unknown): string {
    return typeof body === 'string' ? body : JSON.stringify(body ?? null)
}

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('@tauri-apps/plugin-shell', () => ({ Command: { create: () => { throw new Error('no program may start in this file') } } }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../platform', () => ({ isTauri: true, isNodeServer: false }))
vi.mock('../../storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../storage/tauriByteTransport')>()),
    isAndroidTransport: () => false,
    isDesktopTransport: () => true,
}))
vi.mock('../../storage/characterSaveMarks', () => ({ markCharacterForSave: () => {} }))

vi.mock('../../stores.svelte', () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''), bodyIntercepterStore: [] as unknown[],
    }
})

vi.mock('../mcp/toolApproval', () => ({ TOOL_SUMMARY_LIMIT: 800, askToolApproval: vi.fn(async () => 'once') }))

vi.mock('../../alert', () => ({
    alertError: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(), waitUnreadNotice: vi.fn(async () => {}),
}))

vi.mock('../../globalApi.svelte', () => ({
    fetchNative: vi.fn(async (url: string, options: { body?: unknown }) => {
        const index = h.requests.length
        h.requests.push({ url, body: serialized(options?.body) })
        return h.responder!(index)
    }),
    globalFetch: vi.fn(async (url: string, options: { body?: unknown }) => {
        const index = h.requests.length
        h.requests.push({ url, body: serialized(options?.body) })
        return h.responder!(index)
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

vi.mock('../mcp/mcplib', async (importOriginal) => {
    const orig = await importOriginal<Record<string, unknown>>()
    class FakeMCPClient {
        url: string
        serverInfo = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' } }
        onDestroy: (() => void) | null = null
        registerRefreshToken: unknown = null
        getRefreshToken: unknown = null
        customTransport: unknown = null
        constructor(url: string) { this.url = url }
        async checkHandshake() { return this.serverInfo }
        async getToolList() { return [{ name: 'lookup', description: '', inputSchema: { type: 'object', properties: {} } }] }
        async callTool(name: string) {
            h.calls.push(`${this.url}#${name}`)
            return [{ type: 'text', text: 'tool-out' }]
        }
        destroy() {}
    }
    return { ...orig, MCPClient: FakeMCPClient }
})

//#endregion

//#region fixtures

type Fixture = Record<string, unknown>
type Kind = 'A1' | 'O1' | 'G1'
type Loop = { kind: Kind, model: string, extra: Fixture }

let requestChatDataMain: (arg: Record<string, unknown>, model: string, abortSignal?: AbortSignal | null) => Promise<{ type: string, result: unknown }>
let DBState: { db: Database }
let selectedCharID: ReturnType<typeof writable<number>>
let addHookRule: (workspaceId: string, input: HookRuleInput) => { ok: boolean }

const U = 'https://u.test/mcp'
const TOOLS = [{ name: 'lookup', description: 'd', inputSchema: { type: 'object', properties: { q: { type: 'number' } } }, mcpURL: U }]
const ARGS = '{"q":1}'
const CONTEXT = '[Workspace rule: L] T'

const LOOPS: Loop[] = [
    { kind: 'A1', model: 'claude-opus-5', extra: { claudeAPIKey: 'k', thinkingType: 'off' } },
    { kind: 'O1', model: 'gpt4o', extra: {} },
    { kind: 'G1', model: 'gemini-3.8-flash', extra: { google: { accessToken: 'k' } } },
]

beforeEach(async () => {
    h.requests.length = 0
    h.calls.length = 0
    h.responder = null
    vi.resetModules()
    const request = await import('../request/request')
    requestChatDataMain = request.requestChatDataMain as never
    const stores = await import('../../stores.svelte')
    DBState = stores.DBState as unknown as { db: Database }
    selectedCharID = stores.selectedCharID as unknown as ReturnType<typeof writable<number>>
    const { setPageStorageMode } = await import('../../storage/pageStorageMode')
    setPageStorageMode({ kind: 'store2' })
    addHookRule = (await import('../utility/workspace/workspaceConfig')).addHookRule as never
})

function installDb(loop: Loop): void {
    const character = {
        chaId: 'a', name: 'AliceName', type: 'character', chatPage: 0, triggerscript: [], modules: [], customscript: [], globalLore: [],
        lowLevelAccess: false, defaultVariables: '',
        chats: [{ id: 'cA', note: '', name: '', localLore: [], fmIndex: -1, message: [], scriptstate: {}, GLGlobalVariables: {}, modules: [] }],
    }
    DBState.db = {
        characters: [character], enabledModules: [], modules: [], templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 2, banCharacterset: [],
        aiModel: loop.model, subModel: loop.model, maxResponse: 100, temperature: 80, maxContext: 4000, username: 'GlobalUser',
        personas: [{ id: 'p-S', name: 'Persona', personaPrompt: '', icon: '' }], selectedPersona: 0,
        seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, customModels: [], additionalParams: [],
        cipherChat: false, newOAIHandle: false, useStreaming: false, openAIKey: 'k', useInstructPrompt: false,
        utilityWorkspaces: [{ id: 'ws-1', name: 'W', createdAt: 1, files: [] }],
        ...loop.extra,
    } as unknown as Database
    selectedCharID.set(0)
}

const okJson = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) })

function toolAnswer(kind: Kind): unknown {
    switch (kind) {
        case 'A1': return { ok: true, data: { content: [{ type: 'tool_use', id: 'c1', name: 'lookup', input: { q: 1 } }] } }
        case 'O1': return { ok: true, data: { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'lookup', arguments: ARGS } }] } }] } }
        case 'G1': return okJson({ candidates: [{ content: { parts: [{ functionCall: { name: 'lookup', args: { q: 1 } } }] } }] })
    }
}

function textAnswer(kind: Kind): unknown {
    switch (kind) {
        case 'A1': return { ok: true, data: { content: [{ type: 'text', text: 'done' }] } }
        case 'O1': return { ok: true, data: { choices: [{ message: { role: 'assistant', content: 'done' } }] } }
        case 'G1': return okJson({ candidates: [{ content: { parts: [{ text: 'done' }] } }] })
    }
}

//#endregion

describe('an after-tool context rule reaches the follow-up request of each provider loop', () => {
    test.each(LOOPS.map((loop) => [loop.kind, loop] as const))('(R) W5p %s the follow-up request carries the rule text next to the tool output', async (_kind, loop) => {
        installDb(loop)
        const rule: HookRuleInput = { label: 'L', on: 'after-tool-call', do: 'context', when: { tools: ['lookup'] }, text: 'T' }
        expect(addHookRule('ws-1', rule)).toEqual({ ok: true })
        h.responder = (index) => index === 0 ? toolAnswer(loop.kind) : textAnswer(loop.kind)
        const toolLoop = newToolLoop(null)
        toolLoop.workspace = { id: 'ws-1' }

        const result = await requestChatDataMain({
            formated: [{ role: 'system', content: 'ORIG' }, { role: 'user', content: 'hi' }], bias: {}, useStreaming: false, noMultiGen: true, tools: TOOLS, toolLoop,
        }, 'model')

        expect(h.requests[1]?.body).toContain(CONTEXT)
        expect(h.requests).toHaveLength(2)
        expect(h.requests[1].body).toContain('tool-out')
        expect(h.calls).toEqual([`${U}#lookup`])
        expect(result.type).toBe('success')
    })
})
