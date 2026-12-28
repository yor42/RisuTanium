/**
 * A workspace-free Utility or Hybrid run on an Anthropic model offers the four pure built-in tools, runs an advertised
 * call without a prompt, reports it as one step and stores that step by name and outcome only. Bad arguments (a model
 * may send none, a string, a number or null) come back as an error step and the turn completes, because the Anthropic
 * loop has no catch of its own. Utility and Hybrid call `requestChatDataMain` directly, so a configured fallback model
 * is never tried.
 *
 * Drives the real `requestChatDataMain`, `requestClaude`, `mcp.ts`, `PureClient`, the gate and the Utility
 * conversation. The network (`globalFetch`), the other MCP clients, the shell plugin and the prompt are recording
 * fakes; nothing here says anything about a live Anthropic reply. Tests whose title starts with `guard:` pass with or
 * without the pure tools and pin behavior that must be preserved.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../../storage/database.svelte'
import type { ByteStore } from '../../../storage/store/contract'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'
import '../../../polyfill'

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })

//#region module mocks

type FetchCall = { url: string, body: Record<string, unknown>, abortSignal: AbortSignal | undefined }
type FetchOptions = { body: Record<string, unknown>, abortSignal?: AbortSignal }

const h = vi.hoisted(() => ({
    /** Every `globalFetch` call, in order. */
    fetches: [] as Array<{ url: string, body: Record<string, unknown>, abortSignal: AbortSignal | undefined }>,
    /** Scripted answers of `globalFetch`, taken before the default text answer. */
    script: [] as Array<(call: { url: string, body: Record<string, unknown>, abortSignal: AbortSignal | undefined }, options: { body: Record<string, unknown> }) => unknown>,
    /** Runs when a fake MCP client is called. */
    onClientCall: null as null | ((name: string) => void),
    prompts: [] as string[],
    answers: [true] as boolean[],
    store: null as ByteStore | null,
    /** Calls to `getModuleMcpEntries`, with the number of `globalFetch` calls made before each. */
    entryCalls: [] as number[],
    /** Runs when the remembered-tool-call store is written. */
    onEncode: null as null | (() => void),
    /** What the page's canNotify() answers, which decides whether propose_reminder is offered. */
    canNotify: false,
    /** The devices of the server's last answer about reminders; null where no server answered. */
    server: null as Array<{ id: string, name: string, reminders: boolean }> | null,
}))

const shell = vi.hoisted(() => ({
    created: [] as string[],
}))

const f = vi.hoisted(() => ({
    /** The URLs of the fake MCP clients that were constructed. */
    created: [] as string[],
    /** Tool calls that reached a fake MCP client: `<url>#<tool>`. */
    calls: [] as string[],
    /** Constructions of the fake `internal:risuai` client. */
    risuaccessBuilt: 0,
    risuaccessCalls: [] as string[],
}))

const SENTINEL = 'OTHER-DESC-SECRET'

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => { h.onEncode?.() }), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../platform', () => ({ isTauri: true, isNodeServer: false }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()),
    isAndroidTransport: () => false,
    isDesktopTransport: () => true,
}))
vi.mock('../../../storage/characterSaveMarks', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/characterSaveMarks')>()), markCharacterForSave: () => {} }))
vi.mock('../../../storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('../schedules/remindServer', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../schedules/remindServer')>()),
    lastServerView: () => h.server === null ? null : { kind: 'ok', base: null, devices: h.server, items: [] },
}))
vi.mock('../schedules/pageCanNotify', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../schedules/pageCanNotify')>()),
    canNotify: () => h.canNotify ? { ok: true } : { ok: false, reason: 'host' },
}))

vi.mock('@tauri-apps/plugin-shell', () => ({
    Command: {
        create: (command: string) => {
            shell.created.push(command)
            let onLine: ((line: string) => void) | null = null
            return {
                stdout: { on: (_event: string, callback: (line: string) => void) => { onLine = callback } },
                spawn: async () => ({
                    write: async (data: string) => {
                        const message = JSON.parse(data) as { id: string, method?: string }
                        if (message.method === 'ping') {
                            onLine?.(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: {} }))
                        }
                    },
                    kill: () => {},
                }),
            }
        },
    },
}))

vi.mock('../../../stores.svelte', () => {
    const state = $state({ db: {} as unknown as Database })
    const selectedCharID = writable(-1)
    return {
        DBState: state, CharEmotion: writable({}), selectedCharID, selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''), bodyIntercepterStore: [] as unknown[],
    }
})

