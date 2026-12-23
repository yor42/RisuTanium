import { describe, expect, test, vi } from 'vitest'

vi.mock('../templates/jsonSchema', () => ({ extractJSON: (data: string) => data }))

import { geminiStreamTransform } from './geminiStreamTransform'
import { LLMFormat } from '../../model/types'
import type { StreamResponseChunk } from './request'
import type { TokenUsage } from '../../usage/usageTypes'

/**
 * Line syntax of the Gemini stream read: `data:` takes one optional space and a trailing CR is dropped from each line. A
 * line ends at LF, CRLF or a bare CR (see `geminiStreamJoin.test.ts`).
 * The bodies are synthetic Gemini SSE; the CRLF and space-less forms model a proxy that writes them. "guard" tests pass
 * before and after the change (the data is trimmed, so CRLF already worked).
 */

const encoder = new TextEncoder()
const SIG = { saveSignatures: false, signatureSource: 'gemini-x', signatureFormat: LLMFormat.GoogleCloud }

const textEvent = (text: string) => JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })
const usageEvent = () => JSON.stringify({ usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 4, totalTokenCount: 7 } })

async function run(pieces: Uint8Array[]): Promise<{ last: StreamResponseChunk | undefined, usage: TokenUsage | undefined }> {
    let usage: TokenUsage | undefined
    const transform = geminiStreamTransform(SIG, { onUsage: (u) => { usage = u } })
    const writer = transform.writable.getWriter()
    const reader = transform.readable.getReader()
    let last: StreamResponseChunk | undefined
    const drain = (async () => {
        for (;;) {
            const { done, value } = await reader.read()
            if (done) { return }
            last = value
        }
    })()
    for (const piece of pieces) { await writer.write(piece) }
    await writer.close()
    await drain
    return { last, usage }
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
const BODY = [textEvent('Hel'), textEvent('lo'), usageEvent()]

describe('gemini stream line syntax', () => {
    test('T9 space-less data lines read like spaced ones at every partition', async () => {
        const want = await run([encoder.encode(toLines(BODY, '\n', ' '))])
        expect(want.last?.['0']).toBe('Hello')
        for (const pieces of partitions(toLines(BODY, '\n', ''))) {
            const got = await run(pieces)
            expect(got.last?.['0']).toBe('Hello')
        }
    })

    test('T9b guard: CRLF data lines read like LF at every partition', async () => {
        for (const pieces of partitions(toLines(BODY, '\r\n', ' '))) {
            expect((await run(pieces)).last?.['0']).toBe('Hello')
        }
    })

    test('CRLF space-less data lines read like LF at every partition', async () => {
        for (const pieces of partitions(toLines(BODY, '\r\n', ''))) {
            expect((await run(pieces)).last?.['0']).toBe('Hello')
        }
    })

    test('T10 guard: a final usage line with an LF reports; without an LF it does not', async () => {
        const withLf = await run([encoder.encode(`data: ${textEvent('Hi')}\n\ndata: ${usageEvent()}\n`)])
        expect(withLf.last?.['0']).toBe('Hi')
        expect(withLf.usage).toBeDefined()
        const noLf = await run([encoder.encode(`data: ${textEvent('Hi')}\n\ndata: ${usageEvent()}`)])
        expect(noLf.usage).toBeUndefined()
    })

    // A committed `[DONE]` halts the read before it emits, so these feed one line per write, as the replay does.
    const perLine = (body: string) => body.split(/(?<=\n)/).map((line) => encoder.encode(line))

    test('guard: a committed [DONE] halts and a later event is not read', async () => {
        const body = toLines([textEvent('Hi'), '[DONE]', textEvent(' AFTER')], '\n', ' ')
        expect((await run(perLine(body))).last?.['0']).toBe('Hi')
    })

    test('T11 guard: a line-delimited stream with no blank lines reads', async () => {
        const body = `data: ${textEvent('A')}\ndata: ${textEvent('B')}\ndata: [DONE]\n`
        expect((await run(perLine(body))).last?.['0']).toBe('AB')
    })
})
