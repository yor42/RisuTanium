import { describe, expect, test, vi } from 'vitest'

vi.mock('../templates/jsonSchema', () => ({ extractJSON: (data: string) => data }))

import { LLMFormat } from '../../model/types'
import {
    geminiStreamTransform,
    newGeminiReceived,
    partsOf,
    type GeminiSignatureRecord,
    type GeminiSignatureRule,
    type GeminiStreamIo,
} from './geminiStreamTransform'
import type { StreamResponseChunk } from './request'
import type { TokenUsage } from '../../usage/usageTypes'
import { frozenGeminiStreamTransform } from './tests/frozenStreamReadersPre2661'

/**
 * Gemini line join and line ends: a data line applies as soon as it parses alone or joined to the one line held before it;
 * a held line that still fails to parse when the next data line joins, a blank line while a line is held, and a `[DONE]`
 * end the stream. Regression reproducers: T6, T7, T7b, T13, T14, T15, T20, T26, N1 (the base halts at its first line).
 * Guards: T8, T9, T10, T21b, T27, and the no-emission-while-held rule.
 */

const SIG: GeminiSignatureRule = { saveSignatures: false, signatureSource: 'gemini-x', signatureFormat: LLMFormat.GoogleCloud }
const SIGNING: GeminiSignatureRule = { ...SIG, saveSignatures: true }
const encoder = new TextEncoder()

/** Calls the transformer by hand, and like a real stream calls it no more once the transform has terminated it. */
function driver(rule: GeminiSignatureRule, factory: typeof geminiStreamTransform = geminiStreamTransform, extra: GeminiStreamIo = {}) {
    const Real = globalThis.TransformStream
    let captured: Transformer<Uint8Array, StreamResponseChunk> | undefined
    globalThis.TransformStream = class extends Real<Uint8Array, StreamResponseChunk> {
        constructor(transformer?: Transformer<Uint8Array, StreamResponseChunk>) {
            super(transformer)
            captured = transformer
        }
    } as typeof TransformStream
    const usage: TokenUsage[] = []
    const saved: GeminiSignatureRecord[] = []
    try {
        factory(rule, { onUsage: (u) => usage.push(u), onSignature: (r) => saved.push(r), ...extra })
    } finally {
        globalThis.TransformStream = Real
    }
    const emissions: StreamResponseChunk[] = []
    let terminated = false
    const controller: TransformStreamDefaultController<StreamResponseChunk> = {
        enqueue: (chunk) => { if (chunk) emissions.push(chunk) },
        error: () => {},
        terminate: () => { terminated = true },
        desiredSize: null,
    }
    return {
        emissions, usage, saved,
        write: (bytes: Uint8Array) => { if (!terminated) captured!.transform!(bytes, controller) },
        flush: () => { if (!terminated) captured!.flush!(controller) },
    }
}

type Partition = 'one' | 'line' | 'byte'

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

function run(body: string, kind: Partition, rule = SIG) {
    const d = driver(rule)
    for (const w of partition(body, kind)) d.write(w)
    d.flush()
    const last = d.emissions[d.emissions.length - 1]
    return { text: last?.['0'] ?? '', last, usage: d.usage, saved: d.saved, emissions: d.emissions }
}

const KINDS: Partition[] = ['one', 'line', 'byte']
/** A read that halts enqueues nothing, so a halt is seen as the last text only when the reads before it were separate. */
const FINE: Partition[] = ['line', 'byte']
const ev = (t: string) => JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] })
const usageEv = JSON.stringify({ usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 4, totalTokenCount: 7 } })
const eol = (s: string, sep: string) => s.replace(/\n/g, sep)
const SEPS = ['\n', '\r\n']
/** One event JSON broken over two data lines at a token boundary. */
const split2 = (json: string) => {
    const at = json.indexOf('"parts":[') + '"parts":['.length
    return [json.slice(0, at), json.slice(at)]
}

