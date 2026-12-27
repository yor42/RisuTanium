/**
 * Which requests are offered the chat's switched-on tools: with no `tools` of its own, only the main chat send and a
 * caller that sets `chatTools` are, and a request that declares none sends a history's stored tool calls as text.
 * Drives the real `requestChatData`, the real translator, the real `AIAccessClient` and the real tool call records
 * over the module mocks of `openAIFinishReason.test.ts` (copied: each suite mocks its own graph). `fetchNative`,
 * `globalFetch` and the tool listing are mocks, so no provider is reached and nothing here says anything about native
 * behaviour.
 */
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'
import '../../polyfill'
import { resetKeyRings } from './keyRing'
import type { fetchNative as FetchNative, globalFetch as GlobalFetch } from '../../globalApi.svelte'

const spies = vi.hoisted(() => ({
    getTools: vi.fn(async () => [{
        name: 'roll_dice', description: 'Rolls dice', inputSchema: { type: 'object', properties: {} }, mcpURL: 'internal:dice',
    }]),
    provider: vi.fn(async (_arg: Record<string, unknown>) => ({ success: true, content: 'translated' })),
    stores: new Map<string, Map<string, unknown>>(),
    storageError: null as Error | null,
}))

vi.mock('localforage', () => ({
    default: {
        createInstance: (options: { name: string }) => {
            const items = spies.stores.get(options.name) ?? new Map<string, unknown>()
            spies.stores.set(options.name, items)
            return {
                getItem: async (key: string) => {
                    if (spies.storageError) throw spies.storageError
                    return items.get(key) ?? null
                },
                setItem: async (key: string, value: unknown) => { items.set(key, value); return value },
                removeItem: async (key: string) => { items.delete(key) },
            }
        },
    },
}))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../storage/characterSaveMarks', () => ({ markCharacterForSave: vi.fn() }))
vi.mock('../../stores.svelte', () => ({
    DBState: { db: {} },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    bodyIntercepterStore: [],
}))
vi.mock('../../alert', () => ({
    alertError: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(),
}))
vi.mock('../../globalApi.svelte', () => ({
    fetchNative: vi.fn(),
    globalFetch: vi.fn(),
    addFetchLog: vi.fn(), textifyReadableStream: vi.fn(async (body: ReadableStream<Uint8Array>) => new Response(body).text()),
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
    saveInlayedSignature: vi.fn(), setInlayAsset: vi.fn(),
}))
vi.mock('../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../tts', () => ({ sayTTS: vi.fn() }))
vi.mock('../../plugins/plugins.svelte', () => ({
    pluginV2: {
        editdisplay: new Set(), editoutput: new Set(), editprocess: new Set(), editinput: new Set(), chatOutput: new Set(),
        replacerbeforeRequest: new Set(), replacerafterRequest: new Set(), providers: new Map([['X', spies.provider]]),
    },
    pluginProcess: vi.fn(),
}))
vi.mock('../mcp/mcp', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../mcp/mcp')>()), getTools: spies.getTools, callTool: vi.fn(),
}))
vi.mock('../../storage/database.svelte', async () => {
    const stores = await import('../../stores.svelte')
    const state = stores.DBState as unknown as { db: object }
    return {
        appVer: '0.0.0', presetTemplate: {}, changeToPreset: vi.fn(), setCurrentChat: vi.fn(), setDatabase: vi.fn(),
        getDatabase: vi.fn(() => state.db), getCurrentCharacter: vi.fn(() => undefined), getCurrentChat: vi.fn(() => undefined),
    }
})

type Result = { type: string, result: unknown }
type Sent = { max_tokens?: number, max_completion_tokens?: number, tools?: unknown, generation_config?: { maxOutputTokens?: number } }