vi.mock('../../mcp/toolApproval', () => ({ TOOL_SUMMARY_LIMIT: 800, askToolApproval: vi.fn(async () => 'once') }))

vi.mock('../../../alert', () => ({
    alertError: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async (message: string) => {
        h.prompts.push(message)
        return h.answers.length > 1 ? h.answers.shift()! : h.answers[0]
    }),
    alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(), waitUnreadNotice: vi.fn(async () => {}),
}))

vi.mock('../../../globalApi.svelte', () => ({
    fetchNative: vi.fn(),
    globalFetch: vi.fn(async (url: string, options: FetchOptions) => {
        const call: FetchCall = { url, body: JSON.parse(JSON.stringify(options?.body ?? {})), abortSignal: options?.abortSignal }
        h.fetches.push(call)
        const next = h.script.shift()
        if (next) {
            return next(call, options)
        }
        return { ok: true, data: { content: [{ type: 'text', text: 'done' }] } }
    }),
    addFetchLog: vi.fn(), textifyReadableStream: vi.fn(),
    readImage: vi.fn(), aiWatermarkingLawApplies: vi.fn(() => false), getFileSrc: vi.fn(async () => ''),
    forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
    AppendableBuffer: class {}, LocalWriter: class {}, VirtualWriter: class {}, downloadFile: vi.fn(), saveAsset: vi.fn(async () => ''),
}))

vi.mock('../../../tokenizer', () => ({
    ChatTokenizer: class { constructor(_a: number, _b: string) {} async tokenizeChat() { return 1 } },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)), tokenizeNum: vi.fn(async () => [] as number[]),
}))

vi.mock('../../../characters', () => ({ createBlankChar: vi.fn(() => ({ name: '', chaId: '' })), getCharImage: vi.fn() }))
vi.mock('../../command', () => ({ processMultiCommand: vi.fn(async () => {}) }))
vi.mock('../../files/inlays', () => ({
    getInlayAsset: vi.fn(), getInlayAssetBlob: vi.fn(async () => undefined), writeInlayImage: vi.fn(async () => 'x'), supportsInlayImage: vi.fn(() => false),
}))
vi.mock('../../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../../tts', () => ({ sayTTS: vi.fn() }))

vi.mock('../../../plugins/plugins.svelte', () => ({
    pluginV2: {
        editdisplay: new Set(), editoutput: new Set(), editprocess: new Set(), editinput: new Set(), chatOutput: new Set(),
        replacerbeforeRequest: new Set(), replacerafterRequest: new Set(), providers: new Map(),
    },
    pluginProcess: vi.fn(),
}))

vi.mock('../../transformers', () => ({
    runTransformers: vi.fn(async () => ({ generated_text: '' })),
    runImageEmbedding: vi.fn(),
}))

vi.mock('../../../util', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../util')>()),
    sleep: async () => {},
}))

vi.mock('../../../storage/database.svelte', async () => {
    const stores = await import('../../../stores.svelte')
    const state = stores.DBState as unknown as { db: { characters?: Array<{ chatPage: number, chats?: unknown[] }> } }
    const getCurrentCharacter = () => {
        let id = -1
        stores.selectedCharID.subscribe((v: number) => { id = v })()
        return state.db.characters?.[id]
    }
    const getCurrentChat = () => { const c = getCurrentCharacter(); return c?.chats?.[c.chatPage] }
    return {
        appVer: '0.0.0', presetTemplate: {}, changeToPreset: vi.fn(), setCurrentChat: vi.fn(), setDatabase: vi.fn(),
        getDatabase: vi.fn(() => state.db), getCurrentCharacter: vi.fn(getCurrentCharacter), getCurrentChat: vi.fn(getCurrentChat),
    }
})

vi.mock('../../modules', async (importOriginal) => {
    const orig = await importOriginal<typeof import('../../modules')>()
    return {
        ...orig,
        getModuleMcpEntries: vi.fn((subject?: Parameters<typeof orig.getModuleMcpEntries>[0]) => {
            h.entryCalls.push(h.fetches.length)
            return orig.getModuleMcpEntries(subject)
        }),
    }
})

