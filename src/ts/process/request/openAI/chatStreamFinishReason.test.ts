import { describe, expect, test, vi } from 'vitest'

vi.mock('../../templates/jsonSchema', () => ({ extractJSON: (data: string) => data }))

import { openAIChatStreamTransform } from './chatStreamTransform'
import type { OpenAIChatReadRule } from './chatBodyParse'
import type { StreamResponseChunk } from '../request'

/**
 * The stream transform reports the last non-empty `finish_reason` of the stream under `__finish_reason`, beside the
 * generation keys, so the consumer can tell a reply cut off at the token limit from a finished one.
 */

const encoder = new TextEncoder()
const MODEL = 'gpt-4o-mini'

const RULE: OpenAIChatReadRule = { deepSeekThinkingOutput: false, extractJson: null, jsonSchema: false, multiGen: false }

function chunkEvent(delta: Record<string, unknown> | null, index = 0, finishReason: string | null = null): string {
    const choices = delta === null ? [] : [{ index, delta, finish_reason: finishReason }]
    return 'data: ' + JSON.stringify({ id: 'chatcmpl-abc123', object: 'chat.completion.chunk', created: 1731000000, model: MODEL, choices }) + '\n\n'
}
const content = (text: string, index = 0) => chunkEvent({ content: text }, index)
const reasoning = (text: string) => chunkEvent({ reasoning_content: text })
const finish = (reason: string | null, index = 0) => chunkEvent({}, index, reason)
const DONE = 'data: [DONE]\n\n'

async function lastEmission(parts: string[], rule: OpenAIChatReadRule, oneByte: boolean): Promise<StreamResponseChunk> {
    const body = encoder.encode(parts.join(''))
    const pieces: Uint8Array[] = oneByte
        ? Array.from(body, (b) => new Uint8Array([b]))
        : parts.map((part) => encoder.encode(part))
    const transform = openAIChatStreamTransform(rule, {})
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
    if (!last) { throw new Error('no emission') }
    return last
}

describe.each([['natural chunking', false], ['one byte at a time', true]])('finish reason, %s', (_name, oneByte) => {
    test('a final length choice is reported beside the text', async () => {
        const last = await lastEmission([content('Hel'), content('lo'), finish('length'), DONE], RULE, oneByte)
        expect(last['0']).toBe('Hello')
        expect(last['__finish_reason']).toBe('length')
    })

    test('a stop reason is reported as it is', async () => {
        const last = await lastEmission([content('Hello'), finish('stop'), DONE], RULE, oneByte)
        expect(last['__finish_reason']).toBe('stop')
    })

    test('guard: a stream whose finish_reason is always null carries no key', async () => {
        const last = await lastEmission([content('Hello'), finish(null), DONE], RULE, oneByte)
        expect(Object.keys(last)).toEqual(['0'])
    })

    test('a reasoning stream keeps the thoughts text and reports the reason', async () => {
        const last = await lastEmission([reasoning('think'), content('answer'), finish('length'), DONE], RULE, oneByte)
        expect(last['0']).toBe('<Thoughts>\nthink\n</Thoughts>\nanswer')
        expect(last['__finish_reason']).toBe('length')
    })

    test('a final choice without a delta still records its reason', async () => {
        const noDelta = 'data: ' + JSON.stringify({ choices: [{ index: 0, finish_reason: 'length' }] }) + '\n\n'
        const last = await lastEmission([content('Hello'), noDelta, DONE], RULE, oneByte)
        expect(last['0']).toBe('Hello')
        expect(last['__finish_reason']).toBe('length')
    })

    test('a multiGen stream reports the reason beside both generations', async () => {
        const last = await lastEmission([content('a0', 0), content('b1', 1), finish('length', 1), DONE], { ...RULE, multiGen: true }, oneByte)
        expect(last['0']).toBe('a0')
        expect(last['1']).toBe('b1')
        expect(last['__finish_reason']).toBe('length')
    })
})
