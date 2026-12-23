import { describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
}))

vi.mock('../../storage/database.svelte', () => ({ getDatabase: () => h.db, setDatabase: vi.fn() }))
vi.mock('../../stores.svelte', () => ({
    get DBState() { return { db: h.db } },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    bodyIntercepterStore: writable(null),
}))
vi.mock('../templates/jsonSchema', () => ({ extractJSON: (data: string) => data }))

import { replayGeminiStream, replayOpenAIChatStream } from '../../nativeReply/streamReplay'
import { createUsageMeter } from '../../usage/usageMeter'
import { LLMFormat } from '../../model/types'
import type { OpenAIChatReadRule } from './openAI/chatBodyParse'
import type { GeminiReadRule } from './geminiStreamTransform'
import type { TokenUsage } from '../../usage/usageTypes'

/**
 * Replay parity of the line syntax: a stored chat or Gemini record in CRLF or space-less form replays to the text and usage
 * of the same bytes in LF form with `data: `; an LF `data: ` record, complete or a prefix, replays as it always did. The
 * bodies are synthetic. The LF rows and the CRLF rows with a space are compatibility guards; the space-less rows are regression reproducers.
 */

const encoder = new TextEncoder()
const bytesOf = (body: string) => encoder.encode(body)
const CHAT_RULE: OpenAIChatReadRule = { deepSeekThinkingOutput: false, extractJson: null, jsonSchema: false, multiGen: false }
const GEMINI_RULE: GeminiReadRule = {
    extractJson: null, jsonSchema: false, streamThoughts: false, saveSignatures: false,
    signatureSource: 'gemini-x', signatureFormat: LLMFormat.GoogleCloud,
}

const chatText = (text: string) => JSON.stringify({ choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })
const chatUsage = JSON.stringify({ choices: [], usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 } })
const gemText = (text: string) => JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })
const gemUsage = JSON.stringify({ usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 4, totalTokenCount: 7 } })

const toLines = (payloads: string[], sep: string, space: string) => payloads.map((p) => `data:${space}${p}${sep}${sep}`).join('')

function usageProbe() {
    const meter = createUsageMeter()
    const reports: TokenUsage[] = []
    const report = meter.report.bind(meter)
    meter.report = (usage: TokenUsage) => { reports.push(usage); return report(usage) }
    return { meter, reports }
}

async function chat(body: string, complete = true) {
    const { meter, reports } = usageProbe()
    const { modelText } = await replayOpenAIChatStream({ bytes: bytesOf(body), complete, rule: CHAT_RULE }, meter)
    return { modelText, reports }
}

async function gemini(body: string, complete = true) {
    const { meter, reports } = usageProbe()
    const { modelText } = await replayGeminiStream({ bytes: bytesOf(body), complete, rule: GEMINI_RULE }, meter)
    return { modelText, reports }
}

describe('stream replay line syntax', () => {
    const CHAT = [chatText('Hel'), chatText('lo'), chatUsage, '[DONE]']
    const GEM = [gemText('Hel'), gemText('lo'), gemUsage]

    test('T12 chat: CRLF and space-less records replay like the LF form', async () => {
        const want = await chat(toLines(CHAT, '\n', ' '))
        expect(want.modelText).toBe('Hello')
        expect(want.reports.length).toBe(1)
        for (const [sep, space] of [['\r\n', ' '], ['\r\n', ''], ['\n', '']]) {
            const got = await chat(toLines(CHAT, sep, space))
            expect(got.modelText).toBe('Hello')
            expect(got.reports).toEqual(want.reports)
        }
    })

    test('T12 gemini: CRLF and space-less records replay like the LF form', async () => {
        const want = await gemini(toLines(GEM, '\n', ' '))
        expect(want.modelText).toBe('Hello')
        expect(want.reports.length).toBe(1)
        for (const [sep, space] of [['\r\n', ' '], ['\r\n', ''], ['\n', '']]) {
            const got = await gemini(toLines(GEM, sep, space))
            expect(got.modelText).toBe('Hello')
            expect(got.reports).toEqual(want.reports)
        }
    })

    test('T12 guard: an LF prefix record ending after a data line replays as before', async () => {
        const prefix = `data: ${chatText('Hel')}\n\ndata: ${chatText('lo')}\n`
        expect((await chat(prefix, false)).modelText).toBe('Hello')
        const usageEnd = `data: ${chatText('Hi')}\n\ndata: ${chatUsage}\n`
        const got = await chat(usageEnd, false)
        expect(got.modelText).toBe('Hi')
        expect(got.reports.length).toBe(1)
        const gemPrefix = `data: ${gemText('Hel')}\n\ndata: ${gemText('lo')}\n`
        expect((await gemini(gemPrefix, false)).modelText).toBe('Hello')
        const gemUsageEnd = `data: ${gemText('Hi')}\n\ndata: ${gemUsage}\n`
        const g = await gemini(gemUsageEnd, false)
        expect(g.modelText).toBe('Hi')
        expect(g.reports.length).toBe(1)
    })
})

