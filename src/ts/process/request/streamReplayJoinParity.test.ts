import { describe, expect, test, vi } from 'vitest'

vi.mock('../templates/jsonSchema', () => ({ extractJSON: (data: string) => data }))

import { LLMFormat } from '../../model/types'
import type { TokenUsage } from '../../usage/usageTypes'
import type { OpenAIChatReadRule } from './openAI/chatBodyParse'
import { openAIChatStreamTransform } from './openAI/chatStreamTransform'
import { responsesStreamTransform } from './openAI/responsesStreamTransform'
import { geminiStreamTransform, type GeminiSignatureRecord, type GeminiSignatureRule } from './geminiStreamTransform'
import type { StreamResponseChunk } from './request'
import {
    frozenGeminiLfWrites,
    frozenGeminiStreamTransform,
    frozenOpenAIChatStreamTransform,
    frozenResponsesStreamTransform,
} from './tests/frozenStreamReadersPre2661'

/**
 * Differential parity of the stream readers against the frozen copies of 1a581ccc3 (`frozenStreamReadersPre2661.ts`). The
 * records are provider-format bodies and byte prefixes of them at any offset, as the journal writer leaves them. Parity
 * holds for the classes the change promises: P1 (no bare CR, at most one data line per event), P2 (no bare CR, every
 * terminated data line parses alone or is `[DONE]`) and, for Responses, every record without a bare CR. Records outside
 * the classes are counted, not compared. All rows are compatibility guards: the oracle is the pre-change code.
 */

type Kind = 'chat' | 'gemini' | 'responses'
const encoder = new TextEncoder()

function rngOf(seed: number) {
    let a = seed >>> 0
    return () => {
        a = (a + 0x6D2B79F5) | 0
        let t = Math.imul(a ^ (a >>> 15), 1 | a)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}
type Rng = () => number
const pick = <T,>(r: Rng, items: readonly T[]): T => items[Math.floor(r() * items.length)]
const int = (r: Rng, n: number) => Math.floor(r() * n)

const TEXTS = ['Hello', ' wor', 'ld', '안녕', '😀', 'x']
const PROXY = [': keep-alive', 'event: ping', 'id: 7', 'retry: 1000']

interface Generated {
    body: string
    chatRule: OpenAIChatReadRule
    sig: GeminiSignatureRule
}

/** Joins events (arrays of lines) with `sep`; `delimited` puts no blank line between lines. */
function assemble(events: string[][], sepOf: () => string, delimited: boolean): string {
    let out = ''
    for (const event of events) {
        for (const line of event) out += line + sepOf()
        if (!delimited) out += sepOf()
    }
    return out
}

function genChat(r: Rng, mode: 'sse' | 'delimited', malformed: boolean): Generated {
    const sp = r() < 0.5 ? ' ' : ''
    const sep = r() < 0.5 ? '\n' : '\r\n'
    const d = (p: string) => `data:${sp}${p}`
    const delta = (delta: object, extra: object = {}) => JSON.stringify({ choices: [{ index: 0, delta, ...extra }], usage: null })
    const events: string[][] = [[d(delta({ role: 'assistant', content: '' }))]]
    const bad = ['{not json}', '{"choices":[{"index":0,"delta"', '', ' ']
    for (let i = 0, n = 3 + int(r, 6); i < n; i++) {
        const k = int(r, 7)
        if (k < 3) events.push([d(delta({ content: pick(r, TEXTS) }))])
        else if (k === 3) events.push([d(delta({ reasoning_content: pick(r, TEXTS) }))])
        else if (k === 4) events.push([d(delta({ reasoning: pick(r, TEXTS) }))])
        else if (k === 5) events.push([d(delta({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'f', arguments: pick(r, ['{"a"', ':1}']) } }] }))])
        else events.push([d(JSON.stringify({ choices: [{ index: 0 }] }))])
        if (r() < 0.2) events.push([pick(r, PROXY)])
        if (malformed && mode === 'sse' && r() < 0.25) events.push([d(pick(r, bad))])
    }
    events.push([d(delta({}, { finish_reason: 'stop' }))])
    events.push([d(JSON.stringify({ choices: [], usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 } }))])
    if (r() < 0.7) events.push([d('[DONE]')])
    if (r() < 0.3) events.push([d(delta({ content: 'late' }))])
    return {
        body: assemble(events, () => sep, mode === 'delimited'),
        chatRule: { deepSeekThinkingOutput: r() < 0.3, extractJson: null, jsonSchema: false, multiGen: r() < 0.3 },
        sig: GEM_SIG,
    }
}

