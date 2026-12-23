import { describe, expect, test, vi } from 'vitest'

vi.mock('../../templates/jsonSchema', () => ({ extractJSON: (data: string) => data }))

import { responsesStreamTransform } from './responsesStreamTransform'
import type { StreamResponseChunk } from '../request'
import type { TokenUsage } from '../../../usage/usageTypes'
import { frozenResponsesStreamTransform } from '../tests/frozenStreamReadersPre2661'

/**
 * Responses events end at two consecutive line ends of any kind. T17 (bare CR and mixed line ends) is a regression
 * reproducer; T17b (a CRLF event cut between its CR and LF) and T18 (CRLF and LF) are guards against the pre-change reader.
 */

const RULE = { extractJson: null, jsonSchema: false }
const encoder = new TextEncoder()

async function drive(
    make: (onUsage: (u: TokenUsage) => void) => TransformStream<Uint8Array, StreamResponseChunk>,
    writes: Uint8Array[],
) {
    const usage: TokenUsage[] = []
    const t = make((u) => usage.push(u))
    const emissions: StreamResponseChunk[] = []
    const reading = (async () => {
        const reader = t.readable.getReader()
        for (;;) {
            const r = await reader.read()
            if (r.done) break
            emissions.push(r.value)
        }
    })()
    const writer = t.writable.getWriter()
    for (const w of writes) await writer.write(w)
    await writer.close()
    await reading
    return { emissions, usage, last: emissions[emissions.length - 1] }
}

const live = (onUsage: (u: TokenUsage) => void) => responsesStreamTransform(RULE, { onUsage })
const frozen = (onUsage: (u: TokenUsage) => void) => frozenResponsesStreamTransform(RULE, { onUsage })

const delta = (t: string) => JSON.stringify({ type: 'response.output_text.delta', delta: t })
const completed = JSON.stringify({ type: 'response.completed', response: { status: 'completed', usage: { input_tokens: 3, output_tokens: 4, total_tokens: 7 } } })

function partitions(body: string): Uint8Array[][] {
    const bytes = encoder.encode(body)
    return [
        [bytes],
        Array.from(bytes, (_, i) => bytes.subarray(i, i + 1)),
        [bytes.subarray(0, Math.floor(bytes.length / 2)), bytes.subarray(Math.floor(bytes.length / 2))],
    ]
}

describe('responses line ends', () => {
    test('T17 events split on bare CR and on mixed line ends, at every partition', async () => {
        const bodies = [
            `event: response.output_text.delta\rdata: ${delta('A')}\r\revent: response.output_text.delta\rdata: ${delta('B')}\r\rdata: ${completed}\r\r`,
            `event: x\r\ndata: ${delta('A')}\r\r\ndata: ${delta('B')}\n\r\ndata: ${completed}\n\n`,
        ]
        for (const body of bodies) {
            for (const writes of partitions(body)) {
                const got = await drive(live, writes)
                expect(got.last['0']).toBe('AB')
                expect(got.usage.length).toBe(1)
            }
        }
    })

    test('T17b a CRLF event of two data lines cut between its CR and LF reads as before', async () => {
        const item = JSON.stringify({ type: 'response.output_item.done', item: { type: 'function_call', call_id: 'c1', name: 'f', arguments: '{}' } }, null, 1)
        const itemLines = item.split('\n').map((line) => `data: ${line}`).join('\r\n')
        const body = `data: ${delta('A')}\r\n\r\n${itemLines}\r\n\r\ndata: ${completed}\r\n\r\n`
        const bytes = encoder.encode(body)
        for (let cut = 1; cut < bytes.length; cut++) {
            const writes = [bytes.subarray(0, cut), bytes.subarray(cut)]
            const got = await drive(live, writes)
            const want = await drive(frozen, writes)
            expect(want.last['__tool_calls'], `cut ${cut}`).toContain('c1')
            expect(got.last, `cut ${cut}`).toEqual(want.last)
            expect(got.usage, `cut ${cut}`).toEqual(want.usage)
        }
    })

    test('T18 CRLF and LF bodies read alike', async () => {
        const lf = `event: a\ndata: ${delta('A')}\n\ndata: ${completed}\n\n`
        for (const body of [lf, lf.replace(/\n/g, '\r\n')]) {
            for (const writes of partitions(body)) {
                expect((await drive(live, writes)).last['0']).toBe('A')
            }
        }
    })
})