let requestChatData: (arg: Record<string, unknown>, model: string, abortSignal?: AbortSignal | null) => Promise<Result>
let translate: typeof import('../../translator/translator').translate
let runTranslator: typeof import('../../translator/translator').runTranslator
let encodeToolCall: typeof import('../mcp/mcp').encodeToolCall
let pluginV2: typeof import('../../plugins/plugins.svelte').pluginV2
let AIAccessClient: typeof import('../mcp/aiaccess').AIAccessClient
let DBState: { db: Database }
let fetchNativeMock: typeof FetchNative
let globalFetchMock: typeof GlobalFetch

/** Every request body that left, parsed, from either transport. */
const sent: Sent[] = []

beforeAll(async () => {
    requestChatData = (await import('./request')).requestChatData as never
    ;({ translate, runTranslator } = await import('../../translator/translator'))
    encodeToolCall = (await import('../mcp/mcp')).encodeToolCall
    pluginV2 = (await import('../../plugins/plugins.svelte')).pluginV2
    AIAccessClient = (await import('../mcp/aiaccess')).AIAccessClient
    DBState = (await import('../../stores.svelte')).DBState as unknown as { db: Database }
    const api = await import('../../globalApi.svelte')
    fetchNativeMock = api.fetchNative
    globalFetchMock = api.globalFetch
}, 60_000)

function installDb(model: string): void {
    DBState.db = {
        characters: [], enabledModules: [], modules: [], templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 0, banCharacterset: [],
        aiModel: model, subModel: model, maxResponse: 100, temperature: 80, maxContext: 4000, username: 'GlobalUser', personas: [], selectedPersona: 0,
        seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, customModels: [], additionalParams: [],
        cipherChat: false, newOAIHandle: false, useStreaming: false, openAIKey: 'sk-test',
        instructChatTemplate: 'chatml', localStopStrings: [], PresensePenalty: 0, frequencyPenalty: 0,
        google: { accessToken: 'fake-google-key', projectId: 'proj' }, vertexRegion: 'us-central1', vertexAccessTokenExpires: 0, vertexAccessToken: '',
        claudeAPIKey: 'fake-claude-key', mistralKey: '', cohereAPIKey: '', ollamaApiKey: '', nanogptKey: '', openrouterKey: '', proxyKey: '',
        OaiCompAPIKeys: {}, modelTools: [], customAPIFormat: 0, currentPluginProvider: 'X',
        translatorType: 'llm', translator: 'ko', translatorInputLanguage: 'en', translatorMaxResponse: 333, presetRegex: [],
    } as unknown as Database
}

/** One body that every provider's reply reader accepts its own field from. */
const reply = {
    choices: [{ message: { content: 'translated' } }],
    content: [{ type: 'text', text: 'translated' }],
    candidates: [{ content: { parts: [{ text: 'translated' }] } }],
}

beforeEach(() => {
    sent.length = 0
    spies.getTools.mockClear()
    spies.provider.mockClear()
    resetKeyRings()
    spies.storageError = null
    pluginV2.replacerbeforeRequest.clear()
    vi.mocked(globalFetchMock).mockReset().mockImplementation(async (_url: string, arg?: { body?: unknown }) => {
        sent.push(structuredClone(arg?.body) as Sent)
        return { ok: true, status: 200, headers: {}, data: reply } as never
    })
    vi.mocked(fetchNativeMock).mockReset().mockImplementation(async (_url: string, arg?: { body?: unknown }) => {
        sent.push(JSON.parse(typeof arg?.body === 'string' ? arg.body : new TextDecoder().decode(arg?.body as Uint8Array)) as Sent)
        return new Response(JSON.stringify(reply), { status: 200, headers: { 'Content-Type': 'application/json' } })
    })
})

const formats = [
    { name: 'Claude', model: 'claude-3-5-sonnet-20241022', limit: (body: Sent) => body.max_tokens },
    { name: 'OpenAI-compatible', model: 'gpt4o', limit: (body: Sent) => body.max_tokens ?? body.max_completion_tokens },
    { name: 'Google', model: 'gemini-2.5-flash', limit: (body: Sent) => body.generation_config?.maxOutputTokens },
]