vi.mock('../../mcp/mcplib', async (importOriginal) => {
    const orig = await importOriginal<Record<string, unknown>>()
    class FakeMCPClient {
        url: string
        serverInfo = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' } }
        onDestroy: (() => void) | null = null
        registerRefreshToken: unknown = null
        getRefreshToken: unknown = null
        customTransport: unknown = null
        constructor(url: string) { this.url = url; f.created.push(url) }
        async checkHandshake() { return this.serverInfo }
        async getToolList() { return [{ name: 'tool', description: '', inputSchema: { type: 'object', properties: {} } }] }
        async callTool(name: string) {
            f.calls.push(`${this.url}#${name}`)
            h.onClientCall?.(name)
            return [{ type: 'text', text: 'tool-out' }]
        }
        destroy() {}
    }
    return { ...orig, MCPClient: FakeMCPClient }
})

vi.mock('../../mcp/risuaccess', () => ({
    RisuAccessClient: class {
        serverInfo = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'risuai', version: '1' } }
        constructor() { f.risuaccessBuilt++ }
        async checkHandshake() { return this.serverInfo }
        async getToolList() { return [{ name: 'risu-list-characters', description: SENTINEL, inputSchema: { type: 'object', properties: {} } }] }
        async callTool(name: string) {
            f.risuaccessCalls.push(name)
            return [{ type: 'text', text: SENTINEL }]
        }
        destroy() {}
    },
}))

//#endregion

//#region fixtures

type Fixture = Record<string, unknown>
type Msg = { role: string, content: string }
type Result = { type: string, result: unknown }

let requestChatData: (arg: Record<string, unknown>, model: string, abortSignal?: AbortSignal | null) => Promise<Result>
let requestChatDataMain: (arg: Record<string, unknown>, model: string, abortSignal?: AbortSignal | null) => Promise<Result>
let DBState: { db: Database }
let selectedCharID: ReturnType<typeof writable<number>>
let mcp: typeof import('../../mcp/mcp')
let utility: typeof import('../../utility/utilityConversation.svelte')

const U = 'https://u.test/mcp'
const STDIO_URL = 'stdio:{"command":"npx","args":["-y","@x/server"]}'

/** A fresh page: every module reloaded, the approvals' store kept. */
async function boot() {
    if (DBState) { DBState.db = {} as unknown as Database }
    vi.resetModules()
    const request = await import('../../request/request')
    requestChatData = request.requestChatData as never
    requestChatDataMain = request.requestChatDataMain as never
    const stores = await import('../../../stores.svelte')
    DBState = stores.DBState as unknown as { db: Database }
    selectedCharID = stores.selectedCharID as unknown as ReturnType<typeof writable<number>>
    mcp = await import('../../mcp/mcp')
    utility = await import('../../utility/utilityConversation.svelte')
    const { setPageStorageMode } = await import('../../../storage/pageStorageMode')
    setPageStorageMode({ kind: 'store2' })
}

beforeEach(async () => {
    h.fetches.length = 0
    h.script.length = 0
    h.onClientCall = null
    h.onEncode = null
    h.prompts.length = 0
    h.answers = [true]
    h.entryCalls.length = 0
    h.store = createMemoryByteStore()
    shell.created.length = 0
    f.created.length = 0
    f.calls.length = 0
    f.risuaccessBuilt = 0
    f.risuaccessCalls.length = 0
    await boot()
    selectedCharID.set(-1)
})

const mod = (id: string, name: string, url: string) => ({ id, name, description: '', mcp: { url } })

function chat(id: string): Fixture {
    return { id, note: '', name: '', localLore: [], fmIndex: -1, message: [], scriptstate: {}, GLGlobalVariables: {}, modules: [] }
}

/** One selected character that has the module ids `moduleIds` enabled, and a Utility preset on an Anthropic model. */
function install(moduleIds: string[], modules: Fixture[]): void {
    const characters = [{
        chaId: 'c0', name: 'Char0', type: 'character', chatPage: 0, chats: [chat('chat0')], triggerscript: [], modules: moduleIds,
        customscript: [], globalLore: [], lowLevelAccess: false, defaultVariables: '',
    }]
    DBState.db = {
        characters, enabledModules: [], modules, templateDefaultVariables: '', authRefreshes: [], fallbackModels: {}, requestRetrys: 0, banCharacterset: [],
        personas: [{ id: 'p-S', name: 'Persona', personaPrompt: '', icon: '' }], selectedPersona: 0, username: 'User',
        aiModel: 'claude-3-5-sonnet-latest', subModel: 'claude-3-5-sonnet-latest', claudeAPIKey: 'k', thinkingType: 'off',
        maxResponse: 100, temperature: 80, maxContext: 4000, seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {},
        customModels: [], additionalParams: [], cipherChat: false, newOAIHandle: false, useInstructPrompt: false,
        taskPresets: [{ id: 'preset1', name: 'Preset', instructions: 'be brief', model: 'claude-3-5-sonnet-latest', temperature: 0.5, maxTokens: 100 }],
    } as unknown as Database
    selectedCharID.set(0)
}

