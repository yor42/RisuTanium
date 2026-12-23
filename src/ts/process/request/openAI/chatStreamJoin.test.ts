import { describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ extractCalls: 0 }))
vi.mock('../../templates/jsonSchema', () => ({
    extractJSON: (data: string) => { h.extractCalls++; return data },
}))

import { openAIChatStreamTransform } from './chatStreamTransform'
import type { OpenAIChatReadRule } from './chatBodyParse'
import type { StreamResponseChunk } from '../request'
import type { TokenUsage } from '../../../usage/usageTypes'
import { frozenOpenAIChatStreamTransform } from '../tests/frozenStreamReadersPre2661'

/**
 * Chat line join and line ends. The transform is driven through its own transformer, so a read, the flush and the
 * controller are visible. Regression reproducers: T1, T1b, T5, T12, T14, T15, T19, T21c (CR row). The
 * guards: T2, T3, T3b, T4, T21a, T21c (LF row), T28, T32.
 */

const RULE: OpenAIChatReadRule = { deepSeekThinkingOutput: false, extractJson: null, jsonSchema: false, multiGen: false }
const DEEPSEEK: OpenAIChatReadRule = { ...RULE, deepSeekThinkingOutput: true }
const encoder = new TextEncoder()

interface Driver {
    emissions: StreamResponseChunk[]
    usage: TokenUsage[]
    write: (bytes: Uint8Array) => void
    flush: (controller?: TransformStreamDefaultController<StreamResponseChunk>) => void
}

/** Takes the transformer the factory hands to `TransformStream`, to call it without stream plumbing. */
function driver(rule: OpenAIChatReadRule, factory: typeof openAIChatStreamTransform = openAIChatStreamTransform): Driver {
    const Real = globalThis.TransformStream
    let captured: Transformer<Uint8Array, StreamResponseChunk> | undefined
    globalThis.TransformStream = class extends Real<Uint8Array, StreamResponseChunk> {
        constructor(transformer?: Transformer<Uint8Array, StreamResponseChunk>) {
            super(transformer)
            captured = transformer
        }
    } as typeof TransformStream
    const usage: TokenUsage[] = []
    try {
        factory(rule, { onUsage: (u) => usage.push(u) })
    } finally {
        globalThis.TransformStream = Real
    }
    const emissions: StreamResponseChunk[] = []
    const controller: TransformStreamDefaultController<StreamResponseChunk> = {
        enqueue: (chunk) => { if (chunk) emissions.push(chunk) },
        error: () => {},
        terminate: () => {},
        desiredSize: null,
    }
    return {
        emissions,
        usage,
        write: (bytes) => { captured!.transform!(bytes, controller) },
        flush: (own) => { captured!.flush!(own ?? controller) },
    }
}

type Partition = 'one' | 'line' | 'byte'

/** The writes of a body: whole, one per line end (CRLF in one), or one per byte. */
function partition(body: string, kind: Partition): Uint8Array[] {
    const bytes = encoder.encode(body)
    if (kind === 'one') return [bytes]
    if (kind === 'byte') return Array.from(bytes, (_, i) => bytes.subarray(i, i + 1))
    const writes: Uint8Array[] = []
    let from = 0
    for (let at = 0; at < bytes.length; at++) {
        if (bytes[at] === 0x0A || (bytes[at] === 0x0D && bytes[at + 1] !== 0x0A)) {
            writes.push(bytes.subarray(from, at + 1))
            from = at + 1
        }
    }
    if (from < bytes.length) writes.push(bytes.subarray(from))
    return writes
}

function run(body: string, kind: Partition, rule = RULE) {
    const d = driver(rule)
    for (const w of partition(body, kind)) d.write(w)
    d.flush()
    return { text: d.emissions[d.emissions.length - 1]?.['0'] ?? '', usage: d.usage, emissions: d.emissions }
}

const KINDS: Partition[] = ['one', 'line', 'byte']
const text = (t: string) => JSON.stringify({ choices: [{ index: 0, delta: { content: t }, finish_reason: null }] })
const usageJson = JSON.stringify({ choices: [], usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 } })
const eol = (s: string, sep: string) => s.replace(/\n/g, sep)
const SEPS = ['\n', '\r\n']