describe('a translation request', () => {
    test.each(formats)('R: through the translator on $name it offers no tool and keeps the rest of the body', async ({ name, model, limit }) => {
        installDb(model)
        const text = `good morning from ${name}`

        expect(await translate(text, false)).toBe('translated')

        expect(spies.getTools).not.toHaveBeenCalled()
        expect(sent).toHaveLength(1)
        expect(sent[0].tools).toBeUndefined()
        const body = JSON.stringify(sent[0])
        expect(body).not.toContain('roll_dice')
        expect(body).toContain('You are a translator.')
        expect(body).toContain('into ko')
        expect(body).toContain(text)
        expect(limit(sent[0])).toBe(333)
    })

    test('R: with a plugin model the tools are not even listed', async () => {
        installDb('custom')
        const text = 'good morning from the plugin'

        expect(await translate(text, false)).toBe('translated')

        expect(spies.getTools).not.toHaveBeenCalled()
        expect(spies.provider).toHaveBeenCalledTimes(1)
        const arg = spies.provider.mock.calls[0][0]
        expect(arg.max_tokens).toBe(333)
        expect(JSON.stringify(arg.prompt_chat)).toContain(text)
        expect(JSON.stringify(arg)).not.toContain('roll_dice')
    })
})

const ask = (extra: Record<string, unknown>) => requestChatData(
    { formated: [{ role: 'user', content: 'hi' }], bias: {}, useStreaming: false, noMultiGen: true, ...extra },
    'model', null,
)

describe('who is offered the tools', () => {
    test.each(formats)('R: a background request on $name with neither mark offers none', async ({ model }) => {
        installDb(model)

        expect(await ask({})).toMatchObject({ type: 'success' })

        expect(spies.getTools).not.toHaveBeenCalled()
        expect(sent[0].tools).toBeUndefined()
    })

    test.each(formats)('G: the main send and a caller with chatTools on $name carry the tool', async ({ model }) => {
        installDb(model)

        await ask({ mainSend: true })
        await ask({ chatTools: true })

        expect(sent).toHaveLength(2)
        expect(JSON.stringify(sent[0].tools)).toContain('roll_dice')
        expect(JSON.stringify(sent[1].tools)).toContain('roll_dice')
    })

    test('G: a list of the caller\'s own is sent as it is, without listing the chat\'s', async () => {
        installDb('gpt4o')

        await ask({ tools: [{ name: 'own_tool', description: 'Own', inputSchema: { type: 'object', properties: {} } }] })

        expect(spies.getTools).not.toHaveBeenCalled()
        expect(JSON.stringify(sent[0].tools)).toContain('own_tool')
    })
})

describe('the run LLM tool', () => {
    test('G: its nested request carries the chat\'s tools', async () => {
        installDb('gpt4o')

        await new AIAccessClient().callTool('runLLM', { model: 'normal', messages: [{ role: 'user', content: 'hi' }] })

        expect(sent).toHaveLength(1)
        expect(JSON.stringify(sent[0].tools)).toContain('roll_dice')
    })
})

/** The marker a tool round leaves in a reply, with its record stored the way the tool loops store it. */
const storedMarker = () => encodeToolCall({
    call: { id: 'call_dice_1', name: 'roll_dice', arg: '{"sides":6}' },
    response: [{ type: 'text', text: 'rolled a four' }],
})

const toolBlocks = /tool_use|tool_result|tool_calls|tool_call_id|functionCall|functionResponse|<tool_call>/

const historyWith = (marker: string) => [
    { role: 'user', content: 'roll for me' },
    { role: 'assistant', content: `Rolling.\n\n${marker}Done.` },
    { role: 'user', content: 'summarize' },
]