describe('gemini data-line join', () => {
    test('T7 a JSON split over two data lines joins, at every partition and line end', () => {
        for (const sep of SEPS) {
            const [a, b] = split2(ev('B'))
            const body = eol(`data: ${ev('A')}\n\ndata: ${a}\ndata: ${b}\n\ndata: ${ev('C')}\n\n`, sep)
            for (const kind of KINDS) expect(run(body, kind).text, `${JSON.stringify(sep)} ${kind}`).toBe('ABC')
        }
    })

    test('T7b a prefix ending in the unterminated second line shows the joined text', () => {
        const [a, b] = split2(ev('B'))
        const body = `data: ${ev('A')}\n\ndata: ${a}\ndata: ${b}`
        for (const kind of KINDS) expect(run(body, kind).text).toBe('AB')
    })

    test('A9 a read that leaves a line held enqueues nothing', () => {
        const [a, b] = split2(ev('B'))
        const d = driver(SIG)
        d.write(encoder.encode(`data: ${ev('A')}\n`))
        const before = d.emissions.length
        d.write(encoder.encode(`data: ${a}\n`))
        expect(d.emissions.length).toBe(before)
        d.write(encoder.encode(`data: ${b}\n`))
        expect(d.emissions.length).toBe(before + 1)
        expect(d.emissions[before]['0']).toBe('AB')
    })

    test('T6 a multi-line usage event that ends the stream without a blank line reports usage once', () => {
        const [a, b] = split2(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'U' }] } }], usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 4, totalTokenCount: 7 } }))
        for (const sep of SEPS) {
            const body = eol(`data: ${ev('Hi')}\n\ndata: ${a}\ndata: ${b}\n`, sep)
            for (const kind of KINDS) expect(run(body, kind).usage.length, `${JSON.stringify(sep)} ${kind}`).toBe(1)
        }
    })

    test('T8 a held line that still fails when the next line joins halts', () => {
        const body = `data: ${ev('A')}\n\ndata: {not json}\ndata: ${ev('B')}\n\ndata: ${ev('C')}\n\n`
        for (const kind of FINE) expect(run(body, kind).text).toBe('A')
    })

    test('T9 an event of three data lines halts at its second line', () => {
        const body = `data: ${ev('A')}\n\ndata: {"candidates":[\ndata: {"content":{"parts":[{"text":"B"}]}}\ndata: ]}\n\n`
        for (const kind of FINE) expect(run(body, kind).text).toBe('A')
    })

    test('T10 a blank line while a line is held halts, and later events are not read', () => {
        const body = `data: ${ev('A')}\n\ndata: {not json}\n\ndata: ${ev('B')}\n\n`
        for (const kind of FINE) expect(run(body, kind).text).toBe('A')
    })

    test('N1 a held whitespace-only payload joins with the next valid line', () => {
        const body = `data: ${ev('A')}\n\ndata: \ndata: ${ev('B')}\n\n`
        for (const kind of KINDS) expect(run(body, kind).text).toBe('AB')
    })

    test('T28 the join separator is a newline', () => {
        const body = `data: {"candidates":[{"content":{"parts":[{"text":"X"}]}}],"n":1\ndata: 2}\n\ndata: ${ev('Y')}\n\n`
        for (const kind of KINDS) expect(run(body, kind).text).toBe('')
    })
})