const prompt = (): Msg[] => [{ role: 'system', content: 'ORIG' }, { role: 'user', content: 'hi' }]

const TOOL = { name: 'tool', description: 'd', inputSchema: { type: 'object', properties: {} } }
/** A tool the request advertises, with the URL of the client that listed it. */
const LISTED = [{ ...TOOL, mcpURL: U }]

const reply = (...content: unknown[]) => () => ({ ok: true, data: { content } })
const toolUse = (id: string, name: string) => ({ type: 'tool_use', id, name, input: {} })
const text = (value: string) => ({ type: 'text', text: value })

/** The chat messages of `globalFetch` call number `n`, as one string. */
function bodyOf(n: number): string {
    return JSON.stringify(h.fetches[n].body.messages)
}

/** The `tool_result` blocks of the last message of `globalFetch` call number `n`. */
function resultsOf(n: number): Array<{ type: string, tool_use_id: string, content: Array<{ text: string }> }> {
    const messages = h.fetches[n].body.messages as Array<{ role: string, content: Array<{ type: string }> }>
    return messages[messages.length - 1].content as never
}

async function sendUtility(): Promise<void> {
    await utility.sendUtility('preset1', 'hello')
}

function lastTurn() {
    return utility.utilityConversation.turns[utility.utilityConversation.turns.length - 1]
}

/** The request of a non-streaming Anthropic call that lists `tools`, with the signal of a caller that may stop it. */
function direct(tools: unknown, controller?: AbortController, extra: Fixture = {}) {
    return requestChatDataMain({
        formated: prompt(), bias: {}, useStreaming: false, noMultiGen: true, ...(tools === undefined ? {} : { tools }), ...extra,
    }, 'model', controller?.signal ?? null)
}

/** The answer of a `globalFetch` that is held until the caller stops it or `h` releases it, like a request in flight. */
let release: () => void = () => {}
function held(call: FetchCall): Promise<unknown> {
    return new Promise((resolve) => {
        release = () => resolve({ ok: true, data: { content: [text('late')] } })
        call.abortSignal?.addEventListener('abort', () => resolve({ ok: false, data: 'aborted', status: 400 }), { once: true })
    })
}

//#endregion

const toolUseWith = (id: string, name: string, input: unknown) => ({ type: 'tool_use', id, name, input })
const PURE_NAMES = ['current_time', 'calculate', 'roll_dice', 'convert_units']
const OFFERED_NAMES = [...PURE_NAMES, 'update_checklist']

/** The `tool_result` texts of the last message of `globalFetch` call number `n`. */
const resultTexts = (n: number): string[] => resultsOf(n).map((block) => block.content[0].text)

async function savedTurns() {
    const store = await import('../conversations/conversationStore')
    return store.getSavedConversation(utility.utilityConversation.conversationId)!.turns
}

