/**
 * A Hybrid run reaches no plugin body interceptor, end to end (#1271 S1). The run is the real `sendUtility` over the real
 * `requestChatDataMain`, `globalFetch` and `fetchNative`: Hybrid, no workspace, streamed, a GoogleCloud model whose streamed
 * reply carries `usageMetadata` and is read to the end. An installed body interceptor records every kind it is called with.
 *
 * RR: red on the base only through the seam: `utilityConversation.mode` is ignored there, so the run is not registered and
 * the interceptor sees the request and the reply metadata. The loop-level check this relies on is already on the base, so
 * this is not an interceptor-loop reproducer. The Utility run without a workspace is the control that proves the interceptor
 * is reachable: it sees the same calls.
 *
 * Mocked: the platform packages, the page's `fetch` (a fake proxy answering a streamed reply), the stores and the collaborators
 * of the request path. Nothing here says anything about a native backend or a live provider.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../../storage/database.svelte'
import '../../../polyfill'

//#region module mocks

const h = vi.hoisted(() => ({
    interceptors: [] as Array<{ id: string, scriptHash?: string, callback: (body: unknown, type: string) => Promise<unknown> }>,
    seen: [] as string[],
    sent: [] as Array<{ url: string, body: string }>,
    replies: [] as Array<{ status: number, sse: string }>,
}))

vi.mock('../../request/vertexToken', () => ({ vertexAccessToken: async () => ({ kind: 'token', token: 'cached-token' }), vertexTokenTicket: () => 0 }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/api/core', () => ({ convertFileSrc: vi.fn((p: string) => p), invoke: vi.fn() }))
vi.mock('@tauri-apps/api/path', () => ({ appDataDir: vi.fn(async () => '/appdata'), join: vi.fn(async (...p: string[]) => p.join('/')), basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/plugin-shell', () => ({ open: vi.fn(async () => {}) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: vi.fn() }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: vi.fn(async () => null), open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => vi.fn()) }))
vi.mock('src/ts/vendor/streamSaver', () => ({ default: { useBlobFallback: false, createWriteStream: () => ({ ready: Promise.resolve(), writable: { getWriter: () => ({ write: async () => {}, close: async () => {} }) } }) } }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
vi.mock('../../../storage/characterSaveMarks', () => ({ markCharacterForSave: vi.fn(), installCharacterSaveMarks: vi.fn(), appendIfAbsent: vi.fn() }))

vi.mock('../../../stores.svelte', () => ({
    DBState: { db: {} },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    botMakerMode: writable(false), LoadingStatusState: { text: '' }, savingStoppedReason: writable(null),
    frozenSaveKeysStore: writable([]), peerWaitingStatus: writable(null), MobileGUI: writable(false), loadedStore: writable(false),
    bodyIntercepterStore: h.interceptors,
}))

vi.mock('../../../alert', () => ({
    alertError: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(),
    alertMd: vi.fn(), waitAlert: vi.fn(async () => {}), alertNormalWait: vi.fn(), alertAddCharacter: vi.fn(),
}))

vi.mock('../../../storage/nodeStorage', () => ({ getNodeServerProxyAuth: vi.fn(async () => null) }))
vi.mock('../../../update', () => ({ checkRisuUpdate: vi.fn(async () => {}) }))
vi.mock('../../../plugins/plugins.svelte', () => ({
    loadPlugins: vi.fn(async () => {}),
    pluginV2: {
        editdisplay: new Set(), editoutput: new Set(), editprocess: new Set(), editinput: new Set(), chatOutput: new Set(),
        replacerbeforeRequest: new Set(), replacerafterRequest: new Set(), providers: new Map(),
    },
    pluginProcess: vi.fn(),
}))
vi.mock('../../../characterCards', () => ({ characterURLImport: vi.fn(), hubURL: 'https://example.invalid' }))
vi.mock('../../../storage/dbChangeEffects.svelte', () => ({ registerDbChangeEffects: vi.fn() }))
vi.mock('../../../storage/autoStorage', () => ({ AutoStorage: class { async getItem() { return null } async setItem() {} async keys() { return [] as string[] } async removeItem() {} } }))
vi.mock('../../../gui/animation', () => ({ updateAnimationSpeed: vi.fn() }))
vi.mock('../../../gui/colorscheme', () => ({ updateColorScheme: vi.fn(), updateTextThemeAndCSS: vi.fn() }))
vi.mock('../../../observer.svelte', () => ({ startObserveDom: vi.fn() }))
vi.mock('../../../gui/guisize', () => ({ updateGuisize: vi.fn() }))
vi.mock('../../../hotkey', () => ({ initMobileGesture: vi.fn() }))
vi.mock('../../modules', () => ({ moduleUpdate: vi.fn(async () => {}) }))
vi.mock('../../coldstorage.svelte', () => ({ getColdStorageItem: vi.fn() }))

vi.mock('../../../tokenizer', () => ({
    ChatTokenizer: class { constructor(_a: number, _b: string) {} async tokenizeChat() { return 1 } },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)), tokenizeNum: vi.fn(async () => [] as number[]),
}))

vi.mock('../../../characters', () => ({ createBlankChar: vi.fn(() => ({ name: '', chaId: '' })), getCharImage: vi.fn(), updateLorebooks: vi.fn((v: unknown) => v) }))
vi.mock('../../command', () => ({ processMultiCommand: vi.fn(async () => {}) }))
vi.mock('../../files/inlays', () => ({
    getInlayAsset: vi.fn(), getInlayAssetBlob: vi.fn(async () => undefined), writeInlayImage: vi.fn(async () => 'x'), supportsInlayImage: vi.fn(() => false),
    saveInlayedSignature: vi.fn(), setInlayAsset: vi.fn(),
}))
vi.mock('../../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../../tts', () => ({ sayTTS: vi.fn() }))
vi.mock('../../mcp/mcp', () => ({ getTools: vi.fn(async () => []), callTool: vi.fn(async () => [{ type: 'text', text: 'listing' }]), decodeToolCall: vi.fn(), encodeToolCall: vi.fn() }))

vi.mock('../../../util', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../util')>()),
    sleep: async () => {},
}))

vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))

vi.mock('../../../storage/database.svelte', async () => {
    const stores = await import('../../../stores.svelte')
    const state = stores.DBState as unknown as { db: object }
    return {
        appVer: '0.0.0', appSubVer: '', presetTemplate: {}, defaultSdDataFunc: vi.fn(() => ({})), changeToPreset: vi.fn(), setCurrentChat: vi.fn(), setDatabase: vi.fn(),
        getDatabase: vi.fn(() => state.db), getCurrentCharacter: vi.fn(() => undefined), getCurrentChat: vi.fn(() => undefined),
    }
})

//#endregion

let DBState: { db: Database }
let setPageStorageMode: (typeof import('../../../storage/pageStorageMode'))['setPageStorageMode']
let utility: typeof import('../utilityConversation.svelte')

let pref: typeof import('../builtinToolsPref.svelte')

beforeAll(async () => {
    DBState = (await import('../../../stores.svelte')).DBState as unknown as { db: Database }
    setPageStorageMode = (await import('../../../storage/pageStorageMode')).setPageStorageMode
    utility = await import('../utilityConversation.svelte')
    pref = await import('../builtinToolsPref.svelte')
}, 60000)

function installDb(): void {
    DBState.db = {
        characters: [], enabledModules: [], modules: [], templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 0, banCharacterset: [],
        aiModel: 'gpt4o', subModel: 'gpt4o', maxResponse: 100, temperature: 80, maxContext: 4000, username: 'GlobalUser', personas: [], selectedPersona: 0,
        seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, customModels: [], additionalParams: [],
        cipherChat: false, newOAIHandle: false, useStreaming: true, openAIKey: 'k', claudeAPIKey: 'k',
        google: { accessToken: 'k', projectId: 'proj' }, vertexRegion: 'us-central1', vertexAccessTokenExpires: 4102444800000, vertexAccessToken: 'cached-token',
        vertexClientEmail: 'sa@proj.iam.gserviceaccount.com', vertexPrivateKey: '',
        top_k: 1, top_p: 1, frequencyPenalty: 0, PresensePenalty: 0, reverseProxyOobaArgs: {}, reverseProxyOobaMode: false,
        modelTools: [], customAPIFormat: 0, customProxyRequestModel: 'proxy-m', forceReplaceUrl: 'http://proxy.test/v1/chat/completions',
        jsonSchemaEnabled: false, jsonSchema: '', extractJson: '', useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Voice', instructions: 'Answer.', model: 'gemini-2.5-flash', persona: 'a pirate' }],
    } as unknown as Database
}

/** The fake proxy: records the target url and body of every request and answers the queued streamed reply, or a 500. */
const realFetch = globalThis.fetch