describe('gemini bare CR', () => {
    test('T13 a body whose only line end is CR reads, with usage', () => {
        const body = `data: ${ev('A')}\r\rdata: ${ev('B')}\r\rdata: ${usageEv}\r\r`
        for (const kind of KINDS) {
            const got = run(body, kind)
            expect(got.text, kind).toBe('AB')
            expect(got.usage.length, kind).toBe(1)
        }
    })

    test('T14 a CRLF multi-line event cut between its CR and LF joins', () => {
        const [a, b] = split2(ev('B'))
        const body = `data: ${ev('A')}\r\n\r\ndata: ${a}\r\ndata: ${b}\r\n\r\n`
        const cut = body.indexOf(`${a}\r`) + a.length + 1
        const d = driver(SIG)
        d.write(encoder.encode(body.slice(0, cut)))
        d.write(encoder.encode(body.slice(cut)))
        d.flush()
        expect(d.emissions[d.emissions.length - 1]['0']).toBe('AB')
    })

    test('T15 a CRLF is one line end: it never reads as a blank line while a line is held', () => {
        const [a, b] = split2(ev('B'))
        const body = `data: ${a}\r\ndata: ${b}\r\n`
        expect(run(body, 'one').text).toBe('B')
    })

    test('T20 a trailing bare CR keeps the last usage line', () => {
        const body = `data: ${ev('Hi')}\r\rdata: ${usageEv}\r`
        for (const kind of KINDS) expect(run(body, kind).usage.length, kind).toBe(1)
    })

    test('T21b flush commits nothing after a [DONE] or a halt', () => {
        for (const body of [`data: [DONE]\rdata: ${usageEv}\r`, `data: {bad}\r\rdata: ${usageEv}\r`]) {
            for (const kind of KINDS) expect(run(body, kind).usage.length, `${body} ${kind}`).toBe(0)
        }
    })

    test('T26 a prefix cut between the CR and LF of a usage line reports that usage', () => {
        const body = `data: ${ev('Hi')}\r\n\r\ndata: ${usageEv}\r`
        expect(run(body, 'one').usage.length).toBe(1)
    })
})

describe('gemini flush signature', () => {
    test('T27 the flush commit saves no second signature for a token already in the text', () => {
        const signed = JSON.stringify({ candidates: [{ content: { parts: [{ text: 'S', thoughtSignature: 'sig' }] } }] })
        const body = `data: ${ev('Hi')}\n\ndata: ${signed}\r`
        const saves = (kind: Partition) => run(body, kind, SIGNING).saved.length
        // The tail copy of the last read saves it once; flush adds none. Every byte reads the tail more than once.
        expect(saves('one')).toBe(1)
        const one = run(body, 'one', SIGNING)
        const id = one.saved[0].id
        expect(one.last['0']).toContain(`{{inlayeddata::${id}}}`)
        const bytes = run(body, 'byte', SIGNING)
        expect(bytes.saved.some((r) => bytes.last['0'].includes(`{{inlayeddata::${r.id}}}`))).toBe(true)
        // Where the frozen transform sees the same writes, the save count matches it.
        for (const kind of ['one', 'line'] as Partition[]) {
            const d = driver(SIGNING, frozenGeminiStreamTransform)
            for (const w of partition(body, kind)) d.write(w)
            d.flush()
            expect(saves(kind), kind).toBe(d.saved.length)
        }
    })
})

/** Feeds `writes` to a reader that listens for server errors and returns what it reported and showed. */
function failing(writes: Uint8Array[]) {
    const errors: string[] = []
    const d = driver(SIG, geminiStreamTransform, { onServerError: (message) => errors.push(message) })
    for (const w of writes) d.write(w)
    d.flush()
    return { errors, text: d.emissions[d.emissions.length - 1]?.['0'] ?? '', usage: d.usage }
}

/** Every split of `body` in two, then every byte alone. */
function everyCut(body: string): Uint8Array[][] {
    const bytes = encoder.encode(body)
    const cuts = Array.from({ length: bytes.length - 1 }, (_, i) => [bytes.subarray(0, i + 1), bytes.subarray(i + 1)])
    return [...cuts, partition(body, 'byte'), [bytes]]
}

const counted = JSON.stringify({ candidates: [{ content: { parts: [{ text: 'A' }] } }], usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 4, totalTokenCount: 7 } })
const SERVER_ERROR = { error: { code: 503, message: 'The model is overloaded.', status: 'UNAVAILABLE' } }

