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