describe('stream replay bare CR and multi-line data', () => {
    const CHAT = [chatText('A'), chatText('B'), chatUsage, '[DONE]']
    const GEM = [gemText('A'), gemText('B'), gemUsage]
    // Breaks the JSON after its first comma, or after its first bracket: a token boundary, where a newline is whitespace.
    const twoLines = (json: string) => {
        const at = (json.includes(',') ? json.indexOf(',') : json.indexOf('[')) + 1
        return [json.slice(0, at), json.slice(at)]
    }

    test('T12/T13 a record whose only line end is CR replays like the LF form, complete or cut', async () => {
        const chatBody = toLines(CHAT, '\r', ' ')
        const gemBody = toLines(GEM, '\r', ' ')
        for (const complete of [true, false]) {
            const c = await chat(chatBody, complete)
            expect(c.modelText).toBe('AB')
            expect(c.reports.length).toBe(1)
            const g = await gemini(gemBody, complete)
            expect(g.modelText).toBe('AB')
            expect(g.reports.length).toBe(1)
        }
    })

    test('T1/T7 a JSON split over two data lines replays joined, with LF and CRLF', async () => {
        for (const sep of ['\n', '\r\n']) {
            const [a, b] = twoLines(chatText('X'))
            const c = await chat(`data: ${a}${sep}data: ${b}${sep}${sep}data: ${chatText('Y')}${sep}${sep}`)
            expect(c.modelText).toBe('XY')
            const [ga, gb] = twoLines(gemText('B'))
            const g = await gemini(`data: ${gemText('A')}${sep}${sep}data: ${ga}${sep}data: ${gb}${sep}${sep}data: ${gemText('C')}${sep}${sep}`)
            expect(g.modelText).toBe('ABC')
        }
    })

    test('T1b/T7b a prefix ending in the unterminated second line shows the joined text', async () => {
        const [a, b] = twoLines(chatText('X'))
        expect((await chat(`data: ${a}\ndata: ${b}`, false)).modelText).toBe('X')
        const [ga, gb] = twoLines(gemText('B'))
        expect((await gemini(`data: ${gemText('A')}\n\ndata: ${ga}\ndata: ${gb}`, false)).modelText).toBe('AB')
    })

    test('T5/T6 a multi-line usage event that ends the record with an LF reports usage once', async () => {
        const [a, b] = twoLines(chatUsage)
        const c = await chat(`data: ${chatText('Hi')}\n\ndata: ${a}\ndata: ${b}\n`, false)
        expect(c.reports.length).toBe(1)
        const [ga, gb] = twoLines(gemUsage)
        const g = await gemini(`data: ${gemText('Hi')}\n\ndata: ${ga}\ndata: ${gb}\n`, false)
        expect(g.reports.length).toBe(1)
    })

    test('T16 a bare CR ends a Gemini write: a malformed line halts there, not at the end of the record', async () => {
        const body = `data: ${gemText('A')}\rdata: {bad}\r\rdata: ${gemText('C')}\r\r`
        expect((await gemini(body)).modelText).toBe('A')
    })

    test('T9/T10 a held Gemini line that fails to join, or meets a blank line, halts', async () => {
        const three = `data: ${gemText('A')}\n\ndata: {"candidates":[\ndata: {"content":{"parts":[{"text":"B"}]}}\ndata: ]}\n\n`
        expect((await gemini(three)).modelText).toBe('A')
        const blank = `data: ${gemText('A')}\n\ndata: {not json}\n\ndata: ${gemText('B')}\n\n`
        expect((await gemini(blank)).modelText).toBe('A')
    })

    test('N1 a held whitespace-only Gemini payload joins with the next valid line', async () => {
        expect((await gemini(`data: ${gemText('A')}\n\ndata: \ndata: ${gemText('B')}\n\n`)).modelText).toBe('AB')
    })

    test('T26 a prefix cut between the CR and LF that end a usage line reports that usage', async () => {
        expect((await chat(`data: ${chatText('Hi')}\r\n\r\ndata: ${chatUsage}\r`, false)).reports.length).toBe(1)
        expect((await gemini(`data: ${gemText('Hi')}\r\n\r\ndata: ${gemUsage}\r`, false)).reports.length).toBe(1)
    })
})
