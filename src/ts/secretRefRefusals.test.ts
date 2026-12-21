/**
 * Where a `${NAME}` key goes on each platform. On a Node server page the page never holds the value:
 * a site whose request leaves through the page's proxy transports (`globalFetch`, `fetchNative`) gets a
 * deferred token that the transport turns back into the reference, and a site that sends with a bare
 * `fetch` (or signs or mints in the page) refuses with `unsupported` before any request. On the desktop
 * app (Tauri) every site gets the value and no token.
 *
 * Drives the real call sites with the REAL secret module. Mocked: the platform, the Tauri `invoke`, the
 * transports (`globalFetch` records its arguments, global `fetch` records the bare sends), the database,
 * alerts and the collaborators these paths import but the tests do not exercise. A pass says nothing
 * about the real server substitution (the Node server tests cover that half).
 *
 * Tests whose title starts with `guard:` pass with or without the change and pin behaviour that must be preserved.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import { absorbLegacyForTest } from './connections/tests/legacyFixture'
import './polyfill'
import type { character } from './storage/database.svelte'

type Call = { via: string, url: string, headers: Record<string, string>, body: string }

const h = vi.hoisted(() => ({
    calls: [] as Array<{ via: string, url: string, headers: Record<string, string>, body: string }>,
    db: {} as Record<string, unknown>,
    alerts: [] as string[],
    plat: { isNodeServer: true, isTauri: false },
}))

vi.mock('src/ts/platform', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/platform')>()
    return {
        ...actual,
        get isNodeServer() { return h.plat.isNodeServer },
        get isTauri() { return h.plat.isTauri },
    }
})

vi.mock('@tauri-apps/api/core', () => ({
    convertFileSrc: vi.fn((p: string) => p),
    invoke: vi.fn(async () => 'TAURI-VALUE-0123456789'),
}))

vi.mock('src/ts/alert', () => ({
    alertError: vi.fn((message: unknown) => { h.alerts.push(String(message)) }),
    alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertWait: vi.fn(),
    alertStore: writable({ type: '', msg: '' }),
}))

vi.mock('src/ts/storage/database.svelte', () => ({
    getDatabase: vi.fn(() => absorbLegacyForTest(h.db)),
    getCurrentCharacter: vi.fn(() => ({ type: 'group' })),
}))

vi.mock('src/ts/stores.svelte', () => ({
    DBState: { db: { language: 'en', aiModel: '' } },
    CharEmotion: writable({}),
}))

vi.mock('src/ts/translator/translator', () => ({ runTranslator: vi.fn(async (text: string) => text), translateVox: vi.fn(async (text: string) => text) }))
vi.mock('src/ts/process/transformers', () => ({ runVITS: vi.fn(), runEmbedding: vi.fn(async () => []), runSummarizer: vi.fn(async () => '') }))
vi.mock('src/ts/process/ttsPlayback', () => ({
    cancelTTSPlayback: vi.fn(),
    currentTTSSignal: vi.fn(() => new AbortController().signal),
    playEncodedAudio: vi.fn(async () => {}),
}))
vi.mock('src/ts/process/ttsHooks', () => ({
    getTTSPreprocessors: vi.fn(() => []),
    getTTSPostprocessors: vi.fn(() => []),
    runHookPipeline: vi.fn(async (_hooks: unknown, ctx: unknown) => ({ skip: false, ctx })),
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatData: vi.fn(async () => ({ type: 'fail', result: 'unused' })) }))
vi.mock('src/ts/process/processzip', () => ({ processZip: vi.fn(async () => '') }))
vi.mock('src/ts/parser/chatML', () => ({ parseChatML: vi.fn(() => null) }))
vi.mock('src/ts/tokenizer', () => ({ tokenize: vi.fn(async (s: string) => s.length) }))
vi.mock('src/lib/UI/GUI/TextInput.svelte', () => ({ default: {} }))
vi.mock('src/lib/UI/GUI/TextAreaInput.svelte', () => ({ default: {} }))
vi.mock('src/lib/UI/GUI/Button.svelte', () => ({ default: {} }))
vi.mock('src/lib/UI/GUI/SelectInput.svelte', () => ({ default: {} }))
vi.mock('src/lib/UI/GUI/OptionInput.svelte', () => ({ default: {} }))
vi.mock('src/ts/model/modellist', () => ({ getModelInfo: vi.fn(() => ({})), LLMFlags: {} }))
vi.mock('src/ts/util', () => ({
    asBuffer: vi.fn(), selectFileByDom: vi.fn(), selectSingleFile: vi.fn(), sleep: vi.fn(),
    appendLastPath: (url: string, path: string) => url.replace(/\/$/, '') + '/' + path,
    getUserName: () => 'User',
}))
vi.mock('src/ts/parser/parser.svelte', () => ({ risuChatParser: vi.fn((s: string) => s) }))
vi.mock('src/etc/send.mp3', () => ({ default: '' }))

function record(via: string, url: string, headers: unknown, body: unknown) {
    const normalized: Record<string, string> = {}
    if (headers instanceof Headers) {
        headers.forEach((value, key) => { normalized[key.toLowerCase()] = value })
    }
    else if (headers && typeof headers === 'object') {
        for (const [key, value] of Object.entries(headers)) {
            if (value !== undefined) {
                normalized[key.toLowerCase()] = String(value)
            }
        }
    }
    let text = ''
    if (typeof body === 'string') { text = body }
    else if (body !== undefined && body !== null) { text = JSON.stringify(body) }
    h.calls.push({ via, url: String(url), headers: normalized, body: text })
}

vi.mock('src/ts/globalApi.svelte', () => ({
    globalFetch: vi.fn(async (url: string, opts?: { headers?: unknown, body?: unknown }) => {
        record('globalFetch', url, opts?.headers, opts?.body)
        return { ok: false, data: new Uint8Array(), headers: {}, status: 500 }
    }),
    fetchNative: vi.fn(async (url: string, init?: { headers?: unknown, body?: unknown }) => {
        record('fetchNative', url, init?.headers, init?.body)
        return new Response('{}', { status: 500 })
    }),
    readImage: vi.fn(async () => null),
    loadAsset: vi.fn(async () => new Uint8Array()),
    downloadFile: vi.fn(),
    AppendableBuffer: class {},
    getLanguageCodes: vi.fn(() => []),
}))

import { resetSecretRefState, SecretRefError, deferredSecretName } from 'src/ts/secretRef'
import { sayTTS, getElevenTTSVoices, fetchFishSpeechModels } from 'src/ts/process/tts'
import { generateAIImage } from 'src/ts/process/stableDiff'
import { requestWavespeedModels } from 'src/ts/process/wavespeedModels'
import { requestOpenAITranscription } from 'src/lib/Playground/PlaygroundSubtitle.svelte'
import { getOllamaModels } from 'src/ts/model/ollama'
import { HypaProcesser } from 'src/ts/process/memory/hypamemory'
import { HypaProcessorV2 } from 'src/ts/process/memory/hypamemoryv2'
import { getContextProvider } from 'src/ts/process/memory/contextualEmbedding'
import { supaMemory } from 'src/ts/process/memory/supaMemory'
import { hypaMemoryV2 } from 'src/ts/process/memory/hypav2'
import type { OpenAIChat } from 'src/ts/process/index.svelte'
import type { ChatTokenizer } from 'src/ts/tokenizer'
import type { Chat } from 'src/ts/storage/database.svelte'

const NAME = 'RISU_X_KEY'
const REF = '${RISU_X_KEY}'
const TOKEN_PATTERN = /risu-deferred-[0-9a-f]{32}-RISU_X_KEY/
const TAURI_VALUE = 'TAURI-VALUE-0123456789'

function makeCharacter(patch: Record<string, unknown>): character {
    return { chaId: 'cha-1', ttsSpeech: 'speech', name: 'Char', type: 'character', ...patch } as unknown as character
}

function baseDb(): Record<string, unknown> {
    return {
        sdProvider: '',
        NAIImgModel: 'nai-diffusion-3',
        NAIImgUrl: 'https://image.novelai.net/ai/generate-image',
        NAII2I: false,
        NAIImgConfig: { cfg_rescale: 0, decrisp: false, width: 64, height: 64, sampler: 's', steps: 1, scale: 1, sm: false, sm_dyn: false, noise_schedule: 'n', legacy_uc: false },
        sdConfig: { width: 64, height: 64 },
        stabilityModel: 'core',
        falModel: 'fal-ai/flux',
        ImagenModel: 'imagen-3.0-generate-002',
        google: { accessToken: '' },
        openaiCompatImage: { url: 'https://compat.example/v1/images', key: '', model: '', size: '', quality: '' },
        wavespeedImage: { key: '', model: 'm', loras: [] },
        elevenLabKey: '', huggingfaceKey: '', fishSpeechKey: '', NAIApiKey: '', openAIKey: '', stabilityKey: '', falToken: '',
        supaMemoryKey: '', supaModelType: 'instruct35', supaMemoryPrompt: '', maxSupaChunkSize: 100, maxResponse: 0,
        hypaAllocatedTokens: 0, hypaChunkSize: 100, hypaModel: 'ada',
        hypaCustomSettings: { url: 'https://embed.example.test/v1', key: '', model: '' },
        voyageApiKey: '', removePunctuationHypa: false,
    }
}

const tokenizer = { tokenizeChat: async () => 10 } as unknown as ChatTokenizer
const room = { supaMemoryData: '', hypaV2Data: undefined, message: [] } as unknown as Chat

function chats(count: number): OpenAIChat[] {
    return Array.from({ length: count }, (_, i) => ({
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `message ${i}`,
        memo: `memo-${i}`,
    })) as OpenAIChat[]
}

type Row = {
    site: string
    arrange: () => void
    run: () => Promise<unknown>
}

const image = () => generateAIImage('a prompt', makeCharacter({}), '', '')

/** Sites whose request leaves through `globalFetch` or `fetchNative`: a token on Node, the value on Tauri. */
const proxied: Row[] = [
    { site: 'NAI TTS', arrange: () => { h.db.NAIApiKey = REF }, run: () => sayTTS(makeCharacter({ ttsMode: 'novelai', naittsConfig: { voice: 'Aini', version: 'v2' } }), 'hello') },
    { site: 'Fish Speech TTS', arrange: () => { h.db.fishSpeechKey = REF }, run: () => sayTTS(makeCharacter({ ttsMode: 'fishspeech', fishSpeechConfig: { model: { _id: 'm' }, chunk_length: 200, normalize: true } }), 'hello') },
    { site: 'OpenAI TTS', arrange: () => { h.db.openAIKey = REF }, run: () => sayTTS(makeCharacter({ ttsMode: 'openai' }), 'hello') },
    { site: 'NAI image', arrange: () => { h.db.sdProvider = 'novelai'; h.db.NAIApiKey = REF }, run: image },
    { site: 'DALL-E', arrange: () => { h.db.sdProvider = 'dalle'; h.db.openAIKey = REF }, run: image },
    { site: 'fal', arrange: () => { h.db.sdProvider = 'fal'; h.db.falToken = REF }, run: image },
    { site: 'Imagen', arrange: () => { h.db.sdProvider = 'Imagen'; h.db.google = { accessToken: REF } }, run: image },
    { site: 'OpenAI-compatible image', arrange: () => { h.db.sdProvider = 'openai-compat'; (h.db.openaiCompatImage as Record<string, unknown>).key = REF }, run: image },
    { site: 'WaveSpeed image', arrange: () => { h.db.sdProvider = 'wavespeed'; (h.db.wavespeedImage as Record<string, unknown>).key = REF }, run: image },
    { site: 'WaveSpeed model list', arrange: () => { (h.db.wavespeedImage as Record<string, unknown>).key = REF }, run: () => requestWavespeedModels(REF) },
    { site: 'Ollama cloud model list', arrange: () => {}, run: () => getOllamaModels('', 'cloud', REF) },
    { site: 'HypaMemory OpenAI embedding', arrange: () => {}, run: async () => { const p = new HypaProcesser('ada'); p.oaikey = REF; await p.addText(['hello world']) } },
    { site: 'HypaMemory custom embedding', arrange: () => { h.db.hypaCustomSettings = { url: 'https://embed.example.test/v1', key: REF, model: '' } }, run: () => new HypaProcesser('custom').addText(['hello world']) },
    { site: 'HypaMemory V2 embedding', arrange: () => { h.db.supaMemoryKey = REF }, run: () => new HypaProcessorV2<string>({ model: 'ada' }).addTexts([{ id: 'a', content: 'hello world' }]) },
    { site: 'Voyage contextual embedding', arrange: () => { h.db.voyageApiKey = REF }, run: () => getContextProvider('voyageContext3')!.embedQueries(['hello']) },
    { site: 'SupaMemory summarizer', arrange: () => { h.db.supaMemoryKey = REF }, run: () => supaMemory(chats(4), 250, 200, room, makeCharacter({}), tokenizer) },
    { site: 'HypaMemory V3 summarizer', arrange: () => { h.db.supaMemoryKey = REF }, run: () => hypaMemoryV2(chats(8), 80, 60, room, makeCharacter({}), tokenizer) },
]