describe('a history with a stored tool call', () => {
    test.each(formats)('R: a request on $name that declares no tools sends the call and its result as text', async ({ model }) => {
        installDb(model)
        const formated = historyWith(await storedMarker())
        const seen: string[] = []
        pluginV2.replacerbeforeRequest.add(async (messages) => { seen.push(messages[1].content); return messages })

        expect(await ask({ formated })).toMatchObject({ type: 'success' })

        const body = JSON.stringify(sent[0])
        expect(sent[0].tools).toBeUndefined()
        expect(body).not.toMatch(toolBlocks)
        for (const part of ['Rolling.', 'roll_dice', 'sides', 'rolled a four', 'Done.']) {
            expect(body).toContain(part)
        }
        expect(seen[0], 'a before-request replacer still sees the marker').toContain('<tool_call>')
        expect(formated[1].content, 'the caller\'s messages are unchanged').toContain('<tool_call>')
    })

    test('G: the text is written into a copy, so a retry\'s replacer sees the marker again', async () => {
        installDb('gpt4o')
        DBState.db.requestRetrys = 1
        const seen: string[] = []
        pluginV2.replacerbeforeRequest.add(async (messages) => { seen.push(messages[1].content); return messages })
        vi.mocked(globalFetchMock).mockResolvedValueOnce({ ok: false, status: 500, headers: {}, data: 'down' } as never)

        await ask({ formated: historyWith(await storedMarker()) })

        expect(seen).toHaveLength(2)
        expect(seen[1]).toContain('<tool_call>')
    })

    test.each(formats)('G: the main send and a chatTools request on $name still send tool blocks', async ({ model }) => {
        installDb(model)
        const marker = await storedMarker()

        await ask({ formated: historyWith(marker), mainSend: true })
        await ask({ formated: historyWith(marker), chatTools: true })

        expect(sent).toHaveLength(2)
        for (const body of sent) {
            expect(JSON.stringify(body)).toMatch(/tool_use|tool_calls|functionCall/)
        }
    })

    test.each(formats)('R: an unreadable record on $name leaves a text naming the tool', async ({ model }) => {
        installDb(model)
        const marker = '<tool_call>never-stored\uf100roll_dice</tool_call>'

        await ask({ formated: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: marker }, { role: 'user', content: 'next' }] })
        spies.storageError = new Error('storage failed')
        await ask({ formated: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: marker }, { role: 'user', content: 'next' }] })

        expect(sent).toHaveLength(2)
        for (const body of sent) {
            expect(JSON.stringify(body)).toContain('[Tool call: roll_dice]')
            expect(JSON.stringify(body)).not.toMatch(toolBlocks)
        }
    })

    test.each(formats)('R: a translation on $name sends no call, restores the marker and is cached', async ({ name, model }) => {
        installDb(model)
        const marker = (await storedMarker()).trim()
        const text = `Rolled ${marker} on ${name}.`
        const content = `Rolled <style-data style-index="0"></style-data> on ${name}.`
        const echoed = {
            choices: [{ message: { content } }], content: [{ type: 'text', text: content }], candidates: [{ content: { parts: [{ text: content }] } }],
        }
        vi.mocked(globalFetchMock).mockImplementation(async (_url: string, arg?: { body?: unknown }) => {
            sent.push(structuredClone(arg?.body) as Sent)
            return { ok: true, status: 200, headers: {}, data: echoed } as never
        })
        vi.mocked(fetchNativeMock).mockImplementation(async (_url: string, arg?: { body?: unknown }) => {
            sent.push(JSON.parse(typeof arg?.body === 'string' ? arg.body : new TextDecoder().decode(arg?.body as Uint8Array)) as Sent)
            return new Response(JSON.stringify(echoed), { status: 200, headers: { 'Content-Type': 'application/json' } })
        })

        expect(await runTranslator(text, false, 'ko', 'en')).toBe(text)
        expect(await runTranslator(text, false, 'ko', 'en')).toBe(text)

        expect(sent, 'the second translate is served from the cache').toHaveLength(1)
        const body = JSON.stringify(sent[0])
        expect(body).not.toMatch(toolBlocks)
        expect(body).not.toContain('roll_dice')
        expect(body).not.toContain('rolled a four')
        expect(body).toContain('style-data')
    })
})