describe('chat data-line join', () => {
    test('T1 a JSON split over two data lines joins, at every partition and line end', () => {
        for (const sep of SEPS) for (const space of [' ', '']) {
            const body = eol(`data:${space}{"choices":[{"index":0,\ndata:${space}"delta":{"content":"X"}}]}\n\ndata:${space}${text('Y')}\n\n`, sep)
            for (const kind of KINDS) expect(run(body, kind).text, `${JSON.stringify(sep)} ${kind}`).toBe('XY')
        }
    })

    test('T1b a prefix ending in the unterminated second line shows the joined text', () => {
        const body = 'data: {"choices":[{"index":0,\ndata: "delta":{"content":"X"}}]}'
        for (const kind of KINDS) expect(run(body, kind).text).toBe('X')
    })

    test('T2 a blank line drops the held lines', () => {
        const body = 'data: {"choices":[{"index":0,"delta":{"content":"X"}}\n\ndata: ]}\n\n' + `data: ${text('Y')}\n\n`
        for (const kind of KINDS) expect(run(body, kind).text).toBe('Y')
    })

    test('T3 a garbage line does not block the valid lines after it', () => {
        const body = `data: {not json}\ndata: ${text('A')}\ndata: ${text('B')}\ndata: [DONE]\n`
        for (const kind of KINDS) expect(run(body, kind).text).toBe('AB')
    })

    test('T3b a line that parses alone drops the held lines', () => {
        const body = `data: {"choices":[{"index":0,"delta":{"content":"X"}}\ndata: ${text('A')}\ndata: ]}\n`
        for (const kind of KINDS) expect(run(body, kind).text).toBe('A')
    })

    test('T4 [DONE] on its own line ends the stream whatever is held', () => {
        const body = `data: ${text('A')}\n\ndata: {not json}\ndata: [DONE]\ndata: ${text('B')}\n\n`
        for (const kind of KINDS) expect(run(body, kind).text).toBe('A')
    })

    test('T28 the join separator is a newline', () => {
        const body = `data: {"choices":[{"index":0,"delta":{"content":"X"}}],"n":1\ndata: 2}\n\ndata: ${text('Y')}\n\n`
        for (const kind of KINDS) expect(run(body, kind).text).toBe('Y')
    })

    test('T5 a multi-line usage event at the end reports usage once, without a blank line', () => {
        const [a, b] = ['{"choices":[],', '"usage":{"prompt_tokens":3,"completion_tokens":4,"total_tokens":7}}']
        for (const sep of SEPS) {
            const body = eol(`data: ${text('Hi')}\n\ndata: ${a}\ndata: ${b}\n`, sep)
            for (const kind of KINDS) {
                const got = run(body, kind)
                expect(got.text).toBe('Hi')
                expect(got.usage.length, `${JSON.stringify(sep)} ${kind}`).toBe(1)
            }
        }
    })
})

describe('chat bare CR', () => {
    const CHAT = [text('A'), text('B'), usageJson]

    test('T12 a body whose only line end is CR reads like the LF body, at every partition', () => {
        const body = CHAT.map((p) => `data: ${p}\r\r`).join('') + 'data: [DONE]\r\r'
        for (const kind of KINDS) {
            const got = run(body, kind)
            expect(got.text, kind).toBe('AB')
            expect(got.usage.length, kind).toBe(1)
        }
    })

    test('T14 a CRLF multi-line event cut between its CR and LF joins', () => {
        const body = `data: {"choices":[{"index":0,\r\ndata: "delta":{"content":"X"}}]}\r\n\r\ndata: ${text('Y')}\r\n\r\n`
        for (const kind of KINDS) expect(run(body, kind).text).toBe('XY')
        const cut = body.indexOf('\r\n') + 1
        const d = driver(RULE)
        d.write(encoder.encode(body.slice(0, cut)))
        d.write(encoder.encode(body.slice(cut)))
        d.flush()
        expect(d.emissions[d.emissions.length - 1]['0']).toBe('XY')
    })

    test('T15 a CRLF is one line end: it never reads as a blank line inside an event', () => {
        const body = `data: {"choices":[{"index":0,\r\ndata: "delta":{"content":"X"}}]}\r\n`
        expect(run(body, 'one').text).toBe('X')
    })

    test('T19 a trailing bare CR keeps the last usage line', () => {
        const body = `data: ${text('Hi')}\r\rdata: ${usageJson}\r`
        for (const kind of KINDS) {
            const got = run(body, kind)
            expect(got.text).toBe('Hi')
            expect(got.usage.length, kind).toBe(1)
        }
    })
})

describe('chat flush', () => {
    test('T21a no flush commit after a completed [DONE]', () => {
        const body = `data: [DONE]\rdata: ${usageJson}\r`
        const got = run(body, 'one')
        expect(got.emissions.length).toBe(1)
        expect(got.usage.length).toBe(0)
    })

    test('T21c after a [DONE] whose emission threw, the CR and LF forms report the same usage', () => {
        for (const sep of ['\n', '\r']) {
            const body = `data: [DONE]${sep}data: ${usageJson}${sep}`
            for (const kind of ['one'] as Partition[]) {
                const got = run(body, kind, DEEPSEEK)
                expect(got.usage.length, JSON.stringify(sep)).toBe(1)
            }
        }
    })

    test('T32 flush on a CR-terminated [DONE] emits nothing and extracts nothing, as the frozen transform does', () => {
        const rule: OpenAIChatReadRule = { ...RULE, extractJson: '$.a', jsonSchema: true }
        const body = `data: ${text('A')}\n\ndata: [DONE]\r`
        // Counted over the write and the flush: flush emissions and extractJSON calls must match the frozen transform at
        // one write and at one write per line end.
        const observe = (factory: typeof openAIChatStreamTransform, kind: Partition) => {
            const d = driver(rule, factory)
            const extractedBefore = h.extractCalls
            for (const w of partition(body, kind)) d.write(w)
            const writeEmissions = d.emissions.length
            const writeExtracted = h.extractCalls - extractedBefore
            const recorded: StreamResponseChunk[] = []
            d.flush({
                enqueue: (chunk) => { if (chunk) recorded.push(chunk) },
                error: () => {},
                terminate: () => {},
                desiredSize: null,
            })
            return { flushEmissions: recorded.length, writeEmissions, writeExtracted, flushExtracted: h.extractCalls - extractedBefore - writeExtracted }
        }
        for (const kind of ['one', 'line'] as Partition[]) {
            const got = observe(openAIChatStreamTransform, kind)
            expect(got.flushEmissions, kind).toBe(0)
            expect(got.flushExtracted, kind).toBe(0)
            const frozen = observe(frozenOpenAIChatStreamTransform, kind)
            expect(got.flushEmissions, kind).toBe(frozen.flushEmissions)
            expect(got.flushExtracted, kind).toBe(frozen.flushExtracted)
            expect(got.writeEmissions, kind).toBe(frozen.writeEmissions)
        }
    })
})