function installFetch(): void {
    globalThis.fetch = (vi.fn(async (_proxy: string, init: { body?: unknown, headers?: Record<string, string> }) => {
        const url = decodeURIComponent(init.headers?.['risu-url'] ?? '')
        const body = typeof init.body === 'string' ? init.body : init.body instanceof Uint8Array ? new TextDecoder().decode(init.body) : ''
        h.sent.push({ url, body })
        const reply = h.replies.shift()
        if (reply === undefined) {
            return new Response('{}', { status: 500, headers: { 'Content-Type': 'application/json' } })
        }
        const bytes = new TextEncoder().encode(reply.sse)
        return new Response(new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(bytes); controller.close() } }), { status: reply.status, headers: { 'Content-Type': 'text/event-stream' } })
    }) as unknown as typeof fetch)
}

const geminiUsage = { promptTokenCount: 3, candidatesTokenCount: 4, totalTokenCount: 7 }
const geminiStream = `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ahoy' }] }, finishReason: 'STOP' }], usageMetadata: geminiUsage })}\n\n`

beforeEach(async () => {
    h.seen.length = 0
    h.sent.length = 0
    h.replies.length = 0
    h.interceptors.length = 0
    h.interceptors.push({ id: 'spy', callback: async (body, type) => { h.seen.push(type); return body } })
    setPageStorageMode({ kind: 'store2' })
    installFetch()
    installDb()
    // These tests pin the tool-free streamed path, so the built-in chat tools (which make a request non-streamed) are off.
    pref.setBuiltinToolsEnabled(false)
    utility.utilityConversation.mode = 'utility'
    await utility.newUtilityConversation(async () => true)
})

