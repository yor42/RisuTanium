import { describe, expect, test, vi } from 'vitest'

vi.mock('../../templates/jsonSchema', () => ({ extractJSON: (data: string) => data }))

import { openAIChatStreamTransform } from './chatStreamTransform'
import type { OpenAIChatReadRule } from './chatBodyParse'
import type { StreamResponseChunk } from '../request'
import type { TokenUsage } from '../../../usage/usageTypes'

/**
 * A server error that arrives inside a stream. With `onServerError` the transform delivers the text it holds, reports
 * usage, reports the error and ends; without it the error payload changes no emission.
 */

const RULE: OpenAIChatReadRule = { deepSeekThinkingOutput: false, extractJson: null, jsonSchema: false, multiGen: false }
const encoder = new TextEncoder()

const role = { id: 'chatcmpl-1', object: 'chat.completion.chunk', created: 1731000000, model: 'gpt-4o', choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }] }
const piece = (content: string) => ({ id: 'chatcmpl-1', choices: [{ index: 0, delta: { content }, finish_reason: null }] })
const usageChunk = { id: 'chatcmpl-1', choices: [], usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 } }
const line = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`
const DONE = 'data: [DONE]\n\n'
const serverError = { error: { message: 'boom', type: 'server_error' } }

type Outcome = { last: StreamResponseChunk | undefined, chunks: StreamResponseChunk[], messages: string[], usage: TokenUsage[], cancelled: boolean }

async function run(writes: Uint8Array[], options: { callback?: boolean, open?: boolean } = {}): Promise<Outcome> {
    const out: Outcome = { last: undefined, chunks: [], messages: [], usage: [], cancelled: false }
    const transform = openAIChatStreamTransform(RULE, {
        onUsage: (usage) => out.usage.push(usage),
        ...(options.callback === false ? {} : { onServerError: (message: string) => out.messages.push(message) }),
    })
    const source = new ReadableStream<Uint8Array>({
        start(controller) {
            for (const write of writes) {
                controller.enqueue(write)
            }
            if (!options.open) {
                controller.close()
            }
        },
        cancel() {
            out.cancelled = true
        },
    })
    const piped = source.pipeTo(transform.writable).catch(() => {})
    const reader = transform.readable.getReader()
    const deadline = new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error('the stream did not end')), 1000))
    await Promise.race([deadline, (async () => {
        for (;;) {
            const { done, value } = await reader.read()
            if (done) {
                return
            }
            out.last = value
            out.chunks.push(value)
        }
    })()])
    await Promise.race([deadline, piped])
    return out
}

const whole = (body: string) => [encoder.encode(body)]

describe('a server error payload', () => {
    test.each([
        ['a non-empty string', { error: 'boom' }, 'boom'],
        ['an object with a message', serverError, 'boom'],
        ['an object with a message beside choices', { error: { message: 'boom' }, choices: [{ index: 0, delta: {} }] }, 'boom'],
        ['another object without choices', { error: { code: 500 } }, '{"code":500}'],
    ])('T15 %s ends the stream and is reported', async (_name, payload, message) => {
        const out = await run(whole(line(role) + line(piece('Half')) + line(payload) + line(piece(' more')) + DONE))
        expect(out.messages).toEqual([message])
        expect(out.last?.['0']).toBe('Half')
    })

    test.each([
        ['null', { error: null }],
        ['an empty string', { error: '' }],
        ['an empty object', { error: {} }],
        ['false', { error: false }],
        ['a number', { error: 5 }],
        ['an array', { error: ['x'] }],
        ['an empty message beside choices', { error: { message: '' }, choices: [{ index: 0, delta: {} }] }],
    ])('guard: T15 %s is not an error', async (_name, payload) => {
        const out = await run(whole(line(piece('Half')) + line(payload) + line(piece(' more')) + DONE))
        expect(out.messages).toEqual([])
        expect(out.last?.['0']).toBe('Half more')
    })

    test('T15 text in the error chunk is kept', async () => {
        const out = await run(whole(line(piece('Half')) + line({ error: { message: 'boom' }, choices: [{ index: 0, delta: { content: ' way' } }] }) + DONE))
        expect(out.messages).toEqual(['boom'])
        expect(out.last?.['0']).toBe('Half way')
    })

    test('T15 an error as the last line without a line end is reported', async () => {
        const out = await run(whole(line(piece('Half')) + `data: ${JSON.stringify(serverError)}`))
        expect(out.messages).toEqual(['boom'])
        expect(out.last?.['0']).toBe('Half')
    })

    test('T15 an error split over two data lines is reported', async () => {
        const text = JSON.stringify(serverError)
        const out = await run(whole(line(piece('Half')) + `data: ${text.slice(0, 10)}\ndata: ${text.slice(10)}\n\n`))
        expect(out.messages).toEqual(['boom'])
        expect(out.last?.['0']).toBe('Half')
    })

    test('T15 the source is cancelled and later bytes are ignored', async () => {
        const out = await run([encoder.encode(line(piece('Half')) + line(serverError)), encoder.encode(line(piece(' more')))], { open: true })
        expect(out.messages).toEqual(['boom'])
        expect(out.last?.['0']).toBe('Half')
        expect(out.cancelled).toBe(true)
    })

    test('T15 every way of cutting the bytes ends the same', async () => {
        const body = encoder.encode(line(role) + line(piece('Half')) + `data: ${JSON.stringify(serverError)}\n` + line(piece(' more')) + DONE)
        const cuts: Uint8Array[][] = [Array.from(body, (byte) => new Uint8Array([byte]))]
        for (let at = 1; at < body.length; at++) {
            cuts.push([body.slice(0, at), body.slice(at)])
        }
        for (const cut of cuts) {
            const out = await run(cut)
            expect(out.messages).toEqual(['boom'])
            expect(out.last?.['0']).toBe('Half')
        }
    })

    test('T16 usage seen before the error is reported once while the source stays open', async () => {
        const out = await run(whole(line(piece('Half')) + line(usageChunk) + line(serverError)), { open: true })
        expect(out.usage).toHaveLength(1)
        expect(out.usage[0]).toMatchObject({ input: 7, output: 3 })
    })

    test('T16 usage is reported once when the error is the last line at the end of the source', async () => {
        const out = await run(whole(line(usageChunk) + `data: ${JSON.stringify(serverError)}\r`))
        expect(out.messages).toEqual(['boom'])
        expect(out.usage).toHaveLength(1)
    })

    test('guard: T24 without the callback an error payload changes no emission', async () => {
        const body = line(piece('Half')) + line(serverError) + line(piece(' more')) + DONE
        const out = await run(whole(body), { callback: false })
        const plain = await run(whole(line(piece('Half')) + line(piece(' more')) + DONE), { callback: false })
        expect(out.chunks).toEqual(plain.chunks)
        expect(out.messages).toEqual([])
    })
})