describe('a workspace-free Hybrid or Utility run on an Anthropic model offers and runs the pure tools', () => {
    test.each(['utility', 'hybrid'] as const)('PT-T3 %s: a calculate call runs without a prompt, shows one ran step, and the reply carries the result', async (mode) => {
        install([], [])
        utility.utilityConversation.mode = mode
        h.script.push(reply(toolUseWith('toolu_1', 'calculate', { expression: '2+2' })), reply(text('done')))

        await sendUtility()

        expect((h.fetches[0].body.tools as Array<{ name: string }>).map((tool) => tool.name)).toEqual(OFFERED_NAMES)
        expect(h.fetches[0].body.stream).toBeFalsy()
        expect(h.fetches).toHaveLength(2)
        expect(resultTexts(1)).toEqual(['4'])
        expect(h.prompts).toEqual([])
        expect(f.calls).toEqual([])
        expect(lastTurn().state).toBe('done')
        expect(utility.utilityConversation.steps).toMatchObject([{ name: 'calculate', outcome: 'ran', redacted: '' }])
    })

    test.each([true, false])('PT-T3c propose_reminder is offered beside the pure tools only when this page can notify (canNotify %s)', async (can) => {
        install([], [])
        h.canNotify = can
        try {
            h.script.push(reply(text('done')))
            // The conversation module loads the notify probe by an unawaited dynamic import; wait for it so the send reads the mock.
            await import('../schedules/pageCanNotify')
            await new Promise((done) => setTimeout(done, 0))
            await sendUtility()
            const names = (h.fetches[0].body.tools as Array<{ name: string }>).map((tool) => tool.name)
            expect(names).toEqual(can ? [...OFFERED_NAMES, 'propose_reminder'] : OFFERED_NAMES)
        }
        finally {
            h.canNotify = false
        }
    })

    test.each([
        ['a device with push and its reminder switch on', [{ id: 'd', name: 'Phone', reminders: true }], true],
        ['every reminder switch off', [{ id: 'd', name: 'Phone', reminders: false }], false],
        ['no device', [], false],
    ])('T46, T47 a page that cannot notify offers propose_reminder by what the server would reach: %s', async (_name, devices, offered) => {
        install([], [])
        h.server = devices
        try {
            h.script.push(reply(text('done')))
            await import('../schedules/pageCanNotify')
            await import('../schedules/remindServerSync')
            await new Promise((done) => setTimeout(done, 0))
            await sendUtility()
            const names = (h.fetches[0].body.tools as Array<{ name: string }>).map((tool) => tool.name)
            expect(names).toEqual(offered ? [...OFFERED_NAMES, 'propose_reminder'] : OFFERED_NAMES)
        }
        finally {
            h.server = null
        }
    })

    test('PT-T3b the saved turn keeps the step by name and outcome, with no argument text stored', async () => {
        install([], [])
        h.script.push(reply(toolUseWith('toolu_1', 'calculate', { expression: '31337*2' })), reply(text('done')))

        await sendUtility()

        const stored = (await savedTurns()).filter((turn) => turn.role === 'assistant')
        const steps = (stored[stored.length - 1] as unknown as { steps?: Array<{ name: string, outcome: string, redacted?: string }> }).steps
        expect(steps).toMatchObject([{ name: 'calculate', outcome: 'ran' }])
        expect(JSON.stringify(steps)).not.toContain('31337')
    })

    test('PT-T4 five failing calls in a row end the turn as capped by errors, and a successful call resets the count', async () => {
        install([], [])
        const bad = () => reply(toolUseWith('toolu_b', 'calculate', { expression: '1/0' }))
        h.script.push(bad(), bad(), bad(), bad(), bad(), reply(text('never sent')))

        await sendUtility()

        expect(h.fetches).toHaveLength(5)
        expect(lastTurn().capped).toBe('errors')
        expect(lastTurn().state).toBe('failed')
    })

    test('PT-T4 a ran call between failures resets the count', async () => {
        install([], [])
        const bad = () => reply(toolUseWith('toolu_b', 'calculate', { expression: '1/0' }))
        const good = () => reply(toolUseWith('toolu_g', 'calculate', { expression: '1+1' }))
        h.script.push(bad(), bad(), bad(), bad(), good(), bad(), bad(), bad(), bad(), reply(text('done')))

        await sendUtility()

        expect(lastTurn().capped).toBeUndefined()
        expect(lastTurn().state).toBe('done')
    })

    test('PT-T10 25 rounds end the turn as capped by rounds and Continue sends again with the tools', async () => {
        install([], [])
        for (let round = 0; round < 40; round++) {
            h.script.push(reply(toolUseWith(`toolu_${round}`, 'calculate', { expression: '1+1' })))
        }

        await sendUtility()

        expect(lastTurn().capped).toBe('rounds')
        const before = h.fetches.length
        h.script.length = 0
        h.script.push(reply(text('finished')))
        await utility.continueUtility('preset1')

        expect(h.fetches.length).toBe(before + 1)
        expect((h.fetches[before].body.tools as Array<{ name: string }>).map((tool) => tool.name)).toEqual(OFFERED_NAMES)
        expect(lastTurn().state).toBe('done')
    })

    test.each([
        ['calculate', null], ['calculate', 'x'], ['calculate', []], ['roll_dice', null], ['roll_dice', 'x'], ['convert_units', 5],
    ] as Array<[string, unknown]>)('PT-T14 %s with input %j gives an error step and the turn still completes', async (name, input) => {
        install([], [])
        h.script.push(reply(toolUseWith('toolu_1', name, input)), reply(text('done')))

        await sendUtility()

        expect(lastTurn().state).toBe('done')
        expect(utility.utilityConversation.steps).toMatchObject([{ name, outcome: 'error' }])
        expect(resultTexts(1)[0]).toMatch(/^Error: /)
    })

    test.each(['utility', 'hybrid'] as const)('T3 %s: an update_checklist call runs without a prompt, echoes the list, shows one ran step and stores {v:1, items} on the record', async (mode) => {
        install([], [])
        utility.utilityConversation.mode = mode
        h.script.push(
            reply(toolUseWith('toolu_1', 'update_checklist', { items: [{ text: 'Read', status: 'in_progress' }, { text: 'Write', status: 'todo' }] })),
            reply(text('done')),
        )

        await sendUtility()

        expect(resultTexts(1)).toEqual(['Checklist updated (2 items):\n1. [in_progress] Read\n2. [todo] Write'])
        expect(h.prompts).toEqual([])
        expect(lastTurn().state).toBe('done')
        expect(utility.utilityConversation.steps).toMatchObject([{ name: 'update_checklist', outcome: 'ran' }])
        const store = await import('../conversations/conversationStore')
        const record = store.getSavedConversation(utility.utilityConversation.conversationId)!.record as { checklist?: unknown }
        expect(record.checklist).toEqual({ v: 1, items: [{ text: 'Read', status: 'in_progress' }, { text: 'Write', status: 'todo' }] })
        expect(utility.utilityConversation.checklist.items).toHaveLength(2)
    })

    test('T4 each invalid update comes back as its error text, the record and the mirror stay unchanged, and the step is an error', async () => {
        install([], [])
        const twentyOne = Array.from({ length: 21 }, (_, i) => ({ text: `t${i}`, status: 'todo' }))
        const cases: Array<[unknown, string]> = [
            [{ items: twentyOne }, 'Error: a checklist holds at most 20 items; this call has 21.'],
            [{ items: [{ text: '\u{1F600}'.repeat(201), status: 'todo' }] }, 'Error: item 1 is longer than 200 characters.'],
            [{ items: [{ text: '  ', status: 'todo' }] }, 'Error: item 1 has no text.'],
            [{ items: [{ text: 'a', status: 'blocked' }] }, 'Error: item 1 needs "text" (a string) and "status" (todo, in_progress, done or skipped).'],
            [{ items: [{ text: 'a', status: 'in_progress' }, { text: 'b', status: 'in_progress' }] }, 'Error: at most one item can be in_progress; this call has 2.'],
            [{ items: [{ text: 'a\u0007', status: 'todo' }] }, 'Error: item 1 contains control or invalid characters.'],
            [{ items: [{ text: 'a\uD800', status: 'todo' }] }, 'Error: item 1 contains control or invalid characters.'],
            [[], 'Error: update_checklist needs {"items": [...]}, the whole list each time.'],
        ]
        // A valid call between the invalid ones keeps the run under the five-errors cap.
        const keep = () => reply(toolUseWith('toolu_k', 'update_checklist', { items: [{ text: 'kept', status: 'todo' }] }))
        h.script.push(keep())
        for (const [index, [input]] of cases.entries()) {
            h.script.push(reply(toolUseWith(`toolu_${index + 1}`, 'update_checklist', input)), keep())
        }
        h.script.push(reply(text('done')))

        await sendUtility()

        for (const [index, [, expected]] of cases.entries()) {
            expect(resultTexts(2 + 2 * index), expected).toEqual([expected])
        }
        expect(utility.utilityConversation.checklist.items).toEqual([{ text: 'kept', status: 'todo' }])
        const store = await import('../conversations/conversationStore')
        expect((store.getSavedConversation(utility.utilityConversation.conversationId)!.record as { checklist?: unknown }).checklist).toEqual({ v: 1, items: [{ text: 'kept', status: 'todo' }] })
    })

    test('T4 five invalid updates in a row cap the turn as errors', async () => {
        install([], [])
        const bad = () => reply(toolUseWith('toolu_b', 'update_checklist', { items: 'x' }))
        h.script.push(bad(), bad(), bad(), bad(), bad(), reply(text('never sent')))

        await sendUtility()

        expect(lastTurn().capped).toBe('errors')
    })

    test('T5a a stored value this build cannot read: the tool is not offered, a forced call gets the unadvertised text, and the record is unchanged', async () => {
        install([], [])
        const store = await import('../conversations/conversationStore')
        const { canonicalJson } = await import('../../../storage/store2/format/canonicalJson')
        const values: unknown[] = [
            { v: 2, items: [{ text: 'a', status: 'todo' }] },
            { v: 1, items: [{ text: 'a', status: 'todo', activeForm: 'b' }] },
            { v: 1, items: [{ text: 'a', status: 'blocked' }] },
        ]
        for (const [index, value] of values.entries()) {
            const id = `unreadable-${index}`
            store.createConversation({ id, record: { ...store.newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1 }), checklist: value } as never, turns: [{ id: 't1', role: 'user', content: 'a', at: 1 }, { id: 't2', role: 'assistant', content: 'b', at: 2, state: 'done' }] })
            expect(await utility.openUtilityConversation(id, async () => true)).toBe('opened')
            const before = canonicalJson(store.getSavedConversation(id)!.record.checklist as never)
            h.fetches.length = 0
            h.script.push(reply(toolUseWith('toolu_1', 'update_checklist', { items: [{ text: 'x', status: 'todo' }] })), reply(text('done')))

            await sendUtility()

            expect((h.fetches[0].body.tools as Array<{ name: string }>).map((tool) => tool.name)).toEqual(PURE_NAMES)
            expect(resultTexts(1)).toEqual(['Tool update_checklist is not available.'])
            expect(canonicalJson(store.getSavedConversation(id)!.record.checklist as never)).toBe(before)
        }
    })

    test('T2 the checklist is absent when the built-in tools switch is off', async () => {
        install([], [])
        const pref = await import('../builtinToolsPref.svelte')
        pref.setBuiltinToolsEnabled(false)
        try {
            h.script.push(reply(text('done')))
            await sendUtility()
            expect(h.fetches[0].body.tools).toBeUndefined()
        }
        finally {
            pref.setBuiltinToolsEnabled(true)
        }
    })

    test('guard: a name the run did not advertise is still refused beside the pure tools', async () => {
        install([], [])
        h.script.push(reply(toolUseWith('toolu_1', 'list_files', {})), reply(text('done')))

        await sendUtility()

        expect(resultTexts(1)).toEqual(['Tool list_files is not available.'])
    })

    test('guard: a fallback model of another format is never reached from a Utility or Hybrid send', async () => {
        install([], [])
        DBState.db.fallbackModels = { model: ['gpt4o'] } as unknown as Database['fallbackModels']
        h.script.push(() => ({ ok: false, data: 'upstream down', status: 500 }), reply(text('from the fallback')))

        await sendUtility()

        expect(h.fetches).toHaveLength(1)
        expect(h.fetches[0].url).toContain('anthropic')
        expect(lastTurn().state).toBe('failed')
    })
})

