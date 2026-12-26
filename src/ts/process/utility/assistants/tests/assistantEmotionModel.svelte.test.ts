/**
 * T12: the emotion-model adapter at the wire (guard for a new API: there is no earlier behaviour to fail). Drives the REAL
 * picker, `requestChatDataMain`, OpenAI-compatible request path and `globalFetch`, with the chat's own JSON schema on, a
 * plugin replacer, a plugin body interceptor and an open character with a `request` trigger. Mocked: the platform packages,
 * the page's `fetch` (a fake proxy that records what it is sent), the stores, `runTrigger` and the collaborators of the
 * request path that this test does not exercise. The guard case shows that the hooks of this harness do fire.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../../../storage/database.svelte'
import '../../../../polyfill'

//#region module mocks

const h = vi.hoisted(() => ({
    interceptors: [] as Array<{ id: string, callback: (body: unknown, type: string) => Promise<unknown> }>,
    seen: [] as string[],
    sent: [] as Array<{ url: string, body: string }>,
    replies: [] as Array<{ status: number, body: unknown }>,
    character: undefined as unknown,
    runTrigger: vi.fn(async () => null),
    before: vi.fn(async (formated: unknown) => formated),
    after: vi.fn(async (text: string) => text),
}))

vi.mock('../../../triggers', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../triggers')>()),
    runTrigger: h.runTrigger,
}))

// The token service is not under test here: a Vertex request gets a fixed token.
vi.mock('../../../request/vertexToken', () => ({ vertexAccessToken: async () => ({ kind: 'token', token: 'cached-token' }), vertexTokenTicket: () => 0 }))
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
vi.mock('../../../../platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
vi.mock('../../../../storage/characterSaveMarks', () => ({ markCharacterForSave: vi.fn(), installCharacterSaveMarks: vi.fn(), appendIfAbsent: vi.fn() }))

vi.mock('../../../../stores.svelte', () => ({
    DBState: { db: {} },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    botMakerMode: writable(false), LoadingStatusState: { text: '' }, savingStoppedReason: writable(null),
    frozenSaveKeysStore: writable([]), peerWaitingStatus: writable(null), MobileGUI: writable(false), loadedStore: writable(false),
    bodyIntercepterStore: h.interceptors,
}))

vi.mock('../../../../alert', () => ({
    alertError: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(),
    alertMd: vi.fn(), waitAlert: vi.fn(async () => {}), alertNormalWait: vi.fn(), alertAddCharacter: vi.fn(),
}))

vi.mock('../../../../storage/nodeStorage', () => ({ getNodeServerProxyAuth: vi.fn(async () => null) }))
vi.mock('../../../../update', () => ({ checkRisuUpdate: vi.fn(async () => {}) }))
vi.mock('../../../../plugins/plugins.svelte', () => ({
    loadPlugins: vi.fn(async () => {}),
    pluginV2: {
        editdisplay: new Set(), editoutput: new Set(), editprocess: new Set(), editinput: new Set(), chatOutput: new Set(),
        replacerbeforeRequest: new Set(), replacerafterRequest: new Set(), providers: new Map(),
    },
    pluginProcess: vi.fn(),
}))
vi.mock('../../../../characterCards', () => ({ characterURLImport: vi.fn(), hubURL: 'https://example.invalid' }))
vi.mock('../../../../storage/dbChangeEffects.svelte', () => ({ registerDbChangeEffects: vi.fn() }))
vi.mock('../../../../storage/autoStorage', () => ({ AutoStorage: class { async getItem() { return null } async setItem() {} async keys() { return [] as string[] } async removeItem() {} } }))
vi.mock('../../../../gui/animation', () => ({ updateAnimationSpeed: vi.fn() }))
vi.mock('../../../../gui/colorscheme', () => ({ updateColorScheme: vi.fn(), updateTextThemeAndCSS: vi.fn() }))
vi.mock('../../../../observer.svelte', () => ({ startObserveDom: vi.fn() }))
vi.mock('../../../../gui/guisize', () => ({ updateGuisize: vi.fn() }))
vi.mock('../../../../hotkey', () => ({ initMobileGesture: vi.fn() }))
vi.mock('../../../modules', () => ({ moduleUpdate: vi.fn(async () => {}) }))
vi.mock('../../../coldstorage.svelte', () => ({ getColdStorageItem: vi.fn() }))

vi.mock('../../../../tokenizer', () => ({
    ChatTokenizer: class { constructor(_a: number, _b: string) {} async tokenizeChat() { return 1 } },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)), tokenizeNum: vi.fn(async () => [] as number[]),
}))

vi.mock('../../../../characters', () => ({ createBlankChar: vi.fn(() => ({ name: '', chaId: '' })), getCharImage: vi.fn(), updateLorebooks: vi.fn((v: unknown) => v) }))
vi.mock('../../../command', () => ({ processMultiCommand: vi.fn(async () => {}) }))
vi.mock('../../../files/inlays', () => ({
    getInlayAsset: vi.fn(), getInlayAssetBlob: vi.fn(async () => undefined), writeInlayImage: vi.fn(async () => 'x'), supportsInlayImage: vi.fn(() => false),
    saveInlayedSignature: vi.fn(), setInlayAsset: vi.fn(),
}))
vi.mock('../../../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../../../tts', () => ({ sayTTS: vi.fn() }))
vi.mock('../../../mcp/mcp', () => ({ getTools: vi.fn(async () => []), callTool: vi.fn(async () => [{ type: 'text', text: 'listing' }]), decodeToolCall: vi.fn(), encodeToolCall: vi.fn() }))
vi.mock('../../../utility/workspace/workspaceModel.svelte', () => ({ hasWorkspace: vi.fn(() => true) }))
vi.mock('../../../utility/workspace/instructionSources', () => ({ buildWorkspaceInstructions: vi.fn(async () => ({ text: '' })) }))

vi.mock('../../../../util', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../util')>()),
    sleep: async () => {},
}))

vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))

vi.mock('../../../../storage/database.svelte', async () => {
    const stores = await import('../../../../stores.svelte')
    const state = stores.DBState as unknown as { db: object }
    return {
        appVer: '0.0.0', appSubVer: '', presetTemplate: {}, defaultSdDataFunc: vi.fn(() => ({})), changeToPreset: vi.fn(), setCurrentChat: vi.fn(), setDatabase: vi.fn(),
        getDatabase: vi.fn(() => state.db), getCurrentCharacter: vi.fn(() => h.character), getCurrentChat: vi.fn(() => undefined),
    }
})

//#endregion

let DBState: { db: Database }
let setPageStorageMode: (typeof import('../../../../storage/pageStorageMode'))['setPageStorageMode']
let pickAssistantEmotion: (typeof import('../assistantEmotionPick'))['pickAssistantEmotion']
let request: typeof import('../../../request/request')
let pluginV2: (typeof import('../../../../plugins/plugins.svelte'))['pluginV2']

beforeAll(async () => {
    DBState = (await import('../../../../stores.svelte')).DBState as unknown as { db: Database }
    setPageStorageMode = (await import('../../../../storage/pageStorageMode')).setPageStorageMode
    pickAssistantEmotion = (await import('../assistantEmotionPick')).pickAssistantEmotion
    request = await import('../../../request/request')
    pluginV2 = (await import('../../../../plugins/plugins.svelte')).pluginV2
}, 60000)

const CHAT_SCHEMA = JSON.stringify({ type: 'object', properties: { CHAT_ONLY_FIELD: { type: 'string' } }, required: ['CHAT_ONLY_FIELD'], additionalProperties: false })

function installDb(extra: Record<string, unknown>): void {
    DBState.db = {
        characters: [], enabledModules: [], modules: [], templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 0, banCharacterset: [],
        aiModel: 'gpt4o', subModel: 'gpt4o', maxResponse: 100, temperature: 80, maxContext: 4000, username: 'GlobalUser', personas: [], selectedPersona: 0,
        seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, customModels: [], additionalParams: [],
        cipherChat: false, newOAIHandle: false, useStreaming: false, openAIKey: 'k',
        top_k: 1, top_p: 1, frequencyPenalty: 0, PresensePenalty: 0, reverseProxyOobaArgs: {}, reverseProxyOobaMode: false,
        modelTools: [], customAPIFormat: 0, jsonSchemaEnabled: true, jsonSchema: CHAT_SCHEMA, extractJson: '', useInstructPrompt: false,
        ...extra,
    } as unknown as Database
}

const realFetch = globalThis.fetch

beforeEach(() => {
    h.seen.length = 0
    h.sent.length = 0
    h.replies.length = 0
    h.runTrigger.mockClear()
    h.before.mockClear()
    h.after.mockClear()
    h.character = { chaId: 'open-char', type: 'character', name: 'Open', triggerscript: [] }
    h.interceptors.length = 0
    h.interceptors.push({ id: 'spy', callback: async (body, type) => { h.seen.push(type); return body } })
    pluginV2.replacerbeforeRequest.add(h.before as never)
    pluginV2.replacerafterRequest.add(h.after as never)
    setPageStorageMode({ kind: 'store2' })
    globalThis.fetch = (vi.fn(async (_proxy: string, init: { body?: unknown, headers?: Record<string, string> }) => {
        const url = decodeURIComponent(init.headers?.['risu-url'] ?? '')
        const body = typeof init.body === 'string' ? init.body : init.body instanceof Uint8Array ? new TextDecoder().decode(init.body) : ''
        h.sent.push({ url, body })
        const reply = h.replies.shift() ?? { status: 500, body: {} }
        return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'Content-Type': 'application/json' } })
    }) as unknown as typeof fetch)
})

afterEach(() => {
    globalThis.fetch = realFetch
    pluginV2.replacerbeforeRequest.clear()
    pluginV2.replacerafterRequest.clear()
})

const VIEW = { emotionMethod: 'model' as const, states: new Map([['happy', 'assets/probe.png'], ['very sad', 'assets/probe.png']]) }
const answer = (content: string) => ({ status: 200, body: { choices: [{ message: { content } }] } })

interface SentBody {
    model: string
    max_tokens?: number
    tools?: unknown
    messages: Array<{ role: string, content: string }>
    response_format?: { json_schema?: { schema?: { properties?: Record<string, { enum?: string[] }> } } }
}

describe('T12 the emotion-model request', () => {
    for (const { name, slot, sent } of [
        { name: 'the roleplay emotion slot', slot: { emotion: 'gpt4om' }, sent: 'gpt-4o-mini' },
        { name: 'the auxiliary model when the slot is empty', slot: {}, sent: 'gpt-4o' },
    ]) {
        test(`is one request to ${name}, with our schema only and no plugin hook or trigger`, async () => {
            installDb({ seperateModels: slot })
            h.replies.push(answer('{"emotion":"very sad"}'))

            const outcome = await pickAssistantEmotion(VIEW, 'Oh no, it broke.', new AbortController().signal)

            expect(outcome).toEqual({ kind: 'pick', name: 'very sad' })
            expect(h.sent).toHaveLength(1)
            const body = JSON.parse(h.sent[0].body) as SentBody
            expect(body.model).toBe(sent)
            expect(body.response_format?.json_schema?.schema?.properties?.emotion?.enum).toEqual(['happy', 'very sad'])
            expect(h.sent[0].body).not.toContain('CHAT_ONLY_FIELD')
            expect(body.tools ?? []).toEqual([])
            expect(body.messages.map((message) => message.role)).toEqual(['system', 'user'])
            expect(body.messages[0].content).toContain('Labels: ["happy","very sad"]')
            expect(body.messages[1].content).toBe('Oh no, it broke.')
            expect(h.seen).toEqual([])
            expect(h.before).not.toHaveBeenCalled()
            expect(h.after).not.toHaveBeenCalled()
            expect(h.runTrigger).not.toHaveBeenCalled()
        })
    }

    test('a failed request is a failure of the method and is not retried', async () => {
        installDb({ requestRetrys: 3 })

        const outcome = await pickAssistantEmotion(VIEW, 'Hello.', new AbortController().signal)

        expect(outcome).toEqual({ kind: 'failed', cause: 'model' })
        expect(h.sent).toHaveLength(1)
    })

    test('guard: the hooks of this harness fire for a request made through requestChatData', async () => {
        installDb({})
        h.replies.push(answer('ok'))

        await request.requestChatData({ formated: [{ role: 'user', content: 'x' }], bias: {}, useStreaming: false, tools: [] }, 'emotion', new AbortController().signal)

        expect(h.before).toHaveBeenCalled()
        expect(h.after).toHaveBeenCalled()
        expect(h.runTrigger).toHaveBeenCalled()
        expect(h.seen).not.toEqual([])
    })
})