const GEM_SIG: GeminiSignatureRule = { saveSignatures: false, signatureSource: 'gemini-x', signatureFormat: LLMFormat.GoogleCloud }

function genGemini(r: Rng, mode: 'sse' | 'delimited', malformed: boolean): Generated {
    const sp = r() < 0.5 ? ' ' : ''
    const sep = r() < 0.5 ? '\n' : '\r\n'
    const d = (p: string) => `data:${sp}${p}`
    const parts = (...p: object[]) => JSON.stringify({ candidates: [{ content: { parts: p } }] })
    const events: string[][] = []
    const bad = ['{not json}', '{"candidates":[', '', ' ']
    for (let i = 0, n = 3 + int(r, 6); i < n; i++) {
        const k = int(r, 7)
        if (k < 2) events.push([d(parts({ text: pick(r, TEXTS) }))])
        else if (k === 2) events.push([d(parts({ text: pick(r, TEXTS), thought: true }))])
        else if (k === 3) events.push([d(parts({ text: pick(r, TEXTS), thoughtSignature: 'sig' }))])
        else if (k === 4) events.push([d(parts({ functionCall: { name: 'f', args: { a: 1 } }, thoughtSignature: 'sig2' }))])
        else if (k === 5) events.push([d(JSON.stringify({ modelVersion: 'm', candidates: [{ finishReason: 'STOP' }] }))])
        else if (r() < 0.5) events.push([d(parts(null as unknown as object))])
        else events.push([d(parts({ text: 'z' }))])
        if (r() < 0.2) events.push([pick(r, PROXY)])
        if (malformed && mode === 'sse' && r() < 0.2) events.push([d(pick(r, bad))])
    }
    events.push([d(JSON.stringify({ usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 4, totalTokenCount: 7 } }))])
    if (r() < 0.5) events.push([d('[DONE]')])
    if (r() < 0.3) events.push([d(parts({ text: 'late' }))])
    return {
        body: assemble(events, () => sep, mode === 'delimited'),
        chatRule: { deepSeekThinkingOutput: false, extractJson: null, jsonSchema: false, multiGen: false },
        sig: { ...GEM_SIG, saveSignatures: r() < 0.5 },
    }
}

function genResponses(r: Rng, twoData: boolean, mixed: boolean): Generated {
    const sp = r() < 0.5 ? ' ' : ''
    const fixed = r() < 0.5 ? '\n' : '\r\n'
    const sepOf = () => (mixed ? pick(r, ['\n', '\r\n']) : fixed)
    const ev = (type: string, obj: object, split = false): string[] => {
        const json = split ? JSON.stringify({ type, ...obj }, null, 1) : JSON.stringify({ type, ...obj })
        const lines = json.split('\n').map((l) => `data:${sp}${l}`)
        return [`event: ${type}`, ...lines]
    }
    const events: string[][] = []
    for (let i = 0, n = 3 + int(r, 6); i < n; i++) {
        const k = int(r, 7)
        if (k < 2) events.push(ev('response.output_text.delta', { delta: pick(r, TEXTS) }))
        else if (k === 2) events.push(ev('response.reasoning_summary_text.delta', { delta: pick(r, TEXTS) }))
        else if (k === 3) events.push(ev('response.function_call_arguments.delta', { call_id: 'c1', delta: pick(r, ['{"a"', ':1}']) }))
        else if (k === 4) events.push(ev('response.output_item.done', { item: { type: 'function_call', call_id: 'c1', name: 'f', arguments: '{"a":1}' } }, twoData && r() < 0.7))
        else if (k === 5) events.push(ev('response.output_text.done', { text: pick(r, TEXTS) }, twoData && r() < 0.5))
        else events.push(ev('response.reasoning_text.done', { text: 'thought' }))
    }
    events.push(ev('response.completed', { response: { status: 'completed', usage: { input_tokens: 3, output_tokens: 4, total_tokens: 7 } } }, twoData && r() < 0.5))
    if (r() < 0.5) events.push([`data:${sp}[DONE]`])
    return { body: assemble(events, sepOf, false), chatRule: { deepSeekThinkingOutput: false, extractJson: null, jsonSchema: false, multiGen: false }, sig: GEM_SIG }
}

/** The classes a record falls in, computed from its bytes. */
interface Classes {
    noBareCR: boolean
    p1: boolean
    p2: boolean
    malformed: boolean
    crlf: boolean
    prefixMid: boolean
    p2NoBlank: boolean
    p2PrefixInData: boolean
    twoData: boolean
}

