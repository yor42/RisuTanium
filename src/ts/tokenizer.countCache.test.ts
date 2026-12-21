// @vitest-environment node
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { Tiktoken } from '@dqbd/tiktoken'
import cl100kRanks from '@dqbd/tiktoken/encoders/cl100k_base.json'
import o200kRanks from '../etc/o200k_base.json'
import { LLMTokenizer } from './model/types'
import type { OpenAIChat } from './process/index.svelte'

// The real tiktoken runs; a spy on its prototype counts encode calls. Web
// tokenizers, the Gemma tokenizer and every fetch are mocked, and no request
// leaves the process. The production count cache is module state shared by the
// whole file, so each case uses its own text prefix or a distinct configuration.
const state = vi.hoisted(() => ({
    db: {
        aiModel: 'reverse_proxy',
        customTokenizer: '',
        currentPluginProvider: 'prov',
        googleClaudeTokenizing: false,
        useTokenizerCaching: false,
        google: { accessToken: 'synthetic' },
    },
    modelTokenizer: 0 as number,
    providers: new Map<string, { tokenizer?: string; tokenizerFunc?: (content: string) => number[] }>(),
    gemmaCalls: 0,
    googleStatuses: [] as number[],
    deferMistral: null as Promise<void> | null,
}))

vi.mock('./storage/database.svelte', () => ({
    getDatabase: () => state.db,
    getCurrentCharacter: () => undefined,
}))
vi.mock('./process/files/inlays', () => ({ supportsInlayImage: () => false }))
vi.mock('./parser/parser.svelte', () => ({ risuChatParser: (text: string) => text }))
vi.mock('./globalApi.svelte', () => ({
    globalFetch: async () => {
        throw new Error('globalFetch must not be reached')
    },
}))
vi.mock('./model/modellist', async () => {
    const actual = await vi.importActual<typeof import('./model/types')>('./model/types')
    return {
        LLMTokenizer: actual.LLMTokenizer,
        getModelInfo: () => ({ name: 'Model X', internalID: 'model-x', tokenizer: state.modelTokenizer }),
    }
})
vi.mock('./plugins/plugins.svelte', () => ({ pluginV2: { providerOptions: state.providers } }))
vi.mock('./secretRef', () => ({ resolveSecret: async (value: string) => value }))
vi.mock('@mlc-ai/web-tokenizers', () => {
    // Each asset body names its tokenizer; the count is the text length plus an offset per tokenizer.
    const offsets: Record<string, number> = { mistral: 7, gemma: 11, llama: 13, llama3: 17 }
    class StampedTokenizer {
        constructor(public source: string) { }
        encode(text: string) {
            return new Array<number>(text.length + (offsets[this.source] ?? 1)).fill(1)
        }
    }
    const fromBuffer = async (buffer: ArrayBuffer) => new StampedTokenizer(new TextDecoder().decode(buffer))
    return { Tokenizer: { fromJSON: fromBuffer, fromSentencePiece: fromBuffer } }
})
vi.mock('@huggingface/transformers', () => ({
    GemmaTokenizer: class {
        encode(text: string) {
            state.gemmaCalls++
            return new Array<number>(text.length + 3).fill(1)
        }
    },
}))

import { ChatTokenizer, encode, warmTokenCount } from './tokenizer'

const sourceByAsset: Record<string, string> = {
    '/token/llama/llama.model': 'llama',
    '/token/llama/llama3.json': 'llama3',
    '/token/mistral/tokenizer.model': 'mistral',
    '/token/gemma/tokenizer.model': 'gemma',
}

function stubFetch(input: string | URL | Request): Promise<Response> {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const asset = sourceByAsset[url]
    if (asset !== undefined) {
        const body = new TextEncoder().encode(asset)
        const response = {
            status: 200,
            json: async () => ({ asset }),
            arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
        } as unknown as Response
        if (asset === 'mistral' && state.deferMistral) {
            return state.deferMistral.then(() => response)
        }
        return Promise.resolve(response)
    }
    if (url === '/token/llama/llama3.json') {
        return Promise.resolve({ status: 200, json: async () => ({}) } as unknown as Response)
    }
    if (url.startsWith('https://generativelanguage.googleapis.com/')) {
        const status = state.googleStatuses.shift() ?? 200
        return Promise.resolve({ status, json: async () => ({ totalTokens: 77 }) } as unknown as Response)
    }
    return Promise.reject(new Error(`unexpected fetch: ${url}`))
}