describe('gemini server error', () => {
    test('T1 an error on a data line is reported once, keeps the text before it and reads nothing after it', () => {
        for (const sep of ['\n', '\r\n', '\r']) {
            const body = eol(`data: ${counted}\n\ndata: ${JSON.stringify(SERVER_ERROR)}\n\ndata: ${ev('later')}\n\n`, sep)
            for (const kind of KINDS) {
                const got = failing(partition(body, kind))
                const at = `${JSON.stringify(sep)} ${kind}`
                expect(got.errors, at).toEqual(['The model is overloaded.'])
                expect(got.text, at).toBe('A')
                expect(got.usage.length, at).toBe(1)
            }
        }
    })

    test('T2 a bare error, on one line or pretty-printed, is found at every cut, with and without a final newline', () => {
        const forms = [JSON.stringify(SERVER_ERROR), JSON.stringify(SERVER_ERROR, null, 2)]
        for (const form of forms) {
            for (const [before, text] of [[`data: ${counted}\n\n`, 'A'], ['', '']]) {
                for (const end of ['', '\n']) {
                    for (const sep of SEPS) {
                        const body = eol(before + form + end, sep)
                        everyCut(body).forEach((writes, cut) => {
                            const got = failing(writes)
                            const at = `${JSON.stringify(body)} cut ${cut}`
                            expect(got.errors, at).toEqual(['The model is overloaded.'])
                            expect(got.text, at).toBe(text)
                        })
                    }
                }
            }
        }
    })

    test('T3 guard: an error without content, bare JSON that is no error and an unclosed brace report nothing', () => {
        const contentless: unknown[] = [null, '', '   ', {}, [], { message: '' }, { code: 0, message: '', status: 'OK' }, { details: 'x' }, 0, false]
        for (const error of contentless) {
            const body = `data: ${JSON.stringify({ error, candidates: [{ content: { parts: [{ text: 'A' }] } }] })}\n\ndata: ${ev('B')}\n\n`
            for (const kind of KINDS) {
                const got = failing(partition(body, kind))
                expect(got.errors, `${JSON.stringify(error)} ${kind}`).toEqual([])
                expect(got.text, `${JSON.stringify(error)} ${kind}`).toBe('AB')
            }
        }
        const plain = { note: 'ok', nested: { error: { message: 'not at the top' } } }
        for (const bare of [JSON.stringify(plain), JSON.stringify(plain, null, 2), '{']) {
            const body = `data: ${ev('A')}\n\n${bare}\ndata: ${ev('B')}\n\n`
            for (const kind of KINDS) {
                const got = failing(partition(body, kind))
                expect(got.errors, `${bare} ${kind}`).toEqual([])
                expect(got.text, `${bare} ${kind}`).toBe('AB')
            }
        }
    })

    test('T2 a data line drops an unclosed brace, so a bare error after it is still found', () => {
        const body = `{\ndata: ${ev('A')}\n\n${JSON.stringify(SERVER_ERROR)}\n`
        for (const kind of KINDS) {
            const got = failing(partition(body, kind))
            expect(got.errors, kind).toEqual(['The model is overloaded.'])
            expect(got.text, kind).toBe('A')
        }
    })

    test.each([
        ['a string', 'quota exceeded', 'quota exceeded'],
        ['a message only', { message: 'broke off' }, 'broke off'],
        ['a status only', { status: 'INTERNAL' }, '{"status":"INTERNAL"}'],
        ['a code only', { code: 500 }, '{"code":500}'],
    ])('T4 an error that is %s is reported', (_name, error, message) => {
        const body = `data: ${ev('A')}\n\ndata: ${JSON.stringify({ error })}\n\ndata: ${ev('later')}\n\n`
        for (const kind of KINDS) {
            const got = failing(partition(body, kind))
            expect(got.errors, kind).toEqual([message])
            expect(got.text, kind).toBe('A')
        }
    })

    test('T4 an error beside candidates is reported and the text of its own event is kept', () => {
        const beside = JSON.stringify({ candidates: [{ content: { parts: [{ text: 'B' }] } }], error: { message: 'cut' } })
        const body = `data: ${ev('A')}\n\ndata: ${beside}\n\ndata: ${ev('later')}\n\n`
        for (const kind of KINDS) {
            const got = failing(partition(body, kind))
            expect(got.errors, kind).toEqual(['cut'])
            expect(got.text, kind).toBe('AB')
        }
    })
})