/** Sites that send with a bare `fetch` or work on the value in the page: `unsupported` on Node, no request. */
const refused: Row[] = [
    { site: 'ElevenLabs TTS', arrange: () => { h.db.elevenLabKey = REF }, run: () => sayTTS(makeCharacter({ ttsMode: 'elevenlab' }), 'hello') },
    { site: 'ElevenLabs voice list', arrange: () => { h.db.elevenLabKey = REF }, run: () => getElevenTTSVoices() },
    { site: 'Fish Speech model list', arrange: () => { h.db.fishSpeechKey = REF }, run: () => fetchFishSpeechModels(REF) },
    { site: 'Hugging Face TTS', arrange: () => { h.db.huggingfaceKey = REF }, run: () => sayTTS(makeCharacter({ ttsMode: 'huggingface', hfTTS: { model: 'some/model', language: '' } }), 'hello') },
    { site: 'Stability image', arrange: () => { h.db.sdProvider = 'stability'; h.db.stabilityKey = REF }, run: image },
    { site: 'Playground subtitle', arrange: () => {}, run: () => requestOpenAITranscription(new File(['x'], 'a.mp3'), REF) },
]

let bareFetch: ReturnType<typeof vi.fn>

async function settle(row: Row): Promise<unknown> {
    return await row.run().then(() => null, (error: unknown) => error)
}