const encodeSpy = vi.spyOn(Tiktoken.prototype, 'encode')
const o200kOracle = new Tiktoken(o200kRanks.bpe_ranks, o200kRanks.special_tokens, o200kRanks.pat_str)
const cl100kOracle = new Tiktoken(cl100kRanks.bpe_ranks, cl100kRanks.special_tokens, cl100kRanks.pat_str)

beforeAll(() => { vi.stubGlobal('fetch', stubFetch) })
afterAll(() => { vi.unstubAllGlobals() })

type Config = {
    aiModel: string
    customTokenizer: string
    modelTokenizer: number
    flag?: boolean
    caching?: boolean
}

function setConfig(c: Config) {
    state.db.aiModel = c.aiModel
    state.db.customTokenizer = c.customTokenizer
    state.db.googleClaudeTokenizing = c.flag ?? false
    state.db.useTokenizerCaching = c.caching ?? false
    state.modelTokenizer = c.modelTokenizer
    state.providers.clear()
    state.db.currentPluginProvider = 'prov'
}

const O200K: Config = { aiModel: 'reverse_proxy', customTokenizer: '', modelTokenizer: LLMTokenizer.Unknown }
const CL100K: Config = { aiModel: 'model-x', customTokenizer: '', modelTokenizer: LLMTokenizer.Unknown }

afterEach(() => {
    setConfig(O200K)
    state.gemmaCalls = 0
    state.googleStatuses.length = 0
    state.deferMistral = null
})

const koreanText = (tag: string) => `${tag} 안녕하세요, 오늘은 날씨가 정말 좋네요. 같이 산책하러 갈까요? 😀`
const oracleOf = (tokenizer: Tiktoken, text: string) => tokenizer.encode(text).length
const chat = (content: string, extra: Partial<OpenAIChat> = {}) => ({ role: 'user', content, ...extra }) as OpenAIChat
const calls = () => encodeSpy.mock.calls.length

describe('regression reproducers: the send path recounts unchanged text', () => {
    test('R-1 second pass over unchanged text calls the tokenizer zero times, setting off', async () => {
        setConfig(O200K)
        const tok = new ChatTokenizer(0, 'name')
        const chats = Array.from({ length: 200 }, (_, i) => chat(
            i % 2 === 0 ? `r1 message ${i} with some English content` : koreanText(`r1 ${i}`),
            { name: `speaker-${i % 5}` },
        ))
        for (const c of chats) await tok.tokenizeChat(c)
        const before = calls()
        for (const c of chats) await tok.tokenizeChat(c)
        expect(calls() - before).toBe(0)
    })

    test('R-2 more distinct texts than the encode LRU holds still recount for free, setting on', async () => {
        setConfig({ ...O200K, caching: true })
        const tok = new ChatTokenizer(0, 'noName')
        const chats = Array.from({ length: 1600 }, (_, i) => chat(`r2 distinct ${i}`))
        for (const c of chats) await tok.tokenizeChat(c)
        const before = calls()
        for (const c of chats) await tok.tokenizeChat(c)
        expect(calls() - before).toBe(0)
    })
})