describe('gemini received parts and ending', () => {
    const event = (parts: unknown[], extra: Record<string, unknown> = {}, candidate: Record<string, unknown> = {}) =>
        'data: ' + JSON.stringify({ candidates: [{ content: { parts }, ...candidate }], ...extra })
    const call = { functionCall: { name: 'lookup', args: { q: 1 }, id: 'c1' }, thoughtSignature: 'F' }

    /** The received state after `writes`, with and without a flush. */
    function receive(writes: string[]) {
        const received = newGeminiReceived()
        const d = driver(SIG, geminiStreamTransform, { received })
        for (const w of writes) d.write(encoder.encode(w))
        return { received, emissions: d.emissions, flush: d.flush }
    }

    test('the parts are the received objects in order, with every member, and match the last emission', () => {
        const parts = [{ text: 'T', thought: true }, { text: 'A' }, call, { text: '', thoughtSignature: 'E' }]
        for (const kind of KINDS) {
            const received = newGeminiReceived()
            const d = driver(SIG, geminiStreamTransform, { received })
            for (const w of partition(parts.map((p) => event([p]) + '\n\n').join(''), kind)) d.write(w)
            d.flush()
            expect(partsOf(received), kind).toEqual(parts)
        }
    })

    test('a last line without its end is in the parts once, also after flush commits it', () => {
        for (const last of [event([{ text: 'B' }, call]), event([{ text: 'B' }, call]) + '\r']) {
            const { received, emissions, flush } = receive([event([{ text: 'A' }]) + '\n\n', last])
            expect(partsOf(received)).toEqual([{ text: 'A' }, { text: 'B' }, call])
            flush()
            expect(partsOf(received)).toEqual([{ text: 'A' }, { text: 'B' }, call])
            expect(emissions[emissions.length - 1]['0']).toBe('AB')
        }
    })

    test('parts committed by a read that emits nothing are not counted', () => {
        const { received, emissions } = receive([
            event([{ text: 'A' }]) + '\n\n',
            event([call]) + '\ndata: {not json}\n\n',
        ])
        expect(emissions).toHaveLength(1)
        expect(partsOf(received)).toEqual([{ text: 'A' }])
    })

    test('the ending keeps the last value of each member, noted from a last line without its end too', () => {
        const feedback = { blockReason: 'PROHIBITED_CONTENT' }
        const { received } = receive([
            'data: ' + JSON.stringify({ promptFeedback: feedback }) + '\n\n',
            event([], {}, { finishReason: 'MALFORMED_FUNCTION_CALL', finishMessage: 'bad call' }) + '\n\n',
            'data: ' + usageEv + '\n\n',
            event([], {}, { finishReason: '' }) + '\n\n',
        ])
        expect(received.ending).toEqual({ promptFeedback: feedback, finishReason: 'MALFORMED_FUNCTION_CALL', finishMessage: 'bad call' })

        const tail = receive([event([{ text: 'A' }], { promptFeedback: feedback }, { finishReason: 'STOP' })])
        expect(tail.received.ending).toEqual({ promptFeedback: feedback, finishReason: 'STOP' })
    })

    test('the emissions are the same with and without received', () => {
        const body = [event([{ text: 'A' }, call]), event([{ text: 'B' }], {}, { finishReason: 'STOP' })].join('\n\n') + '\n\n'
        const received = receive([body])
        const plain = driver(SIG)
        plain.write(encoder.encode(body))
        expect(received.emissions).toEqual(plain.emissions)
    })

    test('after a server error the parts are those behind the last text', () => {
        for (const error of ['data: ' + JSON.stringify(SERVER_ERROR), JSON.stringify(SERVER_ERROR)]) {
            const received = newGeminiReceived()
            const d = driver(SIG, geminiStreamTransform, { received, onServerError: () => {} })
            d.write(encoder.encode(event([{ text: 'A' }]) + '\n\n'))
            d.write(encoder.encode(event([{ text: 'B' }]) + '\n' + error))
            expect(partsOf(received), error).toEqual([{ text: 'A' }, { text: 'B' }])
        }
    })
})
