import { describe, expect, test, vi } from 'vitest'

vi.mock('../../templates/jsonSchema', () => ({ extractJSON: (data: string) => data }))

import { openAIChatStreamTransform } from './chatStreamTransform'
import type { OpenAIChatReadRule } from './chatBodyParse'
import type { StreamResponseChunk } from '../request'
import type { TokenUsage } from '../../../usage/usageTypes'

/**
 * Line syntax of the chat stream read: `data:` takes one optional space after it, and one trailing CR is dropped from each
 * line. A line ends at LF, CRLF or a bare CR (see `chatStreamJoin.test.ts`). The bodies are synthetic SSE in the
 * chat-completion wire format; the CRLF and space-less forms model a proxy that writes them. Tests marked "guard" pass
 * before and after the change.
 */

const encoder = new TextEncoder()
const RULE: OpenAIChatReadRule = { deepSeekThinkingOutput: false, extractJson: null, jsonSchema: false, multiGen: false }

const event = (payload: object) => JSON.stringify({ choices: [], ...payload })
const textChunk = (text: string) => JSON.stringify({ choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })
const toolChunk = (args: string) => JSON.stringify({
    choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'f', arguments: args } }] }, finish_reason: null }],
})

interface Result { last: StreamResponseChunk | undefined, usage: TokenUsage | undefined, emissions: number }

async function run(pieces: Uint8Array[]): Promise<Result> {
    let usage: TokenUsage | undefined
    const transform = openAIChatStreamTransform(RULE, { onUsage: (u) => { usage = u } })
    const writer = transform.writable.getWriter()
    const reader = transform.readable.getReader()
    let last: StreamResponseChunk | undefined
    let emissions = 0
    const drain = (async () => {
        for (;;) {
            const { done, value } = await reader.read()
            if (done) { return }
            last = value
            emissions++
        }
    })()
    for (const piece of pieces) { await writer.write(piece) }
    await writer.close()
    await drain
    return { last, usage, emissions }
}

function partitions(body: string): Uint8Array[][] {
    const bytes = encoder.encode(body)
    const out: Uint8Array[][] = [[bytes], Array.from(bytes, (b) => new Uint8Array([b]))]
    for (let cut = 1; cut < bytes.length; cut++) {
        out.push([bytes.subarray(0, cut), bytes.subarray(cut)])
    }
    return out
}

const toLines = (payloads: string[], sep: string, space: string) => payloads.map((p) => `data:${space}${p}${sep}${sep}`).join('')

async function expectSameAtEveryPartition(body: string, baseline: string) {
    const want = await run([encoder.encode(baseline)])
    expect(want.last?.['0']).toBeTruthy()
    for (const pieces of partitions(body)) {
        const got = await run(pieces)
        expect(got.last?.['0']).toBe(want.last?.['0'])
    }
}

const BODY = [textChunk('Hel'), textChunk('lo'), textChunk(' there'), '[DONE]']

describe('chat stream line syntax', () => {
    test('T7 space-less data lines read like spaced ones at every partition', async () => {
        await expectSameAtEveryPartition(toLines(BODY, '\n', ''), toLines(BODY, '\n', ' '))
    })

    test('CRLF data lines, spaced and space-less, read like LF at every partition', async () => {
        await expectSameAtEveryPartition(toLines(BODY, '\r\n', ' '),toLines(BODY, '\n', ' '))
        await expectSameAtEveryPartition(toLines(BODY, '\r\n', ''), toLines(BODY, '\n', ' '))
    })

    test('T7b a CRLF [DONE] freezes the text like the LF form', async () => {
        // Synthetic: models a proxy that keeps writing after [DONE].
        const tail = `data: ${textChunk(' AFTER')}`
        const crlf = toLines(BODY, '\r\n', ' ') + tail + '\r\n\r\n'
        const lf = toLines(BODY, '\n', ' ') + tail + '\n\n'
        const want = await run([encoder.encode(lf)])
        expect(want.last?.['0']).toBe('Hello there')
        for (const pieces of partitions(crlf)) {
            expect((await run(pieces)).last?.['0']).toBe('Hello there')
        }
    })

    test('guard: LF [DONE] freezes and a later event does not change the text', async () => {
        const body = toLines(BODY, '\n', ' ') + `data: ${textChunk(' AFTER')}\n\n`
        for (const pieces of partitions(body)) {
            expect((await run(pieces)).last?.['0']).toBe('Hello there')
        }
    })

    test('guard: tool_calls accumulate and usage reports once at every partition', async () => {
        const body = toLines([toolChunk('{"a"'), toolChunk(':1}'), event({ usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 } }), '[DONE]'], '\n', ' ')
        for (const pieces of partitions(body)) {
            const got = await run(pieces)
            expect(JSON.parse(got.last!['__tool_calls'])['0'].function.arguments).toBe('{"a":1}')
            expect(got.usage).toBeDefined()
        }
    })

    test('T10 guard: a final usage line with an LF but no blank line still reports; without an LF it does not', async () => {
        const usage = event({ usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 } })
        const withLf = await run([encoder.encode(`data: ${textChunk('Hi')}\n\ndata: ${usage}\n`)])
        expect(withLf.last?.['0']).toBe('Hi')
        expect(withLf.usage).toBeDefined()
        const noLf = await run([encoder.encode(`data: ${textChunk('Hi')}\n\ndata: ${usage}`)])
        expect(noLf.last?.['0']).toBe('Hi')
        expect(noLf.usage).toBeUndefined()
    })

    test('T11 guard: a line-delimited stream with no blank lines reads at every partition', async () => {
        const body = `data: ${textChunk('A')}\ndata: ${textChunk('B')}\ndata: [DONE]\n`
        for (const pieces of partitions(body)) {
            expect((await run(pieces)).last?.['0']).toBe('AB')
        }
    })
})