describe('G-equiv: counts equal an independent tiktoken oracle', () => {
    function buildChats(): OpenAIChat[] {
        const out: OpenAIChat[] = []
        const base = ['Hello world', '', '   \n\t ', '한국어 문장입니다.', '日本語のテキスト', '😀👍🏽 emoji 𠮷 surrogate', 'dup', 'dup']
        for (const text of base) out.push(chat(`eq ${text}`, { memo: 'm' }))
        out.push(chat(''), chat('   \n'))
        out.push(chat('eq long ' + 'abc 가나다 '.repeat(2500)))
        for (let i = 0; i < 100; i++) {
            const text = i % 3 === 0 ? koreanText(`eq ${i}`) : `eq near-duplicate ${i % 7} message body ${i}`
            out.push(chat(text, i % 4 === 0 ? { name: `n${i % 3}`, thoughts: [`thought ${i}`, koreanText(`t${i}`)] } : {}))
        }
        const joined = 'eq part one. ' + 'eq part two.'
        out.push(chat(joined), chat(joined.slice(3, 17)), chat('eq part one. '), chat('eq part two.'))
        out.push({ role: 'system', content: 'Summary of earlier events. ' + '\n\n---\n\n', memo: 'supaMemory' } as OpenAIChat)
        out.push({ role: 'system', content: '<Past Summary>\n요약 내용입니다.\n</Past Summary>' } as OpenAIChat)
        for (let i = 0; i < 150; i++) out.push(chat(`eq filler ${i} ${'x'.repeat(i % 40)}`, { name: 'filler' }))
        return out
    }

    function expectedFor(c: OpenAIChat, oracle: Tiktoken, additional: number, useName: boolean): number {
        let total = oracleOf(oracle, c.content) + additional
        if (c.name && useName) total += oracleOf(oracle, c.name) + 1
        for (const thought of c.thoughts ?? []) total += oracleOf(oracle, thought) + 1
        return total
    }

    async function pass(oracle: Tiktoken) {
        const chats = buildChats()
        const withExtra = new ChatTokenizer(3, 'noName')
        const plain = new ChatTokenizer(0, 'name')
        for (const c of chats) {
            expect(await withExtra.tokenizeChat(c, { countThoughts: true })).toBe(expectedFor(c, oracle, 3, false))
            expect(await plain.tokenizeChat(c, { countThoughts: true })).toBe(expectedFor(c, oracle, 0, true))
        }
    }

    test('three passes under o200k, a switch to cl100k, and back all match the oracle', async () => {
        setConfig(O200K)
        await pass(o200kOracle)
        await pass(o200kOracle)
        await pass(o200kOracle)
        setConfig(CL100K)
        await pass(cl100kOracle)
        await pass(cl100kOracle)
        setConfig(O200K)
        await pass(o200kOracle)
    })
})

describe('G-cfg: any single configuration field change changes the count', () => {
    const text = koreanText('cfg')
    const count = (tok: ChatTokenizer) => tok.tokenizeChat(chat(text))

    test('the Korean fixture really differs between o200k and cl100k', () => {
        expect(oracleOf(o200kOracle, text)).not.toBe(oracleOf(cl100kOracle, text))
    })

    test('G-cfg-aiModel', async () => {
        const tok = new ChatTokenizer(0, 'name')
        setConfig(O200K)
        expect(await count(tok)).toBe(oracleOf(o200kOracle, text))
        setConfig(CL100K)
        expect(await count(tok)).toBe(oracleOf(cl100kOracle, text))
    })

    test('G-cfg-customTokenizer', async () => {
        const tok = new ChatTokenizer(0, 'name')
        setConfig(O200K)
        expect(await count(tok)).toBe(oracleOf(o200kOracle, text))
        setConfig({ ...O200K, customTokenizer: 'mistral' })
        expect(await count(tok)).toBe(text.length + 7)
    })

    test('G-cfg-modelTokenizer', async () => {
        const tok = new ChatTokenizer(0, 'name')
        setConfig(CL100K)
        expect(await count(tok)).toBe(oracleOf(cl100kOracle, text))
        setConfig({ ...CL100K, modelTokenizer: LLMTokenizer.tiktokenO200Base })
        expect(await count(tok)).toBe(oracleOf(o200kOracle, text))
    })

    test('G-cfg-pluginTokenizer', async () => {
        const tok = new ChatTokenizer(0, 'name')
        setConfig({ aiModel: 'custom', customTokenizer: '', modelTokenizer: LLMTokenizer.Unknown })
        state.providers.set('prov', { tokenizer: 'o200k_base' })
        expect(await count(tok)).toBe(oracleOf(o200kOracle, text))
        state.providers.set('prov', { tokenizer: 'cl100k_base' })
        expect(await count(tok)).toBe(oracleOf(cl100kOracle, text))
        state.providers.set('A', { tokenizer: 'o200k_base' })
        state.providers.set('B', { tokenizer: 'cl100k_base' })
        state.db.currentPluginProvider = 'A'
        expect(await count(tok)).toBe(oracleOf(o200kOracle, text))
        state.db.currentPluginProvider = 'B'
        expect(await count(tok)).toBe(oracleOf(cl100kOracle, text))
    })
})