function classify(kind: Kind, text: string, prefix: boolean): Classes {
    const noBareCR = !/\r(?!\n)/.test(text)
    const lines = text.split(/\r\n|\n/)
    const last = lines[lines.length - 1]
    const terminated = lines.slice(0, -1)
    const payloadOf = (line: string) => kind === 'gemini' ? line.slice(5).trim() : line.slice(line.charAt(5) === ' ' ? 6 : 5)
    const isData = (line: string) => line.startsWith('data:') && !(kind === 'gemini' && line === 'data:')
    const parsesAlone = (line: string) => {
        const p = payloadOf(line)
        if (p === '[DONE]') return true
        try { JSON.parse(p); return true } catch { return false }
    }
    let eventData = 0
    let maxData = 0
    for (const line of lines) {
        if (line === '') eventData = 0
        else if (isData(line)) maxData = Math.max(maxData, ++eventData)
    }
    const dataLines = terminated.filter(isData)
    const malformed = dataLines.some((l) => !parsesAlone(l))
    const p2 = noBareCR && !malformed
    return {
        noBareCR,
        p1: noBareCR && maxData <= 1,
        p2,
        malformed,
        crlf: text.includes('\r\n'),
        prefixMid: prefix && last !== '',
        p2NoBlank: p2 && !terminated.includes(''),
        p2PrefixInData: p2 && prefix && isData(last),
        twoData: maxData >= 2,
    }
}

/** Takes the transformer a factory hands to `TransformStream`, to drive it without stream plumbing. */
function capture(make: () => unknown): Transformer<Uint8Array, StreamResponseChunk> {
    const Real = globalThis.TransformStream
    let captured: Transformer<Uint8Array, StreamResponseChunk> | undefined
    globalThis.TransformStream = class extends Real<Uint8Array, StreamResponseChunk> {
        constructor(transformer?: Transformer<Uint8Array, StreamResponseChunk>) {
            super(transformer)
            captured = transformer
        }
    } as typeof TransformStream
    try {
        make()
    } finally {
        globalThis.TransformStream = Real
    }
    return captured!
}

interface Outcome {
    emissions: string
    usage: TokenUsage[]
    saved: string
}

/** Normalises signature ids to their order of first appearance. */
function normaliseIds(text: string): string {
    const seen = new Map<string, number>()
    return text.replace(/\{\{inlayeddata::([^}]+)\}\}/g, (_m, id: string) => {
        if (!seen.has(id)) seen.set(id, seen.size)
        return `{{inlayeddata::#${seen.get(id)}}}`
    })
}

function drive(make: (usage: TokenUsage[], saved: GeminiSignatureRecord[]) => unknown, writes: Uint8Array[]): Outcome {
    const usage: TokenUsage[] = []
    const saved: GeminiSignatureRecord[] = []
    const t = capture(() => make(usage, saved))
    const emissions: StreamResponseChunk[] = []
    const controller: TransformStreamDefaultController<StreamResponseChunk> = {
        enqueue: (chunk) => { if (chunk) emissions.push(chunk) },
        error: () => {},
        terminate: () => {},
        desiredSize: null,
    }
    for (const w of writes) t.transform!(w, controller)
    t.flush!(controller)
    return {
        emissions: normaliseIds(JSON.stringify(emissions)),
        usage,
        saved: JSON.stringify(saved.map((s) => s.signature)),
    }
}

