import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createTokenizerEngines, type TokenEncoding, type TokenizerEngines, type TokenizerRequest } from './tokenizerEngines'
import {
    createTokenizerClient,
    TOKENIZER_IDLE_MS,
    type TokenizerWorkerPort,
    type TokenizerWorkerReply,
    type TokenizerWorkerRequest,
} from './tokenizerWorkerClient'
import { createTokenizerWorkerHandler } from './tokenizer.worker'
import { startTokenPrewarm } from './tokenizerPrewarm'

// A port whose worker side is the real handler over the given engines; both directions go through structuredClone like a real worker.
// `hold` keeps replies back so a test can keep a request in flight.
function loopbackPort(engines: TokenizerEngines, log?: { terminated: number }) {
    let onReply: (reply: TokenizerWorkerReply) => void = () => { }
    let onFailure: () => void = () => { }
    const held: Array<() => void> = []
    const state = { hold: false }
    const handler = createTokenizerWorkerHandler(engines, reply => {
        const send = () => onReply(structuredClone(reply))
        if (state.hold) held.push(send)
        else send()
    })
    const port: TokenizerWorkerPort = {
        post: (message: TokenizerWorkerRequest) => { void handler(structuredClone(message)) },
        listen(reply, failure) { onReply = reply; onFailure = failure },
        terminate() { if (log) log.terminated++ },
    }
    return { port, state, release: () => held.splice(0).forEach(send => send()), fail: () => onFailure() }
}

const fakeEngines = (calls?: string[]): TokenizerEngines => ({
    async encode(request: TokenizerRequest, text: string): Promise<TokenEncoding> {
        calls?.push(`${request.kind}:${text}`)
        return [text.length, text.length + 1]
    },
})

// The package's wasm build does not load under node; a stub stamped with the asset size stands in, so this
// row proves the routing and the typed-array clone, while the two tiktoken rows and gemma run the real libraries.
vi.mock('@mlc-ai/web-tokenizers', () => {
    class SizedTokenizer {
        constructor(private size: number) { }
        encode(text: string) { return Int32Array.from(Array.from(text), char => char.codePointAt(0)! + this.size) }
    }
    const fromBuffer = async (buffer: ArrayBuffer) => new SizedTokenizer(buffer.byteLength)
    return { Tokenizer: { fromJSON: fromBuffer, fromSentencePiece: fromBuffer } }
})

describe('A9: the worker path returns the ids of the page engines for each library', () => {
    const realFetch = globalThis.fetch
    beforeEach(() => {
        globalThis.fetch = (async (input: string | URL | Request) => {
            const url = String(input)
            const bytes = readFileSync(resolve(__dirname, '../../public' + url))
            return new Response(new Uint8Array(bytes))
        }) as typeof fetch
    })
    afterEach(() => { globalThis.fetch = realFetch })

    const texts = ['Hello, world!', 'The quick brown fox jumps over the lazy dog. 안녕하세요 \u{1F600}', '']
    const cases: Array<[string, TokenizerRequest]> = [
        ['tiktoken cl100k_base', { kind: 'tik', model: 'cl100k_base' }],
        ['tiktoken o200k_base', { kind: 'tik', model: 'o200k_base' }],
        ['web-tokenizers sentencepiece (llama)', { kind: 'web', type: 'llama' }],
        ['web-tokenizers json (claude)', { kind: 'web', type: 'claude' }],
        ['transformers gemma', { kind: 'gemma' }],
    ]
    for (const [name, request] of cases) {
        it(name, async () => {
            const page = createTokenizerEngines()
            const loop = loopbackPort(createTokenizerEngines())
            const client = createTokenizerClient({ fallback: createTokenizerEngines(), spawn: () => loop.port })
            for (const text of texts) {
                const viaWorker = await client.encode(request, text)
                const onPage = await page.encode(request, text)
                expect(Array.from(viaWorker)).toEqual(Array.from(onPage))
                expect(viaWorker.constructor).toBe(onPage.constructor)
            }
            expect((await client.encode(request, texts[1])).length).toBeGreaterThan(3)
        }, 60_000)
    }
})

