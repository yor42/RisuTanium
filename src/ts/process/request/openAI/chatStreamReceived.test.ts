/**
 * What the OpenAI-compatible chat stream reader hands the tool loop beside its emissions: the raw text, the thoughts in
 * the fields they came in, and the calls with their extra members. The same bytes give the same data however the network
 * cut them.
 *
 * Drives the reader only, with synthetic bodies in the shape of OpenAI's stream and of the fields that other services add.
 * Nothing here says anything about a live provider reply.
 */
import { describe, expect, test, vi } from 'vitest'

// The reader imports the extraction module, which would load the app's stores; no rule here extracts.
vi.mock('../../templates/jsonSchema', () => ({ extractJSON: (data: string) => data }))

import { openAIChatStreamTransform, type OpenAIChatReceived } from './chatStreamTransform'
import type { OpenAIChatReadRule } from './chatBodyParse'
import type { StreamResponseChunk } from '../request'

const RULE: OpenAIChatReadRule = { deepSeekThinkingOutput: false, extractJson: null, jsonSchema: false, multiGen: false }

const line = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`
const delta = (value: Record<string, unknown>) => line({ id: 'chatcmpl-1', choices: [{ index: 0, delta: value, finish_reason: null }] })
const DONE = 'data: [DONE]\n\n'
const detail = (value: Record<string, unknown>) => delta({ reasoning_details: [{ ...value, index: 0 }] })
const call = (piece: Record<string, unknown>) => delta({ tool_calls: [piece] })

const DETAILS_BODY = delta({ reasoning: 'Thin' }) + delta({ reasoning: 'king' })
    + detail({ type: 'reasoning.text', text: 'The ' }) + detail({ type: 'reasoning.text', text: 'The end.' })
    + detail({ type: 'reasoning.text', signature: 'sig-1' }) + detail({ type: 'reasoning.text', text: 'Again' })
    + detail({ type: 'reasoning.encrypted', data: 'AAA' })
    + delta({ content: 'Answer.' }) + DONE

const NO_INDEX_BODY = call({ id: 'a', type: 'function', function: { name: 'lookup', arguments: '{"q":1}' } })
    + call({ id: 'b', type: 'function', function: { name: 'lookup', arguments: '{"q":2}' } }) + DONE

/** One indexed call whose arguments come in two pieces, with a member of its own. */
const SPLIT_ARGS_BODY = call({ index: 0, id: 'a', type: 'function', extra_content: { n: 1 }, function: { name: 'lookup', arguments: '{"q":', thought: 't' } })
    + call({ index: 0, function: { arguments: '1}' } }) + DONE

async function read(chunks: Uint8Array[], rule: OpenAIChatReadRule = RULE): Promise<OpenAIChatReceived> {
    const received: OpenAIChatReceived = {}
    const stream = openAIChatStreamTransform(rule, { received })
    const writer = stream.writable.getWriter()
    const reader = stream.readable.getReader()
    const drained = (async () => {
        while (!(await reader.read()).done) {}
    })()
    for (const chunk of chunks) {
        await writer.write(chunk)
    }
    await writer.close()
    await drained
    return received
}

const bytes = (body: string) => new TextEncoder().encode(body)
const whole = (body: string) => read([bytes(body)])

describe('the received data does not depend on where the network cut the body', () => {
    test.each([
        ['reasoning_details', DETAILS_BODY],
        ['calls without index', NO_INDEX_BODY],
        ['a call with split arguments', SPLIT_ARGS_BODY],
    ])('every two-part cut of %s gives the same data, with and without a final line end', async (_name, body) => {
        for (const text of [body, body.replace(/\n+$/, '')]) {
            const data = bytes(text)
            const expected = await read([data])
            for (let at = 1; at < data.length; at++) {
                expect(await read([data.slice(0, at), data.slice(at)]), `cut at ${at}`).toEqual(expected)
            }
        }
    }, 60_000)

    test('a call whose arguments came in pieces holds them once, with its extra members', async () => {
        const { round } = await whole(SPLIT_ARGS_BODY)
        expect(Object.values(round!.calls)).toEqual([{ id: 'a', name: 'lookup', args: '{"q":1}', extras: { extra_content: { n: 1 } }, functionExtras: { thought: 't' } }])
    })
})

describe('calls without index', () => {
    const callsOf = async (body: string) => Object.values((await whole(body)).round!.calls).map(({ id, name, args }) => ({ id, name, args }))
    const piece = (id: string | null | undefined, name: string | undefined, args: string) =>
        call({ ...(id === undefined ? {} : { id }), type: 'function', function: { ...(name === undefined ? {} : { name }), arguments: args } })

    test('two whole calls with ids are two calls', async () => {
        expect(await callsOf(NO_INDEX_BODY)).toEqual([{ id: 'a', name: 'lookup', args: '{"q":1}' }, { id: 'b', name: 'lookup', args: '{"q":2}' }])
    })

    test.each([['no id', undefined], ['a null id', null], ['an empty id', '']] as Array<[string, string | null | undefined]>)('two whole calls with %s are two calls', async (_name, id) => {
        const calls = await callsOf(piece(id, 'lookup', '{"q":1}') + piece(id, 'lookup', '{"q":2}') + DONE)
        expect(calls.map((c) => c.args)).toEqual(['{"q":1}', '{"q":2}'])
    })

    test('a whole call sent twice with its id is one call with its arguments once', async () => {
        expect(await callsOf(piece('a', 'lookup', '{"q":1}') + piece('a', 'lookup', '{"q":1}') + DONE)).toEqual([{ id: 'a', name: 'lookup', args: '{"q":1}' }])
    })

    test.each([
        ['the same id and name', piece('a', 'lookup', '1}')],
        ['no id and no name', piece(undefined, undefined, '1}')],
    ])('a later piece with %s joins the call', async (_name, later) => {
        expect(await callsOf(piece('a', 'lookup', '{"q":') + later + DONE)).toEqual([{ id: 'a', name: 'lookup', args: '{"q":1}' }])
    })

    test('two calls of one tool with ids and no arguments are two calls', async () => {
        expect(await callsOf(piece('a', 'lookup', '') + piece('b', 'lookup', '') + DONE)).toEqual([{ id: 'a', name: 'lookup', args: '' }, { id: 'b', name: 'lookup', args: '' }])
    })

    test('a different name starts a new call while the last arguments are unfinished', async () => {
        const calls = await callsOf(piece(undefined, 'first', '{"a":') + piece(undefined, 'second', '{}') + DONE)
        expect(calls.map((c) => c.name)).toEqual(['first', 'second'])
    })

    test('a piece without a name and no call before it is kept without a name', async () => {
        expect(await callsOf(piece(undefined, undefined, '{}') + DONE)).toEqual([{ id: null, name: null, args: '{}' }])
    })
})
