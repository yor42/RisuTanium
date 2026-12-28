/**
 * A reply that used the provider's own web search: the made-up streams shared with the Kotlin sender tests, read by the
 * intake's replay under the read rule the preparer writes for each format. Nothing of the search reaches the text, and only a
 * reply the provider left open is marked unfinished.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => ({}), setDatabase: vi.fn() }))
vi.mock('src/ts/stores.svelte', () => ({
    DBState: { db: {} },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    bodyIntercepterStore: writable(null),
}))
vi.mock('src/ts/process/files/inlays', () => ({ saveInlayedSignature: vi.fn(async () => '') }))
vi.mock('src/ts/process/utility/utilityConversation.svelte', () => ({
    addUsageTo: vi.fn(), reloadOpenConversation: vi.fn(), utilityCannotSave: () => null, utilityConversation: {},
}))
vi.mock('src/ts/process/utility/utilityRuns.svelte', () => ({ utilityRunLive: () => false }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/storage/commitWait', () => ({ productionRunCommitDeps: vi.fn(), saveAndWait: vi.fn() }))

import { LLMFormat } from 'src/ts/model/types'
import type { StreamReplyBlob } from 'src/ts/nativeReply/blob'
import { createAnthropicStreamReader } from '../../../request/anthropicStreamRead'
import { geminiDisplayText, geminiStreamTransform } from '../../../request/geminiStreamTransform'
import { openAIChatStreamTransform } from '../../../request/openAI/chatStreamTransform'
import { responsesStreamTransform } from '../../../request/openAI/responsesStreamTransform'
import type { StreamResponseChunk } from '../../../request/request'
import { replayScheduledBody } from '../scheduleIntake'

type Rule = StreamReplyBlob['parse']

const RESOURCES = resolve(process.cwd(), 'src-tauri/gen/android/app/src/test/resources/sched/search-replies')
const read = (name: string): Uint8Array => new Uint8Array(readFileSync(resolve(RESOURCES, name)))

const CHAT: Extract<Rule, { kind: 'openai-chat-stream' }> = { kind: 'openai-chat-stream', deepSeekThinkingOutput: false, extractJson: null, jsonSchema: false, multiGen: false }
const RESPONSES: Extract<Rule, { kind: 'openai-responses-stream' }> = { kind: 'openai-responses-stream', extractJson: null, jsonSchema: false }
const GEMINI: Extract<Rule, { kind: 'gemini-stream' }> = {
    kind: 'gemini-stream', extractJson: null, jsonSchema: false, streamThoughts: false, saveSignatures: false,
    signatureSource: 'synthetic', signatureFormat: LLMFormat.GoogleCloud,
}
const CLAUDE: Rule = { kind: 'anthropic-stream' }

const FILES: ReadonlyArray<{ file: string, rule: Rule, text: string, usage: { input: number, output: number }, unfinished: boolean }> = [
    {
        file: 'anthropic.txt', rule: CLAUDE, unfinished: false, usage: { input: 2100, output: 321 },
        text: '<Thoughts>\n날씨를 먼저 찾아봐야겠다.</Thoughts>\n\n서울은 오늘 맑아요 ☀️. 낮 기온은 21도 안팎이고, 저녁에는 쌀쌀해집니다 🧥.',
    },
    { file: 'anthropic-paused.txt', rule: CLAUDE, unfinished: true, usage: { input: 2100, output: 321 }, text: '찾아보는 중이에요 🔎. 잠시만요.' },
    {
        file: 'responses.txt', rule: RESPONSES, unfinished: false, usage: { input: 1800, output: 96 },
        text: '검색해 보니 서울은 맑습니다 ☀️.\nTomorrow looks cloudy 🌥️ across 한국.',
    },
    {
        file: 'gemini.txt', rule: GEMINI, unfinished: false, usage: { input: 900, output: 42 },
        text: '서울은 지금 맑고 ☀️, 내일은 비 소식이 있어요 🌧️. 우산을 챙기세요.',
    },
    {
        file: 'openai-chat.txt', rule: CHAT, unfinished: false, usage: { input: 700, output: 33 },
        text: '검색 결과에 따르면 서울은 맑음 ☀️, 밤에는 흐려져요 ☁️.',
    },
]

/** The text of the live reader of the rule's kind when the bytes arrive in pieces of `size`. */
async function readInPieces(rule: Rule, bytes: Uint8Array, size: number): Promise<string> {
    const pieces: Uint8Array[] = []
    for (let from = 0; from < bytes.length; from += size) {
        pieces.push(bytes.subarray(from, from + size))
    }
    if (rule.kind === 'anthropic-stream') {
        const reader = createAnthropicStreamReader({ raiseErrors: true })
        for (const piece of pieces) {
            reader.feed(piece)
        }
        return reader.finish()
    }
    const transform: TransformStream<Uint8Array, StreamResponseChunk> = rule.kind === 'openai-chat-stream'
        ? openAIChatStreamTransform(rule, {})
        : rule.kind === 'openai-responses-stream'
            ? responsesStreamTransform(rule, {})
            : geminiStreamTransform(rule, {})
    const piping = new ReadableStream<Uint8Array>({
        start(controller) {
            for (const piece of pieces) {
                controller.enqueue(piece)
            }
            controller.close()
        },
    }).pipeTo(transform.writable)
    const reader = transform.readable.getReader()
    let last: StreamResponseChunk | undefined
    for (;;) {
        const step = await reader.read()
        if (step.done) {
            break
        }
        last = step.value
    }
    await piping
    if (last === undefined) {
        return ''
    }
    return rule.kind === 'gemini-stream' ? geminiDisplayText(last, rule, undefined, '') : last['0']
}