describe('fallback with the same output', () => {
    it('runs on the page engines when no worker can start', async () => {
        const calls: string[] = []
        const client = createTokenizerClient({ fallback: fakeEngines(calls), spawn: () => null })
        expect(await client.encode({ kind: 'gemma' }, 'abc')).toEqual([3, 4])
        expect(calls).toEqual(['gemma:abc'])
    })

    it('treats a throwing spawn as no worker and does not retry the start', async () => {
        const spawn = vi.fn(() => { throw new Error('no worker') })
        const client = createTokenizerClient({ fallback: fakeEngines(), spawn })
        expect(await client.encode({ kind: 'gemma' }, 'ab')).toEqual([2, 3])
        expect(await client.encode({ kind: 'gemma' }, 'abc')).toEqual([3, 4])
        expect(spawn).toHaveBeenCalledTimes(1)
    })

    it('answers requests in flight on the page when the worker fails, then stays on the page', async () => {
        const loop = loopbackPort(fakeEngines())
        loop.state.hold = true
        const spawn = vi.fn(() => loop.port)
        const client = createTokenizerClient({ fallback: fakeEngines(), spawn })
        const first = client.encode({ kind: 'gemma' }, 'abcd')
        loop.fail()
        expect(await first).toEqual([4, 5])
        expect(await client.encode({ kind: 'gemma' }, 'xy')).toEqual([2, 3])
        expect(spawn).toHaveBeenCalledTimes(1)
    })

    it('retries on the page when the worker answers with a load error', async () => {
        const failing: TokenizerEngines = { encode: async () => { throw new Error('wasm blocked') } }
        const loop = loopbackPort(failing)
        const client = createTokenizerClient({ fallback: fakeEngines(), spawn: () => loop.port })
        expect(await client.encode({ kind: 'tik', model: 'cl100k_base' }, 'abc')).toEqual([3, 4])
    })

    it('raises the page error when both sides fail', async () => {
        const failing: TokenizerEngines = { encode: async () => { throw new Error('vocabulary missing') } }
        const loop = loopbackPort(failing)
        const client = createTokenizerClient({ fallback: failing, spawn: () => loop.port })
        await expect(client.encode({ kind: 'gemma' }, 'abc')).rejects.toThrow('vocabulary missing')
    })
})

describe('A9b: idle termination', () => {
    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })

    const setup = () => {
        const log = { terminated: 0 }
        const ports: Array<ReturnType<typeof loopbackPort>> = []
        const spawn = vi.fn(() => {
            const loop = loopbackPort(fakeEngines(), log)
            ports.push(loop)
            return loop.port
        })
        const client = createTokenizerClient({ fallback: fakeEngines(), spawn })
        return { log, ports, spawn, client }
    }

    it('terminates after the idle period and the next call starts a new worker with the same ids', async () => {
        const { log, spawn, client } = setup()
        const before = await client.encode({ kind: 'gemma' }, 'hello')
        expect(spawn).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(TOKENIZER_IDLE_MS - 1)
        expect(log.terminated).toBe(0)
        await vi.advanceTimersByTimeAsync(1)
        expect(log.terminated).toBe(1)
        const after = await client.encode({ kind: 'gemma' }, 'hello')
        expect(spawn).toHaveBeenCalledTimes(2)
        expect(after).toEqual(before)
    })

    it('keeps the worker while a request is in flight and terminates one period after it ends', async () => {
        const { log, ports, client } = setup()
        await client.encode({ kind: 'gemma' }, 'warm')
        await vi.advanceTimersByTimeAsync(TOKENIZER_IDLE_MS - 10)
        ports[0].state.hold = true
        const slow = client.encode({ kind: 'gemma' }, 'slow')
        await vi.advanceTimersByTimeAsync(TOKENIZER_IDLE_MS * 3)
        expect(log.terminated).toBe(0)
        ports[0].release()
        expect(await slow).toEqual([4, 5])
        await vi.advanceTimersByTimeAsync(TOKENIZER_IDLE_MS - 1)
        expect(log.terminated).toBe(0)
        await vi.advanceTimersByTimeAsync(1)
        expect(log.terminated).toBe(1)
    })

    it('a call inside the window moves the deadline', async () => {
        const { log, client } = setup()
        await client.encode({ kind: 'gemma' }, 'a')
        await vi.advanceTimersByTimeAsync(TOKENIZER_IDLE_MS - 1000)
        await client.encode({ kind: 'gemma' }, 'b')
        await vi.advanceTimersByTimeAsync(1000)
        expect(log.terminated).toBe(0)
        await vi.advanceTimersByTimeAsync(TOKENIZER_IDLE_MS - 1001)
        expect(log.terminated).toBe(0)
        await vi.advanceTimersByTimeAsync(1)
        expect(log.terminated).toBe(1)
    })

    it('a call arriving at the idle deadline of a worker with no request in flight is still answered', async () => {
        const { spawn, client } = setup()
        await client.encode({ kind: 'gemma' }, 'a')
        await vi.advanceTimersByTimeAsync(TOKENIZER_IDLE_MS)
        expect(await client.encode({ kind: 'gemma' }, 'abc')).toEqual([3, 4])
        expect(spawn).toHaveBeenCalledTimes(2)
    })

    it('chat-open warm-up through the worker finishes and does not hold the worker beyond the idle period', async () => {
        const { log, spawn, client } = setup()
        const queue: Array<() => void> = []
        const handle = startTokenPrewarm(['one', 'two', 'three'], {
            whenIdle: callback => { queue.push(callback) },
            now: () => 0,
            warm: async text => { await client.encode({ kind: 'tik', model: 'cl100k_base' }, text); return 'miss' },
        })
        while (queue.length > 0) {
            queue.shift()!()
            await vi.advanceTimersByTimeAsync(0)
        }
        const stats = await handle.done
        expect(stats.counted).toBe(3)
        expect(spawn).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(TOKENIZER_IDLE_MS)
        expect(log.terminated).toBe(1)
    })
})
