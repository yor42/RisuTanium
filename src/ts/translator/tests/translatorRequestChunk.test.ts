/**
 * The translator over a request chunk that cannot load: `translate` and `translateHTML` over the real `translator.ts`
 * with an injectable request chunk, an `alertError` spy, a counting `requestChatData` and an in-memory `LLMCacheStorage`.
 * A failed load leaves the text untranslated and writes no cache entry, so the next translate loads again.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createChunkLoader, type ChunkLoader } from '../../chunkLoader'

//#region module mocks

const h = vi.hoisted(() => ({
    state: { db: {} as Record<string, unknown> },
    alerts: [] as string[],
    store: new Map<string, string>(),
    setItemCalls: 0,
    requests: [] as string[],
    loader: null as unknown as ChunkLoader<{ requestChatData: (req: { formated: { content: string }[] }) => Promise<unknown> }>,
    regexReads: 0,
    audioPlays: 0,
}))

vi.mock('../../stores.svelte', async () => {
    const { writable: makeWritable } = await import('svelte/store')
    return { DBState: h.state, selectedCharID: makeWritable(0) }
})

vi.mock('../../alert', () => ({
    alertError: vi.fn((msg: string | Error) => { h.alerts.push(String(msg)) }),
    alertWait: vi.fn(),
}))

vi.mock('../../util', () => ({
    checkPersonaBinded: vi.fn(() => false),
    getNodetextToSentence: vi.fn(() => []),
    sleep: vi.fn(async () => {}),
}))

vi.mock('../../storage/database.svelte', () => {
    const getDatabase = () => h.state.db
    const getCurrentCharacter = () => (h.state.db.characters as unknown[])?.[0]
    const getCurrentChat = () => {
        const char = getCurrentCharacter() as { chats?: unknown[], chatPage?: number } | undefined
        return char?.chats?.[char.chatPage ?? 0]
    }
    return { getDatabase, getCurrentCharacter, getCurrentChat }
})

vi.mock('../../process/index.svelte', async () => {
    const { writable: makeWritable } = await import('svelte/store')
    return { doingChat: makeWritable(false) }
})

// The request chunk is whatever loader the row installs; the module wait's own loader registry is not used here.
vi.mock('../../process/sendChunk', () => ({
    peekRequestModule: () => h.loader.peek(),
    loadRequestModule: (report?: (error: unknown) => void) => h.loader.load(report),
}))

vi.mock('../../parser/chatML', () => ({ parseChatML: () => null }))
vi.mock('../../parser/parser.svelte', () => ({ applyMarkdownToNode: () => {}, risuChatParser: (data: string) => data }))
vi.mock('../../process/modules', () => ({
    getModuleRegexScripts: () => { h.regexReads++; return [] },
    moduleUpdate: () => {},
}))
vi.mock('../../process/scripts', () => ({ processScriptFull: async (_char: unknown, data: string) => ({ data }) }))
vi.mock('../../globalApi.svelte', () => ({
    globalFetch: async (_url: string, init: { body: { text: string[] } }) => ({
        ok: true,
        data: { translations: [{ text: 'D:' + init.body.text[0] }] },
    }),
}))
vi.mock('../../secretRef', () => ({
    resolveSecret: async (value: string) => value,
    resolveSecretForProxy: async (value: string) => value,
    SecretRefError: class SecretRefError extends Error {},
}))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: async (key: string) => h.store.get(key) ?? null,
            setItem: async (key: string, value: string) => { h.setItemCalls++; h.store.set(key, value); return value },
            iterate: async () => {},
            clear: async () => { h.store.clear() },
        }),
    },
}))

//#endregion

import { translate, translateHTML } from '../translator'

const CHUNK_ERROR = 'chunk failed'

function installDb() {
    h.state.db = {
        translatorType: 'llm',
        translator: 'ko',
        translatorInputLanguage: 'en',
        aiModel: 'gpt',
        playMessageOnTranslateEnd: false,
        deeplOptions: { freeApi: true, key: 'k' },
        presetRegex: [],
        characters: [{
            chaId: 'a', type: 'character', chatPage: 0, modules: [], customscript: [],
            chats: [{ id: 'cA', modules: [], message: [] }],
        }],
        modules: [],
        enabledModules: [],
        moduleIntergration: '',
        personas: [],
    }
}

/** A request chunk whose first `failures` imports fail; `thunk` counts every import attempt. */
function installLoader(failures: number) {
    const thunk = vi.fn(async () => {
        if (thunk.mock.calls.length <= failures) throw new Error(CHUNK_ERROR)
        return {
            requestChatData: async (req: { formated: { content: string }[] }) => {
                const text = req.formated[req.formated.length - 1].content
                h.requests.push(text)
                return { type: 'success', result: 'T:' + text }
            },
        }
    })
    h.loader = createChunkLoader(thunk)
    return thunk
}

beforeEach(() => {
    h.alerts.length = 0
    h.store.clear()
    h.setItemCalls = 0
    h.requests.length = 0
    installDb()
    vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('translator over a request chunk that fails to load', () => {
    test('G translate returns the text untranslated, alerts once and writes no cache entry; the next translate loads again', async () => {
        const thunk = installLoader(1)

        expect(await translate('alpha text', false)).toBe('alpha text')
        expect(h.alerts).toHaveLength(1)
        expect(h.alerts[0]).toContain(CHUNK_ERROR)
        expect(h.setItemCalls).toBe(0)
        expect(h.requests).toEqual([])

        expect(await translate('alpha text', false)).toBe('T:alpha text')
        expect(thunk).toHaveBeenCalledTimes(2)
        expect(h.requests).toEqual(['alpha text'])
        expect(h.alerts).toHaveLength(1)
    })

    test('G two concurrent translateHTML calls share one failed attempt and one alert', async () => {
        const thunk = installLoader(1)

        const results = await Promise.all([
            translateHTML('<p>beta one</p>', false, '', -1),
            translateHTML('<p>beta two</p>', false, '', -1),
        ])

        expect(results).toEqual(['<p>beta one</p>', '<p>beta two</p>'])
        expect(thunk).toHaveBeenCalledTimes(1)
        expect(h.alerts).toHaveLength(1)
        expect(h.setItemCalls).toBe(0)
        expect(h.requests).toEqual([])
    })
})