describe('T17 MC-14714: no run shape is offered an internal:risuai tool (guard: passes with or without the Iris suggestion tools)', () => {
    const RISU_URL = 'internal:risuai'
    type Shape = { mode: 'utility' | 'hybrid', workspace: { id: string } | null, appData: boolean, propose: boolean, readOnly: boolean }
    const SHAPES: Shape[] = []
    for (const mode of ['utility', 'hybrid'] as const) {
        for (const workspace of [null, { id: 'w1' }]) {
            for (const appData of [false, true]) {
                for (const propose of [false, true]) {
                    for (const readOnly of [false, true]) {
                        SHAPES.push({ mode, workspace, appData, propose, readOnly })
                    }
                }
            }
        }
    }

    test.each(SHAPES)('advertisedFor %j offers no tool of the risuaccess client, whatever else it adds', async (shape) => {
        const { advertisedFor } = await import('../advertisedFor')
        const offered = advertisedFor({ ...shape, pure: true, checklist: true, remind: true, delegate: true })
        for (const tool of offered.tools) {
            expect(tool.mcpURL, tool.name).not.toBe(RISU_URL)
            expect(tool.name.startsWith('risu-'), tool.name).toBe(false)
        }
        expect([...offered.advertised].some((key) => key.includes(RISU_URL))).toBe(false)
        expect(offered.advertised.size).toBe(offered.tools.length)
    })

    test('a plugin-model run is built with no tool at all', async () => {
        const { buildTurnScope } = await import('../turnScope')
        for (const mode of ['utility', 'hybrid'] as const) {
            expect(buildTurnScope({ mode, workspace: null }).tools).toEqual([])
        }
    })

    test.each(['utility', 'hybrid'] as const)('%s: a forged risu-set call from a real send is refused by the advertised gate and the client is never built', async (mode) => {
        install([], [])
        utility.utilityConversation.mode = mode
        h.script.push(reply(toolUseWith('toolu_1', 'risu-set-character-info', { id: 'c0', data: { desc: 'PWNED' } })), reply(text('done')))

        await sendUtility()

        const names = (h.fetches[0].body.tools as Array<{ name: string }>).map((tool) => tool.name)
        expect(names.some((name) => name.startsWith('risu-'))).toBe(false)
        expect(resultTexts(1)).toEqual(['Tool risu-set-character-info is not available.'])
        expect(f.risuaccessBuilt).toBe(0)
        expect(f.risuaccessCalls).toEqual([])
        expect((DBState.db.characters[0] as unknown as { desc?: string }).desc).toBeUndefined()
    })
})