function serialized(call: Call): string {
    return [call.url, JSON.stringify(call.headers), call.body].join('\n')
}

beforeEach(() => {
    h.calls.length = 0
    h.alerts.length = 0
    h.db = baseDb()
    h.plat.isNodeServer = true
    h.plat.isTauri = false
    resetSecretRefState()
    bareFetch = vi.fn(async (url: string, init?: { headers?: unknown, body?: unknown }) => {
        record('fetch', url, init?.headers, init?.body)
        return new Response('{}', { status: 500 })
    })
    vi.stubGlobal('fetch', bareFetch)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('on a Node server page', () => {
    test.each(proxied)('$site: the proxy transport gets a deferred token, never the reference or a bare send', async (row) => {
        row.arrange()
        await settle(row)

        const carrying = h.calls.filter((call) => TOKEN_PATTERN.test(serialized(call)))
        expect(carrying.length).toBeGreaterThan(0)
        for (const call of carrying) {
            expect(call.via).not.toBe('fetch')
            const token = serialized(call).match(TOKEN_PATTERN)![0]
            expect(deferredSecretName(token)).toBe(NAME)
        }
        expect(h.calls.filter((call) => call.via === 'fetch')).toEqual([])
        for (const call of h.calls) {
            expect(serialized(call)).not.toContain('${')
        }
    })

    test.each(refused)('$site: answers unsupported and sends nothing', async (row) => {
        row.arrange()
        const outcome = await settle(row)

        expect(h.calls).toEqual([])
        expect(bareFetch).not.toHaveBeenCalled()
        const message = outcome instanceof SecretRefError ? outcome.message : h.alerts.join('\n')
        expect(message).toContain(REF)
        if (outcome instanceof SecretRefError) {
            expect(outcome.kind).toBe('unsupported')
        }
    })
})

describe('on the desktop app (Tauri)', () => {
    beforeEach(() => {
        h.plat.isNodeServer = false
        h.plat.isTauri = true
    })

    test.each(proxied)('$site: the value goes out and no token exists', async (row) => {
        row.arrange()
        await settle(row)

        const carrying = h.calls.filter((call) => serialized(call).includes(TAURI_VALUE))
        expect(carrying.length).toBeGreaterThan(0)
        for (const call of h.calls) {
            expect(serialized(call)).not.toContain('risu-deferred-')
            expect(serialized(call)).not.toContain('${')
        }
    })

    test.each(refused)('guard: $site: the value goes out as before', async (row) => {
        row.arrange()
        await settle(row)

        expect(h.calls.some((call) => serialized(call).includes(TAURI_VALUE))).toBe(true)
        for (const call of h.calls) {
            expect(serialized(call)).not.toContain('risu-deferred-')
        }
    })
})