afterEach(() => {
    pref.setBuiltinToolsEnabled(true)
    globalThis.fetch = realFetch
    utility.utilityConversation.mode = 'utility'
})

async function sendStreamed(): Promise<string> {
    h.replies.push({ status: 200, sse: geminiStream })
    const result = await utility.sendUtility('p1', 'hello')
    expect(result.status).toBe('sent')
    return utility.utilityConversation.turns[1].content
}

describe('a streamed Hybrid run without a workspace', () => {
    test('RR (red on the base only through the seam): the reply streams to the end and no body interceptor is called', async () => {
        utility.utilityConversation.mode = 'hybrid'

        const reply = await sendStreamed()

        expect(reply).toBe('ahoy')
        expect(h.sent).toHaveLength(1)
        expect(h.seen).toEqual([])
    })

    test('a plugin the user allowed sees the request and the reply metadata; another plugin sees nothing', async () => {
        const { setMayEditGuardedRequests } = await import('src/ts/plugins/apiV3/pluginRequestEdits.svelte')
        const other: string[] = []
        h.interceptors[0].scriptHash = 'allowed'
        h.interceptors.push({ id: 'other', scriptHash: 'other', callback: async (body, type) => { other.push(type); return body } })
        setMayEditGuardedRequests('allowed', true)
        try {
            utility.utilityConversation.mode = 'hybrid'
            expect(await sendStreamed()).toBe('ahoy')
        } finally {
            setMayEditGuardedRequests('allowed', false)
        }

        expect(h.seen).toContain('gemini_base_stream')
        expect(h.seen).toContain('meta_gemini_stream')
        expect(other).toEqual([])
    })

    test('CG control: the same run in Utility without a workspace is intercepted, so the interceptor is reachable', async () => {
        const reply = await sendStreamed()

        expect(reply).toBe('ahoy')
        expect(h.sent).toHaveLength(1)
        expect(h.seen).toContain('gemini_base_stream')
        expect(h.seen).toContain('meta_gemini_stream')
    })

    test('RR: a Utility run bound to an assistant, with no workspace, reaches no body interceptor', async () => {
        const { createAssistant } = await import('../assistants/assistantStore')
        const made = createAssistant({ presetId: 'p1' })
        expect(made.ok).toBe(true)
        utility.utilityConversation.assistantId = (made as { id: string }).id
        expect(utility.utilityConversation.mode).toBe('utility')

        const reply = await sendStreamed()

        expect(reply).toBe('ahoy')
        expect(h.sent).toHaveLength(1)
        expect(h.seen).toEqual([])
    })
})