describe('a stored search reply', () => {
    test.each(FILES)('$file reads as its words, with usage, and is marked unfinished only when left open', async ({ file, rule, text, usage, unfinished }) => {
        const replayed = await replayScheduledBody(rule, read(file))
        expect(replayed.modelText).toBe(text)
        for (const part of ['example.invalid', 'SEARCHQUERY', 'SEARCHTITLE', 'CITED', 'ENCRYPTED', 'SIGNATURE', 'web_search']) {
            expect(replayed.modelText).not.toContain(part)
        }
        expect(replayed.failed).toBe(false)
        expect(replayed.usage).toMatchObject(usage)
        expect(replayed.unfinished === true).toBe(unfinished)
    })

    test.each(FILES)('$file reads the same when the live reader gets it in small pieces', async ({ file, rule, text }) => {
        expect(await readInPieces(rule, read(file), 3)).toBe(text)
    })
})

const encode = (body: string): Uint8Array => new TextEncoder().encode(body)
const data = (value: unknown): string => `data: ${JSON.stringify(value)}\n\n`

const chatEnding = (reason: string) => data({ choices: [{ index: 0, delta: { content: 'words' }, finish_reason: null }] })
    + data({ choices: [{ index: 0, delta: {}, finish_reason: reason }] })
const geminiEnding = (reason: string) => data({ candidates: [{ content: { parts: [{ text: 'words' }] }, finishReason: reason }] })
const claudeEnding = (reason: string) => data({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
    + data({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'words' } })
    + data({ type: 'message_delta', delta: { stop_reason: reason } })

describe('the stop reasons that leave a reply unfinished', () => {
    test.each([
        ['pause_turn', CLAUDE, claudeEnding('pause_turn')],
        ['server_timeout', CLAUDE, claudeEnding('server_timeout')],
        ['tool_use', CLAUDE, claudeEnding('tool_use')],
        ['tool_calls', CHAT, chatEnding('tool_calls')],
        ['function_call', CHAT, chatEnding('function_call')],
        ['TOO_MANY_TOOL_CALLS', GEMINI, geminiEnding('TOO_MANY_TOOL_CALLS')],
    ])('%s is unfinished', async (_name, rule, body) => {
        expect((await replayScheduledBody(rule, encode(body))).unfinished).toBe(true)
    })

    test.each([
        ['end_turn', CLAUDE, claudeEnding('end_turn')],
        ['max_tokens', CLAUDE, claudeEnding('max_tokens')],
        ['stop', CHAT, chatEnding('stop')],
        ['length', CHAT, chatEnding('length')],
        ['MAX_TOKENS', GEMINI, geminiEnding('MAX_TOKENS')],
        ['incomplete', RESPONSES, data({ type: 'response.output_text.delta', delta: 'words' }) + data({ type: 'response.incomplete', response: {} })],
    ])('%s is not', async (_name, rule, body) => {
        const replayed = await replayScheduledBody(rule, encode(body))
        expect(replayed.modelText).toBe('words')
        expect(replayed.unfinished).toBeUndefined()
    })
})
