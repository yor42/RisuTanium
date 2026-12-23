import { describe, expect, test, vi } from 'vitest'

vi.mock('../../templates/jsonSchema', () => ({ extractJSON: (data: string) => data }))

import { openAIChatStreamTransform, MAX_HELD_DATA_CHARS } from './chatStreamTransform'
import type { OpenAIChatReadRule } from './chatBodyParse'
import { replayOpenAIChatStream } from '../../../nativeReply/streamReplay'
import { createUsageMeter } from '../../../usage/usageMeter'

/**
 * The cap on the unparsed `data:` text the chat parser holds. Regression reproducers: C1b, C2 (the 11-line row), C4.
 * Compatibility guards (they pass with and without the cap): C1a, C2 (the 10-line row), C3, C5, C6's under-cap row.
 */

const RULE: OpenAIChatReadRule = { deepSeekThinkingOutput: false, extractJson: null, jsonSchema: false, multiGen: false }
const encoder = new TextEncoder()
const text = (t: string) => JSON.stringify({ choices: [{ index: 0, delta: { content: t }, finish_reason: null }] })
// An unterminated event: no line of it parses alone, and padding it with JSON whitespace keeps the joined text valid.
const HEAD = '{"choices":[{"index":0,"delta":{"content":"X"}}'
const CLOSE = ']}'

/** Reads the writes through the transform and returns the last text emitted. */
async function read(writes: Uint8Array[]): Promise<string> {
    const transform = openAIChatStreamTransform(RULE, {})
    const writer = transform.writable.getWriter()
    const reader = transform.readable.getReader()
    let last = ''
    const draining = (async () => {
        for (;;) {
            const r = await reader.read()
            if (r.done) return
            last = r.value['0'] ?? last
        }
    })()
    for (const w of writes) await writer.write(w)
    await writer.close()
    await draining
    return last
}

const whole = (body: string) => [encoder.encode(body)]
const byLine = (body: string) => body.split(/(?<=\n)/).map(l => encoder.encode(l))

/** An unterminated first line whose payload is exactly `size` characters. */
const heldOpen = (size: number) => HEAD + ' '.repeat(size - HEAD.length)
const event = (first: string) => `data: ${first}\ndata: ${CLOSE}\n\ndata: ${text('Y')}\n\n`

describe('chat held data cap', () => {
    test('C1a held text of exactly the cap still joins the next line', async () => {
        const body = event(heldOpen(MAX_HELD_DATA_CHARS))
        for (const w of [whole(body), byLine(body)]) expect(await read(w)).toBe('XY')
    })

    test('C1b held text one character past the cap is dropped, and the stream goes on', async () => {
        const body = event(heldOpen(MAX_HELD_DATA_CHARS + 1))
        for (const w of [whole(body), byLine(body)]) expect(await read(w)).toBe('Y')
    })

    test('C2 held lines are summed and each newline between them counts', async () => {
        // A first line plus 1000 whitespace lines of 999 characters: held size = first + 1000 * (1 + 999).
        const pad = ' '.repeat(999)
        const tail = `data: ${CLOSE}\n\ndata: ${text('Y')}\n\n`
        const run = (first: number) => read(byLine(`data: ${heldOpen(first)}\n` + `data: ${pad}\n`.repeat(1000) + tail))
        expect(await run(MAX_HELD_DATA_CHARS - 1000 * 1000)).toBe('XY')
        expect(await run(MAX_HELD_DATA_CHARS - 1000 * 1000 + 1)).toBe('Y')
    })

    test('C3 an event that parses alone is not held, whatever its size', async () => {
        const big = 'b'.repeat(MAX_HELD_DATA_CHARS * 2)
        const body = `data: ${text(big)}\n\ndata: ${text('Y')}\n\n`
        expect(await read(byLine(body))).toBe(big + 'Y')
        expect(await read(whole(body))).toBe(big + 'Y')
    })

    test('C4 lines held after an over-cap drop start a fresh join', async () => {
        const body = `data: ${heldOpen(MAX_HELD_DATA_CHARS + 1)}\ndata: ${HEAD}\ndata: ${CLOSE}\n\n`
        expect(await read(byLine(body))).toBe('X')
    })

    test('C5 a normal multi-line data event is unchanged', async () => {
        const body = `data: {"choices":[{"index":0,\ndata: "delta":{"content":"X"}}]}\n\ndata: ${text('Y')}\n\n`
        expect(await read(byLine(body))).toBe('XY')
        expect(await read(whole(body))).toBe('XY')
    })

    test('C6 live partitions and replay give the same text over and under the cap', async () => {
        for (const size of [MAX_HELD_DATA_CHARS, MAX_HELD_DATA_CHARS + 1]) {
            const body = event(heldOpen(size))
            const live = await read(whole(body))
            const replay = await replayOpenAIChatStream({ bytes: encoder.encode(body), complete: true, rule: RULE }, createUsageMeter())
            expect(await read(byLine(body))).toBe(live)
            expect(replay.modelText).toBe(live)
        }
    })
})