describe('G-google and G-plugin: routes that are not a function of the text are never cached', () => {
    test('G-google-fallback: a failed remote count and its local fallback do not stick', async () => {
        setConfig({ aiModel: 'model-x', customTokenizer: '', modelTokenizer: LLMTokenizer.GoogleCloud, flag: true })
        const tok = new ChatTokenizer(5, 'name')
        const text = 'google fallback synthetic text'
        state.googleStatuses.push(500, 200)
        expect(await tok.tokenizeChat(chat(text))).toBe(text.length + 11 + 5)
        expect(await tok.tokenizeChat(chat(text))).toBe(77 + 5)
    })

    test('G-google-off-cached: with the setting off the local Gemma count is cached', async () => {
        setConfig({ aiModel: 'model-x', customTokenizer: '', modelTokenizer: LLMTokenizer.GoogleCloud, flag: false })
        const tok = new ChatTokenizer(0, 'name')
        const text = 'google off synthetic text'
        expect(await tok.tokenizeChat(chat(text))).toBe(text.length + 3)
        const before = state.gemmaCalls
        expect(await tok.tokenizeChat(chat(text))).toBe(text.length + 3)
        expect(state.gemmaCalls - before).toBe(0)
    })

    test('G-plugin-func: tokenizerFunc results are fresh on every call', async () => {
        setConfig({ aiModel: 'custom', customTokenizer: '', modelTokenizer: LLMTokenizer.Unknown })
        const lengths = [3, 5, 8]
        let next = 0
        state.providers.set('prov', { tokenizer: 'custom', tokenizerFunc: () => new Array<number>(lengths[next++]).fill(1) })
        const tok = new ChatTokenizer(1, 'name')
        const text = 'plugin func synthetic text'
        expect(await tok.tokenizeChat(chat(text))).toBe(3 + 1)
        expect(await tok.tokenizeChat(chat(text))).toBe(5 + 1)
        expect(await tok.tokenizeChat(chat(text))).toBe(8 + 1)
    })
})

describe('G-llama3: the llama3 tokenizer names count with the Llama 3 vocab', () => {
    const text = 'llama3 routing synthetic text'
    const count = (tok: ChatTokenizer) => tok.tokenizeChat(chat(text))

    test('a custom llama3 tokenizer uses the Llama 3 vocab and llama keeps the Llama 2 vocab', async () => {
        const tok = new ChatTokenizer(0, 'name')
        setConfig({ ...O200K, customTokenizer: 'llama3' })
        expect(await count(tok)).toBe(text.length + 17)
        setConfig({ ...O200K, customTokenizer: 'llama' })
        expect(await count(tok)).toBe(text.length + 13)
    })

    test('a plugin llama3 tokenizer uses the Llama 3 vocab', async () => {
        const tok = new ChatTokenizer(0, 'name')
        setConfig({ aiModel: 'custom', customTokenizer: '', modelTokenizer: LLMTokenizer.Unknown })
        state.providers.set('prov', { tokenizer: 'llama3' })
        expect(await count(tok)).toBe(text.length + 17)
    })
})

describe('G-concurrency: the configuration is captured when the call starts', () => {
    test('G-midflight: a change while a tokenizer loads neither alters the result nor misfiles it', async () => {
        const text = 'midflight synthetic text for the count'
        const tok = new ChatTokenizer(0, 'name')
        // Leave the web tokenizer loaded as another type so the mistral load really waits.
        setConfig({ ...O200K, customTokenizer: 'llama' })
        await tok.tokenizeChat(chat('midflight warm-up'))

        let release!: () => void
        state.deferMistral = new Promise<void>((resolve) => { release = resolve })
        setConfig({ ...O200K, customTokenizer: 'mistral' })
        const first = tok.tokenizeChat(chat(text))
        setConfig(O200K)
        expect(await tok.tokenizeChat(chat(text))).toBe(oracleOf(o200kOracle, text))
        release()
        expect(await first).toBe(text.length + 7)
        expect(await tok.tokenizeChat(chat(text))).toBe(oracleOf(o200kOracle, text))
        state.deferMistral = null
        setConfig({ ...O200K, customTokenizer: 'mistral' })
        expect(await tok.tokenizeChat(chat(text))).toBe(text.length + 7)
    })

    test('G-sync-turn: a change right after the call starts does not alter its result', async () => {
        const text = koreanText('sync-turn')
        expect(oracleOf(o200kOracle, text)).not.toBe(oracleOf(cl100kOracle, text))
        const tok = new ChatTokenizer(0, 'name')
        setConfig(O200K)
        const pending = tok.tokenizeChat(chat(text))
        setConfig(CL100K)
        expect(await pending).toBe(oracleOf(o200kOracle, text))
        expect(await tok.tokenizeChat(chat(text))).toBe(oracleOf(cl100kOracle, text))
        setConfig(O200K)
        expect(await tok.tokenizeChat(chat(text))).toBe(oracleOf(o200kOracle, text))
    })
})