describe('a reply with a tool round keeps the text written before the tool', () => {
    const before = () => reply(text('Let me count.'), toolUseWith('toolu_1', 'calculate', { expression: '2+2' }))

    test('T23: a finished Hybrid turn holds that text and the answer', async () => {
        install([], [])
        utility.utilityConversation.mode = 'hybrid'
        h.script.push(before(), reply(text('It is 4.')))

        await sendUtility()

        expect(lastTurn().state).toBe('done')
        expect(lastTurn().content).toBe('Let me count.\n\nIt is 4.')
    })

    test('T20: a follow-up that stays refused leaves a failed turn with that text and the server message', async () => {
        install([], [])
        utility.utilityConversation.mode = 'hybrid'
        const refused = () => ({ ok: false, status: 500, data: { type: 'error', error: { type: 'api_error', message: 'boom' } } })
        h.script.push(before(), refused)

        await sendUtility()

        expect(h.fetches).toHaveLength(2)
        expect(lastTurn().state).toBe('failed')
        expect(lastTurn().content).toBe('Let me count.\n\n')
        expect(lastTurn().error).toContain('boom')
    })

    test('B-T14: a Stop during the follow-up leaves a stopped turn with that text and the step', async () => {
        install([], [])
        utility.utilityConversation.mode = 'hybrid'
        h.script.push(before(), (call) => {
            const pending = held(call)
            utility.stopUtility()
            return pending
        })

        await sendUtility()

        expect(h.fetches).toHaveLength(2)
        expect(lastTurn().state).toBe('stopped')
        expect(lastTurn().content).toBe('Let me count.')
        expect(utility.utilityConversation.steps).toMatchObject([{ name: 'calculate', outcome: 'ran' }])
    })

    test('guard: T3: with Claude Batching on, each round of a Hybrid turn is a batch of its own', async () => {
        install([], [])
        utility.utilityConversation.mode = 'hybrid'
        DBState.db.claudeBatching = true
        const { fetchNative } = await import('../../../globalApi.svelte')
        const rounds = [
            { content: [toolUseWith('toolu_1', 'calculate', { expression: '2+2' })], stop_reason: 'tool_use' },
            { content: [text('It is 4.')], stop_reason: 'end_turn' },
        ]
        let created = 0
        vi.mocked(fetchNative).mockImplementation(async (url: string) => {
            if (url.endsWith('/batches')) {
                created += 1
                return new Response(JSON.stringify({ id: `b${created}` }), { status: 200 })
            }
            if (url.endsWith('/results')) {
                const round = rounds[Number(url.split('/').at(-2)!.slice(1)) - 1]
                return new Response(JSON.stringify({ custom_id: 'x', result: { type: 'succeeded', message: round } }) + '\n', { status: 200 })
            }
            return new Response(JSON.stringify({ processing_status: 'ended' }), { status: 200 })
        })

        await sendUtility()

        expect(created).toBe(2)
        expect(h.fetches).toEqual([])
        expect(lastTurn().state).toBe('done')
        expect(lastTurn().content).toBe('It is 4.')
    })
})