function lineWrites(bytes: Uint8Array): Uint8Array[] {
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

function randomWrites(r: Rng, bytes: Uint8Array): Uint8Array[] {
    const writes: Uint8Array[] = []
    let from = 0
    while (from < bytes.length) {
        const to = Math.min(bytes.length, from + 1 + int(r, 40))
        writes.push(bytes.subarray(from, to))
        from = to
    }
    return writes
}

interface Counts { records: number, compared: number, excluded: number, p1Malformed: number, crlf: number, prefixMid: number, p2NoBlank: number, p2PrefixInData: number, twoData: number }

function runKind(kind: Kind, seed: number): Counts {
    const r = rngOf(seed)
    const counts: Counts = { records: 0, compared: 0, excluded: 0, p1Malformed: 0, crlf: 0, prefixMid: 0, p2NoBlank: 0, p2PrefixInData: 0, twoData: 0 }
    for (let b = 0; b < 70; b++) {
        const delimited = b % 2 === 1
        const generated = kind === 'chat' ? genChat(r, delimited ? 'delimited' : 'sse', b % 4 === 0 || b % 4 === 2 ? true : false)
            : kind === 'gemini' ? genGemini(r, delimited ? 'delimited' : 'sse', b % 4 === 0)
                : genResponses(r, b % 3 !== 0, b % 5 === 0)
        const whole = encoder.encode(generated.body)
        const step = Math.max(1, Math.floor(whole.length / 24))
        const cuts = new Set<number>([whole.length])
        for (let k = step; k < whole.length; k += step) cuts.add(k)
        for (let k = Math.max(1, whole.length - 8); k < whole.length; k++) cuts.add(k)
        for (const cut of cuts) {
            const bytes = whole.subarray(0, cut)
            const text = new TextDecoder().decode(bytes)
            const c = classify(kind, text, cut < whole.length)
            counts.records++
            const compare = kind === 'responses' ? c.noBareCR : (c.p1 || c.p2)
            if (!compare) { counts.excluded++; continue }
            counts.compared++
            if (kind !== 'responses' && c.p1 && c.malformed) counts.p1Malformed++
            if (c.crlf) counts.crlf++
            if (c.prefixMid) counts.prefixMid++
            if (kind !== 'responses' && c.p2NoBlank) counts.p2NoBlank++
            if (kind !== 'responses' && c.p2PrefixInData) counts.p2PrefixInData++
            if (c.twoData) counts.twoData++
            const rand = [randomWrites(r, bytes), randomWrites(r, bytes)]
            const newFeeds = [[bytes], lineWrites(bytes), ...rand]
            const oldFeeds = [[bytes], frozenGeminiLfWrites(bytes), ...rand]
            for (let i = 0; i < newFeeds.length; i++) {
                const got = kind === 'chat'
                    ? drive((u) => openAIChatStreamTransform(generated.chatRule, { onUsage: (x) => u.push(x) }), newFeeds[i])
                    : kind === 'gemini'
                        ? drive((u, s) => geminiStreamTransform(generated.sig, { onUsage: (x) => u.push(x), onSignature: (x) => s.push(x) }), newFeeds[i])
                        : drive((u) => responsesStreamTransform({ extractJson: null, jsonSchema: false }, { onUsage: (x) => u.push(x) }), newFeeds[i])
                const want = kind === 'chat'
                    ? drive((u) => frozenOpenAIChatStreamTransform(generated.chatRule, { onUsage: (x) => u.push(x) }), oldFeeds[i])
                    : kind === 'gemini'
                        ? drive((u, s) => frozenGeminiStreamTransform(generated.sig, { onUsage: (x) => u.push(x), onSignature: (x) => s.push(x) }), oldFeeds[i])
                        : drive((u) => frozenResponsesStreamTransform({ extractJson: null, jsonSchema: false }, { onUsage: (x) => u.push(x) }), oldFeeds[i])
                const label = `${kind} body ${b} cut ${cut} feed ${i}`
                if (kind === 'responses') {
                    // The live Responses reader emits the same last value and usage; the split of the emissions may differ.
                    expect(JSON.parse(got.emissions).at(-1), label).toEqual(JSON.parse(want.emissions).at(-1))
                } else {
                    expect(got.emissions, label).toBe(want.emissions)
                    expect(got.saved, label).toBe(want.saved)
                }
                expect(got.usage, label).toEqual(want.usage)
            }
        }
    }
    return counts
}

describe('stream readers against the frozen 1a581ccc3 readers', () => {
    for (const [kind, seed] of [['chat', 11], ['gemini', 23], ['responses', 37]] as [Kind, number][]) {
        test(`T24 ${kind}: replay and live results of P1, P2 and Responses records are unchanged`, () => {
            const c = runKind(kind, seed)
            // Non-vacuous: every class the plan names is present, and the exclusions are visible.
            expect(c.compared, JSON.stringify(c)).toBeGreaterThan(c.records / 4)
            expect(c.crlf, JSON.stringify(c)).toBeGreaterThanOrEqual(50)
            expect(c.prefixMid, JSON.stringify(c)).toBeGreaterThanOrEqual(50)
            if (kind === 'responses') {
                expect(c.twoData, JSON.stringify(c)).toBeGreaterThanOrEqual(50)
            } else {
                expect(c.p1Malformed, JSON.stringify(c)).toBeGreaterThanOrEqual(50)
                expect(c.p2NoBlank, JSON.stringify(c)).toBeGreaterThanOrEqual(50)
                expect(c.p2PrefixInData, JSON.stringify(c)).toBeGreaterThanOrEqual(50)
            }
        }, 120_000)
    }
})