describe('G-error and G-nonstring: failures and odd input behave as before', () => {
    async function outcome(run: () => Promise<number>): Promise<{ value: number } | { error: string }> {
        try {
            return { value: await run() }
        } catch (e) {
            return { error: e instanceof Error ? e.message : String(e) }
        }
    }

    test('G-error: a special token rejects identically on every call and is never cached', async () => {
        setConfig(O200K)
        const tok = new ChatTokenizer(0, 'name')
        const bad = chat('error case <|endoftext|> inside')
        const before = calls()
        const results = [] as Array<{ value: number } | { error: string }>
        for (let i = 0; i < 3; i++) results.push(await outcome(() => tok.tokenizeChat(bad)))
        for (const r of results) {
            expect('error' in r && r.error).toContain('special token')
            expect(r).toEqual(results[0])
        }
        expect(calls() - before).toBe(3)
    })

    test('G-nonstring: undefined content gives what encode(undefined) gives, every call', async () => {
        setConfig(O200K)
        const tok = new ChatTokenizer(0, 'name')
        const direct = await outcome(async () => (await encode(undefined as unknown as string)).length)
        for (let i = 0; i < 2; i++) {
            expect(await outcome(() => tok.tokenizeChat(chat(undefined as unknown as string)))).toEqual(direct)
        }
    })
})

describe('G-nonstring-identity: a non-string input is never cached', () => {
    test('a mutable non-string input is counted afresh each call', async () => {
        setConfig({ ...O200K, customTokenizer: 'mistral' })
        const tok = new ChatTokenizer(0, 'name')
        const content = ['a']
        expect(await tok.tokenizeChat(chat(content as unknown as string))).toBe(1 + 7)
        content.push('b')
        expect(await tok.tokenizeChat(chat(content as unknown as string))).toBe(2 + 7)
    })
})

describe('G-bound-wired: the production cache is bounded', () => {
    test('after more distinct texts than the entry bound the first text is evicted', async () => {
        setConfig(O200K)
        const tok = new ChatTokenizer(0, 'noName')
        for (let i = 0; i <= 50_000; i++) await tok.tokenizeChat(chat(`b${i}`))
        const before = calls()
        await tok.tokenizeChat(chat('b0'))
        expect(calls() - before).toBe(1)
        await tok.tokenizeChat(chat('b50000'))
        expect(calls() - before).toBe(1)
    }, 120_000)
})

describe('warmTokenCount', () => {
    test('a warmed text is a hit for the send path and the encode runs once', async () => {
        setConfig(O200K)
        const text = koreanText('warm-once')
        const expected = oracleOf(o200kOracle, text)
        const before = encodeSpy.mock.calls.length
        expect(await warmTokenCount(text)).toBe('miss')
        expect(await warmTokenCount(text)).toBe('hit')
        const tokenizer = new ChatTokenizer(0, 'noName')
        expect(await tokenizer.tokenizeChat(chat(text))).toBe(expected)
        expect(encodeSpy.mock.calls.length - before).toBe(1)
    })

    test('a remote or plugin count is never triggered', async () => {
        setConfig({ aiModel: 'model-x', customTokenizer: '', modelTokenizer: LLMTokenizer.GoogleCloud, flag: true })
        const before = encodeSpy.mock.calls.length
        expect(await warmTokenCount('warm-skipped')).toBe('skipped')
        expect(state.googleStatuses.length).toBe(0)
        expect(encodeSpy.mock.calls.length).toBe(before)
    })
})
